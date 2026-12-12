import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { DOM_MARKS, type FeedItem, type ScraperSink } from "@contracts";
import { createScraper, isNewsHost, NEWS_HOSTS } from "../index";
import { hash } from "../observe";
import { newsSiteFor } from "../platforms/news-sites";
import { setTestGlobals } from "./test-globals";

// A test may open several pages: the globals are restored once, to what they were before the test.
const restored = new WeakSet<TestContext>();
function setPage(t: TestContext, globals: Record<string, unknown>) {
  if (!restored.has(t)) {
    restored.add(t);
    setTestGlobals(t, globals);
    return;
  }
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const SUN = "https://www.thesun.co.uk/news/1234567/harbour-bridge-repair/?utm=1";
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url), "utf8");
const ARTICLE = fixture("web-article");
const FRONT = fixture("web-front");
const HEADLINE = "Harbour bridge stays closed for two more weeks after engineers find rust";
const PARAGRAPHS = [
  "The harbour bridge will stay closed for two more weeks, the council said on Monday.",
  "Engineers found rust in three of the steel cables during a routine inspection.",
  "A ferry will carry people across the harbour every twenty minutes until the work is done.",
  "Shop owners near the bridge said the closure has cost them a third of their customers.",
  "The council plans to publish the full inspection report at the end of the month.",
];

function open(t: TestContext, html: string, url: string, sink: Partial<ScraperSink> = {}) {
  const { document, MutationObserver } = parseHTML(html);
  setPage(t, { document, location: new URL(url), MutationObserver });
  // The snapshot reader works against a time budget (8 ms): on a busy machine it ran out mid-page and the result changed.
  // The clock stands still for the test (also for a second look that a timer starts later).
  t.mock.method(performance, "now", () => 0);
  const items: { item: FeedItem; anchor: HTMLElement }[] = [];
  const stop = createScraper("web").start({ ...sink, onItem: (item, anchor) => items.push({ item, anchor }) });
  t.after(stop);
  return { document, items, stop };
}

const marked = (document: Document, name: string) => Array.from(document.querySelectorAll(`[${name}]`));

test("isNewsHost matches the listed host exactly", () => {
  assert.deepEqual([...NEWS_HOSTS], ["www.thesun.co.uk"]);
  assert.equal(isNewsHost("www.thesun.co.uk"), true);
  assert.equal(isNewsHost("thesun.co.uk"), false);
  assert.equal(isNewsHost("www.example.org"), false);
  for (const host of NEWS_HOSTS) assert.ok(newsSiteFor(host), `${host} has an adapter`);
  assert.equal(newsSiteFor("thesun.co.uk"), undefined);
});

test("Article: one clean item with the visible headline, the body paragraphs, marks and the figures as media", (t) => {
  const { document, items, stop } = open(t, ARTICLE, SUN);
  assert.equal(items.length, 1);
  const { item, anchor } = items[0]!;
  assert.match(item.id, /^web:a[0-9a-z]+$/);
  assert.equal(item.kind, "article");
  assert.equal(item.url, "https://www.thesun.co.uk/news/1234567/harbour-bridge-repair/");
  assert.equal(item.title, HEADLINE);
  assert.equal(item.outlet, "Example Daily");
  assert.deepEqual(item.author, { handle: "thesun.co.uk", displayName: "Sam Example" });
  assert.equal(item.text, [`Bridge delay. ${HEADLINE}`, ...PARAGRAPHS].join("\n"));
  assert.doesNotMatch(item.text, /MARKET MOVE|fish market|lighthouse|choir|Sidebar|Advertisement/);
  assert.equal(item.textComplete, true);
  assert.equal(item.labels, undefined);

  const header = document.querySelector("header.article-header")!;
  assert.equal(anchor, header);
  assert.equal(anchor.querySelector("p"), null);
  assert.equal(anchor.getAttribute(DOM_MARKS.id), item.id);

  const parts = marked(document, DOM_MARKS.part);
  assert.ok(parts.every((el) => el.getAttribute(DOM_MARKS.part) === item.id));
  // 5 paragraphs + the headline, the kicker and 2 figures; the empty subdeck is not a part.
  assert.deepEqual(parts.map((el) => el.localName).sort(), ["figure", "figure", "h1", "p", "p", "p", "p", "p", "span"]);
  assert.equal(document.querySelector(".article-readmore p")!.hasAttribute(DOM_MARKS.part), false);

  assert.deepEqual(item.media, [
    { type: "image", url: "https://www.thesun.co.uk/wp-content/uploads/2026/12/bridge-cables.jpg?w=960", altText: "Workers on the bridge cables" },
    { type: "image", url: "https://www.thesun.co.uk/wp-content/uploads/2026/12/harbour-ferry.jpg?w=960", altText: "The ferry leaves from the east pier Example Pictures" },
  ]);
  const pictures = Array.from(document.querySelectorAll("figure img"));
  assert.deepEqual(pictures.map((img) => img.getAttribute(DOM_MARKS.media)), [`${item.id}#0`, `${item.id}#1`]);
  assert.equal(marked(document, DOM_MARKS.media).length, 2);
  assert.equal(document.querySelector(".single__content")!.getAttribute(DOM_MARKS.root), item.id);

  stop();
  assert.equal(marked(document, DOM_MARKS.part).length, 0);
  assert.equal(marked(document, DOM_MARKS.media).length, 0);
  assert.equal(marked(document, DOM_MARKS.root).length, 0);
});

