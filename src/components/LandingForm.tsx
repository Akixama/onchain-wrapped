"use client";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { EVM_ENABLED, type WrappedChain } from "@/lib/site";
import type { Timeframe } from "@/lib/core/types";
import { TIMEFRAME_LABEL } from "@/components/format";

const MAX = 6;
const SOLANA_ONLY_MSG = "Only Solana wallets work here. Paste a Solana address or .sol name.";
const looksValid = (s: string, chain: WrappedChain) => chain === "elysium" ? /^0x[a-fA-F0-9]{40}$/.test(s) :
  EVM_ENABLED
    ? /^0x[a-fA-F0-9]{40}$/.test(s) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) || /^[^\s]+\.[a-z0-9]+$/i.test(s)
    : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) || /^[a-z0-9-_.]+\.(sol|sns)$/i.test(s);

export function LandingForm({ variant = "full", initialView = "all", lockView = false }: { variant?: "full" | "hero"; initialView?: "all" | "pump"; lockView?: boolean } = {}) {
  const router = useRouter();
  const [chain, setChain] = useState<WrappedChain>("solana");
  const [wallets, setWallets] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [timeframe, setTimeframe] = useState<Timeframe>("12m");
  // What to open when it's ready: the full story, or just the Pump.fun Wrapped page. Same lookup either way.
  const [view, setView] = useState<"all" | "pump">(initialView);
  // Custom range ("YYYY-MM-DD"). Filled when Custom is picked: the page is pre-rendered, where "today" isn't available.
  const [range, setRange] = useState<{ from: string; to: string; min: string; max: string } | null>(null);
  const pickCustom = () => {
    const day = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 10);
    setRange((r) => r ?? { from: day(90 * 864e5), to: day(0), min: day(365 * 864e5), max: day(0) });
    setTimeframe("custom");
  };
  const rangeBody = timeframe === "custom" && range ? { from: range.from, to: range.to } : {};
  const [busy, setBusy] = useState(false);
  // "Starting…" while the request runs and the story page loads. A transition ends by itself once
  // we've navigated, so coming back to this page (kept alive in the background) shows the button again.
  const [navigating, startNav] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState<{ key: string; checking?: boolean; needed?: number; capacity?: number; fits?: boolean } | null>(null);

  // Before the lookup: is this a bot-flooded wallet too big for today's free data budget?
  const candidates = [...new Set([...wallets, ...draft.split(/[\s,;]+/).filter(Boolean)])].filter((w) => looksValid(w, chain)).slice(0, MAX);
  const sizeKey = `${chain}:${timeframe}${timeframe === "custom" && range ? `:${range.from}:${range.to}` : ""}|${candidates.join(",")}`;
  useEffect(() => {
    if (chain !== "solana" || !candidates.length) return;
    let live = true;
    const t = setTimeout(async () => {
      setSize({ key: sizeKey, checking: true });
      try {
        const r = await fetch("/api/estimate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: candidates, timeframe, ...rangeBody }) });
        const j = await r.json();
        if (live) setSize(typeof j.needed === "number" ? { key: sizeKey, needed: j.needed, capacity: j.capacity, fits: j.fits } : null);
      } catch {
        if (live) setSize(null);
      }
    }, 700);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizeKey, chain]);

  const addFrom = (text: string) => {
    const parts = text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return;
    setWallets((w) => [...new Set([...w, ...parts])].slice(0, MAX));
    setDraft("");
    setError(null);
  };

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const all = [...new Set([...wallets, ...draft.split(/[\s,;]+/).filter(Boolean)])].slice(0, MAX);
    if (!all.length) return setError(chain === "elysium" ? "Paste an Elysium 0x wallet address." : EVM_ENABLED ? "Paste a wallet address, ENS or .sol name." : "Paste a Solana wallet address or .sol name.");
    const bad = all.find((w) => !looksValid(w, chain));
    if (bad) return setError(chain === "solana" && !EVM_ENABLED && (/^0x/i.test(bad) || /\.eth$/i.test(bad)) ? SOLANA_ONLY_MSG : `"${bad}" doesn't look like a wallet.`);
    if (timeframe === "custom" && (!range || range.from > range.to)) return setError("Pick a start date on or before the end date.");
    if (timeframe === "custom" && range && (range.from < range.min || range.to > range.max)) return setError("Pick dates within the last 12 months.");
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/wrapped", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: all, chain, timeframe, ...rangeBody }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Something went wrong.");
      setBusy(false);
      startNav(() => router.push(chain === "solana" && view === "pump" ? `/w/${j.id}?view=pump` : `/w/${j.id}`));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const seg = (on: boolean) =>
    `rounded-lg transition-colors duration-150 ${on ? "bg-ink-3 text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" : "text-fg-2 hover:text-fg"}`;
  const hero = variant === "hero";
  const chainToggle = !lockView && (
    <div className="inline-flex gap-1 rounded-xl border border-line bg-ink-0/80 p-1 text-xs" role="radiogroup" aria-label="Choose a chain">
      {([["solana", "Solana"], ["elysium", "Elysium"]] as const).map(([value, label]) => (
        <button key={value} type="button" role="radio" aria-checked={chain === value}
          onClick={() => { setChain(value); setWallets([]); setDraft(""); setSize(null); setError(null); setView("all"); }}
          className={`${seg(chain === value)} h-8 px-3`}>{label}</button>
      ))}
    </div>
  );
  const chainInfo = chain === "elysium" && !lockView && (
    <div className="rounded-xl border border-[rgb(201_162_245/0.25)] bg-[rgb(201_162_245/0.07)] px-4 py-3 text-left text-sm leading-6 text-fg-2">
      <p className="font-display font-semibold text-fg">Kinetiq Elysium</p>
      <p>An EVM chain with HYPE for gas. Mainnet chain ID: <span className="font-mono text-fg">99901</span>.</p>
      <p className="mt-1 text-xs leading-5">Your Wrapped reads transfers and transaction fees from Bitquery. Swaps are inferred from token flows; dollar values are estimates. Some small tokens have no reliable price or chart.</p>
      <a href="https://elysium.kinetiq.xyz/docs/connecting-to-elysium" target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-accent-ink underline underline-offset-2">About the network ↗</a>
    </div>
  );
  const label = busy || navigating ? "Starting…" : hero
    ? (chain === "solana" && view === "pump" ? "Wrap my pump.fun" : "Wrap it")
    : (chain === "solana" && view === "pump" ? "Wrap my pump.fun " : "Wrap my ") + (timeframe === "12m" ? "year" : timeframe === "custom" ? "dates" : TIMEFRAME_LABEL[timeframe].toLowerCase());

  const chips = wallets.length > 0 && (
    <div className={`flex flex-wrap gap-2 ${hero ? "pl-2" : "px-3 pt-3"}`}>
      {wallets.map((w) => (
        <span key={w} className="inline-flex max-w-full items-center gap-1 rounded-md bg-ink-3 py-1 pl-2 pr-1 font-mono text-xs">
          <span className="truncate">{w.length > 16 ? `${w.slice(0, 6)}…${w.slice(-4)}` : w}</span>
          <button type="button" aria-label={`Remove ${w}`} onClick={() => setWallets((x) => x.filter((y) => y !== w))}
            className="grid h-5 w-5 place-items-center rounded text-fg-3 transition-colors hover:bg-ink-2 hover:text-fg"><X className="h-3.5 w-3.5" strokeWidth={1.5} /></button>
        </span>
      ))}
    </div>
  );
  const input = (
    <input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onPaste={(e) => { const t = e.clipboardData.getData("text"); if (/[\s,;]/.test(t.trim())) { e.preventDefault(); addFrom(t); } }}
      onKeyDown={(e) => {
        if ((e.key === "Enter" && draft.trim() && wallets.length) || e.key === "," || e.key === " ") { e.preventDefault(); addFrom(draft); }
        if (e.key === "Backspace" && !draft && wallets.length) setWallets((w) => w.slice(0, -1));
      }}
      onBlur={() => draft.trim() && addFrom(draft)}
      placeholder={wallets.length ? "Add another wallet (optional)" : chain === "elysium" ? "Elysium 0x wallet address" : (EVM_ENABLED ? "Wallet address, vitalik.eth or toly.sol" : hero ? "Solana wallet or .sol name" : "Solana wallet address or toly.sol")}
      aria-label="Wallet address or name"
      autoComplete="off" autoCapitalize="off" spellCheck={false}
      className={`h-12 w-full min-w-0 bg-transparent px-4 text-base outline-none placeholder:text-fg-3 ${hero ? "flex-1 basis-40" : ""}`}
    />
  );
  const submitBtn = (
    <button disabled={busy || navigating}
      className={`rounded-xl bg-accent font-display font-medium text-white transition-[transform,opacity,background-color] duration-150 hover:bg-accent-hover active:scale-[0.98] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink ${hero ? "accent-glow h-12 shrink-0 px-6 text-[16px]" : "h-12 w-full text-[17px] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"}`}>
      {label}
    </button>
  );
  const viewToggle = !lockView && chain === "solana" && (
    hero ? (
      <div className="flex gap-1 rounded-xl border border-line bg-ink-0/80 p-1 text-xs" role="radiogroup" aria-label="What to see">
        {([["all", "Full Wrapped"], ["pump", "Pump.fun only"]] as const).map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={`${seg(view === v)} h-8 px-3`}>{l}</button>
        ))}
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-ink-0 p-1 text-sm" role="radiogroup" aria-label="What to see">
        {([["all", "Full Wrapped", "Everything you traded"], ["pump", "Pump.fun Wrapped", "Just your pump.fun coins"]] as const).map(([v, l, hint]) => (
          <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={`${seg(view === v)} px-3 py-2 text-left`}>
            <span className="block font-medium leading-5">{l}</span>
            <span className="block text-xs leading-4 text-fg-3">{hint}</span>
          </button>
        ))}
      </div>
    )
  );
  const timeframeRow = (
    <div className={`flex flex-wrap gap-1 rounded-xl border border-line p-1 text-sm ${hero ? "bg-ink-0/80" : "bg-ink-0"}`} role="radiogroup" aria-label="Timeframe">
      {([["1m", "1M"], ["3m", "3M"], ["6m", "6M"], ["12m", "1Y"]] as const).map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={timeframe === v} aria-label={TIMEFRAME_LABEL[v]} onClick={() => setTimeframe(v)}
          className={`${seg(timeframe === v)} h-8 px-3 font-mono text-xs sm:px-4`}>{l}</button>
      ))}
      <button type="button" role="radio" aria-checked={timeframe === "custom"} aria-label="Custom dates" onClick={pickCustom}
        className={`${seg(timeframe === "custom")} h-8 px-3 text-xs sm:px-4`}>Custom</button>
    </div>
  );
  const extras = (
    <>
      {timeframe === "custom" && range && (
        <div className="grid grid-cols-2 gap-3 text-left text-sm">
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="space-y-1">
              <span className="block text-xs text-fg-2">{k === "from" ? "From" : "To"}</span>
              <input type="date" value={range[k]} min={range.min} max={range.max} required
                onChange={(e) => setRange({ ...range, [k]: e.target.value })}
                className="h-10 w-full rounded-lg border border-line bg-ink-2 px-3 font-mono text-fg [color-scheme:dark]" />
            </label>
          ))}
        </div>
      )}
      {size?.key === sizeKey && size.checking && <p className="text-center text-xs text-fg-3">Checking wallet size…</p>}
      {size?.key === sizeKey && !size.checking && size.fits === false && (
        <p role="status" className="rounded-xl border border-[rgb(229_180_84/0.2)] bg-[rgb(229_180_84/0.08)] px-4 py-3 text-left text-sm text-[#e5c07b]">
          {size.capacity! < 1000
            ? <>This wallet is flooded with bot transactions and today&apos;s free data is used up. Try again tomorrow for a full result.</>
            : <>Big wallet: it has more transactions in this period than today&apos;s free data can read (about {Math.round(size.capacity! / 1000).toLocaleString()}k). Pick a shorter period to get it all now, or the result will be partial.</>}
        </p>
      )}
      {error && <p role="alert" className="text-center text-sm text-neg">{error}</p>}
    </>
  );

  if (hero) {
    return (
      <form onSubmit={submit} className="space-y-3">
        {chainToggle}
        {chainInfo}
        <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-line bg-ink-2/85 p-1.5 backdrop-blur transition-colors duration-150 focus-within:border-[rgb(201_162_245/0.5)]">
          {chips}
          {input}
          {submitBtn}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {viewToggle}
          {timeframeRow}
        </div>
        {extras}
        <p className="text-center text-xs text-fg-3">Public wallet address only. Never enter a seed phrase or private key.</p>
      </form>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      {chainToggle}
      {chainInfo}
      {viewToggle}
      <div className="rounded-xl border border-line bg-ink-2 transition-colors duration-150 focus-within:border-[rgb(201_162_245/0.5)]">
        {chips}
        {input}
      </div>
      <div className="flex items-center justify-between gap-3">
        {timeframeRow}
        <span className="font-mono text-xs text-fg-3">{wallets.length}/{MAX} wallets</span>
      </div>
      {extras}
      {submitBtn}
      <p className="text-xs text-fg-3">Public wallet address only. Never enter a seed phrase or private key.</p>
      <p className="text-xs leading-5 text-fg-3">{chain === "elysium" ? "Elysium mainnet · chain 99901 · HYPE gas. Add up to six 0x wallets." : "Got more than one wallet? Add them all. Transfers between your own wallets don’t count as trades."}</p>
    </form>
  );
}
