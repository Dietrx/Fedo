/**
 * A post with a video, taken apart (`AnalysisResult.videoPost`, ai/video-post.ts): which technique is in the post's own
 * words, which is said in the video, which is written in it. The pure rules first, then the cloud analyzer through the
 * whole stack (fake fetch only: nothing here can reach the network), then Local mode.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisResult, Analyzer, FeedItem, Signal, SignalKey, SpanField, TimelineEvent, TranscriptChunk, VideoPostPart } from "@contracts";
import { createAnalyzer } from "../index";
import { withCoverage } from "../coverage";
import { withEnrichment } from "../enrich";
import { createJevAnalyzer } from "../jev";
import { withLiveVideo } from "../live";
import { buildVideoPost, placeSignals, splitTimeline } from "../video-post";
import type { Vision } from "../vision";
import { withSlop } from "../with-slop";
import { withVision } from "../with-vision";
import { installFetch, json } from "./fake-fetch";

const part = (key: SignalKey, score: number, extra: Partial<VideoPostPart> = {}): VideoPostPart => ({ key, score, ...extra });

// ── the pure rules ──────────────────────────────────────────────────────────────────────────────────────────────

test("buildVideoPost: one entry per technique and list, the strongest sentence wins; a tie goes to the earlier moment, then to the first given", () => {
  const vp = buildVideoPost({
    text: [part("fear_framing", 0.6, { evidence: "a" }), part("fear_framing", 0.8, { evidence: "b" }), part("fear_framing", 0.8, { evidence: "c" })],
    spoken: [part("anger_framing", 0.7, { evidence: "late", t: 9 }), part("anger_framing", 0.7, { evidence: "early", t: 3 }), part("anger_framing", 0.5, { evidence: "weak", t: 1 })],
    shown: [part("anger_framing", 0.9, { evidence: "SHOWN", t: 2 })],
  });
  assert.deepEqual(vp.text, [{ key: "fear_framing", score: 0.8, evidence: "b" }]);
  assert.deepEqual(vp.spoken, [{ key: "anger_framing", score: 0.7, evidence: "early", t: 3 }]);
  // The lists are deduplicated each on its own: the same technique may stand in "spoken" and in "shown".
  assert.deepEqual(vp.shown, [{ key: "anger_framing", score: 0.9, evidence: "SHOWN", t: 2 }]);
});

test("buildVideoPost: strongest first, at most 5, never political_content, possible_ai_slop or synthetic_media", () => {
  const vp = buildVideoPost({
    text: [
      part("political_content", 0.99),
      part("fear_framing", 0.55),
      part("anger_framing", 0.6),
      part("possible_ai_slop", 0.98),
      part("us_vs_them", 0.65),
      part("scapegoating", 0.7),
      part("synthetic_media", 0.97),
      part("urgency_language", 0.75),
      part("sensationalism", 0.8),
      part("conspiracy_framing", 0.85),
    ],
    // Same score: the earlier moment first, then the order given.
    spoken: [part("fear_framing", 0.7, { t: 5 }), part("anger_framing", 0.7, { t: 2 }), part("us_vs_them", 0.7, { t: 5 })],
    shown: [],
  });
  assert.deepEqual(
    vp.text.map((p) => [p.key, p.score]),
    [
      ["conspiracy_framing", 0.85],
      ["sensationalism", 0.8],
      ["urgency_language", 0.75],
      ["scapegoating", 0.7],
      ["us_vs_them", 0.65],
    ],
  );
  assert.deepEqual(vp.spoken.map((p) => p.key), ["anger_framing", "fear_framing", "us_vs_them"]);
});

test("buildVideoPost: relation none / text / video / shared / different, from the lists as they are returned", () => {
  const rel = (text: VideoPostPart[], spoken: VideoPostPart[], shown: VideoPostPart[] = []) => buildVideoPost({ text, spoken, shown }).relation;
  const fear = part("fear_framing", 0.8);
  const anger = part("anger_framing", 0.7);
  assert.equal(rel([], []), "none");
  assert.equal(rel([part("political_content", 0.9)], [part("possible_ai_slop", 0.9, { t: 1 })], [part("synthetic_media", 0.9, { t: 1 })]), "none", "dropped keys count for nothing");
  assert.equal(rel([fear], []), "text");
  assert.equal(rel([], [{ ...fear, t: 1 }]), "video");
  assert.equal(rel([], [], [{ ...anger, t: 2 }]), "video", "written in the video counts as the video");
  assert.equal(rel([fear, anger], [], [{ ...anger, t: 2 }]), "shared");
  assert.equal(rel([fear], [{ ...fear, t: 1 }]), "shared");
  assert.equal(rel([fear], [{ ...anger, t: 1 }]), "different");
  // The contract computes the relation from the returned lists: a key cut by the limit of 5 is not "shared".
  const five = (["conspiracy_framing", "sensationalism", "urgency_language", "scapegoating", "us_vs_them"] as const).map((key) => part(key, 0.9));
  assert.equal(rel([...five, part("fear_framing", 0.6)], [{ ...fear, t: 1 }]), "different");
});

test("splitTimeline: an event belongs to 'shown' when the line at its moment was written in the video; at a shared moment its quote decides, else 'spoken'", () => {
  const c = (text: string, t: number, source: TranscriptChunk["source"]): TranscriptChunk => ({ itemId: "v", text, t, source, isFinal: true });
  const transcript = [
    c("You should be very afraid of what comes next.", 1, "stt"),
    c("THEY ARE LYING TO YOU", 4, "screen"),
    c("Act now before it is too late for all of us.", 7, "stt"),
    c("LAST CHANCE  TO SEE IT", 7, "screen"),
    c("This is your last chance to see it.", 10, "captions"),
    c("LAST CHANCE TO SEE IT", 10, "screen"),
  ];
  const timeline: TimelineEvent[] = [
    { t: 1, key: "fear_framing", score: 0.9, evidence: "You should be very afraid of what comes next." },
    { t: 4, key: "conspiracy_framing", score: 0.8, evidence: "THEY ARE LYING TO YOU" },
    { t: 7, key: "urgency_language", score: 0.7, evidence: "Act now before it is…" },
    { t: 7, key: "sensationalism", score: 0.6, evidence: "last chance to see" },
    { t: 7, key: "anger_framing", score: 0.65 },
    { t: 10, key: "scapegoating", score: 0.62, evidence: "last chance to see it" },
    { t: 12, key: "us_vs_them", score: 0.61, evidence: "nobody knows" },
  ];
  const { spoken, shown } = splitTimeline(timeline, transcript);
  assert.deepEqual(shown, [
    { key: "conspiracy_framing", score: 0.8, evidence: "THEY ARE LYING TO YOU", t: 4 },
    // Matched without regard to letter case and spacing.
    { key: "sensationalism", score: 0.6, evidence: "last chance to see", t: 7 },
  ]);
  assert.deepEqual(spoken, [
    { key: "fear_framing", score: 0.9, evidence: "You should be very afraid of what comes next.", t: 1 },
    // A shortened quote ("…") is a prefix of the spoken sentence.
    { key: "urgency_language", score: 0.7, evidence: "Act now before it is…", t: 7 },
    // No quote at a shared moment, a quote found in both lines, or no line at that moment at all: "spoken".
    { key: "anger_framing", score: 0.65, t: 7 },
    { key: "scapegoating", score: 0.62, evidence: "last chance to see it", t: 10 },
    { key: "us_vs_them", score: 0.61, evidence: "nobody knows", t: 12 },
  ]);
});

test("placeSignals: a displayed technique (>= 0.5) found in no single sentence is placed by its FIRST span's field; no span = unplaced; never a dropped key", () => {
  const span = (field: SpanField) => ({ quote: "q", field, precision: "sentence" as const, provider: "model" as const });
  const parts = { text: [part("fear_framing", 0.8, { evidence: "a" })], spoken: [part("anger_framing", 0.7, { evidence: "b", t: 3 })], shown: [] };
  const signals: Signal[] = [
    { key: "fear_framing", score: 0.9, evidence: "x", spans: [span("spoken")] }, // in a list already: stays where it is
    { key: "anger_framing", score: 0.9, spans: [span("text")] },
    { key: "us_vs_them", score: 0.7, evidence: "us and them", spans: [span("title"), span("spoken")] },
    { key: "scapegoating", score: 0.6, evidence: "their fault", spans: [span("quoted")] },
    { key: "personal_attack", score: 0.55, spans: [span("alt")] },
    { key: "urgency_language", score: 0.8, evidence: "now", spans: [span("captions")] },
    { key: "sensationalism", score: 0.5, evidence: "!!!", spans: [span("spoken")] },
    { key: "conspiracy_framing", score: 0.75, evidence: "THEY HIDE IT", spans: [span("image")] },
    { key: "engagement_bait", score: 0.49, evidence: "like", spans: [span("text")] }, // under the display line
    { key: "factual_claim", score: 0.9, evidence: "42%" }, // no span: Contra cannot tell where
    { key: "dehumanizing_language", score: 0.9, spans: [] },
    { key: "political_content", score: 0.95, spans: [span("text")] },
    { key: "possible_ai_slop", score: 0.9, spans: [span("text")] },
    { key: "synthetic_media", score: 0.9, spans: [span("image")] },
  ];
  const placed = placeSignals(parts, signals);
  assert.deepEqual(placed.text, [
    { key: "fear_framing", score: 0.8, evidence: "a" },
    { key: "us_vs_them", score: 0.7, evidence: "us and them" },
    { key: "scapegoating", score: 0.6, evidence: "their fault" },
    { key: "personal_attack", score: 0.55 },
  ]);
  assert.deepEqual(placed.spoken, [
    { key: "anger_framing", score: 0.7, evidence: "b", t: 3 },
    { key: "urgency_language", score: 0.8, evidence: "now" },
    { key: "sensationalism", score: 0.5, evidence: "!!!" },
  ]);
  assert.deepEqual(placed.shown, [{ key: "conspiracy_framing", score: 0.75, evidence: "THEY HIDE IT" }]);
  assert.deepEqual([parts.text.length, parts.spoken.length, parts.shown.length], [1, 1, 0], "pure: the given lists are not changed");
});

// ── the cloud analyzer, through the whole stack (fake fetch) ────────────────────────────────────────────────────

const JEV = "https://example.test/decisions";
interface JevBody {
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
}
const jevBody = (init: RequestInit) => JSON.parse(String(init.body)) as JevBody;
const isWhole = (b: JevBody) => "humor" in b.questions;
function answer(init: RequestInit, score: (key: string, body: JevBody) => number): Response {
  const body = jevBody(init);
  return json({ answers: Object.fromEntries(Object.keys(body.questions).map((key) => [key, { type: "noul", noul: score(key, body) }])) });
}

let n = 0;
const videoItem = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `tiktok:video-post-${++n}`,
  platform: "tiktok",
  author: { handle: "someone" },
  text,
  hashtags: [],
  media: [{ type: "video", url: "blob:x" }],
  scrapedAt: 0,
  ...extra,
});
const said = (itemId: string, text: string, t: number, isFinal = true): TranscriptChunk => ({ itemId, text, isFinal, t, source: "stt" });
const speech = (item: FeedItem, lines: string[]) => lines.map((text, i) => said(item.id, text, 1 + 4 * i));

const LOUD_CAPTION = "Nobody in this town is safe anymore.";
const CAPTION = `${LOUD_CAPTION} We filmed it from the balcony.`;
const CALM_CAPTION = "This is the market square on a sunny day. The stalls open at eight and close at noon.";
const CALM_SPEECH = ["Hello and welcome to my channel.", "Today we walk through the old town."];
const LOUD_SPEECH = ["Hello and welcome to my channel.", "You should be very afraid, they will destroy everything you love."];
/** fear_framing: 0.9 for the whole request; for one sentence 0.92 (the caption's) or 0.97 (the speech's) when it carries it, else 0.02. */
const fear = (key: string, body: JevBody) => {
  if (key !== "fear_framing") return 0.03;
  if (isWhole(body)) return 0.9;
  const text = String(body.state.post_text);
  return text.includes("safe anymore") ? 0.92 : text.includes("afraid") ? 0.97 : 0.02;
};

