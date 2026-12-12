/**
 * v0.3 dedicated AI-image detector: Sightengine `genai` (optional second key next to OpenRouter).
 *
 *   https image  → POST check.json, form fields models/url/api_user/api_secret   (Sightengine fetches the picture)
 *   data: frame  → POST check.json, multipart field `media`                       (video frames captured in the page)
 *
 * Always POST: the secret never appears in a URL (proxies, logs, error messages). Media URLs must be public https
 * (no credentials, no localhost / IP literals / private or .local hosts) — we never let a third party probe an
 * internal address on the user's behalf.
 *
 * A trained detector is a different tool than a vision LLM eyeballing a JPEG, so its answer is a second, independent
 * check (see media-check.ts). It is still a statistical tool → the score is capped below 1 and the
 * wording stays "signs of". Contract of this file: 6 s per call, never throws, `undefined` = no answer.
 *
 * Quota: the free tier is 2,000 operations a month (500 a day). Every distinct image URL is asked once per
 * service-worker lifetime (cache below); failures are not cached so a hiccup can be retried later. Callers only ask
 * when the vision model saw something (≥ 0.3) or had no answer, see with-vision.ts / media-check.ts.
 *
 * `setDetectorEnabled(false)` (the user switched the AI-media feature off) turns every call into a no-op.
 *
 * Contra round 2: the detector no longer overrides the vision model; the two AGREE (media-check.ts: both see signs →
 * `looks: 2`). Every request asks the picture budget first (`AnalyzerConfig.pictureBudget`), after the cache lookup;
 * refused = no answer. `takePictures` is the one place that asks, shared with vision.ts.
 */
import type { AnalyzerConfig } from "@contracts";

const ENDPOINT = "https://api.sightengine.com/1.0/check.json";
const TIMEOUT_MS = 6_000;
const MAX_CACHE = 500;

/** Module-level switch: the background mirrors the "AI-generated banner" feature flag into it. */
let enabled = true;

/** Turn every detector call on or off (paid third-party calls must stop when the user disables the feature). */
export function setDetectorEnabled(on: boolean): void {
  enabled = on;
}

export function isDetectorEnabled(): boolean {
  return enabled;
}

/**
 * Only public https URLs go to the detector: no credentials (user:pass@), no localhost, no IP literals (that covers
 * private ranges and link-local addresses), no single-label intranet names, no .local / .localhost / .internal hosts.
 */