test("Article: headline and paragraphs as children of one <article> keep one item, anchored on that <article>", (t) => {
  const html = `<!doctype html><html><head><meta property="og:image" content="/cover.jpg"></head><body><main><article>
    <h1>${HEADLINE}</h1>
    ${PARAGRAPHS.map((text) => `<p>${text}</p>`).join("\n")}
    <figure><img src="/one.jpg" width="600" height="400" alt="One"></figure>
    <figure><img src="/two.jpg" width="600" height="400" alt="Two"></figure>
  </article></main></body></html>`;
  const { document, items } = open(t, html, "https://www.example.org/news/bridge");
  assert.equal(items.length, 1);
  const { item, anchor } = items[0]!;
  assert.equal(anchor, document.querySelector("article"));
  assert.equal(item.text, [HEADLINE, ...PARAGRAPHS].join("\n"));
  assert.equal(item.author.handle, "example.org");
  assert.equal(item.outlet, "www.example.org");
  // The overlay's signal for the fixed card: body paragraphs with a part mark INSIDE the anchor.
  assert.equal(anchor.querySelectorAll(`p[${DOM_MARKS.part}="${item.id}"]`).length, 5);
  assert.equal(marked(document, DOM_MARKS.part).length, 5 + 3);
  assert.deepEqual(item.media.map((ref) => ref.url), ["https://www.example.org/one.jpg", "https://www.example.org/two.jpg"]);
});

test("Article: the site's advertising label, an affiliate notice and paid links become labels", (t) => {
  const advertorial = open(t, ARTICLE.replace("<!--SLUG-->", '<div class="text-slug">Advertorial</div>'), SUN).items[0]!.item;
  assert.deepEqual(advertorial.labels, { sponsored: true, sponsoredLabel: "Advertorial" });
  assert.ok(advertorial.text.startsWith(`Bridge delay. ${HEADLINE}`));

  const notice = "This article and featured products have been independently chosen by our writers. If you click on a link and buy a product we will earn affiliate revenue.";
  const affiliate = open(t, ARTICLE.replace("<!--SUBDECK-->", `<p class="article-header__affiliate-disclaimer">${notice}</p>`), SUN).items[0]!.item;
  assert.deepEqual(affiliate.labels, { sponsored: true, sponsoredLabel: notice.slice(0, 80) });
  assert.ok(!affiliate.text.includes("affiliate"), "a disclaimer is not a standfirst");

  const standfirst = open(t, ARTICLE.replace("<!--SUBDECK-->", "<p>The council blames the salt air.</p>"), SUN);
  assert.ok(standfirst.items[0]!.item.text.startsWith(`Bridge delay. ${HEADLINE}\nThe council blames the salt air.\n${PARAGRAPHS[0]}`));
  assert.equal(standfirst.items[0]!.item.labels, undefined);
  assert.equal(standfirst.document.querySelector(".article-header__subdeck")!.getAttribute(DOM_MARKS.part), standfirst.items[0]!.item.id);
});

const PAID = '<a rel="nofollow sponsored noreferrer" href="https://shop.example/a">a deal</a>';
const withPaidLinks = ARTICLE
  .replace("on Monday.</p>", `on Monday ${PAID}.</p>`)
  .replace("routine inspection.</p>", `routine inspection ${PAID} ${PAID}.</p>`);

test("Article: paid links without a label are counted only on a host with an adapter", (t) => {
  const sun = open(t, withPaidLinks, SUN).items[0]!.item;
  assert.deepEqual(sun.labels, { paidLinks: 3 });

  const labelled = open(t, withPaidLinks.replace("<!--SLUG-->", '<div class="text-slug">Hot Deals</div>'), SUN).items[0]!.item;
  assert.deepEqual(labelled.labels, { sponsored: true, sponsoredLabel: "Hot Deals", paidLinks: 3 });

  // The same article on a site without an adapter, with a visible label line: no advertising input at all.
  const other = open(t, withPaidLinks.replace("<!--SLUG-->", '<div class="text-slug">Advertorial</div>'), "https://example.org/deals/bridge");
  assert.equal(other.items.length, 1);
  assert.equal(other.items[0]!.item.title, HEADLINE);
  assert.equal("labels" in other.items[0]!.item, false);
});

test("Article: an opinion slug opens the text", (t) => {
  const { item } = open(t, ARTICLE.replace("<!--SLUG-->", '<div class="text-slug">Comment</div>'), SUN).items[0]!;
  assert.ok(item.text.startsWith(`Comment. Bridge delay. ${HEADLINE}\n`));
  assert.equal(item.labels, undefined);
});