async function cloudVideo(caption: string, lines: string[], analyzer: Analyzer = createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" })): Promise<AnalysisResult> {
  const f = installFetch((_url, init) => answer(init, fear));
  try {
    const item = videoItem(caption);
    return await analyzer.analyze({ kind: "transcript", item, transcript: speech(item, lines) });
  } finally {
    f.restore();
  }
}

test("cloud: a technique only in the caption, two calm spoken sentences final → it stays in signals, `text` holds it, relation 'text'", async () => {
  const result = await cloudVideo(CAPTION, CALM_SPEECH);
  assert.equal(result.source, "jev");
  assert.ok(result.signals.find((s) => s.key === "fear_framing")!.score >= 0.5);
  assert.deepEqual(result.videoPost, { text: [{ key: "fear_framing", score: 0.92, evidence: LOUD_CAPTION }], spoken: [], shown: [], relation: "text" });
});

test("cloud: a calm caption and loaded speech → 'video'; both carry it → 'shared'", async () => {
  const video = await cloudVideo(CALM_CAPTION, LOUD_SPEECH);
  assert.deepEqual(video.videoPost?.text, []);
  assert.deepEqual(
    video.videoPost?.spoken.map((p) => [p.key, p.score, p.t]),
    [["fear_framing", 0.97, 5]],
  );
  assert.equal(video.videoPost?.relation, "video");

  const both = await cloudVideo(CAPTION, LOUD_SPEECH);
  assert.deepEqual(both.videoPost?.text.map((p) => p.key), ["fear_framing"]);
  assert.deepEqual(both.videoPost?.spoken.map((p) => p.key), ["fear_framing"]);
  assert.equal(both.videoPost?.relation, "shared");
});

