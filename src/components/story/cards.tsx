"use client";
import { motion } from "motion/react";
import { Children, isValidElement, useCallback, useEffect, useState, type ReactNode } from "react";
import { GT_NETWORK } from "@/lib/gecko";
import type { CardId, TradeCard, WrappedStats } from "@/lib/engine/stats";
import { CHAIN_COLOR, CHAIN_NAME, afterLaunch, waitLabel, capOrPrice, hourLabel, num, pct, periodLabel, tradeMath, usd, whoLabel } from "../format";
import { Big, BigNumber, Chip, CountUp, Kicker, Line, Stat, rise } from "./primitives";
import { ChartJobContext, TradeChart, heldPeak, useCandles } from "./TradeChart";
import { useContext } from "react";
import { BadgeTile } from "../BadgeTile";
import { ACHIEVEMENTS } from "@/lib/achievements-catalog";
import { rarestFirst } from "../format";
import { GUESS_QS, loadGuesses, type Guesses } from "../guesses";
import { NARRATIVE_EMOJI, NARRATIVE_LABEL } from "@/lib/engine/extras";

export interface CardCtx {
  tzOffsetH: number; // viewer's UTC offset in hours
  currency: "USD" | "NGN";
  setCurrency: (c: "USD" | "NGN") => void;
  ngnRate: number | null;
  /** Achievement rarity % by id, or null until enough wallets are counted (tiers shown instead). */
  rarity?: Record<string, number> | null;
}
type CardProps = { s: WrappedStats; ctx: CardCtx };

const money = (n: number, sign = false) => usd(n, { sign });
const gainColor = (n: number) => (n >= 0 ? "#4ADE80" : "#F87171");
/** Marks the part of a card that goes in the right column on wide screens (chart, tiles, lists). */
const R = ({ children }: { children: ReactNode }) => <>{children}</>;
/**
 * Card body. Phones: one column. Wide screens (frame >= 48rem): text + headline number on the left,
 * whatever is wrapped in <R> on the right.
 */
const Body = ({ children, className = "space-y-5" }: { children: ReactNode; className?: string }) => {
  const all = Children.toArray(children);
  const right = all.filter((c) => isValidElement(c) && c.type === R);
  const left = all.filter((c) => !(isValidElement(c) && c.type === R));
  if (!right.length) return <div className={`my-auto pt-4 @3xl:max-w-3xl ${className}`}>{left}</div>;
  return (
    <div className="my-auto w-full pt-4 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] @3xl:items-center @3xl:gap-12">
      <div className={className}>{left}</div>
      <div className="mt-4 space-y-4 @3xl:mt-0">{right}</div>
    </div>
  );
};

/** Token logo: the token's own image, else GeckoTerminal's saved copy (launchpad hosts often delete them), else a letter. */
function useTokenIcon(t: TradeCard) {
  const [src, setSrc] = useState<string | null>(t.icon ?? null);
  const [tried, setTried] = useState(false);
  const fail = useCallback(async () => {
    setSrc(null);
    if (tried || t.address === "native" || !GT_NETWORK[t.chain]) return;
    setTried(true);
    try {
      const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/${GT_NETWORK[t.chain]}/tokens/${t.address}`);
      const url = r.ok ? (await r.json())?.data?.attributes?.image_url : null;
      if (typeof url === "string" && url.startsWith("https://")) setSrc(url);
    } catch {}
  }, [tried, t.address, t.chain]);
  return { src, fail };
}

function TokenTitle({ t }: { t: TradeCard }) {
  const { src, fail } = useTokenIcon(t);
  return (
    <Line className="flex min-w-0 items-center gap-3">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" onError={() => void fail()}
          // A dead link can fail before the page's code starts, so onError never fires: check on mount too.
          ref={(el) => { if (el?.complete && el.naturalWidth === 0) void fail(); }} className="h-10 w-10 shrink-0 rounded-full bg-white/10 object-cover" />
      ) : (
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/15 font-display text-lg font-bold">{t.symbol.slice(0, 1)}</span>
      )}
      <div className="min-w-0">
        <div className="truncate font-display text-[28px] font-bold leading-tight">${t.symbol}</div>
        <div className="text-sm opacity-60">on {CHAIN_NAME[t.chain]}</div>
      </div>
    </Line>
  );
}

/** Entry / Peak / Exit (or Now) as market cap when we know the supply. */
function Levels({ t }: { t: TradeCard }) {
  const sup = (t.supply ?? t.chart?.supply);
  const tag = sup ? " MC" : "";
  // Peak while they held it: the real chart when it's loaded (small coins have no price history,
  // so the server only knows the prices of their own fills).
  const loaded = useCandles(t);
  const chartPeak = typeof loaded === "object" ? heldPeak(t, loaded.candles) : null;
  const peak = Math.max(t.peakPrice, t.avgEntry, chartPeak ?? 0);
  const cells: [string, string][] = [[`Entry${tag}`, capOrPrice(t.avgEntry, sup)]];
  if (t.peakPrice > 0 || chartPeak) cells.push([`${t.chain === "elysium" && !chartPeak ? "Best fill" : "Peak"}${tag}`, capOrPrice(peak, sup)]);
  cells.push(t.avgExit ? [`Exit${tag}`, capOrPrice(t.avgExit, sup)] : ["Now", t.holdingValueUsd > 0 ? "holding" : "—"]);
  return (
    <motion.div variants={rise} className="grid grid-cols-3 gap-2">
      {cells.map(([k, v]) => (
        <div key={k} className="rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2">
          <div className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider opacity-60">{k}</div>
          <div className="truncate font-display text-[17px] font-bold tabular-nums">{v}</div>
        </div>
      ))}
    </motion.div>
  );
}

const TradeStory = ({ t }: { t: TradeCard }) => (
  <Body className="space-y-4">
    <TokenTitle t={t} />
    <BigNumber className="text-[64px] @3xl:text-[90px]" color={gainColor(t.pnlUsd)}>
      <CountUp value={t.pnlUsd} format={(n) => money(n, true)} />
    </BigNumber>
    <R><Line><TradeChart card={t} /></Line><Levels t={t} /></R>
    <Line className="text-[15px] opacity-80">
      {(() => { const m = tradeMath(t, (n) => money(n)); return [m.main, ...m.notes].join(" "); })()}
    </Line>
    {t.chain === "elysium" && t.fills?.some((f) => f.sig) && (
      <Line className="flex flex-wrap gap-x-4 gap-y-1 text-xs opacity-70">
        {t.fills.filter((f) => f.sig).map((f, i) => (
          <a key={`${f.sig}-${i}`} href={`https://elysium.kinetiq.xyz/explorer/transaction/${f.sig}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
            {f.side === "buy" ? "Buy" : "Sell"} transaction ↗
          </a>
        ))}
      </Line>
    )}
  </Body>
);

