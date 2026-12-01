import type { ChainAdapter, FetchOptions, FetchResult, Leg, TokenRef, UnifiedEvent } from "../core/types";
import { fetchJson, sleep } from "../infra/http";
import { kv } from "../infra/kv";

// Bitquery's combined Elysium dataset includes history from chain genesis. It indexes both
// native HYPE and ERC-20 transfers, including USD values when a token has a priced pool.
const ENDPOINT = "https://streaming.bitquery.io/graphql";
const PAGE = 500;
const ZERO = "0x0000000000000000000000000000000000000000";

interface TransferRow {
  Block: { Time: string };
  Transaction: { Hash: string };
  Transfer: {
    Amount: string;
    AmountInUSD?: string | null;
    Sender: string;
    Receiver: string;
    Currency: { Symbol?: string; Name?: string; SmartContract?: string; Native?: boolean; Decimals?: number; Fungible?: boolean };
  };
}
interface TransactionRow {
  Block: { Time: string };
  Transaction: { Hash: string };
  Fee?: { SenderFee?: string | null; SenderFeeInUSD?: string | null };
}
interface BalanceRow {
  Currency: { SmartContract?: string; Native?: boolean };
  Balance: { Amount: string; AmountInUSD?: string | null };
}
interface State {
  transfers: TransferRow[];
  transactions: TransactionRow[];
  transferOffset: number;
  transactionOffset: number;
  transferDone: boolean;
  transactionDone: boolean;
  requests: number;
}

function query(address: string, since: number, until: number, kind: "transfers" | "transactions", offset: number) {
  const span = `Block: {Time: {since: ${JSON.stringify(new Date(since * 1000).toISOString())}, till: ${JSON.stringify(new Date(until * 1000).toISOString())}}}`;
  const filter = kind === "transfers"
    ? `any: [{Transfer: {Sender: {is: ${JSON.stringify(address)}}}}, {Transfer: {Receiver: {is: ${JSON.stringify(address)}}}}], ${span}`
    : `Transaction: {From: {is: ${JSON.stringify(address)}}, Type: {ne: 106}}, ${span}`;
  const fields = kind === "transfers"
    ? "Transfer { Amount AmountInUSD Sender Receiver Currency { Symbol Name SmartContract Native Decimals Fungible } }"
    : "Fee { SenderFee SenderFeeInUSD }";
  return `{ EVM(network: elysium, dataset: combined) { rows: ${kind === "transfers" ? "Transfers" : "Transactions"}(where: {${filter}}, orderBy: {descending: Block_Time}, limit: {count: ${PAGE}, offset: ${offset}}) { Block { Time } Transaction { Hash } ${fields} } } }`;
}

async function bitquery<T>(source: string): Promise<T[]> {
  const key = process.env.BITQUERY_API_KEY;
  if (!key) throw new Error("Elysium needs BITQUERY_API_KEY (see .env.example).");
  // Bitquery's free plan allows 10 requests/minute. Limit to five per UTC minute across
  // serverless instances, leaving room for a boundary burst and manual queries.
  for (;;) {
    const minute = Math.floor(Date.now() / 60_000);
    if (await kv().incr(`bitquery:minute:${minute}`, 120) <= 5) break;
    await sleep((minute + 1) * 60_000 - Date.now() + 250);
  }
  const body = await fetchJson<{ data?: { EVM?: { rows?: T[] } }; errors?: { message: string }[] }>("bitquery", ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query: source }),
    endpoint: "graphql",
  }, 0);
  if (body.errors?.length) throw new Error(`Elysium data request failed: ${body.errors[0].message}`);
  if (!body.data?.EVM?.rows) throw new Error("Elysium data response had no history rows.");
  return body.data.EVM.rows;
}

function token(row: TransferRow): TokenRef {
  const c = row.Transfer.Currency;
  const native = c.Native || !c.SmartContract || c.SmartContract.toLowerCase() === ZERO;
  return {
    chain: "elysium",
    address: native ? "native" : c.SmartContract!.toLowerCase(),
    symbol: native ? "HYPE" : c.Symbol || "TOKEN",
    name: c.Name,
    decimals: native ? 18 : c.Decimals,
  };
}

function balanceQuery(address: string) {
  return `{ EVM(network: elysium) { rows: Balances(where: {Balance: {Address: {is: ${JSON.stringify(address)}}}}, limit: {count: 1000}) { Currency { SmartContract Native } Balance { Amount AmountInUSD } } } }`;
}