test("cloud: the field survives the vision, slop, enrichment and coverage wrappers; words read from the poster frame are WRITTEN IN THE VIDEO ('shown', no time)", async () => {
  const stubVision: Vision = { look: async () => ({ text: LOUD_CAPTION, description: "a poster", synthetic: 0.05, seen: 1 }) };
  const analyzer = withCoverage(withLiveVideo(withSlop(withVision(withEnrichment(createJevAnalyzer(JEV, "k")), stubVision, { waitMs: 2_000 }))));
  const f = installFetch((_url, init) => answer(init, fear));
  try {
    const item = videoItem("Look at what happened at the market. We filmed it from the balcony.", {
      media: [{ type: "video", url: "blob:x", posterUrl: "https://example.org/poster.jpg" }],
    });
    const result = await analyzer.analyze({ kind: "transcript", item, transcript: speech(item, CALM_SPEECH) });
    assert.equal(result.source, "combined");
    // before 2026-12-10 (review): the poster frame's words counted as the post's own text ("text", relation "text")
    assert.deepEqual(result.videoPost?.text, []);
    assert.deepEqual(result.videoPost?.shown, [{ key: "fear_framing", score: 0.92, evidence: LOUD_CAPTION }]);
    assert.deepEqual(result.videoPost?.spoken, []);
    assert.equal(result.videoPost?.relation, "video");
    assert.ok(result.coverage);
  } finally {
    f.restore();
  }
});

