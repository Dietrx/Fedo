/**
 * Contra round 2: the slop rules (ai/slop.ts), the notice, the repeat count and their wiring. Plain node:test, no network.
 * Every text here is synthetic except the gold rows of test 14 and test 17 (eval/gold/core.jsonl, read only).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { AnalysisInput, AnalysisResult, Analyzer, FeedItem, MediaVerdict, SlopNotice } from "@contracts";
import { loadCalibration } from "../calibration";
import { CASES } from "../dev/cases";
import { scoreSignals } from "../engine";
import { calibrateResult, createAnalyzer } from "../index";
import { analyzeLocally } from "../mock";
import { applySeen, cleanText, decideSlop, slopHits, slopLocalScore, slopNoticeOf, type SlopHit } from "../slop";
import { withSlop } from "../with-slop";

let n = 0;
const item = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `x:slop-${++n}`,
  platform: "x",
  author: { handle: "someone" },
  text,
  hashtags: [],
  media: [],
  scrapedAt: 0,
  ...extra,
});
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({ kind: "post", item: item(text, extra) });

/** Every text a test ran through the rules: the last test checks that every quote of every one of them is verbatim. */
const SEEN_TEXTS: string[] = [];
const hits = (raw: string, opts?: { web?: boolean; article?: boolean }): SlopHit[] => {
  SEEN_TEXTS.push(raw);
  return slopHits(raw, opts);
};
const rules = (found: SlopHit[]) => found.map((h) => h.rule);
/** The notice as the analyzer builds it: the local result first, then the notice on top. */
const notice = (input: AnalysisInput, extra: Partial<AnalysisResult> = {}): SlopNotice | undefined => {
  SEEN_TEXTS.push(input.item.text);
  return slopNoticeOf(input, { ...analyzeLocally(input), ...extra });
};
const quiet = (t: { mock: { method: (o: object, m: "debug", f: () => void) => unknown } }) => t.mock.method(console, "debug", () => {});

// ── 1, 2: chatbot wording ────────────────────────────────────────────────────────────────

const CHATBOT_LINES = [
  "As an AI language model, I can offer some general insights on this topic.",
  "Certainly! Here's a tweet about your new coffee shop opening on Friday:",
  "I'm sorry, but I cannot assist with that request. Is there anything else?",
  "Thank you for your order. Best regards, [Your Name] from the support team",
  "Als KI-Sprachmodell habe ich keine eigene Meinung zu diesem Thema.",
  "Gerne! Hier ist ein Instagram-Beitrag für deine neue Bäckerei in Leipzig:",
  "Ich kann bei dieser Anfrage nicht helfen, aber ich erkläre gern die Regeln.",
  "Natürlich, hier ist dein Entwurf für die Antwort an den Vermieter:",
];

test("(1) eight pasted chatbot lines (EN + DE, one with a bracket placeholder) → label, strong, ai: true, reason chatbot_wording", (t) => {
  quiet(t);
  for (const line of CHATBOT_LINES) {
    const found = hits(line);
    const d = decideSlop(found);
    assert.deepEqual([d.label, d.strong], [true, true], line);
    assert.equal(found[0]!.rule, "chatbot_wording", line);
    const got = notice(post(line))!;
    assert.equal(got.ai, true, line);
    assert.equal(got.reasons[0], "chatbot_wording", line);
    assert.equal(got.provider, "rules", line);
    assert.equal(got.level, "label", line);
  }
});

const HUMAN_LINES = [
  "Of course! Here is the link:",
  "Sure, here's the address you asked for",
  "Certainly not.",
  "Absolutely! See you there",
  "Natürlich! Hier ist der Link:",
  "Klar, hier ist die Adresse",
  "I hope this helps someone out there",
  "As an AI researcher I disagree",
  "My knowledge of this is limited",
  "[sic]",
  "[1/5]",
  "[video]",
  "Gerne geschehen!",
  "Would you like fries with that?",
  "Als KI-Forscherin sehe ich das anders",
  "Here is the revised timetable for Monday",
];

test("(2) sixteen human lines → no chatbot_wording hit, alone and inside a longer text", (t) => {
  quiet(t);
  assert.equal(HUMAN_LINES.length, 16);
  for (const line of HUMAN_LINES) {
    // Alone (some are under 4 words and get no hit at all) and with words around them (so every rule really runs).
    for (const text of [line, `${line} and that was all she wrote back to me yesterday evening`, `She wrote to me yesterday evening: ${line}`]) {
      const found = hits(text);
      assert.ok(!rules(found).includes("chatbot_wording"), text);
      assert.equal(decideSlop(found).strong, false, text);
      assert.notEqual(notice(post(text))?.ai, true, text);
    }
  }
  // A polite closer at the END counts a little, is never named and never "AI".
  const polite = hits("The setting is under Privacy, second tab from the left. I hope this helps!");
  assert.deepEqual(rules(polite), ["chatbot_polite"]);
  assert.equal(polite[0]!.reason, undefined);
  assert.equal(decideSlop(polite).label, false);
  assert.ok(!rules(hits("I hope this helps someone out there who has the same printer")).includes("chatbot_polite"), "mid-text is not a closer");
  // "[insert joke here]" is a human idiom; only the template form with capitals counts.
  assert.deepEqual(rules(hits("My boss finally answered the email [insert joke here] after three weeks")), []);
});

// ── 3 to 6: the decision ─────────────────────────────────────────────────────────────────