test("Article: a long body is cut at a paragraph end and is not marked complete", (t) => {
  const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1} of the long report. ${"The work on the bridge goes on. ".repeat(8)}`.trim());
  const html = ARTICLE.replace(/<div class="single__content[\s\S]*?<aside/, `<div class="single__content">${long.map((text) => `<p>${text}</p>`).join("")}</div><aside`);
  const { document, items } = open(t, html, SUN);
  const { item } = items[0]!;
  assert.ok(item.text.length <= 4_000, String(item.text.length));
  assert.ok(item.text.length > 3_000);
  const lines = item.text.split("\n");
  assert.equal(lines[0], `Bridge delay. ${HEADLINE}`);
  assert.deepEqual(lines.slice(1), long.slice(0, lines.length - 1));
  assert.equal("textComplete" in item, false);
  assert.equal(document.querySelectorAll(`p[${DOM_MARKS.part}]`).length, 30);
});

test("Article: a paywall box means the text is not complete", (t) => {
  const { item } = open(t, ARTICLE.replace('<div class="comments__anchor"></div>', '<div class="article-paywall">Join to read on</div>'), SUN).items[0]!;
  assert.equal("textComplete" in item, false);
});

test("Article: a player in an iframe of another site is reported as embedded", (t) => {
  const calls: unknown[][] = [];
  const iframe = '<div class="brightcove"><iframe src="https://players.brightcove.net/1234/default_default/index.html?videoId=1"></iframe></div>';
  const { items } = open(t, ARTICLE.replace("<!--SUBDECK--></div>", `</div>${iframe}`), SUN, {
    onAudioUnavailable: (...args) => calls.push(args),
  });
  assert.deepEqual(calls, [[items[0]!.item.id, "embedded"]]);

  const plain: unknown[][] = [];
  open(t, ARTICLE, SUN, { onAudioUnavailable: (...args) => plain.push(args) });
  assert.deepEqual(plain, []);

  // A <video> element of the page itself: the video watcher takes it, no "embedded" note.
  const own: unknown[][] = [];
  const video = '<div class="brightcove"><video poster="/poster.jpg" src="/clip.mp4"></video></div>';
  const withVideo = open(t, ARTICLE.replace("<!--SUBDECK--></div>", `</div>${iframe}${video}`), SUN, { onAudioUnavailable: (...args) => own.push(args) });
  assert.deepEqual(own, []);
  const media = withVideo.items[0]!.item.media;
  assert.deepEqual(media[2], { type: "video", url: "https://www.thesun.co.uk/clip.mp4", posterUrl: "https://www.thesun.co.uk/poster.jpg" });
  assert.equal(withVideo.document.querySelector("video")!.getAttribute(DOM_MARKS.media), `${withVideo.items[0]!.item.id}#2`);
});

test("Article: a video inside an ad box is not media of the article", (t) => {
  const ad = '<div class="advert-wrapper"><video src="/ad.mp4"></video></div>';
  const { item } = open(t, ARTICLE.replace('<div class="comments__anchor"></div>', ad), SUN).items[0]!;
  assert.deepEqual(item.media.map((ref) => ref.type), ["image", "image"]);
});

test("Front page: one item per teaser card, without duplicates and empty cards", (t) => {
  const { document, items } = open(t, FRONT, "https://www.thesun.co.uk/");
  assert.equal(items.length, 6);
  const cards = Array.from(document.querySelectorAll("div.story"));
  assert.deepEqual(items.map(({ anchor }) => cards.indexOf(anchor)), [0, 1, 2, 3, 6, 7]);
  for (const { item, anchor } of items) {
    assert.match(item.id, /^web:c[0-9a-z]+$/);
    assert.equal(item.kind, "post");
    assert.equal(item.platform, "web");
    assert.equal(item.outlet, "Example Daily");
    assert.equal(item.author.handle, "thesun.co.uk");
    assert.deepEqual(item.hashtags, []);
    assert.equal(anchor.getAttribute(DOM_MARKS.id), item.id);
  }
  assert.equal(new Set(items.map(({ item }) => item.id)).size, 6);

  const [hero, large, small, sponsored, , plain] = items.map(({ item }) => item);
  assert.equal(hero!.url, "https://www.thesun.co.uk/news/2000001/storm-harbour-wall/");
  assert.equal(hero!.title, "Waves break the old harbour wall in two places");
  assert.equal(hero!.text, "Storm watch. Waves break the old harbour wall in two places\nFishing boats were moved to the inner basin before the tide came in.");
  assert.deepEqual(hero!.media, [{ type: "image", url: "https://www.thesun.co.uk/wp-content/uploads/2026/12/storm-wall.jpg?w=940", altText: "Waves hit the harbour wall" }]);
  assert.equal(cards[0]!.querySelector("img")!.getAttribute(DOM_MARKS.media), `${hero!.id}#0`);
  assert.equal(large!.text, "Oar inspiring. Rowing club reaches its first national final");
  assert.equal(large!.media.length, 1);
  assert.equal(small!.media.length, 0);
  assert.equal(small!.labels, undefined);
  assert.deepEqual(sponsored!.labels, { sponsored: true, sponsoredLabel: "Sponsored" });
  assert.equal(sponsored!.media.length, 0);
  assert.equal(items[4]!.item.labels, undefined, "an editorial slug is no advertising label");
  assert.equal(plain!.text, "Twenty new trees for the market square");
});

