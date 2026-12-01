import { minOf, pushAll } from "./core/num";
import type { UnifiedEvent } from "./core/types";
import { tokenKey } from "./core/types";
import { adaptersFor } from "./chains/registry";
import { mergeIdentity } from "./core/identity";
import { resolveWallets } from "./core/resolve";
import { enrichEvents } from "./core/enrich";
import { filterSpam } from "./core/spam";
import { buildPriceBook, prefetchCurrent, type KnownPrices } from "./prices/pricebook";
import { loadBlob, saveBlob } from "./infra/blob";
import { createHash } from "node:crypto";
import { runPnl } from "./engine/pnl";
import { bagStats } from "./engine/extras";
import { sniperStats } from "./launch";
import { personality } from "./engine/personality";
import { computeStats, storyCards, type WrappedStats } from "./engine/stats";
import { addTradeCharts } from "./charts";
import { refinePeaks } from "./peaks";
import { loadHeliusKeys } from "./chains/helius-keys";
import { quickPreview, type Preview } from "./engine/preview";
import { detectAchievements } from "./engine/achievements";
import { pumpStats } from "./engine/pumpfun";
import { usageSnapshot } from "./infra/usage";
import { cacheGet, cacheSet } from "./infra/cache";
import { currentTokenBalances } from "./chains/solana-rpc";
import type { FetchResult } from "./core/types";
import type { WrappedChain } from "./site";

import { TIMEFRAME_DAYS, type DateRange, type Timeframe } from "./core/types";
export type { Timeframe };

export interface Progress {
  stage: "fetching" | "pricing" | "crunching" | "done";
  message: string;
  fetched: number;
  /** Sneak peeks for the waiting screen, known once the history is read. */
  preview?: Preview;
}

export interface RunInput {
  addresses: string[];
  chain?: WrappedChain;
  timeframe: Timeframe;
  /** Required when timeframe is "custom". */
  range?: DateRange;
  maxTxsPerAddress?: number;
  onProgress?: (p: Progress) => void;
  /** Stop reading at this time (ms) and return `partial` (see FetchOptions.deadline). */
  deadline?: number;
  /** Saved progress from an earlier run that hit its deadline. */
  resume?: FetchSlots;
}

/** Per adapter + wallet: the finished result, or the adapter's saved state to carry on from. */
export type FetchSlots = Record<string, { done: true; result: FetchResult } | { done: false; state: unknown }>;

export type RunOutput =
  | { partial: FetchSlots; fetched: number }
  | { partial?: undefined; stats: WrappedStats; events: UnifiedEvent[]; usage: ReturnType<typeof usageSnapshot> };

/** Transactions above which the analysis gets a part of its own when time is short. */
const BIG_HISTORY = Number(process.env.BIG_HISTORY_EVENTS ?? 20_000);

/** Current coin prices looked up during this lookup's on-chain check, kept for the final analysis. */
const pricesKey = (wallets: string[], chain: WrappedChain) => `pxc:${createHash("sha1").update(`${chain}|${[...wallets].sort().join(",")}`).digest("hex")}`;

