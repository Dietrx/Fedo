/**
 * Advertising notice (ai/ads.ts): labelled / hidden / open, from cue rules and platform labels, plus the two cloud answers.
 * The probe posts are the ones the local engine got wrong or could not tell apart before (design map, advertising section).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem, Signal } from "@contracts";
import { adNoticeOf } from "../ads";
import { scoreSignals } from "../engine";
import { createAnalyzer } from "../index";

let n = 0;
const item = (text: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id: `ig:ad-${++n}`,
  platform: "instagram",
  author: { handle: "someone" },
  text,
  hashtags: [],
  media: [],
  scrapedAt: 0,
  ...extra,
});
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({ kind: "post", item: item(text, extra) });
/** The notice as Local mode produces it: signals from the offline engine, no cloud answers. */
const local = (input: AnalysisInput) => adNoticeOf(input, scoreSignals(input));
const commercial = (score: number, evidence?: string): Signal[] => [{ key: "commercial_persuasion", score, evidence }];

const GLOW = "This changed my skin in 2 weeks 😍 Use my code GLOW20 for 20% off, link in bio!";

test("a personal tip with a personal code and no label → hidden, with the tie as evidence", () => {
  assert.deepEqual(local(post(GLOW)), { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" });
});

test("the same post with #ad → labelled by the author", () => {
  assert.deepEqual(local(post(`${GLOW} #ad`)), { kind: "labelled", by: "author", evidence: "#ad", provider: "rules" });
  // A hashtag the scraper delivers only in `hashtags` counts too.
  assert.equal(local(post(GLOW, { hashtags: ["Anzeige"] }))?.kind, "labelled");
});

test("German code post → hidden (it was not even commercial before)", () => {
  const input = post("Ehrlich, seit ich dieses Proteinpulver nehme, bin ich morgens viel fitter. Mit meinem Code LISA15 spart ihr 15 %, Link in der Bio!");
  assert.ok((scoreSignals(input).find((s) => s.key === "commercial_persuasion")?.score ?? 0) >= 0.5);
  assert.deepEqual(local(input), { kind: "hidden", pattern: "personal_recommendation", evidence: "Mit meinem Code LISA15", provider: "rules" });
});

test("author labels in words: paid partnership, #gifted, German label lines → labelled by the author", () => {
  const cases: [string, string][] = [
    ["Paid partnership with Nordica. Loving my new skis, they carve like a dream.", "Paid partnership"],
    ["Finally tried the new espresso machine, thank you @brandxyz for sending it over #gifted", "#gifted"],
    ["Werbung wegen Markennennung. Mein neuer Rucksack von Bergfreund hat die Tour super überstanden.", "Werbung wegen Markennennung"],
    // Changed on purpose: bare "In Kooperation mit …" is police and news wording too; it is a label only as "bezahlter
    // Kooperation" or with an @handle.
    ["In bezahlter Kooperation mit Bergfreund: mein neuer Rucksack für die Alpenüberquerung.", "In bezahlter Kooperation mit"],
    ["In Kooperation mit @bergfreund: mein neuer Rucksack für die Alpenüberquerung.", "In Kooperation mit"],
    ["These skis were gifted by @nordica and I could not be happier with them.", "gifted by"],
    ["Bezahlte Partnerschaft mit Bergfreund. Der Rucksack hat die Tour super überstanden.", "Bezahlte Partnerschaft"],
    ["Anzeige\nUnser Müsli gibt es jetzt auch mit Haselnuss.", "Anzeige"],
    ["Werbung | Mein Lieblingsshampoo ist wieder da.", "Werbung"],
    ["Ad: the new trail shoe is finally here.", "Ad"],
  ];
  for (const [text, evidence] of cases) {
    assert.deepEqual(local(post(text)), { kind: "labelled", by: "author", evidence, provider: "rules" }, text);
  }
});

test("'Anzeige' with another meaning is not advertising at all", () => {
  for (const text of [
    "Die Polizei hat Anzeige gegen den Fahrer erstattet.",
    "Die Anzeige am Bahnsteig zeigt seit Stunden nur Verspätungen.",
    "Anzeige gegen den Fahrer erstattet, sagt die Polizei.",
    "Werbung für Tabak sollte man verbieten, finde ich.",
  ]) {
    const input = post(text);
    assert.ok((scoreSignals(input).find((s) => s.key === "commercial_persuasion")?.score ?? 0) < 0.5, text);
    assert.equal(local(input), undefined, text);
  }
});

test("a shop's plain sales post → open", () => {
  assert.deepEqual(local(post("Our new mugs are here. Buy now and get 20% off this week, free shipping on every order!")), { kind: "open", provider: "rules" });
});

test("profile link: a personal tie only next to a first-person experience", () => {
  const tip = post("I've been using this magnesium from Vitalis for a month and sleep so much better. Link in my profile if you want to try it.");
  assert.deepEqual(local(tip), { kind: "hidden", pattern: "personal_recommendation", evidence: "Link in my profile", provider: "rules" });
  assert.equal(local(post("New drop is live: 12 colours, limited time offer. Link in bio."))?.kind, "open");
});

test("the platform's own label wins and carries the label words", () => {
  assert.deepEqual(local(post(GLOW, { labels: { sponsored: true, sponsoredLabel: "Sponsored" } })), { kind: "labelled", by: "platform", evidence: "Sponsored", provider: "rules" });
  // Label without words (Facebook, Instagram today), and on a post that does not read commercial at all.
  assert.deepEqual(local(post("A quiet morning by the lake.", { labels: { sponsored: true } })), { kind: "labelled", by: "platform", provider: "rules" });
});

test("paid links in an article: hidden without a label, labelled with the site's label", () => {
  const body = "The council has approved the new cycle path along the river. Work starts in spring and takes four months.";
  const article = (labels: FeedItem["labels"]) => post(body, { platform: "web", kind: "article", title: "Cycle path approved", outlet: "The Sun", labels });
  assert.deepEqual(local(article({ paidLinks: 3 })), { kind: "hidden", pattern: "paid_links", provider: "rules" });
  assert.deepEqual(local(article({ paidLinks: 3, sponsored: true, sponsoredLabel: "Advertorial" })), { kind: "labelled", by: "platform", evidence: "Advertorial", provider: "rules" });
  assert.equal(local(article({ paidLinks: 0 })), undefined);
  assert.equal(local(article(undefined)), undefined);
});

test("an advertorial-style article from a site without an adapter (no labels at all) is never 'hidden'", () => {
  const texts = [
    "The five best mattresses of 2026. We tested twelve models for a month. Our winner is the CloudRest Pro: order now and get 30% off, free shipping included. Limited time offer.",
    "Die besten Matratzen 2026 im Test. Testsieger ist die CloudRest Pro, jetzt bestellen und 30 % Rabatt sichern.",
    "A calm review of twelve mattresses, with measurements of firmness and heat retention.",
  ];
  for (const text of texts) {
    const notice = local(post(text, { platform: "web", kind: "article", title: "Mattress test", outlet: "example.org", url: "https://example.org/mattress-test" }));
    // Tightened on purpose: "open" was tolerated here; a news page gets a notice only from the site's label or paid links.
    assert.equal(notice, undefined, text);
  }
});

test("cloud answers: ad_personal 0.7 on a commercial post without a tie cue → hidden, provider model", () => {
  const input = post("Honestly this serum is the only thing that helped my skin. You can get it in their shop.");
  assert.deepEqual(adNoticeOf(input, commercial(0.8, "get it in their shop"), { ad_personal: 0.7 }), {
    kind: "hidden",
    pattern: "personal_recommendation",
    evidence: "get it in their shop",
    provider: "model",
  });
  // No evidence is invented when the technique has no quote.
  const bare = adNoticeOf(input, commercial(0.8), { ad_personal: 0.7 })!;
  assert.deepEqual(bare, { kind: "hidden", pattern: "personal_recommendation", provider: "model" });
  assert.ok(!("evidence" in bare));
  // Below the line, or not commercial: no hidden notice.
  assert.deepEqual(adNoticeOf(input, commercial(0.8), { ad_personal: 0.59 }), { kind: "open", provider: "rules" });
  assert.equal(adNoticeOf(input, commercial(0.2), { ad_personal: 0.9 }), undefined);
});

test("cloud answers: ad_disclosed 0.7 → labelled by the author, provider model, no evidence key", () => {
  const input = post("Honestly this serum is the only thing that helped my skin.");
  const notice = adNoticeOf(input, commercial(0.6), { ad_disclosed: 0.7 })!;
  assert.deepEqual(notice, { kind: "labelled", by: "author", provider: "model" });
  assert.ok(!("evidence" in notice));
  // Changed on purpose after a real page: the model's answer alone, on an item that promotes nothing, is no label.
  assert.equal(adNoticeOf(post("Roman Kemp secretly marries girlfriend in low-key bash."), commercial(0.1), { ad_disclosed: 0.9 }), undefined);
  // A label found by the rules wins over the model and keeps its quote.
  assert.equal(adNoticeOf(post(`${GLOW} #ad`), commercial(0.9), { ad_disclosed: 0.9 })?.provider, "rules");
});

test("never for the reader's own draft; a quoted advert or an alt text is not the author's advertising", () => {
  assert.equal(local(post(GLOW, { kind: "draft" })), undefined);
  const quoting = post("Look at this, everyone is selling something now.", { quotedText: `${GLOW} #ad` });
  assert.notEqual(local(quoting)?.kind, "labelled");
  assert.notEqual(local(quoting)?.kind, "hidden");
  assert.equal(local(post("Morning walk.", { media: [{ type: "image", url: "https://example.org/a.jpg", altText: "#ad paid partnership" }] })), undefined);
});

test("spoken text and text read from a picture count as the item's own words", () => {
  const video: AnalysisInput = {
    kind: "transcript",
    item: item("my morning routine", { platform: "tiktok" }),
    transcript: [{ itemId: "t", text: "This video is sponsored by Nordica and I love the skis.", isFinal: true, t: 2, source: "stt" }],
  };
  assert.equal(local(video)?.kind, "labelled");
  const seen = { kind: "post", item: { ...item("😍"), imageText: "Use my code GLOW20 for 20% off" } } as AnalysisInput;
  assert.equal(local(seen)?.kind, "hidden");
});

// ── review round: ordinary news and everyday wording is not advertising ───────────────────────────────────────

const analyzer = createAnalyzer({ mode: "mock" });
const web = (text: string): AnalysisInput => post(text, { platform: "web", kind: "post", outlet: "The Sun", url: "https://www.thesun.co.uk/news/1/x/" });
const x = (text: string): AnalysisInput => post(text, { platform: "x" });

test("news wording and everyday posts: no advertising notice and no kind 'advertising' (full local pipeline)", async () => {
  const inputs: AnalysisInput[] = [
    web("Meghan wears the £2,000 necklace gifted by the King to the Christmas service at Sandringham"),
    web("Hundreds join sponsored walk along the seafront to raise money for the children's hospice"),
    web("Shoppers queue from 4am as Black Friday discounts hit the high street"),
    web("Police launch winter safety campaign in partnership with the council after a spate of burglaries"),
    web("Tournament sponsored by Emirates kicks off in Dubai on Friday"),
    web("Polizei startet in Kooperation mit der Stadt eine Kampagne gegen Taschendiebe"),
    x("Polizei startet in Kooperation mit der Stadt eine Kampagne gegen Taschendiebe"),
    x("We are hiring two nurses for the night shift at the clinic. Sign up today for the open day on Friday."),
    x("New on the blog: what a year of writing every morning taught me. I partnered with nobody, it is just notes."),
    x("Our affiliate in Leeds opens a second office next month, congratulations to the whole team there."),
  ];
  for (const input of inputs) {
    const result = await analyzer.analyze(input);
    assert.equal(result.ad, undefined, input.item.text);
    assert.notEqual(result.postKind?.key, "advertising", input.item.text);
  }
});

test("a news page reads only its own labels: a hashtag or a label line still counts, a model's answer never does", () => {
  assert.deepEqual(local(web("Anzeige\nUnser Müsli gibt es jetzt auch mit Haselnuss.")), { kind: "labelled", by: "author", evidence: "Anzeige", provider: "rules" });
  assert.equal(local(web("The best trail shoes of the winter, tested on ice #ad"))?.kind, "labelled");
  const discounts = web("Shoppers queue from 4am as Black Friday discounts hit the high street");
  assert.equal(adNoticeOf(discounts, commercial(0.9), { ad_disclosed: 0.95 }), undefined);
  // The same answers on a feed post that promotes something still give the model's label.
  assert.equal(adNoticeOf(x("Honestly this serum is the only thing that helped my skin."), commercial(0.9), { ad_disclosed: 0.95 })?.provider, "model");
});

test("feeds: one sales word alone is no advert; a tie or two cues are", async () => {
  for (const text of ["Black Friday discounts are getting smaller every year, has anyone else noticed?", "Sign up today if you want to help at the food bank on Saturday morning."]) {
    const result = await analyzer.analyze(x(text));
    assert.equal(result.ad, undefined, text);
    assert.notEqual(result.postKind?.key, "advertising", text);
  }
  assert.deepEqual(local(x("Our new mugs are here. Buy now and get 20% off this week, free shipping on every order!")), { kind: "open", provider: "rules" });
  assert.equal(local(x("Unser neuer Becher ist da. Mit dem Code BECHER10 spart ihr 10 %."))?.kind, "open");
});

test("a share parameter is not a personal affiliate link; an Amazon tag is", () => {
  const talk = x("Buy now and get 20% off the conference ticket, free shipping of the badge: https://www.youtube.com/watch?v=abc&ref=share");
  assert.equal(local(talk)?.kind, "open");
  const kettle = x("Buy now and get 20% off this kettle, free shipping: https://www.amazon.de/dp/B0X?tag=abc-21");
  assert.equal(local(kettle)?.kind, "hidden");
});
