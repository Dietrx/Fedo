/**
 * Kind of post (ai/kind.ts): the local rule cascade in English and German, the cloud answers, and the precedence
 * advertising > humour > news > question > opinion > claim. A personal update gets no kind.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisInput, FeedItem } from "@contracts";
import { adNoticeOf } from "../ads";
import { extractClaims } from "../claims";
import { createAnalyzer } from "../index";
import { postKindOf, type KindAnswers } from "../kind";
import { analyzeLocally } from "../mock";

let n = 0;
const post = (text: string, extra: Partial<FeedItem> = {}): AnalysisInput => ({
  kind: "post",
  item: { id: `x:kind-${++n}`, platform: "x", author: { handle: "someone" }, text, hashtags: [], media: [], scrapedAt: 0, ...extra },
});

/** As ai/enrich.ts calls it: signals from the offline engine, claims and the advertising notice from the local rules. */
function kindOf(input: AnalysisInput, answers?: KindAnswers) {
  const result = analyzeLocally(input);
  return postKindOf(input, { signals: result.signals, claims: extractClaims(input, result), ad: adNoticeOf(input, result.signals) }, answers);
}
const key = (input: AnalysisInput, answers?: KindAnswers) => kindOf(input, answers)?.key;

test("local cascade, English: one post per kind", () => {
  assert.equal(key(post("Our new mugs are here. Buy now and get 20% off this week, free shipping on every order!")), "advertising");
  assert.equal(key(post("My cat just declared war on the vacuum cleaner again lol")), "humour");
  assert.equal(key(post("According to the Federal Statistics Office, unemployment fell to 5.2% in August.")), "news");
  assert.equal(key(post("Mine just retired. Does anyone know a good dentist in Leeds? 🙏")), "question");
  assert.equal(key(post("I think the new library design is a mistake.")), "opinion");
  assert.equal(key(post("Unemployment fell to 5.2% in August 2026.")), "claim");
});

test("local cascade, German: one post per kind", () => {
  assert.equal(key(post("Unser neuer Becher ist da. Jetzt bestellen und 20 % Rabatt sichern, nur diese Woche.")), "advertising");
  assert.equal(key(post("Mein Kater hat dem Staubsauger wieder den Krieg erklärt 😂")), "humour");
  assert.equal(key(post("Laut Statistischem Bundesamt lag die Arbeitslosenquote im August bei 5,2 Prozent.")), "news");
  assert.equal(key(post("Kennt jemand einen guten Zahnarzt in Köln?")), "question");
  assert.equal(key(post("Ich finde, der neue Fahrplan ist eine Zumutung.")), "opinion");
  assert.equal(key(post("Die Arbeitslosenquote lag im August 2026 bei 5,2 Prozent.")), "claim");
});

test("rule results say so: provider rules, score 0.6; a claim carries the claim's score", () => {
  assert.deepEqual(kindOf(post("I think the new library design is a mistake.")), { key: "opinion", score: 0.6, provider: "rules" });
  const claim = kindOf(post("Unemployment fell to 5.2% in August 2026."))!;
  assert.equal(claim.provider, "rules");
  assert.ok(claim.score >= 0.55, String(claim.score));
});

test("the owner's example: a question that makes a point is an opinion, not a question", () => {
  assert.equal(key(post("400 times cheaper than frontier LLMs but is it also 400 times dumber like dev was?")), "opinion");
});

test("a personal update gets no kind; neither does a hashtag-only post or the reader's own draft", () => {
  assert.equal(kindOf(post("Had coffee with my sister this morning, then we walked along the river for an hour.")), undefined);
  assert.equal(kindOf(post("I must go to the dentist tomorrow, wish me luck.")), undefined);
  assert.equal(kindOf(post("Best wishes to everyone travelling home tonight.")), undefined);
  assert.equal(kindOf(post("#monday #coffee")), undefined);
  assert.equal(kindOf(post("I think the new library design is a mistake.", { kind: "draft" })), undefined);
});

