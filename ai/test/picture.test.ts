/**
 * The single-picture check (`lookPicture` in vision.ts, `checkPicture` in media-check.ts) and the reader's language
 * for video frames. Fakes only: the fake fetch or an injected Vision object. No network, no real picture.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mediaTier, type FeedItem } from "@contracts";
import { createMediaChecker, pictureVerdict } from "../media-check";
import { OPENAI_CONFIRM_MODEL, OPENAI_MODELS, resetProviderMemory } from "../provider";
import { confirmPrompt, createVision, DEFAULT_MODEL, isPictureInput, pictureEstimate, picturePrompt, prompt, type PictureEstimate, type Vision } from "../vision";
import { chat, hang, installFetch, json } from "./fake-fetch";

const CHAT_URL = "https://or.test/api/v1/chat/completions";
const CONFIG = { mode: "jev" as const, visionApiUrl: CHAT_URL, visionApiKey: "k" };
const JPEG = "data:image/jpeg;base64,/9j/AAAA";
const picture = (n: number) => `data:image/jpeg;base64,/9j/${"A".repeat(120)}${n}`;
const answer = (a: Record<string, unknown>) => chat(JSON.stringify(a));
const SIGNS = { kind: "photo", verdict: "signs", signs: [{ where: "left hand", what: "six fingers that merge at the tips" }], mark: "" };

interface Body {
  max_tokens: number;
  response_format?: { type: string };
  reasoning?: unknown;
  messages: { content: [{ type: "text"; text: string }, ...{ type: "image_url"; image_url: { url: string } }[]] }[];
}
const bodyOf = (call: { init: RequestInit }) => JSON.parse(String(call.init.body)) as Body;
const textOf = (call: { init: RequestInit }) => bodyOf(call).messages[0]!.content[0].text;
const imagesOf = (call: { init: RequestInit }) => bodyOf(call).messages[0]!.content.slice(1).map((part) => (part as { image_url: { url: string } }).image_url.url);

/** A Vision object whose `lookPicture` answers from a list (the last entry repeats) and counts its calls. */
const fakeVision = (answers: (PictureEstimate | undefined | "hang" | "throw")[]): Vision & { calls: { image: string; lang?: string; opts?: { confirm?: boolean } }[] } => {
  const calls: { image: string; lang?: string; opts?: { confirm?: boolean } }[] = [];
  return {
    calls,
    look: async () => undefined,
    async lookPicture(image, lang, opts) {
      const a = answers[Math.min(calls.length, answers.length - 1)];
      // `opts` only when it was passed: the plain look must be called exactly as before
      calls.push(opts === undefined ? { image, lang } : { image, lang, opts });
      if (a === "hang") return new Promise<never>(() => {});
      if (a === "throw") throw new Error("boom");
      return a;
    },
  };
};

/** base64 of a tiny PNG whose text chunk carries the settings line of an AI image tool. */
const ORIGINAL = (() => {
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0) & 0xff);
  const chunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...ascii(type), ...data, 0, 0, 0, 0];
  const file = [...ascii("\x89PNG\r\n\x1a\n"), ...chunk("IHDR", new Array<number>(13).fill(0)), ...chunk("tEXt", ascii("parameters\0Steps: 20, Sampler: Euler")), ...chunk("IEND", [])];
  return Buffer.from(file).toString("base64");
})();
const SD_ORIGIN = { format: "png", hasMetadata: true, findings: [{ source: "generator", claim: "ai_generated", tool: "Stable Diffusion web UI" }] };

// ── lookPicture ───────────────────────────────────────────────────────────────────────────────────────────────

test("lookPicture: a named and located defect → 'signs' (at most two), with kind and visible mark", async () => {
  const f = installFetch(() =>
    answer({
      kind: "photo",
      verdict: "signs",
      signs: [
        { where: " left hand ", what: "six fingers that merge at the tips" },
        { where: "shop sign", what: "letters are pseudo-writing" },
        { where: "background", what: "a third face repeats" },
      ],
      mark: "  Sora  ",
    }),
  );
  try {
    const r = await createVision(CONFIG)!.lookPicture!(JPEG, "en");
    assert.deepEqual(r, {
      verdict: "signs",
      signs: [
        { where: "left hand", what: "six fingers that merge at the tips" },
        { where: "shop sign", what: "letters are pseudo-writing" },
      ],
      kind: "photo",
      mark: "Sora",
    });
    // ONE request, the picture's bytes as the image part, room for a short answer, JSON mode asked for
    assert.equal(f.calls.length, 1);
    assert.deepEqual(imagesOf(f.calls[0]!), [JPEG]);
    const body = bodyOf(f.calls[0]!);
    assert.equal(body.max_tokens, 300);
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.match(textOf(f.calls[0]!), /ONE picture that a reader wants checked/);
    assert.match(textOf(f.calls[0]!), /Never give a probability, a percentage or a word of certainty/);
  } finally {
    f.restore();
  }
});

test("lookPicture: 'signs' without a usable sign is 'cannot_tell'; a sign needs its place AND what is wrong there", async () => {
  const unusable = [
    { verdict: "signs" },
    { verdict: "signs", signs: [] },
    { verdict: "signs", signs: "the hands" },
    { verdict: "signs", signs: [null, "x", {}] },
    { verdict: "signs", signs: [{ where: "", what: "six fingers" }] },
    { verdict: "signs", signs: [{ where: "left hand", what: "   " }] },
    { verdict: "signs", signs: [{ what: "looks too smooth" }] },
  ];
  for (const a of unusable) {
    const f = installFetch(() => answer(a));
    try {
      assert.deepEqual(await createVision(CONFIG)!.lookPicture!(JPEG), { verdict: "cannot_tell", signs: [], kind: undefined, mark: undefined }, JSON.stringify(a));
    } finally {
      f.restore();
    }
  }
});

