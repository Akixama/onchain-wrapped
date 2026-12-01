import type { Metadata } from "next";
import { TipFab } from "@/components/TipJar";
import { PageHero, SectionTitle, SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import data from "@/data/runners-2026.json";
import { RUNNER_LORE } from "@/data/runners-lore";

export const metadata: Metadata = {
  title: "The $50M–$500M runners of 2026 · Wrapped Onchain",
  description: "Solana coins launched in 2026 that peaked between $50M and $500M, and Elysium coins that peaked between $1M and $30M, ranked by peak market cap.",
};

type Runner = (typeof data.coins)[number];
const DAY = 86_400_000;
const fmtDate = (ts: number) => new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const money = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : `$${Math.round(n / 1e3)}k`);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-6)}`;
const where = (r: Runner) => (r.pumpfun ? "Pump.fun" : r.bonk ? "LetsBonk" : r.chain === "elysium" ? "Elysium" : "Solana");
const explorer = (r: Runner) =>
  r.address ? (r.chain === "solana" ? `https://solscan.io/token/${r.address}` : `https://elysium.kinetiq.xyz/explorer/address/${r.address}`) : null;
const link = "underline underline-offset-2 hover:text-fg";

function Card({ r, rank }: { r: Runner; rank: number }) {
  const lore = RUNNER_LORE[r.id];
  const toPeak = r.peakTs ? Math.max(0, Math.round((r.peakTs - r.launchedTs) / DAY)) : null;
  const ex = explorer(r);
  return (
    <article className="rounded-2xl border border-line bg-ink-2 p-5 sm:p-7">
      <div className="flex flex-wrap items-start gap-4 sm:flex-nowrap">
        <span className="w-12 shrink-0 font-display text-3xl font-semibold tabular-nums text-fg-3">#{rank}</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={r.image} alt="" width={56} height={56} loading="lazy" className="h-14 w-14 shrink-0 rounded-full bg-ink-3 object-cover" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-2xl font-semibold">{r.name}</h3>
          <p className="truncate text-sm text-fg-2">${r.symbol} · {where(r)}{r.address ? <> · <span className="font-mono">{short(r.address)}</span></> : null}</p>
        </div>
        <div className="ml-auto text-right">
          <div className="font-mono text-3xl font-medium tabular-nums tracking-[-0.02em]">~{money(r.peakMc)}</div>
          <div className="text-xs text-fg-3">peak market cap</div>
        </div>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <dl className="grid grid-cols-2 gap-3 self-start">
          <Tile k="Launched" v={fmtDate(r.launchedTs)} sub={where(r)} />
          <Tile k="Peaked" v={r.peakTs ? fmtDate(r.peakTs) : "—"} sub={`${money(r.peakMc)} market cap`} />
          <Tile k="Time to peak" v={toPeak == null ? "—" : `${toPeak} day${toPeak === 1 ? "" : "s"}`} />
          <Tile k="Now" v={r.nowMc ? money(r.nowMc) : "—"} sub={r.nowMc ? `${Math.round((r.nowMc / r.peakMc) * 100)}% of peak` : undefined} />
        </dl>
        <div className="space-y-4 text-fg-2">
          {lore
            ? <p><span className="mr-2 rounded-md border border-line px-2 py-0.5 text-xs font-semibold text-fg">Lore</span>{lore.lore}</p>
            : <p className="text-sm text-fg-3">No checked background story for this one yet. The numbers come from market data.</p>}
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            <span className="text-fg-3">Sources:</span>
            <a className={link} href={`https://www.coingecko.com/en/coins/${r.id}`} target="_blank" rel="noopener noreferrer">CoinGecko</a>
            {r.chain === "solana" && r.address && <a className={link} href={`https://dexscreener.com/solana/${r.address}`} target="_blank" rel="noopener noreferrer">DexScreener</a>}
            {ex && <a className={link} href={ex} target="_blank" rel="noopener noreferrer">Explorer</a>}
            {lore?.sources.map(([label, url]) => <a key={url} className={link} href={url} target="_blank" rel="noopener noreferrer">{label}</a>)}
          </p>
        </div>
      </div>
    </article>
  );
}

function Tile({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-line bg-ink-1 px-4 py-3">
      <dt className="text-xs text-fg-3">{k}</dt>
      <dd className="mt-1 font-display text-lg font-semibold">{v}</dd>
      {sub && <dd className="text-xs text-fg-3">{sub}</dd>}
    </div>
  );
}

const BAND = { solana: "$50M and $500M", elysium: "$1M and $30M" } as const;

function Board({ chain, title, empty }: { chain: "solana" | "elysium"; title: string; empty: string }) {
  const list = data.coins.filter((c) => c.chain === chain);
  return (
    <section id={chain} className="scroll-mt-20 space-y-6">
      <SectionTitle sub={`${list.length} coin${list.length === 1 ? "" : "s"} launched in 2026 that peaked between ${BAND[chain]}.`}>{title}</SectionTitle>
      {list.length ? list.map((r, i) => <Card key={r.id} r={r} rank={i + 1} />) : <p className="text-fg-2">{empty}</p>}
    </section>
  );
}

export default function Runners() {
  const built = fmtDate(Date.parse(data.builtAt));
  return (
    <main className="min-h-[100dvh] bg-ink-1 text-fg">
      <SiteHeader />
      <PageHero title={<>The $50M–$500M<br />runners of 2026.</>}
        sub={`Coins launched this year that peaked between $50M and $500M on Solana, and between $1M and $30M on Elysium, ranked by peak market cap. Updated ${built}.`}>
        <div className="flex flex-wrap gap-2">
          <a href="#solana" className="rounded-lg bg-fg px-4 py-2 text-sm font-medium text-ink-0 transition-colors hover:bg-white">Solana</a>
          <a href="#elysium" className="rounded-lg border border-line bg-ink-2 px-4 py-2 text-sm font-medium transition-colors hover:bg-ink-3">Elysium</a>
        </div>
      </PageHero>
      <div className="mx-auto max-w-6xl space-y-20 px-4 py-16 sm:px-8 sm:py-24">
        <div className="rounded-2xl border border-dashed border-[rgb(238_240_245/0.2)] p-5 text-sm text-fg-2">
          <b className="text-fg">Read the number carefully:</b> peak market cap here is the all-time-high price times the coin&apos;s total supply
          (fully diluted), from CoinGecko. Sites that count only circulating supply show lower numbers. Launch is the coin&apos;s first trading pair (on Elysium, its first CoinGecko price). Only coins CoinGecko lists are included, so very new or unlisted coins can be missing. Market data, not financial advice.
        </div>
        <Board chain="solana" title="Solana." empty="No Solana coins in range yet." />
        <Board chain="elysium" title="Elysium." empty="No Elysium coin has peaked between $1M and $30M yet." />
      </div>
      <SiteFooter />
      <TipFab />
    </main>
  );
}
