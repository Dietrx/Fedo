/**
 * The final pass over a video's audio (whole-audio.ts): when the text of a whole listening session replaces the text
 * of its pieces, when it waits, and when it is dropped. No chrome.*, no network: the transcriber is a promise the
 * test answers by hand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AudioChunk, TranscriptChunk, TranscriptionResult } from "@contracts";
import { finalPass, pieceArrived, pieceSettled, RANGE_SLACK_SEC, replaceWithWhole, WHOLE_MIN_WORD_SHARE, type WholeEntry } from "./whole-audio";

const line = (t: number, text: string, source: TranscriptChunk["source"] = "stt", isFinal = true): TranscriptChunk => ({ itemId: "x:1", text, isFinal, t, source });
const whole = (t0: number, t1: number): AudioChunk => ({ itemId: "x:1", audio: "UklGRg", mime: "audio/wav", t0, t1, ended: true, whole: true });
/** a result whose sentences carry the even spread a model without timestamps gets (ai/stt.ts → spread) */
const heard = (t0: number, t1: number, ...sentences: string[]): TranscriptionResult => ({
  configured: true,
  text: sentences.join(" "),
  segments: sentences.map((text, i) => ({ text, t: Math.round((t0 + ((t1 - t0) * i) / sentences.length) * 10) / 10 })),
});
const texts = (transcript: TranscriptChunk[]) => transcript.map((c) => `${c.t} ${c.source}: ${c.text}`);
/** lets promise callbacks run */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** An entry as content.ts keeps it, and a transcriber whose answer the test gives. */
function rig(transcript: TranscriptChunk[] = []) {
  const entry: WholeEntry = { transcript, pendingAudio: 0 };
  const asked: AudioChunk[] = [];
  let answer!: (res: TranscriptionResult) => void;
  let fail!: (e: Error) => void;
  const transcribe = (chunk: AudioChunk) => {
    asked.push(chunk);
    return new Promise<TranscriptionResult>((resolve, reject) => {
      answer = resolve;
      fail = reject;
    });
  };
  const calls = { analyze: 0 };
  const run = (chunk: AudioChunk) => finalPass(entry, chunk, transcribe, () => void calls.analyze++);
  return { entry, asked, calls, run, answer: (res: TranscriptionResult) => answer(res), fail: (e: Error) => fail(e) };
}

/** Two pieces cut in the middle of a sentence, the word at the cut lost ("our"). "Wake" is the fifth of their seven words. */
const PIECES = () => [line(0, "They are destroying"), line(4, "country."), line(4.6, "Wake up, people.")];

test("replacement: the session's pieces give way to the whole text, as final speech-to-text lines", () => {
  const transcript = PIECES();
  assert.equal(replaceWithWhole(transcript, whole(0, 9), heard(0, 9, "They are destroying our country.", "Wake up, people.").segments), true);
  // "Wake" is word 6 of 8 now → the old word at the same place (5 of 7) is "Wake" at 4.6 s
  assert.deepEqual(transcript, [line(0, "They are destroying our country."), line(4.6, "Wake up, people.")]);
});

test("replacement: captions, text shown in the video and speech of another session stay; the list is ordered by time", () => {
  const transcript = [
    line(2, "an earlier session, before this one"),
    line(11.5, "the last sentence before the pause"),
    line(12, "They are destroying"),
    line(13, "BREAKING", "screen"),
    line(16, "country."),
    line(1, "a caption cue", "captions"),
    line(16.5, "Wake up, people."),
    line(30, "heard later, after this session"),
    line(18, "LIKE AND SHARE", "screen"),
  ];
  const untouched = transcript.filter((c) => c.source !== "stt").map((c) => ({ ...c })).sort((a, b) => a.t - b.t);
  assert.equal(replaceWithWhole(transcript, whole(12, 20), heard(12, 20, "They are destroying our country.", "Wake up, people.").segments), true);
  assert.deepEqual(texts(transcript), [
    "1 captions: a caption cue",
    "2 stt: an earlier session, before this one",
    "11.5 stt: the last sentence before the pause",
    "12 stt: They are destroying our country.",
    "13 screen: BREAKING",
    "16.5 stt: Wake up, people.",
    "18 screen: LIKE AND SHARE",
    "30 stt: heard later, after this session",
  ]);
  assert.deepEqual(transcript.filter((c) => c.source !== "stt"), untouched);
  assert.ok(transcript.every((c) => c.isFinal));
});