test("cloud: a caption sentence keeps EVERY technique that clears the line (the spoken timeline keeps at most 2); its quote is the local engine's phrase when there is one", async () => {
  const FOUR = "SHOCKING: they are hiding the truth from you, act now before it is too late!";
  const SCORES: Record<string, number> = { sensationalism: 0.9, conspiracy_framing: 0.85, urgency_language: 0.8, fear_framing: 0.7 };
  const f = installFetch((_url, init) => answer(init, (key, body) => (isWhole(body) || String(body.state.post_text).includes("hiding the truth") ? (SCORES[key] ?? 0.03) : 0.03)));
  try {
    const item = videoItem(FOUR);
    // the cloud analyzer alone: its own text parts and its own spoken timeline (the live wrapper adds the local timeline)
    const result = await createJevAnalyzer(JEV, "k").analyze({
      kind: "transcript",
      item,
      transcript: speech(item, ["Hello and welcome to my channel.", FOUR]),
    });
    assert.equal(result.source, "jev");
    assert.deepEqual(result.videoPost?.text, [
      { key: "sensationalism", score: 0.9, evidence: "SHOCKING" },
      { key: "conspiracy_framing", score: 0.85, evidence: "they are hiding the truth" },
      { key: "urgency_language", score: 0.8, evidence: "act now before it" },
      // no local phrase for this one: the sentence, as before
      { key: "fear_framing", score: 0.7, evidence: FOUR },
    ]);
    // the spoken timeline is unchanged: the same sentence, said, gives its two strongest techniques
    assert.deepEqual(
      (result.timeline ?? []).filter((e) => e.t === 5).map((e) => [e.key, e.evidence]),
      [
        ["sensationalism", FOUR],
        ["conspiracy_framing", FOUR],
      ],
    );
  } finally {
    f.restore();
  }
});

