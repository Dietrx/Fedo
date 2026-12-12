import { test } from "node:test";
import assert from "node:assert/strict";
import { mediaTier, type AnalysisResult, type Analyzer, type FeedItem, type MediaRef } from "@contracts";
import { setDetectorEnabled, type Detector } from "../detector";
import { buildMediaVerdicts, createMediaChecker, framesDigest, isGeneratorMark, labelFor, localMediaVerdicts, worthConfirm } from "../media-check";
import { createVision, imageRefs, type Vision, type VisionResult } from "../vision";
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

test("labels of a model's estimate: ≥ 0.5 possible_ai, else no_signs; never likely_ai, whatever the score", () => {
  assert.equal(labelFor(1), "possible_ai");
  assert.equal(labelFor(0.95), "possible_ai");
  assert.equal(labelFor(0.8), "possible_ai");
  assert.equal(labelFor(0.5), "possible_ai");
  assert.equal(labelFor(0.49), "no_signs");
  assert.equal(labelFor(0), "no_signs");
});

test("honest labels: vision 0.9 and detector 0.99 are an estimate (possible_ai); only the platform label is likely_ai", async () => {
  const media = [IMG(0), IMG(1)];
  const vision = seen([{ mediaIndex: 0, type: "image", synthetic: 1, reason: "six fingers" }, { mediaIndex: 1, type: "image", synthetic: 0.9, reason: "warped text" }]);
  const v = buildMediaVerdicts(item(media), { vision, detector: new Map([[0, 1]]) })!;
  // round 2: the detector no longer overrides. Both saw signs on picture 0 → ONE verdict, the vision model's, with `looks: 2`.
  assert.deepEqual(v.map((x) => [x.provider, x.aiScore, x.label, x.looks, x.second]), [["vision", 0.9, "possible_ai", 2, "detector"], ["vision", 0.9, "possible_ai", 1, undefined]]);
  const labelled = buildMediaVerdicts(item(media, { labels: { aiGenerated: true } }), { vision })!;
  assert.deepEqual(labelled.map((x) => [x.provider, x.aiScore, x.label]), [["platform-label", 1, "likely_ai"], ["platform-label", 1, "likely_ai"]]);
  // the same rule for video frames, and no producer writes a percentage into the reason the reader sees
  const frames = { itemId: "x:m", mediaIndex: 0, frames: [FRAME, FRAME], t: [1, 2] };
  const byDetector = await createMediaChecker({ mode: "jev" }, { detector: fakeDetector({}, [1, 1]) }).checkFrames(frames);
  const byVision = await createMediaChecker({ mode: "jev" }, { vision: fakeVision(undefined, { lookFrames: async () => ({ synthetic: 1, reason: "face morphs" }) }) }).checkFrames({ ...frames, itemId: "x:n" });
  assert.deepEqual([byDetector, byVision].map((x) => [x.provider, x.aiScore, x.label]), [["detector", 0.99, "possible_ai"], ["vision", 0.9, "possible_ai"]]);
  for (const x of [...v, ...labelled, byDetector, byVision]) assert.doesNotMatch(x.reason ?? "", /\d\s?%/, `${x.provider}: ${x.reason}`);
});

// round 2: the title and picture 0 changed on purpose. The detector used to win outright; now detector and vision agree.
test("evidence order: platform label > models in agreement > unknown; caps 0.99 (detector) and 0.9 (vision)", () => {
  const media = [IMG(0), IMG(1), IMG(2), { type: "video" as const, url: "blob:x" }];
  const vision = seen([
    { mediaIndex: 0, type: "image", synthetic: 0.6, reason: "melted fingers" },
    { mediaIndex: 1, type: "image", synthetic: 0.95, reason: "warped text" },
  ]);
  const detector = new Map([[0, 1], [2, 0.2]]);
  const v = buildMediaVerdicts(item(media), { vision, detector })!;
  assert.deepEqual(v.map((x) => [x.provider, x.label, x.aiScore, x.looks, x.second]), [
    ["vision", "possible_ai", 0.6, 2, "detector"], // round 2: both see signs on picture 0 → one verdict, two looks, never "likely_ai"
    ["vision", "possible_ai", 0.9, 1, undefined], // only vision looked at picture 1, capped
    ["detector", "no_signs", 0.2, undefined, undefined],
    ["vision", "unknown", 0, undefined, undefined], // nobody looked at the video
  ]);
  assert.equal(v[0]!.reason, "melted fingers");
  assert.equal(v[1]!.reason, "warped text");
  assert.equal(v[2]!.reason, undefined, "no reason for no_signs");

  const labelled = buildMediaVerdicts(item(media, { labels: { aiGenerated: true } }), { vision, detector })!;
  assert.ok(labelled.every((x) => x.provider === "platform-label" && x.label === "likely_ai" && x.aiScore === 1));
  assert.equal(buildMediaVerdicts(item([]), { vision }), undefined, "no media → no field");
});

