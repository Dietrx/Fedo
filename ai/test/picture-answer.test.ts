/**
 * Contra: "Check for AI" on a picture the reader opened (ai/picture-answer.ts). A fake `look` stands in for the model (no
 * network); the provider part at the end uses the fake fetch. THE PIN recomputes the shipped rule over the stored answers of
 * the measurement (eval/pictures) and asserts fixed literals: a rule change makes it fail instead of rewriting the numbers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIXTURE_PICTURE_ANSWERS, type AnalyzerConfig, type PictureCheckRequest } from "@contracts";
import { agreedMark, createPictureAnswerer, HAND_DEADLINE_MS, HAND_LOOKS, looksFromRaw, MEASURED, settle, type HandLook } from "../picture-answer";
import { chatCompletion, OPENAI_CONFIRM_MODEL, OPENAI_MODELS, resetProviderMemory } from "../provider";
import { confirmPrompt, handPrompt, inventoryPrompt, prompt, rawLook, type Api } from "../vision";
import { chat, installFetch, json } from "./fake-fetch";

const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
const CONFIG: AnalyzerConfig = { mode: "jev", visionApiUrl: OPENAI_CHAT, visionApiKey: "sk-test" };
const JPEG = "data:image/jpeg;base64,/9j/AAAA";
const picture = (n: number) => `data:image/jpeg;base64,/9j/${"A".repeat(120)}${n}`;
const NOW = 1_000_000;
const clock = () => NOW;

/** The describing look's raw answer (the feed instruction's JSON, one picture). */
const hand = (o: { synthetic?: number; reason?: string; kind?: string; mark?: string; description?: string; text?: string } = {}) =>
  JSON.stringify({
    text: o.text ?? "",
    description: o.description ?? "A street at night in the rain.",
    synthetic: o.synthetic ?? 0.1,
    synthetic_reason: o.reason ?? "",
    images: [{ synthetic: o.synthetic ?? 0.1, reason: o.reason ?? "", kind: o.kind ?? "photo", mark: o.mark ?? "" }],
  });
/** The confirm look's raw answer (the single-picture JSON). */
const defects = (o: { verdict?: string; signs?: { where: string; what: string }[]; kind?: string; mark?: string } = {}) =>
  JSON.stringify({ kind: o.kind ?? "photo", verdict: o.verdict ?? "no_signs", signs: o.signs ?? [], mark: o.mark ?? "" });

type Reply = string | "hang" | "reject";
interface LookCall {
  model: string;
  which: string;
  image: string;
  lang?: string;
  timeoutMs?: number;
}
/** A `rawLook` stand-in: answers per look from `replies` (missing = never answers) and records every call. */
function fakeLook(replies: Partial<Record<HandLook, Reply>>) {
  const calls: LookCall[] = [];
  const look: typeof rawLook = (api, which, image, lang, opts) => {
    calls.push({ model: api.model, which, image, lang, timeoutMs: opts?.timeoutMs });
    const r = replies[which as HandLook];
    if (r === undefined || r === "hang") return new Promise(() => {});
    if (r === "reject") return Promise.reject(new Error("vision 500: The server had an error"));
    return Promise.resolve({ text: r });
  };
  return { look, calls };
}
const budget = (allow: boolean) => {
  const taken: number[] = [];
  return { taken, take: (n: number) => (taken.push(n), allow) };
};
const req = (over: Partial<PictureCheckRequest> = {}): PictureCheckRequest => ({ preview: JPEG, lang: "en", explain: true, ...over });
/** Lets every promise that can settle now settle (setImmediate is not among the mocked timers). */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
const quiet = (t:{ mock: { method: (o: object, name: string, impl: () => void) => unknown } }) => {
  t.mock.method(console, "debug", () => {});
  t.mock.method(console, "warn", () => {});
};

async function check(replies: Partial<Record<HandLook, Reply>>, over: Partial<PictureCheckRequest> = {}) {
  const f = fakeLook(replies);
  const r = await createPictureAnswerer(CONFIG, { look: f.look, now: clock }).answer(req(over));
  return { r, a: r.answer!, calls: f.calls };
}

// ── the requests ─────────────────────────────────────────────────────────────────────────────────────────────────