test("lookPicture: a place or description with a digit, a word of certainty or a verdict word is dropped", async () => {
  const dropped = ["6 fingers", "likely generated", "wahrscheinlich KI", "definitiv künstlich", "looks fake", "not a real hand", "nicht echt", "wirkt unecht", "garantiert erzeugt", "zweifellos erzeugt", "not genuine", "not authentic"];
  for (const bad of dropped) {
    // as the description, as the place, and next to a usable second sign
    const f = installFetch(() => answer({ verdict: "signs", signs: [{ where: "left hand", what: bad }, { where: bad, what: "letters are pseudo-writing" }, { where: "shop sign", what: "letters are pseudo-writing" }] }));
    try {
      const r = await createVision(CONFIG)!.lookPicture!(JPEG);
      assert.deepEqual(r?.signs, [{ where: "shop sign", what: "letters are pseudo-writing" }], bad);
      assert.equal(r?.verdict, "signs", bad);
    } finally {
      f.restore();
    }
    const only = installFetch(() => answer({ verdict: "signs", signs: [{ where: "left hand", what: bad }] }));
    try {
      assert.equal((await createVision(CONFIG)!.lookPicture!(JPEG))?.verdict, "cannot_tell", `only sign: ${bad}`);
    } finally {
      only.restore();
    }
  }
  // German words that merely contain "echt" are descriptions, not verdicts
  const f = installFetch(() => answer({ verdict: "signs", signs: [{ where: "rechte Hand", what: "schlecht geformte Finger, sechs statt fünf" }] }));
  try {
    assert.deepEqual((await createVision(CONFIG)!.lookPicture!(JPEG, "de"))?.signs, [{ where: "rechte Hand", what: "schlecht geformte Finger, sechs statt fünf" }]);
  } finally {
    f.restore();
  }
});

test("lookPicture: 'no_signs' and 'cannot_tell' pass through without signs; kind only from the list, mark at most sixty characters", async () => {
  const cases: [Record<string, unknown>, PictureEstimate][] = [
    [{ kind: "photo", verdict: "no_signs", signs: [{ where: "hand", what: "ignored, the verdict says no signs" }], mark: "" }, { verdict: "no_signs", signs: [], kind: "photo", mark: undefined }],
    [{ kind: "chart", verdict: "cannot_tell", signs: [], mark: "   " }, { verdict: "cannot_tell", signs: [], kind: "chart", mark: undefined }],
    [{ kind: "painting", verdict: "no_signs", mark: 7 }, { verdict: "no_signs", signs: [], kind: undefined, mark: undefined }],
    [{ kind: "screenshot", verdict: "cannot_tell", mark: "AI-generated " + "x".repeat(80) }, { verdict: "cannot_tell", signs: [], kind: "screenshot", mark: ("AI-generated " + "x".repeat(80)).slice(0, 60) }],
    [{ kind: "meme", verdict: "no_signs", mark: "Made\n with   Grok" }, { verdict: "no_signs", signs: [], kind: "meme", mark: "Made with Grok" }],
  ];
  for (const [a, expected] of cases) {
    const f = installFetch(() => answer(a));
    try {
      assert.deepEqual(await createVision(CONFIG)!.lookPicture!(JPEG), expected, JSON.stringify(a));
    } finally {
      f.restore();
    }
  }
});

test("lookPicture: garbage is no answer → undefined, after ONE request (no retry)", async () => {
  const garbage: (() => Response)[] = [
    () => chat("I cannot help with that."),
    () => chat('{"verdict": "signs", '),
    () => answer({ verdict: "fake" }),
    () => answer({ verdict: "SIGNS", signs: SIGNS.signs }),
    () => answer({ kind: "photo" }),
    () => answer({ verdict: 0.9 }),
    () => json({ error: { message: "upstream down" } }, 500),
    () => json({ choices: [] }),
  ];
  for (const reply of garbage) {
    const f = installFetch(reply);
    try {
      assert.equal(await createVision(CONFIG)!.lookPicture!(JPEG), undefined);
      assert.equal(f.calls.length, 1);
    } finally {
      f.restore();
    }
  }
});

test("lookPicture: the instruction asks for the reader's language", async () => {
  const f = installFetch(() => answer(SIGNS));
  try {
    const vision = createVision(CONFIG)!;
    await vision.lookPicture!(JPEG, "de");
    await vision.lookPicture!(JPEG, "en");
    await vision.lookPicture!(JPEG);
    await vision.lookPicture!(JPEG, "fr");
    assert.deepEqual(f.calls.map((c) => textOf(c).match(/Write "where" and "what" in (\w+)\./)?.[1]), ["German", "English", "English", "English"]);
    assert.doesNotMatch(textOf(f.calls[0]!), /\{LANGUAGE\}/);
  } finally {
    f.restore();
  }
});

test("lookPicture: an https address goes to the provider as the image address; nothing else is ever sent", async () => {
  const f = installFetch(() => answer({ kind: "photo", verdict: "no_signs" }));
  try {
    const vision = createVision(CONFIG)!;
    const address = "https://cdn.example.org/pictures/a.jpg?w=800";
    assert.equal((await vision.lookPicture!(address, "en"))?.verdict, "no_signs");
    assert.equal(f.calls.length, 1);
    assert.deepEqual(imagesOf(f.calls[0]!), [address]);
    for (const data of ["data:image/png;base64,iVBORw0KGgo=", "data:image/webp;base64,UklGRg=="]) assert.equal((await vision.lookPicture!(data))?.verdict, "no_signs");
    assert.equal(f.calls.length, 3);

    const refused = ["http://cdn.example.org/a.jpg", "blob:https://example.org/1b2c", "javascript:alert(1)", "a photo of a cat", "", "data:image/gif;base64,R0lGOD", "data:text/html;base64,PGh0bWw+", "data:image/svg+xml;base64,PHN2Zz4=", "https://", "https://cdn.example.org/" + "a".repeat(2_000), "//cdn.example.org/a.jpg", "file:///tmp/a.jpg"];
    for (const input of refused) {
      assert.equal(isPictureInput(input), false, input.slice(0, 40));
      assert.equal(await vision.lookPicture!(input), undefined, input.slice(0, 40));
    }
    for (const notText of [undefined, null, 42, {}]) assert.equal(isPictureInput(notText), false);
    assert.equal(f.calls.length, 3, "no request for an input that is not a picture");
  } finally {
    f.restore();
  }
});

test("lookPicture: an endpoint that refuses JSON mode (HTTP 400) is asked once more without it, and without it from then on", async () => {
  const f = installFetch((_url, init) => (JSON.parse(String(init.body)).response_format ? json({ error: { message: "response_format is not supported" } }, 400) : answer(SIGNS)));
  try {
    const vision = createVision(CONFIG)!;
    assert.equal((await vision.lookPicture!(JPEG))?.verdict, "signs");
    assert.deepEqual(f.calls.map((c) => Boolean(bodyOf(c).response_format)), [true, false]);
    assert.equal((await vision.lookPicture!(picture(2)))?.verdict, "signs");
    assert.deepEqual(f.calls.map((c) => Boolean(bodyOf(c).response_format)), [true, false, false], "remembered: one request per picture again");
  } finally {
    f.restore();
  }
  // a 400 that also comes without JSON mode is no answer, after two requests at most
  const g = installFetch(() => json({ error: { message: "bad image" } }, 400));
  try {
    assert.equal(await createVision(CONFIG)!.lookPicture!(JPEG), undefined);
    assert.equal(g.calls.length, 2);
  } finally {
    g.restore();
  }
});