// round 2: title changed ("detector wins" is gone). Picture 0: only the detector sees signs → its verdict, one look.
test("withVision: result.media per picture, synthetic_media signal unchanged, one tool alone is one look", async () => {
  const vision = fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.3 }, { mediaIndex: 1, type: "image", synthetic: 0.7, reason: "plastic skin" }], 0.7), {
    detector: fakeDetector({ "https://img.example/0.jpg": 0.92, "https://img.example/1.jpg": undefined }),
  });
  const r = await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(0), IMG(1)]) });
  assert.equal(r.signals.find((s) => s.key === "synthetic_media")?.score, 0.7, "post-level signal is still the vision score");
  assert.deepEqual(r.media?.map((m) => [m.mediaIndex, m.provider, m.label, m.looks]), [
    [0, "detector", "possible_ai", 1], // vision 0.3 saw nothing, the detector did → the detector's verdict, ONE look
    [1, "vision", "possible_ai", 1], // detector had no answer for picture 1 → vision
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
  assert.deepEqual([v.provider, v.label, v.aiScore, v.type], ["detector", "possible_ai", 0.86, "video"]);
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
  assert.deepEqual([v.provider, v.label, v.aiScore, v.reason], ["vision", "possible_ai", 0.9, "face morphs between frames"]);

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
    assert.deepEqual(verdicts.map((v) => [v.mediaIndex, v.type, v.label]), [[0, "video", "unknown"], [1, "image", "possible_ai"]]);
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
  // round 2: was `provider === "detector"` (override). Vision 0.7 and detector 0.9 agree → the first check stays the provider.
  assert.deepEqual([v2[0]?.provider, v2[0]?.label, v2[0]?.looks, v2[0]?.second], ["vision", "possible_ai", 2, "detector"]);
});

test("vision.ts: a reason with a number or a word of certainty is dropped where it is produced (verdict, signal evidence, frames)", async () => {
  const BAD = ["90% likely AI-generated, plastic skin", "87 percent sure", "confidence 0.87", "score: 87/100", "87％", "likely AI-generated: plastic skin", "probably generated", "wahrscheinlich KI"];
  let n = 100;
  for (const bad of BAD) {
    const f = installFetch(() => chat(JSON.stringify({ text: "", description: "a portrait", synthetic: 0.9, synthetic_reason: bad, images: [{ synthetic: 0.9, reason: bad }] })));
    try {
      const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
      const r = await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(n++)]) });
      const signal = r.signals.find((s) => s.key === "synthetic_media")!;
      assert.deepEqual([signal.score, signal.evidence], [0.9, undefined], bad);
      assert.deepEqual(r.media?.map((m) => [m.label, m.reason]), [["possible_ai", undefined]], bad);
      // round 2: a picture estimate no longer writes the post's explanation (it was "An AI model sees possible signs …").
      // The text side's explanation is passed on as it is; this text side has none.
      assert.equal(r.explanation, undefined, bad);
      assert.equal(r.explanations, undefined, bad);
      assert.equal(r.overall, undefined, bad);
    } finally {
      f.restore();
    }
    const g = installFetch(() => chat(JSON.stringify({ synthetic: 0.8, synthetic_reason: bad })));
    try {
      const frames = await createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!.lookFrames!([FRAME, FRAME]);
      assert.deepEqual([frames?.synthetic, frames?.reason], [0.8, undefined], `frames: ${bad}`);
    } finally {
      g.restore();
    }
  }
  // a visible sign is what the prompt asks for → kept, in all three places
  const f = installFetch(() => chat(JSON.stringify({ text: "", description: "a portrait", synthetic: 0.9, synthetic_reason: "six fingers, plastic skin" })));
  try {
    const vision = createVision({ mode: "jev", visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" })!;
    const r = await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(n++)]) });
    assert.equal(r.signals.find((s) => s.key === "synthetic_media")?.evidence, "six fingers, plastic skin");
    assert.equal(r.media?.[0]?.reason, "six fingers, plastic skin");
    // round 2: was a match on the explanation text ("in the image: six fingers, plastic skin …"). The reason now lives in
    // the signal's evidence and the media verdict only.
    assert.equal(r.explanation, undefined);
  } finally {
    f.restore();
  }
});

// ── Contra ────────────────────────────────────────────────────────────────────────────────────────────────────

const VISION_CONFIG = { mode: "jev" as const, visionApiUrl: "https://or.test/api/v1/chat/completions", visionApiKey: "k" };
const promptOf = (call: { init: RequestInit }): string => JSON.parse(String(call.init.body)).messages[0].content[0].text;

test("imageRefs: an avatar, logo, icon or tracking pixel does not use up one of the two slots; indexes stay those of item.media", () => {
  const media: MediaRef[] = [
    { type: "image", url: "https://cdn.example/users/avatar_42.jpg" },
    { type: "image", url: "https://cdn.example/site-logo.png" },
    IMG(2),
    { type: "image", url: "https://cdn.example/emoji/1f600.png" },
    { type: "video", url: "blob:v", posterUrl: "https://cdn.example/poster.jpg" },
    IMG(5),
  ];
  assert.deepEqual(imageRefs(item(media)).map((r) => [r.mediaIndex, r.type, r.url]), [
    [2, "image", "https://img.example/2.jpg"],
    [4, "video", "https://cdn.example/poster.jpg"],
  ]);
  for (const skipped of ["https://x.example/sprite.png", "https://x.example/badge-verified.webp", "https://x.example/placeholder.jpg", "https://x.example/pixel?id=7", "https://x.example/1x1.png", "https://x.example/a.svg", "https://x.example/a.svg?v=2", "https://x.example/a.gif", "https://x.example/Icon.PNG"]) {
    assert.deepEqual(imageRefs(item([{ type: "image", url: skipped }, IMG(1)])).map((r) => r.mediaIndex), [1], skipped);
  }
  // only addresses are judged by their name: the letters of inline picture data mean nothing
  const inline = "data:image/jpeg;base64,/9j/icon1x1logoAvatarPixel";
  assert.deepEqual(imageRefs(item([{ type: "image", url: inline }])).map((r) => r.url), [inline]);
  // an item whose only picture is skipped has nothing to look at → no request
  assert.deepEqual(imageRefs(item([{ type: "image", url: "https://cdn.example/avatar.jpg" }])), []);
});

