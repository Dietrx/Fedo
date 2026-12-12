/**
 * v0.5 LIVE TEXT → SENTENCES. The live transcription socket (stt-live.ts) delivers one long text word by word, with
 * no timing and no "this sentence is over". Scores and timeline entries are made per sentence, so the text has to be
 * cut into sentences while it is still growing.
 *
 * The one rule that keeps this safe: a sentence is closed only by the WORD THAT FOLLOWS its mark. A full stop with
 * nothing behind it yet may still turn out to be "3." of "3.5" or "Dr." of "Dr. Smith", so it never closes anything
 * (the caller closes the last sentence when the audio stops). No timers in here.
 *
 * When unsure, do not end: two sentences in one chunk cost nothing, a sentence cut in two gives wrong quotes.
 * Pure, no `chrome.*`, no `document`.
 */
import { MAX_WORDS } from "./transcript";

export interface SegUpdate {
  /** sentence number, counts from 0 and never goes back */
  seg: number;
  /** the sentence as it reads now, trimmed */
  text: string;
}

/** A full stop behind one of these is part of the word (compared lower-case, dots removed: "z.B." → "zb"). */
const ABBREV = new Set("mr mrs ms dr prof st vs etc eg ie no nr ca bzw zb dh ua usw mio mrd inc ltd jr sr".split(" "));

/** A run of sentence marks plus closing quotes/brackets, with whitespace behind it ("3.5", "U.S.A", "example.com" never match). */
const CANDIDATE = /([.!?…]+)["'”’)\]]*(?=\s)/gu;
const OPENING = /["'“‘„«(\[]/u;
const SPACE = /\s/u;

const charAt = (text: string, i: number) => String.fromCodePoint(text.codePointAt(i)!);

/**
 * Index just behind the first CONFIRMED sentence end in `text` (behind the mark and its closing quotes), else
 * undefined. Text without any end that grew beyond MAX_WORDS words is cut behind the MAX_WORDSth word, the same
 * length at which transcript.ts closes a sentence without punctuation.
 */
export function boundaryAt(text: string): number | undefined {
  const cut = tooLongAt(text);
  for (const m of text.matchAll(CANDIDATE)) {
    const behind = m.index + m[0].length;
    if (cut !== undefined && behind > cut) break;
    let next = behind;
    while (next < text.length && SPACE.test(text[next]!)) next++;
    if (next >= text.length) break; // nothing behind the mark yet → not an end
    if (endsSentence(text, m.index, m[1]!, next)) return behind;
  }
  return cut;
}

/** `marks` starts at `at`; the next word starts at `next`. */
function endsSentence(text: string, at: number, marks: string, next: number): boolean {
  let from = at;
  while (from > 0 && !SPACE.test(text[from - 1]!)) from--;
  const word = text.slice(from, at).replace(/^[^\p{L}\p{N}]+/u, "");
  if (!word) return false; // a mark with no word in front of it ends nothing
  if (/[!?]/.test(marks)) return true;

  const first = charAt(text, next);
  if (marks.includes("…") || marks.length > 1) {
    // "Wait... what?" trails off and goes on; "Wait... What?" is a new sentence.
    return /[\p{Lu}\p{N}]/u.test(first) || OPENING.test(first);
  }

  // A single full stop. Look through an opening quote at the word itself; a quote with nothing behind it yet waits.
  let letter = next;
  while (letter < text.length && OPENING.test(text[letter]!)) letter++;
  if (letter >= text.length) return false;
  if (/\p{Ll}/u.test(charAt(text, letter))) return false;
  if (ABBREV.has(word.replace(/\./g, "").toLowerCase())) return false;
  // An initial ("J. K. Rowling", "Plan B.") and the last letter of a dotted short form ("U.S.", "z. B.").
  const last = word.split(".").pop()!;
  if (/^\p{L}$/u.test(last) && last !== "I") return false;
  // "am 3. Mai", "on the 21. of"
  if (/^\d{1,2}$/.test(word)) return false;
  return true;
}

/** Index behind the MAX_WORDSth word once one more word has begun (only then is that word complete). */
function tooLongAt(text: string): number | undefined {
  let words = 0;
  let end: number | undefined;
  for (const m of text.matchAll(/\S+/g)) {
    words++;
    if (words === MAX_WORDS) end = m.index + m[0].length;
    if (words > MAX_WORDS) return end;
  }
  return undefined;
}

/**
 * Feed it the deltas in arrival order. Every push returns what changed, in order: each sentence that just closed
 * (full text, returned exactly once as closed), then the still open rest under the next number. The text of a
 * number only grows; a closed number is never returned again (sentence scores are cached by exact text).
 */
export function createSentenceStream(): { push(delta: string): SegUpdate[]; open(): SegUpdate | undefined } {
  let rest = "";
  let seg = 0;
  let shown = "";
  return {
    push(delta) {
      rest += delta;
      const out: SegUpdate[] = [];
      for (let end = boundaryAt(rest); end !== undefined; end = boundaryAt(rest)) {
        out.push({ seg: seg++, text: rest.slice(0, end).trim() });
        rest = rest.slice(end).trimStart();
        shown = "";
      }
      const text = rest.trim();
      // A delta of nothing but spaces changes no sentence → no update.
      if (text && text !== shown) out.push({ seg, text });
      shown = text;
      return out;
    },
    open() {
      const text = rest.trim();
      return text ? { seg, text } : undefined;
    },
  };
}