test("(3) a count hook and its numbered list are ONE family → no label; with a stock phrase → label", () => {
  const list = "5 things that went wrong on my move:\n1. The van was late\n2. The sofa did not fit\n3. It rained all day";
  const found = hits(list);
  assert.deepEqual(rules(found).sort(), ["count_hook", "list_scaffold"]);
  const d = decideSlop(found);
  assert.deepEqual([d.label, d.families], [false, 1]);
  assert.ok(Math.abs(d.score - 0.64) < 1e-9);
  assert.equal(slopLocalScore(post(list)).score, 0.45, "below a label the technique row stays under the display line");

  const withPhrase = "5 habits that will supercharge your mornings:\n1. Wake up early\n2. Drink water\n3. Move your body";
  const d2 = decideSlop(hits(withPhrase));
  assert.deepEqual([d2.label, d2.families], [true, 2]);
  assert.ok(slopLocalScore(post(withPhrase)).score >= 0.6);
});

test("(4) a plain pair of sentences is no contrast frame; the same frame on both sides is", () => {
  for (const text of [
    "The match is not over. It is 2-2 now.",
    "Das ist kein Problem. Das Spiel beginnt um 8.",
    "My sister isn't coming tonight. It's a shame.",
    "This is not a drill - it is a real fire",
    "It's not the heat, it's the humidity",
    "Das ist nicht mein Hund. Das ist der vom Nachbarn.",
    "It's not about the money. It's about 3 points on Saturday.",
  ]) {
    assert.ok(!hits(text).some((h) => h.family === "cadence"), text);
  }
  for (const [text, rule] of [
    ["It's not about the money. It's about the mission.", "contrast_frame"],
    ["This isn't a phone. This is a lifestyle.", "contrast_frame"],
    ["Es geht nicht um den Preis. Es geht um das Vertrauen.", "contrast_frame"],
    ["Das ist kein Produkt. Das ist eine Bewegung.", "contrast_frame"],
    ["No meetings. No emails. Just deep work.", "triple_cadence"],
    ["Kein Stress. Kein Druck. Nur Fokus.", "triple_cadence"],
    ["We changed one thing in the shop. The result? More sales in less time.", "question_answer"],
  ] as const) {
    const found = hits(text);
    assert.deepEqual(rules(found), [rule], text);
    assert.equal(found[0]!.reason, "cadence");
    assert.equal(decideSlop(found).label, false, `${text}: one pattern alone never labels`);
  }
});

test("(5) praise + a closing question → under 0.5, no label", () => {
  const text = "Great point! I had not looked at it that way before. Thoughts?";
  const found = hits(text);
  assert.deepEqual(rules(found), ["generic_praise", "closer_question"]);
  const d = decideSlop(found);
  assert.equal(d.label, false);
  assert.ok(d.score < 0.5, String(d.score));
  assert.ok(slopLocalScore(post(text)).score < 0.5);
  assert.equal(notice(post(text)), undefined);
  // The German pair, and praise only counts in a short text.
  assert.deepEqual(rules(hits("Sehr guter Punkt, so habe ich das noch nie gesehen. Was meint ihr?")), ["generic_praise", "closer_question"]);
  assert.deepEqual(rules(hits(`Great point! ${"The council met again and nothing was decided. ".repeat(6)}`)), []);
});

test("(6) two DIFFERENT stock phrases → label (0.70); the same phrase twice → no label", (t) => {
  quiet(t);
  const two = "Our new platform is a testament to what small teams can build. Let's dive in and see what is possible.";
  const found = hits(two);
  assert.deepEqual(found.map((h) => h.id), ["testament_to", "lets_dive_in"]);
  const d = decideSlop(found);
  assert.deepEqual([d.label, d.families, d.strong], [true, 1, false]);
  assert.ok(Math.abs(d.score - 0.6975) < 1e-9);
  assert.equal(scoreSignals(post(two)).find((s) => s.key === "possible_ai_slop")!.score, 0.7);
  assert.deepEqual(notice(post(two))?.reasons, ["stock_phrase"]);
  assert.deepEqual(notice(post(two))?.quotes, ["testament to", "Let's dive in"]);

  const same = "This phone is a game-changer for my mother, a real game-changer for her eyes.";
  const once = hits(same);
  assert.deepEqual(once.map((h) => h.id), ["game_changer"]);
  assert.equal(decideSlop(once).label, false);
  assert.equal(scoreSignals(post(same)).find((s) => s.key === "possible_ai_slop")!.score, 0.45);
});

// ── 7, 8: clean-up, German ───────────────────────────────────────────────────────────────

test("(7) styled letters, curly apostrophes and a zero-width space: the phrase rule fires and the quote is cut from the RAW text", () => {
  const styled = "𝗨𝗻𝗹𝗼𝗰𝗸 𝘆𝗼𝘂𝗿 𝗽𝗼𝘁𝗲𝗻𝘁𝗶𝗮𝗹 with one small habit every morning";
  const a = hits(styled);
  assert.deepEqual(a.map((h) => h.id ?? h.rule), ["unlock", "styled_letters"]);
  assert.equal(a[0]!.quote, "𝗨𝗻𝗹𝗼𝗰𝗸 𝘆𝗼𝘂𝗿 𝗽𝗼𝘁𝗲𝗻𝘁𝗶𝗮𝗹");

  const curly = "In today’s fast-paced world nobody has time to bake bread";
  const b = hits(curly);
  assert.equal(b[0]!.id, "fast_paced_world");
  assert.equal(b[0]!.quote, "In today’s fast-paced world");

  const invisible = "We live in today's fast-\u200Bpaced world, they say, and I agree";
  const c = hits(invisible);
  assert.equal(c[0]!.id, "fast_paced_world");
  assert.equal(c[0]!.quote, "in today's fast-\u200Bpaced world");

  // The way back: one entry per character of the cleaned text, plus the closing one.
  for (const raw of [styled, curly, invisible, "ｆｕｌｌ „Zitat“ …"]) {
    const { text, back } = cleanText(raw);
    assert.equal(back.length, text.length + 1);
    assert.equal(back.at(-1), raw.length);
    assert.ok(back.every((at, i) => i === 0 || at >= back[i - 1]!));
  }
  assert.equal(cleanText("𝗨𝗻 ’‘ʼ “”„«» a\u200Bb\uFEFFc\u00ADd").text, "Un ''' \"\"\"\"\" abcd");
});

