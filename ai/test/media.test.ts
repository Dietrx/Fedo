import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisResult, Analyzer, FeedItem, MediaRef } from "@contracts";
import { setDetectorEnabled, type Detector } from "../detector";
import { buildMediaVerdicts, createMediaChecker, framesDigest, labelFor } from "../media-check";
import { createVision, type Vision, type VisionResult } from "../vision";
import { withVision } from "../with-vision";
import { chat, installFetch } from "./fake-fetch";

const IMG = (n: number): MediaRef => ({ type: "image", url: `https://img.example/${n}.jpg` });
const item = (media: MediaRef[], extra: Partial<FeedItem> = {}): FeedItem => ({ id: "x:m", platform: "x", author: { handle: "a" }, text: "", hashtags: [], media, scrapedAt: 0, ...extra });
const FRAME = "data:image/jpeg;base64,/9j/AAAA";

const seen = (images: VisionResult["images"], synthetic = Math.max(0, ...(images ?? []).map((i) => i.synthetic))): VisionResult => ({ text: "", description: "a photo", synthetic, seen: images?.length ?? 0, images });
const fakeVision = (result: VisionResult | undefined, extra: Partial<Vision> = {}): Vision => ({ look: async () => result, ...extra });
const fakeDetector = (byUrl: Record<string, number | undefined | "throw">, frames: (number | undefined)[] = []): Detector & { calls: string[] } => {
  const calls: string[] = [];
  let f = 0;
  return {
    calls,
    async checkUrl(url) {
      calls.push(url);
      const v = byUrl[url];
      if (v === "throw") throw new Error("boom");
      return v;
    },
    async checkData() {
      calls.push("frame");
      return frames[f++];
    },
  };
};
const inner: Analyzer = { analyze: async (input) => ({ itemId: input.item.id, signals: [], source: "local", latencyMs: 0 }) satisfies AnalysisResult };

test("labels: ≥ 0.8 likely_ai, ≥ 0.5 possible_ai, else no_signs", () => {
  assert.equal(labelFor(0.95), "likely_ai");
  assert.equal(labelFor(0.8), "likely_ai");
  assert.equal(labelFor(0.79), "possible_ai");
  assert.equal(labelFor(0.5), "possible_ai");
  assert.equal(labelFor(0.49), "no_signs");
  assert.equal(labelFor(0), "no_signs");
});

test("evidence order: platform label > detector > vision > unknown; caps 0.99 (detector) and 0.9 (vision)", () => {
  const media = [IMG(0), IMG(1), IMG(2), { type: "video" as const, url: "blob:x" }];
  const vision = seen([
    { mediaIndex: 0, type: "image", synthetic: 0.6, reason: "melted fingers" },
    { mediaIndex: 1, type: "image", synthetic: 0.95, reason: "warped text" },
  ]);
  const detector = new Map([[0, 1], [2, 0.2]]);
  const v = buildMediaVerdicts(item(media), { vision, detector })!;
  assert.deepEqual(v.map((x) => [x.provider, x.label, x.aiScore]), [
    ["detector", "likely_ai", 0.99], // detector wins over vision for picture 0, and never says 1
    ["vision", "likely_ai", 0.9], // only vision looked at picture 1, capped
    ["detector", "no_signs", 0.2],
    ["vision", "unknown", 0], // nobody looked at the video
  ]);
  assert.equal(v[1]!.reason, "warped text");
  assert.equal(v[2]!.reason, undefined, "no reason for no_signs");

  const labelled = buildMediaVerdicts(item(media, { labels: { aiGenerated: true } }), { vision, detector })!;
  assert.ok(labelled.every((x) => x.provider === "platform-label" && x.label === "likely_ai" && x.aiScore === 1));
  assert.equal(buildMediaVerdicts(item([]), { vision }), undefined, "no media → no field");
});

