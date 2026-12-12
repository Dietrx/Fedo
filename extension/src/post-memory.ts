/**
 * GLUE: what the page script remembers about a post, in pure functions (no chrome.*, no DOM), so content.ts only calls them.
 *  - `metaOf`: the few item facts the ui shows (author, link, start of the text).
 *  - the post memory: a post whose element left the page keeps its finished result, so a re-mounted row (X recycles list
 *    rows) is neither analysed again nor shown as "pending". Bounded: the oldest entries fall out.
 *  - `foldMedia`: later picture / video-still verdicts are folded into the ANALYZER'S OWN result, each once, in tier order.
 *  - `lookUnanswered`, `retryOnRemount`: a Cloud result that is only a stand-in (the cloud request failed, or the picture
 *    look gave no answer) is asked ONCE more when the post is mounted again, instead of being shown for good.
 */
import { mediaTier, type AnalysisResult, type FeedItem, type ItemMeta, type MediaRef, type MediaVerdict, type OverlayState, type VideoProgress } from "@contracts";

// ── item meta ────────────────────────────────────────────────────────────────────────
const META_TEXT_CHARS = 160;
const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** What the scraper knows about the item, for the ui's panel header and log entry. Keys without a value are left out. */
export function metaOf(item: FeedItem): ItemMeta {
  // the reader's own draft and a marked piece of text have no author and no link of their own
  if (item.kind === "draft" || item.kind === "selection") return {};
  const meta: ItemMeta = {};
  if (filled(item.author?.handle)) meta.handle = item.author.handle;
  if (filled(item.author?.displayName)) meta.displayName = item.author.displayName;
  if (typeof item.url === "string" && item.url.startsWith("https://")) meta.url = item.url;
  if (typeof item.text === "string") {
    let text = item.text.replace(/\s+/g, " ").trim().slice(0, META_TEXT_CHARS);
    // never end on half of a character pair (an emoji cut in two shows as a broken sign)
    if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
    if (text) meta.text = text;
  }
  return meta;
}

// ── post memory ──────────────────────────────────────────────────────────────────────
export interface PostMemory<T> {
  /** remember; returns the ids that fell out (oldest first) so the caller can tell the ui to forget them */
  put(id: string, value: T): string[];
  /** take it back out (a re-mount), or undefined */
  take(id: string): T | undefined;
  /** look at it without taking it out and without renewing its age */
  peek(id: string): T | undefined;
  /** forget everything; returns all ids */
  clear(): string[];
  size(): number;
}

export const POST_MEMORY_MAX = 150;

/** Insertion order = age. Putting a known id again renews its age. */
export function createPostMemory<T>(max: number = POST_MEMORY_MAX): PostMemory<T> {
  const limit = Number.isFinite(max) && max >= 1 ? Math.floor(max) : POST_MEMORY_MAX;
  const kept = new Map<string, T>();
  return {
    put(id, value) {
      kept.delete(id);
      kept.set(id, value);
      const gone: string[] = [];
      for (const old of kept.keys()) {
        if (kept.size <= limit) break;
        kept.delete(old);
        gone.push(old);
      }
      return gone;
    },
    take(id) {
      const value = kept.get(id);
      kept.delete(id);
      return value;
    },
    peek: (id) => kept.get(id),
    clear() {
      const ids = [...kept.keys()];
      kept.clear();
      return ids;
    },
    size: () => kept.size,
  };
}

/**
 * A video that is still listened to or transcribed: its result is not final yet. The parameter is the part of the page
 * script's entry that says so (pieces in flight, a whole-audio text that waits, an open last line, the video note).
 */
export function transcriptOpen(e: { pendingAudio: number; wholeWaiting?: unknown; transcript: readonly { isFinal: boolean }[]; progress?: Pick<VideoProgress, "phase"> }): boolean {
  if (e.pendingAudio > 0 || !!e.wholeWaiting) return true;
  if (e.transcript.some((c) => c.isFinal === false)) return true;
  return e.progress?.phase === "listening" || e.progress?.phase === "transcribing";
}

/** May this entry be kept when its element left the page? Only a finished, complete post result. */
export function keepable(state: OverlayState | undefined, o: { transcriptOpen: boolean }): boolean {
  return state?.status === "done" && state.result.partial !== true && !o.transcriptOpen;
}

/**
 * What to do when the scraper reports an id again.
 * "show" = render the finished state on the new element, send nothing · "wait" = an answer is on its way and lands on the
 * entry: show the current state, send nothing · "fresh" = analyse it (the path of a new post).
 * No content comparison: the background's cache is keyed by the item id, a second request would return the same result.
 */
export function onRemount(known: { state?: OverlayState; inFlight: boolean }): "show" | "wait" | "fresh" {
  if (known.state?.status === "done") return "show";
  if (known.inFlight) return "wait";
  return "fresh";
}

/**
 * What to do with an entry whose element is no longer in the page.
 * "leave" = an answer is still on its way and needs the entry where it is (swept later, when done) · "keep" = move it
 * into the memory · "forget" = drop it, here and in the ui.
 */
export function onDetached(state: OverlayState | undefined, o: { transcriptOpen: boolean; inFlight: boolean }): "keep" | "leave" | "forget" {
  if (o.inFlight) return "leave";
  return keepable(state, o) ? "keep" : "forget";
}