export function normalizeElysium(address: string, transfers: TransferRow[], transactions: TransactionRow[]): UnifiedEvent[] {
  const wallet = address.toLowerCase();
  const grouped = new Map<string, UnifiedEvent>();
  const get = (hash: string, time: string) => {
    const id = hash.toLowerCase();
    let event = grouped.get(id);
    if (!event) {
      event = { id: `elysium:${id}:${wallet}`, wallet, chain: "elysium", timestamp: Math.floor(Date.parse(time) / 1000), txHash: id,
        type: "other", in: [], out: [], gasUsd: null, gasNative: 0 };
      grouped.set(id, event);
    }
    return event;
  };
  for (const row of transfers) {
    const t = row.Transfer;
    if (t.Currency.Fungible === false) continue;
    const amount = Number(t.Amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const sender = t.Sender.toLowerCase(), receiver = t.Receiver.toLowerCase();
    if (sender === wallet && receiver === wallet) continue;
    const event = get(row.Transaction.Hash, row.Block.Time);
    const leg: Leg = { token: token(row), amount, usd: t.AmountInUSD == null ? null : Number(t.AmountInUSD),
      counterparty: sender === wallet ? receiver : sender };
    if (receiver === wallet) event.in.push(leg);
    if (sender === wallet) event.out.push(leg);
    if (sender === ZERO && receiver === wallet) event.type = "mint";
  }
  for (const row of transactions) {
    const event = get(row.Transaction.Hash, row.Block.Time);
    event.gasNative = Number(row.Fee?.SenderFee ?? 0) || 0;
    event.gasUsd = row.Fee?.SenderFeeInUSD == null ? null : Number(row.Fee.SenderFeeInUSD);
  }
  for (const event of grouped.values()) {
    if (event.in.length && event.out.length) event.type = "swap";
    else if (event.in.length && event.type !== "mint") event.type = "transfer_in";
    else if (event.out.length) event.type = "transfer_out";
  }
  return [...grouped.values()].sort((a, b) => a.timestamp - b.timestamp);
}

export const elysiumAdapter: ChainAdapter = {
  id: "elysium-bitquery",
  family: "evm",
  chains: ["elysium"],
  isConfigured: () => !!process.env.BITQUERY_API_KEY,
  async fetchEvents(address: string, opts: FetchOptions): Promise<FetchResult> {
    const wallet = address.toLowerCase();
    const state: State = (opts.resume as State | undefined) ?? {
      transfers: [], transactions: [], transferOffset: 0, transactionOffset: 0,
      transferDone: false, transactionDone: false, requests: 0,
    };
    const until = opts.untilTs ?? Math.floor(Date.now() / 1000);
    let truncated = false;
    while ((!state.transferDone || !state.transactionDone) && (!opts.deadline || Date.now() < opts.deadline - 15_000)) {
      if (!state.transferDone) {
        const rows = await bitquery<TransferRow>(query(wallet, opts.sinceTs, until, "transfers", state.transferOffset));
        state.transfers.push(...rows);
        state.transferOffset += rows.length;
        state.transferDone = rows.length < PAGE;
        state.requests++;
      } else {
        const rows = await bitquery<TransactionRow>(query(wallet, opts.sinceTs, until, "transactions", state.transactionOffset));
        state.transactions.push(...rows);
        state.transactionOffset += rows.length;
        state.transactionDone = rows.length < PAGE;
        state.requests++;
      }
      opts.onProgress?.({ chain: "elysium", fetched: state.transferOffset + state.transactionOffset });
      if (state.transferOffset + state.transactionOffset >= opts.maxTxs) { truncated = true; break; }
    }
    if (!truncated && (!state.transferDone || !state.transactionDone))
      return { events: [], truncated: false, requests: state.requests, partial: true, resume: state };
    const currentPrices: Record<string, number> = {};
    const balances: Record<string, number> = {};
    let balancesVerified = false;
    const notes = ["Elysium swaps are inferred from wallet token flows in each transaction; complex router trades may be approximate."];
    if (!opts.untilTs) {
      try {
        const rows = await bitquery<BalanceRow>(balanceQuery(wallet));
        for (const row of rows) {
          const address = row.Currency.Native || !row.Currency.SmartContract ? "native" : row.Currency.SmartContract.toLowerCase();
          const key = `elysium:${address}`;
          const amount = Number(row.Balance.Amount);
          const value = Number(row.Balance.AmountInUSD);
          if (!Number.isFinite(amount) || amount <= 0) continue;
          balances[key] = amount;
          if (row.Balance.AmountInUSD != null && Number.isFinite(value) && value > 0) currentPrices[key] = value / amount;
        }
        state.requests++;
        balancesVerified = true;
      } catch {
        notes.push("Current Elysium holdings could not be verified; open position values may be incomplete.");
      }
    }
    return {
      events: normalizeElysium(wallet, state.transfers, state.transactions),
      truncated,
      requests: state.requests,
      currentPrices,
      balances: balancesVerified ? balances : undefined,
      balancesVerified,
      notes,
    };
  },
};