test("withVision: result.media per picture, synthetic_media signal unchanged, detector wins", async () => {
  const vision = fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.3 }, { mediaIndex: 1, type: "image", synthetic: 0.7, reason: "plastic skin" }], 0.7), {
    detector: fakeDetector({ "https://img.example/0.jpg": 0.92, "https://img.example/1.jpg": undefined }),
  });
  const r = await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(0), IMG(1)]) });
  assert.equal(r.signals.find((s) => s.key === "synthetic_media")?.score, 0.7, "post-level signal is still the vision score");
  assert.deepEqual(r.media?.map((m) => [m.mediaIndex, m.provider, m.label]), [
    [0, "detector", "likely_ai"],
    [1, "vision", "possible_ai"], // detector had no answer for picture 1 → vision
  ]);
  assert.equal(r.source, "combined");
});

test("withVision: detector failure falls back to vision; platform label skips the detector entirely", async () => {
  const det = fakeDetector({ "https://img.example/0.jpg": "throw" });
  const vision = fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.6 }]), { detector: det });
  const r = await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(0)]) });
  assert.equal(det.calls.length, 1);
  assert.deepEqual(r.media?.map((m) => [m.provider, m.label]), [["vision", "possible_ai"]]);

  const det2 = fakeDetector({});
  const labelled = await withVision(inner, fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.1 }]), { detector: det2 })).analyze({ kind: "post", item: item([IMG(0)], { labels: { aiGenerated: true } }) });
  assert.equal(labelled.media?.[0]?.provider, "platform-label");
  assert.equal(det2.calls.length, 0, "no detector quota spent on labelled items");
});

test("withVision: vision without an answer → media 'unknown' (honest), or detector-only when it answered", async () => {
  const none = await withVision(inner, fakeVision(undefined)).analyze({ kind: "post", item: item([IMG(0)]) });
  assert.deepEqual(none.media?.map((m) => m.label), ["unknown"]);
  const detOnly = await withVision(inner, fakeVision(undefined, { detector: fakeDetector({ "https://img.example/0.jpg": 0.55 }) })).analyze({ kind: "post", item: item([IMG(0)]) });
  assert.deepEqual(detOnly.media?.map((m) => [m.provider, m.label]), [["detector", "possible_ai"]]);
  const textOnly = await withVision(inner, fakeVision(undefined)).analyze({ kind: "post", item: item([]) });
  assert.equal(textOnly.media, undefined, "no media → result untouched");
});

test("withVision without vision (offline mode): only the platform label, no change otherwise", async () => {
  const plain = await withVision(inner, undefined).analyze({ kind: "post", item: item([IMG(0)]) });
  assert.deepEqual(plain, { itemId: "x:m", signals: [], source: "local", latencyMs: 0 });
  const labelled = await withVision(inner, undefined).analyze({ kind: "post", item: item([IMG(0)], { labels: { aiGenerated: true } }) });
  assert.equal(labelled.media?.[0]?.provider, "platform-label");
});

test("vision.ts: per-image scores from the model, mapped to media indexes, capped at 0.9", async () => {
  const content = JSON.stringify({ text: "", description: "two photos", synthetic: 0.97, synthetic_reason: "six fingers", images: [{ synthetic: 0.2, reason: "" }, { synthetic: 0.97, reason: "six fingers" }] });
  const f = installFetch(() => chat(content));
  try {
    const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
    // media[0] is a blob: video without poster (not fetchable) → indexes must still line up
    const r = await vision.look(item([{ type: "video", url: "blob:abc" }, IMG(1), IMG(2)]));
    assert.equal(r?.synthetic, 0.9, "post-level score capped as before");
    assert.deepEqual(r?.images?.map((i) => [i.mediaIndex, i.synthetic, i.reason]), [
      [1, 0.2, undefined],
      [2, 0.9, "six fingers"],
    ]);
    const body = JSON.parse(String(f.calls[0]!.init.body));
    assert.match(body.messages[0].content[0].text, /"images"/);
  } finally {
    f.restore();
  }
});

