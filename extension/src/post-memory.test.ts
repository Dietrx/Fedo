/**
 * The page script's memory of posts (post-memory.ts): item meta, the bounded memory for re-mounted posts, the decisions for
 * a re-mount and for a post that left the page, and the folding of later media verdicts. Pure, no chrome.*, no DOM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MEDIA_TIER_RANK, mediaTier, type AnalysisResult, type FeedItem, type MediaVerdict, type OverlayState } from "@contracts";
import type { Analyzer } from "@contracts";
import { mergeVerdicts } from "../../ai/media-rank";
import { createVision } from "../../ai/vision";
import { withVision } from "../../ai/with-vision";
import { POST_MEMORY_MAX, askAgainInMode, askAgainVia, createPostMemory, foldMedia, keepable, lookUnanswered, metaOf, onDetached, onRemount, retryOnRemount, transcriptOpen, withVerdict, type MergeVerdicts } from "./post-memory";

const item = (over: Partial<FeedItem> = {}): FeedItem => ({
  id: "x:1",
  platform: "x",
  url: "https://x.com/someone/status/1",
  author: { handle: "someone", displayName: "Some One" },
  text: "A short post.",
  hashtags: [],
  media: [],
  scrapedAt: 1,
  ...over,
});
const result = (over: Partial<AnalysisResult> = {}): AnalysisResult => ({ itemId: "x:1", signals: [], source: "jev", ...over }) as AnalysisResult;
const done = (over: Partial<AnalysisResult> = {}): OverlayState => ({ status: "done", result: result(over) });
const pending: OverlayState = { status: "pending" };
const failed: OverlayState = { status: "error", message: "no answer" };

// ── metaOf ───────────────────────────────────────────────────────────────────────────
test("metaOf: a full item gives the four keys", () => {
  assert.deepEqual(metaOf(item()), { handle: "someone", displayName: "Some One", url: "https://x.com/someone/status/1", text: "A short post." });
});

test("metaOf: keys without a value are left out", () => {
  const empty = metaOf(item({ author: { handle: "" }, url: undefined, text: "  \n " }));
  assert.deepEqual(empty, {});
  assert.equal("handle" in metaOf(item({ author: { handle: "", displayName: "Some One" } })), false);
  assert.equal("handle" in metaOf(item({ author: { handle: "   " } })), false);
});

test("metaOf: only an https address is passed on", () => {
  assert.equal("url" in metaOf(item({ url: "http://x.com/someone/status/1" })), false);
  assert.equal("url" in metaOf(item({ url: "javascript:alert(1)" })), false);
  assert.equal(metaOf(item({ url: "https://example.org/a" })).url, "https://example.org/a");
});

test("metaOf: the text is the first 160 characters with single spaces", () => {
  const long = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" \n\n\t ");
  assert.ok(long.length >= 500);
  const text = metaOf(item({ text: `\n  ${long}` })).text!;
  assert.equal(text.length, 160);
  assert.equal(/\s{2,}|[\n\t]/.test(text), false);
  assert.ok(text.startsWith("word0 word1 word2"));
});

test("metaOf: the cut never ends on half of an emoji", () => {
  const text = metaOf(item({ text: `${"a".repeat(159)}😀 and more` })).text!;
  assert.equal(text, "a".repeat(159));
});

test("metaOf: nothing for the reader's own draft or a marked text", () => {
  assert.deepEqual(metaOf(item({ kind: "draft" })), {});
  assert.deepEqual(metaOf(item({ kind: "selection" })), {});
  assert.equal(metaOf(item({ kind: "article" })).handle, "someone");
});

// ── the memory ───────────────────────────────────────────────────────────────────────
test("memory: beyond the limit the oldest ids fall out, oldest first (default 150)", () => {
  assert.equal(POST_MEMORY_MAX, 150);
  const memory = createPostMemory<number>();
  for (let i = 0; i < 150; i++) assert.deepEqual(memory.put(`x:${i}`, i), []);
  assert.equal(memory.size(), 150);
  assert.deepEqual(memory.put("x:150", 150), ["x:0"]);
  assert.equal(memory.size(), 150);
  assert.equal(memory.take("x:0"), undefined);
  assert.equal(memory.take("x:1"), 1);

  const small = createPostMemory<string>(2);
  small.put("a", "A");
  small.put("b", "B");
  assert.deepEqual(small.put("c", "C"), ["a"]);
  assert.deepEqual(small.put("d", "D"), ["b"]);
  assert.equal(small.size(), 2);
});

test("memory: take removes", () => {
  const memory = createPostMemory<string>(3);
  memory.put("a", "A");
  assert.equal(memory.take("a"), "A");
  assert.equal(memory.take("a"), undefined);
  assert.equal(memory.size(), 0);
  assert.equal(memory.take("never"), undefined);
});

test("memory: peek neither removes nor renews the age", () => {
  const memory = createPostMemory<string>(2);
  memory.put("a", "A");
  memory.put("b", "B");
  assert.equal(memory.peek("a"), "A");
  assert.equal(memory.peek("never"), undefined);
  assert.equal(memory.size(), 2);
  // "a" is still the oldest
  assert.deepEqual(memory.put("c", "C"), ["a"]);
});

test("memory: putting a known id again renews its age and keeps one entry", () => {
  const memory = createPostMemory<string>(2);
  memory.put("a", "A");
  memory.put("b", "B");
  assert.deepEqual(memory.put("a", "A2"), []);
  assert.equal(memory.size(), 2);
  // "b" is the oldest now
  assert.deepEqual(memory.put("c", "C"), ["b"]);
  assert.equal(memory.take("a"), "A2");
});

test("memory: clear returns every id and empties it", () => {
  const memory = createPostMemory<string>();
  memory.put("a", "A");
  memory.put("b", "B");
  assert.deepEqual(memory.clear(), ["a", "b"]);
  assert.equal(memory.size(), 0);
  assert.deepEqual(memory.clear(), []);
});

test("memory: a nonsense limit falls back to the default", () => {
  const memory = createPostMemory<number>(0);
  for (let i = 0; i < 151; i++) memory.put(`x:${i}`, i);
  assert.equal(memory.size(), 150);
});

// ── decisions ────────────────────────────────────────────────────────────────────────
test("keepable: only a finished, complete result of a closed transcript", () => {
  assert.equal(keepable(done(), { transcriptOpen: false }), true);
  assert.equal(keepable(done({ partial: true }), { transcriptOpen: false }), false);
  assert.equal(keepable(pending, { transcriptOpen: false }), false);
  assert.equal(keepable(failed, { transcriptOpen: false }), false);
  assert.equal(keepable(done(), { transcriptOpen: true }), false);
  assert.equal(keepable(undefined, { transcriptOpen: false }), false);
});

test("transcriptOpen: a video that is still listened to or transcribed", () => {
  const closed = { pendingAudio: 0, transcript: [{ isFinal: true }] };
  assert.equal(transcriptOpen({ pendingAudio: 0, transcript: [] }), false);
  assert.equal(transcriptOpen(closed), false);
  assert.equal(transcriptOpen({ ...closed, progress: { phase: "done" } }), false);
  assert.equal(transcriptOpen({ ...closed, progress: { phase: "muted" } }), false);
  assert.equal(transcriptOpen({ ...closed, progress: { phase: "unavailable" } }), false);
  assert.equal(transcriptOpen({ ...closed, pendingAudio: 1 }), true);
  assert.equal(transcriptOpen({ ...closed, wholeWaiting: () => {} }), true);
  assert.equal(transcriptOpen({ pendingAudio: 0, transcript: [{ isFinal: true }, { isFinal: false }] }), true);
  assert.equal(transcriptOpen({ ...closed, progress: { phase: "listening" } }), true);
  assert.equal(transcriptOpen({ ...closed, progress: { phase: "transcribing" } }), true);
});

test("onRemount: the table", () => {
  assert.equal(onRemount({ state: done(), inFlight: false }), "show");
  // a done state wins even when a newer request (a live video) is on its way
  assert.equal(onRemount({ state: done(), inFlight: true }), "show");
  assert.equal(onRemount({ state: pending, inFlight: true }), "wait");
  assert.equal(onRemount({ state: pending, inFlight: false }), "fresh");
  assert.equal(onRemount({ state: failed, inFlight: false }), "fresh");
  assert.equal(onRemount({ inFlight: false }), "fresh");
});

test("onDetached: the table", () => {
  assert.equal(onDetached(done(), { transcriptOpen: false, inFlight: false }), "keep");
  assert.equal(onDetached(done(), { transcriptOpen: true, inFlight: false }), "forget");
  assert.equal(onDetached(done({ partial: true }), { transcriptOpen: false, inFlight: false }), "forget");
  assert.equal(onDetached(pending, { transcriptOpen: false, inFlight: true }), "leave");
  assert.equal(onDetached(pending, { transcriptOpen: false, inFlight: false }), "forget");
  assert.equal(onDetached(failed, { transcriptOpen: false, inFlight: false }), "forget");
  assert.equal(onDetached(undefined, { transcriptOpen: false, inFlight: false }), "forget");
});

// ── folding ──────────────────────────────────────────────────────────────────────────
const verdict = (mediaIndex: number, over: Partial<MediaVerdict> = {}): MediaVerdict => ({ mediaIndex, type: "image", aiScore: 0.7, label: "possible_ai", provider: "vision", ...over });
const fact = (i: number) => verdict(i, { aiScore: 1, label: "likely_ai", provider: "platform-label" });
const said = (i: number) => verdict(i, { aiScore: 0, label: "unknown", said: { by: "author", quote: "#aiart" } });
const none = (i: number) => verdict(i, { aiScore: 0.05, label: "no_signs" });
const unchecked = (i: number) => verdict(i, { aiScore: 0, label: "unknown" });

/** A small stand-in with the rules of ai/media-rank.ts, so the fold is tested without it too. */
const standIn: MergeVerdicts = (earlier, later) => {
  if (!earlier) return later;
  const te = mediaTier(earlier);
  const tl = mediaTier(later);
  if (tl === "unchecked") return earlier;
  if (MEDIA_TIER_RANK[tl] > MEDIA_TIER_RANK[te]) return { ...later, mediaIndex: earlier.mediaIndex, type: earlier.type };
  if (te === "estimate" && tl === "estimate") return { ...earlier, aiScore: Math.max(earlier.aiScore, later.aiScore), looks: 2, second: earlier.second ?? later.provider };
  return earlier;
};

