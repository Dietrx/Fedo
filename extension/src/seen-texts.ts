/**
 * GLUE: how often the same text was seen in this browser session, and from how many accounts. Counted in the background
 * only, never sent anywhere. Only EXACT repeats of the normalised text count (links, handles, hashtags, digits, emoji,
 * punctuation and letter case do not matter; one changed word is another text): no two different texts are ever merged.
 * No text and no handle is kept, only salted hashes; the salt is random per browser session and lives with the state.
 * What the count means is decided in ai/slop.ts (`applySeen`). Pure: storage is passed in.
 */
import type { FeedItem, SeenCount } from "@contracts";

/** fewer words than this after the clean-up: not counted (a greeting, a chant, "Love this!") */
const MIN_WORDS = 8;
const MAX_TEXT_CHARS = 4_000;
const MAX_RECORDS = 400;
/** ids and accounts kept per text; the count stops there (the rules ask for 3 texts from 2 accounts) */
const MAX_PER_RECORD = 100;
const SAVE_EVERY_MS = 2_000;
const STATE_VERSION = 1;

/** The normalised text that is compared, or undefined when fewer than 8 words remain. */
export function textKey(text: string): string | undefined {
  if (typeof text !== "string") return undefined;
  const words = text
    // a post is short; the cap keeps the clean-up fast on a pasted wall of text (the same cap for every copy of it)
    .slice(0, MAX_TEXT_CHARS)
    .normalize("NFKC")
    .toLowerCase()
    // invisible characters (zero-width joiners and spaces, direction marks) vanish without splitting a word
    .replace(/\p{Cf}/gu, "")
    // links: with a scheme, with www., or a bare host followed by a path ("t.co/abc", "example.com/x…")
    .replace(/(?:https?:\/\/|www\.)\S+/g, " ")
    .replace(/(^|[^\p{L}\p{N}])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+\/\S*/gu, "$1 ")
    // @handles and #hashtags, not the "@" inside a word (no lookbehind: older Safari cannot parse one)
    .replace(/(^|[^\p{L}\p{N}_])[@#][\p{L}\p{N}_]+/gu, "$1 ")
    // digits, emoji, punctuation and every other sign: only letters (with their marks) stay
    .replace(/[^\p{L}\p{M}\s]/gu, " ")
    .split(/\s+/)
    // what is left of an emoji sequence (a lone variation selector) is not a word
    .filter((w) => /\p{L}/u.test(w));
  return words.length >= MIN_WORDS ? words.join(" ") : undefined;
}

function fnv1a(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h = Math.imul(h ^ (c & 0xff), 0x01000193);
    h = Math.imul(h ^ (c >>> 8), 0x01000193);
  }
  return h >>> 0;
}

/** 64 bits as 16 hex characters: FNV-1a twice, with two seeds and the salt on both sides. Not reversible to the text without the salt. */
export function saltedHash(value: string, salt: string): string {
  const a = fnv1a(`${salt}\u0000${value}`, 0x811c9dc5);
  const b = fnv1a(`${value}\u0000${salt}`, 0x9747b28c);
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** A fresh salt for one browser session. */
export function newSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A later write. In Node (tests) the timer must not keep the process alive; in the browser it is a plain timeout. */
function later(fn: () => void, ms: number): void {
  const timer: unknown = setTimeout(fn, ms);
  (timer as { unref?: () => void } | null)?.unref?.();
}

export interface SeenTexts {
  /** Counts this post and returns the count including it; undefined (and nothing stored) for what is never counted. */
  note(item: FeedItem): Promise<SeenCount | undefined>;
  /** how many different texts are remembered */
  size(): number;
}

interface Seen {
  /** salted hashes of item ids: the same post counts once, however often it is analysed */
  ids: Set<string>;
  /** salted hashes of lower-cased author handles */
  accounts: Set<string>;
  first: number;
  last: number;
}
/** what is written to storage: hashes and times only */
interface SavedState {
  v: number;
  salt: string;
  records: [key: string, ids: string[], accounts: string[], first: number, last: number][];
}

const hashList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_PER_RECORD) : []);