const Archetype = ({ s }: CardProps) => (
  <>
    <Kicker>{periodLabel(s)} · {whoLabel(s)}</Kicker>
    <Body className="space-y-6">
      <Line className="text-xl opacity-80">Your onchain personality is</Line>
      <Big className="text-[46px] @3xl:text-[72px]">{s.archetype.title}</Big>
      <Line className="text-lg opacity-80">{s.archetype.tagline}</Line>
      {s.archetype.traits?.length ? (
        <R><ul className="space-y-2">
          {s.archetype.traits.map((t) => (
            <li key={t.label} className="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-white/10 px-3 py-2 text-sm @3xl:text-base">
              <b>{t.label}</b><span className="opacity-75">{t.detail}</span>
            </li>
          ))}
        </ul></R>
      ) : (
        <Line className="flex flex-wrap gap-2">
          {s.overview.chainsUsed.map((c) => <Chip key={c} color={CHAIN_COLOR[c]}>{CHAIN_NAME[c]}</Chip>)}
        </Line>
      )}
    </Body>
  </>
);

const Overview = ({ s }: CardProps) => {
  const top = s.overview.topChain;
  const total = s.overview.totalTrades || 1;
  const bars = Object.entries(s.overview.tradesByChain).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  return (
    <>
      <Kicker>The numbers</Kicker>
      <Body>
        <Line className="text-lg opacity-80">You made</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]"><CountUp value={s.overview.totalTrades} format={(n) => num(Math.round(n))} /></BigNumber>
        <Line className="text-lg opacity-80">trades, moving <b className="font-display text-2xl">{money(s.overview.volumeUsd)}</b>{s.overview.chainsUsed.length > 1 && ` across ${s.overview.chainsUsed.length} chains`}.</Line>
        {bars.length <= 1 ? (
          // One chain: a single full bar says nothing. Show the shape of the year instead.
          <R><div className="grid grid-cols-3 gap-3 pt-2">
            <Stat label="Active days">{num(s.overview.activeDays)}</Stat>
            <Stat label="Coins">{num(s.overview.tokensTraded)}</Stat>
            <Stat label="Avg trade">{money(s.overview.volumeUsd / total)}</Stat>
          </div></R>
        ) : <R><motion.div variants={rise} className="space-y-2 pt-2 @3xl:space-y-3">
          {bars.map(([c, n]) => (
            <div key={c} className="flex items-center gap-3 text-sm">
              <span className="w-20 opacity-80">{CHAIN_NAME[c]}</span>
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-white/10">
                <motion.div className="h-full rounded-full" style={{ background: CHAIN_COLOR[c] }}
                  initial={{ width: 0 }} animate={{ width: `${((n ?? 0) / total) * 100}%` }} transition={{ delay: 0.6, duration: 0.9 }} />
              </div>
              <span className="w-10 text-right tabular-nums opacity-80">{n}</span>
            </div>
          ))}
        </motion.div></R>}
        {top && bars.length > 1 && <Line className="text-sm opacity-70">Home chain: <b>{CHAIN_NAME[top]}</b> · {s.overview.activeDays} active days</Line>}
      </Body>
    </>
  );
};

const Pnl = ({ s }: CardProps) => {
  const open = Math.abs(s.pnl.unrealizedUsd) >= 1;
  return (
    <>
      <Kicker>The bottom line</Kicker>
      <Body>
        <Line className="text-lg opacity-80">Trading result (estimate)</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color={gainColor(s.pnl.totalUsd)}>
          <CountUp value={s.pnl.totalUsd} format={(n) => money(n, true)} />
        </BigNumber>
        <R><div className="grid grid-cols-2 gap-3 pt-2">
          <Stat label="Win rate">{pct(s.pnl.winRate)}</Stat>
          <Stat label="Wins / losses">{s.pnl.wins} / {s.pnl.losses}</Stat>
          <Stat label="From coins sold">{money(s.pnl.realizedUsd, true)}</Stat>
          <Stat label="Coins still held">{open ? money(s.pnl.unrealizedUsd, true) : "None"}</Stat>
        </div></R>
      </Body>
    </>
  );
};

const Best = ({ s }: CardProps) => (<><Kicker>Best trade</Kicker><TradeStory t={s.bestTrade!} /></>);
const Worst = ({ s }: CardProps) => (<><Kicker>Worst trade</Kicker><TradeStory t={s.worstTrade!} /></>);

const RoundTrip = ({ s }: CardProps) => {
  const r = s.roundTrip!;
  return (
    <>
      <Kicker>The round trip</Kicker>
      <Body className="space-y-4">
        <TokenTitle t={r} />
        <Line className="text-xl">At the top you were up</Line>
        <BigNumber className="text-[60px] @3xl:text-[84px]" color="#4ADE80"><CountUp value={r.peakGainUsd} format={(n) => money(n)} /></BigNumber>
        <R><Line><TradeChart card={r} marks={[{ t: r.peakTs, label: "TOP", color: "#4ADE80" }]} /></Line><Levels t={r} /></R>
        <Line className="text-xl">and walked out with <b style={{ color: gainColor(r.endedWithUsd) }} className="whitespace-nowrap font-display">{money(r.endedWithUsd, true)}</b>.</Line>
      </Body>
    </>
  );
};

const PaperHands = ({ s }: CardProps) => {
  const p = s.paperHands!;
  const sup = (p.supply ?? p.chart?.supply);
  const x = p.laterPeak / p.soldAt;
  return (
    <>
      <Kicker>Paper hands</Kicker>
      <Body className="space-y-4">
        <TokenTitle t={p} />
        <Line className="text-lg">
          You sold at <b className="whitespace-nowrap">{capOrPrice(p.soldAt, sup)}{sup ? " MC" : ""}</b>. It then ran to{" "}
          <b className="whitespace-nowrap">{capOrPrice(p.laterPeak, sup)}{sup ? " MC" : ""}</b> ({x >= 10 ? Math.round(x) : x.toFixed(1)}x).
        </Line>
        <R><Line><TradeChart card={p} marks={[{ t: p.soldTs, label: "YOU SOLD", color: "#F9A8D4" }]} /></Line></R>
        <Line className="text-lg">You left</Line>
        <BigNumber className="text-[60px] @3xl:text-[84px]" color="#F9A8D4"><CountUp value={p.missedUsd} format={(n) => money(n)} /></BigNumber>
        <Line className="text-lg">on the table.</Line>
      </Body>
    </>
  );
};

const DiamondHands = ({ s }: CardProps) => {
  const d = s.diamondHands!;
  return (
    <>
      <Kicker>Diamond hands</Kicker>
      <Body className="space-y-4">
        <TokenTitle t={d} />
        <BigNumber className="text-[76px] @3xl:text-[106px]"><CountUp value={d.daysHeld} format={(n) => `${Math.round(n)} days`} /></BigNumber>
        <R><Line><TradeChart card={d} /></Line><Levels t={d} /></R>
        <Line className="text-xl">{d.stillHolding ? "and still holding." : "before you finally sold."} Worth it: <b className="whitespace-nowrap" style={{ color: gainColor(d.pnlUsd) }}>{money(d.pnlUsd, true)}</b></Line>
      </Body>
    </>
  );
};