for (const [name, merge] of [
  ["stand-in merge", standIn],
  ["the real mergeVerdicts", mergeVerdicts],
] as const) {
  test(`foldMedia (${name}): a platform fact survives "no signs" from video stills`, () => {
    const raw = result({ media: [fact(0)] });
    const out = foldMedia(raw, { frames: [none(0)] }, merge);
    assert.equal(out.media?.length, 1);
    assert.equal(mediaTier(out.media![0]!), "fact");
    assert.equal(out.media![0]!.provider, "platform-label");
  });

  test(`foldMedia (${name}): two estimates agree: one verdict with looks 2`, () => {
    const raw = result({ media: [verdict(0, { aiScore: 0.6 })] });
    const out = foldMedia(raw, { pictures: [verdict(0, { aiScore: 0.8 })] }, merge);
    assert.equal(out.media?.length, 1);
    assert.equal(out.media![0]!.looks, 2);
    assert.equal(out.media![0]!.aiScore, 0.8);
    assert.equal(out.media![0]!.second, "vision");
  });

  test(`foldMedia (${name}): an unchecked raw verdict gives way to "said"`, () => {
    const out = foldMedia(result({ media: [unchecked(0)] }), { pictures: [said(0)] }, merge);
    assert.equal(mediaTier(out.media![0]!), "said");
    assert.equal(out.media![0]!.said?.quote, "#aiart");
  });

  test(`foldMedia (${name}): "said" survives a later "no signs" and a later unchecked answer`, () => {
    const out = foldMedia(result({ media: [said(0)] }), { frames: [none(0)], pictures: [unchecked(0)] }, merge);
    assert.equal(mediaTier(out.media![0]!), "said");
  });

  test(`foldMedia (${name}): folding twice from raw equals folding once, and raw is never changed`, () => {
    const raw = result({ media: [verdict(1, { aiScore: 0.6 }), fact(0)] });
    const before = structuredClone(raw);
    const later = { frames: [none(0)], pictures: [verdict(1, { aiScore: 0.9 })] };
    const laterBefore = structuredClone(later);
    const once = foldMedia(raw, later, merge);
    const twice = foldMedia(raw, later, merge);
    assert.deepEqual(twice, once);
    assert.deepEqual(raw, before);
    assert.deepEqual(later, laterBefore);
    assert.notEqual(once.media, raw.media);
    assert.equal(once.media![1]!.looks, 2);
  });

  test(`foldMedia (${name}): frames first, then the picture, each once`, () => {
    // the stills see signs (looks 2 with the raw estimate); the picture look that follows keeps it at 2
    const raw = result({ media: [verdict(0, { aiScore: 0.5 })] });
    const out = foldMedia(raw, { frames: [verdict(0, { aiScore: 0.6, type: "video" })], pictures: [verdict(0, { aiScore: 0.7 })] }, merge);
    assert.equal(out.media?.length, 1);
    assert.equal(out.media![0]!.looks, 2);
    assert.equal(out.media![0]!.aiScore, 0.7);
  });
}