export function createSeenTexts(o: {
  /** the salt of a NEW state; a loaded state brings its own, so its counts go on */
  salt: string;
  /** at most this many texts (default 400); the one seen longest ago goes first */
  max?: number;
  /** the saved state (chrome.storage.session), read once */
  load?: () => Promise<unknown>;
  /** write the state; called at most every 2 s */
  save?: (state: unknown) => void;
  /** for tests */
  now?: () => number;
  /** for tests: how a later write is scheduled (default `setTimeout`) */
  defer?: (fn: () => void, ms: number) => void;
}): SeenTexts {
  const max = o.max && o.max >= 1 ? Math.floor(o.max) : MAX_RECORDS;
  const now = o.now ?? Date.now;
  const defer = o.defer ?? later;
  let salt = o.salt;
  /** insertion order = order of the last sighting: the first key is the text seen longest ago */
  const records = new Map<string, Seen>();

  function restore(state: unknown) {
    const s = state as Partial<SavedState> | null | undefined;
    if (!s || typeof s !== "object" || s.v !== STATE_VERSION || typeof s.salt !== "string" || !s.salt || !Array.isArray(s.records)) return;
    const rows = s.records
      .filter((r): r is SavedState["records"][number] => Array.isArray(r) && typeof r[0] === "string" && typeof r[3] === "number" && typeof r[4] === "number")
      .sort((a, b) => a[4] - b[4])
      .slice(-max);
    salt = s.salt;
    records.clear();
    for (const [key, ids, accounts, first, last] of rows) records.set(key, { ids: new Set(hashList(ids)), accounts: new Set(hashList(accounts)), first, last });
  }

  let savedAt = -Infinity;
  let saveWaiting = false;
  const write = () => {
    saveWaiting = false;
    savedAt = now();
    const state: SavedState = { v: STATE_VERSION, salt, records: [...records].map(([key, r]) => [key, [...r.ids], [...r.accounts], r.first, r.last]) };
    try {
      o.save?.(state);
    } catch (e) {
      console.debug("[fedo] repeat count not saved", e);
    }
  };
  const scheduleSave = () => {
    if (!o.save || saveWaiting) return;
    const wait = savedAt + SAVE_EVERY_MS - now();
    if (wait <= 0) return write();
    saveWaiting = true;
    defer(write, wait);
  };

  function count(item: FeedItem): SeenCount | undefined {
    // A front page shows one teaser several times; the reader's own text and marked text are not feed posts.
    if (!item || item.platform === "web" || item.kind === "draft" || item.kind === "selection" || item.kind === "article") return undefined;
    const key = textKey(item.text);
    if (!key || typeof item.id !== "string" || !item.id) return undefined;
    const hash = saltedHash(key, salt);
    const t = now();
    const seen = records.get(hash) ?? { ids: new Set<string>(), accounts: new Set<string>(), first: t, last: t };
    seen.last = t;
    if (seen.ids.size < MAX_PER_RECORD) seen.ids.add(saltedHash(item.id, salt));
    const handle = typeof item.author?.handle === "string" ? item.author.handle.trim().replace(/^@/, "").toLowerCase() : "";
    if (handle && seen.accounts.size < MAX_PER_RECORD) seen.accounts.add(saltedHash(handle, salt));
    // seen now = the youngest
    records.delete(hash);
    records.set(hash, seen);
    for (const oldest of records.keys()) {
      if (records.size <= max) break;
      records.delete(oldest);
    }
    scheduleSave();
    return { texts: seen.ids.size, accounts: seen.accounts.size };
  }

  // Calls run ONE AFTER ANOTHER: two analyses that finish together must not both read the old count.
  // The first link of the chain is the one load of the saved state.
  let chain: Promise<unknown> = o.load
    ? Promise.resolve()
        .then(o.load)
        .then(restore)
        .catch((e) => console.debug("[fedo] repeat count: saved state not readable, starting empty", e))
    : Promise.resolve();

  return {
    note(item) {
      const next = chain.then(() => count(item));
      chain = next.catch(() => {});
      return next;
    },
    size: () => records.size,
  };
}
