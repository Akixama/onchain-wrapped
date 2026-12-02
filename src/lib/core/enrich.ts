import type { Leg, UnifiedEvent } from "./types";
import { tokenKey } from "./types";
import { NATIVE, canonicalToken, isMoney, majorOf } from "./assets";
import { type PriceBook, priceAt } from "../prices/pricebook";

/**
 * Fill USD values and gas, and canonicalize wrapped natives.
 * Swaps are valued by their "money side" (SOL/ETH/stables) when present: that price is reliable,
 * and it gives us an implied price for memecoins that no price API covers.
 */
export function enrichEvents(events: UnifiedEvent[], pb: PriceBook): UnifiedEvent[] {
  // Last price this wallet traded each coin at (USD per unit), for coin-for-coin swaps below.
  const lastPx = new Map<string, number>();
  for (const e of [...events].sort((a, b) => a.timestamp - b.timestamp)) {
    for (const l of [...e.in, ...e.out]) l.token = canonicalToken(l.token);
    mergeSameToken(e);

    const majorPx = pb.majorAt(NATIVE[e.chain].major, e.timestamp) ?? 0;
    if (e.gasUsd === null) e.gasUsd = e.gasNative * majorPx;
    if (e.appFee && e.appFee.usd == null) e.appFee.usd = majorPx ? e.appFee.native * majorPx : null;

    for (const l of [...e.in, ...e.out]) {
      const m = majorOf(l.token);
      const px = m ? pb.majorAt(m, e.timestamp) : null;
      // The provider's own USD value (priced at the exact transaction time) wins; otherwise use our
      // hourly price. Never overwrite with 0.
      if (m && px && !(l.usd && l.usd > 0)) l.usd = l.amount * px;
    }

    if (e.type === "swap" || e.type === "mint") {
      const baseIn = sumBase(e.in), baseOut = sumBase(e.out);
      const tradeValue = baseOut ?? baseIn; // what was paid, or what was received
      // A swap that also hands back a dust amount of another coin (a few raw units, seen on pump.fun
      // pools) would otherwise get half the cost split onto that dust: drop the dust legs.
      for (const side of ["in", "out"] as const) {
        const coins = e[side].filter((l) => !isMoney(l.token));
        const real = coins.filter((l) => !isDust(l));
        if (coins.length > 1 && real.length && real.length < coins.length) e[side] = e[side].filter((l) => isMoney(l.token) || !isDust(l));
      }
      const otherSide = baseOut !== null ? e.in : e.out;
      const nonBase = otherSide.filter((l) => !isMoney(l.token));
      if (tradeValue !== null && nonBase.length) {
        const known = nonBase.reduce((s, l) => s + (l.usd ?? 0), 0);
        for (const l of nonBase) l.usd = known > 0 ? (tradeValue * (l.usd ?? 0)) / known : tradeValue / nonBase.length;
      }
    }

    for (const l of [...e.in, ...e.out]) {
      if (l.usd === null) {
        const p = priceAt(pb.series(tokenKey(l.token)), e.timestamp);
        l.usd = p !== null ? p * l.amount : null;
      }
    }

    // Coin-for-coin swap with no money side and no price feed (common on young chains like Elysium):
    // value what was given up at the price this wallet last traded it for against money, and give
    // what was received that same value. Left null when there's no such price: the PnL engine then
    // treats it as unknown cost rather than $0.
    if (e.type === "swap" && sumBase(e.in) === null && sumBase(e.out) === null) {
      const priced = (legs: Leg[]) => legs.every((l) => l.usd !== null && l.usd > 0);
      const valueOf = (legs: Leg[]) => {
        let v = 0;
        for (const l of legs) {
          const p = l.usd !== null && l.usd > 0 ? l.usd / l.amount : lastPx.get(tokenKey(l.token));
          if (!p) return null;
          v += p * l.amount;
        }
        return v;
      };
      const [from, to] = priced(e.out) || valueOf(e.out) !== null ? [e.out, e.in] : [e.in, e.out];
      const v = valueOf(from);
      if (v !== null && v > 0) {
        for (const l of from) if (!(l.usd && l.usd > 0)) l.usd = (lastPx.get(tokenKey(l.token)) ?? 0) * l.amount;
        const unknown = to.filter((l) => !(l.usd && l.usd > 0));
        for (const l of unknown) l.usd = v / unknown.length;
      }
    }
    for (const l of [...e.in, ...e.out]) if (!isMoney(l.token) && l.usd !== null && l.usd > 0 && l.amount > 0) lastPx.set(tokenKey(l.token), l.usd / l.amount);
  }
  return events;
}

/** At most a thousand of the coin's smallest units (e.g. 0.000001 of a 6-decimal coin). */
const isDust = (l: Leg) => l.token.decimals != null && l.amount * 10 ** l.token.decimals <= 1000;

function sumBase(legs: Leg[]): number | null {
  const b = legs.filter((l) => isMoney(l.token) && (majorOf(l.token) || l.usd !== null));
  return b.length ? b.reduce((s, l) => s + (l.usd ?? 0), 0) : null;
}

function mergeSameToken(e: UnifiedEvent) {
  // After canonicalization WETH+ETH might both appear on one side; collapse them.
  for (const side of ["in", "out"] as const) {
    const m = new Map<string, Leg>();
    for (const l of e[side]) {
      const k = tokenKey(l.token);
      const cur = m.get(k);
      if (cur) {
        cur.amount += l.amount;
        cur.usd = cur.usd === null || l.usd === null ? null : cur.usd + l.usd;
      } else m.set(k, { ...l });
    }
    e[side] = [...m.values()];
  }
  // Same token on both sides (wrap/unwrap) -> net it out.
  for (const i of e.in) {
    const o = e.out.find((x) => tokenKey(x.token) === tokenKey(i.token));
    if (!o) continue;
    const net = i.amount - o.amount;
    if (net >= 0) { i.amount = net; o.amount = 0; } else { o.amount = -net; i.amount = 0; }
  }
  e.in = e.in.filter((l) => l.amount > 0);
  e.out = e.out.filter((l) => l.amount > 0);
  if (e.type === "swap" && (!e.in.length || !e.out.length)) {
    e.type = e.in.length ? "transfer_in" : e.out.length ? "transfer_out" : "other";
  }
}