export async function runWrapped(input: RunInput): Promise<RunOutput> {
  input.onProgress?.({ stage: "fetching", message: "Finding your wallets", fetched: 0 });
  const chain = input.chain ?? "solana";
  if (chain === "solana") await loadHeliusKeys(); // skip Helius keys another lookup already found used up
  const resolved = await resolveWallets(input.addresses, chain);
  const wallets = resolved.map((w) => w.address);
  // No cap by default: the whole history in the timeframe. MAX_TXS_PER_ADDRESS can still set one.
  const cap = input.maxTxsPerAddress ?? Number(process.env.MAX_TXS_PER_ADDRESS || Infinity);
  const now = Math.floor(Date.now() / 1000);
  const custom = input.timeframe === "custom" && input.range ? input.range : undefined;
  const sinceTs = custom ? custom.from : input.timeframe === "all" || input.timeframe === "custom" ? 0 : now - TIMEFRAME_DAYS[input.timeframe] * 86400;
  // A custom range that ends before today: anything later is left out.
  const untilTs = custom && custom.to < now - 3600 ? custom.to : undefined;
  const say = (p: Progress) => input.onProgress?.(p);

  let fetched = 0;
  const slots: FetchSlots = { ...(input.resume ?? {}) };
  // This part was handed everything already read: analyse now, whatever the clock says.
  // The on-chain check takes minutes and uses other providers: look up current coin prices meanwhile,
  // so the analysis doesn't spend minutes on them afterwards (a wallet can have 20,000+ coins).
  const pxKey = pricesKey(wallets, chain);
  let prefetch: Promise<void> = Promise.resolve();
  const onSlowCheck = (evs: UnifiedEvent[]) => {
    const stopAt = input.deadline ? input.deadline - 5_000 : Date.now() + 600_000;
    prefetch = prefetch.then(async () => {
      const known = (await loadBlob<KnownPrices>(pxKey).catch(() => null)) ?? {};
      if (await prefetchCurrent(evs, known, stopAt)) await saveBlob(pxKey, known, 3600);
    }).catch(() => {});
  };
  const startedAllRead = !!input.resume && Object.keys(input.resume).length > 0 && Object.values(input.resume).every((s) => s.done);

  await Promise.all(
    wallets.flatMap((w) => {
      const adapters = adaptersFor(w, chain);
      if (!adapters.length) throw new Error(`Not a Solana or EVM address: ${w}`);
      return adapters.map(async (a) => {
        if (!a.isConfigured()) throw new Error(`${a.id} API key missing (see .env.example)`);
        const slotKey = `${a.id}:${w}`;
        const prev = slots[slotKey];
        if (prev?.done) return;
        let last = 0;
        // Cache raw provider output per wallet + window + cap (day-rounded so it hits all day).
        const cacheKey = `fetch:v2:${chain}:${a.id}:${w}:${Math.floor(sinceTs / 86400)}:${untilTs ? Math.floor(untilTs / 86400) : "now"}:${cap}`;
        const cached = prev ? null : await cacheGet<FetchResult>(cacheKey);
        const res = cached ?? await a.fetchEvents(w, {
          sinceTs,
          untilTs,
          maxTxs: cap,
          deadline: input.deadline,
          resume: prev?.state,
          onSlowCheck,
          onProgress: ({ chain, fetched: n, message }) => {
            fetched += n - last;
            last = n;
            say({ stage: "fetching", message: message ?? `Reading ${chain === "evm" ? "EVM chains" : chain} history`, fetched });
          },
        });
        if (res.partial) { slots[slotKey] = { done: false, state: res.resume }; return; }
        if (!cached) await cacheSet(cacheKey, res);
        slots[slotKey] = { done: true, result: res };
      });
    }),
  );
  // Out of time with reading left (or no time left to analyse): hand back everything read so far.
  // A big history's analysis takes minutes: if reading used most of this part, give it a fresh one
  // instead of starting it with a minute left and being cut off at the platform's time limit.
  const readCount = Object.values(slots).reduce((n, s) => n + (s.done ? s.result.events.length : 0), 0);
  const reserveMs = Number(process.env.ANALYZE_RESERVE_SECONDS ?? 150) * 1000;
  const tooLateToAnalyse = !!input.deadline && readCount > BIG_HISTORY && Date.now() > input.deadline - reserveMs && !startedAllRead;
  await prefetch;
  if (Object.values(slots).some((s) => !s.done) || (input.deadline && Date.now() >= input.deadline) || tooLateToAnalyse) {
    return { partial: slots, fetched };
  }

  let truncated = false;
  let quotaCut = false;
  // When a cap cuts a wallet's history short, we only see it back to some date. With several
  // wallets we analyse just the window ALL of them cover, or a buy in wallet A followed by a sale in
  // busy wallet B (outside B's window) would look like a coin still held.
  let coverageStart = sinceTs;
  const providerPrices: Record<string, number> = {};
  const providerBalances: Record<string, number> = {};
  let balancesVerified = chain === "elysium";
  const notes: string[] = [];
  const all: UnifiedEvent[] = [];
  for (const s of Object.values(slots)) {
    if (!s.done) continue;
    const res = s.result;
    truncated ||= res.truncated;
    quotaCut ||= !!res.quotaCut;
    if (res.truncated && res.events.length) {
      coverageStart = Math.max(coverageStart, minOf(res.events.map((e) => e.timestamp)));
    }
    Object.assign(providerPrices, res.currentPrices);
    for (const [key, value] of Object.entries(res.balances ?? {})) providerBalances[key] = (providerBalances[key] ?? 0) + value;
    if (chain === "elysium") balancesVerified &&= !!res.balancesVerified;
    notes.push(...(res.notes ?? []));
    pushAll(all, res.events);
  }
  fetched = all.length;

  // Same tx seen via two linked wallets keeps both perspectives; exact duplicates are dropped.
  const events = [...new Map(all.map((e) => [e.id, e])).values()]
    .filter((e) => e.timestamp >= coverageStart && (!untilTs || e.timestamp <= untilTs))
    .sort((a, b) => a.timestamp - b.timestamp);
  fillTokenInfo(events);
  const preview = quickPreview(events);

  const knownPrices = (await loadBlob<KnownPrices>(pxKey).catch(() => null)) ?? undefined;
  const stats = await analyze({
    knownPrices, events, resolved, chain, timeframe: input.timeframe, sinceTs, untilTs, coverageStart, truncated, cap: Number.isFinite(cap) ? cap : 0, providerPrices, providerBalances: balancesVerified ? providerBalances : undefined, notes,
    onStage: (stage, message) => say({ stage, message, fetched, preview }),
    // The platform stops a run ~100s after the reading deadline: the optional extras must end before.
    finishBy: input.deadline ? input.deadline + Number(process.env.ANALYZE_TAIL_SECONDS ?? 75) * 1000 : undefined,
  });
  if (quotaCut) stats.meta.quotaCut = true;
  say({ stage: "done", message: "Done", fetched });
  return { stats, events, usage: usageSnapshot() };
}