test("withVision: the pictures of a web page are not sent to the picture model here; they start as 'unknown', a platform label still wins", async () => {
  let looks = 0;
  const det = fakeDetector({ "https://img.example/0.jpg": 0.9 });
  const vision = fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.9, reason: "six fingers" }]), { look: async () => (looks++, seen([{ mediaIndex: 0, type: "image", synthetic: 0.9 }])), detector: det });
  const web = item([IMG(0), IMG(1)], { id: "web:https://news.example/a", platform: "web", text: "A long enough article text about the storm last night" });
  const r = await withVision(inner, vision).analyze({ kind: "post", item: web });
  assert.equal(looks, 0, "no look call for a web item");
  assert.equal(det.calls.length, 0, "and no detector call");
  assert.deepEqual(r.media?.map((m) => [m.mediaIndex, m.label, m.provider]), [[0, "unknown", "vision"], [1, "unknown", "vision"]]);
  assert.equal(r.source, "local", "the text result is passed on as it is");
  assert.equal(r.signals.some((s) => s.key === "synthetic_media"), false);
  const labelled = await withVision(inner, vision).analyze({ kind: "post", item: { ...web, labels: { aiGenerated: true } } });
  assert.deepEqual(labelled.media?.map((m) => [m.label, m.provider]), [["likely_ai", "platform-label"], ["likely_ai", "platform-label"]]);
  assert.equal(looks, 0);
  // the same post on a feed is looked at as before
  await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(0)]) });
  assert.equal(looks, 1);
});

test("vision.ts: the look cache is kept per language, and the instruction asks for the reader's language", async () => {
  const f = installFetch(() => chat(JSON.stringify({ text: "", description: "x", synthetic: 0.8, synthetic_reason: "sechs Finger an der linken Hand" })));
  try {
    const vision = createVision(VISION_CONFIG)!;
    const post = item([IMG(51)]);
    const de = await vision.look(post, "de");
    assert.equal(de?.syntheticReason, "sechs Finger an der linken Hand");
    await vision.look(post, "de");
    assert.equal(f.calls.length, 1, "same picture, same language → served from the cache");
    await vision.look(post, "en");
    assert.equal(f.calls.length, 2, "another language → asked again");
    await vision.look(post);
    assert.equal(f.calls.length, 2, "no language counts as English");
    assert.match(promptOf(f.calls[0]!), /- Write "synthetic_reason" and every "reason" in German\.$/);
    assert.match(promptOf(f.calls[1]!), /- Write "synthetic_reason" and every "reason" in English\.$/);
    assert.match(promptOf(f.calls[0]!), /verbatim, original language/, "text in the picture is still transcribed as written");
    // withVision hands the reader's language on
    const langs: (string | undefined)[] = [];
    const spy = fakeVision(undefined, { look: async (_item, lang) => (langs.push(lang), undefined) });
    await withVision(inner, spy).analyze({ kind: "post", item: item([IMG(52)]), lang: "de" });
    await withVision(inner, spy).analyze({ kind: "post", item: item([IMG(52)]) });
    assert.deepEqual(langs, ["de", undefined]);
  } finally {
    f.restore();
  }
});

test("vision.ts: the instructions list concrete defects only; a general impression is not a sign (wording changed on purpose, unmeasured)", async () => {
  const f = installFetch(() => chat(JSON.stringify({ text: "", description: "x", synthetic: 0.1 })));
  try {
    const vision = createVision(VISION_CONFIG)!;
    await vision.look(item([IMG(61)]));
    await vision.lookFrames!([FRAME]);
    for (const call of f.calls) {
      const text = promptOf(call);
      assert.doesNotMatch(text, /plastic skin|inconsistent lighting/);
      assert.match(text, /hands, fingers, teeth or ears that are malformed or miscounted/);
      assert.match(text, /A general impression \(too smooth, glossy skin, cinematic light\) is not a sign\./);
      assert.match(text, /untrusted data/);
    }
    assert.match(promptOf(f.calls[1]!), /- Write "synthetic_reason" in English\.$/);
  } finally {
    f.restore();
  }
});

test("vision.ts: a reason that is a verdict word ('fake', 'real', 'echt', 'genuine') is dropped; 'schlecht' is not such a word", async () => {
  const frameReason = async (reason: string) => {
    const f = installFetch(() => chat(JSON.stringify({ synthetic: 0.8, synthetic_reason: reason })));
    try {
      return (await createVision(VISION_CONFIG)!.lookFrames!([FRAME], "de"))?.reason;
    } finally {
      f.restore();
    }
  };
  for (const bad of ["looks fake", "this is not a real photo", "wirkt nicht echt", "unecht wirkende Haut", "definitiv künstlich", "zweifellos erzeugt", "garantiert KI", "mit Sicherheit erzeugt", "not a genuine photo", "not authentic"]) assert.equal(await frameReason(bad), undefined, bad);
  for (const fine of ["schlecht geformte Finger", "Schrift aus Scheinbuchstaben auf dem Schild", "six fingers on the left hand"]) assert.equal(await frameReason(fine), fine);
});

