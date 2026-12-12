/**
 * The session repeat count (seen-texts.ts): the same text, how many posts, how many accounts. Exact repeats of the
 * normalised text only; hashes only. A fake store and a fake clock: no chrome.*, no timers, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FeedItem } from "@contracts";
import { createSeenTexts, newSalt, saltedHash, textKey } from "./seen-texts";

const TEXT = "Nobody talks about this simple morning routine that quietly changed everything for our whole team";
const OTHER = "Yesterday the council voted to keep the old swimming pool open for another two summers";

let n = 0;
const post = (over: Partial<FeedItem> = {}): FeedItem => ({
  id: `x:${++n}`,
  platform: "x",
  author: { handle: "growthwizard" },
  text: TEXT,
  hashtags: [],
  media: [],
  scrapedAt: 1,
  ...over,
});
const seen = (over: Partial<Parameters<typeof createSeenTexts>[0]> = {}) => createSeenTexts({ salt: "pepper", ...over });

// ── textKey ──────────────────────────────────────────────────────────────────────────
test("textKey: links, handles, hashtags, digits, emoji, punctuation and letter case do not matter", () => {
  const key = textKey(TEXT)!;
  assert.equal(key, TEXT.toLowerCase());
  const variants = [
    TEXT.toUpperCase(),
    `${TEXT}!!! 🔥🔥 https://t.co/AbC123`,
    `@someone @other_one ${TEXT} #growth #Morning2026`,
    `${TEXT} 👉 example.com/offer?id=7 www.example.org`,
    TEXT.replace("simple", "simple, ").replace("routine", "routine… 100%"),
    `1. ${TEXT} (2026)`,
    TEXT.replace("morning", "mor​ning"),
    `${TEXT} ❤️ 1️⃣ 👍🏽`,
    TEXT.replace(/ /g, "  \n"),
    "Ｎｏｂｏｄｙ" + TEXT.slice(6),
  ];
  for (const v of variants) assert.equal(textKey(v), key, v);
});

test("textKey: one changed word is another text (exact repeats only)", () => {
  assert.notEqual(textKey(TEXT.replace("simple", "easy")), textKey(TEXT));
  assert.notEqual(textKey(TEXT.replace("our whole team", "our team")), textKey(TEXT));
});

test("textKey: fewer than eight words left is nothing", () => {
  assert.equal(textKey("Love this! 🙌"), undefined);
  assert.equal(textKey("one two three four five six seven"), undefined);
  assert.equal(typeof textKey("one two three four five six seven eight"), "string");
  // links, handles, tags and numbers are not words
  assert.equal(textKey("one two three four five six seven https://example.com/eight @nine #ten 11 12"), undefined);
  assert.equal(textKey(""), undefined);
  assert.equal(textKey(undefined as unknown as string), undefined);
});

test("textKey: other scripts and accents are words too", () => {
  const de = "Über Nacht hat sich für unser ganzes Team wirklich alles geändert";
  assert.equal(textKey(de), de.toLowerCase());
  assert.equal(textKey(`${de} 🚀`), textKey(de.toUpperCase()));
});

test("textKey: an e-mail address is not a handle, a pasted wall of text stays fast", () => {
  assert.equal(textKey("write to name@example.org about the new opening hours of our small shop"), "write to name example org about the new opening hours of our small shop");
  const t0 = Date.now();
  textKey("a-".repeat(20_000) + " and some more words to have eight of them here");
  assert.ok(Date.now() - t0 < 500, `took ${Date.now() - t0} ms`);
});

// ── saltedHash ───────────────────────────────────────────────────────────────────────
test("saltedHash: 16 hex characters, the same for the same input, different with another salt or value", () => {
  const h = saltedHash("some value", "salt-a");
  assert.match(h, /^[0-9a-f]{16}$/);
  assert.equal(saltedHash("some value", "salt-a"), h);
  assert.notEqual(saltedHash("some value", "salt-b"), h);
  assert.notEqual(saltedHash("some valuf", "salt-a"), h);
  assert.notEqual(saltedHash("", "salt-a"), saltedHash("", "salt-b"));
  // no collisions among a few thousand short values
  const all = new Set(Array.from({ length: 5000 }, (_, i) => saltedHash(`x:${i}`, "salt-a")));
  assert.equal(all.size, 5000);
});

test("newSalt: random, 32 hex characters", () => {
  assert.match(newSalt(), /^[0-9a-f]{32}$/);
  assert.notEqual(newSalt(), newSalt());
});

// ── note ─────────────────────────────────────────────────────────────────────────────
test("the same text from three posts and two accounts", async () => {
  const s = seen();
  assert.deepEqual(await s.note(post({ author: { handle: "growthwizard" } })), { texts: 1, accounts: 1 });
  assert.deepEqual(await s.note(post({ author: { handle: "GrowthWizard" } })), { texts: 2, accounts: 1 });
  assert.deepEqual(await s.note(post({ author: { handle: "morningperson" } })), { texts: 3, accounts: 2 });
  assert.equal(s.size(), 1);
});

test("the same post counts once, however often it is analysed", async () => {
  const s = seen();
  const item = post();
  await s.note(item);
  await s.note(item);
  assert.deepEqual(await s.note({ ...item }), { texts: 1, accounts: 1 });
});

test("a different text is another record; one changed word too", async () => {
  const s = seen();
  await s.note(post());
  assert.deepEqual(await s.note(post({ text: OTHER, author: { handle: "townpaper" } })), { texts: 1, accounts: 1 });
  assert.deepEqual(await s.note(post({ text: TEXT.replace("simple", "easy") })), { texts: 1, accounts: 1 });
  assert.equal(s.size(), 3);
});

test("the same text with other links, handles, digits, emoji, punctuation and case is the same record", async () => {
  const s = seen();
  await s.note(post({ author: { handle: "aaa_account" } }));
  await s.note(post({ text: `${TEXT.toUpperCase()}!!! 🔥 https://t.co/xYz9`, author: { handle: "bbb_account" } }));
  const count = await s.note(post({ text: `@friend 3) ${TEXT} #routine 2026 example.com/buy`, author: { handle: "ccc_account" } }));
  assert.deepEqual(count, { texts: 3, accounts: 3 });
  assert.equal(s.size(), 1);
});

test("an empty handle adds no account", async () => {
  const s = seen();
  assert.deepEqual(await s.note(post({ author: { handle: "" } })), { texts: 1, accounts: 0 });
  assert.deepEqual(await s.note(post({ author: { handle: "  " } })), { texts: 2, accounts: 0 });
  assert.deepEqual(await s.note(post({ author: { handle: "@GrowthWizard" } })), { texts: 3, accounts: 1 });
  assert.deepEqual(await s.note(post({ author: { handle: "growthwizard" } })), { texts: 4, accounts: 1 });
});

test("never counted: short texts, web pages, drafts, marked text, articles", async () => {
  const s = seen();
  await s.note(post());
  assert.equal(s.size(), 1);
  assert.equal(await s.note(post({ text: "Love this! 🙌" })), undefined);
  assert.equal(await s.note(post({ platform: "web" })), undefined);
  assert.equal(await s.note(post({ kind: "draft" })), undefined);
  assert.equal(await s.note(post({ kind: "selection" })), undefined);
  assert.equal(await s.note(post({ kind: "article" })), undefined);
  assert.equal(await s.note(post({ platform: "web", kind: "article" })), undefined);
  assert.equal(s.size(), 1);
  // and none of them was counted into the record that is there
  assert.deepEqual(await s.note(post()), { texts: 2, accounts: 1 });
});

test("at most 400 texts: the one seen longest ago goes first", async () => {
  const s = seen();
  const words = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliett", "kilo", "lima", "mike", "november", "oscar", "papa", "quebec", "romeo", "sierra", "tango"];
  // 401 different texts: every text is eight words, the last two picked by its number
  const text = (i: number) => `we all saw the same thing about ${words[i % 20]} ${words[Math.floor(i / 20) % 20]} ${words[Math.floor(i / 400) % 20]}`;
  assert.equal(new Set(Array.from({ length: 401 }, (_, i) => textKey(text(i)))).size, 401);
  for (let i = 0; i < 400; i++) await s.note(post({ text: text(i) }));
  assert.equal(s.size(), 400);
  await s.note(post({ text: text(400) }));
  assert.equal(s.size(), 400);
  // the second text is still known, the first one starts again at one
  assert.deepEqual(await s.note(post({ text: text(1) })), { texts: 2, accounts: 1 });
  assert.deepEqual(await s.note(post({ text: text(0) })), { texts: 1, accounts: 1 });
  assert.equal(s.size(), 400);
});

test("a text seen again is the youngest: it outlives texts that came after it", async () => {
  const s = seen({ max: 2 });
  await s.note(post({ text: TEXT }));
  await s.note(post({ text: OTHER }));
  await s.note(post({ text: TEXT })); // TEXT is the youngest now
  await s.note(post({ text: `${OTHER} and the new slide stays closed` })); // OTHER falls out
  assert.equal(s.size(), 2);
  assert.deepEqual(await s.note(post({ text: TEXT })), { texts: 3, accounts: 1 });
});

test("two calls started together count one after the other: 1 then 2, never 1 and 1", async () => {
  let release!: () => void;
  const s = seen({ load: () => new Promise((resolve) => (release = () => resolve(undefined))) });
  const first = s.note(post({ author: { handle: "aaa_account" } }));
  const second = s.note(post({ author: { handle: "bbb_account" } }));
  const third = s.note(post({ author: { handle: "ccc_account" } }));
  await Promise.resolve();
  release();
  assert.deepEqual(await Promise.all([first, second, third]), [
    { texts: 1, accounts: 1 },
    { texts: 2, accounts: 2 },
    { texts: 3, accounts: 3 },
  ]);
});

test("the saved state holds hashes only: no word of a text, no handle, no post id", async () => {
  const saved: unknown[] = [];
  const s = seen({ save: (state) => saved.push(structuredClone(state)) });
  const items = [post({ author: { handle: "growthwizard" } }), post({ author: { handle: "MorningPerson" } }), post({ text: OTHER, author: { handle: "townpaper" } })];
  for (const item of items) await s.note(item);
  assert.ok(saved.length >= 1);
  const json = JSON.stringify(saved).toLowerCase();
  for (const item of items) {
    for (const word of item.text.toLowerCase().split(/\s+/).filter((w) => w.length >= 4)) assert.equal(json.includes(word), false, word);
    assert.equal(json.includes(item.author.handle.toLowerCase()), false, item.author.handle);
    assert.equal(json.includes(item.id), false, item.id);
  }
});

test("the state is written at most every two seconds", async () => {
  const clock = { t: 1_000_000 };
  const saved: unknown[] = [];
  const later: Array<() => void> = [];
  const s = seen({ now: () => clock.t, save: (state) => saved.push(state), defer: (fn) => later.push(fn) });
  await s.note(post());
  assert.equal(saved.length, 1, "the first sighting is written at once");
  await s.note(post());
  await s.note(post());
  assert.equal(saved.length, 1);
  assert.equal(later.length, 1, "one later write, not one per call");
  clock.t += 2_000;
  for (const fn of later.splice(0)) fn();
  assert.equal(saved.length, 2);
  clock.t += 2_000;
  await s.note(post());
  assert.equal(saved.length, 3);
});

test("a saved state is loaded once and its counts go on, with its own salt", async () => {
  let state: unknown;
  const before = seen({ salt: "salt-of-the-first-worker", save: (st) => (state = structuredClone(st)) });
  await before.note(post({ author: { handle: "aaa_account" } }));
  // the second write would wait two seconds: take the state after a fresh first write instead
  const again = seen({ salt: "salt-of-the-first-worker", now: () => 5_000_000, save: (st) => (state = structuredClone(st)), load: async () => state });
  await again.note(post({ author: { handle: "bbb_account" } }));

  let loads = 0;
  const after = seen({
    salt: "a-new-salt-that-must-not-be-used",
    load: async () => {
      loads++;
      return state;
    },
  });
  assert.deepEqual(await after.note(post({ author: { handle: "ccc_account" } })), { texts: 3, accounts: 3 });
  // an account that was counted before the restart is recognised: the loaded salt is in use
  assert.deepEqual(await after.note(post({ author: { handle: "AAA_account" } })), { texts: 4, accounts: 3 });
  assert.equal(loads, 1);
  assert.equal(after.size(), 1);
});

test("a broken or unreadable saved state starts empty, and counting works", async () => {
  for (const load of [async () => "nonsense", async () => ({ v: 99, salt: "x", records: [] }), async () => ({ v: 1, salt: "x", records: "many" }), async () => null, () => Promise.reject(new Error("no storage"))]) {
    const s = seen({ load });
    assert.deepEqual(await s.note(post()), { texts: 1, accounts: 1 });
  }
  // rows that are not rows are skipped, good rows are kept
  const s = seen({ load: async () => ({ v: 1, salt: "pepper", records: [["k1", ["a", "b"], ["c"], 1, 2], "bad", ["k2", "bad", 7, 3, 4], [5]] }) });
  await s.note(post());
  assert.equal(s.size(), 3);
});

test("a failing save never breaks the count", async () => {
  const s = seen({
    save: () => {
      throw new Error("quota");
    },
  });
  assert.deepEqual(await s.note(post()), { texts: 1, accounts: 1 });
  assert.deepEqual(await s.note(post()), { texts: 2, accounts: 1 });
});
