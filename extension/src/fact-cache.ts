/**
 * GLUE: no fact-check is paid twice. A fact-check is a paid web search, and the same request can arrive again while the
 * first one is still on its way (a second Enter on the tools page, a second click in the panel, two tabs).
 *  - a finished check with status "web" that names at least one source is kept for `ttlMs` (the newest `max`);
 *  - a "web" answer WITHOUT a source ("the web search found no sources") is not kept: measured 2026-12-10, the same
 *    claim came back without a source once and with one on four repeats; a kept miss would say "cannot be checked"
 *    for hours. The next click asks again (a click is the only thing that ever asks);
 *  - a check that is on its way is SHARED: the second caller gets the first caller's promise, nothing is sent again;
 *  - everything else ("offline", "timeout", "error") is never kept: the next call asks again.
 * Pure: the checker and the clock are passed in.
 */
import type { FactCheckRequest, FactCheckResult } from "@contracts";

export interface FactCacheOptions {
  /** how long a finished "web" result is good for */
  ttlMs: number;
  /** how many finished results are kept; the oldest falls out */
  max: number;
  /** ms, for tests */
  now?: () => number;
}

/**
 * The same sentence can be true about one subject and false about another ("It doubled last year"): the key carries
 * everything the checker sees (claim, context, page address, answer language), not just the claim.
 * The claim keeps its letter case ("1 MW" is not "1 mW"); only its spacing is evened out (trimmed, runs of whitespace = one space).
 */
export function factKey(req: FactCheckRequest): string {
  return JSON.stringify([String(req.claim ?? "").replace(/\s+/g, " ").trim(), req.context?.trim() ?? "", req.url ?? "", req.lang ?? ""]);
}

export function createFactCache(
  check: (req: FactCheckRequest) => Promise<FactCheckResult>,
  o: FactCacheOptions,
): { check(req: FactCheckRequest): Promise<FactCheckResult>; inFlight(): number; size(): number } {
  const now = o.now ?? Date.now;
  const done = new Map<string, FactCheckResult>();
  const flying = new Map<string, Promise<FactCheckResult>>();
  return {
    check(req) {
      const key = factKey(req);
      const hit = done.get(key);
      if (hit && now() - hit.checkedAt < o.ttlMs) return Promise.resolve(hit);
      const shared = flying.get(key);
      if (shared) return shared;
      // No await between the two lookups above and `flying.set` below: two calls in the same tick cannot both get here.
      const asked = Promise.resolve()
        .then(() => check(req))
        .then((res) => {
          if (res.status === "web" && res.sources?.length) {
            done.delete(key);
            done.set(key, res);
            if (done.size > o.max) done.delete(done.keys().next().value!);
          }
          return res;
        })
        .finally(() => flying.delete(key));
      flying.set(key, asked);
      return asked;
    },
    inFlight: () => flying.size,
    size: () => done.size,
  };
}
