// Prints every Elysium swap with its dollar legs, to sanity-check volume and PnL.
//   node --env-file=.env.local --import tsx scripts/elysium-volume-check.mts <0x wallet>
import { runWrapped } from "../src/lib/pipeline";

const run = await runWrapped({ addresses: [process.argv[2]], chain: "elysium", timeframe: "1m" });
if (run.partial) process.exit(0);
let v = 0;
const fmt = (ls: { amount: number; token: { symbol: string }; usd: number | null }[]) => ls.map((l) => `${l.amount.toPrecision(4)} ${l.token.symbol} $${l.usd?.toFixed(2)}`).join(", ");
for (const e of run.events.filter((x) => x.type === "swap")) {
  const inn = e.in.reduce((a, l) => a + (l.usd ?? 0), 0), out = e.out.reduce((a, l) => a + (l.usd ?? 0), 0);
  v += Math.max(inn, out);
  console.log(new Date(e.timestamp * 1000).toISOString().slice(5, 16), "IN", fmt(e.in), "| OUT", fmt(e.out), e.spam ? "SPAM" : "", e.ownTransfer ? "OWN" : "");
}
console.log("sum max(in,out)", v.toFixed(2), "stats volume", run.stats.overview.volumeUsd);