test("replacement: the range takes the rounding of the start time in, ends before t1, and nothing beyond it", () => {
  const transcript = [line(12 - RANGE_SLACK_SEC - 0.1, "before"), line(12 - RANGE_SLACK_SEC, "first"), line(19.9, "last"), line(20, "the next session's first"), line(20.1, "after")];
  assert.equal(replaceWithWhole(transcript, whole(12, 20.04), heard(12, 20.04, "First and last.").segments), true);
  assert.deepEqual(transcript.map((c) => c.text), ["before", "First and last.", "the next session's first", "after"]);
});

test("time mapping: a sentence takes the time of the piece that held the word at the same place in the text", () => {
  // 3 minutes; the speaker says most of it in the first 20 s, then there is music, then one more sentence.
  const transcript = [
    line(0, "one two three four five"),
    line(4, "six seven eight nine ten"),
    line(12, "eleven twelve thirteen fourteen fifteen"),
    line(170, "sixteen seventeen eighteen nineteen twenty"),
  ];
  const res = heard(0, 180, "One two three four five six.", "Seven eight nine ten eleven twelve thirteen.", "Fourteen fifteen.", "Sixteen seventeen eighteen nineteen twenty.");
  assert.deepEqual(res.segments.map((s) => s.t), [0, 45, 90, 135], "what an even spread would say");
  assert.equal(replaceWithWhole(transcript, whole(0, 180), res.segments), true);
  assert.deepEqual(texts(transcript), [
    "0 stt: One two three four five six.",
    "4 stt: Seven eight nine ten eleven twelve thirteen.", // its first word is word 7 of 20 → the piece at 4 s
    "12 stt: Fourteen fifteen.",
    "170 stt: Sixteen seventeen eighteen nineteen twenty.",
  ]);
});

test("time mapping: more words than the pieces had (the lost ones are back) still lands on the right pieces", () => {
  const transcript = [line(0, "a b c"), line(8, "d e f")]; // 6 old words
  const res = heard(0, 16, "A b c x.", "Y d e f."); // 8 new words; the second sentence starts at word 5 of 8
  assert.equal(replaceWithWhole(transcript, whole(0, 16), res.segments), true);
  assert.deepEqual(texts(transcript), ["0 stt: A b c x.", "8 stt: Y d e f."]);
});

test("time mapping: without pieces to go by, the spread times of the result are used", () => {
  const transcript = [line(3, "ON SCREEN", "screen")];
  assert.equal(replaceWithWhole(transcript, whole(0, 10), heard(0, 10, "First sentence.", "Second sentence.").segments), true);
  assert.deepEqual(texts(transcript), ["0 stt: First sentence.", "3 screen: ON SCREEN", "5 stt: Second sentence."]);
});

test("sanity guard: a whole text with fewer than 85 % of the pieces' words is not believed", () => {
  assert.equal(WHOLE_MIN_WORD_SHARE, 0.85);
  const twenty = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
  const pieces = () => [line(0, twenty.slice(0, 10).join(" ")), line(4, twenty.slice(10).join(" "))]; // 20 words
  const cut = pieces();
  assert.equal(replaceWithWhole(cut, whole(0, 12), heard(0, 12, `${twenty.slice(0, 16).join(" ")}.`).segments), false, "16 of 20: the model left a passage out");
  assert.deepEqual(cut, pieces(), "the pieces stay exactly as they were");

  const enough = pieces();
  assert.equal(replaceWithWhole(enough, whole(0, 12), heard(0, 12, `${twenty.slice(0, 17).join(" ")}.`).segments), true, "17 of 20 is the limit");
  assert.deepEqual(enough.map((c) => c.text), [`${twenty.slice(0, 17).join(" ")}.`]);

  const nothing = pieces();
  assert.equal(replaceWithWhole(nothing, whole(0, 12), [{ text: "  ", t: 0 }]), false);
  assert.deepEqual(nothing, pieces());
});

test("final pass: asks for the whole chunk once, replaces, analyzes once, and leaves pendingAudio alone", async () => {
  const r = rig(PIECES());
  const done = r.run(whole(0, 9));
  assert.deepEqual(r.asked.map((c) => [c.t0, c.t1, c.whole]), [[0, 9, true]]);
  assert.equal(r.entry.pendingAudio, 0);
  r.answer(heard(0, 9, "They are destroying our country.", "Wake up, people."));
  await done;
  assert.deepEqual(texts(r.entry.transcript), ["0 stt: They are destroying our country.", "4.6 stt: Wake up, people."]);
  assert.equal(r.calls.analyze, 1);
  assert.equal(r.entry.pendingAudio, 0);
});

