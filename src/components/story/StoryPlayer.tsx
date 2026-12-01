"use client";
import { AnimatePresence, motion } from "motion/react";
import { Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { TipJar } from "../TipJar";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CardId, WrappedStats } from "@/lib/engine/stats";
import type { PublicJob as PublicJobT } from "@/lib/store";
import { EVM_ENABLED } from "@/lib/site";
import { CARD_THEME, CARD_TITLE, liveCards, periodLabel, pumpStoryCards, shareText } from "../format";
import { CARDS, type CardCtx } from "./cards";
import { FitContent, stagger } from "./primitives";
import { Loading } from "./Loading";
import { hasGuesses, loadGuesses } from "../guesses";
import { ChartJobContext } from "./TradeChart";
import { pnlBackground } from "@/lib/backgrounds";

const CARD_MS = 7000;
const noopSubscribe = () => () => {};

type PublicJob = Pick<PublicJobT, "id" | "status" | "progress" | "error" | "stats"> & { createdAt?: number };

export function StoryPlayer({ job: initial, startCard, ngnRate, siteUrl, rarity = null, view }: { job: PublicJob; startCard?: string; ngnRate: number | null; siteUrl: string; rarity?: Record<string, number> | null; view?: string }) {
  const [job, setJob] = useState(initial);

  useEffect(() => {
    if (job.status === "done" || job.status === "error") return;
    const t = setInterval(async () => {
      try {
        const r = await fetch(`/api/wrapped/${job.id}`, { cache: "no-store" });
        if (r.ok) {
          const next = await r.json();
          if (next.status === "done" || next.status === "error") readyPing(next.status === "done");
          setJob(next);
        }
      } catch {}
    }, 2500);
    return () => clearInterval(t);
  }, [job.id, job.status]);

  // Opened from "Pump.fun Wrapped" on the homepage (?view=pump, read on the server): play the Pump.fun story.
  const [pumpOnly, setPumpOnly] = useState(view === "pump");
  const showFull = useCallback(() => { setPumpOnly(false); window.history.replaceState(null, "", `/w/${job.id}`); }, [job.id]);

  if (job.status === "error") return <ErrorScreen message={job.error ?? "Something went wrong."} />;
  if (job.status !== "done" || !job.stats) return <Loading progress={job.progress} startedAt={job.createdAt} jobId={job.id} />;
  if (pumpOnly && !job.stats.pumpfun) return <NoPumpScreen onFull={showFull} />;
  return <Story key={pumpOnly ? "pump" : "all"} id={job.id} s={job.stats} startCard={startCard} ngnRate={ngnRate} siteUrl={siteUrl} rarity={rarity} pump={pumpOnly} onFull={showFull} />;
}

/** The lookup finished while the viewer might be in another tab: say so in the tab title, a soft chime and a notification. */
function readyPing(ok: boolean) {
  if (typeof document === "undefined" || !document.hidden) return;
  const was = document.title;
  document.title = ok ? "✅ Your Wrapped is ready" : "⚠️ Your Wrapped hit a problem";
  const back = () => { if (!document.hidden) { document.title = was; document.removeEventListener("visibilitychange", back); } };
  document.addEventListener("visibilitychange", back);
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((f, k) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0.0001, ctx.currentTime + k * 0.18);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + k * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + k * 0.18 + 0.5);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + k * 0.18); o.stop(ctx.currentTime + k * 0.18 + 0.55);
    });
  } catch { /* browsers may block sound until the page was tapped */ }
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted")
      new Notification(ok ? "Your Wrapped is ready" : "Your Wrapped hit a problem", { body: ok ? "Tap to see your year onchain." : "Open the tab to see what happened.", icon: "/logo-96.png" });
  } catch {}
}