test("foldMedia: no later verdicts gives the SAME object", () => {
  const raw = result({ media: [fact(0)] });
  assert.equal(foldMedia(raw, {}, standIn), raw);
  assert.equal(foldMedia(raw, { frames: [], pictures: [] }, standIn), raw);
  const bare = result();
  assert.equal(foldMedia(bare, { frames: undefined, pictures: undefined }, standIn), bare);
});

test("foldMedia: a later verdict for an index raw does not have is added, sorted by index", () => {
  const raw = result({ media: [verdict(2)] });
  const out = foldMedia(raw, { pictures: [none(3), verdict(0, { aiScore: 0.4 })], frames: [none(1)] }, standIn);
  assert.deepEqual(out.media!.map((m) => m.mediaIndex), [0, 1, 2, 3]);
  assert.equal(out.media![0]!.looks, undefined, "one look alone is not agreement");
  // a result without any media of its own
  const fromNothing = foldMedia(result(), { pictures: [said(0)] }, standIn);
  assert.deepEqual(fromNothing.media, [said(0)]);
});

test("foldMedia: everything else of the result is passed through", () => {
  const raw = result({ media: [], coverage: "text_only", partial: true });
  const out = foldMedia(raw, { pictures: [none(0)] }, standIn);
  assert.equal(out.coverage, "text_only");
  assert.equal(out.partial, true);
  assert.equal(out.signals, raw.signals);
});

