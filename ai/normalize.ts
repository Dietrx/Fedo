/**
 * Text clean-up for the link rules (ai/links.ts). Pure: no network, no `chrome`, no `document`, no imports.
 *
 * A lure is often written so that a word filter does not see it: "cl4im", "a i r d r o p", a Cyrillic "С" in "Сrypto",
 * a zero-width character inside "wallet", "metamask-rewards[.]xyz". This file undoes those tricks and COUNTS them,
 * because the trick itself is evidence. Ordinary text is left alone: "24 hours" stays, a Russian sentence stays.
 *
 * Seven operations, in this order:
 *   1 NFKC                      full-width, mathematical and enclosed letters become plain letters
 *   2 invisible characters      counted when they stand between two letters, then removed
 *   3 broken addresses          hxxp://, [.], (dot), " dot com", "example . com" become a normal address
 *   4 spaced letters            "a i r d r o p", "c.l.a.i.m": joined ONLY when the result is a watch word
 *   5 look-alike letters        Cyrillic and Greek to Latin, ONLY in a word that mixes scripts or becomes a watch word
 *   6 leetspeak                 0→o 1→i 3→e 4→a 5→s 7→t 8→b @→a $→s !→i, ONLY when the word becomes a watch word
 *   7 lower case, single spaces
 * Known limit: emoji used as letters (🅰, regional indicators) are not folded.
 */

export interface Normalized {
  text: string;
  /** how many addresses were written so that they are not a link (operation 3) */
  defanged: number;
  /** invisible characters found between two letters (operation 2) */
  invisible: number;
  /** watch words that only appeared after clean-up (operations 2, 4, 5, 6) */
  obfuscated: string[];
}

/** Words a lure needs. Only these are ever un-leeted or re-joined, so normal text cannot be bent into them by accident. */
export const WATCH_WORDS: readonly string[] = [
  "claim", "airdrop", "wallet", "free", "giveaway", "crypto", "pump", "connect", "seed", "phrase", "bonus", "profit",
  "verify", "reward", "token", "tokens", "bitcoin", "invest", "support", "recovery", "telegram", "whatsapp",
];
const WATCH = new Set(WATCH_WORDS);
const MAX_WATCH_LENGTH = Math.max(...WATCH_WORDS.map((w) => w.length)) + 2;
const isWatch = (word: string) => WATCH.has(word) || (word.endsWith("s") && WATCH.has(word.slice(0, -1)));

// U+00AD, U+034F, U+061C, U+180E, U+200B–200F, U+202A–202E, U+2060–2064, U+FEFF, U+FE00–FE0F, tag characters
const INV = "\\u00AD\\u034F\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\uFEFF\\uFE00-\\uFE0F\\u{E0000}-\\u{E007F}";
const INVISIBLE = new RegExp(`[${INV}]`, "gu");
/**
 * Between two Latin, Cyrillic or Greek letters. An emoji's variation selector is not evasion, and Persian or Indic
 * spelling needs its joiners, so those are removed without being counted.
 */
const LETTER = "\\p{Script=Latin}\\p{Script=Cyrillic}\\p{Script=Greek}";
const INVISIBLE_IN_WORD = new RegExp(`(?<=[${LETTER}])[${INV}]+(?=[${LETTER}])`, "gu");
const WORD_WITH_INVISIBLE = new RegExp(`[\\p{L}\\p{N}]+(?:[${INV}]+[\\p{L}\\p{N}]+)+`, "gu");

/** Endings accepted after a spelled-out or spaced dot. Short on purpose: "see you . live" must stay a sentence. */
const DOT_TLD = "(?:com|net|org|io|xyz|top|shop|app|site|online|click|info|link|co|de|me)";
const DEFANG: [RegExp, string][] = [
  [/(?<![\p{L}\p{N}])hxxp(s?)(?::|\[:\])\/\//giu, "http$1://"],
  [/(?<=[\p{L}\p{N}])\s*[\[({]\s*(?:\.|dot)\s*[\])}]\s*(?=[\p{L}\p{N}])/giu, "."],
  [new RegExp(`(?<=[\\p{L}\\p{N}])\\s+dot\\s+(?=${DOT_TLD}(?![\\p{L}\\p{N}])(?!\\s+(?:bubble|boom|era|crash|bust|compan)))`, "giu"), "."],
  [new RegExp(`(?<=[\\p{L}\\p{N}])\\s+\\.\\s+(?=${DOT_TLD}(?![\\p{L}\\p{N}]))`, "giu"), "."],
];

const SPACED = /(?<![\p{L}\p{N}])(?:[\p{L}\p{N}@$!][ .\-_·•*]){3,}[\p{L}\p{N}@$!](?![\p{L}\p{N}])/gu;

/** Cyrillic and Greek letters that look like a Latin one. Exported for ai/slop.ts (`cleanText`). */
export const LOOKALIKE: Record<string, string> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ј: "j", ѕ: "s", һ: "h", к: "k", м: "m", т: "t", н: "h", в: "b",
  А: "A", Е: "E", О: "O", Р: "P", С: "C", У: "Y", Х: "X", І: "I", Ј: "J", Ѕ: "S", К: "K", М: "M", Т: "T", Н: "H", В: "B",
  ο: "o", α: "a", ν: "v", ρ: "p", τ: "t", ι: "i", κ: "k", ε: "e",
  Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
};
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "!": "i" };

