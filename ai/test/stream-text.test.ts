/** v0.5: live text → numbered sentences (ai/stream-text.ts). Pure; the text is fed word by word like the socket delivers it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { boundaryAt, createSentenceStream, type SegUpdate } from "../stream-text";

/** "Dr. Smith paid" → ["Dr.", " Smith", " paid"]: the deltas of the live model. */
const wordsOf = (text: string) => text.match(/\s*\S+/g) ?? [];

/** Feeds `text` word by word; returns the closed sentences, the open rest and every update per delta. */
function feed(text: string) {
  const stream = createSentenceStream();
  const steps = wordsOf(text).map((delta) => ({ delta, updates: stream.push(delta) }));
  const open = stream.open();
  const all = steps.flatMap((s) => s.updates);
  // the last update of every number that is no longer open
  const closed = all.filter((u, i) => u.seg !== open?.seg && !all.slice(i + 1).some((x) => x.seg === u.seg)).map((u) => u.text);
  return { stream, steps, all, closed, open: open?.text };
}

test("a sentence is closed only by the word that follows it; the last one stays open", () => {
  const { steps, closed, open } = feed("Dr. Smith paid 3.5 dollars. Then he left.");
  assert.deepEqual(closed, ["Dr. Smith paid 3.5 dollars."]);
  assert.equal(open, "Then he left.");
  const closedAt = steps.findIndex((s) => s.updates.some((u) => u.seg === 1));
  assert.equal(steps[closedAt]!.delta, " Then", "not at 'dollars.', only when the next word arrives");
  assert.deepEqual(steps[closedAt]!.updates, [
    { seg: 0, text: "Dr. Smith paid 3.5 dollars." },
    { seg: 1, text: "Then" },
  ]);
  assert.deepEqual(steps[closedAt - 1]!.updates, [{ seg: 0, text: "Dr. Smith paid 3.5 dollars." }], "the full stop alone closes nothing");
});

test("dates, short forms and dotted names do not split", () => {
  assert.deepEqual(feed("Wir treffen uns am 3. Mai in Berlin.").closed, []);
  assert.equal(feed("Wir treffen uns am 3. Mai in Berlin.").open, "Wir treffen uns am 3. Mai in Berlin.");
  assert.deepEqual(feed("We sell fruit, e.g. the red apples").closed, []);
  assert.deepEqual(feed("This is U.S. policy now").closed, []);
  // The last letter of a dotted short form is no sentence end, even before a capital: only the next word could tell,
  // and "U.S. Army" is as likely as "…in the U.S. Then". When unsure, do not end.
  assert.deepEqual(feed("He joined the U.S. Army in May").closed, []);
  assert.deepEqual(feed("We met at 5 p.m. Then we left").closed, []);
  assert.equal(boundaryAt("the U.S. Army"), undefined);
  assert.deepEqual(feed("Wir treffen uns am 21. Mai in Berlin.").closed, [], "a date has one or two digits");
  assert.equal(boundaryAt("on the 21. Of May"), undefined);
  assert.deepEqual(feed("Das kostet ca. Zehn Euro, z.B. Hier und bzw. Dort").closed, []);
  assert.deepEqual(feed("It was written by J. K. Rowling in Prof. Smith's house").closed, []);
  assert.deepEqual(feed("Visit example.com today and pay 3.5 dollars in the U.S.A today").closed, [], "no whitespace behind the dot");
  assert.deepEqual(feed("He said no. Then he left").closed, [], "'No. 5' wins: when unsure, do not end");
});

test("a real sentence end after such a word still splits", () => {
  assert.deepEqual(feed("He met Dr. Smith. Then he left").closed, ["He met Dr. Smith."]);
  assert.deepEqual(feed("So war das. Und dann kam er").closed, ["So war das."]);
  assert.deepEqual(feed("It was me and I. Then we left").closed, ["It was me and I."], "'I' is a word, not an initial");
  assert.deepEqual(feed("He paid 350. Then he left").closed, ["He paid 350."], "only numbers of one or two digits read as a date");
  assert.deepEqual(feed("He was born in 1999. Then they moved").closed, ["He was born in 1999."]);
  assert.deepEqual(feed('She said "go." Then he left').closed, ['She said "go."'], "the closing quote belongs to the sentence");
  assert.deepEqual(feed('It is over. "Really" he said').closed, ["It is over."], "an opening quote is looked through");
  assert.deepEqual(feed("we stop. then we go").closed, [], "a lower-case word goes on");
});

test("question and exclamation marks end a sentence; an ellipsis only before a new start", () => {
  const a = feed("Wait... what? No!");
  assert.deepEqual(a.closed, ["Wait... what?"], "split only behind '?'");
  assert.equal(a.open, "No!");
  assert.deepEqual(feed("Really?! yes").closed, ["Really?!"]);
  assert.deepEqual(feed("Wait… What is this").closed, ["Wait…"]);
  assert.deepEqual(feed("Wait... 3 more to go").closed, ["Wait..."]);
  assert.deepEqual(feed("and then… nothing happened").closed, []);
  // A quote opens something new, whatever the case of the word in it.
  assert.deepEqual(feed('Wait... "What is this" he said').closed, ["Wait..."]);
  assert.deepEqual(feed("He paused… “no” was all he said").closed, ["He paused…"]);
  assert.equal(boundaryAt('Wait... "'), 7, "the quote itself confirms the end");
});