test("opinion markers: a view about what others should do, a rhetorical tag, an evaluation without a claim", () => {
  assert.equal(key(post("We should ban cars from the old town for good.")), "opinion");
  assert.equal(key(post("This is supposed to be progress, isn't it?")), "opinion");
  assert.equal(key(post("That was the worst pizza this town has ever served.")), "opinion");
  assert.equal(key(post("Die Stadt sollte endlich mehr Radwege bauen.")), "opinion");
});

test("model answers: a clear lead wins; 0.7 against 0.6 does not, and then there is no local guess", () => {
  const opinionLooking = post("I think the new library design is a mistake.");
  assert.deepEqual(kindOf(opinionLooking, { kind_opinion: 0.85, kind_question: 0.1, kind_news: 0.2 }), { key: "opinion", score: 0.85, provider: "model" });
  assert.deepEqual(kindOf(opinionLooking, { kind_question: 0.9, kind_opinion: 0.3, kind_news: 0 }), { key: "question", score: 0.9, provider: "model" });
  // Lead too small: the model saw the post and was not sure → not the local cascade (which would say "opinion").
  assert.equal(kindOf(opinionLooking, { kind_opinion: 0.7, kind_news: 0.6, kind_question: 0.1 }), undefined);
  // Below the line.
  assert.equal(kindOf(opinionLooking, { kind_opinion: 0.55, kind_news: 0.1, kind_question: 0.1 }), undefined);
  // Falling through still allows "claim" when a claim was extracted.
  assert.equal(key(post("Unemployment fell to 5.2% in August 2026."), { kind_opinion: 0.7, kind_news: 0.6 }), "claim");
});

test("model answers: humour from the tone answer comes before the kind answers", () => {
  const input = post("Scientists confirm my cat is in fact a liquid, study finds.");
  assert.deepEqual(kindOf(input, { humor: 0.8, kind_news: 0.9, kind_opinion: 0.1, kind_question: 0 }), { key: "humour", score: 0.8, provider: "model" });
  assert.equal(key(input, { humor: 0.4, kind_news: 0.9, kind_opinion: 0.1, kind_question: 0 }), "news");
});

test("precedence: advertising over opinion, also against a confident model answer", () => {
  const input = post("I think this serum is the best thing I ever bought. Use my code GLOW20 for 20% off, link in bio!");
  assert.equal(key(input), "advertising");
  assert.equal(key(input, { kind_opinion: 0.95, kind_news: 0, kind_question: 0, humor: 0.9 }), "advertising");
  // A platform label is a fact → score 1, even on a post that does not read commercial.
  assert.deepEqual(kindOf(post("A quiet morning by the lake with friends.", { labels: { sponsored: true } })), { key: "advertising", score: 1, provider: "rules" });
});

test("news-site teaser card in Local mode: an outlet alone never makes it a 'News report'", () => {
  const card = (text: string) => post(text, { platform: "web", kind: "post", outlet: "The Sun", url: "https://www.thesun.co.uk/news/1/royal-rift/" });
  assert.equal(kindOf(card("ROYAL RIFT. Prince skips family Christmas after row over guest list")), undefined);
  // With numbers in the headline the claim rule may still fire, but never "news".
  assert.notEqual(key(card("HOTEL BILL. Migrant hotel bill hits £8million a day as ministers face revolt")), "news");
  assert.notEqual(key(card("BREAKING. Storm closes the M25 for six hours")), "news");
});

test("web article in Local mode: 'police said' does not make it news; the cloud answer does", () => {
  const article = post(
    "Storm closes motorway. A fallen tree blocked the M25 near Reigate for six hours on Tuesday, police said. Nobody was hurt and the road reopened at 4pm.",
    { platform: "web", kind: "article", title: "Storm closes motorway", outlet: "The Sun", textComplete: true },
  );
  assert.notEqual(key(article), "news");
  const card = post("ROYAL RIFT. Prince skips family Christmas after row over guest list", { platform: "web", kind: "post", outlet: "The Sun" });
  assert.deepEqual(kindOf(card, { kind_news: 0.8, kind_opinion: 0.1, kind_question: 0 }), { key: "news", score: 0.8, provider: "model" });
  assert.equal(key(article, { kind_news: 0.8, kind_opinion: 0.2, kind_question: 0 }), "news");
});

