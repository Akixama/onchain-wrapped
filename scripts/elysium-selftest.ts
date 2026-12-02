import assert from "node:assert/strict";
import { elysiumAdapter, normalizeElysium } from "../src/lib/chains/elysium-bitquery";
import { adaptersFor } from "../src/lib/chains/registry";
import { resolveWallets, InputError } from "../src/lib/core/resolve";

const wallet = "0x1111111111111111111111111111111111111111";
const pool = "0x2222222222222222222222222222222222222222";
const hash = `0x${"a".repeat(64)}`;
const transfer = (sender: string, receiver: string, amount: string, symbol: string, contract: string, usd: string) => ({
  Block: { Time: "2026-11-01T12:00:00Z" }, Transaction: { Hash: hash },
  Transfer: { Sender: sender, Receiver: receiver, Amount: amount, AmountInUSD: usd,
    Currency: { Symbol: symbol, SmartContract: contract, Native: false, Decimals: 18, Fungible: true } },
});

const events = normalizeElysium(wallet, [
  transfer(wallet, pool, "1", "WHYPE", "0xba876237b0f021a6c6d852d6c26e107997cc5e81", "30"),
  transfer(pool, wallet, "100", "TEST", "0x3333333333333333333333333333333333333333", "30"),
], [{ Block: { Time: "2026-11-01T12:00:00Z" }, Transaction: { Hash: hash }, Fee: { SenderFee: "0.001", SenderFeeInUSD: "0.03" } }]);
assert.equal(events.length, 1);
assert.equal(events[0].chain, "elysium");
assert.equal(events[0].type, "swap");
assert.equal(events[0].in[0].token.symbol, "TEST");
assert.equal(events[0].out[0].token.symbol, "WHYPE");
assert.equal(events[0].gasUsd, 0.03);
assert.equal(adaptersFor(wallet, "elysium")[0]?.id, "elysium-v2"); // RPC first, Bitquery as backup
assert.deepEqual(adaptersFor(wallet, "solana").map((a) => a.id), ["zerion"]);
async function main() {
  assert.equal((await resolveWallets([wallet], "elysium"))[0].family, "evm");
  await assert.rejects(resolveWallets(["toly.sol"], "elysium"), InputError);
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.BITQUERY_API_KEY;
  const queries: string[] = [];
  process.env.BITQUERY_API_KEY = "test-key";
  globalThis.fetch = async (_url, init) => {
    const query = JSON.parse(String(init?.body)).query as string;
    queries.push(query);
    const rows = query.includes("rows: Transfers") ? [
      transfer(wallet, pool, "1", "WHYPE", "0xba876237b0f021a6c6d852d6c26e107997cc5e81", "30"),
      transfer(pool, wallet, "100", "TEST", "0x3333333333333333333333333333333333333333", "30"),
    ] : query.includes("rows: Transactions") ? [
      { Block: { Time: "2026-11-01T12:00:00Z" }, Transaction: { Hash: hash }, Fee: { SenderFee: "0.001", SenderFeeInUSD: "0.03" } },
    ] : [{ Currency: { SmartContract: "0x3333333333333333333333333333333333333333" }, Balance: { Amount: "100", AmountInUSD: "45" } }];
    return Response.json({ data: { EVM: { rows } } });
  };
  try {
    const result = await elysiumAdapter.fetchEvents(wallet, { sinceTs: 0, maxTxs: Infinity });
    assert.equal(result.events.length, 1);
    assert.equal(result.events[0].type, "swap");
    assert.equal(result.currentPrices?.["elysium:0x3333333333333333333333333333333333333333"], 0.45);
    assert.equal(result.balances?.["elysium:0x3333333333333333333333333333333333333333"], 100);
    assert.equal(queries.length, 3);
    assert.ok(queries.every((q) => q.includes("network: elysium")));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.BITQUERY_API_KEY;
    else process.env.BITQUERY_API_KEY = originalKey;
  }
  console.log("Elysium adapter and chain routing OK");
}
void main();
