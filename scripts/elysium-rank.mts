// Quick result for several Elysium wallets, to pick a good demo.
//   node --env-file=.env.local --import tsx scripts/elysium-rank.mts <0x...> <0x...> ...
import { runWrapped } from "../src/lib/pipeline";

for (const w of process.argv.slice(2)) {
  const t0 = Date.now();
  try {
    const run = await runWrapped({ addresses: [w], chain: "elysium", timeframe: "1m" });
    if (run.partial) { console.log(w, "partial"); continue; }
    const s = run.stats;
    console.log(w, "|", s.archetype.title, "| pnl", s.pnl.totalUsd, "| trades", s.overview.totalTrades, "| coins", s.overview.tokensTraded,
      "| vol", s.overview.volumeUsd, "| win", s.pnl.winRate, "| best", s.bestTrade?.symbol, s.bestTrade?.pnlUsd, "| worst", s.worstTrade?.symbol, s.worstTrade?.pnlUsd,
      "| cards", s.cards.length, `| ${Math.round((Date.now() - t0) / 1000)}s`);
  } catch (e) {
    console.log(w, "failed", String(e).slice(0, 120));
  }
}
