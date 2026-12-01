import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CardId, WrappedStats } from "@/lib/engine/stats";
import { getJob } from "@/lib/store";
import { NARRATIVE_LABEL } from "@/lib/engine/extras";
import { CARD_THEME, CHAIN_COLOR, CHAIN_NAME, hourLabel, num, pct, periodLabel, price, usd, whoLabel, afterLaunch, waitLabel, tradeMath } from "@/components/format";
import { EVM_ENABLED } from "@/lib/site";
import { ACHIEVEMENT_BY_ID, ACHIEVEMENTS, TIER_LABEL } from "@/lib/achievements-catalog";
import { liveCards, pumpStoryCards, rarestFirst } from "@/components/format";
import { getRarity } from "@/lib/rarity";
import { pnlBackground } from "@/lib/backgrounds";

// Fonts are the same for every request: read once.
const fontDir = join(process.cwd(), "assets", "fonts");
const [display, body, bodySemi] = await Promise.all([
  readFile(join(fontDir, "space-grotesk-latin-700-normal.woff")),
  readFile(join(fontDir, "inter-latin-400-normal.woff")),
  readFile(join(fontDir, "inter-latin-600-normal.woff")),
]);
const logo = `data:image/png;base64,${(await readFile(join(process.cwd(), "assets", "logo-96.png"))).toString("base64")}`;

const W = 1200, H = 630;
const green = "#4ADE80", red = "#F87171";
const signColor = (n: number) => (n >= 0 ? green : red);
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

interface Content { kicker: string; lead?: string; big: string; bigColor?: string; sub?: string; chips?: { label: string; color?: string }[] }

