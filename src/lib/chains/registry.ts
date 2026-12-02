import type { ChainAdapter, FetchOptions, FetchResult } from "../core/types";
import { isEvmAddress, isSolanaAddress } from "../core/identity";
import { heliusAdapter } from "./solana-helius";
import { zerionAdapter, zerionSolanaAdapter } from "./evm-zerion";
import { QuotaError } from "../infra/http";
import { elysiumAdapter as elysiumBitquery } from "./elysium-bitquery";
import { elysiumRpcAdapter } from "./elysium-rpc";
import type { WrappedChain } from "../site";

/** Where the Solana router was when a run hit its deadline. */
interface AutoState { source: "helius" | "zerion"; inner?: unknown; heliusRequests: number }

// Adding a chain = write one adapter and list it here.
// Later: hyperliquidAdapter (HL info API), tronAdapter (TronGrid), bitcoinAdapter (mempool.space).

/**
 * Solana: Helius first (fast, exact balance changes). If the address is flooded with bot transactions
 * that never touch its balances, Helius history can't reach the real activity — fall back to Zerion,
 * whose index skips that noise (its transfers are still double-checked on-chain).
 */
const solanaAuto: ChainAdapter = {
  id: "solana-auto",
  family: "solana",
  chains: ["solana"],
  isConfigured: () => heliusAdapter.isConfigured() || zerionSolanaAdapter.isConfigured(),
  async fetchEvents(address: string, opts: FetchOptions): Promise<FetchResult> {
    if (!heliusAdapter.isConfigured()) return zerionSolanaAdapter.fetchEvents(address, opts);
    // Resumable: remember which source we were on when a run hit its deadline.
    const st = (opts.resume as AutoState | undefined) ?? { source: "helius", heliusRequests: 0 };
    if (st.source === "helius") {
      const h = await heliusAdapter.fetchEvents(address, { ...opts, resume: st.inner });
      if (h.partial) return { ...h, resume: { source: "helius", inner: h.resume, heliusRequests: 0 } satisfies AutoState };
      if (!h.junkFlooded || !zerionSolanaAdapter.isConfigured()) return h;
      opts.onProgress?.({ chain: "solana", fetched: 0, message: "Busy address — switching to a filtered history" });
      Object.assign(st, { source: "zerion", inner: undefined, heliusRequests: h.requests });
    }
    let z: FetchResult;
    try {
      z = await zerionSolanaAdapter.fetchEvents(address, { ...opts, resume: st.inner, junkFlooded: true });
    } catch (e) {
      // Say why: the flooded-wallet source ran out, not the whole site.
      if (e instanceof QuotaError) throw new QuotaError("zerion-flooded", e.resetHours);
      throw e;
    }
    if (z.partial) return { ...z, resume: { ...st, inner: z.resume } satisfies AutoState };
    return {
      ...z,
      requests: z.requests + st.heliusRequests,
      notes: [...(z.notes ?? []), "This address is flooded with bot transactions, so its history was read from a filtered source."],
    };
  },
};

/** Elysium: the chain's free public RPC first; Bitquery only if the RPC fails and a key is set. */
const elysiumAdapter: ChainAdapter = {
  id: "elysium-v2", // part of the cache key: bump when the Elysium reader's output changes
  family: "evm",
  chains: ["elysium"],
  isConfigured: () => true,
  async fetchEvents(address, opts) {
    const resume = opts.resume as { via?: "rpc" | "bitquery"; inner?: unknown } | undefined;
    const tag = (via: "rpc" | "bitquery", r: Awaited<ReturnType<ChainAdapter["fetchEvents"]>>) => (r.partial ? { ...r, resume: { via, inner: r.resume } } : r);
    if (resume?.via !== "bitquery") {
      try {
        return tag("rpc", await elysiumRpcAdapter.fetchEvents(address, { ...opts, resume: resume?.inner }));
      } catch (e) {
        if (!elysiumBitquery.isConfigured()) throw e;
        console.error("[elysium] RPC failed, using Bitquery", e);
      }
    }
    return tag("bitquery", await elysiumBitquery.fetchEvents(address, { ...opts, resume: resume?.via === "bitquery" ? resume.inner : undefined }));
  },
};

export const ADAPTERS: ChainAdapter[] = [solanaAuto, heliusAdapter, zerionSolanaAdapter, zerionAdapter, elysiumAdapter];

/** Solana source: SOLANA_PROVIDER=zerion forces Zerion; otherwise Helius with automatic fallback. */
function solanaAdapter(): ChainAdapter {
  return process.env.SOLANA_PROVIDER === "zerion" ? zerionSolanaAdapter : solanaAuto;
}

export function adaptersFor(address: string, chain: WrappedChain = "solana"): ChainAdapter[] {
  if (chain === "elysium") return isEvmAddress(address) ? [elysiumAdapter] : [];
  if (isEvmAddress(address)) return [zerionAdapter];
  if (isSolanaAddress(address)) return [solanaAdapter()];
  return [];
}
