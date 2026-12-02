// Elysium history straight from the chain's public RPC (free, no key, no points quota).
//
// What it reads:
//  - Token moves: every ERC-20 Transfer log to or from the wallet (one eth_getLogs over the whole chain).
//  - Native HYPE moves: the wallet's HYPE balance right before and right after each block it was
//    active in. The difference, after its own gas, is the HYPE that moved in that block, including
//    HYPE a router paid out inside a swap (the RPC doesn't allow traces, so this is how we see it).
//  - Gas: receipts of the wallet's own transactions.
//  - Holdings now: balanceOf for every token it touched, plus its HYPE balance.
// Not seen: plain HYPE transfers in blocks where the wallet moved no token, and gas on transactions
// that moved no token and approved nothing. Neither is a trade.
import type { ChainAdapter, FetchOptions, FetchResult, Leg, TokenRef, UnifiedEvent } from "../core/types";
import { fetchJson, sleep } from "../infra/http";
import { normalizeAddress } from "../core/identity";

const RPC = () => process.env.ELYSIUM_RPC_URL ?? "https://rpc.elysium.kinetiq.xyz";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const APPROVAL = "0x8c5be1e5ebec7d5bd4df7c3e23b5aa9db9f75df44d56aa5d4d25a9e9e0b8f2f9";
const ZERO = "0x0000000000000000000000000000000000000000";
const BATCH = 9; // calls per batch request (eth_call goes one at a time, see ethCalls)

interface Log { address: string; topics: string[]; data: string; blockNumber: string; transactionHash: string; logIndex: string }
interface Meta { symbol: string; name?: string; decimals: number }
interface BlockInfo { ts: number; before: string; after: string }
interface TxInfo { block: number; from: string; feeWei: string }
interface State {
  logs: Log[] | null;
  blocks: number[];
  next: number; // index into blocks still to read
  blockInfo: Record<string, BlockInfo>;
  txs: Record<string, TxInfo>;
  meta: Record<string, Meta>;
  requests: number;
}

type Call = { method: string; params: unknown[] };

/** The public RPC (Conduit) rate-limits: on "rate limit" wait and retry, slower each time. */
async function rpcBatch<T = unknown>(calls: Call[], state: State): Promise<T[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const t0 = Date.now();
      const out = await rpcBatchOnce<T>(calls, state);
      if (process.env.ELYSIUM_DEBUG) console.error(`[elysium-rpc] ${calls[0].method} x${calls.length} ${Date.now() - t0}ms`);
      return out;
    } catch (e) {
      if (process.env.ELYSIUM_DEBUG) console.error(`[elysium-rpc] ${calls[0].method} x${calls.length} FAILED (try ${attempt + 1}): ${String(e).slice(0, 120)}`);
      if (!/rate limit|429|too many/i.test(String(e)) || attempt >= 7) throw e;
      await sleep(Math.min(20_000, 1_000 * 2 ** attempt));
    }
  }
}

async function rpcBatchOnce<T = unknown>(calls: Call[], state: State): Promise<T[]> {
  if (!calls.length) return [];
  const body = calls.map((c, i) => ({ jsonrpc: "2.0", id: i, ...c }));
  const res = await fetchJson<{ id: number; result?: T; error?: { message: string } }[] | { error?: { message: string } }>(
    "elysium-rpc", RPC(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), endpoint: "rpc" });
  state.requests++;
  if (!Array.isArray(res)) throw new Error(`Elysium RPC: ${res.error?.message ?? "bad batch reply"}`);
  const out: T[] = new Array(calls.length);
  for (const r of res) {
    if (r.error) throw new Error(`Elysium RPC: ${r.error.message}`);
    out[r.id] = r.result as T;
  }
  return out;
}

const hex = (n: number) => `0x${n.toString(16)}`;
const pad = (a: string) => `0x${"0".repeat(24)}${a.slice(2).toLowerCase()}`;
const addrFromTopic = (t: string) => `0x${t.slice(-40)}`.toLowerCase();