test("vision.ts: several pictures, no per-image list → attributable only when nothing shows signs", async () => {
  for (const [synthetic, expected] of [[0.2, 2], [0.8, 0]] as const) {
    const f = installFetch(() => chat(JSON.stringify({ text: "", description: "x", synthetic })));
    try {
      const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
      const r = await vision.look(item([IMG(10 + expected), IMG(20 + expected)]));
      assert.equal(r?.synthetic, synthetic);
      assert.equal(r?.images?.length, expected);
    } finally {
      f.restore();
    }
  }
});

test("checkItem: platform label without any network; otherwise detector + vision", async () => {
  const f = installFetch(() => { throw new Error("no network expected"); });
  try {
    const checker = createMediaChecker({ mode: "mock" });
    assert.deepEqual((await checker.checkItem(item([IMG(0)], { labels: { aiGenerated: true } }))).map((v) => v.provider), ["platform-label"]);
    assert.deepEqual((await checker.checkItem(item([IMG(0)]))).map((v) => v.label), ["unknown"], "no keys → unknown, not a guess");
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
  const checker = createMediaChecker({ mode: "jev" }, { vision: fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.6 }])), detector: fakeDetector({ "https://img.example/0.jpg": undefined }) });
  assert.deepEqual((await checker.checkItem(item([IMG(0)]))).map((v) => [v.provider, v.label]), [["vision", "possible_ai"]]);
});

test("checkFrames: detector takes the max over (at most 2) frames, wins, and vision is then not called", async () => {
  const det = fakeDetector({}, [0.1, 0.86, 0.3]);
  let visionCalls = 0;
  const checker = createMediaChecker({ mode: "jev" }, { detector: det, vision: fakeVision(undefined, { lookFrames: async () => (visionCalls++, { synthetic: 0.2 }) }) });
  const v = await checker.checkFrames({ itemId: "x:m", mediaIndex: 0, frames: [FRAME, FRAME, FRAME, FRAME], t: [1, 2, 3, 4] });
  assert.deepEqual([v.provider, v.label, v.aiScore, v.type], ["detector", "likely_ai", 0.86, "video"]);
  assert.equal(det.calls.length, 2, "max 2 detector calls per video");
  assert.equal(visionCalls, 0, "no vision call when the detector answered");
});

test("checkFrames: identical batches for the same video are coalesced (one check)", async () => {
  const det = fakeDetector({}, [0.4, 0.2, 0.9, 0.9]);
  const checker = createMediaChecker({ mode: "jev" }, { detector: det });
  const batch = { itemId: "tiktok:v1", mediaIndex: 0, frames: [FRAME, FRAME, FRAME, FRAME], t: [1, 2, 3, 4] };
  const [a, b] = await Promise.all([checker.checkFrames(batch), checker.checkFrames({ ...batch })]);
  const c = await checker.checkFrames(batch);
  assert.deepEqual([a.aiScore, b.aiScore, c.aiScore], [0.4, 0.4, 0.4]);
  assert.equal(det.calls.length, 2);
});

test("checkFrames: detector failure → vision frames (capped 0.9); label wins over both; no frames → unknown", async () => {
  const det = fakeDetector({}, [undefined, undefined]);
  const vision = fakeVision(undefined, { lookFrames: async () => ({ synthetic: 0.99, reason: "face morphs between frames" }) });
  const checker = createMediaChecker({ mode: "jev" }, { detector: det, vision });
  const v = await checker.checkFrames({ itemId: "x:m", mediaIndex: 0, frames: [FRAME, FRAME], t: [1, 2] });
  assert.deepEqual([v.provider, v.label, v.aiScore, v.reason], ["vision", "likely_ai", 0.9, "face morphs between frames"]);

  const tiktok = item([{ type: "video", url: "blob:v" }], { labels: { aiGenerated: true } });
  const labelled = await checker.checkFrames({ itemId: "x:m", mediaIndex: 0, frames: [FRAME], t: [1] }, tiktok);
  assert.equal(labelled.provider, "platform-label");

  const empty = await checker.checkFrames({ itemId: "x:other", mediaIndex: 0, frames: ["https://not-a-frame.example/x.jpg"], t: [1] });
  assert.equal(empty.label, "unknown");
});