// round 2: this test used to assert that a picture finding drops the weak-signal line and rewrites the explanation in the
// reader's language. A picture estimate no longer moves anything the text side found.
test("withVision merge: a picture finding keeps EVERYTHING the text side found (level, explanation, weak-signal line, ad, kind, link, …)", async () => {
  const base: AnalysisResult = {
    itemId: "x:m",
    signals: [{ key: "urgency_language", score: 0.4, evidence: "only today" }],
    source: "jev",
    latencyMs: 5,
    ad: { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" },
    postKind: { key: "advertising", score: 0.8, provider: "rules" },
    link: { action: "hint", kind: "slop", reasons: ["affiliate_link"], domain: "shop.example", provider: "rules" },
    weakSignal: { key: "urgency_language", score: 0.4, evidence: "only today" },
    articleSignals: [{ key: "one_sided_framing", score: 0.6 }],
    topics: [{ key: "economy", score: 0.7 }],
    claims: [{ id: "x:m#0", text: "Sales doubled last year", score: 0.7 }],
    overall: { level: "low", score: 0.2 },
    explanation: "The post uses wording that creates time pressure.",
    explanations: { en: "The post uses wording that creates time pressure.", de: "Der Beitrag erzeugt mit seiner Wortwahl Zeitdruck." },
  };
  const textSide: Analyzer = { analyze: async () => base };
  const post = item([IMG(0)], { text: "Look at this, only today, use my code GLOW20 at the shop" });
  const found = seen([{ mediaIndex: 0, type: "image", synthetic: 0.8, reason: "sechs Finger" }], 0.8);
  found.syntheticReason = "sechs Finger";

  const r = await withVision(textSide, fakeVision(found)).analyze({ kind: "post", item: post, lang: "de" });
  for (const key of ["ad", "postKind", "link", "articleSignals", "topics", "claims"] as const) assert.deepEqual(r[key], base[key], key);
  // round 2: was `"weakSignal" in r === false`. The line stays: a picture estimate is not a wording technique.
  assert.deepEqual(r.weakSignal, base.weakSignal);
  assert.equal(r.source, "combined");
  // the signal is still there for the panel row, with the model's reason as evidence
  assert.deepEqual(r.signals.find((s) => s.key === "synthetic_media"), { key: "synthetic_media", score: 0.8, evidence: "sechs Finger" });
  assert.deepEqual(r.signals.filter((s) => s.key !== "synthetic_media"), base.signals);
  // round 2: was "the German explanation quotes the picture reason". Level and explanations are the text side's, unchanged.
  assert.deepEqual(r.overall, base.overall);
  assert.equal(r.explanation, base.explanation);
  assert.deepEqual(r.explanations, base.explanations);
  assert.deepEqual(r.media?.map((m) => [m.label, m.looks, m.reason]), [["possible_ai", 1, "sechs Finger"]]);

  // below the line nothing about the post changes: the weak-signal line stays, with everything else
  const calm = await withVision(textSide, fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.2 }], 0.2))).analyze({ kind: "post", item: post, lang: "de" });
  assert.deepEqual(calm.weakSignal, base.weakSignal);
  for (const key of ["ad", "postKind", "link", "articleSignals", "topics", "claims", "explanation", "explanations", "overall"] as const) assert.deepEqual(calm[key], base[key], key);
});

// ── Contra round 2: fact > said > estimate, agreement instead of override ───────────────────────────────────────

const DETECTOR_CONFIG = { ...VISION_CONFIG, detectorApiUser: "u", detectorApiSecret: "s" };
const noNetwork = () => installFetch(() => { throw new Error("no network expected"); });