/** Every log with this topic set, splitting the block range if the node says it's too big. */
async function logsFor(topics: (string | null)[], from: number, to: number, state: State): Promise<Log[]> {
  try {
    const [logs] = await rpcBatch<Log[]>([{ method: "eth_getLogs", params: [{ topics, fromBlock: hex(from), toBlock: hex(to) }] }], state);
    return logs ?? [];
  } catch (e) {
    if (to - from < 1_000) throw e;
    const mid = Math.floor((from + to) / 2);
    return [...await logsFor(topics, from, mid, state), ...await logsFor(topics, mid + 1, to, state)];
  }
}

/** ABI string or bytes32 return value. */
function decodeString(ret: string | null | undefined): string | undefined {
  if (!ret || ret === "0x") return undefined;
  const h = ret.slice(2);
  try {
    if (h.length >= 128) {
      const len = parseInt(h.slice(64, 128), 16);
      if (len > 0 && len < 200) return Buffer.from(h.slice(128, 128 + len * 2), "hex").toString("utf8").replace(/\0/g, "").trim() || undefined;
    }
    return Buffer.from(h.slice(0, 64), "hex").toString("utf8").replace(/\0/g, "").trim() || undefined;
  } catch { return undefined; }
}

/** eth_call one at a time: the free RPC refuses batches of them. A reverted call gives null. */
async function ethCalls(calls: Call[], state: State): Promise<(string | null)[]> {
  const out: (string | null)[] = [];
  for (const c of calls) {
    try { out.push((await rpcBatch<string>([c], state))[0]); }
    catch (e) { if (/revert/i.test(String(e))) out.push(null); else throw e; }
  }
  return out;
}

async function tokenMeta(tokens: string[], state: State) {
  const todo = tokens.filter((t) => !state.meta[t]);
  for (let i = 0; i < todo.length; i += 4) {
    const part = todo.slice(i, i + 4);
    const calls = part.flatMap((t) => [
      { method: "eth_call", params: [{ to: t, data: "0x95d89b41" }, "latest"] }, // symbol()
      { method: "eth_call", params: [{ to: t, data: "0x06fdde03" }, "latest"] }, // name()
      { method: "eth_call", params: [{ to: t, data: "0x313ce567" }, "latest"] }, // decimals()
    ]);
    // No fallback guess: wrong decimals would make every amount wrong. Let the lookup retry instead.
    const res = await ethCalls(calls, state);
    part.forEach((t, k) => {
      const d = res[k * 3 + 2];
      const dec = d && d !== "0x" ? parseInt(d, 16) : NaN;
      // Not a normal token (no decimals): left out rather than guessed, so no amount is ever wrong.
      if (!Number.isFinite(dec) || dec > 36) { state.meta[t] = { symbol: "", decimals: -1 }; return; }
      state.meta[t] = { symbol: decodeString(res[k * 3]) ?? "TOKEN", name: decodeString(res[k * 3 + 1]), decimals: dec };
    });
  }
}

const units = (raw: bigint, decimals: number) => Number(raw) / 10 ** decimals;
const NATIVE: TokenRef = { chain: "elysium", address: "native", symbol: "HYPE", name: "HYPE", decimals: 18 };