// ── checkPicture ──────────────────────────────────────────────────────────────────────────────────────────────

test("checkPicture: Local mode (model: false) reads what the file says and sends nothing", async () => {
  const f = installFetch(() => {
    throw new Error("no network expected");
  });
  try {
    const vision = fakeVision([{ verdict: "signs", signs: [{ where: "hand", what: "six fingers" }] }]);
    const r = await createMediaChecker(CONFIG, { vision }).checkPicture!({ original: ORIGINAL, preview: JPEG, lang: "en" }, { model: false });
    assert.deepEqual(r, { estimate: "not_checked", why: "needs-cloud", origin: SD_ORIGIN, verdict: { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" } });
    assert.equal(vision.calls.length, 0);
    // the same with the real Vision object: no request leaves
    const real = await createMediaChecker(CONFIG).checkPicture!({ original: ORIGINAL, preview: JPEG }, { model: false });
    assert.deepEqual([real.estimate, real.why, real.origin?.findings.length], ["not_checked", "needs-cloud", 1]);
    // the original alone is enough for the origin line
    const alone = await createMediaChecker({ mode: "mock" }).checkPicture!({ original: ORIGINAL }, { model: false });
    assert.deepEqual([alone.estimate, alone.why, alone.origin], ["not_checked", "needs-cloud", SD_ORIGIN]);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("checkPicture: no picture model in this build → 'setup'; nothing usable sent → 'bad-file'", async () => {
  const f = installFetch(() => {
    throw new Error("no network expected");
  });
  try {
    const none = createMediaChecker({ mode: "jev" });
    assert.deepEqual(await none.checkPicture!({ preview: JPEG }), { estimate: "not_checked", why: "setup", origin: undefined, verdict: { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" } });
    const withOrigin = await none.checkPicture!({ preview: JPEG, original: ORIGINAL });
    assert.deepEqual([withOrigin.why, withOrigin.origin], ["setup", SD_ORIGIN]);
    // a Vision object that cannot check a single picture is "setup" too
    assert.equal((await createMediaChecker(CONFIG, { vision: { look: async () => undefined } }).checkPicture!({ preview: JPEG })).why, "setup");

    const vision = fakeVision([{ verdict: "no_signs", signs: [] }]);
    const checker = createMediaChecker(CONFIG, { vision });
    const bad = await checker.checkPicture!({});
    assert.deepEqual([bad.estimate, bad.why, bad.origin, bad.verdict.label], ["not_checked", "bad-file", undefined, "unknown"]);
    for (const preview of ["http://cdn.example.org/a.jpg", "blob:https://example.org/1b2c", "javascript:alert(1)", "https://cdn.example.org/" + "a".repeat(3_000), "data:image/gif;base64,R0lGOD", "not a picture"]) {
      const r = await checker.checkPicture!({ preview, lang: "en" });
      assert.deepEqual([r.estimate, r.why], ["not_checked", "bad-file"], preview.slice(0, 40));
    }
    // an original that is not base64, is empty or is too large gives no origin and does not count as a file
    for (const original of ["%%% not base64 %%%", "", "A".repeat(14_100_000)]) assert.equal((await checker.checkPicture!({ original })).why, "bad-file");
    // the file can be read but there is nothing for the model to look at: origin stays, the estimate is "bad-file"
    const originOnly = await checker.checkPicture!({ original: ORIGINAL, preview: "blob:https://example.org/1b2c" });
    assert.deepEqual([originOnly.estimate, originOnly.why, originOnly.origin], ["not_checked", "bad-file", SD_ORIGIN]);
    assert.equal(vision.calls.length, 0, "no request for any of them");
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

test("checkPicture: 'signs' → possible_ai with the first sign as the reason; 'no_signs'; 'cannot_tell' is no estimate", async () => {
  const signs = [
    { where: "left hand", what: "six fingers" },
    { where: "shop sign", what: "letters are pseudo-writing" },
  ];
  // round 2: the mark was "Sora". A known generator mark on a photo is now a statement (see the test below), so this case
  // carries a mark that names no generator; and an estimate from this one look says so (`looks: 1`).
  const a = await createMediaChecker(CONFIG, { vision: fakeVision([{ verdict: "signs", signs, kind: "photo", mark: "Reuters" }]) }).checkPicture!({ preview: JPEG, lang: "en", itemId: "web:1", mediaIndex: 3 });
  assert.deepEqual(a, {
    estimate: "signs",
    signs,
    kind: "photo",
    mark: "Reuters",
    origin: undefined,
    verdict: { mediaIndex: 3, type: "image", aiScore: 0.7, label: "possible_ai", reason: "left hand: six fingers", provider: "vision", looks: 1 },
  });
  const b = await createMediaChecker(CONFIG, { vision: fakeVision([{ verdict: "no_signs", signs: [], kind: "photo" }]) }).checkPicture!({ preview: JPEG });
  assert.deepEqual(b, { estimate: "no_signs", signs: undefined, kind: "photo", mark: undefined, origin: undefined, verdict: { mediaIndex: 0, type: "image", aiScore: 0.1, label: "no_signs", provider: "vision" } });
  const c = await createMediaChecker(CONFIG, { vision: fakeVision([{ verdict: "cannot_tell", signs: [], kind: "screenshot" }]) }).checkPicture!({ preview: JPEG, mediaIndex: 1 });
  assert.deepEqual(c, { estimate: "cannot_tell", signs: undefined, kind: "screenshot", mark: undefined, origin: undefined, verdict: { mediaIndex: 1, type: "image", aiScore: 0, label: "unknown", provider: "vision" } });
  // never a percentage, in no field the reader can see
  for (const r of [a, b, c]) assert.doesNotMatch(JSON.stringify({ ...r, verdict: { ...r.verdict, aiScore: undefined } }), /\d\s?%|percent|prozent/i);
});

test("checkPicture: origin and estimate are two independent lines and may disagree", async () => {
  const checker = createMediaChecker(CONFIG, { vision: fakeVision([{ verdict: "no_signs", signs: [], kind: "illustration" }]) });
  const r = await checker.checkPicture!({ preview: JPEG, original: ORIGINAL });
  assert.deepEqual([r.estimate, r.verdict.label, r.verdict.provider], ["no_signs", "no_signs", "vision"]);
  assert.deepEqual(r.origin, SD_ORIGIN, "what the file says is never turned into the model's verdict");
  // the origin is read for every call, never taken from the stored model answer
  const again = await checker.checkPicture!({ preview: JPEG });
  assert.deepEqual([again.estimate, again.origin], ["no_signs", undefined]);
});

test("checkPicture: the same picture is asked once per language; the media index belongs to the caller", async () => {
  const vision = fakeVision([{ verdict: "signs", signs: [{ where: "hand", what: "six fingers" }] }]);
  const checker = createMediaChecker(CONFIG, { vision });
  const [first, second] = await Promise.all([checker.checkPicture!({ preview: picture(1), lang: "en", mediaIndex: 0 }), checker.checkPicture!({ preview: picture(1), lang: "en", mediaIndex: 2 })]);
  const third = await checker.checkPicture!({ preview: picture(1), lang: "en", mediaIndex: 5 });
  assert.equal(vision.calls.length, 1, "same picture, same language → one request");
  assert.deepEqual([first.verdict.mediaIndex, second.verdict.mediaIndex, third.verdict.mediaIndex], [0, 2, 5]);
  assert.deepEqual([first.estimate, second.estimate, third.estimate], ["signs", "signs", "signs"]);

  await checker.checkPicture!({ preview: picture(1), lang: "de" });
  assert.deepEqual(vision.calls.map((c) => c.lang), ["en", "de"], "another language → asked again, in that language");
  await checker.checkPicture!({ preview: picture(1) });
  assert.equal(vision.calls.length, 2, "no language counts as English");
  await checker.checkPicture!({ preview: picture(2), lang: "en" });
  assert.equal(vision.calls.length, 3, "another picture → asked");
  // a media index that is no index is 0
  for (const mediaIndex of [-1, 1.5, Number.NaN]) assert.equal((await checker.checkPicture!({ preview: picture(1), lang: "en", mediaIndex })).verdict.mediaIndex, 0);
});

test("checkPicture: no answer in time → 'no-answer', never stored: the next call asks again", async () => {
  const vision = fakeVision(["hang", "hang", { verdict: "no_signs", signs: [] }]);
  const checker = createMediaChecker(CONFIG, { vision, pictureBudgetMs: 60 });
  const t0 = Date.now();
  const first = await checker.checkPicture!({ preview: JPEG, original: ORIGINAL, mediaIndex: 2 });
  assert.ok(Date.now() - t0 < 1_000);
  assert.deepEqual(first, { estimate: "not_checked", why: "no-answer", origin: SD_ORIGIN, verdict: { mediaIndex: 2, type: "image", aiScore: 0, label: "unknown", provider: "vision" } });
  assert.equal((await checker.checkPicture!({ preview: JPEG })).why, "no-answer");
  assert.equal((await checker.checkPicture!({ preview: JPEG })).estimate, "no_signs");
  assert.equal(vision.calls.length, 3, "asked again each time until there was an answer");
  await checker.checkPicture!({ preview: JPEG });
  assert.equal(vision.calls.length, 3, "the answer is stored");

  // a model call that throws, and an unusable answer, are "no-answer" too; checkPicture never rejects
  const broken = fakeVision(["throw", undefined]);
  const second = createMediaChecker(CONFIG, { vision: broken });
  assert.equal((await second.checkPicture!({ preview: JPEG })).why, "no-answer");
  assert.equal((await second.checkPicture!({ preview: JPEG })).why, "no-answer");
  assert.equal(broken.calls.length, 2);
  assert.equal((await second.checkPicture!(null as unknown as { preview: string })).why, "bad-file");
});

test("checkPicture end to end over the fake provider: bytes and address, one request each; a hung request ends at the budget", async () => {
  const f = installFetch(() => answer(SIGNS));
  try {
    const checker = createMediaChecker(CONFIG);
    const address = "https://cdn.example.org/a.jpg";
    const byAddress = await checker.checkPicture!({ preview: address, lang: "de", itemId: "web:page", mediaIndex: 1 });
    assert.equal(f.calls.length, 1);
    assert.deepEqual(imagesOf(f.calls[0]!), [address], "the image part is the address itself");
    assert.match(textOf(f.calls[0]!), /in German\./);
    // round 2: `looks: 1` added (one look alone is a quiet panel line, never a badge).
    assert.deepEqual(byAddress.verdict, { mediaIndex: 1, type: "image", aiScore: 0.7, label: "possible_ai", reason: "left hand: six fingers that merge at the tips", provider: "vision", looks: 1 });
    const byBytes = await checker.checkPicture!({ preview: JPEG, lang: "de" });
    assert.deepEqual([byBytes.estimate, byBytes.verdict.label, byBytes.verdict.aiScore, byBytes.verdict.reason], ["signs", "possible_ai", 0.7, "left hand: six fingers that merge at the tips"]);
    assert.deepEqual(imagesOf(f.calls[1]!), [JPEG]);
    await checker.checkPicture!({ preview: address, lang: "de" });
    await checker.checkPicture!({ preview: JPEG, lang: "de" });
    assert.equal(f.calls.length, 2, "both stored");
    // two addresses of the same length that differ only in the middle are two pictures
    const long = (id: string) => `https://cdn.example.org/${"p".repeat(80)}/${id}/${"q".repeat(80)}.jpg`;
    await checker.checkPicture!({ preview: long("aaaa"), lang: "de" });
    await checker.checkPicture!({ preview: long("bbbb"), lang: "de" });
    assert.equal(f.calls.length, 4);
  } finally {
    f.restore();
  }
  const g = installFetch((_url, init) => hang(init));
  try {
    const checker = createMediaChecker(CONFIG, { pictureBudgetMs: 80 });
    assert.equal((await checker.checkPicture!({ preview: JPEG })).why, "no-answer");
    assert.equal((await checker.checkPicture!({ preview: JPEG })).why, "no-answer");
    assert.equal(g.calls.length, 2, "not stored → asked again");
  } finally {
    g.restore();
  }
});

// ── video frames in the reader's language ─────────────────────────────────────────────────────────────────────

test("checkFrames(frames, item, 'de'): the request asks for German, and the stored answer is kept per language", async () => {
  const f = installFetch(() => answer({ synthetic: 0.8, synthetic_reason: "Gesicht verformt sich zwischen den Bildern" }));
  try {
    const checker = createMediaChecker(CONFIG);
    const item: FeedItem = { id: "tiktok:v1", platform: "tiktok", author: { handle: "a" }, text: "", hashtags: [], media: [{ type: "video", url: "blob:v" }], scrapedAt: 0 };
    const frames = { itemId: item.id, mediaIndex: 0, frames: [JPEG, JPEG], t: [1, 2] };
    const de = await checker.checkFrames(frames, item, "de");
    assert.deepEqual([de.label, de.reason, de.type], ["possible_ai", "Gesicht verformt sich zwischen den Bildern", "video"]);
    assert.match(textOf(f.calls[0]!), /Write "synthetic_reason" in German\./);
    await checker.checkFrames(frames, item, "de");
    assert.equal(f.calls.length, 1, "same frames, same language → stored");
    await checker.checkFrames(frames, item, "en");
    assert.equal(f.calls.length, 2, "another language → asked again");
    assert.match(textOf(f.calls[1]!), /Write "synthetic_reason" in English\./);
    await checker.checkFrames(frames, item);
    assert.equal(f.calls.length, 2, "no language counts as English");
  } finally {
    f.restore();
  }
});

// ── Contra round 2: a generator mark is a statement, the kind gate, the feed look reads marks, the picture budget ─────

test("round 2, checkPicture: a known generator mark on a photo, illustration or render is 'said' and outranks the estimate", async () => {
  const signs = [{ where: "left hand", what: "six fingers" }];
  const check = (est: PictureEstimate) => createMediaChecker(CONFIG, { vision: fakeVision([est]) }).checkPicture!({ preview: JPEG, mediaIndex: 2 });

  const grok = await check({ verdict: "signs", signs, kind: "photo", mark: "Grok" });
  assert.deepEqual(grok.verdict, { mediaIndex: 2, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "visible-mark", quote: "Grok" } });
  assert.equal(mediaTier(grok.verdict), "said");
  assert.deepEqual([grok.estimate, grok.mark, grok.signs], ["signs", "Grok", signs], "what the model estimated is still reported beside it");
  // also without any sign: the mark was READ, it is not an estimate
  assert.deepEqual((await check({ verdict: "no_signs", signs: [], kind: "illustration", mark: "AI-generated" })).verdict.said, { by: "visible-mark", quote: "AI-generated" });
  assert.deepEqual((await check({ verdict: "cannot_tell", signs: [], kind: "render", mark: "made with Sora" })).verdict.said, { by: "visible-mark", quote: "made with Sora" });

  // a screenshot of a Grok chat shows the word "Grok" as app text → no statement; the same for every other kind and for no kind
  for (const kind of ["screenshot", "meme", "document", "chart", "other", undefined] as const) {
    const r = await check({ verdict: "no_signs", signs: [], kind, mark: "Grok" });
    assert.equal(r.verdict.said, undefined, String(kind));
    assert.equal(r.verdict.label, "no_signs", String(kind));
  }
  // "Groking" is not the generator's name
  const groking = await check({ verdict: "signs", signs, kind: "photo", mark: "Groking" });
  assert.deepEqual([groking.verdict.said, groking.verdict.label, groking.verdict.looks], [undefined, "possible_ai", 1]);
});

test("round 2, the kind gate: 'signs' on a drawn or rendered picture is 'cannot_tell'; a screenshot or meme needs two signs in different places", async () => {
  const one = [{ where: "left hand", what: "six fingers that merge" }];
  const two = [...one, { where: "shop sign", what: "letters are pseudo-writing" }];
  const samePlace = [...one, { where: "Left hand.", what: "a thumb on the wrong side" }];
  const cases: [Record<string, unknown>, PictureEstimate["verdict"], number][] = [
    [{ kind: "illustration", verdict: "signs", signs: two }, "cannot_tell", 0],
    [{ kind: "render", verdict: "signs", signs: two }, "cannot_tell", 0],
    [{ kind: "chart", verdict: "signs", signs: two }, "cannot_tell", 0],
    [{ kind: "document", verdict: "signs", signs: two }, "cannot_tell", 0],
    [{ kind: "meme", verdict: "signs", signs: one }, "cannot_tell", 0],
    [{ kind: "meme", verdict: "signs", signs: two }, "signs", 2],
    [{ kind: "screenshot", verdict: "signs", signs: one }, "cannot_tell", 0],
    [{ kind: "screenshot", verdict: "signs", signs: samePlace }, "cannot_tell", 0],
    [{ kind: "screenshot", verdict: "signs", signs: two }, "signs", 2],
    [{ kind: "photo", verdict: "signs", signs: one }, "signs", 1],
    [{ kind: "other", verdict: "signs", signs: one }, "signs", 1],
    [{ verdict: "signs", signs: one }, "signs", 1],
    [{ kind: "illustration", verdict: "no_signs" }, "no_signs", 0],
  ];
  for (const [raw, verdict, signs] of cases) {
    const est = pictureEstimate({ ...raw, mark: "Sora" });
    assert.deepEqual([est?.verdict, est?.signs.length, est?.mark], [verdict, signs, "Sora"], JSON.stringify(raw)); // the mark is kept in every case
  }
  // through the real request path too
  const f = installFetch(() => answer({ kind: "illustration", verdict: "signs", signs: two, mark: "Midjourney" }));
  try {
    assert.deepEqual(await createVision(CONFIG)!.lookPicture!(JPEG), { verdict: "cannot_tell", signs: [], kind: "illustration", mark: "Midjourney" });
  } finally {
    f.restore();
  }
});

const POST = (...urls: string[]): FeedItem => ({ id: "x:p", platform: "x", author: { handle: "a" }, text: "", hashtags: [], media: urls.map((url) => ({ type: "image" as const, url })), scrapedAt: 0 });

test("round 2, the feed look: the instruction asks for kind and mark per picture, and the answer lands on ImageVerdict", async () => {
  const f = installFetch(() =>
    answer({
      text: "",
      description: "two pictures",
      synthetic: 0.7,
      synthetic_reason: "six fingers",
      images: [
        { synthetic: 0.7, reason: "six fingers", kind: "photo", mark: "  Grok \n" },
        { synthetic: 0.1, reason: "", kind: "poster", mark: "" },
      ],
    }),
  );
  try {
    const r = await createVision(CONFIG)!.look(POST("https://img.example/r2-a.jpg", "https://img.example/r2-b.jpg"));
    assert.deepEqual(r?.images, [
      { mediaIndex: 0, type: "image", synthetic: 0.7, reason: "six fingers", kind: "photo", mark: "Grok" },
      { mediaIndex: 1, type: "image", synthetic: 0.1, reason: undefined }, // an unknown kind and an empty mark are simply missing
    ]);
    const body = bodyOf(f.calls[0]!);
    assert.equal(body.max_tokens, 560);
    const text = textOf(f.calls[0]!);
    assert.match(text, /"kind":"photo\|screenshot\|meme\|illustration\|render\|chart\|document\|other","mark":"<a visible watermark or label that names the picture's origin/);
    assert.match(text, /- "mark": copy only what is visibly written as a watermark or origin label\. Never guess a generator from the style\./);
    assert.match(text, /Ignore watermarks, usernames and UI chrome/, "the mark goes into `mark`, never into `text`");
    assert.equal(text, prompt("en"), "the exported instruction is the one that is sent");
  } finally {
    f.restore();
  }
  // a mark longer than sixty characters is cut; a mark without a per-picture list is not attributed
  const g = installFetch(() => answer({ text: "", description: "x", synthetic: 0.2, images: [{ synthetic: 0.2, mark: "AI-generated " + "x".repeat(80) }] }));
  try {
    const r = await createVision(CONFIG)!.look(POST("https://img.example/r2-c.jpg"));
    assert.equal(r?.images?.[0]?.mark?.length, 60);
  } finally {
    g.restore();
  }
  const h = installFetch(() => answer({ text: "", description: "x", synthetic: 0.2, mark: "Grok", kind: "photo" }));
  try {
    const r = await createVision(CONFIG)!.look(POST("https://img.example/r2-d.jpg"));
    assert.deepEqual(r?.images, [{ mediaIndex: 0, type: "image", synthetic: 0.2, reason: undefined }]);
  } finally {
    h.restore();
  }
});

/** A picture budget that says yes or no and writes down what it was asked for. */
const budget = (allow: boolean) => {
  const taken: number[] = [];
  return { taken, take: (pictures: number) => (taken.push(pictures), allow) };
};

test("round 2, a budget that says no: zero requests on every path, the documented 'no answer', and nothing is stored", async () => {
  const f = installFetch(() => {
    throw new Error("no request expected");
  });
  try {
    const no = budget(false);
    const vision = createVision({ ...CONFIG, pictureBudget: no })!;
    const post = POST("https://img.example/b-1.jpg", "https://img.example/b-2.jpg");
    assert.equal(await vision.look(post), undefined);
    assert.equal(await vision.look(post), undefined);
    assert.equal(await vision.lookPicture!(JPEG), undefined);
    assert.equal(await vision.lookFrames!([JPEG, JPEG]), undefined);
    assert.equal(await vision.readFrames!([JPEG]), undefined);
    assert.deepEqual(no.taken, [2, 2, 1, 1, 1], "asked every time: a refusal is never cached");
    // the callers turn that into their own "no answer"
    const checker = createMediaChecker({ ...CONFIG, pictureBudget: no });
    assert.deepEqual((await checker.checkItem(post)).map((v) => v.label), ["unknown", "unknown"]);
    const single = await checker.checkPicture!({ preview: JPEG });
    assert.deepEqual([single.estimate, single.why, single.verdict.label], ["not_checked", "no-answer", "unknown"]);
    assert.equal((await checker.checkFrames({ itemId: "x:p", mediaIndex: 0, frames: [JPEG], t: [0] })).label, "unknown");
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
  // nothing was stored: with a budget that says yes the same object asks the provider
  let allow = false;
  const g = installFetch(() => answer({ text: "", description: "x", synthetic: 0.1 }));
  try {
    const vision = createVision({ ...CONFIG, pictureBudget: { take: () => allow } })!;
    const post = POST("https://img.example/b-3.jpg");
    assert.equal(await vision.look(post), undefined);
    allow = true;
    assert.equal((await vision.look(post))?.synthetic, 0.1);
    assert.equal(g.calls.length, 1);
  } finally {
    g.restore();
  }
});

test("round 2, a budget that counts: look takes one per picture, a cache hit takes nothing, a retry is the same picture", async () => {
  const yes = budget(true);
  const f = installFetch(() => answer({ text: "", description: "x", synthetic: 0.1, images: [{ synthetic: 0.1 }, { synthetic: 0.1 }] }));
  try {
    const vision = createVision({ ...CONFIG, pictureBudget: yes })!;
    const post = POST("https://img.example/c-1.jpg", "https://img.example/c-2.jpg", "https://img.example/c-3.jpg");
    await vision.look(post);
    assert.deepEqual(yes.taken, [2], "two pictures are sent (the limit per post) → 2");
    await vision.look(post);
    assert.deepEqual(yes.taken, [2], "the same pictures again → served from the cache, nothing taken");
    assert.equal(f.calls.length, 1);
    await vision.lookFrames!([JPEG, JPEG, JPEG]);
    await vision.readFrames!([JPEG, JPEG]);
    assert.deepEqual(yes.taken, [2, 1, 1], "a set of stills is one request → 1");
    // nothing to look at → nothing taken
    await vision.look(POST());
    await vision.lookPicture!("blob:https://example.org/1");
    await vision.lookFrames!([]);
    assert.deepEqual(yes.taken, [2, 1, 1]);
  } finally {
    f.restore();
  }
  // Changed on purpose (review; was "one take", [2, [1]]): the feed look's quick retry after a failure is a second paid
  // request (a first attempt can fail after the provider did the work), so it asks the budget again.
  let n = 0;
  const flaky = installFetch(() => (n++ === 0 ? json({ error: { message: "upstream hiccup" } }, 502) : answer({ text: "", description: "x", synthetic: 0.1 })));
  try {
    const once = budget(true);
    assert.equal((await createVision({ ...CONFIG, pictureBudget: once })!.look(POST("https://img.example/c-4.jpg")))?.synthetic, 0.1);
    assert.deepEqual([flaky.calls.length, once.taken], [2, [1, 1]]);
  } finally {
    flaky.restore();
  }
  // lookPicture: the JSON-mode retry is the same picture → 1, not 2
  const g = installFetch((_url, init) => (JSON.parse(String(init.body)).response_format ? json({ error: { message: "response_format is not supported" } }, 400) : answer(SIGNS)));
  try {
    const once = budget(true);
    const vision = createVision({ ...CONFIG, pictureBudget: once })!;
    assert.equal((await vision.lookPicture!(JPEG))?.verdict, "signs");
    assert.equal(g.calls.length, 2, "two requests …");
    assert.deepEqual(once.taken, [1], "… one picture");
    // checkPicture stores the answer per picture: the second call asks neither the provider nor the budget
    const checker = createMediaChecker({ ...CONFIG, pictureBudget: once });
    await checker.checkPicture!({ preview: picture(7) });
    await checker.checkPicture!({ preview: picture(7) });
    assert.deepEqual(once.taken, [1, 1]);
  } finally {
    g.restore();
  }
});

test("round 2, a budget that throws counts as no: a paid request is never sent on an unclear answer", async () => {
  const f = installFetch(() => {
    throw new Error("no request expected");
  });
  try {
    const vision = createVision({ ...CONFIG, pictureBudget: { take: () => { throw new Error("storage gone"); } } })!;
    assert.equal(await vision.lookPicture!(JPEG), undefined);
    assert.equal(await vision.look(POST("https://img.example/d-1.jpg")), undefined);
    assert.equal(f.calls.length, 0);
  } finally {
    f.restore();
  }
});

// ── review round ─────────────────────────────────────────────────────────────────────────

test("review: the feed look's retry is dropped when the budget refuses it; nothing is stored", async (t) => {
  t.mock.method(console, "warn", () => {});
  let calls = 0;
  const failing = installFetch(() => {
    calls++;
    return json({ error: { message: "upstream hiccup" } }, 502);
  });
  try {
    // A budget that allows exactly one take per call of `look`.
    const taken: number[] = [];
    let left = 1;
    const oneTake = { taken, take: (pictures: number) => (taken.push(pictures), left-- > 0) };
    const vision = createVision({ ...CONFIG, pictureBudget: oneTake })!;
    const post = POST("https://img.example/retry-refused.jpg");
    assert.equal(await vision.look(post), undefined);
    assert.equal(calls, 1, "one paid request, no retry");
    assert.deepEqual(taken, [1, 1], "the retry asked and was refused");
    // Nothing was stored: the next call asks the budget again (and is refused before any request).
    assert.equal(await vision.look(post), undefined);
    assert.deepEqual(taken, [1, 1, 1]);
    assert.equal(calls, 1);
  } finally {
    failing.restore();
  }
});

test("review: a mark that denies it is no statement; the estimate stands", () => {
  const denied = pictureVerdict({ verdict: "no_signs", signs: [], kind: "photo", mark: "100% human made - not AI-generated" });
  assert.equal(denied.label, "no_signs");
  assert.equal(denied.said, undefined);
  for (const mark of ["Imagen: EFE", "Gemini Observatory/NSF", "Meta AI Research", "Not AI-generated"]) {
    assert.equal(pictureVerdict({ verdict: "no_signs", signs: [], kind: "photo", mark }).said, undefined, mark);
  }
  // A real generator mark is still a statement that outranks the estimate.
  assert.deepEqual(pictureVerdict({ verdict: "no_signs", signs: [], kind: "photo", mark: "Grok" }).said, { by: "visible-mark", quote: "Grok" });
});

// ── the confirm look ─────────────────────────────────────────────────────────────────────────────────────────

const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
const OPENAI_CONFIG = { mode: "jev" as const, visionApiUrl: OPENAI_CHAT, visionApiKey: "sk-test" };
const modelOf = (call: { init: RequestInit }) => (JSON.parse(String(call.init.body)) as { model: string }).model;

test("confirmPrompt: the single-picture instruction, then rules 9 and 10, in the reader's language", () => {
  for (const [lang, name] of [["de", "German"], ["en", "English"], [undefined, "English"]] as const) {
    const text = confirmPrompt(lang);
    assert.ok(text.startsWith(picturePrompt(lang) + "\n9. Before you answer \"signs\", test every defect you found against ordinary causes:"), String(lang));
    assert.match(text, new RegExp(`7\\. Write "where" and "what" in ${name}\\.`));
    assert.match(text, /panorama, HDR or night-mode stitching \(doubled or cut-off people and edges\)/);
    assert.match(text, /If one of these can explain the defect, it is not a sign: leave it out\./);
    assert.ok(text.endsWith('\n10. A wrong "signs" on a real photo is the worst answer. When in doubt, answer "cannot_tell".'), String(lang));
    assert.equal(text.match(/^\d+\. /gm)?.length, 10, "ten numbered rules, none twice");
  }
  // the reader never gets a share of certainty from it: rule 6 of the single-picture instruction still stands
  assert.match(confirmPrompt("en"), /Never give a probability, a percentage or a word of certainty/);
  // it is not told what the first look said
  assert.doesNotMatch(confirmPrompt("en"), /first look|already flagged|another model/i);
});

test("confirm look on another endpoint: the vision model itself, the confirm instruction, the same request shape and the same reading", async () => {
  const f = installFetch(() => answer({ kind: "photo", verdict: "signs", signs: [{ where: " left hand ", what: "six fingers that merge at the tips" }], mark: "" }));
  try {
    const vision = createVision(CONFIG)!;
    const r = await vision.lookPicture!(JPEG, "de", { confirm: true });
    assert.deepEqual(r, { verdict: "signs", signs: [{ where: "left hand", what: "six fingers that merge at the tips" }], kind: "photo", mark: undefined });
    assert.equal(f.calls.length, 1);
    assert.equal(modelOf(f.calls[0]!), DEFAULT_MODEL, "no stronger model outside OpenAI: the vision model is asked again");
    assert.equal(textOf(f.calls[0]!), confirmPrompt("de"));
    assert.deepEqual(imagesOf(f.calls[0]!), [JPEG]);
    const body = bodyOf(f.calls[0]!);
    assert.equal(body.max_tokens, 300);
    assert.deepEqual(body.response_format, { type: "json_object" });
    // a plain look and `confirm: false` send the single-picture instruction, as before
    await vision.lookPicture!(JPEG, "de");
    await vision.lookPicture!(JPEG, "de", { confirm: false });
    await vision.lookPicture!(JPEG, "de", {});
    assert.deepEqual(f.calls.slice(1).map((c) => textOf(c) === picturePrompt("de")), [true, true, true]);
  } finally {
    f.restore();
  }
  // the kind gate applies to the confirm look unchanged
  const g = installFetch(() => answer({ kind: "illustration", verdict: "signs", signs: SIGNS.signs, mark: "" }));
  try {
    assert.equal((await createVision(CONFIG)!.lookPicture!(JPEG, "en", { confirm: true }))?.verdict, "cannot_tell");
  } finally {
    g.restore();
  }
});

test("confirm look on another endpoint: a 403 or 404 for one picture does not switch the confirm look off (there is no separate confirm model to lose)", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const status of [403, 404]) {
    const yes = budget(true);
    let n = 0;
    // a gateway refuses ONE request (for example a moderation refusal of that picture); the model is the vision model, which works
    const f = installFetch(() => (n++ === 0 ? json({ error: { message: "Your input was flagged by moderation" } }, status) : answer(SIGNS)));
    try {
      const vision = createVision({ ...CONFIG, pictureBudget: yes })!;
      assert.equal(await vision.lookPicture!(JPEG, "en", { confirm: true }), undefined, String(status));
      assert.equal((await vision.lookPicture!(picture(2), "en", { confirm: true }))?.verdict, "signs", "the next picture gets its confirm look");
      assert.deepEqual([f.calls.map(modelOf), yes.taken], [[DEFAULT_MODEL, DEFAULT_MODEL], [1, 1]]);
    } finally {
      f.restore();
    }
  }
});

test("confirm look and the budget: one take per look; a refusal means no request and no answer", async () => {
  const yes = budget(true);
  const f = installFetch(() => answer(SIGNS));
  try {
    const vision = createVision({ ...CONFIG, pictureBudget: yes })!;
    assert.equal((await vision.lookPicture!(JPEG, "en", { confirm: true }))?.verdict, "signs");
    assert.deepEqual([f.calls.length, yes.taken], [1, [1]]);
    // an input that is no picture takes nothing
    assert.equal(await vision.lookPicture!("blob:https://example.org/1", "en", { confirm: true }), undefined);
    assert.deepEqual([f.calls.length, yes.taken], [1, [1]]);
  } finally {
    f.restore();
  }
  const none = installFetch(() => {
    throw new Error("no request expected");
  });
  try {
    const no = budget(false);
    const vision = createVision({ ...CONFIG, pictureBudget: no })!;
    assert.equal(await vision.lookPicture!(JPEG, "en", { confirm: true }), undefined);
    assert.equal(await vision.lookPicture!(JPEG, "en", { confirm: true }), undefined);
    assert.deepEqual([none.calls.length, no.taken], [0, [1, 1]], "asked every time: a refusal is never remembered");
  } finally {
    none.restore();
  }
});

test("confirm look: a key without access to the confirm model (404 or 403) gets no answer, and no confirm look is sent or counted after that; a plain look still works", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const status of [404, 403]) {
    resetProviderMemory();
    const yes = budget(true);
    const f = installFetch((_url, init) => {
      const model = (JSON.parse(String(init.body)) as { model: string }).model;
      if (model === OPENAI_CONFIRM_MODEL) return json({ error: { message: `The model \`${model}\` does not exist or you do not have access to it.`, type: "invalid_request_error", param: null, code: "model_not_found" } }, status);
      return answer(SIGNS);
    });
    try {
      const vision = createVision({ ...OPENAI_CONFIG, pictureBudget: yes })!;
      assert.equal(await vision.lookPicture!(JPEG, "en", { confirm: true }), undefined, String(status));
      assert.deepEqual([f.calls.map(modelOf), yes.taken], [[OPENAI_CONFIRM_MODEL], [1]], "one request: a missing model is not repaired or retried");
      assert.equal(await vision.lookPicture!(picture(2), "en", { confirm: true }), undefined);
      assert.equal(await vision.lookPicture!(picture(3), "de", { confirm: true }), undefined);
      assert.deepEqual([f.calls.length, yes.taken], [1, [1]], "nothing sent, nothing taken from the budget");
      // the plain single-picture look runs on the vision model and is not touched
      assert.equal((await vision.lookPicture!(JPEG, "en"))?.verdict, "signs");
      assert.deepEqual([f.calls.map(modelOf), yes.taken], [[OPENAI_CONFIRM_MODEL, OPENAI_MODELS.vision], [1, 1]]);
      // per Vision object: a new one (the service worker started again) tries once more
      const again = createVision({ ...OPENAI_CONFIG, pictureBudget: yes })!;
      assert.equal(await again.lookPicture!(JPEG, "en", { confirm: true }), undefined);
      assert.equal(f.calls.length, 3);
    } finally {
      f.restore();
    }
  }
  // any other failure (a 500, a timeout) is no answer for this picture only: the next confirm look is sent
  resetProviderMemory();
  let n = 0;
  const flaky = installFetch(() => (n++ === 0 ? json({ error: { message: "The server had an error" } }, 500) : answer(SIGNS)));
  try {
    const vision = createVision(OPENAI_CONFIG)!;
    assert.equal(await vision.lookPicture!(JPEG, "en", { confirm: true }), undefined);
    assert.equal((await vision.lookPicture!(JPEG, "en", { confirm: true }))?.verdict, "signs");
    assert.deepEqual(flaky.calls.map(modelOf), [OPENAI_CONFIRM_MODEL, OPENAI_CONFIRM_MODEL]);
  } finally {
    flaky.restore();
  }
});

test("checkPicture({ confirm: true }): asks the confirm look; plain and confirm answers for the same picture are stored apart", async () => {
  const signs = [{ where: "left hand", what: "six fingers" }];
  const vision = fakeVision([{ verdict: "no_signs", signs: [], kind: "photo" }, { verdict: "signs", signs, kind: "photo" }]);
  const checker = createMediaChecker(CONFIG, { vision });

  const plain = await checker.checkPicture!({ preview: picture(1), lang: "en", itemId: "x:1", mediaIndex: 0 });
  assert.equal(plain.estimate, "no_signs");
  const confirmed = await checker.checkPicture!({ preview: picture(1), lang: "en", itemId: "x:1", mediaIndex: 0, confirm: true });
  assert.equal(confirmed.estimate, "signs", "the stored plain answer is not handed out as the confirm look's");
  assert.deepEqual(vision.calls, [{ image: picture(1), lang: "en" }, { image: picture(1), lang: "en", opts: { confirm: true } }]);
  // the verdict is an ordinary one-look estimate; the glue folds it into the feed look's (`mergeVerdicts`)
  assert.deepEqual(confirmed.verdict, { mediaIndex: 0, type: "image", aiScore: 0.7, label: "possible_ai", reason: "left hand: six fingers", provider: "vision", looks: 1 });

  // both are stored: neither is asked again, and each call gets its own answer back
  assert.equal((await checker.checkPicture!({ preview: picture(1), lang: "en" })).estimate, "no_signs");
  assert.equal((await checker.checkPicture!({ preview: picture(1), lang: "en", confirm: true, mediaIndex: 3 })).verdict.mediaIndex, 3);
  assert.equal(vision.calls.length, 2);
  // per language, as the plain look
  await checker.checkPicture!({ preview: picture(1), lang: "de", confirm: true });
  assert.deepEqual(vision.calls[2], { image: picture(1), lang: "de", opts: { confirm: true } });
  // only the boolean true asks for it (the request comes over a message channel)
  await checker.checkPicture!({ preview: picture(9), lang: "en", confirm: "yes" as unknown as true });
  assert.deepEqual(vision.calls[3], { image: picture(9), lang: "en" });
});

test("checkPicture({ confirm: true }): no answer is never stored, and Local mode sends nothing", async () => {
  const vision = fakeVision([undefined, { verdict: "cannot_tell", signs: [], kind: "photo" }]);
  const checker = createMediaChecker(CONFIG, { vision });
  const first = await checker.checkPicture!({ preview: JPEG, confirm: true });
  assert.deepEqual([first.estimate, first.why], ["not_checked", "no-answer"]);
  const second = await checker.checkPicture!({ preview: JPEG, confirm: true });
  assert.deepEqual([second.estimate, second.verdict.label], ["cannot_tell", "unknown"], "asked again; 'cannot tell' is no estimate and changes nothing on the page");
  assert.equal(vision.calls.length, 2);
  const local = await checker.checkPicture!({ preview: picture(4), confirm: true }, { model: false });
  assert.deepEqual([local.estimate, local.why], ["not_checked", "needs-cloud"]);
  assert.equal(vision.calls.length, 2);
});
