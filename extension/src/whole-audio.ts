/**
 * GLUE — the final pass over a video's audio.
 *
 * While a video plays, its sound is transcribed in pieces of 4–8 s, and words get lost where a piece was cut. When a
 * listening session is over, the scraper hands the audio of the WHOLE session over once more (`AudioChunk.whole`).
 * This module sends it to speech-to-text and replaces the session's pieced text with the answer.
 *
 * Rules:
 *  - The video is already "done" for the reader: nothing here touches the progress display or `pendingAudio`.
 *  - The answer waits until no piece of the item is in transcription anymore (a late piece appended after the
 *    replacement would be in the transcript twice).
 *  - It is dropped when a newer piece of audio arrived since the whole session was sent: the reader pressed play
 *    again, and that session brings its own.
 *  - It is dropped when it has far fewer words than the pieces (a model can cut long audio short).
 *  - It was not sent because the day's ceiling for speech-to-text is reached (`TranscriptionResult.limit`): that answer
 *    carries no text on purpose, and it never replaces anything. The pieces stay.
 *  - A video with platform captions is not sent at all: with captions, speech-to-text text is never used
 *    (ai/transcript.ts), so the second upload would be paid for nothing.
 *
 * Pure: no chrome.*, no DOM. content.ts only calls it.
 */
import type { AudioChunk, TranscriptChunk, TranscriptionResult } from "@contracts";

/**
 * A whole text with fewer than this share of the pieces' words is not believed: the pieces stay.
 * Measured 2026-12-07 (real API, private/e2e): on clips of 19 s and 62 s the whole text had 98–106 % of the pieces'
 * words and was the better text. On a 77 s clip that says the same six sentences four times, the model left one round
 * out (147 of 200 words right, the pieces had 177): 76 %. So a text that is clearly shorter is the model skipping a
 * repeated passage (a chorus, a slogan), and 0.6 would have let that replace the better pieces.
 */
export const WHOLE_MIN_WORD_SHARE = 0.85;
/** Entries this far before t0 still count as the session's (times are rounded to 0.1 s). */
export const RANGE_SLACK_SEC = 0.1;

/** What this module needs of the glue's per-item entry. */
export interface WholeEntry {
  transcript: TranscriptChunk[];
  /** audio pieces waiting for / in transcription (kept by content.ts) */
  pendingAudio: number;
  /** pieces with audio that arrived for this item so far (pieceArrived) */
  audioPieces?: number;
  /** a whole session's text that is back but waits for the last pieces (run by pieceSettled) */
  wholeWaiting?: () => void;
}

/** A piece of audio (not a whole session) arrived for this item. */
export function pieceArrived(entry: WholeEntry): void {
  entry.audioPieces = (entry.audioPieces ?? 0) + 1;
}

/** A piece's transcription came back or failed; call after `pendingAudio` was lowered. */
export function pieceSettled(entry: WholeEntry): void {
  if (entry.pendingAudio > 0 || !entry.wholeWaiting) return;
  const apply = entry.wholeWaiting;
  entry.wholeWaiting = undefined;
  apply();
}

/**
 * Transcribes a whole session and puts its text in place of the pieces'. `analyze` is called once, after the
 * transcript was changed. A failed request rejects; the pieces stay as they are.
 */
export async function finalPass(
  entry: WholeEntry,
  chunk: AudioChunk,
  transcribe: (chunk: AudioChunk) => Promise<TranscriptionResult>,
  analyze: () => void,
): Promise<FinalPassOutcome> {
  if (entry.transcript.some((c) => c.source === "captions")) return "captions"; // captions win anyway: no second upload
  const piecesBefore = entry.audioPieces ?? 0;
  const res = await transcribe(chunk);
  if (!res.configured) return "off";
  if (res.limit === "day") return "limit"; // not sent: its empty text says nothing about the audio
  if (!res.text.trim()) return "no text";
  const apply = (): FinalPassOutcome => {
    if ((entry.audioPieces ?? 0) !== piecesBefore) return "newer session"; // play was pressed again
    if (!replaceWithWhole(entry.transcript, chunk, res.segments)) return "pieces kept";
    analyze();
    return "applied";
  };
  if (entry.pendingAudio > 0) {
    entry.wholeWaiting = apply;
    return "waiting";
  }
  return apply();
}

/**
 * What became of a whole session, for the debug line in content.ts. "waiting" = its text is back and is applied when
 * the last piece is transcribed (the outcome of that moment is not reported).
 */
export type FinalPassOutcome = "captions" | "off" | "limit" | "no text" | "newer session" | "pieces kept" | "waiting" | "applied";

const wordsIn = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
/** as ai/stt.ts rounds the times of its sentences */
const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Replaces, in place, the speech-to-text entries of the session t0..t1 with the sentences of the whole pass.
 * Entries of other sources ("captions", "screen") and speech outside the range are kept; the list ends up ordered
 * by time. Returns false (nothing changed) when the new text is empty or fails the word-count guard.
 *
 * The range ends BEFORE t1: a session's own sentences lie before its end, and the first sentence of the next session
 * (play pressed again) sits exactly on it; that one can be here already when this session's audio took long to decode.
 * Only at the video's end nothing can follow, and a last piece that ran into the second round of a looping video may
 * have put lines beyond it (endpoints with timestamps): those are the session's too.
 *
 * Times: the model gives no timestamps, and an even spread over minutes is far off. The pieces' times are right to
 * within a piece, so the k-th of N new words takes the time of the old word at the same relative position (all words
 * of one old entry share its time), and a sentence gets the time of its first word. Without old entries the spread
 * times of the result are all there is.
 */
export function replaceWithWhole(transcript: TranscriptChunk[], chunk: Pick<AudioChunk, "itemId" | "t0" | "t1" | "durationSec">, segments: TranscriptionResult["segments"]): boolean {
  const sentences = segments.map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text);
  const end = round(chunk.t1);
  const toVideoEnd = chunk.durationSec !== undefined && chunk.t1 >= chunk.durationSec - RANGE_SLACK_SEC;
  const inRange = (c: TranscriptChunk) => c.source === "stt" && c.t >= chunk.t0 - RANGE_SLACK_SEC && (toVideoEnd || c.t < end);
  const old = transcript.filter(inRange).sort((a, b) => a.t - b.t);
  /** the time of every old word, in video order */
  const oldTimes = old.flatMap((c) => Array<number>(wordsIn(c.text)).fill(c.t));
  const total = sentences.reduce((n, s) => n + wordsIn(s.text), 0);
  if (!total || total < WHOLE_MIN_WORD_SHARE * oldTimes.length) return false;

  let before = 0; // words of the new text before the current sentence
  const fresh = sentences.map((s): TranscriptChunk => {
    const t = oldTimes.length ? oldTimes[Math.min(oldTimes.length - 1, Math.floor((before / total) * oldTimes.length))]! : s.t;
    before += wordsIn(s.text);
    return { itemId: chunk.itemId, text: s.text, isFinal: true, t, source: "stt" };
  });
  // Array.prototype.sort is stable: at the same time kept entries stay in front, and the new sentences keep their order.
  const next = [...transcript.filter((c) => !inRange(c)), ...fresh].sort((a, b) => a.t - b.t);
  transcript.splice(0, transcript.length, ...next);
  return true;
}