export interface AnalyzeInput {
  events: UnifiedEvent[];
  resolved: { address: string; family: "evm" | "solana"; name?: string }[];
  chain?: WrappedChain;
  timeframe: Timeframe;
  sinceTs: number;
  /** Custom range ending before today. */
  untilTs?: number;
  coverageStart: number;
  truncated: boolean;
  cap: number;
  providerPrices?: Record<string, number>;
  providerBalances?: Record<string, number>;
  notes?: string[];
  onStage?: (stage: Progress["stage"], message: string) => void;
  /** Current prices already looked up during this lookup (coins in it aren't asked again). */
  knownPrices?: KnownPrices;
  /** Hard stop (ms): optional extras (price peaks, charts, sniper) are skipped or cut short past it. */
  finishBy?: number;
}

/** Everything after fetching: prices, spam, identity, PnL, stats. Re-runnable on saved events (no provider calls). */
export async function analyze(a: AnalyzeInput): Promise<WrappedStats> {
  const { events, resolved, sinceTs, coverageStart, truncated, cap } = a;
  const wallets = resolved.map((w) => w.address);
  const notes = [...new Set(a.notes ?? [])];
  if (a.chain === "elysium") notes.push("Elysium dollar values use indexed transfer prices and market data. Missing spot prices do not prove a token is dead, so rug and HYPE hold-comparison cards are omitted.");
  const now = Math.floor(Date.now() / 1000);
  a.onStage?.("pricing", "Looking up prices");
  const pb = await buildPriceBook(events, sinceTs, a.providerPrices ?? {}, 25, a.knownPrices);
  enrichEvents(events, pb);
  const spamFiltered = filterSpam(events, (k) => pb.current(k));
  const { bridges } = mergeIdentity(events, wallets);

  a.onStage?.("crunching", "Crunching your PnL");
  // Today's balances say nothing about the end of a past range (later trades moved them): skip them.
  const actualBalances = a.untilTs ? undefined : a.providerBalances
    ? new Map(Object.entries(a.providerBalances!))
    : await solanaHoldings(resolved.filter((w) => w.family === "solana").map((w) => w.address));
  const positions = runPnl(events, pb, { actualBalances });
  // Real price peaks for positions held long enough to round-trip (DefiLlama often has no memecoin history).
  a.onStage?.("crunching", "Checking price peaks");
  const left = (ms: number) => !a.finishBy || Date.now() < a.finishBy - ms;
  const pbx = left(90_000) ? await refinePeaks(positions, pb, now, a.finishBy ? a.finishBy - 75_000 : undefined).catch(() => pb) : pb;
  const fromTs = truncated ? coverageStart : sinceTs || (events[0]?.timestamp ?? now);
  const stats = computeStats({ wallets, chain: a.chain, timeframe: a.timeframe, fromTs, events, positions, bridges, pb: pbx, truncated, txCap: cap, spamFiltered });

  const untraced = [...positions.values()].filter((p) => p.untracedExit).length;
  if (untraced) notes.push(`${untraced} tokens left your wallets by routes we can't trace (bots, other wallets). We count them as moved, not sold.`);
  stats.meta.notes = notes;
  if (a.untilTs) stats.meta.toTs = a.untilTs;
  // Graduation takes only a few batched RPC calls. Do it before optional charts and launch checks
  // so a busy wallet does not spend the remaining serverless time and report every coin as unknown.
  if (events.some((e) => e.chain === "solana")) {
    a.onStage?.("crunching", "Checking pump.fun graduations");
    stats.pumpfun = await pumpStats([...positions.values()], events, pbx, undefined, a.finishBy ? a.finishBy - 15_000 : undefined).catch(() => undefined);
  }
  a.onStage?.("crunching", "Drawing your charts");
  // Skipped when short on time: the story then loads these charts in the viewer's browser.
  if (left(50_000)) await addTradeCharts(stats, positions, pbx, (n) => notes.push(n), a.finishBy ? a.finishBy - 5_000 : undefined).catch(() => {});
  delete stats.paperHandsAlts; // only for the chart check above
  stats.meta.notes = notes;
  // Bags still held: only when we saw the real balances, so coins that left by other routes don't show up.
  if (actualBalances) stats.bags = bagStats([...positions.values()].filter((p) => p.chain === "solana"));
  a.onStage?.("crunching", "Checking how early you bought");
  stats.sniper = left(15_000) ? await sniperStats([...positions.values()], Math.min(Date.now() + 75_000, a.finishBy ?? Infinity) - (a.finishBy ? 5_000 : 0)).catch(() => undefined) : undefined;
  if (stats.pumpfun && stats.sniper && !stats.sniper.sampled) stats.pumpfun.launched = stats.sniper.launched;
  // Last: the personality uses every stat, including the sniper and bags ones computed above.
  stats.archetype = personality(stats);
  stats.achievements = detectAchievements({ stats, positions: [...positions.values()], events, pb: pbx, now });
  stats.cards = storyCards(stats);
  stats.meta.names = Object.fromEntries(resolved.filter((w) => w.name).map((w) => [w.address, w.name!]));
  return stats;
}

