/**
 * "In the video" (2026-12-10, `result.videoSummary`): the pure part. `validVideoSummary` is the only door for the model-written
 * summary of a listened video, `mergeVideoSummary` lays its lines and the timeline's technique moments into ONE list by time.
 * The HTML lives in ui/index.ts (`videoSummarySection`, kill constant `VIDEO_SUMMARY_UI`); every text from here is plain text
 * and is escaped there with `esc`, never set as HTML.
 */
import { SIGNAL_KEYS, type SignalKey, type TimelineEvent, type VideoSummary, type VideoSummaryLine, type VideoSummaryReason } from "@contracts";

/** The contract's caps: lines, reasons, characters per text. */
export const VS_MAX_LINES = 40;
export const VS_MAX_REASONS = 12;
export const VS_MAX_CHARS = 160;
/** While the result is partial (the video is still listened to) Details show only the newest summary lines … */
export const VS_LIVE_LINES = 3;
/** … and the newest technique moments, merged by time (so a burst of moments never pushes every line out). */
export const VS_LIVE_MOMENTS = 3;

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const knownKey = (k: unknown): k is SignalKey => typeof k === "string" && (SIGNAL_KEYS as readonly string[]).includes(k);
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** Plain model text: whitespace collapsed, trimmed, at most 160 characters (whole code points). "" for anything that is not a string. */
export function cleanText(x: unknown): string {
  if (typeof x !== "string") return "";
  const s = x.replace(/\s+/g, " ").trim();
  const chars = Array.from(s);
  return chars.length > VS_MAX_CHARS ? chars.slice(0, VS_MAX_CHARS).join("").trimEnd() : s;
}

function lineOf(x: unknown): VideoSummaryLine | undefined {
  if (!record(x)) return undefined;
  const { t, text: raw } = x;
  if (!finite(t) || t < 0) return undefined;
  const text = cleanText(raw);
  return text ? { t, text } : undefined;
}
function reasonOf(x: unknown): VideoSummaryReason | undefined {
  if (!record(x)) return undefined;
  const { key, t, why: raw } = x;
  if (!knownKey(key) || !finite(t) || t < 0) return undefined;
  const why = cleanText(raw);
  return why ? { key, t, why } : undefined;
}

/**
 * `result.videoSummary` from the wire, cleaned, or undefined (= missing: no section, Details keep today's timeline block).
 * Missing when the container is not the contract's shape: not an object, `lines` not an array, `reasons` there but not an
 * array, `lang` not a string. Inside it each piece is checked on its own and a bad one is dropped: `about` and every `text` /
 * `why` must be a non-empty string (whitespace collapsed, trimmed, cut to 160 characters), every `t` a finite number >= 0,
 * every reason's `key` a known technique. Lines are sorted by `t` (stable) and capped at 40, reasons capped at 12. `upTo` is
 * kept only as a finite number >= 0. Nothing left of `about` and `lines` = undefined. Returns a new object (never the wire's);
 * never throws.
 */
export function validVideoSummary(x: unknown): VideoSummary | undefined {
  if (!record(x)) return undefined;
  const { about: rawAbout, lines: rawLines, reasons: rawReasons, lang, upTo } = x;
  if (!Array.isArray(rawLines) || typeof lang !== "string") return undefined;
  if (rawReasons !== undefined && !Array.isArray(rawReasons)) return undefined;
  const reasonList: unknown[] = Array.isArray(rawReasons) ? rawReasons : [];
  const lines = rawLines.map(lineOf).filter((l): l is VideoSummaryLine => !!l).sort((a, b) => a.t - b.t).slice(0, VS_MAX_LINES);
  const about = cleanText(rawAbout);
  if (!lines.length && !about) return undefined;
  const reasons = reasonList.map(reasonOf).filter((r): r is VideoSummaryReason => !!r).slice(0, VS_MAX_REASONS);
  return { ...(about ? { about } : {}), lines, ...(reasons.length ? { reasons } : {}), lang: lang.trim(), ...(finite(upTo) && upTo >= 0 ? { upTo } : {}) };
}

/** One entry of the merged list: a summary line, or a technique moment of the timeline with its reason when the summary has one. */
export type VsEntry =
  | { kind: "line"; t: number; text: string }
  | { kind: "moment"; t: number; ev: TimelineEvent; why?: string };

/** A timeline moment the list can show: a known technique at a finite time >= 0 (a quote that is not a string is left out). */
function momentOf(x: unknown): TimelineEvent | undefined {
  if (!record(x)) return undefined;
  const { t, key, score, evidence } = x;
  if (!knownKey(key) || !finite(t) || t < 0) return undefined;
  return { t, key, score: finite(score) ? score : 0, ...(typeof evidence === "string" ? { evidence } : {}) };
}

/**
 * The summary's lines (`vs` as `validVideoSummary` returns it) and the moments of `timeline` (`result.timeline` as it came, or
 * the live tracker's own log when the result has no timeline: the events the old timeline block showed) in ONE chronological list. At the same time the summary line comes first; otherwise the order they came in is kept.
 * A moment gets the `why` of the first reason with the same `key` and the same `t` (the contract's match); none without one.
 */
export function mergeVideoSummary(vs: VideoSummary, timeline: unknown): VsEntry[] {
  const reasons = vs.reasons ?? [];
  const moments = (Array.isArray(timeline) ? timeline : []).map(momentOf).filter((m): m is TimelineEvent => !!m);
  const all: VsEntry[] = [
    ...vs.lines.map((l): VsEntry => ({ kind: "line", t: l.t, text: l.text })),
    ...moments.map((ev): VsEntry => {
      const why = reasons.find((r) => r.key === ev.key && r.t === ev.t)?.why;
      return { kind: "moment", t: ev.t, ev, ...(why ? { why } : {}) };
    }),
  ];
  return all.sort((a, b) => a.t - b.t || (a.kind === b.kind ? 0 : a.kind === "line" ? -1 : 1));
}

/**
 * The entries a partial result shows (`all` as `mergeVideoSummary` returns it): the newest VS_LIVE_LINES summary lines and the
 * newest VS_LIVE_MOMENTS technique moments, in the list's order. The section counts everything else as "+N earlier".
 */
export function liveEntries(all: readonly VsEntry[]): VsEntry[] {
  const lines = all.filter((x) => x.kind === "line").slice(-VS_LIVE_LINES);
  const moments = all.filter((x) => x.kind === "moment").slice(-VS_LIVE_MOMENTS);
  const keep = new Set<VsEntry>([...lines, ...moments]);
  return all.filter((x) => keep.has(x));
}