test("cloud: a caption without a sentence of its own ('WAKE UP!!!') is read by the local rules on the post alone", async () => {
  const f = installFetch((_url, init) => answer(init, () => 0.03));
  try {
    const item = videoItem("WAKE UP!!!");
    const result = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze({ kind: "transcript", item, transcript: speech(item, CALM_SPEECH) });
    assert.equal(result.source, "jev");
    // before: the cloud brought an empty list for the post's own words, and the local reading never stood in
    assert.deepEqual(
      result.videoPost?.text.map((p) => [p.key, p.evidence]),
      [
        ["urgency_language", "WAKE UP"],
        ["sensationalism", "!!!"],
      ],
    );
    assert.equal(result.videoPost?.relation, "text");
  } finally {
    f.restore();
  }
});

test("cloud unreachable: the local result carries the local engine's reading of the caption", async (t) => {
  t.mock.method(console, "warn", () => {});
  const f = installFetch(() => new Response("down", { status: 500 }));
  try {
    const item = videoItem("BREAKING: SHOCKING footage they don't want you to see!!!");
    const result = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze({ kind: "transcript", item, transcript: speech(item, CALM_SPEECH) });
    assert.equal(result.source, "local");
    assert.deepEqual(result.videoPost?.text.map((p) => p.key), ["sensationalism", "conspiracy_framing"]);
    assert.ok(result.videoPost!.text.every((p) => p.evidence && p.score >= 0.5 && p.t === undefined));
    assert.equal(result.videoPost?.relation, "text");
  } finally {
    f.restore();
  }
});

test("cloud: when a caption sentence request fails, the local reading of the caption stands in", async () => {
  const f = installFetch((_url, init) => {
    const body = jevBody(init);
    if (!isWhole(body) && String(body.state.post_text).includes("BREAKING")) return new Response("boom", { status: 500 });
    return answer(init, () => 0.03);
  });
  try {
    const item = videoItem("BREAKING: SHOCKING footage they don't want you to see!!!");
    const result = await createAnalyzer({ mode: "jev", jevApiUrl: JEV, jevApiKey: "k" }).analyze({ kind: "transcript", item, transcript: speech(item, CALM_SPEECH) });
    assert.equal(result.source, "jev");
    assert.deepEqual(result.videoPost?.text.map((p) => p.key), ["sensationalism", "conspiracy_framing"]);
  } finally {
    f.restore();
  }
});

// ── Local mode and the live wrapper ─────────────────────────────────────────────────────────────────────────────