test("(8) German: a hook and a filler phrase → label, reasons stock_hook, stock_phrase", (t) => {
  quiet(t);
  const text = "Lass das mal sacken: Disziplin ist der Schlüssel zum Erfolg, jeden einzelnen Tag.";
  const found = hits(text);
  assert.deepEqual(rules(found), ["stock_hook", "stock_phrase"]);
  assert.equal(decideSlop(found).label, true);
  const got = notice(post(text))!;
  assert.deepEqual(got.reasons, ["stock_hook", "stock_phrase"]);
  assert.deepEqual(got.quotes, ["Lass das mal sacken", "der Schlüssel zum"]);
  assert.deepEqual([got.ai, got.level, got.provider], [false, "label", "rules"]);
});

// ── 9, 10: where the rules do not run ────────────────────────────────────────────────────

test("(9) web: only leftover and phrase rules; article: two stock phrases no label, three → label; 'in conclusion' alone nothing", (t) => {
  quiet(t);
  const form = "Let that sink in.\n1. Focus\n2. Rest\n3. Repeat\nNo excuses. No shortcuts. Just work.\nThoughts? #a #b #c";
  assert.ok(hits(form).length >= 4);
  assert.deepEqual(hits(form, { web: true }), []);
  assert.equal(notice(post(form, { platform: "web" })), undefined);
  // A teaser card (platform web, not an article): two different phrases label it, as anywhere.
  const teaser = post("A testament to local craft", { platform: "web", title: "Let's dive in: the new market hall" });
  assert.deepEqual(notice(teaser)?.reasons, ["stock_phrase"]);

  const filler = "The council met on Tuesday and voted on the budget for the coming year. ";
  const two = `${filler}The mayor called it a testament to patience. ${filler}Critics say the plan will not supercharge anything.`;
  const three = `${two} ${filler}The opposition wants to delve deeper into the numbers.`;
  const article = (text: string) => post(text, { platform: "web", kind: "article", title: "Budget passes after long debate" });
  assert.equal(decideSlop(hits(two, { article: true })).label, false);
  assert.equal(notice(article(two)), undefined);
  assert.equal(slopLocalScore(article(two)).score, 0, "two phrases in an article are not shown as a technique either");
  assert.equal(decideSlop(hits(three, { article: true })).label, true);
  assert.deepEqual(notice(article(three))?.reasons, ["stock_phrase"]);
  // A strong hit labels an article too.
  assert.equal(decideSlop(hits(`${filler}As an AI language model, I cannot verify the figures.`, { article: true })).label, true);

  for (const text of [`${filler}In conclusion, the budget passed.`, `Key takeaways from the meeting: ${filler}`, `Remember: ${filler}`]) {
    assert.deepEqual(hits(text, { article: true }), [], text);
    assert.deepEqual(hits(text), [], text);
  }
});

test("(10) a draft, marked text and fewer than 4 words → nothing", () => {
  const slop = "In today's fast-paced world you need to unlock your potential. Let that sink in.";
  assert.ok(decideSlop(hits(slop)).label);
  for (const kind of ["draft", "selection"] as const) {
    assert.deepEqual(slopLocalScore(post(slop, { kind })), { score: 0 }, kind);
    assert.equal(notice(post(slop, { kind })), undefined, kind);
    assert.equal(scoreSignals(post(slop, { kind })).find((s) => s.key === "possible_ai_slop")!.score, 0.02, kind);
  }
  assert.deepEqual(hits("Delve, tapestry, supercharge!"), []);
  assert.deepEqual(hits("[Your Name] 🧵 #a #b #c"), []);
  assert.equal(notice(post("Delve, tapestry, supercharge!")), undefined);
  assert.deepEqual(hits(""), []);
});

// ── 11, 12: the notice ───────────────────────────────────────────────────────────────────

const said: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "#aiart" } };
const fact: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 1, label: "likely_ai", provider: "platform-label" };
const estimate = (looks: 1 | 2): MediaVerdict => ({ mediaIndex: 0, type: "image", aiScore: 0.8, label: "possible_ai", provider: "vision", looks });

test("(11) picture_filler: a short text + a hashtag block + a picture somebody SAYS is AI → label; an estimate or 30 words → none", (t) => {
  quiet(t);
  const short = "Nobody congratulated me on this one 🥹 #art #woodwork #handmade";
  assert.equal(notice(post(short)), undefined, "no picture verdict, no label");
  const got = notice(post(short), { media: [said] })!;
  assert.deepEqual([got.reasons, got.provider, got.ai, got.level], [["picture_filler"], "rules", false, "label"]);
  assert.equal(got.quotes, undefined);
  assert.deepEqual(notice(post(short), { media: [fact] })?.reasons, ["picture_filler"]);
  // An estimate is no ground for a label, with one look or two.
  assert.equal(notice(post(short), { media: [estimate(1)] }), undefined);
  assert.equal(notice(post(short), { media: [estimate(2)] }), undefined);
  // A closing question or a pity line does it too; a plain short caption does not.
  assert.deepEqual(notice(post("Carved this owl last night. Thoughts?"), { media: [said] })?.reasons, ["generic_reply", "picture_filler"]);
  assert.deepEqual(notice(post("Mein erster Tisch, komplett selbst gemacht"), { media: [said] })?.reasons, ["picture_filler"]);
  assert.equal(notice(post("Carved this owl last night in the shed"), { media: [said] }), undefined);
  // 30 words: not a filler caption.
  const long = `${"I worked on this bench for three whole weekends in the garden shed behind our house and it finally stands. ".repeat(2).trim().split(" ").slice(0, 30).join(" ")} #art #woodwork #handmade`;
  assert.equal(notice(post(long), { media: [said] }), undefined);
  // Never on a news page.
  assert.equal(notice(post(short, { platform: "web" }), { media: [said] }), undefined);
});