test("checkFrames resolves within its budget even when detector and vision hang", async () => {
  const never = () => new Promise<never>(() => {});
  const checker = createMediaChecker({ mode: "jev" }, { budgetMs: 120, detector: { checkUrl: never, checkData: never }, vision: fakeVision(undefined, { lookFrames: never }) });
  const t0 = Date.now();
  const v = await checker.checkFrames({ itemId: "x:m", mediaIndex: 2, frames: [FRAME, FRAME, FRAME, FRAME, FRAME], t: [1, 2, 3, 4, 5] });
  assert.equal(v.label, "unknown");
  assert.equal(v.mediaIndex, 2);
  assert.ok(Date.now() - t0 < 500);
});

test("vision cache: the same photo in another post gets THAT post's media index and type (no inherited verdict)", async () => {
  const f = installFetch(() => chat(JSON.stringify({ text: "", description: "x", synthetic: 0.85, synthetic_reason: "warped hands" })));
  try {
    const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
    const alone = await vision.look(item([IMG(7)]));
    assert.deepEqual(alone?.images?.map((i) => [i.mediaIndex, i.type]), [[0, "image"]]);
    // Same URL, now after a posterless video: cached answer, but mapped to index 1.
    const second = item([{ type: "video", url: "blob:v" }, IMG(7)]);
    const again = await vision.look(second);
    assert.equal(f.calls.length, 1, "served from cache");
    assert.deepEqual(again?.images?.map((i) => [i.mediaIndex, i.type]), [[1, "image"]]);
    const verdicts = buildMediaVerdicts(second, { vision: again })!;
    assert.deepEqual(verdicts.map((v) => [v.mediaIndex, v.type, v.label]), [[0, "video", "unknown"], [1, "image", "likely_ai"]]);
    // …and as a video poster it is reported as the video.
    const poster = await vision.look(item([{ type: "video", url: "blob:v2", posterUrl: "https://img.example/7.jpg" }]));
    assert.deepEqual(poster?.images?.map((i) => [i.mediaIndex, i.type]), [[0, "video"]]);
  } finally {
    f.restore();
  }
});

test("vision frames: an answer without a usable score is no answer → unknown, never no_signs", async () => {
  for (const content of ["{}", '{"synthetic":"high"}', '{"synthetic":null,"synthetic_reason":"x"}']) {
    const f = installFetch(() => chat(content));
    try {
      const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
      assert.equal(await vision.lookFrames!([FRAME]), undefined, content);
      const v = await createMediaChecker({ mode: "jev" }, { vision }).checkFrames({ itemId: "x:f", mediaIndex: 0, frames: [FRAME], t: [0] });
      assert.equal(v.label, "unknown", content);
    } finally {
      f.restore();
    }
  }
});

test("withVision timing: OCR re-analysis starts as soon as vision answers; a hanging detector never extends the deadline", async () => {
  const starts: number[] = [];
  const recording: Analyzer = { analyze: async (input) => (starts.push(Date.now()), { itemId: input.item.id, signals: [], source: "local", latencyMs: 0 }) };
  const never = () => new Promise<never>(() => {});
  const ocr: VisionResult = { text: "Breaking: the bridge was closed after the storm last night", description: "a sign", synthetic: 0.6, seen: 1, images: [{ mediaIndex: 0, type: "image", synthetic: 0.6 }] };
  const vision = fakeVision(undefined, { look: async () => (await new Promise((r) => setTimeout(r, 20)), ocr), detector: { checkUrl: never, checkData: never } });
  // Image-only post (no text): waits for vision, then answers at the deadline at the latest.
  const t0 = Date.now();
  const r = await withVision(recording, vision, { waitMs: 300 }).analyze({ kind: "post", item: item([IMG(0)]) });
  const total = Date.now() - t0;
  assert.equal(starts.length, 2, "blind + OCR pass");
  assert.ok(starts[1]! - t0 < 150, `OCR pass started after ${starts[1]! - t0} ms`);
  assert.ok(total < 600, `result after ${total} ms`);
  assert.equal(r.media?.[0]?.provider, "vision", "detector had no answer by the deadline");

  // Vision slower than the wait on an image-only post: the post waits for vision (existing behaviour), the
  // detector adds nothing on top.
  const slow = fakeVision(undefined, { look: async () => (await new Promise((res) => setTimeout(res, 400)), ocr), detector: { checkUrl: never, checkData: never } });
  const t1 = Date.now();
  await withVision(recording, slow, { waitMs: 200 }).analyze({ kind: "post", item: item([IMG(0)]) });
  const took = Date.now() - t1;
  assert.ok(took >= 380 && took < 700, `took ${took} ms`);
});

