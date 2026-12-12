/** v0.5: the seam between live text and an uploaded piece (ai/seam.ts). Pure. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AudioChunk, TranscriptionResult } from "@contracts";
import { trimKnown, withoutKnown } from "../seam";

const KNOWN = "Hi everyone, welcome back. They are destroying our country.";

test("forward anchor: the rest behind the mark and the space", () => {
  assert.equal(withoutKnown(KNOWN, "They are destroying our country. Wake up, people."), "Wake up, people.");
  assert.equal(withoutKnown(KNOWN, 'destroying our country."  Wake up, people.'), "Wake up, people.", "quotes and spaces behind the anchor go with it");
  assert.equal(withoutKnown(KNOWN, "They are destroying our country."), "", "nothing new in the piece");
});

test("case and punctuation differences still match", () => {
  assert.equal(withoutKnown("And I say: They are destroying", "they are destroying, our country."), "our country.");
  assert.equal(withoutKnown("WAKE UP PEOPLE", "Wake up, people! Share this."), "Share this.");
  assert.equal(withoutKnown("Das ist für uns alle wichtig", "für uns alle wichtig. Und jetzt weiter."), "Und jetzt weiter.", "letters beyond ASCII are words too");
});

test("garbled words before the anchor are cut with it", () => {
  assert.equal(withoutKnown(KNOWN, "Deare destroying our country. Wake up, people."), "Wake up, people.");
  assert.equal(withoutKnown(KNOWN, "Joshult bereli erfreut. They are destroying our country. You should be afraid."), "You should be afraid.");
});

test("nothing is guessed: a needle that occurs twice, too few words, no overlap", () => {
  const twice = "Wake up, people. Wake up, people.";
  assert.equal(withoutKnown("They are lying. Wake up, people.", twice), twice, "which of the two is the known one?");
  assert.equal(withoutKnown("Wake up, people.", twice), twice);
  assert.equal(withoutKnown("our country", "our country is great again"), "our country is great again", "fewer than 3 known words");
  assert.equal(withoutKnown("", "Wake up, people."), "Wake up, people.");
  assert.equal(withoutKnown(KNOWN, "our country"), "our country", "heard of 2 words is never trimmed");
  assert.equal(withoutKnown(KNOWN, "Something entirely different was said here."), "Something entirely different was said here.");
  assert.equal(withoutKnown(KNOWN, "The country our destroying are they"), "The country our destroying are they", "the same words in another order are not a run");
});

test("the longest unique anchor decides, also when a shorter one would be ambiguous", () => {
  // "you know that" occurs twice in the piece; the 5-word anchor only once.
  const known = "First of all, you know that they lie and you know that";
  assert.equal(withoutKnown(known, "you know that they lie and you know that we are right."), "we are right.");
});

test("a piece that lies entirely inside the known text gives nothing", () => {
  const known = "They are destroying our country. Wake up, people. Share this now.";
  assert.equal(withoutKnown(known, "destroying our country. Wake up,"), "");
  assert.equal(withoutKnown(known, "Deare destroying our country"), "", "its last words are known, the garbled start does not matter");
});

test("only the last 80 known words are looked at", () => {
  const old = "alpha beta gamma delta.";
  const filler = Array.from({ length: 80 }, (_, i) => `w${i}`).join(" ");
  assert.equal(withoutKnown(`${old} ${filler}`, "alpha beta gamma delta."), "alpha beta gamma delta.");
  assert.equal(withoutKnown(`${old} ${filler.split(" ").slice(0, 70).join(" ")}`, "alpha beta gamma delta."), "");
});

const chunk: AudioChunk = { itemId: "x:1", audio: "AAAA", mime: "audio/wav", t0: 20, t1: 28, ended: false };

test("trimKnown: unchanged text returns the same object", () => {
  const result: TranscriptionResult = { configured: true, text: "Wake up, people.", segments: [{ text: "Wake up, people.", t: 20 }] };
  assert.equal(trimKnown(result, KNOWN, chunk), result);
  assert.equal(trimKnown(result, "", chunk), result);
});

test("trimKnown: the rest is spread only over the last share of the piece", () => {
  // 10 words, the first 5 are known → the rest was said in the second half: 24 s … 28 s.
  const result: TranscriptionResult = {
    configured: true,
    text: "They are destroying our country. Wake up. Share this now.",
    segments: [
      { text: "They are destroying our country.", t: 20 },
      { text: "Wake up.", t: 22.7 },
      { text: "Share this now.", t: 25.3 },
    ],
  };
  const out = trimKnown(result, KNOWN, chunk);
  assert.notEqual(out, result);
  assert.equal(out.configured, true);
  assert.equal(out.text, "Wake up. Share this now.");
  assert.deepEqual(out.segments, [
    { text: "Wake up.", t: 24 },
    { text: "Share this now.", t: 26 },
  ]);
  assert.ok(out.segments.every((s) => s.t >= chunk.t0 && s.t < chunk.t1));
  assert.deepEqual(result.segments.length, 3, "the answer of the transcriber is not edited in place");
});

test("trimKnown: a piece with nothing new has no segments left", () => {
  const out = trimKnown({ configured: true, text: "They are destroying our country.", segments: [{ text: "They are destroying our country.", t: 20 }] }, KNOWN, chunk);
  assert.deepEqual(out, { configured: true, text: "", segments: [] });
});
