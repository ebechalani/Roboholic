/**
 * How often one user may compile.
 *
 * A sliding window per user: every request that is let through is remembered
 * by its time, and a request is refused when, for any rule, the user already
 * has `max` requests inside the last `windowMs`. Refused requests are not
 * remembered, so a student who waits is let in again when the oldest request
 * leaves the window.
 *
 * The memory is the function instance's own. Vercel may run several
 * instances, each with its own count, so the real limit is a multiple of the
 * one configured; a shared store would cost money. It is still what keeps one
 * account from occupying an instance.
 */

/**
 * @param {{ windowMs: number, max: number }[]} rules
 * @param {{ now?: () => number, maxKeys?: number }} [options]
 * @returns {{ check(key: string): { ok: true } | { ok: false, retryAfterMs: number }, size(): number }}
 */
export function createRateLimiter(rules, { now = Date.now, maxKeys = 10_000 } = {}) {
  if (!Array.isArray(rules) || rules.length === 0) throw new Error('createRateLimiter needs at least one rule');
  const longest = Math.max(...rules.map((rule) => rule.windowMs));
  /** @type {Map<string, number[]>} times of the requests let through, oldest first */
  const seen = new Map();

  const forget = (t) => {
    for (const [key, times] of seen) {
      while (times.length && times[0] <= t - longest) times.shift();
      if (times.length === 0) seen.delete(key);
    }
  };

  return {
    size: () => seen.size,
    check(key) {
      const t = now();
      let times = seen.get(key) ?? [];
      while (times.length && times[0] <= t - longest) times.shift();

      let retryAfterMs = 0;
      for (const { windowMs, max } of rules) {
        const inWindow = times.filter((at) => at > t - windowMs);
        if (inWindow.length >= max) {
          // Free again when the oldest request that still counts leaves the window.
          retryAfterMs = Math.max(retryAfterMs, inWindow[inWindow.length - max] + windowMs - t);
        }
      }
      if (retryAfterMs > 0) return { ok: false, retryAfterMs };

      times.push(t);
      // Re-inserting keeps the Map ordered by last use, so the least recently seen key goes first.
      seen.delete(key);
      seen.set(key, times);
      if (seen.size > maxKeys) {
        forget(t);
        while (seen.size > maxKeys) seen.delete(seen.keys().next().value);
      }
      return { ok: true };
    },
  };
}
