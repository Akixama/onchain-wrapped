// Scans for src/data/runners-2026.json (writes out/runners-scan.json; merge checked coins by hand): coins launched in 2026 whose peak market cap landed between
// $50M and $500M, for Solana and Elysium. Peak market cap = all-time-high price x total supply (FDV),
// from CoinGecko. Launch = the coin's first trading pair (DexScreener) or, failing that, its first
// CoinGecko price. Lore is added by hand in src/data/runners-lore.ts, with sources.
//   npx tsx scripts/runners.mts
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const CG = "https://api.coingecko.com/api/v3";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function get<T>(url: string, tries = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(40_000) });
      if (r.status === 429 && i < tries) { await sleep(15_000 * (i + 1)); continue; }
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return (await r.json()) as T;
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(5_000 * (i + 1));
    }
  }
}

interface Market { id: string; symbol: string; name: string; image: string; ath: number | null; ath_date: string | null; total_supply: number | null; max_supply: number | null; market_cap: number | null; fully_diluted_valuation: number | null; current_price: number | null }
const CATS: [string, "solana" | "elysium"][] = [
  ["pump-fun", "solana"], ["letsbonk-fun-ecosystem", "solana"], ["solana-meme-coins", "solana"], ["elysium-kinetiq-ecosystem", "elysium"],
];

const markets = new Map<string, Market & { chain: "solana" | "elysium"; cats: string[] }>();
for (const [cat, chain] of CATS) {
  for (let page = 1; page <= 16; page++) {
    const rows = await get<Market[]>(`${CG}/coins/markets?vs_currency=usd&category=${cat}&order=market_cap_desc&per_page=250&page=${page}`);
    for (const m of rows) {
      const prev = markets.get(m.id);
      if (prev) prev.cats.push(cat); else markets.set(m.id, { ...m, chain, cats: [cat] });
    }
    console.error(cat, "page", page, rows.length);
    await sleep(6_000);
    if (rows.length < 250) break;
  }
}

// Peak-market-cap range per chain. Elysium is young (mainnet Nov 2026), so its range is smaller.
const BANDS = { solana: [50e6, 500e6], elysium: [1e6, 30e6] } as const;
const NOT_A_LAUNCH = /\b(wrapped|staked|usd[ct]?|bridged)\b/i; // wrapped majors, staking tokens, stablecoins
const peak = (m: Market) => (m.ath ?? 0) * (m.total_supply || m.max_supply || 0);
const inBand = [...markets.values()].filter((m) => {
  const p = peak(m), [lo, hi] = BANDS[m.chain];
  return !NOT_A_LAUNCH.test(m.name) && p >= lo * 0.9 && p <= hi * 1.1;
});
console.error("coins seen", markets.size, "peak in ~band", inBand.length);

// Contract addresses
const list = await get<{ id: string; platforms: Record<string, string> }[]>(`${CG}/coins/list?include_platform=true`);
const plat = new Map(list.map((c) => [c.id, c.platforms]));
const addrOf = (id: string, chain: string) => {
  const p = plat.get(id) ?? {};
  return chain === "solana" ? p["solana"] : (Object.entries(p).find(([k]) => /elysium|kinetiq/i.test(k))?.[1] ?? null);
};

// Launch dates from DexScreener (earliest pair)
const launch = new Map<string, { ts: number; dex: string; pair: string }>();
const sol = inBand.map((m) => addrOf(m.id, m.chain)).filter((a): a is string => !!a && !a.startsWith("0x"));
for (let i = 0; i < sol.length; i += 30) {
  const pairs = await get<{ baseToken: { address: string }; pairCreatedAt?: number; dexId: string; pairAddress: string }[]>(`https://api.dexscreener.com/tokens/v1/solana/${sol.slice(i, i + 30).join(",")}`).catch(() => []);
  for (const p of pairs) {
    if (!p.pairCreatedAt) continue;
    const cur = launch.get(p.baseToken.address);
    if (!cur || p.pairCreatedAt < cur.ts) launch.set(p.baseToken.address, { ts: p.pairCreatedAt, dex: p.dexId, pair: p.pairAddress });
  }
  await sleep(1_200);
}

const out = [];
for (const m of inBand) {
  const address = addrOf(m.id, m.chain) ?? null;
  let launchedTs = address ? launch.get(address)?.ts ?? null : null;
  let launchSource = launchedTs ? "dexscreener" : null;
  if (!launchedTs) {
    // First CoinGecko price as a fallback (and the only source on Elysium).
    const ch = await get<{ prices: [number, number][] }>(`${CG}/coins/${m.id}/market_chart?vs_currency=usd&days=365`).catch(() => null);
    await sleep(7_000);
    if (ch?.prices.length) { launchedTs = ch.prices[0][0]; launchSource = "coingecko-first-price"; }
  }
  if (!launchedTs || new Date(launchedTs).getUTCFullYear() !== 2026) continue;
  // The peak must come after the launch and inside 2026; otherwise the "launch" is just a newer pair of an older coin.
  const peakAt = m.ath_date ? Date.parse(m.ath_date) : null;
  if (!peakAt || new Date(peakAt).getUTCFullYear() !== 2026 || peakAt < launchedTs - 2 * 86_400_000) continue;
  const p = peak(m), [lo, hi] = BANDS[m.chain];
  if (p < lo || p > hi) continue;
  out.push({
    id: m.id, chain: m.chain, symbol: m.symbol.toUpperCase(), name: m.name, image: m.image, address,
    launchedTs, launchSource, peakTs: m.ath_date ? Date.parse(m.ath_date) : null, athPrice: m.ath,
    supply: m.total_supply || m.max_supply, peakMc: Math.round(p), nowMc: Math.round(m.fully_diluted_valuation ?? (m.current_price ?? 0) * (m.total_supply ?? 0)),
    pumpfun: m.cats.includes("pump-fun") || (address?.endsWith("pump") ?? false), bonk: m.cats.includes("letsbonk-fun-ecosystem"),
  });
}
out.sort((a, b) => b.peakMc - a.peakMc);
// Written beside the live list, never over it: new coins are checked by hand before they go on the page.
const dest = process.argv[2] ?? "out/runners-scan.json";
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify({ builtAt: new Date().toISOString(), bands: BANDS, coins: out }, null, 2));
console.log(out.length, "runners"); for (const c of out) console.log(c.chain, c.symbol, c.name, Math.round(c.peakMc / 1e6) + "M", new Date(c.launchedTs).toISOString().slice(0, 10), c.launchSource);