const Counterfactual = ({ s }: CardProps) => {
  const c = s.counterfactual;
  const held = c.verdict === "should_have_held";
  return (
    <>
      <Kicker>What if</Kicker>
      <Body className="space-y-6">
        <Line className="text-2xl">If you&apos;d skipped every trade and just held <b>{c.major.replace("+", " & ")}</b>…</Line>
        <BigNumber className="text-[70px] @3xl:text-[98px]" color={held ? "#FBBF24" : "#4ADE80"}><CountUp value={Math.abs(c.justHeldDiffUsd)} format={(n) => money(n)} /></BigNumber>
        <Line className="text-2xl">{held ? "more in your pocket. Ouch." : "less. Your trading actually won."}</Line>
        <R><div className="grid grid-cols-2 gap-3">
          {c.tradingUnits != null ? (
            <Stat label={`Your trading, in ${c.major}`}>{c.tradingUnits >= 0 ? "+" : "−"}{Math.abs(c.tradingUnits).toLocaleString("en-US", { maximumFractionDigits: 3 })} {c.major}</Stat>
          ) : (
            <Stat label="Your trading">{money(c.tradingPnlUsd, true)}</Stat>
          )}
          <Stat label={c.tradingNowUsd != null ? `Worth today` : `Just holding ${c.major === "SOL+ETH" || c.major === "mixed" ? "majors" : c.major}`}>{money(c.tradingNowUsd ?? c.holdPnlUsd ?? 0, true)}</Stat>
        </div></R>
      </Body>
    </>
  );
};

const Gas = ({ s, ctx }: CardProps) => {
  const cur = ctx.currency;
  const fmt = (n: number) => usd(n, { currency: cur, ngnRate: ctx.ngnRate ?? 0 });
  const by = Object.entries(s.gas.byChain).filter(([, v]) => (v ?? 0) >= 0.01).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  return (
    <>
      <div className="flex items-center justify-between">
        <Kicker>Gas burned</Kicker>
        {ctx.ngnRate && (
          <motion.div variants={rise} className="flex rounded-full bg-white/10 p-1 text-xs font-semibold" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            {(["USD", "NGN"] as const).map((c) => (
              <button key={c} onClick={() => ctx.setCurrency(c)} className={`rounded-full px-3 py-1 ${cur === c ? "bg-white text-black" : "opacity-70"}`}>{c}</button>
            ))}
          </motion.div>
        )}
      </div>
      <Body className="space-y-6">
        <Line className="text-xl opacity-80">You paid the network</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color="#FDBA74"><CountUp key={cur} value={s.gas.totalUsd} format={fmt} /></BigNumber>
        <Line className="text-xl opacity-80">over {num(s.gas.txCount)} transactions. Priciest single one: <b className="whitespace-nowrap">{fmt(s.gas.priciestTxUsd)}</b>.</Line>
        <R><motion.div variants={rise} className="flex flex-wrap gap-2">
          {by.map(([c, v]) => <Chip key={c} color={CHAIN_COLOR[c]}>{CHAIN_NAME[c]} {fmt(v ?? 0)}</Chip>)}
        </motion.div></R>
      </Body>
    </>
  );
};

const Rugs = ({ s }: CardProps) => {
  // The dead coins' losses are only part of the story: say how the rest of the trading netted out,
  // or "-$174k" next to a "-$52k" bottom line reads like a mistake.
  const rest = s.pnl.totalUsd - s.rugs.lostUsd;
  return (
    <>
      <Kicker>Rugs</Kicker>
      <Body className="space-y-6">
        <Line className="text-xl opacity-80">Coins you bought that are now dead</Line>
        <R><div className="grid grid-cols-2 gap-3">
          <Stat label="Caught in">{s.rugs.count.toLocaleString()}</Stat>
          <Stat label="Dodged">{s.rugs.dodged.toLocaleString()}</Stat>
        </div></R>
        {s.rugs.count > 0 && (
          <Line className="text-xl">
            The ones you lost on cost you <b className="whitespace-nowrap text-[#FB7185]">{money(s.rugs.lostUsd)}</b>.
            {Math.abs(rest) >= 1 && <> Everything else made <b className="whitespace-nowrap">{money(rest, true)}</b>, so your bottom line is <b className="whitespace-nowrap">{money(s.pnl.totalUsd, true)}</b>.</>}
          </Line>
        )}
        {s.rugs.dodged > 0 && <Line className="text-xl">You got out of {s.rugs.dodged.toLocaleString()} without a loss before they died.</Line>}
        {s.rugs.tokens.length > 0 && <Line className="flex flex-wrap items-center gap-2"><span className="text-sm opacity-60">Caught:</span>{s.rugs.tokens.slice(0, 4).map((t, i) => <Chip key={t + i}>${t}</Chip>)}</Line>}
        {s.rugs.dodgedTokens.length > 0 && <Line className="flex flex-wrap items-center gap-2"><span className="text-sm opacity-60">Dodged:</span>{s.rugs.dodgedTokens.slice(0, 4).map((t, i) => <Chip key={t + i}>${t}</Chip>)}</Line>}
      </Body>
    </>
  );
};

const Airdrops = ({ s }: CardProps) => (
  <>
    <Kicker>Airdrops</Kicker>
    <Body className="space-y-6">
      <BigNumber className="text-[90px] @3xl:text-[126px]"><CountUp value={s.airdrops.count} format={(n) => `${Math.round(n)}`} /></BigNumber>
      <Line className="text-2xl">airdrops claimed, worth about <b>{money(s.airdrops.valueUsd)}</b>.</Line>
      <Line className="flex flex-wrap gap-2">{s.airdrops.tokens.map((t) => <Chip key={t}>${t}</Chip>)}</Line>
    </Body>
  </>
);

const Sleep = ({ s, ctx }: CardProps) => {
  const shift = Math.round(ctx.tzOffsetH);
  const local = Array.from({ length: 24 }, (_, h) => s.sleep.hourHistogramUtc[(((h - shift) % 24) + 24) % 24]);
  const peak = local.indexOf(Math.max(...local));
  const max = Math.max(...local, 1);
  const night = local.slice(0, 6).reduce((a, b) => a + b, 0);
  const [hh, mm] = (s.sleep.topMinuteUtc || "00:00").split(":").map(Number);
  const topLocal = `${hourLabel(hh + shift).replace(/(am|pm)/, "")}:${String(mm).padStart(2, "0")}${hourLabel(hh + shift).slice(-2)}`;
  return (
    <>
      <Kicker>Sleep schedule</Kicker>
      <Body>
        <Line className="text-xl opacity-80">Your trading hour</Line>
        <BigNumber className="text-[90px] @3xl:text-[126px]">{hourLabel(peak)}</BigNumber>
        <Line className="text-xl">{local[peak]} trades at that hour{night > 0 ? <>, and <b>{night}</b> between midnight and 6am.</> : "."}</Line>
        <R><motion.div variants={rise} className="flex h-24 items-end gap-[3px] @3xl:h-48">
          {local.map((v, h) => (
            <motion.div key={h} className="flex-1 rounded-t" style={{ background: h === peak ? "#F472B6" : "rgba(255,255,255,0.28)" }}
              initial={{ height: 0 }} animate={{ height: `${Math.max(3, (v / max) * 100)}%` }} transition={{ delay: 0.4 + h * 0.025 }} />
          ))}
        </motion.div>
        <div className="mt-1 flex justify-between text-[11px] opacity-60"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div></R>
        {s.sleep.topMinuteCount >= 3 && <Line className="text-base opacity-80">Weirdly specific: you traded at exactly <b>{topLocal}</b> {s.sleep.topMinuteCount} times.</Line>}
      </Body>
    </>
  );
};