test("feeds: 'BREAKING: …' is news by rule; a first-person post with a link is not", () => {
  assert.deepEqual(kindOf(post("BREAKING: The city council approved the new budget tonight.")), { key: "news", score: 0.6, provider: "rules" });
  assert.equal(key(post("🚨 Breaking: ECB holds rates steady, no cut before the summer")), "news");
  assert.equal(key(post("Eilmeldung: Der Stadtrat hat den Haushalt für 2027 beschlossen.")), "news");
  assert.notEqual(key(post("Breaking my silence on this one because I am tired of the rumours.")), "news");
  assert.notEqual(key(post("My talk from 2026 is finally online, 40 minutes on sourdough: https://example.org/talk")), "news");
  assert.equal(key(post("ECB holds rates at 2.5%, the bank announced on Thursday.", { links: [{ url: "https://www.reuters.com/markets/ecb" }] })), "news");
});

// ── review round: a promotion, a raffle or a scam lure with a link is no "News report" ────────────────────────

test("review: lures and promotions with a link and a checkable sentence are not news", async () => {
  const analyzer = createAnalyzer({ mode: "mock" });
  const posts = [
    post("Tesla is hosting a live BTC event tonight: 5,000 BTC will be given back to the community. Watch here: https://tesla-event.live"),
    post("The $MOON presale opened today and 40% of the supply sold in two hours. Get in early: https://bit.ly/moon-pre"),
    post("We hit 10,000 members today. To celebrate we are giving away 5 Nitro subscriptions on Friday: https://discord.gg/abc123"),
    post("Braun cashback: buy a Series 9 shaver, send the receipt and get €50 back. The offer ends on 31 December: https://braun-cashback.promo-service.de/"),
    post("Apple TV+ giveaway: 500 winners get a year of TV+ free, the draw is on Friday: https://apple-tvplus.win/enter"),
    // Any link used to count as a source.
    post("Unemployment fell to 5.2% in August 2026, the full table is here: https://my-charts.example.org/august"),
  ];
  for (const input of posts) {
    assert.notEqual(key(input), "news", input.item.text);
    assert.notEqual((await analyzer.analyze(input)).postKind?.key, "news", input.item.text);
  }
});

test("review: a link to a news site, an attribution or 'BREAKING:' still make a report", () => {
  assert.equal(key(post("Unemployment fell to 5.2% in August 2026. https://www.bbc.co.uk/news/business-1")), "news");
  assert.equal(key(post("Unemployment fell to 5.2% in August 2026.", { links: [{ url: "https://t.co/abc", display: "thesun.co.uk/money/1/jobs" }] })), "news");
  assert.equal(key(post("According to the Federal Statistics Office, unemployment fell to 5.2% in August.")), "news");
  assert.equal(key(post("BREAKING: The city council approved the new budget tonight.")), "news");
  // The same headline with a shortened address: where it leads is not known, so no chip.
  assert.notEqual(key(post("Unemployment fell to 5.2% in August 2026. https://bit.ly/4abc")), "news");
});

test("review: a rules 'news' kind is dropped when the post gets a link verdict", async () => {
  const input = post(
    "According to the Federal Statistics Office, unemployment fell to 5.2% in August. A game-changer that will revolutionize the labour market. Comment REPORT and the link is yours. https://www.reuters.com/markets/x",
  );
  assert.equal(key(input), "news");
  const result = await createAnalyzer({ mode: "mock" }).analyze(input);
  assert.equal(result.link?.kind, "slop");
  assert.equal(result.postKind, undefined);
});
