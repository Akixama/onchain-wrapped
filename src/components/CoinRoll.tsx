"use client";

import { useMemo, useState } from "react";
import type { WrappedStats } from "@/lib/engine/stats";
import { CHAIN_NAME, usd } from "./format";

type Coin = NonNullable<WrappedStats["coinRoll"]>[number];
const PAGE = 150; // big wallets have thousands of coins: draw them a page at a time

function explorer(chain: string, address: string): string | null {
  if (chain === "elysium") return `https://elysium.kinetiq.xyz/explorer/address/${address}`;
  if (chain === "solana") return `https://solscan.io/token/${address}`;
  return null;
}

export function CoinRoll({ coins }: { coins: Coin[] }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const shown = useMemo(() => coins.filter((coin) =>
    `${coin.symbol} ${coin.address} ${CHAIN_NAME[coin.chain] ?? coin.chain}`.toLowerCase().includes(query.trim().toLowerCase())), [coins, query]);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold">Your coin roll call</h2>
          <p className="mt-1 text-sm text-fg-2">Tokens with a buy or sell in this Wrapped period. Search by name or contract.</p>
        </div>
        <span className="text-sm text-fg-3">{shown.length} of {coins.length} tokens</span>
      </div>
      <label className="block text-sm text-fg-2">
        Find a token
        <input value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} placeholder="Symbol or contract address"
          className="mt-2 w-full rounded-xl border border-line bg-ink-2 px-4 py-3 text-fg outline-none focus:border-fg-3" />
      </label>
      <div className="divide-y divide-line rounded-2xl border border-line bg-ink-2">
        {shown.slice(0, limit).map((coin) => {
          const href = explorer(coin.chain, coin.address);
          return <article key={`${coin.chain}:${coin.address}`} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="font-display text-lg font-bold">{coin.symbol || "Unknown token"}</h3>
                <span className="text-xs text-fg-3">{CHAIN_NAME[coin.chain] ?? coin.chain}</span>
              </div>
              <p className="mt-1 text-xs text-fg-2">{coin.buys} buys · {coin.sells} sells · first seen {new Date(coin.firstTs * 1000).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" })}</p>
              {href ? <a href={href} target="_blank" rel="noreferrer" className="mt-1 block truncate font-mono text-xs text-fg-3 underline underline-offset-2 hover:text-fg">{coin.address} ↗</a>
                : <p className="mt-1 truncate font-mono text-xs text-fg-3">{coin.address}</p>}
            </div>
            <div className="sm:text-right">
              <p className={`font-display text-xl font-bold ${coin.priced ? coin.pnlUsd >= 0 ? "text-emerald-300" : "text-rose-300" : "text-fg-2"}`}>{coin.priced ? usd(coin.pnlUsd, { sign: true }) : "Price unavailable"}</p>
              <p className="text-xs text-fg-3">{coin.partialHistory ? "Partial history · " : ""}estimated result</p>
            </div>
          </article>;
        })}
        {shown.length > limit && (
          <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="w-full p-4 text-sm text-fg-2 transition-colors hover:text-fg">
            Show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}
          </button>
        )}
        {shown.length === 0 && <p className="p-6 text-sm text-fg-2">No matching token in this Wrapped period. Check the chain, wallet, or contract address.</p>}
      </div>
      <p className="text-xs leading-5 text-fg-3">A missing token here is not proof you never owned it. This list covers the selected chain and period, and depends on indexed transfers and swap detection. Dollar results use estimated public prices.</p>
    </div>
  );
}