const Bridges = ({ s }: CardProps) => (
  <>
    <Kicker>Bridge journey</Kicker>
    <Body className="space-y-6">
      <Line className="text-xl opacity-80">Where your money travelled</Line>
      <motion.div variants={rise} className="flex flex-wrap items-center gap-2">
        {s.bridges.journey.map((c, i) => (
          <span key={c} className="flex items-center gap-2">
            {i > 0 && <span className="opacity-50">→</span>}
            <span className="rounded-xl px-3 py-2 font-display text-lg font-bold" style={{ background: `${CHAIN_COLOR[c]}33`, color: CHAIN_COLOR[c] }}>{CHAIN_NAME[c]}</span>
          </span>
        ))}
      </motion.div>
      <R><motion.ul variants={rise} className="space-y-2">
        {s.bridges.routes.slice(0, 4).map((r) => (
          <li key={r.from + r.to} className="flex items-center justify-between rounded-xl bg-white/[0.07] px-4 py-3 text-sm">
            <span>{CHAIN_NAME[r.from]} → {CHAIN_NAME[r.to]}</span>
            <span className="tabular-nums opacity-80">{r.count}× · {money(r.usd)}</span>
          </li>
        ))}
      </motion.ul></R>
      <Line className="text-base opacity-80">{money(s.bridges.totalUsd)} moved across chains.</Line>
    </Body>
  </>
);

const Percentile = ({ s }: CardProps) => (
  <>
    <Kicker>Ranking</Kicker>
    <Body className="space-y-6">
      <BigNumber className="text-[90px] @3xl:text-[126px]">Top {Math.max(1, Math.round(100 - (s.percentile.activity ?? 0)))}%</BigNumber>
      <Line className="text-2xl">most active of everyone who checked.</Line>
    </Body>
  </>
);

/** Trading result per chain, biggest winner first. */
const Chains = ({ s }: CardProps) => {
  const rows = (Object.entries(s.pnl.byChain) as [string, { pnlUsd: number; trades: number; tokens: number }][]).filter(([, v]) => Math.abs(v.pnlUsd) >= 1 || v.trades > 0).sort((a, b) => b[1].pnlUsd - a[1].pnlUsd);
  const maxAbs = Math.max(1, ...rows.map(([, v]) => Math.abs(v.pnlUsd)));
  return (
    <>
      <Kicker>Profit by chain</Kicker>
      <Body className="space-y-5">
        <Line className="text-lg opacity-80">Across every chain, you made</Line>
        <BigNumber className="text-[68px] @3xl:text-[95px]" color={gainColor(s.pnl.totalUsd)}><CountUp value={s.pnl.totalUsd} format={(n) => money(n, true)} /></BigNumber>
        <R><motion.ul variants={rise} className="space-y-2.5">
          {rows.map(([c, v]) => (
            <li key={c} className="rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-semibold"><i className="h-2.5 w-2.5 rounded-full" style={{ background: CHAIN_COLOR[c] }} />{CHAIN_NAME[c]}</span>
                <span className="whitespace-nowrap font-display text-lg font-bold tabular-nums" style={{ color: gainColor(v.pnlUsd) }}>{money(v.pnlUsd, true)}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <motion.div className="h-full rounded-full" style={{ background: gainColor(v.pnlUsd) }}
                  initial={{ width: 0 }} animate={{ width: `${(Math.abs(v.pnlUsd) / maxAbs) * 100}%` }} transition={{ delay: 0.5, duration: 0.8 }} />
              </div>
              <div className="mt-1.5 text-xs opacity-60">{v.trades} trades · {v.tokens} tokens</div>
            </li>
          ))}
        </motion.ul></R>
      </Body>
    </>
  );
};

const Roast = ({ s }: CardProps) => (
  <>
    <Kicker>The roast</Kicker>
    <Body className="space-y-6">
      <Big className="text-6xl">🔥</Big>
      <Line className="font-display text-[26px] font-bold leading-snug">{s.roast!.text}</Line>
      <Line className="text-sm opacity-60">{s.roast!.source === "ai" ? "Written by AI from your stats. No feelings were checked." : "Lovingly generated from your stats."}</Line>
    </Body>
  </>
);

const Summary = ({ s }: CardProps) => {
  const tiles: [string, string, string?][] = [
    ["Trades", num(s.overview.totalTrades)],
    ["Volume", money(s.overview.volumeUsd)],
    ["PnL", money(s.pnl.totalUsd, true), gainColor(s.pnl.totalUsd)],
    ["Gas", money(s.gas.totalUsd)],
  ];
  const chains = (Object.entries(s.pnl.byChain) as [string, { pnlUsd: number }][]).filter(([, v]) => Math.abs(v.pnlUsd) >= 1).sort((a, b) => b[1].pnlUsd - a[1].pnlUsd);
  return (
    <>
      <Kicker>{periodLabel(s)} · {whoLabel(s)}</Kicker>
      <Body className="space-y-3">
        <Big className="text-[34px] @3xl:text-[52px]">{s.archetype.title}</Big>
        <div className="grid grid-cols-2 gap-2">
          {tiles.map(([k, v, c]) => (
            <motion.div key={k} variants={rise} className="rounded-xl border border-white/10 bg-white/[0.07] px-3 py-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-60">{k}</div>
              <div className="truncate font-display text-xl font-bold tabular-nums" style={{ color: c }}>{v}</div>
            </motion.div>
          ))}
        </div>
        <R><motion.div variants={rise} className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.07] px-3 py-2.5 text-sm @3xl:space-y-2.5 @3xl:px-4 @3xl:py-4 @3xl:text-base">
          {s.bestTrade && <Row k="Best" v={`$${s.bestTrade.symbol}`} n={s.bestTrade.pnlUsd} />}
          {s.worstTrade && <Row k="Worst" v={`$${s.worstTrade.symbol}`} n={s.worstTrade.pnlUsd} />}
          {chains.map(([c, v]) => <Row key={c} k={CHAIN_NAME[c]} n={v.pnlUsd} dot={CHAIN_COLOR[c]} />)}
        </motion.div></R>
      </Body>
    </>
  );
};

function Row({ k, v, n, dot }: { k: string; v?: string; n: number; dot?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-2 opacity-80">
        {dot && <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: dot }} />}
        <span className="shrink-0">{k}</span>
        {v && <b className="truncate">{v}</b>}
      </span>
      <b className="shrink-0 whitespace-nowrap tabular-nums" style={{ color: gainColor(n) }}>{money(n, true)}</b>
    </div>
  );
}