const latin = (word: string) => [...word].map((c) => LOOKALIKE[c] ?? c).join("");
const unleet = (word: string, one = "i") => [...word].map((c) => (c === "1" ? one : (LEET[c] ?? c))).join("");
/** The watch word a disguised word stands for, if any ("1" is read as i, then as l). */
function watchWordIn(word: string): string | undefined {
  const base = latin(word).toLowerCase();
  for (const candidate of [base, unleet(base), unleet(base, "l")]) if (isWatch(candidate)) return candidate;
  return undefined;
}

/** A word; `@ $ !` count only INSIDE it, so "$PEPE", "@handle" and "free!" are not read as leetspeak. */
const TOKEN = /[\p{L}\p{N}]+(?:[@$!][\p{L}\p{N}]+)*/gu;
const FOREIGN = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
const LATIN = /\p{Script=Latin}/u;
const LEET_CHAR = /[\d@$!]/;
/**
 * An address ("https://…", "name.tld"). Left as written: the link rules read the real host. Folding a look-alike
 * letter here would turn a look-alike domain into the brand's own.
 */
const ADDRESS = /:\/\/|[\p{L}\p{N}]\.\p{L}{2,}/u;

export function normalizeText(raw: string): Normalized {
  const obfuscated: string[] = [];
  const found = (word: string) => void (obfuscated.includes(word) || obfuscated.push(word));

  // 1
  let text = raw.normalize("NFKC");

  // 2
  const invisible = [...text.matchAll(INVISIBLE_IN_WORD)].reduce((n, m) => n + [...m[0]].length, 0);
  if (invisible) {
    for (const m of text.matchAll(WORD_WITH_INVISIBLE)) {
      const hit = watchWordIn(m[0].replace(INVISIBLE, ""));
      if (hit) found(hit);
    }
  }
  text = text.replace(INVISIBLE, "");

  // 3
  let defanged = 0;
  for (const [re, to] of DEFANG) {
    text = text.replace(re, (...args: unknown[]) => {
      defanged++;
      return to.replace("$1", typeof args[1] === "string" ? args[1] : "");
    });
  }

  // 4: the longest run from the start of the spaced letters that spells a watch word; what follows stays as written.
  text = text.replace(SPACED, (match) => {
    const all = [...match]; // letter, separator, letter, …
    const chars = all.filter((_, i) => i % 2 === 0);
    // The longest watch word has 8 letters (plus a plural s): trying every prefix of a long run was quadratic.
    for (let n = Math.min(chars.length, MAX_WATCH_LENGTH); n >= 4; n--) {
      const hit = watchWordIn(chars.slice(0, n).join(""));
      if (!hit) continue;
      found(hit);
      return hit + all.slice(2 * n - 1).join("");
    }
    return match;
  });

  // 5 + 6, word by word
  text = text
    .split(/(\s+)/)
    .map((chunk) => (ADDRESS.test(chunk) ? chunk : chunk.replace(TOKEN, (token) => foldToken(token, found))))
    .join("");

  // 7
  return { text: text.toLowerCase().replace(/\s+/g, " ").trim(), defanged, invisible, obfuscated };
}

function foldToken(token: string, found: (word: string) => void): string {
  const foreign = FOREIGN.test(token);
  const leet = LEET_CHAR.test(token) && /\p{L}/u.test(token);
  if (!foreign && !leet) return token;
  if (isWatch(token.toLowerCase())) return token;
  const hit = watchWordIn(token);
  if (hit) {
    found(hit);
    return hit;
  }
  // No watch word: only a word that MIXES scripts is folded ("mеtamask" with a Cyrillic е). Plain Russian or Greek stays.
  return foreign && LATIN.test(token) ? latin(token) : token;
}