export function isPublicHttpsUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[") || host.includes(":")) return false; // intranet name or IPv6 literal
  if (/^\d+(?:\.\d+){3}$/.test(host) || /^[\d.]+$/.test(host) || /^0x[\da-f]+$/i.test(host)) return false; // IPv4 forms
  if (/(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(host)) return false;
  return true;
}

const REFUSAL_LOG_EVERY_MS = 60_000;
const lastRefusalLog = new Map<string, number>();

/**
 * Asks the picture budget right before a paid picture request. No budget (tests, dev tools, a config built without the
 * glue) = always allowed. A budget that throws counts as "no": a paid request is never sent on an unclear answer.
 * One debug line per refusal kind, at most once a minute.
 */
export function takePictures(budget: AnalyzerConfig["pictureBudget"], pictures: number, path: string): boolean {
  if (!budget) return true;
  let ok = false;
  try {
    ok = budget.take(pictures) === true;
  } catch {
    ok = false;
  }
  if (!ok) {
    const now = Date.now();
    if (now - (lastRefusalLog.get(path) ?? -Infinity) >= REFUSAL_LOG_EVERY_MS) {
      lastRefusalLog.set(path, now);
      console.debug("[fedo:ai] picture budget: not sent (" + path + ")");
    }
  }
  return ok;
}

export interface Detector {
  /** Picture by https URL. Resolves to the raw `type.ai_generated` score 0..1, or undefined (no answer). */
  checkUrl(url: string): Promise<number | undefined>;
  /** Picture as a data: URL (video frame, local file in the dev harness). */
  checkData(dataUrl: string): Promise<number | undefined>;
}

export interface DetectorOptions {
  timeoutMs?: number;
}

/** Undefined when no Sightengine keys are configured → callers simply skip this evidence level. */
export function createDetector(config: AnalyzerConfig, opts: DetectorOptions = {}): Detector | undefined {
  const user = config.detectorApiUser;
  const secret = config.detectorApiSecret;
  if (!user || !secret) return undefined;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const cache = new Map<string, Promise<number | undefined>>();

  const cached = (key: string, run: () => Promise<number | undefined>) => {
    let pending = cache.get(key);
    if (!pending) {
      pending = run().then((score) => {
        if (score === undefined) cache.delete(key); // no answer is not an answer → may be asked again
        return score;
      });
      cache.set(key, pending);
      if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
    }
    return pending;
  };

  const checkData = (dataUrl: string): Promise<number | undefined> => {
    if (!enabled) return Promise.resolve(undefined);
    const blob = dataUrlToBlob(dataUrl);
    if (!blob) return Promise.resolve(undefined);
    if (!takePictures(config.pictureBudget, 1, "detector")) return Promise.resolve(undefined);
    const form = new FormData();
    form.append("media", blob, blob.type === "image/png" ? "frame.png" : "frame.jpg");
    form.append("models", "genai");
    form.append("api_user", user);
    form.append("api_secret", secret);
    // Frames are unique per capture → not cached (and caching megabytes of base64 keys would waste memory).
    return call(ENDPOINT, { method: "POST", body: form }, timeoutMs);
  };

  return {
    checkData,
    checkUrl(url) {
      if (!enabled) return Promise.resolve(undefined);
      if (url.startsWith("data:")) return checkData(url);
      if (!isPublicHttpsUrl(url)) return Promise.resolve(undefined);
      return cached(url, () => {
        // After the cache lookup: a stored answer costs nothing. Refused = no answer, which `cached` never keeps.
        if (!takePictures(config.pictureBudget, 1, "detector")) return Promise.resolve(undefined);
        const form = new FormData();
        form.append("models", "genai");
        form.append("url", url);
        form.append("api_user", user);
        form.append("api_secret", secret);
        return call(ENDPOINT, { method: "POST", body: form }, timeoutMs);
      });
    },
  };
}

/**
 * One request with a hard deadline. Any failure (network, HTTP, quota, odd JSON) → undefined. Logs carry only the
 * HTTP status, Sightengine's error type/code and the exception NAME — never a URL, a message or the form.
 */
async function call(url: string, init: RequestInit, timeoutMs: number): Promise<number | undefined> {
  const work = (async () => {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      const json = (await res.json().catch(() => undefined)) as { status?: string; type?: { ai_generated?: unknown }; error?: { type?: unknown; code?: unknown } } | undefined;
      if (!res.ok || json?.status !== "success") {
        console.warn(`[fedo:ai] detector failed: HTTP ${res.status} ${safeToken(json?.error?.type)} ${safeToken(json?.error?.code)}`.trimEnd());
        return undefined;
      }
      const score = json.type?.ai_generated;
      return typeof score === "number" && Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : undefined;
    } catch (e) {
      console.warn(`[fedo:ai] detector failed: ${e instanceof Error ? safeToken(e.name) : "unknown error"}`);
      return undefined;
    }
  })();
  // Belt and braces: even a fetch implementation that ignores the abort signal cannot hold the caller longer.
  return withDeadline(work, timeoutMs + 100, undefined);
}

/** A short identifier-like token or nothing: error fields are echoed into logs only in this sanitized form. */
function safeToken(v: unknown): string {
  const t = typeof v === "number" ? String(v) : typeof v === "string" ? v : "";
  return /^[\w.-]{1,40}$/.test(t) ? t : "";
}

function dataUrlToBlob(dataUrl: string): Blob | undefined {
  const m = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/s);
  if (!m) return undefined;
  try {
    const bin = atob(m[2]!);
    const bytes = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] === "image/jpg" ? "image/jpeg" : m[1] });
  } catch {
    return undefined;
  }
}

/** Resolves with `fallback` when `p` takes longer than `ms`. The timer is cleared so tests and workers can exit. */
export function withDeadline<T, F>(p: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<F>((resolve) => {
    timer = setTimeout(() => resolve(fallback), Math.max(0, ms));
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}