const dayLabel = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Running profit through the period: realized as you sold, plus what's still held at the end. */
const ProfitTime = ({ s }: CardProps) => {
  const t = s.profitTimeline!;
  const pts = t.points;
  const end = pts[pts.length - 1];
  const final = end[1] + t.openUsd;
  const W = 600, H = 250, L = 8, Rr = 8, T = 16, B = 34;
  const t0 = pts[0][0], t1 = Math.max(end[0], t0 + 86400);
  const vals = [...pts.map((p) => p[1]), final, 0];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.1;
  lo -= pad; hi += pad;
  const x = (ts: number) => L + ((ts - t0) / (t1 - t0)) * (W - L - Rr);
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const line = pts.map((p, i) => (i ? `L${x(p[0])},${y(pts[i - 1][1])} L${x(p[0])},${y(p[1])}` : `M${x(p[0])},${y(p[1])}`)).join(" ");
  const area = `${line} L${x(end[0])},${y(0)} L${x(t0)},${y(0)} Z`;
  // Axis labels: a few dates for short periods, month names for long ones.
  const spanDays = (t1 - t0) / 86400;
  const ticks = spanDays <= 60
    ? Array.from({ length: 3 }, (_, i) => t0 + ((t1 - t0) * i) / 2).map((ts) => ({ ts, label: dayLabel(ts) }))
    : (() => {
        // Every month across the range (not just months with trades), thinned to ~5, plus the start date.
        const months: number[] = [];
        const d = new Date(t0 * 1000);
        for (let m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000; m <= t1; ) {
          months.push(m);
          const md = new Date(m * 1000);
          m = Date.UTC(md.getUTCFullYear(), md.getUTCMonth() + 1, 1) / 1000;
        }
        const step = Math.max(1, Math.ceil(months.length / 5));
        const label = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
        // Keep month labels clear of the start label (and of the right edge).
        const gap = (t1 - t0) * 0.12;
        return [{ ts: t0, label: dayLabel(t0) }, ...months.filter((_, i) => i % step === step - 1 || step === 1)
          .filter((ts) => ts - t0 > gap && t1 - ts > gap * 0.4).map((ts) => ({ ts, label: label(ts) }))];
      })();
  const markDay = (d: { ts: number; usd: number } | null, color: string) => {
    if (!d) return null;
    const p = pts.find((q) => q[0] === d.ts);
    return p ? <circle cx={x(p[0])} cy={y(p[1])} r={6} fill={color} stroke="#0b0b0f" strokeWidth="2" /> : null;
  };
  return (
    <>
      <Kicker>Profit over time</Kicker>
      <Body>
        <Line className="text-lg opacity-80">Your running result</Line>
        <BigNumber className="text-[68px] @3xl:text-[95px]" color={gainColor(final)}><CountUp value={final} format={(n) => money(n, true)} /></BigNumber>
        <R>
          <motion.div variants={rise} className="rounded-2xl border border-white/10 bg-black/30 p-2">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Running profit over time">
              <line x1={L} x2={W - Rr} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.25)" strokeDasharray="4 5" />
              <motion.path d={area} fill={final >= 0 ? "rgba(74,222,128,0.12)" : "rgba(248,113,113,0.12)"} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1 }} />
              <motion.path d={line} fill="none" stroke={gainColor(final)} strokeWidth="2.5" strokeLinejoin="round"
                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.4, delay: 0.3, ease: "easeInOut" }} />
              {markDay(t.bestDay, "#4ADE80")}
              {markDay(t.worstDay, "#F87171")}
              {ticks.map((k, i) => (
                <text key={k.ts} x={x(k.ts)} y={H - 4} fill="rgba(255,255,255,0.6)" fontSize="20"
                  textAnchor={i === 0 ? "start" : i === ticks.length - 1 && spanDays <= 60 ? "end" : "middle"}>{k.label}</text>
              ))}
            </svg>
          </motion.div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Stat label={t.bestDay ? `Best day · ${dayLabel(t.bestDay.ts)}` : "Best day"}>{t.bestDay ? <span style={{ color: gainColor(t.bestDay.usd) }}>{money(t.bestDay.usd, true)}</span> : "—"}</Stat>
            <Stat label={t.worstDay ? `Worst day · ${dayLabel(t.worstDay.ts)}` : "Worst day"}>{t.worstDay ? <span style={{ color: gainColor(t.worstDay.usd) }}>{money(t.worstDay.usd, true)}</span> : "—"}</Stat>
          </div>
        </R>
        {Math.abs(t.openUsd) >= 1 && <Line className="text-sm opacity-70">Includes {money(t.openUsd, true)} in coins you still hold, at today&apos;s prices.</Line>}
      </Body>
    </>
  );
};

/** "38 seconds", "4 minutes", "2.5 hours", "3 days". */
function duration(sec: number) {
  if (sec < 90) return `${Math.round(sec)} ${Math.round(sec) === 1 ? "second" : "seconds"}`;
  if (sec < 90 * 60) return `${Math.round(sec / 60)} minutes`;
  if (sec < 36 * 3600) return `${Math.round((sec / 3600) * 10) / 10} hours`;
  return `${Math.round(sec / 86400)} days`;
}

const Speed = ({ s }: CardProps) => {
  const sp = s.speed!;
  const f = sp.fastestFlip!;
  return (
    <>
      <Kicker>Speed</Kicker>
      <Body>
        <Line className="text-lg opacity-80">Your fastest flip: in and out of <b>${f.symbol}</b> in</Line>
        <BigNumber className="text-[64px] @3xl:text-[92px]">{duration(f.seconds)}</BigNumber>
        <Line className="text-lg">…and it {f.pnlUsd >= 0 ? "made" : "cost"} you <b style={{ color: gainColor(f.pnlUsd) }}>{money(Math.abs(f.pnlUsd))}</b>.</Line>
        <R><div className="grid grid-cols-2 gap-3 pt-2">
          <Stat label="Typical hold">{sp.medianHoldSec !== null ? duration(sp.medianHoldSec) : "—"}</Stat>
          <Stat label="Sold within a minute">{sp.underMinutePct}%</Stat>
          <Stat label="Trades per active day">{sp.tradesPerActiveDay}</Stat>
          <Stat label={sp.busiestDay ? `Busiest day · ${dayLabel(sp.busiestDay.ts)}` : "Busiest day"}>{sp.busiestDay ? `${num(sp.busiestDay.trades)} trades` : "—"}</Stat>
        </div></R>
      </Body>
    </>
  );
};

const Narrative = ({ s }: CardProps) => {
  const n = s.narratives!;
  const fav = n.top[0];
  const max = Math.max(1, ...n.top.slice(0, 3).map((x) => x.trades));
  return (
    <>
      <Kicker>Favourite narrative</Kicker>
      <Body>
        <Line className="text-lg opacity-80">You couldn&apos;t stay away from</Line>
        <BigNumber className="text-[60px] @3xl:text-[86px]">{NARRATIVE_EMOJI[fav.id]} {NARRATIVE_LABEL[fav.id]}</BigNumber>
        <Line className="text-lg">{num(fav.trades)} trades across {fav.tokens} {fav.tokens === 1 ? "coin" : "coins"}, for <b style={{ color: gainColor(fav.pnlUsd) }}>{money(fav.pnlUsd, true)}</b>.</Line>
        <R><motion.ul variants={rise} className="space-y-2">
          {n.top.slice(0, 3).map((x) => (
            <li key={x.id} className="rounded-xl border border-white/10 bg-white/[0.06] px-4 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">{NARRATIVE_EMOJI[x.id]} {NARRATIVE_LABEL[x.id]}</span>
                <span className="whitespace-nowrap font-display text-lg font-bold tabular-nums" style={{ color: gainColor(x.pnlUsd) }}>{money(x.pnlUsd, true)}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <motion.div className="h-full rounded-full bg-white/60" initial={{ width: 0 }} animate={{ width: `${(x.trades / max) * 100}%` }} transition={{ delay: 0.5, duration: 0.8 }} />
              </div>
              <div className="mt-1.5 text-xs opacity-60">{num(x.trades)} trades · {x.tokens} coins</div>
            </li>
          ))}
        </motion.ul></R>
        <Line className="text-xs opacity-50">Grouped by coin names, so it&apos;s a best guess.</Line>
      </Body>
    </>
  );
};