test("Front page: the 61st card is not emitted", (t) => {
  const card = (n: number) => `<div class="story"><a href="/news/${n}/story/"><p class="story__kicker">KICKER ${n}</p><h3 class="story__headline">Headline number ${n}</h3></a></div>`;
  const html = `<!doctype html><html><body><main>${Array.from({ length: 61 }, (_, i) => card(i + 1)).join("")}</main></body></html>`;
  const { items } = open(t, html, "https://www.thesun.co.uk/");
  assert.equal(items.length, 60);
  assert.equal(items[59]!.item.title, "Headline number 60");
});

test("Front page of a site without an adapter stays one snapshot item", (t) => {
  const { document, items } = open(t, FRONT, "https://example.org/");
  assert.equal(items.length, 1);
  const { item, anchor } = items[0]!;
  assert.match(item.id, /^web:a[0-9a-z]+$/, "a snapshot of a page is no card either");
  assert.equal(item.kind, "article");
  assert.equal(anchor, document.body);
  assert.equal(marked(document, DOM_MARKS.part).length, 0);
});

test("News host: a page without article or cards is looked at once more before the snapshot", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const html = "<!doctype html><html><body><main><p>The page is still loading its stories.</p></main></body></html>";
  const { document, items } = open(t, html, "https://www.thesun.co.uk/");
  assert.equal(items.length, 0);
  const main = document.querySelector("main")!;
  main.innerHTML = Array.from({ length: 5 }, (_, i) => `<div class="story"><a href="/news/${i}/late/"><h3 class="story__headline">Late headline ${i}</h3></a></div>`).join("");
  t.mock.timers.tick(1_500);
  assert.equal(items.length, 5);
  assert.equal(items[0]!.item.kind, "post");

  const longer = html.replace("</p>", " Twelve words or more are needed before the host's page is read as a whole.</p>");
  const still = open(t, longer, "https://www.thesun.co.uk/");
  t.mock.timers.tick(1_500);
  assert.equal(still.items.length, 1);
  assert.equal(still.items[0]!.item.kind, "article");

  // Measured 2026-12-09: the host's own bot-check page. Next to no text: nothing to analyse, so no result is shown on it.
  const wall = open(t, "<!doctype html><html><body><p>Verification failed. Please try again.</p><button>Try Again</button></body></html>", "https://www.thesun.co.uk/");
  t.mock.timers.tick(1_500);
  assert.equal(wall.items.length, 0);
  // Asked for by the reader (a host without an adapter): a short page is still read.
  assert.equal(open(t, "<!doctype html><html><body><p>Just one line.</p></body></html>", "https://example.org/short").items.length, 1);

  const stopped = open(t, html, "https://www.thesun.co.uk/");
  stopped.stop();
  t.mock.timers.tick(1_500);
  assert.equal(stopped.items.length, 0);
});

test("Front page in a browser: a card is emitted after it stayed in view for a moment", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const observers: FakeObserver[] = [];
  class FakeObserver {
    observed = new Set<Element>();
    constructor(readonly callback: (entries: { target: Element; isIntersecting: boolean }[]) => void, readonly options: { rootMargin?: string }) {
      observers.push(this);
    }
    observe(el: Element) { this.observed.add(el); }
    unobserve(el: Element) { this.observed.delete(el); }
    disconnect() { this.observed.clear(); }
  }
  // linkedom also reports the marks the scraper sets to the feed observer, which then asks for a frame.
  setTestGlobals(t, { IntersectionObserver: FakeObserver, requestAnimationFrame: () => 0 });
  const { document, items, stop } = open(t, FRONT, "https://www.thesun.co.uk/");
  assert.equal(items.length, 0);
  const [observer] = observers;
  assert.equal(observer!.options.rootMargin, "200px 0px");
  assert.equal(observer!.observed.size, 8);
  const [hero, large, small] = Array.from(document.querySelectorAll("div.story"));

  observer!.callback([{ target: hero!, isIntersecting: true }, { target: large!, isIntersecting: true }]);
  t.mock.timers.tick(200);
  // Scrolled past before the moment was over: not emitted.
  observer!.callback([{ target: large!, isIntersecting: false }]);
  t.mock.timers.tick(100);
  assert.deepEqual(items.map(({ anchor }) => anchor), [hero]);
  assert.equal(observer!.observed.has(hero!), false);

  observer!.callback([{ target: small!, isIntersecting: true }]);
  stop();
  t.mock.timers.tick(300);
  assert.equal(items.length, 1);
  assert.equal(observer!.observed.size, 0);
});

// ── Round 2 ──────────────────────────────────────────────────────────────────────────────────────────