// ── a stand-in result is asked once more ─────────────────────────────────────────────
/** A picture a server can load: an image by its address, a video or GIF by its poster (the selection of ai/vision.ts `imageRefs`). */
const fetchable = (m: MediaRef | undefined): boolean => {
  const address = m?.type === "image" ? m.url : m?.posterUrl;
  return typeof address === "string" && address.startsWith("https://");
};

/**
 * A CLOUD result of a feed post whose picture look gave no answer (refused by the picture budget, or slower than the
 * wait): the analyzer returns the text-only result then, without source "combined", and the picture it could have loaded
 * is "not checked". Text inside the picture was not read. The callers ask only for results made in Cloud mode.
 * Not for web pages (their pictures are never looked at with the text, each has its own check), not for media no server
 * can load (a blob: video without a poster), not for a picture that has a fact, a statement or an estimate.
 */
export function lookUnanswered(item: Pick<FeedItem, "platform" | "media">, result: Pick<AnalysisResult, "source" | "media">): boolean {
  if (item.platform === "web" || result.source === "combined") return false;
  return (result.media ?? []).some((v) => mediaTier(v) === "unchecked" && fetchable(item.media?.[v.mediaIndex]));
}

/**
 * A finished post is mounted again: is its result only a stand-in that is worth ONE more request?
 *  - asked in Cloud mode and answered by the local engine (the cloud request failed; the background does not cache that), or
 *  - asked in Cloud mode and the picture look gave no answer (`lookUnanswered`).
 * `retried` = this post was already asked once more: whatever came back then stands. Local mode: never.
 */
export function retryOnRemount(a: { askedInCloud: boolean; source: AnalysisResult["source"]; lookUnanswered?: boolean; retried: boolean }): boolean {
  if (!a.askedInCloud || a.retried) return false;
  return a.source === "local" || a.source === "mock" || a.lookUnanswered === true;
}

// ── an answer of the other mode ──────────────────────────────────────────────────────
/**
 * The newest request of an entry came back, but the reader switched between Local and Cloud while it was on its way: the
 * answer belongs to the OLD mode and would stay on screen. true = do not show it, ask once more in the mode that is on now.
 * The new request carries the new mode, so its answer is shown: only another switch can make it stale again (no loop).
 * Only while Contra is on and the entry is still the one on the page; otherwise the answer goes where it went before
 * (a remembered entry of the other mode is asked again on its re-mount anyway).
 */
export function askAgainInMode(a: { askedInCloud: boolean; cloudNow: boolean; enabled: boolean; current: boolean }): boolean {
  return a.enabled && a.current && a.askedInCloud !== a.cloudNow;
}

/**
 * HOW that question once more goes out. Cloud on now: "start", through the reader gate like any new post (a feed post waits until
 * the reader stops at it and shows the pending state; nothing is paid for posts flicked past). Cloud → Local: "analyze" at once
 * (instant and free). A video being listened to (`listening`: it has a transcript) asks at once in both directions: its next
 * transcript update would ask anyway.
 */
export function askAgainVia(a: { cloudNow: boolean; listening: boolean }): "start" | "analyze" {
  return a.cloudNow && !a.listening ? "start" : "analyze";
}

// ── verdict folding ──────────────────────────────────────────────────────────────────
export interface LaterVerdicts {
  /** from the stills of a playing video, at most one per media index */
  frames?: MediaVerdict[];
  /** from the single-picture check, at most one per media index */
  pictures?: MediaVerdict[];
}

/** The shape of `mergeVerdicts` (ai/media-rank.ts). A parameter here, so this file and its test need nothing from ai/. */
export type MergeVerdicts = (earlier: MediaVerdict | undefined, later: MediaVerdict) => MediaVerdict;

/** A newer verdict of the SAME source replaces the older one for its media index. Returns a new list. */
export function withVerdict(list: MediaVerdict[] | undefined, verdict: MediaVerdict): MediaVerdict[] {
  return [...(list ?? []).filter((v) => v.mediaIndex !== verdict.mediaIndex), verdict];
}

/**
 * `raw` = the analyzer's result exactly as it came. Per media index: the raw verdict, then the frames verdict, then the
 * picture verdict, each folded ONCE. Never start from an already folded result: an estimate would count its own second
 * look twice. No later verdicts → `raw` itself. `raw.media` is never changed.
 */
export function foldMedia(raw: AnalysisResult, later: LaterVerdicts, merge: MergeVerdicts): AnalysisResult {
  const frames = later.frames ?? [];
  const pictures = later.pictures ?? [];
  if (!frames.length && !pictures.length) return raw;
  const own = raw.media ?? [];
  // the newest of a source for this index (the lists hold one per index; a second one would be the newer)
  const last = (list: MediaVerdict[], i: number) => list.filter((v) => v.mediaIndex === i).at(-1);
  const indexes = [...new Set([...own, ...frames, ...pictures].map((v) => v.mediaIndex))].sort((a, b) => a - b);
  const media: MediaVerdict[] = [];
  for (const i of indexes) {
    let v = own.find((m) => m.mediaIndex === i);
    const frame = last(frames, i);
    if (frame) v = merge(v, frame);
    const picture = last(pictures, i);
    if (picture) v = merge(v, picture);
    if (v) media.push(v);
  }
  return { ...raw, media };
}