/** Do they jump back in after a loss, and does it pay? */
const Revenge = ({ s }: CardProps) => {
  const r = s.revenge!;
  const rw = Math.round(r.revenge.winRate * 100), nw = Math.round(r.normal.winRate * 100);
  const faster = r.gapAfterLossSec < r.gapAfterWinSec * 0.75;
  return (
    <>
      <Kicker>Revenge trading</Kicker>
      <Body className="space-y-6">
        <Line className="text-xl opacity-80">After a loss, you bought your next coin in</Line>
        <BigNumber className="text-[60px] @3xl:text-[88px]" color="#FCA5A5">{waitLabel(r.gapAfterLossSec)}</BigNumber>
        <Line className="text-xl opacity-80">
          After a win you waited {waitLabel(r.gapAfterWinSec)}.{" "}
          {faster ? "Losses made you faster." : r.gapAfterLossSec > r.gapAfterWinSec * 1.33 ? "Losses slowed you down. Respect." : "Win or lose, same pace."}
        </Line>
        <R><motion.div variants={rise} className="grid grid-cols-2 gap-3">
          <Stat label="Won right after a loss">{rw}%</Stat>
          <Stat label="Won the rest of the time">{nw}%</Stat>
        </motion.div></R>
        <Line className="text-base opacity-75">
          {rw < nw - 5 ? "Revenge didn't pay." : rw > nw + 5 ? "Somehow, revenge paid." : "Revenge didn't change much."}{" "}
          Those {num(r.revenge.count)} trades made <b style={{ color: gainColor(r.revenge.pnlUsd) }}>{money(r.revenge.pnlUsd, true)}</b> in total.
        </Line>
        {r.longestLosingStreak >= 3 && <Line className="text-base opacity-75">Longest losing streak: <b>{num(r.longestLosingStreak)} in a row</b>.</Line>}
      </Body>
    </>
  );
};

/** How soon after launch they bought (Solana, checked on-chain). */
const Sniper = ({ s }: CardProps) => {
  const n = s.sniper!;
  const pctOf = (x: number) => Math.round((x / n.checked) * 100);
  const f = n.fastest;
  const showPnl = n.snipes.count >= 3 && n.rest.count >= 3;
  // Averages, not totals: big wallets are only sampled.
  const avgSnipe = n.snipes.count ? n.snipes.pnlUsd / n.snipes.count : 0;
  const avgRest = n.rest.count ? n.rest.pnlUsd / n.rest.count : 0;
  return (
    <>
      <Kicker>Launch sniper</Kicker>
      <Body className="space-y-6">
        <Line className="text-xl opacity-80">You bought this many of your coins within a minute of launch</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color="#7DD3FC"><CountUp value={pctOf(n.within60s)} format={(x) => `${Math.round(x)}%`} /></BigNumber>
        {f && (
          <Line className="text-xl opacity-80">
            Fastest: <b>${f.symbol}</b>, {f.sec <= 0 ? <>bought <b>the same second</b> it launched</> : <><b>{afterLaunch(f.sec)}</b> after launch</>}. You were transaction #{num(f.txNumber)}.
          </Line>
        )}
        <R><motion.div variants={rise} className="grid grid-cols-3 gap-3">
          <Stat label="Within 10s">{pctOf(n.within10s)}%</Stat>
          <Stat label="Within 1 min">{pctOf(n.within60s)}%</Stat>
          <Stat label="Within 5 min">{pctOf(n.within5m)}%</Stat>
        </motion.div></R>
        {showPnl && (
          <Line className="text-base opacity-75">
            On average a launch snipe made you <b style={{ color: gainColor(avgSnipe) }}>{money(avgSnipe, true)}</b>, and a coin bought later <b style={{ color: gainColor(avgRest) }}>{money(avgRest, true)}</b>.
          </Line>
        )}
        {(n.launched ?? 0) > 0 && <Line className="text-base opacity-75">Plus {num(n.launched)} coin{n.launched === 1 ? "" : "s"} you launched yourself.</Line>}
        <Line className="text-xs opacity-50">{n.sampled ? `Checked on-chain for ${num(n.checked)} of your ${num(n.bought)} coins.` : `Checked on-chain for ${num(n.checked)} coins.`}</Line>
      </Body>
    </>
  );
};

/** Coins they bought and still hold, at today's prices. */
const Bags = ({ s }: CardProps) => {
  const b = s.bags!;
  const diff = b.valueUsd - b.costUsd;
  const allDead = b.dead === b.count;
  return (
    <>
      <Kicker>Bags still held</Kicker>
      <Body className="space-y-6">
        <Line className="text-xl opacity-80">You still hold <b>{num(b.count)}</b> coin{b.count === 1 ? "" : "s"} you bought. Today {b.count === 1 ? "it's" : "they're"} worth</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color="#6EE7B7"><CountUp value={b.valueUsd} format={(n) => money(n)} /></BigNumber>
        <Line className="text-xl opacity-80">
          You paid <b>{money(b.costUsd)}</b>.{" "}
          {allDead ? "All of it is gone." : <>That&apos;s <b style={{ color: gainColor(diff) }}>{diff >= 0 ? "up" : "down"} {money(Math.abs(diff))}</b> on paper.</>}
        </Line>
        {b.top.length > 0 && (
          <R><motion.div variants={rise} className="space-y-2 text-base">
            {b.top.map((t) => {
              const ch = t.costUsd ? t.valueUsd / t.costUsd - 1 : 0;
              return (
                <div key={t.chain + t.address} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate opacity-80">${t.symbol}</span>
                  <span className="shrink-0 tabular-nums"><b>{money(t.valueUsd)}</b> <span style={{ color: gainColor(ch) }} className="text-sm">{ch >= 0 ? "+" : ""}{Math.round(ch * 100)}%</span></span>
                </div>
              );
            })}
          </motion.div></R>
        )}
        {b.dead > 0 && !allDead && (
          <Line className="text-base opacity-75">{num(b.dead)} of them are basically dead. They cost you {money(b.deadCostUsd)}.</Line>
        )}
      </Body>
    </>
  );
};