test("Ids: an article or page is web:a…, a card is web:c…, also when the hash itself begins with c", (t) => {
  // The hash is base 36 and begins with "c" for about one address in 70. Find one with the module's own hash. The number
  // stands in the middle of the address: this hash hardly moves when only the last characters change.
  const path = Array.from({ length: 5_000 }, (_, i) => `/news/${i + 1}/story`).find((candidate) => hash(`https://example.org${candidate}`).startsWith("c"));
  assert.ok(path, "an address whose hash begins with c");
  const url = `https://example.org${path}`;
  assert.match(hash(url), /^c/);
  const html = `<!doctype html><html><body><main><article><h1>${HEADLINE}</h1>${PARAGRAPHS.map((text) => `<p>${text}</p>`).join("")}</article></main></body></html>`;

  const article = open(t, html, url).items[0]!.item;
  assert.equal(article.kind, "article");
  assert.equal(article.id, `web:a${hash(url)}`);
  assert.equal(article.id.startsWith("web:c"), false, "an article is never taken for a card");

  const snapshot = open(t, "<!doctype html><html><body><p>Just one line.</p></body></html>", url).items[0]!.item;
  assert.equal(snapshot.id, `web:a${hash(url)}`);

  const cards = open(t, FRONT, "https://www.thesun.co.uk/").items;
  assert.ok(cards.length > 0 && cards.every(({ item }) => /^web:c[0-9a-z]+$/.test(item.id)));
  assert.equal(cards[0]!.item.id, `web:c${hash("https://www.thesun.co.uk/news/2000001/storm-harbour-wall/")}`);
});

test("Front page: every card's headline carries the item's id as its text root, the lead too, the kicker and the label never", (t) => {
  const { document, items, stop } = open(t, FRONT, "https://www.thesun.co.uk/");
  assert.equal(items.length, 6);
  for (const { item, anchor } of items) {
    const roots = Array.from(anchor.querySelectorAll(`[${DOM_MARKS.part}]`));
    assert.ok(roots.every((el) => el.getAttribute(DOM_MARKS.part) === item.id), item.id);
    assert.equal(anchor.querySelector(".story__headline")!.getAttribute(DOM_MARKS.part), item.id);
    assert.equal(anchor.querySelector(".story__kicker")?.hasAttribute(DOM_MARKS.part) ?? false, false);
    assert.equal(anchor.querySelector(".story__slug")?.hasAttribute(DOM_MARKS.part) ?? false, false);
    assert.deepEqual(roots.map((el) => el.className), anchor.querySelector(".story__lead") ? ["story__headline", "story__lead"] : ["story__headline"]);
  }
  const hero = items[0]!;
  assert.equal(hero.anchor.querySelector(".story__lead")!.getAttribute(DOM_MARKS.part), hero.item.id, "a card with a lead: the lead too");

  // Two cards never share a value: the second card of the same story is no item and gets no mark.
  const values = marked(document, DOM_MARKS.part).map((el) => el.getAttribute(DOM_MARKS.part));
  assert.equal(values.length, 6 + 1);
  assert.equal(new Set(values).size, 6);
  const cards = Array.from(document.querySelectorAll("div.story"));
  assert.equal(cards[4]!.querySelectorAll(`[${DOM_MARKS.part}], [${DOM_MARKS.media}]`).length, 0, "the repeated rowing card");
  assert.equal(cards[4]!.hasAttribute(DOM_MARKS.id), false);
  assert.equal(cards[5]!.querySelectorAll(`[${DOM_MARKS.part}]`).length, 0, "a card without a headline");

  stop();
  assert.equal(marked(document, DOM_MARKS.part).length, 0);
  assert.equal(marked(document, DOM_MARKS.media).length, 0);
});

/** What the page looks like to its own layout: the markup, the number of elements, every class and style. */
function shape(document: Document) {
  const elements = Array.from(document.body.querySelectorAll("*"));
  return {
    html: document.body.outerHTML,
    count: elements.length,
    looks: elements.map((el) => [el.getAttribute("class"), el.getAttribute("style")]),
  };
}

/** The same, after the scraper's own five attributes were taken off a copy. */
function shapeWithoutMarks(document: Document) {
  const scraperMarks = [DOM_MARKS.id, DOM_MARKS.part, DOM_MARKS.at, DOM_MARKS.media, DOM_MARKS.root];
  const copy = document.body.cloneNode(true) as HTMLElement;
  for (const el of [copy, ...copy.querySelectorAll("*")]) for (const name of scraperMarks) el.removeAttribute(name);
  const elements = Array.from(copy.querySelectorAll("*"));
  return { html: copy.outerHTML, count: elements.length, looks: elements.map((el) => [el.getAttribute("class"), el.getAttribute("style")]) };
}

for (const [name, html, url, expected] of [
  ["an article", ARTICLE, SUN, 1],
  ["a front page", FRONT, "https://www.thesun.co.uk/", 6],
] as const) {
  test(`The scraper writes nothing into ${name} except its five data attributes (no element, no class, no style)`, (t) => {
    const { document: untouched } = parseHTML(html);
    const before = shape(untouched as unknown as Document);
    // With the picture watcher (the glue takes pictures): it marks the pictures it matched, and fetches nothing here.
    const { document, items } = open(t, html, url, { onPicture() {}, networkAllowed: () => true, wantsPicture: () => false });
    assert.equal(items.length, expected);
    const written = Array.from(document.querySelectorAll("*")).flatMap((el) => el.getAttributeNames().filter((attribute) => attribute.startsWith("data-fedo-")));
    assert.ok(written.includes(DOM_MARKS.id) && written.includes(DOM_MARKS.part) && written.includes(DOM_MARKS.media), "the marks are there");
    assert.deepEqual([...new Set(written)].filter((attribute) => !["data-fedo-id", "data-fedo-part", "data-fedo-at", "data-fedo-media", "data-fedo-root"].includes(attribute)), []);
    assert.notEqual(document.body.outerHTML, before.html);
    const after = shapeWithoutMarks(document);
    assert.equal(after.html, before.html, "byte-identical once the five attributes are taken off");
    assert.equal(after.count, before.count);
    assert.deepEqual(after.looks, before.looks);
    assert.equal(document.body.querySelectorAll("*").length, before.count, "no element was added to the page");
  });
}