test("withVerdict: a newer verdict of the same source replaces the older one for its index", () => {
  const first = withVerdict(undefined, none(0));
  assert.deepEqual(first, [none(0)]);
  const second = withVerdict(first, verdict(1));
  const third = withVerdict(second, verdict(0, { aiScore: 0.9 }));
  assert.equal(third.length, 2);
  assert.equal(third.find((v) => v.mediaIndex === 0)?.aiScore, 0.9);
  assert.deepEqual(first, [none(0)], "the old list is not changed");
});

// ── a stand-in result is asked once more ─────────────────────────────────────────────
const unknown = (mediaIndex: number, type: MediaVerdict["type"] = "image"): MediaVerdict => ({ mediaIndex, type, aiScore: 0, label: "unknown", provider: "vision" });
const picture = { type: "image" as const, url: "https://pbs.twimg.com/media/abc.jpg" };

test("retryOnRemount: a Cloud request the local engine answered is asked once more, and only once", () => {
  assert.equal(retryOnRemount({ askedInCloud: true, source: "local", retried: false }), true);
  assert.equal(retryOnRemount({ askedInCloud: true, source: "mock", retried: false }), true);
  assert.equal(retryOnRemount({ askedInCloud: true, source: "local", retried: true }), false);
  // a real cloud answer stands
  assert.equal(retryOnRemount({ askedInCloud: true, source: "jev", retried: false }), false);
  assert.equal(retryOnRemount({ askedInCloud: true, source: "combined", retried: false }), false);
  assert.equal(retryOnRemount({ askedInCloud: true, source: "jev", lookUnanswered: false, retried: false }), false);
  // Local mode: the local engine IS the answer
  assert.equal(retryOnRemount({ askedInCloud: false, source: "local", retried: false }), false);
  assert.equal(retryOnRemount({ askedInCloud: false, source: "mock", retried: false }), false);
});

test("retryOnRemount: a Cloud result whose picture look gave no answer is asked once more, and only once", () => {
  assert.equal(retryOnRemount({ askedInCloud: true, source: "jev", lookUnanswered: true, retried: false }), true);
  assert.equal(retryOnRemount({ askedInCloud: true, source: "jev", lookUnanswered: true, retried: true }), false);
  assert.equal(retryOnRemount({ askedInCloud: false, source: "jev", lookUnanswered: true, retried: false }), false);
});

test("askAgainInMode: an answer of the mode the reader switched away from is not shown; the current mode is asked once more", () => {
  const on = { enabled: true, current: true };
  // switched while the request was on its way: Local → Cloud, Cloud → Local
  assert.equal(askAgainInMode({ ...on, askedInCloud: false, cloudNow: true }), true);
  assert.equal(askAgainInMode({ ...on, askedInCloud: true, cloudNow: false }), true);
  // the new request carries the new mode: its answer is shown (nothing loops)
  assert.equal(askAgainInMode({ ...on, askedInCloud: true, cloudNow: true }), false);
  assert.equal(askAgainInMode({ ...on, askedInCloud: false, cloudNow: false }), false);
  // Contra switched off, or the entry is no longer the one on the page: nothing is asked, the answer goes where it went before
  assert.equal(askAgainInMode({ enabled: false, current: true, askedInCloud: false, cloudNow: true }), false);
  assert.equal(askAgainInMode({ enabled: true, current: false, askedInCloud: false, cloudNow: true }), false);
});

