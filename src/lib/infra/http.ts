import { logUsage } from "./usage";
import { heliusKeySpent } from "../chains/helius-keys";

// Per-provider throttle: minimum gap between requests so we stay under free-tier RPS.
const MIN_GAP_MS: Record<string, number> = {
  helius: 550, // free plan: 2 req/s on enhanced APIs
  zerion: 1050, // demo keys: 1 req/s + 300/day (headers: ratelimit-org-*). Developer plan: 3 req/s
  // The free public Solana node allows ~1 transaction lookup/second; going faster only earns 429 penalties.
  // A dedicated RPC (SOLANA_RPC_URL, e.g. Helius: 10/s on the free plan) is paced much faster.
  "solana-rpc": process.env.SOLANA_RPC_URL ? 110 : 1000,
  defillama: 120,
  dexscreener: 220, // 300 req/min
  geckoterminal: 2100, // ~30 req/min
  bitquery: 6300, // free plan: 10 requests/minute; shared KV gate adds cross-instance protection
  "elysium-rpc": 350, // Conduit's free public RPC: each batched call counts toward its rate limit
  "evm-rpc": 100, // publicnode, for token supply
  "helius-rpc": Number(process.env.HELIUS_RPC_GAP_MS ?? 120), // Helius free plan: 10 RPC requests/s on paper; bursts above ~6/s earn 429s
};

const lastCall: Record<string, number> = {};
// Learned from a provider's own headers (a Zerion key on a bigger plan allows more per second).
const learnedGap: Record<string, number> = {};
export function setThrottleGap(name: string, ms: number) {
  learnedGap[name] = ms;
}
const queues: Record<string, Promise<void>> = {};

async function throttle(name: string) {
  // When SOLANA_RPC_URL is Helius, "solana-rpc" and "helius-rpc" hit the same 10/s limit: one queue.
  // "zerion:<key tag>": each key has its own limit, so its own queue (with zerion's gap).
  const provider = name === "solana-rpc" && process.env.SOLANA_RPC_URL?.includes("helius") ? "helius-rpc" : name;
  const gap = learnedGap[provider] ?? MIN_GAP_MS[provider] ?? MIN_GAP_MS[provider.split(":")[0]] ?? 100;
  const prev = queues[provider] ?? Promise.resolve();
  let release!: () => void;
  queues[provider] = new Promise<void>((r) => (release = r));
  await prev;
  const wait = (lastCall[provider] ?? 0) + gap - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall[provider] = Date.now();
  release();
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  constructor(public status: number, public url: string, public body: string) {
    super(`HTTP ${status} for ${url.replace(/api-key=[^&]+/, "api-key=***")}: ${body.slice(0, 200)}`);
  }
}

/** A provider's daily quota is used up. The UI shows "come back in N hours" instead of a crash. */
export class QuotaError extends Error {
  constructor(public provider: string, public resetHours: number) {
    super(`${provider} daily request limit reached (resets in ~${resetHours}h)`);
  }
}

export async function fetchJson<T>(
  provider: string,
  urlIn: string,
  init: RequestInit & { endpoint?: string; timeoutMs?: number; throttle?: string; onHeaders?: (h: Headers) => void } = {},
  retries = 4,
): Promise<T> {
  let url = urlIn;
  for (let attempt = 0; ; attempt++) {
    await throttle(init.throttle ?? provider);
    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 30_000) });
    } catch (e) {
      if (attempt >= retries) throw e;
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    try { init.onHeaders?.(res.headers); } catch { /* never fail a request over bookkeeping */ }
    logUsage({ provider, endpoint: init.endpoint ?? new URL(url).pathname, status: res.status, ms: Date.now() - t0 });
    // The timeout also covers downloading the body: a connection that stalls mid-download is retried too.
    let body: string;
    try {
      body = await res.text();
    } catch (e) {
      if (attempt >= retries) throw e;
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    if (res.ok) return JSON.parse(body) as T;
    // A Helius key out of credits: switch to the next key and ask again (doesn't use up a retry).
    if (res.status === 429 && /helius-rpc.com/.test(url) && /max usage/i.test(body)) {
      const old = /api-key=([^&]+)/.exec(url)?.[1];
      const next = old ? await heliusKeySpent(decodeURIComponent(old)) : null;
      if (!next) throw new QuotaError("helius", 6);
      url = url.replace(/api-key=[^&]+/, `api-key=${next}`);
      attempt--;
      continue;
    }
    // Daily quota gone (Zerion sends ratelimit-org-day-remaining): retrying won't help, fail fast.
    if (res.status === 429 && res.headers.get("ratelimit-org-day-remaining") === "0") {
      const resetH = Math.ceil(Number(res.headers.get("ratelimit-org-day-reset") ?? 0) / 3600);
      throw new QuotaError(provider, resetH);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      // Capped: a server asking for a long wait would otherwise stall a whole lookup.
      const retryAfter = Math.min(30_000, Number(res.headers.get("retry-after")) * 1000 || 0);
      // Helius RPC limits reset each second: a short wait is enough; others get the long backoff.
      await sleep(retryAfter || Math.min(8000, (provider === "helius-rpc" || provider === "solana-rpc" ? 400 : 1500) * 2 ** attempt));
      continue;
    }
    throw new HttpError(res.status, url, body);
  }
}