// ── K3b + calmcaps-flattens-names: a kicker set in capitals is typography, but names of things keep their capitals ──
import { calmCaps } from "../platforms/web";

test("calmCaps: an all-caps kicker becomes sentence case; mixed case and kickers without letters stay as written", () => {
  assert.equal(calmCaps("ROMAN AND WIFE"), "Roman and wife");
  assert.equal(calmCaps("STORM WATCH"), "Storm watch");
  assert.equal(calmCaps("ÜBER NACHT"), "Über nacht");
  assert.equal(calmCaps("Mixed Case"), "Mixed Case");
  assert.equal(calmCaps("Roman and wife"), "Roman and wife");
  assert.equal(calmCaps("roman and wife"), "roman and wife");
  assert.equal(calmCaps("2026"), "2026");
  assert.equal(calmCaps("— 12:30 —"), "— 12:30 —");
  assert.equal(calmCaps(""), "");
});

test("calmCaps: abbreviations and words with a digit keep their capitals (the evidence is what the page says)", () => {
  assert.equal(calmCaps("UK AND US"), "UK and US");
  assert.equal(calmCaps("NHS CRISIS"), "NHS crisis");
  assert.equal(calmCaps("BBC ROW"), "BBC row");
  assert.equal(calmCaps("£1M WIN"), "£1M win");
  assert.equal(calmCaps("UK'S BIGGEST EU-WIDE SALE"), "UK's biggest EU-wide sale");
  assert.equal(calmCaps("1 IN 5 ADULTS"), "1 in 5 adults", "the first word is a number: no letter after it is capitalised");
  assert.equal(calmCaps("WIN A PS5"), "Win a PS5");
  assert.equal(calmCaps("KING CHARLES"), "King charles", "known limit: a name that is no listed abbreviation loses its capital");
});

test("calmCaps in a teaser card: the kicker opens item.text in sentence case, abbreviations kept, a mixed-case kicker untouched", (t) => {
  const card = (n: number, kicker: string) => `<div class="story"><a href="/news/${n}/story/"><p class="story__kicker">${kicker}</p><h3 class="story__headline">Related headline ${n}</h3></a></div>`;
  const kickers = ["ROMAN AND WIFE", "UK AND US", "NHS CRISIS", "Storm Watch", "£1M WIN", "2026"];
  const html = `<!doctype html><html><body><main>${kickers.map((kicker, n) => card(n, kicker)).join("")}</main></body></html>`;
  const { document, items } = open(t, html, "https://www.thesun.co.uk/");
  assert.deepEqual(items.map(({ item }) => item.text), [
    "Roman and wife. Related headline 0",
    "UK and US. Related headline 1",
    "NHS crisis. Related headline 2",
    "Storm Watch. Related headline 3",
    "£1M win. Related headline 4",
    "2026. Related headline 5",
  ]);
  assert.equal(items[0]!.item.title, "Related headline 0", "the headline is not touched");
  assert.deepEqual(Array.from(document.querySelectorAll(".story__kicker"), (el) => el.textContent), kickers, "and neither is the page");
});

test("calmCaps in an article: the all-caps kicker before the headline opens item.text in sentence case", (t) => {
  const { item } = open(t, ARTICLE, SUN).items[0]!;
  assert.ok(item.text.startsWith(`Bridge delay. ${HEADLINE}`));
  const nhs = open(t, ARTICLE.replace("BRIDGE DELAY", "NHS CRISIS"), SUN);
  assert.ok(nhs.items[0]!.item.text.startsWith(`NHS crisis. ${HEADLINE}`));
  assert.equal(nhs.document.querySelector(".article-header__kicker")!.textContent, "NHS CRISIS", "the page keeps its capitals");
  const mixed = open(t, ARTICLE.replace("BRIDGE DELAY", "Bridge Delay"), SUN);
  assert.ok(mixed.items[0]!.item.text.startsWith(`Bridge Delay. ${HEADLINE}`));
});

// ── K2: every text root says where its words begin in item.text (DOM_MARKS.at), so the ui keeps a rated place to its own root ──
const clean = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