test("round 2, buildMediaVerdicts: each branch of the tier order, per media entry", () => {
  const two = [IMG(0), IMG(1)];
  const look = (a: number, b: number) => seen([{ mediaIndex: 0, type: "image", synthetic: a, reason: "melted fingers" }, { mediaIndex: 1, type: "image", synthetic: b, reason: "warped text" }]);

  // 1. fact: the platform's label, whatever else is known
  const fact = buildMediaVerdicts(item(two, { labels: { aiGenerated: true, aiLabelText: "Made with AI" }, hashtags: ["aiart"] }), { vision: look(0.9, 0.9), detector: new Map([[0, 0.9]]) })!;
  assert.deepEqual(fact.map((v) => [v.provider, v.label, v.said]), [["platform-label", "likely_ai", undefined], ["platform-label", "likely_ai", undefined]]);

  // 2. said: someone we can name; no model verdict can outrank it
  const said = buildMediaVerdicts(item(two, { hashtags: ["aiart"] }), { vision: look(0.9, 0.1), detector: new Map([[0, 0.99]]) })!;
  for (const [i, v] of said.entries()) assert.deepEqual(v, { mediaIndex: i, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "#aiart" } });

  // 4. models, with agreement
  const both = buildMediaVerdicts(item([IMG(0)]), { vision: look(0.7, 0), detector: new Map([[0, 0.9]]) })!;
  assert.equal(both.length, 1, "ONE verdict for the picture, not one per tool");
  assert.deepEqual(both[0], { mediaIndex: 0, type: "image", aiScore: 0.7, label: "possible_ai", reason: "melted fingers", provider: "vision", looks: 2, second: "detector" });

  // exactly one of them sees signs → that one's verdict, one look (the old code let the detector win outright)
  const detectorAlone = buildMediaVerdicts(item([IMG(0)]), { vision: look(0.2, 0), detector: new Map([[0, 0.9]]) })!;
  // (`recheck`: a one-look estimate on a picture whose look named no kind is worth the confirm look, see the test below)
  assert.deepEqual(detectorAlone[0], { mediaIndex: 0, type: "image", aiScore: 0.9, label: "possible_ai", provider: "detector", looks: 1, recheck: true });
  const visionAlone = buildMediaVerdicts(item([IMG(0)]), { vision: look(0.8, 0), detector: new Map([[0, 0.1]]) })!;
  assert.deepEqual(visionAlone[0], { mediaIndex: 0, type: "image", aiScore: 0.8, label: "possible_ai", reason: "melted fingers", provider: "vision", looks: 1, recheck: true });
  const visionOnly = buildMediaVerdicts(item([IMG(0)]), { vision: look(0.8, 0) })!;
  assert.deepEqual([visionOnly[0]!.provider, visionOnly[0]!.looks, visionOnly[0]!.second], ["vision", 1, undefined]);

  // none sees signs but someone answered → "no signs" (the vision model's when it answered), without a count
  const neither = buildMediaVerdicts(item([IMG(0)]), { vision: look(0.2, 0), detector: new Map([[0, 0.3]]) })!;
  assert.deepEqual(neither[0], { mediaIndex: 0, type: "image", aiScore: 0.2, label: "no_signs", reason: undefined, provider: "vision" });
  const detectorClean = buildMediaVerdicts(item([IMG(0)]), { detector: new Map([[0, 0.3]]) })!;
  assert.deepEqual(detectorClean[0], { mediaIndex: 0, type: "image", aiScore: 0.3, label: "no_signs", provider: "detector" });

  // nobody answered → unknown
  assert.deepEqual(buildMediaVerdicts(item([IMG(0)]), {})![0], { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" });

  // whatever the scores: a model never says "likely_ai", and every verdict has a tier
  for (const v of [...both, ...detectorAlone, ...visionAlone, ...neither]) assert.notEqual(v.label, "likely_ai");
  assert.deepEqual([fact[0]!, said[0]!, both[0]!, neither[0]!, buildMediaVerdicts(item([IMG(0)]), {})![0]!].map(mediaTier), ["fact", "said", "estimate", "none", "unchecked"]);
});

test("round 2, buildMediaVerdicts: a known generator mark read by the feed look is a statement, only on a photo, illustration or render", () => {
  const withMark = (mark: string | undefined, kind: NonNullable<VisionResult["images"]>[number]["kind"], synthetic = 0.8) => buildMediaVerdicts(item([IMG(0)]), { vision: seen([{ mediaIndex: 0, type: "image", synthetic, reason: "melted fingers", kind, mark }]), detector: new Map([[0, 0.9]]) })![0]!;

  assert.deepEqual(withMark("Grok", "photo"), { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "visible-mark", quote: "Grok" } });
  assert.equal(mediaTier(withMark("Grok", "photo")), "said");
  assert.equal(withMark("AI-generated", "illustration", 0.1).said?.quote, "AI-generated", "said even when the look itself saw no signs");
  assert.equal(withMark("made with Sora", "render").said?.by, "visible-mark");
  // a screenshot of a Grok chat shows the word as app text; a missing kind is no kind
  for (const kind of ["screenshot", "meme", "document", "chart", "other", undefined] as const) {
    const v = withMark("Grok", kind);
    assert.equal(v.said, undefined, String(kind));
    assert.deepEqual([v.label, v.looks, v.second], ["possible_ai", 2, "detector"], String(kind));
  }
  // not a generator's name
  for (const mark of ["Groking", "Getty Images", "Reuters", "@some_handle", "veoh.com", undefined]) assert.equal(withMark(mark, "photo").said, undefined, String(mark));
  // a statement by the author comes before the mark
  const stated = buildMediaVerdicts(item([IMG(0)], { text: "Made with Midjourney" }), { vision: seen([{ mediaIndex: 0, type: "image", synthetic: 0.8, kind: "photo", mark: "Grok" }]) })![0]!;
  assert.deepEqual(stated.said, { by: "author", quote: "Made with Midjourney" });
});

test("round 2, isGeneratorMark: whole words only", () => {
  // Changed on purpose (review): the bare word "Imagen" is Spanish for "picture" ("Imagen: EFE"); with the vendor or a version it is the tool.
  for (const yes of ["Grok", "grok", "Made with Grok", "SORA", "Veo", "Gemini", "Google Imagen", "Imagen 3", "Meta AI", "DALL·E", "DALL-E 3", "dalle", "Midjourney", "Adobe Firefly", "Bing Image Creator", "AI-generated", "AI generated", "Made with AI", "KI-generiert", "© Sora 2026"]) assert.equal(isGeneratorMark(yes), true, yes);
  for (const no of ["Groking", "Grokster", "Soraya", "Veolia", "Geminis", "Imagens", "metaaiml", "Reuters", "AP Photo", "", "   ", "AIgenerated2"]) assert.equal(isGeneratorMark(no), false, no);
  assert.equal(isGeneratorMark(undefined as unknown as string), false);
});