test("detector is skipped for clean vision verdicts (< 0.3) and when switched off; asked at ≥ 0.3", async () => {
  const run = async (score: number) => {
    const det = fakeDetector({ "https://img.example/0.jpg": 0.9 });
    await withVision(inner, fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: score }]), { detector: det })).analyze({ kind: "post", item: item([IMG(0)]) });
    return det.calls.length;
  };
  assert.equal(await run(0.1), 0);
  assert.equal(await run(0.29), 0);
  assert.equal(await run(0.3), 1);
  setDetectorEnabled(false);
  try {
    assert.equal(await run(0.9), 0, "feature switched off → no paid call");
  } finally {
    setDetectorEnabled(true);
  }
  // checkItem follows the same rule.
  const det = fakeDetector({ "https://img.example/0.jpg": 0.9 });
  const v = await createMediaChecker({ mode: "jev" }, { vision: fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.1 }])), detector: det }).checkItem(item([IMG(0)]));
  assert.equal(det.calls.length, 0);
  assert.equal(v[0]?.provider, "vision");
});

test("A: one absolute cap per call — 8 s image-only (here 300 ms), 4 s with text (here 200 ms), best result at the cap", async () => {
  const never = () => new Promise<never>(() => {});
  const ocr: VisionResult = { text: "Breaking: the bridge was closed after the storm last night", description: "a sign", synthetic: 0.6, seen: 1, images: [{ mediaIndex: 0, type: "image", synthetic: 0.6 }] };
  let calls = 0;
  // First call (blind) answers at once, the OCR re-analysis never finishes.
  const stuckSecondPass: Analyzer = { analyze: (input) => (calls++ === 0 ? Promise.resolve({ itemId: input.item.id, signals: [], source: "local", latencyMs: 0, coverage: "insufficient" }) : never()) };

  // Image-only post, vision never answers → blind result at the cap, media honestly "unknown".
  let t0 = Date.now();
  const hung = await withVision(inner, fakeVision(undefined, { look: never }), { waitMs: 100, imageOnlyCapMs: 300 }).analyze({ kind: "post", item: item([IMG(0)]) });
  let ms = Date.now() - t0;
  assert.ok(ms >= 280 && ms < 600, `vision hang: ${ms} ms`);
  assert.deepEqual(hung.media?.map((m) => m.label), ["unknown"]);

  // Image-only post, vision answers, OCR re-analysis overruns → blind result at the cap, coverage NOT "full".
  t0 = Date.now();
  const r = await withVision(stuckSecondPass, fakeVision(ocr), { waitMs: 100, imageOnlyCapMs: 300 }).analyze({ kind: "post", item: item([IMG(0)]) });
  ms = Date.now() - t0;
  assert.ok(ms >= 280 && ms < 600, `OCR overrun: ${ms} ms`);
  assert.equal(r.coverage, "insufficient");
  assert.deepEqual(r.media?.map((m) => [m.provider, m.label]), [["vision", "possible_ai"]]);

  // Post with text: the cap is the short one.
  calls = 0;
  t0 = Date.now();
  await withVision(stuckSecondPass, fakeVision(ocr), { waitMs: 200, imageOnlyCapMs: 5_000 }).analyze({ kind: "post", item: item([IMG(0)], { text: "Look at what happened in our town this morning, unbelievable" }) });
  ms = Date.now() - t0;
  assert.ok(ms >= 180 && ms < 500, `text post: ${ms} ms`);
});

