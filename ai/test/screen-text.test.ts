/** v0.4: text shown in a video (read from still frames) → its own kind of transcript line. Offline. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FeedItem, TranscriptChunk, VideoFrames } from "@contracts";
import { createAnalyzer } from "../index";
import { resetProviderMemory } from "../provider";
import { createScreenReader } from "../screen-text";
import { buildSegments, buildState, buildStateObject } from "../state";
import { toSentences } from "../transcript";
import { createVision } from "../vision";
import { chat, installFetch, json } from "./fake-fetch";

const FRAME = (n: number) => `data:image/jpeg;base64,/9j/${"A".repeat(8)}${n}`;
const frames = (t: number[], extra: Partial<VideoFrames> = {}): VideoFrames => ({ itemId: "tiktok:1", mediaIndex: 0, frames: t.map((_, i) => FRAME(i)), t, ...extra });
const video: FeedItem = { id: "tiktok:1", platform: "tiktok", author: { handle: "a" }, text: "", hashtags: [], media: [{ type: "video", url: "blob:x" }], scrapedAt: 0 };
const line = (text: string, t: number, source: TranscriptChunk["source"], isFinal = true): TranscriptChunk => ({ itemId: video.id, text, isFinal, t, source });
const reads = (...texts: string[]) => chat(JSON.stringify({ frames: texts.map((text) => ({ text })) }));
const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";

test("reader: one request per frame batch, full detail, text with the frame's video time", async () => {
  resetProviderMemory();
  const f = installFetch(() => reads("THEY ARE LYING TO YOU", ""));
  try {
    const reader = createScreenReader({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "k" });
    assert.deepEqual(await reader.read(frames([1.5, 6.5])), [{ t: 1.5, text: "THEY ARE LYING TO YOU" }]);
    assert.equal(f.calls.length, 1);
    const body = JSON.parse(String(f.calls[0]!.init.body)) as { messages: { content: { type: string; image_url?: { url: string; detail?: string } }[] }[] };
    const images = body.messages[0]!.content.filter((p) => p.type === "image_url");
    assert.equal(images.length, 2);
    assert.equal(images[0]!.image_url!.detail, undefined, "small caption text needs the full frame, not the low-detail tile");
  } finally {
    f.restore();
  }
});

test("reader: an overlay that stays on screen is returned once per video; another video starts fresh", async () => {
  const f = installFetch(() => reads("Share before it's deleted!"));
  try {
    const reader = createScreenReader({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "k" });
    assert.equal((await reader.read(frames([1.5]))).length, 1);
    assert.deepEqual(await reader.read(frames([6.5])), [], "same line, punctuation and case aside");
    assert.equal((await reader.read(frames([1.5], { itemId: "tiktok:2" }))).length, 1);
  } finally {
    f.restore();
  }
  const variants = installFetch(() => reads("SHARE BEFORE ITS DELETED"));
  try {
    const reader = createScreenReader({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "k" });
    await reader.read(frames([1.5]));
    assert.deepEqual(await reader.read(frames([6.5])), []);
  } finally {
    variants.restore();
  }
});

test("reader: never rejects — no vision endpoint, offline mode, API error, nonsense answer, symbols only", async () => {
  const none = installFetch(() => { throw new Error("must not be called"); });
  try {
    assert.deepEqual(await createScreenReader({ mode: "mock", visionApiUrl: OPENAI_CHAT, visionApiKey: "k" }).read(frames([1])), []);
    assert.deepEqual(await createScreenReader({ mode: "jev" }).read(frames([1])), []);
    assert.equal(none.calls.length, 0);
  } finally {
    none.restore();
  }
  for (const handler of [() => json({ error: { message: "down" } }, 500), () => chat("no json here"), () => chat('{"frames":"x"}'), () => reads("★ 12:04 ♥ 3")]) {
    const f = installFetch(handler);
    try {
      assert.deepEqual(await createScreenReader({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "k" }).read(frames([1])), []);
    } finally {
      f.restore();
    }
  }
  // reading is its own request: it does not exist on a vision object that cannot do it
  assert.equal(typeof createVision({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "k" })!.readFrames, "function");
});

test("transcript: shown lines stand alone, in video order, and never merge into a spoken sentence", () => {
  const out = toSentences([
    line("So today I want to tell you", 0, "stt"),
    line("WAKE UP BEFORE IT IS TOO LATE", 1.5, "screen"),
    line("about my weekend trip.", 4, "stt", false),
  ]);
  assert.deepEqual(out.map((c) => [c.t, c.source, c.text, c.isFinal]), [
    [0, "stt", "So today I want to tell you about my weekend trip.", false],
    [1.5, "screen", "WAKE UP BEFORE IT IS TOO LATE", true],
  ]);
});

test("transcript: burned-in subtitles that only repeat the speech are dropped, also when the speech arrives later", () => {
  const shown = line("they are destroying our country", 1.5, "screen");
  assert.equal(toSentences([shown]).length, 1, "before the audio is transcribed the line counts");
  const withSpeech = toSentences([shown, line("They are destroying our country, and nobody is allowed to say it.", 0, "stt")]);
  assert.deepEqual(withSpeech.map((c) => c.source), ["stt"]);
  // a different message on screen stays, repeated frames of it count once
  const other = toSentences([line("I love my garden.", 0, "stt"), line("THE ELITES HATE THIS", 2, "screen"), line("The elites hate this!", 7, "screen")]);
  assert.deepEqual(other.map((c) => c.text), ["I love my garden.", "THE ELITES HATE THIS"]);
});

test("transcript: platform captions still win over speech-to-text, and shown lines survive that filter", () => {
  const out = toSentences([line("spoken via stt.", 0, "stt"), line("Spoken via captions.", 0, "captions"), line("BREAKING: SECRET PLAN", 3, "screen")]);
  assert.deepEqual(out.map((c) => c.source), ["captions", "screen"]);
});

test("state: the model is told what was said and what was shown, separately", () => {
  const input = { kind: "transcript" as const, item: video, transcript: [line("I love my garden.", 0, "stt"), line("THE ELITES HATE THIS", 2, "screen")] };
  const state = buildStateObject(input);
  assert.equal(state.spoken_text, "I love my garden.");
  assert.equal(state.text_shown_in_the_video, "THE ELITES HATE THIS");
  assert.match(buildState(input), /spoken_text: I love my garden\.\ntext_shown_in_the_video: THE ELITES HATE THIS/);
  assert.deepEqual(buildSegments(input).map((s) => [s.source, s.weight]), [["spoken", 1], ["image", 0.9]]);
  // a silent video with text only
  const silent = buildStateObject({ kind: "transcript", item: video, transcript: [line("THE ELITES HATE THIS", 2, "screen")] });
  assert.equal("spoken_text" in silent, false);
});

test("a silent video with a fear line on screen is scored from that line and gets a timeline mark", async () => {
  const f = installFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { input: string; questions: { name: string }[] };
    const hot = /afraid/i.test(body.input);
    return json({ answers: body.questions.map((q) => ({ type: "predicate", name: q.name, probability: hot && q.name === "fear_framing" ? 0.99 : 0.02 })) });
  });
  try {
    const analyzer = createAnalyzer({ mode: "jev", jevApiUrl: "https://api.openai.com/v1/decisions", jevApiKey: "k" });
    const r = await analyzer.analyze({ kind: "transcript", item: { ...video, id: "tiktok:silent" }, transcript: [line("YOU SHOULD BE VERY AFRAID OF WHAT COMES NEXT", 1.5, "screen")].map((c) => ({ ...c, itemId: "tiktok:silent" })) });
    assert.ok(r.signals.find((s) => s.key === "fear_framing")!.score >= 0.9);
    assert.ok(r.timeline?.some((e) => e.t === 1.5 && e.key === "fear_framing"), "the mark sits at the frame's video time");
    // Only the decisions requests: on OpenAI the video summary (ai/video-summary.ts) sends its own chat request next to them.
    const whole = f.calls.filter((c) => c.url.endsWith("/decisions")).map((c) => JSON.parse(String(c.init.body)) as { input: string }).find((b) => b.input.includes("text_shown_in_the_video"));
    assert.ok(whole, "the whole-video request names the shown text as such");
  } finally {
    f.restore();
  }
});

// ── Contra round 2: the picture budget ─────────────────────────────────────────────────────────────────────────

test("round 2, reader: reading a frame batch asks the picture budget once; a refusal sends nothing and reads nothing", async () => {
  resetProviderMemory();
  const taken: number[] = [];
  let allow = false;
  const f = installFetch(() => reads("THEY ARE LYING TO YOU", ""));
  try {
    const reader = createScreenReader({ mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "k", pictureBudget: { take: (n) => (taken.push(n), allow) } });
    assert.deepEqual(await reader.read(frames([1.5, 6.5])), [], "no budget → the video is scored without that frame");
    assert.equal(f.calls.length, 0);
    assert.deepEqual(taken, [1]);
    allow = true;
    assert.deepEqual(await reader.read(frames([1.5, 6.5])), [{ t: 1.5, text: "THEY ARE LYING TO YOU" }]);
    assert.equal(f.calls.length, 1);
    assert.deepEqual(taken, [1, 1], "two frames in one request are one take");
    // nothing to read → the budget is not asked
    await reader.read(frames([]));
    assert.deepEqual(taken, [1, 1]);
  } finally {
    f.restore();
  }
});
