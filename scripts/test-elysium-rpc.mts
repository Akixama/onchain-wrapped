// node --env-file=.env.local --import tsx scripts/test-elysium-rpc.mts <0x wallet> [timeframe]
import { elysiumRpcAdapter } from "../src/lib/chains/elysium-rpc";
import { runWrapped } from "../src/lib/pipeline";
const [w, tf = "1m"] = process.argv.slice(2);
const t0 = Date.now();
const raw = await elysiumRpcAdapter.fetchEvents(w, { sinceTs: 0, maxTxs: Infinity });
console.log("events", raw.events.length, "requests", raw.requests, "balances", Object.keys(raw.balances ?? {}).length, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
for (const e of raw.events.slice(-6)) console.log(new Date(e.timestamp * 1000).toISOString().slice(0, 16), e.type, "in:", e.in.map((l) => `${l.amount.toPrecision(4)} ${l.token.symbol}`).join(", "), "| out:", e.out.map((l) => `${l.amount.toPrecision(4)} ${l.token.symbol}`).join(", "), "| gas", e.gasNative.toPrecision(3));
const run = await runWrapped({ addresses: [w], chain: "elysium", timeframe: tf as never });
if (run.partial) { console.log("run partial", run.fetched); process.exit(0); }
const s = run.stats;
console.log("archetype", s.archetype.title, "| pnl", s.pnl.totalUsd, "| trades", s.overview.totalTrades, "| coins", s.overview.tokensTraded, "| winRate", s.pnl.winRate, "| gas $", s.gas.totalUsd);
console.log("best", s.bestTrade?.symbol, s.bestTrade?.pnlUsd, "| worst", s.worstTrade?.symbol, s.worstTrade?.pnlUsd);
console.log("cards", s.cards.join(","));
console.log("notes", s.meta.notes);