test("two looks start in the same tick, 'hand' and 'confirm', both on the api's own (fast) model, with the time left minus 400 ms", async (t) => {
  quiet(t);
  const f = fakeLook({ hand: hand(), confirm: defects() });
  const answerer = createPictureAnswerer(CONFIG, { look: f.look, now: clock });
  const pending = answerer.answer(req({ lang: "de", deadlineAt: NOW + 5_000 }));
  // nothing awaited yet: both requests are already out
  assert.deepEqual(f.calls.map((c) => c.which), ["hand", "confirm"]);
  assert.deepEqual(f.calls.map((c) => c.model), [OPENAI_MODELS.vision, OPENAI_MODELS.vision]);
  assert.ok(f.calls.every((c) => c.model !== OPENAI_CONFIRM_MODEL), "never the confirm model");
  assert.deepEqual(f.calls.map((c) => c.timeoutMs), [4_600, 4_600]);
  assert.deepEqual(f.calls.map((c) => [c.image, c.lang]), [[JPEG, "de"], [JPEG, "de"]]);
  assert.equal((await pending).answer?.outcome, "cannot_tell");
  // no deadline sent: 10 s from arrival
  const g = fakeLook({ hand: hand(), confirm: defects() });
  await createPictureAnswerer(CONFIG, { look: g.look, now: clock }).answer(req());
  assert.deepEqual(g.calls.map((c) => c.timeoutMs), [HAND_DEADLINE_MS - 400, HAND_DEADLINE_MS - 400]);
  assert.equal(HAND_LOOKS[0], "hand", "the first look must be the describing one");
});

// ── outcomes ─────────────────────────────────────────────────────────────────────────────────────────────────────