test("B: scores outside [0, 1] are invalid (validated before the 0.9 cap) → no answer / unknown", async () => {
  for (const content of ['{"synthetic":2}', '{"synthetic":-1}', '{"synthetic":1e9,"synthetic_reason":"x"}']) {
    const f = installFetch(() => chat(content));
    try {
      const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
      assert.equal(await vision.lookFrames!([FRAME]), undefined, content);
    } finally {
      f.restore();
    }
  }
  // Per-image list with an invalid entry is not used; an invalid post-level score is not used either.
  const f = installFetch(() => chat(JSON.stringify({ text: "", description: "x", synthetic: 1.5, images: [{ synthetic: 2 }, { synthetic: 0.7 }] })));
  try {
    const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
    const r = await vision.look(item([IMG(31), IMG(32)]));
    assert.deepEqual(r?.images, [], "nothing attributable → both pictures unknown");
    assert.equal(r?.synthetic, 0);
    const one = installFetch(() => chat(JSON.stringify({ text: "", description: "x", synthetic: -0.2, images: [{ synthetic: -0.2 }] })));
    try {
      const r1 = await vision.look(item([IMG(33)]));
      assert.deepEqual(r1?.images, []);
      assert.deepEqual(buildMediaVerdicts(item([IMG(33)]), { vision: r1 })!.map((v) => v.label), ["unknown"]);
    } finally {
      one.restore();
    }
  } finally {
    f.restore();
  }
});

test("C: frame cache keyed by a digest of the frames — a new batch of the same video is checked again", async () => {
  const A = ["data:image/jpeg;base64,/9j/" + "A".repeat(200) + "1", "data:image/jpeg;base64,/9j/" + "A".repeat(200) + "2"];
  const B = ["data:image/jpeg;base64,/9j/" + "A".repeat(200) + "3", "data:image/jpeg;base64,/9j/" + "A".repeat(200) + "4"];
  assert.notEqual(framesDigest(A), framesDigest(B));
  assert.equal(framesDigest(A), framesDigest([...A]));
  const det = fakeDetector({}, [0.2, 0.1, 0.9, 0.95]);
  const checker = createMediaChecker({ mode: "jev" }, { detector: det });
  const a = await checker.checkFrames({ itemId: "tiktok:v9", mediaIndex: 0, frames: A, t: [1, 2] });
  const a2 = await checker.checkFrames({ itemId: "tiktok:v9", mediaIndex: 0, frames: [...A], t: [1, 2] });
  const b = await checker.checkFrames({ itemId: "tiktok:v9", mediaIndex: 0, frames: B, t: [5, 6] });
  assert.deepEqual([a.aiScore, a2.aiScore, b.aiScore], [0.2, 0.2, 0.95]);
  assert.equal(det.calls.length, 4, "same batch once (2 calls), new batch again (2 calls)");
});

test("D: checkItem never starts detector calls that cannot answer within the remaining budget", async () => {
  const slowVision = fakeVision(undefined, { look: async () => (await new Promise((r) => setTimeout(r, 180)), seen([{ mediaIndex: 0, type: "image", synthetic: 0.7 }])) });
  const det = fakeDetector({ "https://img.example/0.jpg": 0.9 });
  const v = await createMediaChecker({ mode: "jev" }, { budgetMs: 200, vision: slowVision, detector: det }).checkItem(item([IMG(0)]));
  assert.equal(det.calls.length, 0, "20 ms left < minimum window → no paid call");
  assert.deepEqual(v.map((x) => [x.provider, x.label]), [["vision", "possible_ai"]]);
  // With enough budget left, the same picture does go to the detector.
  const det2 = fakeDetector({ "https://img.example/0.jpg": 0.9 });
  const v2 = await createMediaChecker({ mode: "jev" }, { budgetMs: 2_000, vision: slowVision, detector: det2 }).checkItem(item([IMG(0)]));
  assert.equal(det2.calls.length, 1);
  assert.equal(v2[0]?.provider, "detector");
});