test("askAgainVia: the question once more goes through the reader gate when Cloud is on now; Cloud → Local and a video being listened to ask at once", () => {
  // Local → Cloud: start() (a feed post waits until the reader stops at it, and shows the pending state), never a paid request at once
  assert.equal(askAgainVia({ cloudNow: true, listening: false }), "start");
  // Cloud → Local: at once (instant and free)
  assert.equal(askAgainVia({ cloudNow: false, listening: false }), "analyze");
  // a video being listened to: its next transcript update would ask anyway
  assert.equal(askAgainVia({ cloudNow: true, listening: true }), "analyze");
  assert.equal(askAgainVia({ cloudNow: false, listening: true }), "analyze");
});

test("lookUnanswered: text-only result with a picture a server could have loaded and nobody looked at", () => {
  const post = item({ media: [picture] });
  assert.equal(lookUnanswered(post, result({ source: "jev", media: [unknown(0)] })), true);
  // the look answered
  assert.equal(lookUnanswered(post, result({ source: "combined", media: [unknown(0)] })), false);
  assert.equal(lookUnanswered(post, result({ source: "jev", media: [none(0)] })), false);
  assert.equal(lookUnanswered(post, result({ source: "jev", media: [verdict(0)] })), false);
  // a statement or a platform fact needs no look
  assert.equal(lookUnanswered(post, result({ source: "jev", media: [said(0)] })), false);
  assert.equal(lookUnanswered(post, result({ source: "jev", media: [fact(0)] })), false);
  // web pages: pictures are never looked at with the text, "not checked" is their normal start
  assert.equal(lookUnanswered(item({ platform: "web", media: [picture] }), result({ source: "jev", media: [unknown(0)] })), false);
  // nothing a server could load: a blob: video without a poster, an http picture
  assert.equal(lookUnanswered(item({ media: [{ type: "video", url: "blob:https://x.com/1" }] }), result({ source: "jev", media: [unknown(0, "video")] })), false);
  assert.equal(lookUnanswered(item({ media: [{ type: "image", url: "http://img.example/a.jpg" }] }), result({ source: "jev", media: [unknown(0)] })), false);
  // …a video with a poster is looked at through the poster
  assert.equal(lookUnanswered(item({ media: [{ type: "video", url: "blob:https://x.com/1", posterUrl: "https://pbs.twimg.com/poster.jpg" }] }), result({ source: "jev", media: [unknown(0, "video")] })), true);
  // no media verdicts at all (no picture model in this build, or a post without media)
  assert.equal(lookUnanswered(post, result({ source: "jev" })), false);
  assert.equal(lookUnanswered(item(), result({ source: "jev", media: [] })), false);
  // a verdict whose index is not in the item
  assert.equal(lookUnanswered(post, result({ source: "jev", media: [unknown(3)] })), false);
});

test("lookUnanswered: the real analyzer wrapper gives exactly this signal when the picture budget refuses the look", async () => {
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = (async () => {
    fetched++;
    throw new Error("no network in tests");
  }) as typeof fetch;
  try {
    const inner: Analyzer = { analyze: async (input) => ({ itemId: input.item.id, signals: [], source: "jev", latencyMs: 0 }) };
    const takes: number[] = [];
    const vision = createVision({ mode: "jev", visionApiUrl: "https://vision.example/v1/chat/completions", visionApiKey: "test-only", pictureBudget: { take: (n) => (takes.push(n), false) } });
    assert.ok(vision, "a picture model is configured");
    const post = item({ text: "A post with enough words to be scored on its own text alone.", media: [picture] });
    const out = await withVision(inner, vision, { waitMs: 50, imageOnlyCapMs: 50 }).analyze({ kind: "post", item: post });
    assert.equal(fetched, 0, "a refused look sends nothing");
    assert.deepEqual(takes, [1]);
    assert.notEqual(out.source, "combined");
    assert.equal(mediaTier(out.media![0]!), "unchecked");
    assert.equal(lookUnanswered(post, out), true);
    assert.equal(retryOnRemount({ askedInCloud: true, source: out.source, lookUnanswered: lookUnanswered(post, out), retried: false }), true);
  } finally {
    globalThis.fetch = realFetch;
  }
});