test("without punctuation the text is cut behind the 40th word", () => {
  const text = Array.from({ length: 45 }, (_, i) => `w${i + 1}`).join(" ");
  const { closed, open, steps } = feed(text);
  assert.equal(closed.length, 1);
  assert.equal(closed[0]!.split(" ").length, 40);
  assert.equal(closed[0]!.split(" ").at(-1), "w40");
  assert.equal(open, "w41 w42 w43 w44 w45");
  assert.equal(steps.findIndex((s) => s.updates.some((u) => u.seg === 1)), 40, "cut when the 41st word begins: only then is the 40th complete");
  // Exactly 40 words are not "more than 40": nothing is cut, the 40th word may still be growing.
  assert.deepEqual(steps[39]!.updates, [{ seg: 0, text: closed[0]! }]);
  const forty = closed[0]!;
  assert.equal(boundaryAt(forty), undefined);
  assert.equal(boundaryAt(`${forty} `), undefined);
  assert.equal(boundaryAt(`${forty} w`), forty.length, "behind the 40th word, once the 41st has begun");
  // The live model also sends parts of words: the 40th word must not be cut in two.
  const parts = createSentenceStream();
  parts.push(Array.from({ length: 39 }, (_, i) => `w${i + 1}`).join(" "));
  assert.deepEqual(parts.push(" w4"), [{ seg: 0, text: forty.slice(0, -1) }]);
  assert.deepEqual(parts.push("0"), [{ seg: 0, text: forty }], "still the same sentence, the word is whole");
  assert.deepEqual(parts.open(), { seg: 0, text: forty });
  assert.deepEqual(parts.push(" w41"), [
    { seg: 0, text: forty },
    { seg: 1, text: "w41" },
  ]);
  // An end behind the 40th word does not move the cut: the result must not depend on how the text was sliced into deltas.
  const long = `${text}. Then more`;
  const whole = createSentenceStream().push(long);
  assert.deepEqual(whole.map((u) => u.text), [closed[0], "w41 w42 w43 w44 w45.", "Then more"]);
  assert.deepEqual(feed(long).all.filter((u) => u.seg === 0).at(-1)!.text, closed[0]);
});

test("a trailing full stop with nothing behind it closes nothing, not even with spaces", () => {
  const stream = createSentenceStream();
  assert.deepEqual(stream.push("That is all."), [{ seg: 0, text: "That is all." }]);
  assert.deepEqual(stream.push(" "), [], "no word yet → no update");
  assert.deepEqual(stream.push('"'), [{ seg: 0, text: 'That is all. "' }], "a quote alone does not say how the next word starts");
  assert.deepEqual(stream.open(), { seg: 0, text: 'That is all. "' });
  assert.equal(boundaryAt("That is all."), undefined);
  assert.equal(boundaryAt("That is all.  "), undefined);
  assert.equal(boundaryAt("That is all. N"), 12, "the index just behind the mark");
  assert.equal(boundaryAt('He said "go." Then'), 13, "behind the closing quote");
  // A mark with no word in front of it ends nothing, also where the next word alone would say "new sentence".
  assert.equal(boundaryAt("... and so on"), undefined);
  assert.equal(boundaryAt("... And so on"), undefined);
  assert.equal(boundaryAt("… And so on"), undefined);
  assert.equal(boundaryAt("?! What now"), undefined);
  assert.equal(boundaryAt("So ... Then we go"), undefined, "a mark that stands alone has no word either");
  assert.deepEqual(createSentenceStream().push("... And so on"), [{ seg: 0, text: "... And so on" }], "no empty sentence in front");
  assert.equal(createSentenceStream().open(), undefined);
});

test("numbers rise by one, a closed number is returned exactly once, the open text only grows", () => {
  const text = "Hi everyone, welcome back. Today we talk about money! Are you ready? They are lying to you. Share this now";
  const { all, closed, open } = feed(text);
  assert.deepEqual(closed, ["Hi everyone, welcome back.", "Today we talk about money!", "Are you ready?", "They are lying to you."]);
  assert.equal(open, "Share this now");

  const seen: SegUpdate[] = [];
  let highest = 0;
  const finished = new Set<number>();
  for (const u of all) {
    assert.ok(u.seg === highest || u.seg === highest + 1, `seg ${u.seg} after ${highest}`);
    if (u.seg > highest) finished.add(highest);
    assert.ok(!finished.has(u.seg), `seg ${u.seg} came again after a later one`);
    const before = seen.filter((x) => x.seg === u.seg).at(-1);
    if (before) assert.ok(u.text.startsWith(before.text), `"${before.text}" → "${u.text}"`);
    highest = u.seg;
    seen.push(u);
  }
  assert.equal(highest, 4);
  // Closing is its own update (the same words once more, now complete): one per sentence, as the last of its number.
  for (const seg of [0, 1, 2, 3]) {
    const texts = seen.filter((u) => u.seg === seg).map((u) => u.text);
    assert.equal(texts.at(-1), closed[seg]);
    assert.equal(texts.filter((x) => x === closed[seg]).length, 2, "once while open, once as closed, never again");
  }

  // The same text in one delta gives the same sentences.
  assert.deepEqual(createSentenceStream().push(text).map((u) => u.text), [...closed, open]);
});