function Story({ id, s, startCard, ngnRate, siteUrl, rarity, pump = false, onFull }: { id: string; s: WrappedStats; startCard?: string; ngnRate: number | null; siteUrl: string; rarity: Record<string, number> | null; pump?: boolean; onFull?: () => void }) {
  const music = useRef<HTMLAudioElement>(null);
  const [musicPlaying, setMusicPlaying] = useState(false);
  // The track downloads only once the viewer interacts (first tap, swipe or key), never on page
  // load: browsers block sound before that anyway, and people just glancing don't pay for the file.
  // Muting is remembered on this device.
  useEffect(() => {
    const audio = music.current;
    if (!audio) return;
    audio.volume = 0.25;
    let muted = false;
    try { muted = localStorage.getItem("music:off") === "1"; } catch {}
    const start = (e: Event) => {
      if ((e.target as Element | null)?.closest?.("[data-music-toggle]")) return; // the button handles itself
      stop();
      if (!muted) void audio.play().catch(() => setMusicPlaying(false));
    };
    const stop = () => { window.removeEventListener("pointerdown", start); window.removeEventListener("keydown", start); };
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    return () => { stop(); audio.pause(); };
  }, []);
  const toggleMusic = () => {
    const audio = music.current;
    if (!audio) return;
    const remember = (off: boolean) => { try { if (off) localStorage.setItem("music:off", "1"); else localStorage.removeItem("music:off"); } catch {} };
    if (audio.paused) { remember(false); void audio.play().catch(() => setMusicPlaying(false)); }
    else { remember(true); audio.pause(); }
  };
  // "Your guesses vs reality" goes right after the bottom line, if they played the waiting-screen game here.
  const [guessed, setGuessed] = useState(false);
  useEffect(() => { const t = setTimeout(() => setGuessed(hasGuesses(loadGuesses(id))), 0); return () => clearTimeout(t); }, [id]);
  const cards = useMemo(() => {
    if (pump) return pumpStoryCards(s);
    const c = liveCards(s);
    if (!guessed) return c;
    const at = c.indexOf("pnl") >= 0 ? c.indexOf("pnl") + 1 : Math.min(2, c.length);
    return [...c.slice(0, at), "guess" as CardId, ...c.slice(at)];
  }, [s, guessed, pump]);
  const [i, setI] = useState(() => Math.max(0, (pump ? pumpStoryCards(s) : liveCards(s)).indexOf(startCard as CardId)));
  // The guess card is added after the first render: keep showing the same card if it lands before it.
  const added = useRef(false);
  useEffect(() => {
    if (pump || !guessed || added.current) return;
    added.current = true;
    const at = cards.indexOf("guess");
    const t = setTimeout(() => setI((x) => (startCard === "guess" ? at : x >= at && x > 0 ? x + 1 : x)), 0);
    return () => clearTimeout(t);
  }, [guessed, cards, startCard, pump]);
  const [dir, setDir] = useState(1);
  const [held, setHeld] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [compare, setCompare] = useState(false);
  const [currency, setCurrency] = useState<"USD" | "NGN">("USD");
  const tz = useSyncExternalStore(noopSubscribe, () => -new Date().getTimezoneOffset() / 60, () => 0);
  const down = useRef<{ x: number; t: number } | null>(null);
  // The last card's footer (buttons, games, notes, tip) changes height with screen size: measure it so
  // the card's content always ends above it instead of sliding underneath.
  const [footerH, setFooterH] = useState(0);
  const footerObs = useRef<ResizeObserver | null>(null);
  // Callback ref: works whenever the footer appears (the player can mount before the story is ready).
  const footer = useCallback((node: HTMLDivElement | null) => {
    footerObs.current?.disconnect();
    if (!node) return;
    footerObs.current = new ResizeObserver(() => setFooterH(Math.ceil(node.getBoundingClientRect().height)));
    footerObs.current.observe(node);
  }, []);
  const card = cards[i];
  const theme = CARD_THEME[card];
  const pnlBg = pnlBackground(s.archetype.title);
  // The viewer's own photo for the PnL card, from their gallery. It stays on this device (saved
  // in the browser, never uploaded), so shared links still show the default photo.
  const [myBg, setMyBg] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const bgInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const t = setTimeout(() => { try { setMyBg(localStorage.getItem(`bg:${id}`)); } catch {} }, 0);
    return () => clearTimeout(t);
  }, [id]);
  const pickBg = async (file: File | undefined) => {
    setPicking(false);
    if (!file || !file.type.startsWith("image/")) return;
    try {
      const img = await createImageBitmap(file);
      const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/jpeg", 0.8);
      setMyBg(url);
      try { localStorage.setItem(`bg:${id}`, url); } catch { /* full storage: still shown until the page closes */ }
    } catch { /* not a readable image */ }
  };
  // Closing the file picker without choosing: "cancel" where supported, else the window gets focus back.
  useEffect(() => {
    if (!picking) return;
    const el = bgInput.current;
    const done = () => setTimeout(() => setPicking(false), 300);
    el?.addEventListener("cancel", done);
    window.addEventListener("focus", done);
    return () => { el?.removeEventListener("cancel", done); window.removeEventListener("focus", done); };
  }, [picking]);
  const clearBg = () => { setMyBg(null); try { localStorage.removeItem(`bg:${id}`); } catch {} };
  const shownBg = myBg ? { src: myBg, credit: "", href: "" } : pnlBg;
  const paused = held || sheet || picking;


  const go = useCallback((d: number) => {
    setDir(d);
    setI((x) => Math.min(cards.length - 1, Math.max(0, x + d)));
  }, [cards.length]);

  // Keep the address bar on the current card, so copying the URL shares this card.
  useEffect(() => {
    window.history.replaceState(null, "", `/w/${id}/${card}${pump ? "?view=pump" : ""}`);
  }, [id, card, pump]);

  useEffect(() => {
    if (paused || i === cards.length - 1) return;
    const t = setTimeout(() => go(1), CARD_MS);
    return () => clearTimeout(t);
  }, [i, paused, go, cards.length]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") go(1);
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "Escape") setSheet(false);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [go]);

  const ctx: CardCtx = { tzOffsetH: tz, currency, setCurrency, ngnRate, rarity };
  const Card = CARDS[card];
  const url = `${siteUrl}/w/${id}/${card}${pump ? "?view=pump" : ""}`;
  const last = card === "summary" || card === "pumpSummary";

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-black sm:p-3">
      <audio ref={music} src="/music/happy-beats-business-moves-vol-1.mp3" loop preload="none" onPlay={() => setMusicPlaying(true)} onPause={() => setMusicPlaying(false)} />
      {/* Desktop: the card's colours glow behind the frame instead of a flat black page. */}
      <div className="pointer-events-none absolute inset-0 hidden sm:block" aria-hidden style={{ background: `radial-gradient(60% 70% at 30% 30%, ${theme.a}22, transparent 70%), radial-gradient(50% 60% at 75% 75%, ${theme.b}18, transparent 70%), #050507`, transition: "background 600ms ease" }} />
      <button aria-label="Previous card" onClick={() => go(-1)} disabled={i === 0}
        className="relative z-10 mr-5 hidden h-12 w-12 place-items-center rounded-full bg-white/10 text-xl text-white backdrop-blur transition hover:bg-white/20 disabled:opacity-0 sm:grid">‹</button>
      <div
        className="@container relative h-[100dvh] w-full overflow-hidden text-white sm:h-[calc(100dvh-24px)] sm:max-h-[1040px] sm:w-auto sm:aspect-[9/16] sm:rounded-[28px] sm:shadow-[0_30px_120px_rgba(0,0,0,0.6)] lg:aspect-auto lg:h-[min(820px,calc(100dvh-40px))] lg:w-[min(1280px,calc(100vw-180px))]"
        style={{ background: theme.bg, color: theme.ink, transition: "background 600ms ease" }}
      >
        <Glow a={theme.a} b={theme.b} k={card} />
        {card === "pnl" && shownBg && (
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shownBg.src} alt="" className="h-full w-full object-cover object-[70%_30%]" />
            <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${theme.bg} 0%, ${theme.bg}e6 38%, ${theme.bg}66 75%, ${theme.bg}33 100%), linear-gradient(0deg, ${theme.bg} 0%, transparent 45%)` }} />
          </div>
        )}
        {card === "pnl" && (
          <div className="absolute bottom-14 left-6 z-20 flex items-center gap-2 text-xs sm:left-7 @3xl:left-14"
            onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <input ref={bgInput} type="file" accept="image/*" className="hidden"
              onChange={(e) => { void pickBg(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" onClick={() => { setPicking(true); bgInput.current?.click(); }}
              className="rounded-full bg-white/15 px-3 py-1.5 font-semibold backdrop-blur transition-colors hover:bg-white/25">
              {myBg ? "Change photo" : "Use my photo"}
            </button>
            {myBg && <button type="button" onClick={clearBg} className="rounded-full px-2 py-1.5 opacity-70 transition-opacity hover:opacity-100">Reset</button>}
          </div>
        )}
        {card === "pnl" && !myBg && pnlBg && (
          // The licences ask for credit wherever the photo is shown.
          <a href={pnlBg.href} target="_blank" rel="noopener noreferrer" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
            className="absolute bottom-14 right-5 z-20 text-[10px] opacity-55 transition-opacity hover:opacity-90">Photo: {pnlBg.credit}</a>
        )}

        {/* progress */}
        <div className="absolute inset-x-0 top-0 z-20 flex gap-1 px-3 pt-3">
          {cards.map((c, n) => (
            <div key={c} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25">
              <div
                key={n === i ? `${c}-on` : c}
                className="h-full bg-white"
                style={
                  n < i ? { width: "100%" } : n > i ? { width: 0 } :
                    { width: i === cards.length - 1 ? "100%" : 0, animation: i === cards.length - 1 ? undefined : `wrapped-fill ${CARD_MS}ms linear forwards`, animationPlayState: paused ? "paused" : "running" }
                }
              />
            </div>
          ))}
        </div>
        <div className="absolute inset-x-0 top-6 z-20 flex items-center justify-between px-4 pt-2">
          <Link href="/" className="inline-flex items-center gap-1.5 font-display text-sm font-bold tracking-tight opacity-90">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-48.png" alt="" width={20} height={20} className="h-5 w-5" />Wrapped <span className="opacity-60">Onchain</span></Link>
          <div className="flex items-center gap-2">
            <button type="button" data-music-toggle aria-label={musicPlaying ? "Pause music" : "Play music"} aria-pressed={musicPlaying} onClick={toggleMusic} title="Happy Beats & Business Moves Vol. 1 by Sascha Ende"
              className="grid h-8 w-8 place-items-center rounded-full bg-white/15 backdrop-blur hover:bg-white/25">
              {musicPlaying ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button aria-label="Share this card" onClick={() => setSheet(true)} className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold backdrop-blur hover:bg-white/25">Share</button>
            <Link href="/" aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-sm backdrop-blur hover:bg-white/25">✕</Link>
          </div>
        </div>

        {/* card */}
        <div
          className="absolute inset-0 z-10 select-none"
          onPointerDown={(e) => { down.current = { x: e.clientX, t: Date.now() }; setHeld(true); }}
          onPointerUp={(e) => {
            setHeld(false);
            const d = down.current; down.current = null;
            if (!d) return;
            const dx = e.clientX - d.x;
            if (Math.abs(dx) > 50) return go(dx < 0 ? 1 : -1);
            if (Date.now() - d.t < 300) {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              go(e.clientX - r.left < r.width * 0.3 ? -1 : 1);
            }
          }}
          onPointerCancel={() => { setHeld(false); down.current = null; }}
        >
          <AnimatePresence mode="popLayout" custom={dir} initial={false}>
            <motion.section
              key={card}
              custom={dir}
              initial={{ opacity: 0, x: dir * 60, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: dir * -60, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              className={`absolute inset-0 flex flex-col px-6 pt-[72px] sm:px-7 @3xl:px-14 @3xl:pt-[84px] ${last ? "" : "pb-16"}`}
              style={last ? { paddingBottom: Math.max(footerH + 16, 196) } : undefined}
              aria-label={CARD_TITLE[card]}
            >
              <motion.div variants={stagger} initial="hidden" animate="show" className="flex min-h-0 flex-1 flex-col">
                <FitContent>
                  <ChartJobContext.Provider value={id}><Card s={s} ctx={ctx} /></ChartJobContext.Provider>
                </FitContent>
              </motion.div>
            </motion.section>
          </AnimatePresence>
        </div>

        {/* footer */}
        <div ref={footer} className="absolute inset-x-0 bottom-0 z-20 px-5 pb-5">
          {card === "pumpSummary" ? (
            <div className="space-y-3 @3xl:px-9">
              <div className="grid grid-cols-2 gap-2.5 @3xl:grid-cols-3 @3xl:gap-3">
                <button onClick={() => setSheet(true)} className="col-span-2 w-full rounded-2xl bg-white py-3.5 @3xl:col-span-1 font-display text-base font-bold text-black active:scale-[0.98]">Share my Pump.fun Wrapped</button>
                <button onClick={onFull} className="w-full rounded-2xl border border-white/40 bg-white/10 py-3 text-sm font-semibold @3xl:py-3.5">See my full Wrapped</button>
                <Link href={`/pump/${id}`} className="block w-full rounded-2xl border border-white/25 py-3 text-center text-sm font-semibold @3xl:py-3.5">Every coin</Link>
              </div>
              <div className="text-center text-xs"><Link href="/" className="opacity-60 underline-offset-4 hover:underline">Check another wallet</Link></div>
              <div className="text-center"><TipJar /></div>
            </div>
          ) : card === "summary" ? (
            <div className="space-y-3 @3xl:px-9">
              <div className="grid grid-cols-2 gap-2.5 @3xl:grid-cols-3 @3xl:gap-3">
                <button onClick={() => setSheet(true)} className="col-span-2 w-full rounded-2xl bg-white py-3.5 @3xl:col-span-1 font-display text-base font-bold text-black active:scale-[0.98]">Share my Wrapped</button>
                <button onClick={() => setCompare(true)} className="w-full rounded-2xl border border-white/40 bg-white/10 py-3 text-sm font-semibold @3xl:py-3.5">Compare with a friend</button>
                <Link href="/" className="block w-full rounded-2xl border border-white/25 py-3 text-center text-sm font-semibold @3xl:py-3.5">Check another wallet</Link>
              </div>
              <div className="grid grid-cols-2 gap-2 text-center text-xs font-semibold @3xl:text-sm">
                <Link href={`/w/${id}/coins`} className="col-span-2 rounded-2xl border border-amber-300/50 bg-amber-300/10 px-1 py-2.5 text-amber-100">Every coin in your story</Link>
                <Link href={`/g/${id}`} className="rounded-2xl border border-cyan-300/50 bg-cyan-300/10 px-1 py-2.5 text-cyan-100">Win or lose?</Link>
                <Link href={`/ask/${id}`} className="rounded-2xl border border-fuchsia-300/50 bg-fuchsia-300/10 px-1 py-2.5 text-fuchsia-100">Ask this wallet</Link>
              </div>
              <Notes s={s} />
              <div className="text-center"><TipJar /></div>
            </div>
          ) : (
            <div className="flex items-center justify-between text-xs">
              <span className="opacity-50">{periodLabel(s)} · estimates</span>
              <Link href="/" className="rounded-full bg-white/15 px-3 py-1.5 font-semibold backdrop-blur hover:bg-white/25">Get your own →</Link>
            </div>
          )}
        </div>

        <AnimatePresence>
          {sheet && <ShareSheet onClose={() => setSheet(false)} url={url} text={shareText(s, card)} image={`/api/og/${id}/${card}`} />}
          {compare && <CompareSheet onClose={() => setCompare(false)} myId={id} timeframe={s.meta.timeframe} chain={s.meta.chain ?? "solana"} />}
        </AnimatePresence>
      </div>
      <button aria-label="Next card" onClick={() => go(1)} disabled={i === cards.length - 1}
        className="relative z-10 ml-5 hidden h-12 w-12 place-items-center rounded-full bg-white/10 text-xl text-white backdrop-blur transition hover:bg-white/20 disabled:opacity-0 sm:grid">›</button>
    </div>
  );
}

function Glow({ a, b, k }: { a: string; b: string; k: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <motion.div key={k + "a"} className="absolute -left-1/4 -top-1/4 h-[70%] w-[90%] rounded-full blur-3xl"
        style={{ background: a, opacity: 0.45 }} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: [1, 1.15, 1], opacity: 0.45, x: [0, 30, 0] }}
        transition={{ default: { duration: 9, repeat: Infinity, ease: "easeInOut" }, opacity: { duration: 0.8 } }} />
      <motion.div key={k + "b"} className="absolute -bottom-1/4 -right-1/4 h-[60%] w-[80%] rounded-full blur-3xl"
        style={{ background: b, opacity: 0.3 }} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: [1.1, 0.95, 1.1], opacity: 0.3, y: [0, -30, 0] }}
        transition={{ default: { duration: 11, repeat: Infinity, ease: "easeInOut" }, opacity: { duration: 0.8 } }} />
      <div className="absolute inset-0 bg-[radial-gradient(transparent_40%,rgba(0,0,0,0.35))]" />
    </div>
  );
}

function Notes({ s }: { s: WrappedStats }) {
  const lines = useMemo(() => {
    const l = [s.meta.note];
    if (s.meta.truncated && s.meta.txCap) l.push(`Very active wallet: we read the newest ${s.meta.txCap.toLocaleString()} transactions per wallet.`);
    return [...new Set([...l, ...(s.meta.notes ?? [])])];
  }, [s]);
  return (
    <details className="text-[11px] opacity-60" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <summary className="cursor-pointer text-center">About these numbers</summary>
      <ul className="mt-2 max-h-24 list-disc space-y-1 overflow-auto pl-4">{lines.map((x) => <li key={x}>{x}</li>)}</ul>
    </details>
  );
}

function ShareSheet({ onClose, url, text, image }: { onClose: () => void; url: string; text: string; image: string }) {
  const [copied, setCopied] = useState(false);
  const xUrl = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <motion.div className="absolute inset-0 z-30 flex items-end bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        role="dialog" aria-label="Share"
        className="w-full space-y-3 rounded-t-3xl bg-neutral-950 p-5 pb-7 text-white"
        initial={{ y: 300 }} animate={{ y: 0 }} exit={{ y: 300 }} transition={{ type: "spring", stiffness: 300, damping: 32 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-white/30" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image} alt="Share preview" className="aspect-[1200/630] w-full rounded-xl bg-white/5 object-cover" />
        <a href={xUrl} target="_blank" rel="noopener noreferrer" className="block rounded-2xl bg-white py-3.5 text-center font-display font-bold text-black">Post on X</a>
        <div className="grid grid-cols-3 gap-2 text-sm font-semibold">
          <button className="rounded-2xl bg-white/10 py-3" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
          <a className="rounded-2xl bg-white/10 py-3 text-center" href={image} download="onchain-wrapped.png">Save image</a>
          <button className="rounded-2xl bg-white/10 py-3 disabled:opacity-40" disabled={!canShare} onClick={() => navigator.share?.({ text, url }).catch(() => {})}>More</button>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** Ask for a friend's wallet, start their lookup (same period), then open the head-to-head page. */
function CompareSheet({ onClose, myId, timeframe, chain }: { onClose: () => void; myId: string; timeframe: string; chain: "solana" | "elysium" }) {
  // Same chain as this story: an Elysium Wrapped compares against another Elysium wallet.
  const ely = chain === "elysium";
  const router = useRouter();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    if (!input.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/wrapped", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: input.trim(), timeframe, chain }) });
      const j = await r.json();
      if (!r.ok || !j.id) throw new Error(j.error ?? "Couldn't start that lookup.");
      router.push(`/vs/${myId}/${j.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start that lookup.");
      setBusy(false);
    }
  };
  return (
    <motion.div className="absolute inset-0 z-30 flex items-end bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.form
        role="dialog" aria-label="Compare with a friend"
        className="w-full space-y-3 rounded-t-3xl bg-neutral-950 p-5 pb-7 text-white"
        initial={{ y: 300 }} animate={{ y: 0 }} exit={{ y: 300 }} transition={{ type: "spring", stiffness: 300, damping: 32 }}
        onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); void go(); }}
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-white/30" />
        <div className="font-display text-xl font-bold">Compare with a friend</div>
        <p className="text-sm opacity-70">{ely ? "Paste their Elysium 0x wallet." : EVM_ENABLED ? "Paste their wallet, ENS or .sol name." : "Paste their Solana wallet or .sol name."} Same period as yours.</p>
        <input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder={ely ? "Elysium 0x address" : EVM_ENABLED ? "0x… · name.eth · name.sol · Solana address" : "Solana address or name.sol"}
          className="w-full rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-3.5 text-base outline-none focus:border-white/40" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
        {error && <p className="text-sm text-red-300">{error}</p>}
        <button type="submit" disabled={busy || !input.trim()} className="w-full rounded-2xl bg-white py-3.5 font-display font-bold text-black disabled:opacity-50">
          {busy ? "Starting…" : "Go head to head"}
        </button>
      </motion.form>
    </motion.div>
  );
}

function NoPumpScreen({ onFull }: { onFull: () => void }) {
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-[#06160C] p-6 text-center text-white">
      <div className="max-w-sm space-y-4">
        <div className="font-display text-3xl font-bold">No pump.fun coins here</div>
        <p className="opacity-75">This wallet didn&apos;t buy any pump.fun coins in this period. Its full Wrapped is ready though.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button onClick={onFull} className="rounded-2xl bg-white px-6 py-3 font-semibold text-black">See the full Wrapped</button>
          <Link href="/" className="rounded-2xl bg-white/10 px-6 py-3 font-semibold">Try another wallet</Link>
        </div>
      </div>
    </div>
  );
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-black p-6 text-center text-white">
      <div className="max-w-sm space-y-4">
        <div className="font-display text-3xl font-bold">That didn&apos;t work</div>
        <p className="opacity-75">{message}</p>
        <Link href="/" className="inline-block rounded-2xl bg-white px-6 py-3 font-semibold text-black">Try another wallet</Link>
      </div>
    </div>
  );
}