test("the describing look on a PHOTO: a flaw with a reason counts → probably, the sign has no place", async (t) => {
  quiet(t);
  const { r, a } = await check({ hand: hand({ synthetic: 0.7, reason: "six fingers on the raised hand" }), confirm: defects() });
  assert.equal(a.outcome, "probably");
  assert.deepEqual(a.looks, [
    { look: "describe", result: "signs", signs: [{ what: "six fingers on the raised hand" }] },
    { look: "defects", result: "none" },
  ]);
  assert.equal("where" in a.looks[0]!.signs![0]!, false);
  assert.deepEqual(a.evidence, []);
  assert.equal(a.kind, "photo");
  assert.equal(a.description, "A street at night in the rain.");
  assert.deepEqual(a.test, MEASURED["hand+confirm"]);
  assert.equal(a.why, undefined);
  assert.deepEqual([r.estimate, r.why, r.kind, r.mark], ["signs", undefined, "photo", undefined]);
  assert.deepEqual(r.verdict, { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" });
});

test("the describing look on a 3D render: shown as `noted`, never counted → cannot tell", async (t) => {
  quiet(t);
  const { a } = await check({ hand: hand({ synthetic: 0.9, reason: "gears merge into the frame", kind: "render" }), confirm: defects({ verdict: "cannot_tell", kind: "render" }) });
  assert.equal(a.outcome, "cannot_tell");
  assert.deepEqual(a.looks, [
    { look: "describe", result: "cannot_tell", noted: "gears merge into the frame" },
    { look: "defects", result: "cannot_tell" },
  ]);
  assert.equal(a.kind, "render");
  // the same on a drawing
  const drawn = await check({ hand: hand({ synthetic: 0.9, reason: "the hand has six fingers", kind: "illustration" }), confirm: defects({ kind: "illustration" }) });
  assert.equal(drawn.a.outcome, "cannot_tell");
  assert.equal(drawn.a.looks[0]!.noted, "the hand has six fingers");
});

test("the describing look on any other kind: cannot tell, no `noted`", async (t) => {
  quiet(t);
  const { a } = await check({ hand: hand({ synthetic: 0.9, reason: "letters melt into each other", kind: "other" }), confirm: defects({ verdict: "cannot_tell", kind: "other" }) });
  assert.equal(a.outcome, "cannot_tell");
  assert.deepEqual(a.looks[0], { look: "describe", result: "cannot_tell" });
  // a score without a reason is no flaw at all
  const bare = await check({ hand: hand({ synthetic: 0.9, reason: "" }), confirm: defects() });
  assert.deepEqual(bare.a.looks[0], { look: "describe", result: "none" });
  assert.equal(bare.a.outcome, "cannot_tell");
});

test("the confirm look: its kind gate stands (signs on a drawing → cannot tell); located signs on a photo → probably", async (t) => {
  quiet(t);
  const signs = [{ where: "left hand", what: "six fingers that merge at the tips" }];
  const drawn = await check({ hand: hand({ kind: "illustration" }), confirm: defects({ verdict: "signs", signs, kind: "illustration" }) });
  assert.equal(drawn.a.outcome, "cannot_tell");
  assert.deepEqual(drawn.a.looks, [
    { look: "describe", result: "none" },
    { look: "defects", result: "cannot_tell" },
  ]);
  const photo = await check({ hand: hand(), confirm: defects({ verdict: "signs", signs }) });
  assert.equal(photo.a.outcome, "probably");
  assert.deepEqual(photo.a.looks[1], { look: "defects", result: "signs", signs });
  assert.equal(photo.r.estimate, "signs");
});

test("a generator's mark: both looks read it → yes with the mark as evidence; spelling may differ", async (t) => {
  quiet(t);
  const both = await check({ hand: hand({ mark: "Grok" }), confirm: defects({ mark: "Grok" }) });
  assert.equal(both.a.outcome, "yes");
  assert.deepEqual(both.a.evidence, [{ by: "visible-mark", quote: "Grok" }]);
  assert.deepEqual(both.a.looks, [
    { look: "describe", result: "none", mark: "Grok" },
    { look: "defects", result: "none", mark: "Grok" },
  ]);
  assert.equal(both.r.mark, "Grok");
  const spelled = await check({ hand: hand({ mark: "Grok" }), confirm: defects({ mark: "GROK" }) });
  assert.equal(spelled.a.outcome, "yes");
  assert.deepEqual(spelled.a.evidence, [{ by: "visible-mark", quote: "Grok" }], "the first look's spelling");
});

test("a generator's mark: one look only, or two different marks → probably, no evidence, the look carries its mark", async (t) => {
  quiet(t);
  const one = await check({ hand: hand({ mark: "Grok" }), confirm: defects() });
  assert.equal(one.a.outcome, "probably");
  assert.deepEqual(one.a.evidence, []);
  assert.deepEqual(one.a.looks[0], { look: "describe", result: "none", mark: "Grok" });
  assert.equal(one.r.mark, undefined, "no mark two looks agree on");
  const two = await check({ hand: hand({ mark: "Grok" }), confirm: defects({ mark: "Sora" }) });
  assert.equal(two.a.outcome, "probably");
  assert.deepEqual(two.a.evidence, []);
  assert.equal(agreedMark(two.a.looks), undefined);
});

test("a generator's mark on a screenshot is no mark at all", async (t) => {
  quiet(t);
  const { r, a } = await check({ hand: hand({ mark: "Grok", kind: "screenshot" }), confirm: defects({ mark: "Grok", kind: "screenshot" }) });
  assert.equal(a.outcome, "cannot_tell");
  assert.deepEqual(a.evidence, []);
  assert.ok(a.looks.every((l) => l.mark === undefined));
  assert.equal(r.mark, undefined);
});

test("evidence sent with the request and both looks hanging → yes at the deadline, two no_answer looks", async (t) => {
  quiet(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fakeLook({ hand: "hang", confirm: "hang" });
  const pending = createPictureAnswerer(CONFIG, { look: f.look, now: clock }).answer(req({ evidence: [{ by: "author", quote: "#aiart" }] }));
  t.mock.timers.tick(HAND_DEADLINE_MS - 400);
  const r = await pending;
  assert.equal(r.answer!.outcome, "yes");
  assert.deepEqual(r.answer!.evidence, [{ by: "author", quote: "#aiart" }]);
  assert.deepEqual(r.answer!.looks, [
    { look: "describe", result: "no_answer" },
    { look: "defects", result: "no_answer" },
  ]);
  assert.equal(r.answer!.why, undefined);
  assert.deepEqual([r.estimate, r.why], ["not_checked", "no-answer"], "older readers: limit and timeout arrive as no-answer");
});

test("a look that fails and one that answers 'none' → cannot tell, one no_answer", async (t) => {
  quiet(t);
  const { a } = await check({ hand: "reject", confirm: defects() });
  assert.equal(a.outcome, "cannot_tell");
  assert.deepEqual(a.looks, [
    { look: "describe", result: "no_answer" },
    { look: "defects", result: "none" },
  ]);
});

test("both looks late → not checked, timeout (the canned answer of the fixtures)", async (t) => {
  quiet(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fakeLook({ hand: "hang", confirm: "hang" });
  const pending = createPictureAnswerer(CONFIG, { look: f.look, now: clock }).answer(req());
  t.mock.timers.tick(HAND_DEADLINE_MS - 400);
  const r = await pending;
  assert.deepEqual(r.answer, FIXTURE_PICTURE_ANSWERS.timeout);
  assert.deepEqual([r.estimate, r.why], ["not_checked", "no-answer"]);
});

test("both looks fail → not checked, no-answer; an unreadable answer is no answer", async (t) => {
  quiet(t);
  const { r, a } = await check({ hand: "reject", confirm: "reject" });
  assert.deepEqual(a, { outcome: "not_checked", why: "no-answer", evidence: [], looks: [{ look: "describe", result: "no_answer" }, { look: "defects", result: "no_answer" }] });
  assert.deepEqual([r.estimate, r.why], ["not_checked", "no-answer"]);
  const garbled = await check({ hand: "Sorry, I cannot help with that.", confirm: '{"verdict":"maybe"}' });
  assert.equal(garbled.a.outcome, "not_checked");
  assert.equal(garbled.a.why, "no-answer");
});

test("looksFromRaw: the order decides the looks; description and text are one line, cut", () => {
  const long = "word ".repeat(100);
  const read = looksFromRaw({ hand: hand({ description: `A  man\nat a lectern. ${long}`, text: `HAPPY\n\nBIRTHDAY ${long}` }), confirm: undefined });
  assert.deepEqual(read.looks, [
    { look: "describe", result: "none" },
    { look: "defects", result: "no_answer" },
  ]);
  assert.ok(read.description!.startsWith("A man at a lectern.") && read.description!.length <= 160);
  assert.ok(read.text!.startsWith("HAPPY BIRTHDAY") && read.text!.length <= 300);
  assert.deepEqual(looksFromRaw({}, []), { looks: [] });
  // the kind falls back to the confirm look's when the describing look named none
  const noKind = looksFromRaw({ hand: JSON.stringify({ text: "", description: "", synthetic: 0.1, synthetic_reason: "" }), confirm: defects({ kind: "meme" }) });
  assert.equal(noKind.kind, "meme");
  // inventory is read like the confirm look
  assert.deepEqual(looksFromRaw({ inventory: defects({ verdict: "signs", signs: [{ where: "left hand", what: "six fingers" }] }) }, ["inventory"]).looks, [{ look: "inventory", result: "signs", signs: [{ where: "left hand", what: "six fingers" }] }]);
});

// ── gates ────────────────────────────────────────────────────────────────────────────────────────────────────────

test("Local mode (`model: false`): no request; needs Cloud mode, or yes when the post's evidence was sent", async (t) => {
  quiet(t);
  const f = fakeLook({ hand: hand(), confirm: defects() });
  const yes = budget(true);
  const answerer = createPictureAnswerer({ ...CONFIG, pictureBudget: yes }, { look: f.look, now: clock });
  const plain = await answerer.answer(req(), { model: false });
  assert.deepEqual(plain.answer, FIXTURE_PICTURE_ANSWERS.needsCloud);
  assert.deepEqual([plain.estimate, plain.why], ["not_checked", "needs-cloud"]);
  const stated = await answerer.answer(req({ evidence: [{ by: "author", quote: "#aiart" }] }), { model: false });
  assert.equal(stated.answer!.outcome, "yes");
  assert.deepEqual(stated.answer!.evidence, [{ by: "author", quote: "#aiart" }]);
  assert.deepEqual(stated.answer!.looks, []);
  assert.deepEqual([f.calls.length, yes.taken], [0, []]);
});

test("no picture → bad-file; no picture endpoint in the build → setup; never a request", async (t) => {
  quiet(t);
  const f = fakeLook({ hand: hand(), confirm: defects() });
  const answerer = createPictureAnswerer(CONFIG, { look: f.look, now: clock });
  for (const preview of [undefined, "", "blob:https://x.com/1", "http://example.org/a.jpg", "data:image/gif;base64,R0lG"]) {
    const r = await answerer.answer(req({ preview }));
    assert.deepEqual([r.answer!.outcome, r.answer!.why, r.answer!.looks, r.why], ["not_checked", "bad-file", [], "bad-file"], String(preview));
  }
  const bare = await createPictureAnswerer({ mode: "jev" }, { look: f.look, now: clock }).answer(req());
  assert.deepEqual([bare.answer!.outcome, bare.answer!.why, bare.why], ["not_checked", "setup", "setup"]);
  assert.equal(f.calls.length, 0);
  // a broken request never rejects
  const broken = await answerer.answer(null as unknown as PictureCheckRequest);
  assert.equal(broken.answer!.outcome, "not_checked");
});

test("the budget: asked once for both looks; a refusal → limit, no request", async (t) => {
  quiet(t);
  const no = budget(false);
  const f = fakeLook({ hand: hand(), confirm: defects() });
  const r = await createPictureAnswerer({ ...CONFIG, pictureBudget: no }, { look: f.look, now: clock }).answer(req());
  assert.deepEqual([r.answer!.outcome, r.answer!.why, r.answer!.looks], ["not_checked", "limit", []]);
  assert.deepEqual([r.estimate, r.why], ["not_checked", "no-answer"]);
  assert.deepEqual([f.calls.length, no.taken], [0, [2]]);
  const yes = budget(true);
  await createPictureAnswerer({ ...CONFIG, pictureBudget: yes }, { look: f.look, now: clock }).answer(req());
  assert.deepEqual([f.calls.length, yes.taken], [2, [2]], "take is called once with 2");
});

test("the same picture in the same language again: no request, nothing taken; another language asks again", async (t) => {
  quiet(t);
  const yes = budget(true);
  const f = fakeLook({ hand: hand({ synthetic: 0.7, reason: "six fingers on the raised hand" }), confirm: defects() });
  const answerer = createPictureAnswerer({ ...CONFIG, pictureBudget: yes }, { look: f.look, now: clock });
  const first = await answerer.answer(req());
  const again = await answerer.answer(req({ deadlineAt: NOW + 100 }));
  assert.deepEqual(again.answer, first.answer, "a stored answer needs no time left");
  assert.deepEqual([f.calls.length, yes.taken], [2, [2]]);
  await answerer.answer(req({ lang: "de" }));
  assert.deepEqual([f.calls.length, yes.taken], [4, [2, 2]]);
});

test("an answer without every look is not stored: not checked, or one look late, asks again next time", async (t) => {
  quiet(t);
  const failing = fakeLook({ hand: "reject", confirm: "reject" });
  const answerer = createPictureAnswerer(CONFIG, { look: failing.look, now: clock });
  assert.equal((await answerer.answer(req())).answer!.outcome, "not_checked");
  await answerer.answer(req());
  assert.equal(failing.calls.length, 4, "a not_checked answer is not stored");

  t.mock.timers.enable({ apis: ["setTimeout"] });
  const half = fakeLook({ hand: hand(), confirm: "hang" });
  const other = createPictureAnswerer(CONFIG, { look: half.look, now: clock });
  const pending = other.answer(req());
  await settled(); // the answering look is back before the deadline
  t.mock.timers.tick(HAND_DEADLINE_MS - 400);
  const r = await pending;
  assert.equal(r.answer!.outcome, "cannot_tell");
  assert.deepEqual(r.answer!.looks, [
    { look: "describe", result: "none" },
    { look: "defects", result: "no_answer" },
  ]);
  const second = other.answer(req());
  await settled();
  t.mock.timers.tick(HAND_DEADLINE_MS - 400);
  await second;
  assert.equal(half.calls.length, 4, "one late look: asked again");
});

test("the reader's deadline: 1 s left → timeout without a request (and without taking from the budget); 60 s ahead is capped at 10 s", async (t) => {
  quiet(t);
  const yes = budget(true);
  const f = fakeLook({ hand: hand(), confirm: defects() });
  const answerer = createPictureAnswerer({ ...CONFIG, pictureBudget: yes }, { look: f.look, now: clock });
  const short = await answerer.answer(req({ deadlineAt: NOW + 1_000 }));
  assert.deepEqual([short.answer!.outcome, short.answer!.why, short.answer!.looks, short.why], ["not_checked", "timeout", [], "no-answer"]);
  assert.deepEqual([f.calls.length, yes.taken], [0, []]);
  const past = await answerer.answer(req({ deadlineAt: NOW - 5 }));
  assert.equal(past.answer!.why, "timeout");
  await answerer.answer(req({ deadlineAt: NOW + 60_000 }));
  assert.deepEqual(f.calls.map((c) => c.timeoutMs), [9_600, 9_600]);
  // the edge: 1.9 s left is 1.5 s for the looks, still sent
  const edge = fakeLook({ hand: hand(), confirm: defects() });
  await createPictureAnswerer(CONFIG, { look: edge.look, now: clock }).answer(req({ deadlineAt: NOW + 1_900 }));
  assert.deepEqual(edge.calls.map((c) => c.timeoutMs), [1_500, 1_500]);
});

test("an https address as the picture is asked as it is", async (t) => {
  quiet(t);
  const address = "https://pbs.twimg.com/media/AAA?format=jpg&name=large";
  const { calls, a } = await check({ hand: hand(), confirm: defects() }, { preview: address });
  assert.deepEqual(calls.map((c) => c.image), [address, address]);
  assert.equal(a.outcome, "cannot_tell");
});

test("one log line per check: the outcome and the time, never the picture, an address or a quote", async (t) => {
  const lines: unknown[][] = [];
  t.mock.method(console, "debug", (...args: unknown[]) => void lines.push(args));
  const address = "https://news.example.org/secret-picture.jpg";
  const f = fakeLook({ hand: hand({ mark: "Grok" }), confirm: defects({ mark: "Grok" }) });
  await createPictureAnswerer(CONFIG, { look: f.look, now: clock }).answer(req({ preview: address, evidence: [{ by: "author", quote: "#aiart made by me" }] }));
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0], ["[fedo:ai] picture by hand:", "yes", 0]);
  const text = lines.flat().map(String).join(" ");
  for (const secret of [address, "#aiart", "Grok", "news.example.org"]) assert.ok(!text.includes(secret), secret);
});

// ── the file's own origin data (tools page) ──────────────────────────────────────────────────────────────────────

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
/** One JPEG marker segment, as ai/test/provenance.test.ts builds it. */
const jpegSegment = (marker: number, data: Uint8Array | string) => {
  const d = typeof data === "string" ? bytes(data) : data;
  return cat(Uint8Array.of(0xff, marker, ((d.length + 2) >> 8) & 255, (d.length + 2) & 255), d);
};
const jpeg = (...segments: Uint8Array[]) => cat(Uint8Array.of(0xff, 0xd8), jpegSegment(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0"), ...segments, jpegSegment(0xda, new Uint8Array(6)), Uint8Array.of(1, 2, 3, 0xff, 0xd9));
const URI = "http://cv.iptc.org/newscodes/digitalsourcetype/";
const xmpPacket = (inner: string) => `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description ${inner}/></rdf:RDF></x:xmpmeta>`;
const IPTC_AI = Buffer.from(jpeg(jpegSegment(0xe1, xmpPacket(`Iptc4xmpExt:DigitalSourceType="${URI}trainedAlgorithmicMedia"`)))).toString("base64");

test("a file whose IPTC data says 'trainedAlgorithmicMedia' → evidence file-iptc → yes, also in Local mode", async (t) => {
  quiet(t);
  const f = fakeLook({ hand: hand(), confirm: defects() });
  const answerer = createPictureAnswerer(CONFIG, { look: f.look, now: clock });
  const local = await answerer.answer(req({ original: IPTC_AI }), { model: false });
  assert.equal(local.answer!.outcome, "yes");
  assert.deepEqual(local.answer!.evidence, [{ by: "file-iptc" }]);
  assert.deepEqual(local.origin?.findings, [{ source: "iptc", claim: "ai_generated" }]);
  assert.equal(f.calls.length, 0);
  // without a reduced copy as well
  const only = await answerer.answer({ original: IPTC_AI, lang: "en", explain: true });
  assert.deepEqual([only.answer!.outcome, only.answer!.evidence], ["yes", [{ by: "file-iptc" }]]);
  // in Cloud mode the looks run too; the file's data stays the evidence
  const cloud = await answerer.answer(req({ original: IPTC_AI }));
  assert.equal(cloud.answer!.outcome, "yes");
  assert.equal(cloud.answer!.looks.length, 2);
  // a camera file is no evidence
  const camera = Buffer.from(jpeg(jpegSegment(0xe1, xmpPacket(`Iptc4xmpExt:DigitalSourceType="${URI}digitalCapture"`)))).toString("base64");
  assert.deepEqual((await answerer.answer(req({ original: camera }), { model: false })).answer, FIXTURE_PICTURE_ANSWERS.needsCloud);
});

// ── THE PIN ──────────────────────────────────────────────────────────────────────────────────────────────────────

test("THE PIN: the shipped rule on the stored answers of 2026-12-09 (run A as 'hand', run C as 'confirm') gives the literals the card shows", () => {
  const rows = readFileSync(new URL("../../eval/pictures/set-2026-12-09.jsonl", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { id: string; group: string });
  const last = new Map<string, string>();
  for (const l of readFileSync(new URL("../../eval/pictures/answers-2026-12-09.jsonl", import.meta.url), "utf8").split("\n")) {
    if (!l.trim()) continue;
    const a = JSON.parse(l) as { run: string; id: string; raw?: unknown };
    if (typeof a.raw === "string") last.set(`${a.run}|${a.id}`, a.raw);
  }
  const counts: Record<string, Record<string, number>> = {};
  const named: Record<string, string[]> = {};
  for (const row of rows) {
    const raw = { hand: last.get(`A|${row.id}`), confirm: last.get(`C|${row.id}`) };
    assert.ok(raw.hand && raw.confirm, `both runs answered ${row.id}`);
    const { outcome } = settle([], raw);
    const group = (counts[row.group] ??= {});
    group[outcome] = (group[outcome] ?? 0) + 1;
    if (outcome !== "cannot_tell") (named[`${row.group} ${outcome}`] ??= []).push(row.id);
  }
  assert.deepEqual(counts, {
    ai: { yes: 3, probably: 5, cannot_tell: 42 },
    real: { cannot_tell: 50 },
    "hard-real": { probably: 1, cannot_tell: 19 },
  });
  assert.deepEqual(named, {
    "ai yes": ["ai-1179d29678", "ai-28d6d67884", "ai-d5fe7012e9"],
    "ai probably": ["ai-05dfcbe079", "ai-3d4b90659c", "ai-03ea550a34", "ai-1e009da872", "ai-365e0e52fb"],
    "hard-real probably": ["hard-real-029c14f755"],
  });
  assert.deepEqual(HAND_LOOKS, ["hand", "confirm"]);
  assert.deepEqual(MEASURED["hand+confirm"], { ai: 50, aiCannotTell: 42, real: 50, realProbably: 0, hard: 20, hardProbably: 1 });
  // the canned answers of the ui carry the same numbers
  for (const name of ["yesMark", "probably", "probablyMark", "cannotTell"] as const) assert.deepEqual(FIXTURE_PICTURE_ANSWERS[name].test, MEASURED["hand+confirm"], name);
});

// ── the provider: the inventory look's effort, the describing look's instruction ────────────────────────────────

const bodyOf = (call: { init: RequestInit }) =>
  JSON.parse(String(call.init.body)) as { model: string; reasoning_effort?: string; max_completion_tokens?: number; response_format?: unknown; reasoning?: unknown; messages: { content: { type: string; text?: string }[] }[] };
const textOf = (call: { init: RequestInit }) => bodyOf(call).messages[0]!.content[0]!.text;
const effortRefused = () => json({ error: { message: "Unsupported value: 'reasoning_effort' does not support 'low' with this model.", type: "invalid_request_error", param: "reasoning_effort", code: "unsupported_value" } }, 400);

test("provider: the inventory look asks with effort 'low'; a refusal is answered once more with the model's own effort; the other looks keep theirs", async () => {
  resetProviderMemory();
  const api: Api = { url: OPENAI_CHAT, key: "sk-test", model: "gpt-6-luna" };
  const f = installFetch((_url, init) => (JSON.parse(String(init.body)) as { reasoning_effort?: string }).reasoning_effort === "low" ? effortRefused() : chat(defects()));
  try {
    assert.equal((await rawLook(api, "inventory", JPEG, "en")).text, defects());
    assert.equal(f.calls.length, 2);
    const [first, second] = f.calls.map(bodyOf);
    assert.deepEqual([first!.reasoning_effort, first!.max_completion_tokens, first!.response_format], ["low", 2_100, { type: "json_object" }]);
    assert.equal(textOf(f.calls[0]!), inventoryPrompt("en"));
    assert.deepEqual([second!.reasoning_effort, second!.max_completion_tokens], ["none", 2_100]);
    assert.equal(textOf(f.calls[1]!), inventoryPrompt("en"));

    await rawLook(api, "confirm", JPEG, "en");
    assert.deepEqual([bodyOf(f.calls[2]!).reasoning_effort, bodyOf(f.calls[2]!).max_completion_tokens], ["none", 900]);
    assert.equal(textOf(f.calls[2]!), confirmPrompt("en"));

    await rawLook(api, "hand", JPEG, "en", { timeoutMs: 4_000 });
    const handText = textOf(f.calls[3]!)!;
    assert.equal(handText, handPrompt("en"));
    assert.ok(handText.startsWith(prompt("en")), "the feed instruction unchanged, then the two rules");
    assert.match(handText, /Never name or identify a person/);
    assert.match(handPrompt("de"), /Write "description" in German\./);
    assert.deepEqual([bodyOf(f.calls[3]!).reasoning_effort, bodyOf(f.calls[3]!).max_completion_tokens], ["none", 1_680]);
  } finally {
    f.restore();
  }
});

test("provider: a larger budget learned with effort 'low' does not change the ordinary requests; a classic model never gets an effort", async () => {
  resetProviderMemory();
  const api: Api = { url: OPENAI_CHAT, key: "sk-test", model: "gpt-6-luna" };
  let n = 0;
  // the first inventory answer stops at the budget with no text: more room next time, for this effort only
  const f = installFetch(() => (n++ === 0 ? json({ choices: [{ message: { content: "" }, finish_reason: "length" }] }) : chat(defects())));
  try {
    await assert.rejects(rawLook(api, "inventory", JPEG, "en"));
    await rawLook(api, "inventory", JPEG, "en");
    await rawLook(api, "confirm", JPEG, "en");
    assert.deepEqual(f.calls.map((c) => [bodyOf(c).reasoning_effort, bodyOf(c).max_completion_tokens]), [["low", 2_100], ["low", 4_200], ["none", 900]]);
  } finally {
    f.restore();
  }
  resetProviderMemory();
  const g = installFetch(() => chat("{}"));
  try {
    await chatCompletion({ url: OPENAI_CHAT, key: "sk-test", model: "gpt-4o-mini", messages: [], maxTokens: 100, json: true, label: "test", effort: "low" });
    assert.equal(bodyOf(g.calls[0]!).reasoning_effort, undefined);
  } finally {
    g.restore();
  }
  // another endpoint: no effort field, JSON mode and no thinking as for the single-picture check
  const h = installFetch(() => chat(defects()));
  try {
    await rawLook({ url: "https://openrouter.ai/api/v1/chat/completions", key: "k", model: "google/gemini-3.1-flash-lite" }, "inventory", JPEG, "en");
    const body = bodyOf(h.calls[0]!);
    assert.deepEqual([body.reasoning_effort, body.response_format, body.reasoning], [undefined, { type: "json_object" }, { enabled: false }]);
  } finally {
    h.restore();
  }
});