/** What the trading apps (Axiom, GMGN, Photon...) took on top of each trade. */
const AppFees = ({ s }: CardProps) => {
  const f = s.appFees!;
  const top = f.byApp[0];
  const one = f.byApp.length === 1 || top.usd >= f.totalUsd * 0.8;
  const before = s.pnl.totalUsd + f.totalUsd;
  return (
    <>
      <Kicker>App fees</Kicker>
      <Body className="space-y-6">
        <Line className="text-xl opacity-80">{one ? <>You paid <b>{top.app}</b></> : "You paid trading apps"}</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color="#FDA4AF"><CountUp value={f.totalUsd} format={(n) => money(n)} /></BigNumber>
        <Line className="text-xl opacity-80">in fees on {num(f.trades)} trades, about <b>{(f.avgRate * 100).toFixed(1)}%</b> every time you clicked buy or sell.</Line>
        {f.byApp.length > 1 && (
          <R><motion.div variants={rise} className="space-y-2 text-base">
            {f.byApp.slice(0, 4).map((a) => (
              <div key={a.app} className="flex items-center justify-between gap-3">
                <span className="opacity-80">{a.app} <span className="opacity-60">· {num(a.trades)} trades</span></span>
                <b className="tabular-nums">{money(a.usd)}</b>
              </div>
            ))}
          </motion.div></R>
        )}
        <Line className="text-base opacity-75">
          {s.pnl.totalUsd < 0 && before > 0
            ? <>Without them you&apos;d be <b style={{ color: gainColor(before) }}>up {money(before)}</b> instead of down.</>
            : <>Before fees you&apos;d be at <b style={{ color: gainColor(before) }}>{money(before, true)}</b>.</>}
        </Line>
      </Body>
    </>
  );
};

/** A link inside a story card: taps on it must not flip the card. */
function CardLink({ href, children }: { href: string; children: ReactNode }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <motion.a variants={rise} href={href} onPointerDown={stop} onPointerUp={stop} onClick={stop}
      className="inline-flex items-center gap-1 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/25">
      {children}
    </motion.a>
  );
}

const Achievements = ({ s, ctx }: CardProps) => {
  const earned = rarestFirst(s.achievements!.earned, ctx.rarity);
  const id = useContext(ChartJobContext);
  const have = new Set(earned.map((e) => e.id));
  const locked = rarestFirst(ACHIEVEMENTS.filter((a) => !have.has(a.id)).map((a) => ({ id: a.id }))).slice(0, 3);
  return (
    <>
      <Kicker>Achievements</Kicker>
      <Body className="space-y-5">
        <Line className="text-xl opacity-80">Without knowing it, you unlocked</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color="#FCD34D"><CountUp value={earned.length} format={(n) => String(Math.round(n))} /> <span className="text-[0.45em] opacity-70">of {ACHIEVEMENTS.length}</span></BigNumber>
        <R><motion.div variants={rise} className="grid grid-cols-3 gap-2">
          {earned.slice(0, 6).map((e) => <BadgeTile key={e.id} id={e.id} detail={e.detail} pct={ctx.rarity} />)}
          {earned.length < 6 && locked.slice(0, 6 - earned.length).map((e) => <BadgeTile key={e.id} id={e.id} locked />)}
        </motion.div></R>
        {id && <CardLink href={`/badges/${id}`}>See all badges →</CardLink>}
      </Body>
    </>
  );
};

/** Their waiting-screen guesses next to the real numbers. */
const Guess = ({ s, ctx }: CardProps) => {
  const id = useContext(ChartJobContext);
  const [g, setG] = useState<Guesses | null>(null);
  useEffect(() => { const t = setTimeout(() => setG(id ? loadGuesses(id) : null), 0); return () => clearTimeout(t); }, [id]);
  const tz = ctx.tzOffsetH;
  // Only questions they answered (not "not sure") that this result can answer.
  const asked = GUESS_QS.filter((q) => (g?.[q.id] ?? -1) >= 0 && q.answer(s, tz) !== null);
  const right = asked.filter((q) => g![q.id] === q.answer(s, tz)).length;
  const share = asked.length ? right / asked.length : 0;
  const verdict = !asked.length ? "" : share === 1 ? "You know yourself. Scary." : share >= 0.7 ? "Pretty self-aware." : share >= 0.4 ? "Half self-aware. Half in denial." : share > 0 ? "Mostly in denial." : "You don't know yourself at all.";
  return (
    <>
      <Kicker>Your guesses</Kicker>
      <Body className="space-y-5">
        <Line className="text-xl opacity-80">While you waited, you guessed. You got</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color="#7DD3FC">{right} <span className="text-[0.45em] opacity-70">of {asked.length}</span></BigNumber>
        {verdict && <Line className="text-xl">{verdict}</Line>}
        <R><motion.div variants={rise} className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.06] text-sm">
          {asked.map((q) => {
            const ok = g![q.id] === q.answer(s, tz);
            return (
              <div key={q.id} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 px-3 py-1.5">
                <span className="truncate"><span className="opacity-60">{q.short}:</span> <span className={ok ? "" : "line-through opacity-60"}>{q.options[g![q.id]].replace(/ [📈📉]/u, "")}</span></span>
                <b style={{ color: ok ? "#4ADE80" : "#F87171" }} className="text-right">{ok ? "✓" : "✗"} {q.real(s, tz)}</b>
              </div>
            );
          })}
        </motion.div></R>
      </Body>
    </>
  );
};

/** Button to the full Pump.fun page. */
function PumpLink() {
  const id = useContext(ChartJobContext);
  return id ? <CardLink href={`/pump/${id}`}>See your full Pump.fun Wrapped →</CardLink> : null;
}

/** Pump.fun Wrapped, 1/3: how much of the year was pump.fun coins, and how they did vs the rest. */
const PumpYear = ({ s }: CardProps) => {
  const p = s.pumpfun!;
  return (
    <>
      <Kicker>Pump.fun Wrapped</Kicker>
      <Body className="space-y-5">
        <Line className="text-xl opacity-80">Of every coin you traded,</Line>
        <BigNumber className="text-[76px] @3xl:text-[106px]" color="#86EFAC"><CountUp value={p.coins} format={(n) => num(Math.round(n))} /> <span className="text-[0.4em] opacity-70">from pump.fun</span></BigNumber>
        <Line className="text-xl opacity-80">That&apos;s <b>{Math.round(p.share * 100)}%</b> of your coins, over <b>{num(p.trades)}</b> trades and <b>{money(p.volumeUsd)}</b> of volume.</Line>
        <R><div className="grid grid-cols-2 gap-3">
          <Stat label="On pump.fun coins"><span style={{ color: gainColor(p.pnlUsd) }}>{money(p.pnlUsd, true)}</span></Stat>
          <Stat label="Everything else"><span style={{ color: gainColor(p.otherPnlUsd) }}>{money(p.otherPnlUsd, true)}</span></Stat>
        </div></R>
        {p.wins + p.losses > 0 && <Line className="text-base opacity-80">You won on <b>{num(p.wins)}</b> pump.fun coins and lost on <b>{num(p.losses)}</b>.</Line>}
        <PumpLink />
      </Body>
    </>
  );
};