function content(s: WrappedStats, card: CardId, rarity: Record<string, number> | null = null): Content {
  const m = (n: number, sign = false) => usd(n, { sign });
  switch (card) {
    case "archetype":
      return { kicker: "My onchain personality", big: s.archetype.title, sub: s.archetype.tagline, chips: s.overview.chainsUsed.map((c) => ({ label: CHAIN_NAME[c], color: CHAIN_COLOR[c] })) };
    case "overview":
      return { kicker: "The numbers", big: `${num(s.overview.totalTrades)} trades`, sub: `${m(s.overview.volumeUsd)} volume${s.overview.chainsUsed.length > 1 ? ` across ${s.overview.chainsUsed.length} chains` : ""} · ${s.overview.activeDays} active days` };
    case "pnl":
      return { kicker: "Trading result", big: m(s.pnl.totalUsd, true), bigColor: signColor(s.pnl.totalUsd), sub: `${pct(s.pnl.winRate)} win rate · ${s.pnl.wins} wins, ${s.pnl.losses} losses` };
    case "best": {
      const t = s.bestTrade!;
      return { kicker: "Best trade", lead: `$${t.symbol}`, big: m(t.pnlUsd, true), bigColor: green, sub: `In at ${price(t.avgEntry)}${t.avgExit ? `, out at ${price(t.avgExit)}` : ""}` };
    }
    case "worst": {
      const t = s.worstTrade!;
      return { kicker: "Worst trade", lead: `$${t.symbol}`, big: m(t.pnlUsd), bigColor: red, sub: tradeMath(t, m).main };
    }
    case "roundTrip": {
      const r = s.roundTrip!;
      return { kicker: "The round trip", lead: `Up ${m(r.peakGainUsd)} on $${r.symbol}…`, big: `walked out with ${m(r.endedWithUsd, true)}`, bigColor: signColor(r.endedWithUsd) };
    }
    case "paperHands": {
      const p = s.paperHands!;
      return { kicker: "Paper hands", lead: `Sold $${p.symbol} before it ran ${Math.round(p.laterPeak / p.soldAt)}x`, big: `${m(p.missedUsd)} left on the table`, bigColor: "#F9A8D4" };
    }
    case "diamondHands": {
      const d = s.diamondHands!;
      return { kicker: "Diamond hands", lead: `$${d.symbol}`, big: `${d.daysHeld} days`, sub: `${d.stillHolding ? "Still holding" : "Then sold"} · ${m(d.pnlUsd, true)}` };
    }
    case "counterfactual": {
      const c = s.counterfactual;
      const held = c.verdict === "should_have_held";
      return { kicker: `If I'd just held ${c.major.replace("+", " & ")}`, big: held ? `${m(c.justHeldDiffUsd)} richer` : `${m(-c.justHeldDiffUsd)} poorer`, bigColor: held ? "#FBBF24" : green, sub: held ? "Should've just held." : "My trading actually won." };
    }
    case "revenge": {
      const r = s.revenge!;
      return { kicker: "Revenge trading", lead: "After a loss, my next buy came in", big: waitLabel(r.gapAfterLossSec), bigColor: "#FCA5A5",
        sub: `After a win: ${waitLabel(r.gapAfterWinSec)} · Trades right after a loss won ${Math.round(r.revenge.winRate * 100)}% (normally ${Math.round(r.normal.winRate * 100)}%)` };
    }
    case "sniper": {
      const n = s.sniper!;
      const f = n.fastest;
      return { kicker: "Launch sniper", lead: "Coins I bought within a minute of launch", big: `${Math.round((n.within60s / n.checked) * 100)}%`, bigColor: "#7DD3FC",
        sub: f ? `Fastest: $${f.symbol}, ${f.sec <= 0 ? "the same second it launched" : `${afterLaunch(f.sec)} after launch`}` : undefined };
    }
    case "bags": {
      const b = s.bags!;
      const diff = b.valueUsd - b.costUsd;
      return { kicker: "Bags still held", lead: `${num(b.count)} coin${b.count === 1 ? "" : "s"} I haven't sold`, big: m(b.valueUsd), bigColor: "#6EE7B7", sub: `Paid ${m(b.costUsd)} · ${diff >= 0 ? "up" : "down"} ${m(Math.abs(diff))} on paper${b.dead ? ` · ${b.dead} dead` : ""}` };
    }
    case "appFees": {
      const f = s.appFees!;
      const one = f.byApp.length === 1 || (f.byApp[0] && f.byApp[0].usd >= f.totalUsd * 0.8);
      return { kicker: one ? `Paid to ${f.byApp[0].app}` : "Paid to trading apps", big: m(f.totalUsd), bigColor: "#FDA4AF", sub: `in fees on ${num(f.trades)} trades · ${(f.avgRate * 100).toFixed(1)}% each` };
    }
    case "gas":
      return { kicker: "Gas burned", big: m(s.gas.totalUsd), bigColor: "#FDBA74", sub: `${num(s.gas.txCount)} transactions · priciest ${m(s.gas.priciestTxUsd)}` };
    case "rugs":
      return { kicker: "Rugs", big: `${s.rugs.count} caught · ${s.rugs.dodged} dodged`, sub: s.rugs.count ? `Cost me ${m(s.rugs.lostUsd)}` : "Untouchable." };
    case "pumpYear": {
      const p = s.pumpfun!;
      return { kicker: "My Pump.fun Wrapped", lead: `${num(p.coins)} coins from pump.fun (${Math.round(p.share * 100)}% of mine)`, big: m(p.pnlUsd, true), bigColor: signColor(p.pnlUsd),
        sub: `${num(p.trades)} trades · ${m(p.volumeUsd)} volume · everything else: ${m(p.otherPnlUsd, true)}` };
    }
    case "pumpGrad": {
      const p = s.pumpfun!;
      const known = p.graduated + p.neverGraduated;
      if (!known) return { kicker: "Pump.fun · did they graduate?", big: "Status unavailable", sub: `${p.unchecked} coins couldn't be checked during this lookup` };
      return { kicker: "Pump.fun · did they graduate?", lead: "Of the pump.fun coins I bought", big: `${p.graduated} graduated`, bigColor: "#4ADE80",
        sub: `${Math.round((p.graduated / known) * 100)}% of those checked · ${p.graduatedAlive} still trading · ${p.neverGraduated} never graduated${p.unchecked ? ` · ${p.unchecked} unchecked` : ""}${p.launched ? ` · I launched ${p.launched}` : ""}` };
    }
    case "pumpBest": {
      const p = s.pumpfun!;
      const c = p.best ?? p.worst!;
      return { kicker: "My best & worst pump", lead: `$${c.symbol}`, big: m(c.pnlUsd, true), bigColor: signColor(c.pnlUsd),
        sub: p.best && p.worst ? `Worst: $${p.worst.symbol} ${m(p.worst.pnlUsd)}` : `Put in ${m(c.costUsd)}, got back ${m(c.proceedsUsd)}` };
    }
    case "pumpCoins": {
      const p = s.pumpfun!;
      const l = p.list ?? [];
      return { kicker: "My biggest pump.fun bets", big: l[0] ? `$${l[0].symbol}` : `${num(p.coins)} coins`, bigColor: l[0] ? signColor(l[0].pnlUsd) : undefined,
        sub: l.slice(0, 4).map((c) => `$${c.symbol} ${m(c.pnlUsd, true)}`).join(" · ") };
    }
    case "pumpSummary": {
      const p = s.pumpfun!;
      return { kicker: "My Pump.fun Wrapped", lead: `${num(p.coins)} coins · ${num(p.trades)} trades`, big: m(p.pnlUsd, true), bigColor: signColor(p.pnlUsd),
        sub: [p.graduated + p.neverGraduated ? `${p.graduated} graduated` : "", p.best ? `best: $${p.best.symbol} ${m(p.best.pnlUsd, true)}` : ""].filter(Boolean).join(" · ") };
    }
    case "achievements": {
      const e = rarestFirst(s.achievements!.earned, rarity);
      const top = e[0] && ACHIEVEMENT_BY_ID[e[0].id];
      return {
        kicker: "My rarest achievements", lead: top ? `${top.emoji} ${top.name}` : undefined, big: `${e.length} of ${ACHIEVEMENTS.length} unlocked`, bigColor: "#FCD34D",
        sub: top ? `${top.desc}${rarity?.[top.id] !== undefined ? ` · ${rarity[top.id]}% of wallets` : ` · ${TIER_LABEL[top.tier]}`}` : undefined,
        chips: e.slice(1, 5).map((x) => ({ label: `${ACHIEVEMENT_BY_ID[x.id].emoji} ${ACHIEVEMENT_BY_ID[x.id].name}` })),
      };
    }
    case "airdrops":
      return { kicker: "Airdrops", big: `${s.airdrops.count} claimed`, sub: `about ${m(s.airdrops.valueUsd)} of free money` };
    case "sleep":
      return { kicker: "Sleep schedule", lead: "Most active trading hour", big: `${hourLabel(s.sleep.peakHourUtc)} UTC`, sub: `${s.sleep.peakHourCount} trades at that hour` };
    case "chains": {
      const rows = Object.entries(s.pnl.byChain).sort((a, b) => b[1]!.pnlUsd - a[1]!.pnlUsd);
      return {
        kicker: "Profit by chain", big: m(s.pnl.totalUsd, true), bigColor: signColor(s.pnl.totalUsd),
        chips: rows.map(([c, v]) => ({ label: `${CHAIN_NAME[c]} ${m(v!.pnlUsd, true)}`, color: CHAIN_COLOR[c] })),
      };
    }
    case "roast":
      return { kicker: "The roast", big: s.roast?.text ?? "", sub: undefined };
    case "percentile":
      return { kicker: "Ranking", big: `Top ${Math.max(1, Math.round(100 - (s.percentile.activity ?? 0)))}%`, sub: "most active of everyone who checked" };
    case "bridges":
      return { kicker: "Bridge journey", big: s.bridges.journey.map((c) => CHAIN_NAME[c]).join(" → "), sub: `${m(s.bridges.totalUsd)} moved across chains` };
    case "profitTime": {
      const t = s.profitTimeline!;
      const final = (t.points.at(-1)?.[1] ?? 0) + t.openUsd;
      const day = (d: { ts: number; usd: number }) => new Date(d.ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
      return {
        kicker: "Profit over time", big: m(final, true), bigColor: signColor(final),
        sub: [t.bestDay && `Best day ${day(t.bestDay)}: ${m(t.bestDay.usd, true)}`, t.worstDay && `worst ${day(t.worstDay)}: ${m(t.worstDay.usd, true)}`].filter(Boolean).join(" · "),
      };
    }
    case "speed": {
      const f = s.speed!.fastestFlip!;
      const secs = f.seconds < 90 ? `${f.seconds} seconds` : f.seconds < 5400 ? `${Math.round(f.seconds / 60)} minutes` : `${Math.round(f.seconds / 360) / 10} hours`;
      return { kicker: "Fastest flip", lead: `In and out of $${f.symbol} in`, big: secs, sub: `${f.pnlUsd >= 0 ? "Made" : "Cost"} ${m(Math.abs(f.pnlUsd))} · ${s.speed!.underMinutePct}% of my trades sold within a minute` };
    }
    case "narrative": {
      const top = s.narratives!.top;
      return {
        kicker: "Favourite narrative", big: `${NARRATIVE_LABEL[top[0].id]}`, sub: `${num(top[0].trades)} trades · ${m(top[0].pnlUsd, true)}`,
        chips: top.slice(1, 5).map((x) => ({ label: `${NARRATIVE_LABEL[x.id]} ${m(x.pnlUsd, true)}` })),
      };
    }
    default:
      return {
        kicker: "My Wrapped Onchain", big: s.archetype.title,
        sub: [`${num(s.overview.totalTrades)} trades`, m(s.pnl.totalUsd, true) + " PnL", s.bestTrade && `best: $${s.bestTrade.symbol}`].filter(Boolean).join(" · "),
      };
  }
}

export async function GET(_req: Request, ctx: RouteContext<"/api/og/[id]/[card]">) {
  const { id, card: rawCard } = await ctx.params;
  const job = await getJob(id);
  const s = job?.stats;
  const card = (rawCard.replace(/\.png$/, "") as CardId) || "summary";
  const valid = s && (liveCards(s).includes(card) || pumpStoryCards(s).includes(card) || card === "summary");
  const rarity = valid && card === "achievements" ? await getRarity().then((r) => r.pct).catch(() => null) : null;
  const c: Content = valid ? content(s, card, rarity) : { kicker: "Wrapped Onchain", big: "Your onchain year, wrapped.", sub: "Paste a Solana or Elysium wallet." };
  const t = CARD_THEME[valid ? card : "summary"];
  // Background art for the PnL card (see lib/backgrounds.ts). Read from disk; a missing file just means no art.
  const bg = valid && card === "pnl" ? pnlBackground(s.archetype.title) : null;
  const bgArt = bg ? await readFile(join(process.cwd(), "public", bg.src.replace(/^\//, "")))
    .then((b) => `data:image/${bg.src.endsWith(".png") ? "png" : bg.src.endsWith(".webp") ? "webp" : "jpeg"};base64,${b.toString("base64")}`).catch(() => null) : null;
  const bigSize = c.big.length > 120 ? 40 : c.big.length > 60 ? 48 : c.big.length > 28 ? 64 : c.big.length > 18 ? 84 : 112;

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", position: "relative", background: t.bg, color: t.ink, fontFamily: "Inter", overflow: "hidden" }}>
        {bgArt && (
          <div style={{ position: "absolute", right: 0, top: 0, width: 760, height: H, display: "flex" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={bgArt} width={760} height={H} alt="" style={{ objectFit: "cover", width: 760, height: H }} />
            <div style={{ position: "absolute", left: 0, top: 0, width: 760, height: H, display: "flex", backgroundImage: `linear-gradient(90deg, ${rgba(t.bg, 1)} 0%, ${rgba(t.bg, 0.6)} 40%, ${rgba(t.bg, 0.1)} 100%)` }} />
            <div style={{ position: "absolute", right: 72, top: 120, display: "flex", fontSize: 16, opacity: 0.6 }}>Photo: {bg!.credit}</div>
          </div>
        )}
        {/* Satori clips blur() to a box, so the glows are radial gradients instead. */}
        <div style={{ position: "absolute", left: 0, top: 0, width: 1000, height: 760, display: "flex", backgroundImage: `radial-gradient(circle at 15% 10%, ${rgba(t.a, 0.55)} 0%, ${rgba(t.a, 0)} 60%)` }} />
        <div style={{ position: "absolute", left: 620, top: 160, width: 900, height: 900, display: "flex", backgroundImage: `radial-gradient(circle, ${rgba(t.b, 0.35)} 0%, ${rgba(t.b, 0)} 65%)` }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "64px 72px", width: "100%", position: "relative" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: 4, textTransform: "uppercase", opacity: 0.75 }}>{c.kicker}</div>
            <div style={{ display: "flex", alignItems: "center", fontFamily: "SpaceGrotesk", fontSize: 28 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} width={40} height={40} alt="" style={{ marginRight: 12 }} />
              Wrapped&nbsp;<span style={{ opacity: 0.6 }}>Onchain</span>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {c.lead && <div style={{ fontSize: 44, fontWeight: 600, opacity: 0.9 }}>{c.lead}</div>}
            <div style={{ fontFamily: "SpaceGrotesk", fontSize: bigSize, lineHeight: 1, letterSpacing: -2, color: c.bigColor ?? t.ink }}>{c.big}</div>
            {c.sub && <div style={{ fontSize: 32, opacity: 0.8 }}>{c.sub}</div>}
            {c.chips && (
              <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
                {c.chips.slice(0, 6).map((x) => (
                  <div key={x.label} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 18px", borderRadius: 999, background: "rgba(255,255,255,0.12)", fontSize: 24 }}>
                    <div style={{ width: 12, height: 12, borderRadius: 99, background: x.color ?? "#fff" }} />
                    {x.label}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24, opacity: 0.7 }}>
            <span>{s ? `${whoLabel(s)} · ${periodLabel(s)}` : (EVM_ENABLED ? "Solana · Ethereum · Base · Arbitrum · BNB · Polygon · Optimism" : "Solana")}</span>
            <span>Get yours →</span>
          </div>
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: "SpaceGrotesk", data: display, weight: 700, style: "normal" },
        { name: "Inter", data: body, weight: 400, style: "normal" },
        { name: "Inter", data: bodySemi, weight: 600, style: "normal" },
      ],
      emoji: "twemoji",
      headers: { "cache-control": job?.status === "done" ? "public, max-age=86400, immutable" : "no-store" },
    },
  );
}