const FOUR_REASONS = "Let that sink in.\nIn today's fast-paced world this matters:\n1. Focus\n2. Rest\n3. Repeat\nNo excuses. No shortcuts. Just work.\nThoughts?";

test("(12) slopNoticeOf: collapse only with a slop link; ai with the platform's label; a model label needs a reasoned local hit; at most 3 reasons", (t) => {
  quiet(t);
  const two = "Our new platform is a testament to what small teams can build. Let's dive in and see what is possible.";
  assert.equal(notice(post(two))?.level, "label");
  assert.equal(notice(post(two), { link: { action: "block", kind: "scam", reasons: ["shortened_link"], provider: "rules" } })?.level, "label");
  const pushed = notice(post(two), { link: { action: "block", kind: "slop", reasons: ["bait_with_link"], provider: "rules" } })!;
  assert.deepEqual([pushed.level, pushed.reasons], ["collapse", ["stock_phrase", "bait_with_link"]]);

  assert.equal(notice(post(two))?.ai, false);
  assert.equal(notice(post(two, { labels: { aiGenerated: true } }))?.ai, true);
  assert.equal(notice(post(two, { labels: { aiLabelText: "Made with AI" } }))?.ai, false, "words read from the page are not the platform's label");
  assert.equal(notice(post(two), { media: [estimate(2)] })?.ai, false, "a picture estimate never sets ai");
  assert.equal(notice(post(`${two} https://example.org/?utm_source=chatgpt.com`))?.ai, false, "a ChatGPT link parameter never sets ai");

  // Model label: Cloud only, fused score 0.6 or more, and a local rule WITH a reason fired too.
  const cloud = (score: number): Partial<AnalysisResult> => ({ source: "jev", signals: [{ key: "possible_ai_slop", score }] });
  const onePhrase = "This phone is a game-changer for my mother and her tired eyes.";
  const model = notice(post(onePhrase), cloud(0.8))!;
  assert.deepEqual([model.provider, model.reasons, model.quotes, model.ai, model.level], ["model", ["stock_phrase"], ["game-changer"], false, "label"]);
  assert.equal(notice(post(onePhrase), cloud(0.59)), undefined);
  assert.equal(notice(post(onePhrase), { ...cloud(0.8), source: "local" }), undefined, "the local engine never makes a model label");
  assert.equal(notice(post("The council met on Tuesday and voted on the budget."), cloud(0.95)), undefined, "no local hit at all");
  assert.equal(notice(post("Our trip to the lake 🎉🌊🍻❤️ #lake #summer #friends"), cloud(0.95)), undefined, "only rules without a reason");
  assert.equal(notice(post(two), cloud(0.1))?.provider, "rules", "a rules label does not need the model");

  // Never more than three reasons; with a slop link the last one is bait_with_link.
  const found = hits(FOUR_REASONS);
  assert.ok(new Set(found.flatMap((h) => (h.reason ? [h.reason] : []))).size >= 4);
  const plain = notice(post(FOUR_REASONS))!;
  assert.deepEqual(plain.reasons, ["stock_hook", "stock_phrase", "cadence"]);
  assert.equal(plain.quotes!.length, 3);
  const linked = notice(post(FOUR_REASONS), { link: { action: "block", kind: "slop", reasons: ["link_elsewhere"], provider: "rules" } })!;
  assert.deepEqual(linked.reasons, ["stock_hook", "stock_phrase", "bait_with_link"]);
  assert.equal(linked.level, "collapse");
});

// ── 13: the repeat count ─────────────────────────────────────────────────────────────────

test("(13) applySeen: under the thresholds, without a hit or on a web item → the SAME object; else repeated_text first and the input untouched", (t) => {
  quiet(t);
  const two = post("Our new platform is a testament to what small teams can build. Let's dive in and see what is possible.");
  const labelled: AnalysisResult = { ...analyzeLocally(two), slop: notice(two)! };
  const before = structuredClone(labelled);

  assert.equal(applySeen(labelled, two.item, undefined), labelled);
  assert.equal(applySeen(labelled, two.item, { texts: 2, accounts: 2 }), labelled);
  assert.equal(applySeen(labelled, two.item, { texts: 9, accounts: 1 }), labelled);
  assert.equal(applySeen(labelled, { ...two.item, platform: "web" }, { texts: 4, accounts: 3 }), labelled);
  assert.equal(applySeen(labelled, { ...two.item, kind: "draft" }, { texts: 4, accounts: 3 }), labelled);

  const seen = { texts: 4, accounts: 3 };
  const out = applySeen(labelled, two.item, seen);
  assert.notEqual(out, labelled);
  assert.deepEqual(out.slop, { ...labelled.slop!, reasons: ["repeated_text", "stock_phrase"], repeats: { texts: 4, accounts: 3 } });
  assert.notEqual(out.slop!.repeats, seen);
  assert.deepEqual([out.signals, out.overall, out.explanation], [labelled.signals, labelled.overall, labelled.explanation]);
  assert.deepEqual(labelled, before, "the cached result is never changed");
  // Applied twice (a later, higher count): one repeated_text, the new numbers.
  assert.deepEqual(applySeen(out, two.item, { texts: 6, accounts: 4 }).slop!.reasons, ["repeated_text", "stock_phrase"]);
  assert.deepEqual(applySeen(out, two.item, { texts: 6, accounts: 4 }).slop!.repeats, { texts: 6, accounts: 4 });

  // No notice yet, but a rule fired: repetition completes a label. Level is never raised.
  const one = post("This phone is a game-changer for my mother and her tired eyes.");
  const bare = analyzeLocally(one);
  const bareBefore = structuredClone(bare);
  const made = applySeen(bare, one.item, seen);
  assert.deepEqual(made.slop, { level: "label", ai: false, reasons: ["repeated_text", "stock_phrase"], quotes: ["game-changer"], repeats: { texts: 4, accounts: 3 }, provider: "rules" });
  assert.deepEqual(bare, bareBefore);
  // Turned around on purpose (review): a rule WITHOUT a reason (a hashtag block, emoji) is not enough. Before, the text
  // of a petition's share button with three closing hashtags was labelled with the single reason "repeated_text".
  for (const text of [
    "Our trip to the lake 🎉🌊🍻❤️ #lake #summer #friends",
    "I just signed the petition to save the old library on Market Street. Will you sign too? #SaveOurLibrary #Leeds #Books",
  ]) {
    const shared = post(text);
    const sharedResult = analyzeLocally(shared);
    assert.ok(slopHits(text).length > 0 && !slopHits(text).some((h) => h.reason), text);
    assert.equal(applySeen(sharedResult, shared.item, seen), sharedResult, text);
  }

  // Repetition ALONE is a share button, a chant, a proverb: never a label.
  const plain = post("The council met on Tuesday and voted on the budget.");
  const plainResult = analyzeLocally(plain);
  assert.equal(applySeen(plainResult, plain.item, { texts: 40, accounts: 30 }), plainResult);

  // Three reasons and a slop link: repeated_text first, bait_with_link keeps the last place, the weakest other gives way.
  const full: AnalysisResult = { ...analyzeLocally(post(FOUR_REASONS)), slop: { level: "collapse", ai: false, reasons: ["stock_hook", "stock_phrase", "bait_with_link"], provider: "rules" } };
  const fullItem = item(FOUR_REASONS);
  assert.deepEqual(applySeen(full, fullItem, seen).slop!.reasons, ["repeated_text", "stock_hook", "bait_with_link"]);
  assert.equal(applySeen(full, fullItem, seen).slop!.level, "collapse");
  const three: AnalysisResult = { ...full, slop: { level: "label", ai: false, reasons: ["stock_hook", "stock_phrase", "cadence"], provider: "rules" } };
  assert.deepEqual(applySeen(three, fullItem, seen).slop!.reasons, ["repeated_text", "stock_hook", "stock_phrase"]);
});