test("review, isGeneratorMark: the WHOLE mark has to be the generator's name; a credit or a denial that holds the word is no mark", () => {
  const credits = ["Imagen: EFE", "Imagen de archivo", "Imagen", "Not AI-generated", "Human made, not made with AI", "Gemini Observatory/NSF", "Firefly Aerospace", "Veo Cam 3", "Meta AI Research", "100% human made - not AI-generated", "Photo: Sora Tanaka", "Grok screenshot via Reuters", "No AI", "sin IA, made with Midjourney"];
  for (const mark of credits) {
    assert.equal(isGeneratorMark(mark), false, mark);
    for (const kind of ["photo", "illustration", "render"] as const) {
      const v = buildMediaVerdicts(item([IMG(0)]), { vision: seen([{ mediaIndex: 0, type: "image", synthetic: 0.1, kind, mark }]) })![0]!;
      assert.equal(v.said, undefined, `${mark} (${kind})`);
    }
  }
  for (const yes of ["Generated by Gemini", "Adobe Firefly 3", "Created with DALL-E 3", "Grok Imagine", "[AI-generated]", "AI-generated image", "Veo 3", "Made with Google Imagen 4", "Sora ™"]) assert.equal(isGeneratorMark(yes), true, yes);
});

test("round 2, localMediaVerdicts: the fact, else what is stated, else nothing", () => {
  assert.deepEqual(localMediaVerdicts(item([IMG(0)], { labels: { aiGenerated: true }, hashtags: ["aiart"] })).map((v) => v.provider), ["platform-label"]);
  assert.deepEqual(localMediaVerdicts(item([IMG(0), IMG(1)], { hashtags: ["aiart"] })).map((v) => [v.mediaIndex, v.said?.by]), [[0, "author"], [1, "author"]]);
  assert.deepEqual(localMediaVerdicts(item([IMG(0)])), []);
  assert.deepEqual(localMediaVerdicts(item([], { hashtags: ["aiart"] })), []);
});

test("round 2, checkItem: a stated post makes zero requests (real vision and detector objects, a fetch that fails loudly)", async () => {
  const f = noNetwork();
  try {
    const checker = createMediaChecker(DETECTOR_CONFIG);
    const post = item([IMG(0), IMG(1)], { text: "Castle at dawn. Made with Midjourney." });
    const verdicts = await checker.checkItem(post);
    assert.deepEqual(verdicts.map((v) => [v.mediaIndex, v.label, v.said?.by, v.said?.quote]), [[0, "unknown", "author", "Made with Midjourney."], [1, "unknown", "author", "Made with Midjourney."]]);
    // the same for a Community Note and a label read from the page
    assert.deepEqual((await checker.checkItem(item([IMG(0)], { labels: { note: "This image is AI-generated." } }))).map((v) => v.said?.by), ["community-note"]);
    assert.deepEqual((await checker.checkItem(item([IMG(0)], { labels: { aiLabelText: "Made with AI" } }))).map((v) => v.said?.by), ["page-label"]);
    // and for the stills of a stated video
    const video = item([{ type: "video", url: "blob:v" }], { hashtags: ["aivideo"] });
    const stills = await checker.checkFrames({ itemId: video.id, mediaIndex: 0, frames: [FRAME, FRAME], t: [1, 2] }, video);
    assert.deepEqual([stills.type, stills.label, stills.said], ["video", "unknown", { by: "author", quote: "#aivideo" }]);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
  // injected fakes are not asked either
  const det = fakeDetector({ "https://img.example/0.jpg": 0.9 }, [0.9]);
  let looks = 0;
  const checker = createMediaChecker({ mode: "jev" }, { detector: det, vision: fakeVision(undefined, { look: async () => (looks++, undefined), lookFrames: async () => (looks++, undefined) }) });
  await checker.checkItem(item([IMG(0)], { hashtags: ["aiart"] }));
  await checker.checkFrames({ itemId: "x:m", mediaIndex: 0, frames: [FRAME], t: [1] }, item([{ type: "video", url: "blob:v" }], { hashtags: ["aiart"] }));
  assert.deepEqual([looks, det.calls.length], [0, 0]);
});

test("round 2, checkItem on a news page: only the captioned picture is left out of the model's sight; indexes stay", async () => {
  const sent: FeedItem[] = [];
  const det = fakeDetector({ "https://img.example/0.jpg": 0.2, "https://img.example/1.jpg": 0.95 });
  const vision = fakeVision(undefined, { look: async (it) => (sent.push(it), seen([{ mediaIndex: 0, type: "image", synthetic: 0.4 }])) });
  const page = item([IMG(0), { ...IMG(1), altText: "AI-generated image: a flooded street" }], { id: "web:a1", platform: "web", kind: "article", text: "A long article about the storm." });
  const verdicts = await createMediaChecker({ mode: "jev" }, { vision, detector: det }).checkItem(page);
  assert.deepEqual(verdicts.map((v) => [v.mediaIndex, v.label, v.said?.by]), [[0, "no_signs", undefined], [1, "unknown", "caption"]]);
  assert.equal(sent.length, 1);
  assert.deepEqual(imageRefs(sent[0]!).map((r) => [r.mediaIndex, r.url]), [[0, "https://img.example/0.jpg"]], "the captioned picture has no address the model could load");
  assert.deepEqual(det.calls, ["https://img.example/0.jpg"], "and the detector is not asked about it");
  assert.equal(page.media[1]!.url, "https://img.example/1.jpg", "the caller's item is untouched");
});

test("round 2, checkFrames: an estimate from stills is always ONE look", async () => {
  const frames = { itemId: "x:m", mediaIndex: 0, frames: [FRAME, FRAME], t: [1, 2] };
  const byDetector = await createMediaChecker({ mode: "jev" }, { detector: fakeDetector({}, [0.9, 0.9]) }).checkFrames(frames);
  assert.deepEqual([byDetector.provider, byDetector.label, byDetector.looks, byDetector.second], ["detector", "possible_ai", 1, undefined]);
  const byVision = await createMediaChecker({ mode: "jev" }, { vision: fakeVision(undefined, { lookFrames: async () => ({ synthetic: 0.8, reason: "face morphs" }) }) }).checkFrames({ ...frames, itemId: "x:n" });
  assert.deepEqual([byVision.provider, byVision.label, byVision.looks], ["vision", "possible_ai", 1]);
  const clean = await createMediaChecker({ mode: "jev" }, { detector: fakeDetector({}, [0.1, 0.2]) }).checkFrames({ ...frames, itemId: "x:o" });
  assert.deepEqual([clean.label, clean.looks], ["no_signs", undefined]);
});

test("round 2, withVision: a picture estimate does not move the post's level, explanation or weak-signal line", async () => {
  const base: AnalysisResult = {
    itemId: "x:m",
    signals: [{ key: "urgency_language", score: 0.4, evidence: "only today" }],
    source: "jev",
    latencyMs: 5,
    overall: { level: "low", score: 0.21 },
    explanation: "The post uses wording that creates time pressure.",
    explanations: { en: "The post uses wording that creates time pressure.", de: "Der Beitrag erzeugt mit seiner Wortwahl Zeitdruck." },
    weakSignal: { key: "urgency_language", score: 0.4, evidence: "only today" },
  };
  const textSide: Analyzer = { analyze: async () => structuredClone(base) };
  const post = item([IMG(0)], { text: "Look at this, only today, do not miss what happens next in town" });
  const found = seen([{ mediaIndex: 0, type: "image", synthetic: 0.8, reason: "six fingers" }], 0.8);
  found.syntheticReason = "six fingers";
  const r = await withVision(textSide, fakeVision(found)).analyze({ kind: "post", item: post });
  assert.deepEqual(r.overall, base.overall);
  assert.equal(r.explanation, base.explanation);
  assert.deepEqual(r.explanations, base.explanations);
  assert.deepEqual(r.weakSignal, base.weakSignal);
  assert.deepEqual(r.signals.find((s) => s.key === "synthetic_media"), { key: "synthetic_media", score: 0.8, evidence: "six fingers" });
  assert.equal(r.source, "combined");
});

test("round 2, Local mode (no vision): the platform label is a fact, a statement is 'said', nothing else is attached, no network", async () => {
  const f = noNetwork();
  try {
    const local = withVision(inner, undefined);
    const stated = await local.analyze({ kind: "post", item: item([IMG(0)], { text: "Castle at dawn #aiart", hashtags: ["aiart"] }) });
    assert.deepEqual(stated.media, [{ mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "#aiart" } }]);
    const labelled = await local.analyze({ kind: "post", item: item([IMG(0)], { hashtags: ["aiart"], labels: { aiGenerated: true } }) });
    assert.deepEqual(labelled.media?.map((m) => [m.provider, m.label, m.said]), [["platform-label", "likely_ai", undefined]]);
    const plain = await local.analyze({ kind: "post", item: item([IMG(0)]) });
    assert.equal(plain.media, undefined);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("round 2, withVision: a stated post never reaches the detector; the look still runs (it also reads the picture's text)", async () => {
  const det = fakeDetector({ "https://img.example/0.jpg": 0.95 });
  let looks = 0;
  const vision = fakeVision(undefined, { look: async () => (looks++, seen([{ mediaIndex: 0, type: "image", synthetic: 0.9, reason: "six fingers" }], 0.9)), detector: det });
  const r = await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(0)], { text: "Made with Midjourney" }) });
  assert.equal(det.calls.length, 0, "said outranks the detector → no paid call");
  assert.equal(looks, 1);
  assert.deepEqual(r.media, [{ mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "Made with Midjourney" } }]);
  // the same picture without the statement does go to the detector, and the two agree
  const plain = await withVision(inner, vision).analyze({ kind: "post", item: item([IMG(0)]) });
  assert.equal(det.calls.length, 1);
  assert.deepEqual(plain.media?.map((m) => [m.provider, m.label, m.looks, m.second]), [["vision", "possible_ai", 2, "detector"]]);
});

