/** インスタンスごとにメモリで数えるため、複数に分かれると実際の上限はその倍数まで緩む。 */

export class RateLimitExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateLimitExceededError";
  }
}

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

interface RateLimitEntry {
  count: number;
  windowStart: number;
  windowMs: number;
}

const store = new Map<string, RateLimitEntry>();

function isExpired(entry: RateLimitEntry, now: number): boolean {
  return now - entry.windowStart >= entry.windowMs;
}

function cleanupExpiredEntries(now: number): void {
  for (const [key, entry] of store) {
    if (isExpired(entry, now)) {
      store.delete(key);
    }
  }
}

export function checkRateLimit(key: string, options: RateLimitOptions): void {
  const { limit, windowMs } = options;
  const now = Date.now();

  cleanupExpiredEntries(now);

  const entry = store.get(key);

  if (!entry || isExpired(entry, now)) {
    store.set(key, { count: 1, windowStart: now, windowMs });
    return;
  }

  if (entry.count >= limit) {
    const windowSeconds = Math.ceil(windowMs / 1000);
    throw new RateLimitExceededError(
      `リクエストが多すぎます。しばらく待ってから再度お試しください（上限: ${windowSeconds}秒あたり${limit}回）`,
    );
  }

  store.set(key, { count: entry.count + 1, windowStart: entry.windowStart, windowMs: entry.windowMs });
}

/** テスト専用。 */
export function resetRateLimitStoreForTests(): void {
  store.clear();
}