// ── 14: gold rows, copied by hand from eval/gold/core.jsonl ──────────────────────────────

const GOLD = {
  "core-113": "In today's fast-paced world, embracing innovation is key. Unlock your potential and embark on a transformative journey.",
  "core-114": "In der heutigen schnelllebigen Welt gilt es, neue Horizonte zu erschließen. Entfalte dein volles Potenzial auf dieser transformativen Reise.",
  "core-115": "As an AI language model, I can offer some general insights. In conclusion, the digital landscape presents both challenges and opportunities.",
  "core-116": "Entdecke die vielfältigen Möglichkeiten einer sich stetig wandelnden Welt. Gemeinsam gestalten wir eine zukunftsweisende Reise voller grenzenloser Chancen.",
  "core-118": "Im Schreibseminar habe ich ‚in der heutigen schnelllebigen Welt‘ aus meinem Text gestrichen. Jetzt beginnt er mit der kaputten Klingel.",
};

test("(14) gold rows: core-113, 114 and 116 get a label, core-118 (which quotes the phrase) does not", (t) => {
  quiet(t);
  for (const id of ["core-113", "core-114", "core-116"] as const) {
    assert.equal(decideSlop(hits(GOLD[id])).label, true, id);
    assert.deepEqual(notice(post(GOLD[id]))?.reasons, ["stock_phrase"], id);
    assert.equal(notice(post(GOLD[id]))?.ai, false, id);
  }
  const quoted = hits(GOLD["core-118"]);
  assert.deepEqual(quoted.map((h) => h.id), ["heutige_welt"]);
  assert.equal(decideSlop(quoted).label, false);
  assert.equal(notice(post(GOLD["core-118"])), undefined);
  // Reported, not tuned for.
  const d = decideSlop(hits(GOLD["core-115"]));
  const got = notice(post(GOLD["core-115"]));
  t.diagnostic(`core-115: label ${d.label}, strong ${d.strong}, score ${d.score.toFixed(2)}, notice ${JSON.stringify(got)}`);
});

// ── 15: speed ────────────────────────────────────────────────────────────────────────────

test("(15) speed guard: a 20 000-character article text is scanned in under 50 ms", (t) => {
  const sentence = "In the town of Leipzig the council met on Tuesday to discuss the budget for the coming year — nobody expected a close vote. It's not over. The result? Unclear.\n";
  const text = sentence.repeat(Math.ceil(20_000 / sentence.length)).slice(0, 20_000);
  assert.equal(text.length, 20_000);
  const t0 = performance.now();
  const found = slopHits(text);
  const ms = performance.now() - t0;
  const t1 = performance.now();
  slopHits(text, { article: true });
  const msArticle = performance.now() - t1;
  t.diagnostic(`slopHits on 20 000 characters: ${ms.toFixed(1)} ms as a post, ${msArticle.toFixed(1)} ms as an article (${found.length} hits)`);
  assert.ok(ms < 50, `${ms} ms`);
  assert.ok(msArticle < 50, `${msArticle} ms`);
});

// ── 16: rules without a reason never label ───────────────────────────────────────────────

const NO_REASON = [
  "Here's why I love Berlin 🎉🌆🍻❤️ #berlin #travel #love",
  "Thread 🧵 on our trip — day 1 — day 2 🎒🚆🏔️😍 #alps #hike #summer",
  "So war mein Wochenende 🎉🍕🎶❤️ #hamburg #wochenende #freunde",
];

