/**
 * A post with a video, taken apart (`AnalysisResult.videoPost`, see `VideoPostSummary` in contracts/types.ts): which
 * technique is in the post's OWN words, which is SAID in the video, which is WRITTEN in the video picture.
 * Pure and a leaf (imports @contracts types only): the producers (ai/jev.ts for the text side, ai/live.ts for the whole
 * summary) hand in the parts, this file only sorts, trims and compares them.
 * It compares WORDING only: never whether the text describes the video correctly, never why someone wrote it.
 */
import type { Signal, SignalKey, SpanField, TimelineEvent, TranscriptChunk, VideoPostPart, VideoPostSummary } from "@contracts";

/** Per list. */
const MAX_PARTS = 5;
/** A topic, a form signal and a picture estimate: not wording techniques. */
const NOT_WORDING = new Set<SignalKey>(["political_content", "possible_ai_slop", "synthetic_media"]);

type Parts = { text: VideoPostPart[]; spoken: VideoPostPart[]; shown: VideoPostPart[] };

export function buildVideoPost(parts: Parts): VideoPostSummary {
  const text = strongest(parts.text);
  const spoken = strongest(parts.spoken);
  const shown = strongest(parts.shown);
  return { text, spoken, shown, relation: relationOf(text, [...spoken, ...shown]) };
}

/**
 * One entry per technique (the highest score; on a tie the earlier `t`, then the first given), without the keys that are
 * not wording techniques, strongest first (a tie: earlier `t`, then the order given), at most MAX_PARTS.
 */
function strongest(parts: VideoPostPart[]): VideoPostPart[] {
  const best = new Map<SignalKey, { part: VideoPostPart; index: number }>();
  parts.forEach((part, index) => {
    if (NOT_WORDING.has(part.key)) return;
    const known = best.get(part.key);
    if (!known || before(part, known.part) < 0) best.set(part.key, { part, index });
  });
  return [...best.values()]
    .sort((a, b) => before(a.part, b.part) || a.index - b.index)
    .slice(0, MAX_PARTS)
    .map(({ part }) => tidy(part));
}

/** < 0: `a` is the stronger part (higher score, then the earlier moment; a part without a moment comes after one with it). */
function before(a: VideoPostPart, b: VideoPostPart): number {
  return b.score - a.score || (a.t ?? Infinity) - (b.t ?? Infinity) || 0;
}

/** Only the contract's fields, and no `undefined` ones (a missing field means "none"). */
function tidy({ key, score, evidence, t }: VideoPostPart): VideoPostPart {
  return { key, score, ...(evidence !== undefined ? { evidence } : {}), ...(t !== undefined ? { t } : {}) };
}

/** The display line of a technique: what the reader sees from here on must have a place in the summary. */
const PLACE_FROM = 0.5;
/** Where a span's field puts a technique: the post's own words, said in the video (captions included), written in the picture. */
const PART_OF: Record<SpanField, keyof Parts> = { text: "text", title: "text", quoted: "text", alt: "text", spoken: "spoken", captions: "spoken", image: "shown" };

/**
 * Every technique the reader sees gets a place: a signal at or above the display line whose key is in none of the three
 * lists (no single sentence showed it clearly enough) goes to the part its FIRST span stands in, with the signal's own score
 * and quote and without a moment. A signal without a span stays unplaced (the ui says it cannot tell where). Never a key that
 * is not a wording technique. Returns new lists; the given ones are not changed.
 */
export function placeSignals(parts: Parts, signals: readonly Signal[]): Parts {
  const out: Parts = { text: [...parts.text], spoken: [...parts.spoken], shown: [...parts.shown] };
  const placed = new Set([...out.text, ...out.spoken, ...out.shown].map((p) => p.key));
  for (const s of signals) {
    const field = s.spans?.[0]?.field;
    if (s.score < PLACE_FROM || NOT_WORDING.has(s.key) || placed.has(s.key) || !field || !Object.hasOwn(PART_OF, field)) continue;
    out[PART_OF[field]].push(tidy({ key: s.key, score: s.score, evidence: s.evidence }));
    placed.add(s.key);
  }
  return out;
}

/** From the returned lists alone: T = keys of the post's own words, V = keys said or written in the video. */
function relationOf(text: VideoPostPart[], video: VideoPostPart[]): VideoPostSummary["relation"] {
  const inVideo = new Set(video.map((p) => p.key));
  if (!text.length) return inVideo.size ? "video" : "none";
  if (!inVideo.size) return "text";
  return text.some((p) => inVideo.has(p.key)) ? "shared" : "different";
}

/**
 * The video's timeline, split into what was SAID and what was WRITTEN in the picture. An event belongs to "shown" when
 * the transcript line(s) at its moment `t` were read from the picture (source "screen"). When a shown line and a spoken
 * sentence share that moment, the event's quote decides (it is a part of the line it came from, maybe cut with "…");
 * when the quote is missing, in both lines or in neither, and when no line has that moment, it stays "spoken".
 */
export function splitTimeline(timeline: TimelineEvent[], transcript: TranscriptChunk[]): { spoken: VideoPostPart[]; shown: VideoPostPart[] } {
  const spoken: VideoPostPart[] = [];
  const shown: VideoPostPart[] = [];
  for (const e of timeline) (isShown(e, transcript) ? shown : spoken).push(tidy({ key: e.key, score: e.score, evidence: e.evidence, t: e.t }));
  return { spoken, shown };
}

function isShown(e: TimelineEvent, transcript: TranscriptChunk[]): boolean {
  const at = transcript.filter((c) => c.t === e.t);
  const screen = at.filter((c) => c.source === "screen");
  if (!screen.length) return false;
  if (screen.length === at.length) return true;
  const quote = flat(e.evidence?.replace(/^…|…$/gu, "") ?? "");
  if (!quote) return false;
  const holds = (c: TranscriptChunk) => flat(c.text).includes(quote);
  return screen.some(holds) && !at.some((c) => c.source !== "screen" && holds(c));
}

/** Lower case, single spaces: a screen line is often in capitals, a local quote joins its words with one space. */
const flat = (s: string) => s.toLowerCase().replace(/\s+/gu, " ").trim();