test("Article: headline, kicker and every paragraph in the text carry their offset in item.text; figures carry none; stop removes it", (t) => {
  const { document, items, stop } = open(t, ARTICLE, SUN);
  const { item } = items[0]!;
  const at = (el: Element) => Number(el.getAttribute(DOM_MARKS.at));
  const h1 = document.querySelector("h1")!;
  assert.equal(item.text.slice(at(h1), at(h1) + HEADLINE.length), HEADLINE);
  const kicker = document.querySelector(".article-header__kicker")!;
  assert.equal(kicker.getAttribute(DOM_MARKS.at), "0");
  assert.equal(at(h1), "Bridge delay. ".length, "the kicker's words lie before the headline's");
  const paragraphs = marked(document, DOM_MARKS.part).filter((el) => el.localName === "p");
  assert.equal(paragraphs.length, PARAGRAPHS.length);
  for (const p of paragraphs) assert.ok(item.text.startsWith(clean(p), at(p)), clean(p));
  for (const el of marked(document, DOM_MARKS.at)) assert.equal(el.getAttribute(DOM_MARKS.part), item.id, "only on text roots of the item");
  assert.equal(marked(document, DOM_MARKS.at).some((el) => el.localName === "figure"), false);
  assert.equal(marked(document, DOM_MARKS.at).length, 2 + PARAGRAPHS.length);
  stop();
  assert.equal(marked(document, DOM_MARKS.at).length, 0);
});

test("Teaser card: headline and lead carry their offset in item.text; the kicker's words (before the headline's) have no root", (t) => {
  const card = (n: number, kicker: string, lead = "") => `<div class="story"><a href="/news/${n}/story/">${kicker ? `<p class="story__kicker">${kicker}</p>` : ""}<h3 class="story__headline">Roman headline ${n}</h3>${lead ? `<p class="story__lead">${lead}</p>` : ""}</a></div>`;
  const html = `<!doctype html><html><body><main>${card(0, "ROMAN AND WIFE", "A lead sentence about Roman.")}${card(1, "")}${card(2, "WHAT NOW?")}${card(3, "MORE")}${card(4, "MORE")}</main></body></html>`;
  const { items } = open(t, html, "https://www.thesun.co.uk/");
  assert.equal(items.length, 5);
  const at = (el: Element | null) => Number(el!.getAttribute(DOM_MARKS.at));
  const [first, bare, asked] = items;
  assert.equal(first!.item.text, "Roman and wife. Roman headline 0\nA lead sentence about Roman.");
  assert.equal(at(first!.anchor.querySelector(".story__headline")), "Roman and wife. ".length);
  assert.equal(at(first!.anchor.querySelector(".story__lead")), "Roman and wife. Roman headline 0\n".length);
  assert.equal(first!.anchor.querySelector(".story__kicker")!.hasAttribute(DOM_MARKS.at), false);
  assert.equal(bare!.anchor.querySelector(".story__headline")!.getAttribute(DOM_MARKS.at), "0", "no kicker: the headline opens the text");
  assert.equal(at(asked!.anchor.querySelector(".story__headline")), "What now? ".length, "a kicker that ends its own sentence gets no second full stop");
  for (const { item, anchor } of items) {
    const head = anchor.querySelector(".story__headline")!;
    assert.ok(item.text.startsWith(clean(head), at(head)), item.text);
  }
});

// ── web-short-article-becomes-listing ────────────────────────────────────────────────────────────────────
const TEASERS = Array.from({ length: 5 }, (_, n) => `<div class="story"><a href="/news/${n}/related/"><p class="story__kicker">MORE NEWS</p><h3 class="story__headline">Related headline ${n}</h3></a></div>`).join("");
const shortArticle = (paragraphs: number, head = '<meta property="og:type" content="article">') => `<!doctype html><html><head>${head}</head><body><main>
  <article><header class="article-header"><h1 class="article-header__headline">Bridge reopens tonight</h1></header>
    <div class="single__content">${PARAGRAPHS.slice(0, paragraphs).map((text) => `<p>${text}</p>`).join("")}</div></article>
  <section class="rail">${TEASERS}</section>
</main></body></html>`;
const BREAKING = "https://www.thesun.co.uk/news/9/breaking/";

test("A short article of the news host with a rail of teasers is the article, not a front page", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [what, html] of [["og:type article", shortArticle(2)], ["the site's article header", shortArticle(2, "")], ["one paragraph", shortArticle(1)]] as const) {
    const { items } = open(t, html, BREAKING);
    t.mock.timers.tick(5_000);
    assert.equal(items.length, 1, what);
    const { item } = items[0]!;
    assert.equal(item.kind, "article", what);
    assert.match(item.id, /^web:a/, what);
    assert.equal(item.title, "Bridge reopens tonight", what);
    assert.ok(item.text.includes(PARAGRAPHS[0]!), what);
  }
  const long = open(t, shortArticle(3), BREAKING);
  assert.deepEqual(long.items.map(({ item }) => item.kind), ["article"], "three paragraphs: as before");
});

test("An article page of the news host without any paragraph is a snapshot of the page, never its teasers", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { items } = open(t, shortArticle(0), BREAKING);
  assert.equal(items.length, 0, "one more look first");
  t.mock.timers.tick(1_500);
  assert.deepEqual(items.map(({ item }) => [item.kind, item.id.slice(0, 5)]), [["article", "web:a"]]);
});