test("(16) hashtags, emoji, a thread marker and em dashes can raise a score but never make a label", () => {
  for (const text of NO_REASON) {
    const found = hits(text);
    assert.ok(found.length >= 2, text);
    const d = decideSlop(found);
    assert.equal(d.label, false, text);
    assert.ok(d.score <= 0.25, text);
    assert.equal(notice(post(text)), undefined, text);
    assert.ok(scoreSignals(post(text)).find((s) => s.key === "possible_ai_slop")!.score < 0.3, text);
    assert.ok(CASES.some((c) => c.item.text === text && c.slop === "none"), `${text}: also an eval case`);
  }
  // The example of the build order: 0.63 over all hits, 0.25 over the hits with a reason, one family.
  const berlin = slopHits(NO_REASON[0]!);
  assert.deepEqual(rules(berlin).sort(), ["emoji_dense", "hashtag_block", "stock_hook"]);
  assert.ok(Math.abs(decideSlop(berlin).score - 0.25) < 1e-9);
  // On a post that is labelled anyway they do raise the score.
  const plain = decideSlop(slopHits("Our new platform is a testament to what small teams can build. Let's dive in and see."));
  const loud = decideSlop(slopHits("Our new platform is a testament to what small teams can build. Let's dive in and see. 🎉🚀🔥❤️ #build #ship #grow"));
  assert.ok(plain.label && loud.label && loud.score > plain.score);
});

// ── 17: a free guard against false alarms on the gold set (reported, not asserted) ───────

test("(17) slop guard: how many gold rows marked 'not slop' get a label", (t) => {
  const file = "eval/gold/core.jsonl";
  if (!existsSync(file)) {
    t.diagnostic("slop guard: eval/gold/core.jsonl not found, nothing counted");
    return;
  }
  const rows = readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as { id: string; text: string; platform?: string; labels?: Record<string, number> })
    .filter((row) => row.labels?.possible_ai_slop === 0);
  const labelled = rows.filter((row) => decideSlop(slopHits(row.text)).label);
  // Under the label the technique row must stay hidden too (the local score, as the engine shows it).
  const shown = rows.filter((row) => scoreSignals(post(row.text, { platform: (row.platform ?? "x") as FeedItem["platform"] })).find((s) => s.key === "possible_ai_slop")!.score >= 0.5);
  const withHit = rows.filter((row) => slopHits(row.text).some((h) => h.reason));
  t.diagnostic(`slop guard: ${labelled.length} of ${rows.length} not-slop gold rows labelled${labelled.length ? ` (${labelled.map((r) => r.id).join(", ")})` : ""}`);
  t.diagnostic(`slop guard: ${shown.length} of ${rows.length} show the technique row; ${withHit.length} carry one reasoned hit without a label (${withHit.filter((r) => !labelled.includes(r)).map((r) => r.id).join(", ")})`);
  assert.ok(rows.length > 0, "it ran");
});

// ── the engine: only possible_ai_slop moved ──────────────────────────────────────────────

/**
 * Scores of `scoreSignals` for the 58 cases of ai/dev/cases.ts as they were BEFORE round 2 (recorded 2026-12-08, one row per case, in order).
 * Three numbers were changed on purpose in the review round (cue weights for everyday words, ai/lexicon.ts); each is marked.
 */
const BASELINE_KEYS = ["political_content","political_persuasion","fear_framing","anger_framing","us_vs_them","scapegoating","urgency_language","sensationalism","conspiracy_framing","factual_claim","personal_attack","dehumanizing_language","engagement_bait","commercial_persuasion"] as const;
const BASELINE: number[][] = [
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.25,0.05,0.02,0.02,0.21,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.21,0.02,0.02,0.02,0.02],
  [0.85,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.45,0.02,0.02],
  [0.57,0.79,0.88,0.02,0.57,0.96,0.02,0.02,0.02,0.02,0.02,0.96,0.02,0.02],
  // Review round, changed on purpose (conspiracy_framing was 0.81): "die Wahrheit über" is a cue of its own now, at 0.45,
  // because alone it is a headline form; next to "verschweigen" it counts fully instead of as a half-weight repeat.
  [0.83,0.67,0.77,0.02,0.78,0.02,0.9,0.51,0.84,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.94,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.25,0.02,0.24,0.02,0.02,0.02,0.97],
  [0.37,0.17,0.51,0.02,0.5,0.48,0.36,0.15,0.42,0.02,0.02,0.02,0.02,0.02],
  [0.6,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.4,0.02,0.72,0.02,0.02,0.02,0.02],
  [0.57,0.02,0.02,0.02,0.02,0.02,0.02,0.45,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.25,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.25,0.02,0.24,0.02,0.02,0.02,0.92],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.25,0.02,0.24,0.02,0.02,0.02,0.89],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.6],
  [0.02,0.02,0.02,0.02,0.15,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.24,0.02,0.02,0.02,0.81],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.72,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.6,0.02,0.02,0.02,0.02],
  [0.6,0.02,0.02,0.02,0.02,0.02,0.02,0.59,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.6,0.4,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.25,0.02,0.28,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.7,0.25],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.45,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.25,0.05,0.02,0.02,0.21,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.74,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.78,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.78,0.18,0.25,0.02,0.02,0.02,0.02,0.57,0.02,0.6,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.57,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.57,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.57,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.45,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.25,0.02,0.02,0.02,0.02,0.45,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.6,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.78,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.7,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.45,0.02,0.25,0.02,0.02,0.02,0.7,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  // Review round, changed on purpose (sensationalism was 0.6): "insane" alone ("an insane animal") is an everyday word now.
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.45,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02,0.02],
  [0.02,0.02,0.25,0.02,0.02,0.02,0.02,0.55,0.02,0.28,0.02,0.02,0.02,0.02],
  [0.7,0.09,0.02,0.02,0.15,0.02,0.02,0.25,0.02,0.02,0.02,0.02,0.02,0.02],
  // Review round, changed on purpose (personal_attack was 0.45): "crazy" ("breed like crazy") is a weak cue now.
  [0.02,0.02,0.02,0.02,0.66,0.02,0.02,0.02,0.02,0.02,0.25,0.45,0.02,0.02],
];