test("final pass: no endpoint, no text, a failed request or a truncated answer leave the pieces and analyze nothing", async () => {
  for (const res of [
    { configured: false, text: "", segments: [] },
    { configured: true, text: " ", segments: [] },
    heard(0, 9, "They are."), // 2 words against 7
  ] satisfies TranscriptionResult[]) {
    const r = rig(PIECES());
    const done = r.run(whole(0, 9));
    r.answer(res);
    await done;
    assert.deepEqual(r.entry.transcript, PIECES());
    assert.equal(r.calls.analyze, 0);
  }
  const r = rig(PIECES());
  const done = r.run(whole(0, 9));
  r.fail(new Error("STT 500"));
  await assert.rejects(done, /STT 500/);
  assert.deepEqual(r.entry.transcript, PIECES());
  assert.equal(r.calls.analyze, 0);
});

test("final pass: waits for a piece that is still in transcription, so the late piece is not in the text twice", async () => {
  const r = rig([line(0, "They are destroying")]);
  pieceArrived(r.entry); // the first piece: back already
  pieceArrived(r.entry); // the last piece of the session: still out
  r.entry.pendingAudio = 1;
  const done = r.run(whole(0, 9));
  r.answer(heard(0, 9, "They are destroying our country.", "Wake up, people."));
  await done;
  assert.deepEqual(texts(r.entry.transcript), ["0 stt: They are destroying"], "not yet");
  assert.equal(r.calls.analyze, 0);

  // what content.ts does when the piece comes back: append, lower the count, tell this module
  r.entry.transcript.push(line(4, "country."), line(4.6, "Wake up, people."));
  r.entry.pendingAudio = 0;
  pieceSettled(r.entry);
  assert.deepEqual(texts(r.entry.transcript), ["0 stt: They are destroying our country.", "4.6 stt: Wake up, people."]);
  assert.equal(r.calls.analyze, 1);
  pieceSettled(r.entry);
  assert.equal(r.calls.analyze, 1, "applied once");
});

test("final pass: with two pieces out it waits for both", async () => {
  const r = rig([]);
  r.entry.pendingAudio = 2;
  const done = r.run(whole(0, 9));
  r.answer(heard(0, 9, "They are destroying our country."));
  await done;
  r.entry.transcript.push(line(0, "They are destroying"));
  r.entry.pendingAudio = 1;
  pieceSettled(r.entry);
  assert.equal(r.calls.analyze, 0);
  r.entry.transcript.push(line(4, "country."));
  r.entry.pendingAudio = 0;
  pieceSettled(r.entry);
  assert.deepEqual(texts(r.entry.transcript), ["0 stt: They are destroying our country."]);
});

test("final pass: play was pressed again while the whole session was out → its text is dropped", async () => {
  const r = rig(PIECES());
  pieceArrived(r.entry);
  pieceArrived(r.entry);
  const done = r.run(whole(0, 9));
  pieceArrived(r.entry); // the first piece of the next session arrives
  r.answer(heard(0, 9, "They are destroying our country.", "Wake up, people."));
  await done;
  assert.deepEqual(r.entry.transcript, PIECES());
  assert.equal(r.calls.analyze, 0);
});

test("final pass: play was pressed again while the text waited for a late piece → dropped as well", async () => {
  const r = rig(PIECES());
  r.entry.pendingAudio = 1;
  const done = r.run(whole(0, 9));
  r.answer(heard(0, 9, "They are destroying our country.", "Wake up, people."));
  await done;
  await settle();
  pieceArrived(r.entry); // the new session's first piece …
  r.entry.pendingAudio = 2;
  r.entry.pendingAudio = 1; // … the old session's late piece comes back
  pieceSettled(r.entry);
  r.entry.pendingAudio = 0; // … and the new one's
  pieceSettled(r.entry);
  assert.deepEqual(r.entry.transcript, PIECES());
  assert.equal(r.calls.analyze, 0);
  assert.equal(r.entry.wholeWaiting, undefined, "nothing is kept waiting");
});

// ── the edges: the next session, the video's end, captions ───────────────────────────────────────────────