test("local: a transcript with a final sentence yields `videoPost`, one without a final sentence none, a post never", async () => {
  const analyzer = createAnalyzer({ mode: "mock" });
  const item = videoItem("BREAKING: SHOCKING footage they don't want you to see!!!");
  const heard = await analyzer.analyze({ kind: "transcript", item, transcript: speech(item, LOUD_SPEECH) });
  assert.equal(heard.source, "local");
  assert.deepEqual(heard.videoPost?.text.map((p) => p.key), ["sensationalism", "conspiracy_framing"]);
  assert.deepEqual(
    heard.videoPost?.spoken.map((p) => [p.key, p.t, p.evidence]),
    [["fear_framing", 5, "afraid"]],
  );
  assert.deepEqual(heard.videoPost?.shown, []);
  assert.equal(heard.videoPost?.relation, "different");

  const other = videoItem(CALM_CAPTION);
  const unfinished = await analyzer.analyze({ kind: "transcript", item: other, transcript: [said(other.id, "You should be very afraid, they will", 1, false)] });
  assert.ok(!("videoPost" in unfinished));
  const nothing = await analyzer.analyze({ kind: "transcript", item: videoItem(CAPTION), transcript: [] });
  assert.ok(!("videoPost" in nothing));

  const post = await analyzer.analyze({ kind: "post", item: videoItem("BREAKING: SHOCKING footage they don't want you to see!!!") });
  assert.ok(!("videoPost" in post));
});

test("live wrapper: a text written in the video is 'shown'; an inner analyzer's `videoPost` is taken out while nothing is final", async () => {
  const analyzer = createAnalyzer({ mode: "mock" });
  const item = videoItem(CALM_CAPTION);
  const result = await analyzer.analyze({
    kind: "transcript",
    item,
    transcript: [said(item.id, "Hello and welcome to my channel.", 1), { itemId: item.id, text: "BREAKING: SHOCKING footage they don't want you to see", isFinal: true, t: 3, source: "screen" }],
  });
  assert.deepEqual(result.videoPost?.spoken, []);
  assert.deepEqual(result.videoPost?.shown.map((p) => [p.key, p.t]), [
    ["sensationalism", 3],
    ["conspiracy_framing", 3],
  ]);
  assert.equal(result.videoPost?.relation, "video");

  // The live wrapper owns the field: an inner analyzer's summary does not survive a transcript without a final sentence.
  const stale = withLiveVideo({
    async analyze(input) {
      return { itemId: input.item.id, signals: [], source: "jev", latencyMs: 0, videoPost: { text: [part("fear_framing", 0.9)], spoken: [], shown: [], relation: "text" } };
    },
  });
  const pending = await stale.analyze({ kind: "transcript", item, transcript: [said(item.id, "You should be very", 1, false)] });
  assert.ok(!("videoPost" in pending));
});

test("live wrapper: every technique the reader sees has a place; one found in no single sentence goes where its span is; an inner 'shown' part is kept", async () => {
  const item = videoItem(CALM_CAPTION);
  const analyzer = withLiveVideo({
    async analyze(input) {
      return {
        itemId: input.item.id,
        source: "jev",
        latencyMs: 0,
        signals: [
          { key: "fear_framing", score: 0.8, evidence: "be very afraid", spans: [{ quote: "be very afraid", field: "spoken", precision: "phrase", provider: "rules" }] },
          { key: "us_vs_them", score: 0.6, evidence: "THEM", spans: [{ quote: "THEM", field: "image", precision: "sentence", provider: "model" }] },
          { key: "factual_claim", score: 0.7, evidence: "42%" },
        ],
        // the inner analyzer read the poster frame: its "shown" part survives the rebuild
        videoPost: { text: [], spoken: [], shown: [part("conspiracy_framing", 0.9, { evidence: "THEY LIE" })], relation: "video" },
      };
    },
  });
  const result = await analyzer.analyze({ kind: "transcript", item, transcript: speech(item, CALM_SPEECH) });
  assert.deepEqual(result.videoPost, {
    text: [],
    spoken: [{ key: "fear_framing", score: 0.8, evidence: "be very afraid" }],
    shown: [
      { key: "conspiracy_framing", score: 0.9, evidence: "THEY LIE" },
      { key: "us_vs_them", score: 0.6, evidence: "THEM" },
    ],
    relation: "video",
  });
});