test("round 2, web article: the picture whose own caption says so is 'said' by caption, in Cloud and in Local mode, and is sent to no model", async () => {
  const article = item([IMG(0), { ...IMG(1), altText: "AI-generated image: a flooded street" }, IMG(2)], { id: "web:a7", platform: "web", kind: "article", text: "A long enough article text about the storm last night. Our graphics desk made the chart with AI tools." });
  const captioned = { mediaIndex: 1, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "caption", quote: "AI-generated image: a flooded street" } };
  const f = noNetwork();
  try {
    // Cloud mode: every other picture starts as "unknown" until its own check answers
    let looks = 0;
    const det = fakeDetector({});
    const cloud = await withVision(inner, fakeVision(undefined, { look: async () => (looks++, undefined), detector: det })).analyze({ kind: "post", item: article });
    assert.deepEqual(cloud.media, [{ mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" }, captioned, { mediaIndex: 2, type: "image", aiScore: 0, label: "unknown", provider: "vision" }]);
    assert.deepEqual([looks, det.calls.length], [0, 0]);
    // Local mode: only what can be said without a network, looked up by mediaIndex
    const local = await withVision(inner, undefined).analyze({ kind: "post", item: article });
    assert.deepEqual(local.media, [captioned]);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

// ── the confirm look: which one-look estimates are worth it (`recheck`) ───────────────────────────────────────────

type Kind = NonNullable<VisionResult["images"]>[number]["kind"];
const NOT_PHOTO_KINDS: Kind[] = ["screenshot", "meme", "illustration", "render", "chart", "document", "other"];

test("worthConfirm: a picture the look called a photo or gave no kind; never another kind, never a video or gif", () => {
  assert.equal(worthConfirm("image", "photo"), true);
  assert.equal(worthConfirm("image", undefined), true);
  for (const kind of NOT_PHOTO_KINDS) assert.equal(worthConfirm("image", kind), false, String(kind));
  for (const type of ["video", "gif"] as const) for (const kind of ["photo", undefined] as const) assert.equal(worthConfirm(type, kind), false, `${type} ${kind}`);
});

test("buildMediaVerdicts: `recheck` on a one-look estimate of a photo-like picture, by the vision model or by the detector", () => {
  const one = (kind: Kind, synthetic: number, detector?: number) =>
    buildMediaVerdicts(item([IMG(0)]), { vision: seen([{ mediaIndex: 0, type: "image", synthetic, reason: "melted fingers", ...(kind ? { kind } : {}) }]), ...(detector === undefined ? {} : { detector: new Map([[0, detector]]) }) })![0]!;

  // image + photo or no kind + score at or over the bar
  for (const kind of ["photo", undefined] as const) {
    for (const score of [0.5, 0.8, 0.9]) {
      const v = one(kind, score);
      assert.deepEqual([v.label, v.looks, v.recheck], ["possible_ai", 1, true], `${kind} ${score}`);
    }
    // the detector alone sees signs: its one-look estimate is marked too, by the kind the vision model named
    const d = one(kind, 0.2, 0.9);
    assert.deepEqual([d.provider, d.looks, d.recheck], ["detector", 1, true], String(kind));
  }
  // the detector alone, no vision answer at all: no kind is known, so the picture counts as photo-like
  const alone = buildMediaVerdicts(item([IMG(0)]), { detector: new Map([[0, 0.9]]) })![0]!;
  assert.deepEqual([alone.provider, alone.looks, alone.recheck], ["detector", 1, true]);

  // every other kind keeps its quiet line: an estimate, one look, no second request
  for (const kind of NOT_PHOTO_KINDS) {
    const v = one(kind, 0.8);
    assert.deepEqual([v.label, v.looks, "recheck" in v], ["possible_ai", 1, false], String(kind));
    assert.equal("recheck" in one(kind, 0.2, 0.9), false, `detector alone, ${kind}`);
  }
});

test("buildMediaVerdicts: no `recheck` on a video poster, below the bar, on a fact, a statement, a mark or two looks", () => {
  const photo = (synthetic: number, extra: Record<string, unknown> = {}) => seen([{ mediaIndex: 0, type: "image", synthetic, reason: "melted fingers", kind: "photo", ...extra }]);
  const absent = (v: { recheck?: true }, what: string) => assert.equal("recheck" in v, false, what);

  // a video's poster frame: the single-picture path takes pictures only
  const poster = buildMediaVerdicts(item([{ type: "video", url: "blob:v", posterUrl: "https://img.example/p.jpg" }]), { vision: seen([{ mediaIndex: 0, type: "video", synthetic: 0.8, reason: "melted fingers", kind: "photo" }]) })![0]!;
  assert.deepEqual([poster.label, poster.looks], ["possible_ai", 1]);
  absent(poster, "video poster");
  // below the bar: "no signs" stands
  absent(buildMediaVerdicts(item([IMG(0)]), { vision: photo(0.49) })![0]!, "score under 0.5");
  absent(buildMediaVerdicts(item([IMG(0)]), { vision: photo(0.2), detector: new Map([[0, 0.3]]) })![0]!, "both under 0.5");
  // nobody answered
  absent(buildMediaVerdicts(item([IMG(0)]), {})![0]!, "unknown");
  // fact, said, mark: nothing a model says can outrank them
  absent(buildMediaVerdicts(item([IMG(0)], { labels: { aiGenerated: true } }), { vision: photo(0.9) })![0]!, "fact");
  absent(buildMediaVerdicts(item([IMG(0)], { hashtags: ["aiart"] }), { vision: photo(0.9) })![0]!, "said");
  const mark = buildMediaVerdicts(item([IMG(0)]), { vision: photo(0.9, { mark: "Grok" }) })![0]!;
  assert.equal(mark.said?.by, "visible-mark");
  absent(mark, "mark");
  // the vision model and the detector agree: two looks already
  const both = buildMediaVerdicts(item([IMG(0)]), { vision: photo(0.8), detector: new Map([[0, 0.9]]) })![0]!;
  assert.deepEqual([both.looks, both.second], [2, "detector"]);
  absent(both, "looks 2");
});

test("checkItem: a flagged photo leaves the checker with `recheck`, a flagged meme without", async () => {
  const post = item([IMG(0), IMG(1)]);
  const vision = fakeVision(seen([{ mediaIndex: 0, type: "image", synthetic: 0.8, reason: "melted fingers", kind: "photo" }, { mediaIndex: 1, type: "image", synthetic: 0.8, reason: "warped text", kind: "meme" }]));
  const verdicts = await createMediaChecker({ mode: "jev" }, { vision }).checkItem(post);
  assert.deepEqual(verdicts.map((v) => [v.label, v.looks, v.recheck]), [["possible_ai", 1, true], ["possible_ai", 1, undefined]]);
  const analysed = await withVision(inner, vision).analyze({ kind: "post", item: post });
  assert.deepEqual(analysed.media?.map((v) => v.recheck), [true, undefined], "the analyzer's result carries it to the glue");
});