test("replacement: the first sentence of the NEXT session sits exactly on t1 and is not this session's", async () => {
  // Pause, play, pause again quickly: the next session's only piece (6.0–6.8 s) reached the glue before this
  // session's whole audio was decoded in the page.
  const r = rig([...PIECES(), line(6, "Wake up.")]);
  pieceArrived(r.entry);
  pieceArrived(r.entry);
  pieceArrived(r.entry); // the piece of the next session
  const done = r.run(whole(0, 6.04));
  r.answer(heard(0, 6.04, "They are destroying our country.", "Wake up, people."));
  await done;
  assert.deepEqual(texts(r.entry.transcript), ["0 stt: They are destroying our country.", "4.6 stt: Wake up, people.", "6 stt: Wake up."]);
});

test("replacement: at the video's end the lines a looped last piece put beyond it belong to the session too", () => {
  // timestamped segments (whisper): the last piece began at 12 s and ran into the second round of a 13 s video
  const transcript = [line(0, "Alpha beta gamma."), line(4, "Delta epsilon zeta."), line(12, "Eta theta."), line(13.5, "Alpha beta gamma."), line(16, "Delta epsilon")];
  const res = heard(0, 13, "Alpha beta gamma.", "Delta epsilon zeta.", "Eta theta.", "Alpha beta gamma.", "Delta epsilon.");
  assert.equal(replaceWithWhole(transcript, { ...whole(0, 13), durationSec: 13 }, res.segments), true);
  assert.deepEqual(transcript.map((c) => c.text), ["Alpha beta gamma.", "Delta epsilon zeta.", "Eta theta.", "Alpha beta gamma.", "Delta epsilon."]);

  // not at the video's end: what lies beyond t1 is another session's
  const paused = [line(0, "Alpha beta gamma."), line(13.5, "later")];
  assert.equal(replaceWithWhole(paused, { ...whole(0, 13), durationSec: 60 }, heard(0, 13, "Alpha beta gamma delta.").segments), true);
  assert.deepEqual(paused.map((c) => c.text), ["Alpha beta gamma delta.", "later"]);
});

test("final pass: a video with platform captions is not uploaded a second time (its speech-to-text is never used)", async () => {
  const r = rig([line(0, "They are destroying our country.", "captions"), ...PIECES()]);
  await r.run(whole(0, 9));
  assert.deepEqual(r.asked, [], "no request");
  assert.equal(r.calls.analyze, 0);
  assert.equal(r.entry.transcript.length, 4);
});

// ── the day's ceiling for speech-to-text ─────────────────────────────────────────────────

test("final pass: refused by the day's speech limit → the outcome says so, the pieces stay, nothing is analyzed", async () => {
  const r = rig(PIECES());
  const done = r.run(whole(0, 9));
  r.answer({ configured: true, text: "", segments: [], limit: "day" });
  assert.equal(await done, "limit");
  assert.deepEqual(r.entry.transcript, PIECES(), "the pieced text is not replaced with the empty text of the refusal");
  assert.equal(r.calls.analyze, 0);
  assert.equal(r.entry.wholeWaiting, undefined);
});

test("final pass: a limit answer never replaces anything, also while a piece is still out or if it carried text", async () => {
  // a piece is still in transcription: nothing is kept waiting for it
  const waiting = rig(PIECES());
  waiting.entry.pendingAudio = 1;
  const first = waiting.run(whole(0, 9));
  waiting.answer({ configured: true, text: "", segments: [], limit: "day" });
  assert.equal(await first, "limit");
  assert.equal(waiting.entry.wholeWaiting, undefined);
  waiting.entry.pendingAudio = 0;
  pieceSettled(waiting.entry);
  assert.deepEqual(waiting.entry.transcript, PIECES());
  assert.equal(waiting.calls.analyze, 0);

  // the mark decides, not the text: a refusal is never read as what the audio said
  const odd = rig(PIECES());
  const second = odd.run(whole(0, 9));
  odd.answer({ ...heard(0, 9, "They are destroying our country.", "Wake up, people."), limit: "day" });
  assert.equal(await second, "limit");
  assert.deepEqual(odd.entry.transcript, PIECES());
  assert.equal(odd.calls.analyze, 0);
});

test("final pass: the other outcomes are named as before", async () => {
  const outcome = async (res: TranscriptionResult) => {
    const r = rig(PIECES());
    const done = r.run(whole(0, 9));
    r.answer(res);
    return done;
  };
  assert.equal(await outcome({ configured: false, text: "", segments: [] }), "off");
  assert.equal(await outcome({ configured: true, text: " ", segments: [] }), "no text");
  assert.equal(await outcome(heard(0, 9, "They are.")), "pieces kept");
  assert.equal(await outcome(heard(0, 9, "They are destroying our country.", "Wake up, people.")), "applied");
});
