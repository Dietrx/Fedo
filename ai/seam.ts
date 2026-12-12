/**
 * v0.5 THE SEAM between live text and uploaded pieces. When a live session (stt-live.ts) stops in mid-video, the
 * page uploads the audio pieces it held back. The first of them overlap what the stream already delivered, so
 * their text repeats words that are in the transcript. This removes the repeated part.
 *
 * Two models wrote the two texts, so they differ in case, punctuation and now and then in a word. The match is
 * therefore made on bare words, and only on an anchor that is unambiguous:
 *
 *   known  "… They are destroying our country."            (what the transcript ends with)
 *   heard  "Deare destroying our country. Wake up, people." (the uploaded piece)
 *   rest   "Wake up, people."
 *
 * Nothing is guessed: an anchor that occurs twice (a repeated slogan) cuts nothing. The price of a missed match
 * is one doubled sentence; the price of a wrong match would be lost speech.
 * Pure, no `chrome.*`, no `document`.
 */
import type { AudioChunk, TranscriptionResult } from "@contracts";
import { spread } from "./stt";

/** Only the end of the known text can be repeated by a piece of a few seconds. */
const KNOWN_WORDS = 80;
/** Fewer than 3 words in a row match by chance ("and then", "you know"); more than 6 add nothing. */
const ANCHOR_MIN = 3;
const ANCHOR_MAX = 6;

interface Word {
  word: string;
  /** offset behind the word in the text it came from */
  end: number;
}

const wordsOf = (text: string): Word[] => [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ word: m[0].toLowerCase(), end: m.index + m[0].length }));

/** Every position in `hay` where `needle` occurs as a run. */
function runs(hay: string[], needle: string[]): number[] {
  const at: number[] = [];
  for (let i = 0; i + needle.length <= hay.length; i++) {
    if (needle.every((w, j) => hay[i + j] === w)) at.push(i);
  }
  return at;
}

/** `heard` without the words at its start that `known` already ends with. Unchanged when that cannot be told for sure. */
export function withoutKnown(known: string, heard: string): string {
  const kw = wordsOf(known).slice(-KNOWN_WORDS).map((w) => w.word);
  const hw = wordsOf(heard);
  const heardWords = hw.map((w) => w.word);
  if (kw.length < ANCHOR_MIN || hw.length < ANCHOR_MIN) return heard;

  // Pass 1: the last words of the known text occur in the piece → everything up to and including them is known
  // (garbled words in front of the anchor go with it: a piece that starts in mid-word begins with nonsense).
  for (let n = Math.min(ANCHOR_MAX, kw.length); n >= ANCHOR_MIN; n--) {
    const hits = runs(heardWords, kw.slice(-n));
    // "Wake up, people. Wake up, people." → which of the two is the known one? Not guessed.
    if (hits.length > 1) return heard;
    if (hits.length === 1) {
      const behind = hw[hits[0]! + n - 1]!.end;
      // The mark, quotes and spaces behind the last known word belong to it. The cut stays there even when the
      // next heard word looks like more of the last known one (a text that stopped inside a word): no further guessing.
      const tail = /^[^\p{L}\p{N}]*/u.exec(heard.slice(behind))![0].length;
      return heard.slice(behind + tail).trim();
    }
  }

  // Pass 2: the piece ends with words from the MIDDLE of the known text → all of it was heard before.
  for (let n = Math.min(ANCHOR_MAX, hw.length); n >= ANCHOR_MIN; n--) {
    if (runs(kw, heardWords.slice(-n)).length) return "";
  }
  return heard;
}

/**
 * The answer for an uploaded piece, without what `after` (the spoken text already in the transcript) contains.
 * What is left was said in the last part of the piece, so its sentences are spread only over that share of
 * [t0, t1]: text behind a seam must not be stamped earlier than the text it follows.
 */
export function trimKnown(result: TranscriptionResult, after: string, chunk: AudioChunk): TranscriptionResult {
  const text = withoutKnown(after, result.text);
  if (text === result.text) return result;
  const before = wordsOf(result.text).length;
  const left = wordsOf(text).length;
  const t0 = chunk.t0 + (chunk.t1 - chunk.t0) * (1 - left / Math.max(1, before));
  return { ...result, text, segments: spread(text, { ...chunk, t0 }) };
}