/** Pump.fun Wrapped, 2/3: what became of the pump.fun coins they bought. */
const PumpGrad = ({ s }: CardProps) => {
  const p = s.pumpfun!;
  const known = p.graduated + p.neverGraduated;
  const rows: [string, number, string][] = [["Graduated, still trading", p.graduatedAlive, "#4ADE80"], ["Graduated, then died", p.graduated - p.graduatedAlive, "#FACC15"], ["Never graduated", p.neverGraduated, "#F87171"]];
  return (
    <>
      <Kicker>Pump.fun Wrapped &middot; Graduation</Kicker>
      <Body className="space-y-5">
        {known > 0 ? <>
          <Line className="text-xl opacity-80">Of the pump.fun coins you bought,</Line>
          <BigNumber className="text-[76px] @3xl:text-[106px]" color="#4ADE80"><CountUp value={p.graduated} format={(n) => num(Math.round(n))} /> <span className="text-[0.4em] opacity-70">graduated</span></BigNumber>
          <Line className="text-xl opacity-80">That&apos;s <b>{Math.round((p.graduated / known) * 100)}%</b> of the coins we could check.</Line>
        </> : <Line className="text-xl opacity-80">Graduation status couldn&apos;t be checked for this lookup.</Line>}
        {known > 0 && <R><motion.div variants={rise} className="space-y-3">
          {rows.map(([k, n, c]) => (
            <div key={k}>
              <div className="flex justify-between text-sm"><span className="opacity-80">{k}</span><b className="tabular-nums">{num(n)}</b></div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full" style={{ width: `${known ? Math.max(2, (n / known) * 100) : 0}%`, background: c }} /></div>
            </div>
          ))}
        </motion.div></R>}
        {(p.launched ?? 0) > 0 && <Line className="text-base opacity-85">And you launched <b>{num(p.launched!)}</b> coin{p.launched === 1 ? "" : "s"} yourself.</Line>}
        {p.unchecked > 0 && <Line className="text-xs opacity-55">{num(p.unchecked)} couldn&apos;t be checked.</Line>}
        <PumpLink />
      </Body>
    </>
  );
};

/** Pump.fun Wrapped, 3/3: the best and worst pump.fun coin. */
const PumpBest = ({ s }: CardProps) => {
  const p = s.pumpfun!;
  const row = (label: string, c: NonNullable<typeof p.best>) => (
    <motion.div variants={rise} className="rounded-2xl border border-white/10 bg-white/[0.07] p-5">
      <div className="text-[12px] font-medium uppercase tracking-wider opacity-60">{label}</div>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-display text-3xl font-bold">${c.symbol}</span>
        <span className="shrink-0 font-display text-3xl font-bold tabular-nums" style={{ color: gainColor(c.pnlUsd) }}>{money(c.pnlUsd, true)}</span>
      </div>
      <div className="mt-1 text-sm opacity-70">Put in {money(c.costUsd)}, got back {money(c.proceedsUsd)}</div>
    </motion.div>
  );
  return (
    <>
      <Kicker>Pump.fun Wrapped &middot; Best &amp; worst</Kicker>
      <Body className="space-y-4">
        <Line className="text-xl opacity-80">Your pump.fun highlight reel</Line>
        {p.best && row("Best pump", p.best)}
        {p.worst && row("Worst pump", p.worst)}
        <PumpLink />
      </Body>
    </>
  );
};

const PUMP_STATUS: Record<string, [string, string]> = {
  alive: ["Graduated, trading", "#4ADE80"], graduated: ["Graduated, died", "#FACC15"], curve: ["Never graduated", "#F87171"], unknown: ["Unchecked", "rgba(255,255,255,0.45)"],
};

/** Pump.fun story: the coins they put the most into, and what became of each. */
const PumpCoins = ({ s }: CardProps) => {
  const p = s.pumpfun!;
  const top = (p.list ?? []).slice(0, 5);
  return (
    <>
      <Kicker>Pump.fun Wrapped &middot; Biggest bets</Kicker>
      <Body className="space-y-4">
        <Line className="text-xl opacity-80">Where most of your pump.fun money went</Line>
        <R><motion.div variants={rise} className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.07]">
          {top.map((c, k) => (
            <div key={c.address} className="flex items-center gap-3 px-4 py-3">
              <span className="w-4 shrink-0 text-sm tabular-nums opacity-50">{k + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-lg font-medium">${c.symbol}</span>
                <span className="flex items-center gap-1.5 text-xs opacity-70"><i className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: PUMP_STATUS[c.status][1] }} />{PUMP_STATUS[c.status][0]} &middot; put in {money(c.costUsd)}</span>
              </span>
              <b className="shrink-0 font-display text-lg font-medium tabular-nums" style={{ color: gainColor(c.pnlUsd) }}>{money(c.pnlUsd, true)}</b>
            </div>
          ))}
        </motion.div></R>
        {p.coins > top.length && <Line className="text-sm opacity-60">Top {top.length} of {num(p.coins)} by money put in.</Line>}
        <PumpLink />
      </Body>
    </>
  );
};

/** Pump.fun story, last card: the whole pump.fun year on one screen (share it from here). */
const PumpSummary = ({ s }: CardProps) => {
  const p = s.pumpfun!;
  const known = p.graduated + p.neverGraduated;
  const tiles: [string, string, string?][] = [
    ["Coins", num(p.coins)],
    ["Trades", num(p.trades)],
    ["Volume", money(p.volumeUsd)],
    ["Graduated", known ? `${num(p.graduated)} of ${num(known)}` : "n/a"],
  ];
  return (
    <>
      <Kicker>Pump.fun Wrapped &middot; {periodLabel(s)} &middot; {whoLabel(s)}</Kicker>
      <Body className="space-y-3">
        <Line className="text-lg opacity-80">Your result on pump.fun coins</Line>
        <Big className="text-[52px] tabular-nums @3xl:text-[72px]"><span style={{ color: gainColor(p.pnlUsd) }}>{money(p.pnlUsd, true)}</span></Big>
        <div className="grid grid-cols-2 gap-2">
          {tiles.map(([k, v]) => (
            <motion.div key={k} variants={rise} className="rounded-xl border border-white/10 bg-white/[0.07] px-3 py-2.5">
              <div className="text-xs opacity-60">{k}</div>
              <div className="truncate font-display text-xl font-medium tabular-nums">{v}</div>
            </motion.div>
          ))}
        </div>
        <R><motion.div variants={rise} className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.07] px-3 py-2.5 text-sm @3xl:px-4 @3xl:py-4 @3xl:text-base">
          {p.best && <Row k="Best" v={`$${p.best.symbol}`} n={p.best.pnlUsd} />}
          {p.worst && <Row k="Worst" v={`$${p.worst.symbol}`} n={p.worst.pnlUsd} />}
          <Row k="Everything else" n={p.otherPnlUsd} />
        </motion.div></R>
      </Body>
    </>
  );
};

export const CARDS: Record<CardId, (p: CardProps) => React.ReactNode> = {
  pumpYear: PumpYear, pumpGrad: PumpGrad, pumpBest: PumpBest, pumpCoins: PumpCoins, pumpSummary: PumpSummary,
  achievements: Achievements, guess: Guess,
  appFees: AppFees, bags: Bags, sniper: Sniper, revenge: Revenge,
  archetype: Archetype, overview: Overview, pnl: Pnl, profitTime: ProfitTime, best: Best, worst: Worst, roundTrip: RoundTrip,
  paperHands: PaperHands, diamondHands: DiamondHands, speed: Speed, narrative: Narrative, counterfactual: Counterfactual, gas: Gas, rugs: Rugs,
  airdrops: Airdrops, sleep: Sleep, bridges: Bridges, percentile: Percentile, chains: Chains, roast: Roast, summary: Summary,
};