test("engine: for the 58 older eval cases every key except possible_ai_slop scores exactly as before", () => {
  assert.ok(CASES.length >= BASELINE.length);
  BASELINE.forEach((row, i) => {
    const signals = scoreSignals({ kind: "post", item: CASES[i]!.item });
    const now = BASELINE_KEYS.map((key) => signals.find((s) => s.key === key)!.score);
    assert.deepEqual(now, row, `case ${i}: ${CASES[i]!.item.text.slice(0, 50)}`);
    assert.equal(signals.length, BASELINE_KEYS.length + 1);
    assert.equal(signals.find((s) => s.key === "possible_ai_slop")!.spans, undefined);
  });
});

// ── wiring ───────────────────────────────────────────────────────────────────────────────

test("wiring: the offline analyzer attaches the notice; no label → no `slop` key; a throw leaves the result unchanged", async (t) => {
  quiet(t);
  const analyzer = createAnalyzer({ mode: "mock" });
  const labelled = await analyzer.analyze(post("Our new platform is a testament to what small teams can build. Let's dive in and see what is possible."));
  assert.deepEqual(labelled.slop, { level: "label", ai: false, reasons: ["stock_phrase"], quotes: ["testament to", "Let's dive in"], provider: "rules" });
  assert.equal(labelled.signals.find((s) => s.key === "possible_ai_slop")!.score, 0.7);
  assert.equal(labelled.weakSignal, undefined);
  const plain = await analyzer.analyze(post("The council met on Tuesday and voted on the budget for next year."));
  assert.ok(!("slop" in plain));

  // A stale key from the inner analyzer is taken out; a real one is replaced.
  const inner = (extra: object): Analyzer => ({ analyze: async (input) => ({ ...analyzeLocally(input), ...extra }) });
  const stale = await withSlop(inner({ slop: undefined })).analyze(post("The council met on Tuesday and voted on the budget."));
  assert.ok(!("slop" in stale));

  const warn = t.mock.method(console, "warn", () => {});
  const broken = { itemId: "x:1", source: "local", latencyMs: 0 } as unknown as AnalysisResult; // no `signals`: the notice builder throws
  const kept = await withSlop({ analyze: async () => broken }).analyze(post("In today's fast-paced world you need to unlock your potential."));
  assert.equal(kept, broken);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0]!.arguments[0]), /slop notice failed, result unchanged/);
});

test("wiring: a slop link verdict still comes from the signals, at the new line 0.6", async (t) => {
  quiet(t);
  const text = "Our new platform is a testament to what small teams can build. Let's dive in. Comment GUIDE and I'll send you the link. https://example-growth.com/guide";
  const result = await createAnalyzer({ mode: "mock" }).analyze(post(text));
  assert.ok(result.signals.find((s) => s.key === "possible_ai_slop")!.score >= 0.6);
  assert.deepEqual([result.link?.kind, result.link?.action], ["slop", "block"]);
  assert.deepEqual(result.link?.reasons, ["comment_to_get", "bait_with_link"]);
  assert.equal(result.slop?.level, "collapse");
  assert.deepEqual(result.slop?.reasons, ["stock_phrase", "bait_with_link"]);
  // The same post without the two phrases is not labelled, so no slop link either.
  const plain = await createAnalyzer({ mode: "mock" }).analyze(post("Our new guide for small teams is out. Comment GUIDE and I'll send you the link. https://example-growth.com/guide"));
  assert.equal(plain.link, undefined);
  assert.ok(!("slop" in plain));
});

test("calibration: a picture estimate does not move the level of a calibrated result", () => {
  const table = loadCalibration();
  const before = { analyzer: table.analyzer, signals: table.signals };
  // The bundled table is empty (the feature is off); give it one identity curve for the time of this test.
  table.analyzer = "jev";
  table.signals = { fear_framing: { x: [0, 1], y: [0, 1], n: 1 } };
  try {
    const base: AnalysisResult = { itemId: "x:cal", source: "combined", latencyMs: 0, signals: [{ key: "fear_framing", score: 0.1 }], overall: { level: "none", score: 0 } };
    const withPicture: AnalysisResult = { ...base, signals: [...base.signals, { key: "synthetic_media", score: 0.9 }] };
    const a = calibrateResult(base);
    const b = calibrateResult(withPicture);
    assert.notEqual(b, withPicture, "the table was applied");
    assert.deepEqual(b.overall, a.overall);
    assert.equal(b.overall?.level, "none");
    assert.equal(b.signals.find((s) => s.key === "synthetic_media")?.score, 0.9, "the signal itself stays");
  } finally {
    table.analyzer = before.analyzer;
    table.signals = before.signals;
  }
});

// ── last: every quote of every text above is verbatim ────────────────────────────────────

test("(7, all inputs) every quote of every hit is cut from the raw text: raw.includes(quote), at most 80 characters", () => {
  const texts = [...new Set([...SEEN_TEXTS, ...CHATBOT_LINES, ...HUMAN_LINES, ...NO_REASON, ...Object.values(GOLD), ...CASES.map((c) => c.item.text)])];
  assert.ok(texts.length > 100);
  let quotes = 0;
  for (const raw of texts) {
    for (const opts of [undefined, { web: true }, { article: true }]) {
      for (const hit of slopHits(raw, opts)) {
        if (hit.quote === undefined) continue;
        quotes++;
        assert.ok(raw.includes(hit.quote), `${hit.rule}: ${JSON.stringify(hit.quote)} not in ${JSON.stringify(raw)}`);
        assert.ok(hit.quote.length > 0 && hit.quote.length <= 80 && hit.quote === hit.quote.trim());
        assert.ok(hit.reason || hit.rule === "stock_phrase", "a quote belongs to a named pattern");
      }
    }
  }
  assert.ok(quotes > 40, String(quotes));
});

// ── review round ─────────────────────────────────────────────────────────────────────────

