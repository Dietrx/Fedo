/**
 * GLUE: the two small decisions of "Fact-check a link" (background → `fedo/checkLink`).
 * Pure: no chrome.*, the waiting is injectable so the test needs no clock.
 */

/** Trims; only `http:` and `https:` pass; returns the normalised address (`URL.href`). Anything else: undefined. */
export function normalizeLink(raw: string): string | undefined {
  if (typeof raw !== "string") return undefined;
  const text = raw.trim();
  if (!text) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Asks `tryStart` until it says true: by default 20 tries, 500 ms apart. A rejected `tryStart` counts as "not yet"
 * (no content script in the new tab yet). False when no try succeeded. Never rejects because of `tryStart`.
 */
export async function untilStarted(tryStart: () => Promise<boolean>, opts: { tries?: number; gapMs?: number; wait?: (ms: number) => Promise<void> } = {}): Promise<boolean> {
  const tries = Math.max(1, opts.tries ?? 20);
  const gapMs = opts.gapMs ?? 500;
  const wait = opts.wait ?? sleep;
  for (let i = 0; i < tries; i++) {
    if (i > 0) await wait(gapMs);
    try {
      if ((await tryStart()) === true) return true;
    } catch {
      // not yet
    }
  }
  return false;
}
