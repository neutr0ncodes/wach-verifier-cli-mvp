/**
 * Retry a promise when the RPC returns rate-limit (e.g. Infura 429 Too Many Requests).
 */

const DEFAULT_MAX_ATTEMPTS = 4;
const INITIAL_BACKOFF_MS = 2000;

function isRateLimitError(err: unknown): boolean {
  if (err && typeof err === "object") {
    const e = err as { code?: string; message?: string; value?: unknown };
    if (e.code === "BAD_DATA" && Array.isArray(e.value)) {
      const first = e.value[0] as { code?: number } | undefined;
      if (first?.code === -32005) return true;
    }
    const msg = String(e.message ?? "").toLowerCase();
    if (msg.includes("too many requests") || msg.includes("rate limit")) return true;
  }
  return false;
}

/**
 * Run `fn()` and retry with exponential backoff if the error looks like an RPC rate limit.
 */
export async function withRetryOnRateLimit<T>(
  fn: () => Promise<T>,
  options?: { maxAttempts?: number; initialBackoffMs?: number }
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const initialBackoffMs = options?.initialBackoffMs ?? INITIAL_BACKOFF_MS;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isRateLimitError(err)) {
        const delay = initialBackoffMs * Math.pow(2, attempt - 1);
        console.warn(`RPC rate limited, retrying in ${delay}ms (attempt ${attempt}/${maxAttempts})...`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}
