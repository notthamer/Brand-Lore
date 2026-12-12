export class RetryableError extends Error {
  /** `maxAttempts`: give up sooner than the caller's own limit, when each try is itself a burst on the host that is refusing. */
  constructor(message: string, readonly status?: number, readonly maxAttempts?: number) {
    super(message);
    this.name = "RetryableError";
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Exponential backoff with jitter. Only retries RetryableError; anything else is thrown immediately. */
export async function withBackoff<T>(
  fn: () => Promise<T>,
  opts: { attempts?: number; baseMs?: number; maxMs?: number; onRetry?: (err: Error, delayMs: number, attempt: number) => void } = {},
): Promise<T> {
  const attempts = opts.attempts ?? 6;
  const baseMs = opts.baseMs ?? 5000;
  const maxMs = opts.maxMs ?? 90_000;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!(err instanceof RetryableError) || attempt >= Math.min(attempts, err.maxAttempts ?? attempts)) throw err;
      const delay = Math.min(maxMs, baseMs * 2 ** (attempt - 1)) * (0.75 + Math.random() * 0.5);
      opts.onRetry?.(err, delay, attempt);
      await sleep(delay);
    }
  }
  throw lastErr;
}