/** Legs from raw RPC have no symbol/name; borrow them from any other event that saw the same token. */
function fillTokenInfo(events: UnifiedEvent[]) {
  const best = new Map<string, UnifiedEvent["in"][number]["token"]>();
  for (const e of events) for (const l of [...e.in, ...e.out]) {
    const k = tokenKey(l.token);
    if (l.token.symbol && !best.has(k)) best.set(k, l.token);
  }
  for (const e of events) for (const l of [...e.in, ...e.out]) {
    if (l.token.symbol) continue;
    const b = best.get(tokenKey(l.token));
    l.token = b ? { ...b, decimals: l.token.decimals ?? b.decimals } : { ...l.token, symbol: l.token.address.slice(0, 4) };
  }
}

/**
 * Current Solana token balances across all linked Solana wallets (keyed by tokenKey).
 * Lets PnL notice tokens that left through routes no provider shows (bots with delegated
 * token accounts, wallet clusters we weren't given). Undefined = couldn't check, skip.
 */
async function solanaHoldings(wallets: string[]): Promise<Map<string, number> | undefined> {
  if (!wallets.length) return undefined;
  try {
    const total = new Map<string, number>();
    for (const w of wallets) {
      for (const [mint, amt] of await currentTokenBalances(w)) total.set(`solana:${mint}`, (total.get(`solana:${mint}`) ?? 0) + amt);
    }
    return total;
  } catch {
    return undefined;
  }
}