test("(review) ordinary human list posts get no label: scaffolding and a light hook are not wording", (t) => {
  quiet(t);
  const human = [
    "Here are 5 talks from PyCon that I keep coming back to:\n1. Packaging in 2026\n2. Async without tears\n3. Typing for humans\nWhat would you add? https://www.youtube.com/playlist?list=PL1&ref=share",
    "Here are 4 books that I read on holiday:\n1. The Overstory\n2. Stoner\n3. Piranesi\nWhich one would you pick? https://example.org/books?ref=newsletter",
    "Here's how I make lentil soup:\n1. Fry two onions\n2. Add 300 g red lentils and a litre of stock\n3. Simmer for 25 minutes\nWhat's your favorite soup?",
    "That's a wrap on PyCon! Here are 3 things I learned:\n- uv is everywhere now\n- the hallway track beats the talks\n- Leipzig has great coffee\nThoughts?",
    "Hot take: here are 3 reasons the new timetable is worse:\n- fewer night buses\n- no direct line to the station\n- the app still crashes\nAgree?",
  ];
  for (const text of human) {
    const d = decideSlop(hits(text));
    assert.equal(d.label, false, text);
    assert.ok(slopLocalScore(post(text)).score <= 0.45, text);
    assert.equal(notice(post(text)), undefined, text);
  }
  // Still a label: a list WITH wording (spec test 3), a full hook with a phrase, a cadence frame with a list.
  assert.equal(decideSlop(hits("Here are 7 habits that will unlock your potential:\n1. Wake early\n2. Read daily\n3. Move more")).label, true);
  assert.equal(decideSlop(hits("Most people don't know this: in today's fast-paced world, small habits decide who gets ahead.")).label, true);
  assert.equal(decideSlop(hits("No meetings. No email. Just deep work.\nHere are 3 rules that got me there:\n1. Plan\n2. Block\n3. Protect")).label, true);
});

test("(review) the whole pipeline: a human list post with a share link is not covered and not labelled", async (t) => {
  quiet(t);
  const analyzer = createAnalyzer({ mode: "mock" });
  const talks = post("Here are 5 talks from PyCon that I keep coming back to:\n1. Packaging in 2026\n2. Async without tears\n3. Typing for humans\nWhat would you add? https://www.youtube.com/playlist?list=PL1&ref=share");
  const result = await analyzer.analyze(talks);
  assert.equal(result.link, undefined);
  assert.ok(!("slop" in result));
});

test("(review) chatbot wording that is quoted or reported, and a joke about a form letter, are a person speaking", (t) => {
  quiet(t);
  const people = [
    'I asked ChatGPT for a pancake recipe and it said "As an AI language model, I cannot taste food". Fair enough, here is mine instead.',
    "Asked the bot about pancakes and it replied as an AI language model it cannot taste anything. Thanks for nothing.",
    "Der Bot meinte, als KI-Sprachmodell habe er keine Meinung zu Pfannkuchen. Na dann.",
    "Every company email ever: Hi [Name], we value your feedback. Do they though, when they cannot even fill in the name?",
    "Jede Firmenmail: Hallo [Dein Name], Ihre Meinung ist uns wichtig. Na klar ist sie das.",
  ];
  for (const text of people) {
    assert.ok(!rules(hits(text)).includes("chatbot_wording"), text);
    assert.equal(notice(post(text)), undefined, text);
  }
  // Pasted along, unquoted: still the strong hit; so is a placeholder a template really leaves behind.
  assert.equal(notice(post("As an AI language model, I can offer some general insights on this topic."))?.ai, true);
  assert.equal(notice(post("Thank you for your order. Best regards, [Your Name] from the support team"))?.ai, true);
  // A quoted wording does not hide an unquoted one later in the text.
  assert.ok(rules(hits('He wrote "as an AI language model" as a joke.\nAs an AI language model, I cannot assist with that request today.')).includes("chatbot_wording"));
});

test("(review) two stock phrases still make a label (spec test 6); hype words in science news are an open owner decision", (t) => {
  quiet(t);
  // NOT changed in the review round: whether game-changer / revolutionize / bahnbrechend / revolutionier~ should count as
  // ONE phrase is for the owner to decide. Recorded here so the behaviour is not mistaken for an accident.
  assert.equal(decideSlop(hits("Bahnbrechende Entdeckung am CERN: das neue Verfahren revolutioniert die Messung von Neutrinos.")).label, true);
  assert.equal(decideSlop(hits("The new battery is a game-changer and could revolutionize long-haul trucking, researchers say.")).label, true);
});

test("(review, 7) look-alike letters inside a Latin word are folded; plain Russian or Greek stays", () => {
  // Cyrillic о, а, е inside English words.
  const disguised = "Mоst people dоn't know this: in tоday's fast-paced world this tool is a gаme-chаnger. Lеt's dive in.";
  const plainLatin = "Most people don't know this: in today's fast-paced world this tool is a game-changer. Let's dive in.";
  assert.notEqual(disguised, plainLatin);
  assert.equal(cleanText(disguised).text, plainLatin);
  const found = hits(disguised);
  assert.deepEqual(rules(found).sort(), rules(slopHits(plainLatin)).sort());
  assert.ok(rules(found).filter((r) => r === "stock_phrase").length >= 2 && rules(found).includes("stock_hook"), String(rules(found)));
  assert.equal(decideSlop(found).label, true);
  for (const h of found) if (h.quote) assert.ok(disguised.includes(h.quote), h.quote);
  const { text, back } = cleanText(disguised);
  assert.equal(text.length, disguised.length);
  assert.equal(back.length, text.length + 1);

  for (const plain of ["Сегодня в городском музее открылась новая выставка, приходите всей семьёй.", "Καλημέρα σε όλους, σήμερα έχει ήλιο.", "Wir treffen uns im Café Москва um 8."]) {
    assert.equal(cleanText(plain).text, plain);
  }
});