export function normalizeElysiumRpc(wallet: string, state: State, sinceTs: number, untilTs: number): UnifiedEvent[] {
  const events = new Map<string, UnifiedEvent>();
  const blockFirstTx = new Map<number, string>();
  const get = (hash: string, block: number) => {
    let e = events.get(hash);
    if (!e) {
      const ts = state.blockInfo[block]?.ts ?? 0;
      e = { id: `elysium:${hash}:${wallet}`, wallet, chain: "elysium", timestamp: ts, txHash: hash, type: "other", in: [], out: [], gasUsd: null, gasNative: 0 };
      events.set(hash, e);
    }
    if (!blockFirstTx.has(block)) blockFirstTx.set(block, hash);
    return e;
  };
  const logs = [...(state.logs ?? [])].sort((a, b) => parseInt(a.blockNumber, 16) - parseInt(b.blockNumber, 16) || parseInt(a.logIndex, 16) - parseInt(b.logIndex, 16));
  for (const l of logs) {
    const block = parseInt(l.blockNumber, 16);
    const e = get(l.transactionHash.toLowerCase(), block);
    // Approvals only mark the tx (for its gas). 4-topic Transfers are NFTs.
    if (l.topics[0] !== TRANSFER || l.topics.length !== 3) continue;
    const token = l.address.toLowerCase();
    const meta = state.meta[token];
    if (!meta || meta.decimals < 0) continue;
    const from = addrFromTopic(l.topics[1]), to = addrFromTopic(l.topics[2]);
    if (from === wallet && to === wallet) continue;
    let raw: bigint;
    try { raw = BigInt(l.data && l.data !== "0x" ? l.data.slice(0, 66) : "0x0"); } catch { continue; }
    const amount = units(raw, meta.decimals);
    if (!(amount > 0)) continue;
    const leg: Leg = { token: { chain: "elysium", address: token, symbol: meta.symbol, name: meta.name, decimals: meta.decimals }, amount, usd: null, counterparty: from === wallet ? to : from };
    if (to === wallet) e.in.push(leg);
    if (from === wallet) e.out.push(leg);
    if (from === ZERO && to === wallet) e.type = "mint";
  }
  // Gas on the wallet's own transactions.
  const feesInBlock = new Map<number, bigint>();
  for (const [hash, tx] of Object.entries(state.txs)) {
    if (tx.from !== wallet) continue;
    const fee = BigInt(tx.feeWei);
    feesInBlock.set(tx.block, (feesInBlock.get(tx.block) ?? BigInt(0)) + fee);
    const e = events.get(hash);
    if (e) e.gasNative = units(fee, 18);
  }
  // Native HYPE moved in each active block = balance change + the gas it paid there.
  for (const [blockStr, info] of Object.entries(state.blockInfo)) {
    const block = Number(blockStr);
    const moved = BigInt(info.after) - BigInt(info.before) + (feesInBlock.get(block) ?? BigInt(0));
    const amount = units(moved < BigInt(0) ? -moved : moved, 18);
    if (amount < 1e-9) continue;
    const hash = blockFirstTx.get(block);
    const e = hash && events.get(hash);
    if (!e) continue;
    const leg: Leg = { token: NATIVE, amount, usd: null };
    if (moved > BigInt(0)) e.in.push(leg); else e.out.push(leg);
  }
  for (const e of events.values()) {
    if (e.in.length && e.out.length) e.type = "swap";
    else if (e.in.length && e.type !== "mint") e.type = "transfer_in";
    else if (e.out.length) e.type = "transfer_out";
  }
  return [...events.values()]
    .filter((e) => e.timestamp >= sinceTs && e.timestamp <= untilTs && (e.in.length || e.out.length || e.gasNative))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export const elysiumRpcAdapter: ChainAdapter = {
  id: "elysium-rpc",
  family: "evm",
  chains: ["elysium"],
  isConfigured: () => true,
  async fetchEvents(address: string, opts: FetchOptions): Promise<FetchResult> {
    const wallet = normalizeAddress(address).toLowerCase();
    const state: State = (opts.resume as State | undefined) ?? { logs: null, blocks: [], next: 0, blockInfo: {}, txs: {}, meta: {}, requests: 0 };
    const until = opts.untilTs ?? Math.floor(Date.now() / 1000);
    const timeLeft = () => !opts.deadline || Date.now() < opts.deadline - 15_000;

    // 1. Every token log touching the wallet, whole chain (filtered to the period at the end).
    if (!state.logs) {
      opts.onProgress?.({ chain: "elysium", fetched: 0, message: "Reading Elysium token history" });
      const [head] = await rpcBatch<string>([{ method: "eth_blockNumber", params: [] }], state);
      const top = parseInt(head, 16);
      const w = pad(wallet);
      // One after another: whole-chain log searches are heavy for the free RPC.
      const sent = await logsFor([TRANSFER, w], 0, top, state);
      const received = await logsFor([TRANSFER, null, w], 0, top, state);
      const approved = await logsFor([APPROVAL, w], 0, top, state);
      const seen = new Set<string>();
      state.logs = [...sent, ...received, ...approved].filter((l) => {
        const k = `${l.transactionHash}:${l.logIndex}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      state.blocks = [...new Set(state.logs.map((l) => parseInt(l.blockNumber, 16)))].sort((a, b) => a - b);
      await tokenMeta([...new Set(state.logs.filter((l) => l.topics[0] === TRANSFER && l.topics.length === 3).map((l) => l.address.toLowerCase()))], state);
    }

    // 2. Per active block: time and HYPE balance around it. Per transaction: sender and gas.
    const txsByBlock = new Map<number, string[]>();
    for (const l of state.logs) {
      const b = parseInt(l.blockNumber, 16), h = l.transactionHash.toLowerCase();
      const list = txsByBlock.get(b) ?? [];
      if (!list.includes(h)) list.push(h);
      txsByBlock.set(b, list);
    }
    const perCall = 3;
    while (state.next < state.blocks.length && timeLeft()) {
      const part = state.blocks.slice(state.next, state.next + Math.floor(BATCH / perCall));
      const calls: Call[] = part.flatMap((b) => [
        { method: "eth_getBlockByNumber", params: [hex(b), false] },
        { method: "eth_getBalance", params: [wallet, hex(b - 1)] },
        { method: "eth_getBalance", params: [wallet, hex(b)] },
      ]);
      const res = await rpcBatch<unknown>(calls, state);
      part.forEach((b, k) => {
        const blk = res[k * 3] as { timestamp: string } | null;
        state.blockInfo[b] = { ts: blk ? parseInt(blk.timestamp, 16) : 0, before: (res[k * 3 + 1] as string) ?? "0x0", after: (res[k * 3 + 2] as string) ?? "0x0" };
      });
      const hashes = part.flatMap((b) => txsByBlock.get(b) ?? []);
      for (let i = 0; i < hashes.length; i += BATCH) {
        const hs = hashes.slice(i, i + BATCH);
        const receipts = await rpcBatch<{ from: string; gasUsed: string; effectiveGasPrice?: string; blockNumber: string } | null>(
          hs.map((h) => ({ method: "eth_getTransactionReceipt", params: [h] })), state);
        hs.forEach((h, k) => {
          const r = receipts[k];
          if (!r) return;
          state.txs[h] = { block: parseInt(r.blockNumber, 16), from: r.from.toLowerCase(), feeWei: (BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice ?? "0x0")).toString() };
        });
      }
      state.next += part.length;
      opts.onProgress?.({ chain: "elysium", fetched: state.next, message: `Reading Elysium history (${state.next} of ${state.blocks.length} blocks)` });
    }
    if (state.next < state.blocks.length) return { events: [], truncated: false, requests: state.requests, partial: true, resume: state };

    // 3. Holdings now.
    const balances: Record<string, number> = {};
    let balancesVerified = false;
    const notes = ["Elysium history is read from the chain's public RPC. Swaps are inferred from each transaction's token and HYPE flows; complex router trades may be approximate."];
    if (!opts.untilTs) {
      try {
        const tokens = Object.keys(state.meta).filter((t) => state.meta[t].decimals >= 0);
        for (let i = 0; i < tokens.length; i += BATCH) {
          const part = tokens.slice(i, i + BATCH);
          const res = await ethCalls(part.map((t) => ({ method: "eth_call", params: [{ to: t, data: `0x70a08231${pad(wallet).slice(2)}` }, "latest"] })), state);
          part.forEach((t, k) => {
            const r = res[k];
            const amount = units(BigInt(r && r !== "0x" ? r.slice(0, 66) : "0x0"), state.meta[t].decimals);
            if (amount > 0) balances[`elysium:${t}`] = amount;
          });
        }
        const [hype] = await rpcBatch<string>([{ method: "eth_getBalance", params: [wallet, "latest"] }], state);
        const h = units(BigInt(hype), 18);
        if (h > 0) balances["elysium:native"] = h;
        balancesVerified = true;
      } catch {
        notes.push("Current Elysium holdings could not be verified; open position values may be incomplete.");
      }
    }
    const skipped = Object.values(state.meta).filter((m) => m.decimals < 0).length;
    if (skipped) notes.push(`${skipped} contract${skipped === 1 ? "" : "s"} without standard token decimals ${skipped === 1 ? "was" : "were"} left out.`);
    const events = normalizeElysiumRpc(wallet, state, opts.sinceTs, until);
    return { events, truncated: false, requests: state.requests, balances: balancesVerified ? balances : undefined, balancesVerified, notes };
  },
};
