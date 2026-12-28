const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** fetch() that retries rate limits and server errors with short backoff. */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  attempts = 3,
  baseDelayMs = 500,
): Promise<Response> {
  for (let i = 1; ; i++) {
    const res = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (!RETRYABLE.has(res.status) || i >= attempts) return res;
    await new Promise((r) => setTimeout(r, baseDelayMs * 2 ** (i - 1)));
  }
}