test("A front page of the news host still gives its cards, also with a headline above them", (t) => {
  const { items } = open(t, FRONT, "https://www.thesun.co.uk/");
  assert.equal(items.length, 6);
  assert.ok(items.every(({ item }) => item.id.startsWith("web:c")));
  const withH1 = open(t, `<!doctype html><html><head><meta property="og:type" content="website"></head><body><main><h1>Today's news</h1><p>${PARAGRAPHS[0]}</p>${TEASERS}</main></body></html>`, "https://www.thesun.co.uk/");
  assert.equal(withH1.items.length, 5);
  assert.ok(withH1.items.every(({ item }) => item.id.startsWith("web:c")));
});

// ── web-h1-inside-page-form ──────────────────────────────────────────────────────────────────────────────
test("A page wrapped in one <form> (or hidden from screen readers behind a dialog) is still read as an article", (t) => {
  const body = `<main><article><h1>${HEADLINE}</h1><div class="body">${PARAGRAPHS.slice(0, 3).map((text) => `<p>${text}</p>`).join("")}
    <form class="newsletter"><h1>Get our newsletter</h1><p>Every morning the five stories of the day in your inbox.</p><p>We never pass your address on to anyone else.</p><p>You can leave the list at any time you like.</p></form>
  </div></article></main>`;
  for (const [what, html] of [
    ["form", `<!doctype html><html><body><form id="aspnetForm">${body}</form></body></html>`],
    ["aria-hidden", `<!doctype html><html><body><div aria-hidden="true">${body}</div></body></html>`],
  ] as const) {
    const { document, items } = open(t, html, "https://www.example.org/news/bridge");
    assert.equal(items.length, 1, what);
    const { item, anchor } = items[0]!;
    assert.equal(item.kind, "article", what);
    assert.equal(item.title, HEADLINE, what);
    assert.notEqual(anchor, document.body, what);
    assert.equal(item.text, [HEADLINE, ...PARAGRAPHS.slice(0, 3)].join("\n"), `${what}: the newsletter form INSIDE the article is left out`);
    assert.deepEqual(marked(document, DOM_MARKS.part).map((el) => el.localName), ["h1", "p", "p", "p"], what);
    assert.equal(document.querySelectorAll(`.newsletter [${DOM_MARKS.part}]`).length, 0, what);
  }
});

test("A headline that sits in a form, a hidden box or the navigation INSIDE the content is still no headline", (t) => {
  const paragraphs = PARAGRAPHS.slice(0, 3).map((text) => `<p>${text}</p>`).join("");
  for (const inner of ['<form><h1>Search the site</h1></form>', '<div hidden><h1>Menu</h1></div>', "<nav><h1>Sections</h1></nav>"]) {
    const { items } = open(t, `<!doctype html><html><body><main><article>${inner}<h1>${HEADLINE}</h1>${paragraphs}</article></main></body></html>`, "https://www.example.org/news/bridge");
    assert.equal(items[0]!.item.title, HEADLINE, inner);
  }
  const hidden = open(t, `<!doctype html><html><body><main><article hidden><h1>Not shown</h1>${paragraphs}</article></main></body></html>`, "https://www.example.org/news/bridge");
  assert.equal(hidden.items[0]!.item.title, undefined, "a hidden article is no article");
});

test("A page whose whole content sits in one <form> without <main> or <article> is not an empty snapshot", (t) => {
  const paragraphs = PARAGRAPHS.slice(0, 3).map((text) => `<p>${text}</p>`).join("");
  const { items } = open(t, `<!doctype html><html><body><form id="aspnetForm"><h1>${HEADLINE}</h1>${paragraphs}</form></body></html>`, "https://www.example.org/news/bridge");
  assert.equal(items.length, 1);
  assert.ok(items[0]!.item.text.includes(PARAGRAPHS[0]!) && items[0]!.item.text.includes(PARAGRAPHS[2]!));
  assert.equal(items[0]!.item.title, HEADLINE);
  // a form that is a box on the page, not the page: left out of the snapshot, as before
  const boxed = open(t, `<!doctype html><html><body><div><p>${PARAGRAPHS[0]}</p><div><form><h1>Get our newsletter</h1><p>Every morning the five stories of the day.</p></form></div></div></body></html>`, "https://www.example.org/about");
  assert.doesNotMatch(boxed.items[0]!.item.text, /newsletter|Every morning/);
});

// ── picture-filter-substring-and-outside-item: an ad-like wrapper AROUND the article does not take its videos away ──
test("Article: an ad-like class on a wrapper around the article does not remove its video; an ad box inside still does", (t) => {
  const video = '<figure class="article-video"><video src="/clip.mp4"></video></figure>';
  const ad = '<div class="advert-wrapper"><video src="/ad.mp4"></video></div>';
  const html = ARTICLE.replace('<div class="comments__anchor"></div>', video + ad).replace('<body class="', '<body class="advertorial-page ');
  const { item } = open(t, html, SUN).items[0]!;
  assert.deepEqual(item.media.map((ref) => [ref.type, ref.url.split("/").pop()]).filter(([type]) => type === "video"), [["video", "clip.mp4"]]);
});
