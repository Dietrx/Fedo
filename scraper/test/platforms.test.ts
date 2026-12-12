import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import type { FeedItem, Platform } from "@contracts";
import { createScraper, detectPlatform } from "../index";
import { setTestGlobals } from "./test-globals";

function collect(t: TestContext, platform: Platform, html: string, url: string) {
  const { document, MutationObserver } = parseHTML(html);
  // The scrapers work against time budgets (8 ms per scan, then "the rest in the next frame", which Node does not have).
  // On a busy machine a budget ran out mid-scan and the result changed. The clock stands still here: these tests are
  // about what is read from the page, not about how long it may take.
  t.mock.method(performance, "now", () => 0);
  setTestGlobals(t, { document, location: new URL(url), MutationObserver });
  const items: { item: FeedItem; anchor: HTMLElement }[] = [];
  const stop = createScraper(platform).start({ onItem: (item, anchor) => items.push({ item, anchor }) });
  return { document, items, stop };
}

const fixture = (platform: Platform) => readFileSync(new URL(`./fixtures/${platform}.html`, import.meta.url), "utf8");

test("detectPlatform keeps X and TikTok matching and recognizes the three new feeds", () => {
  const cases: [string, Platform | null][] = [
    ["x.com", "x"], ["mobile.twitter.com", "x"], ["www.tiktok.com", "tiktok"], ["m.tiktok.com", "tiktok"],
    ["www.reddit.com", "reddit"], ["reddit.com", "reddit"],
    ["www.facebook.com", "facebook"], ["facebook.com", "facebook"],
    ["www.instagram.com", "instagram"], ["instagram.com", null],
    ["reddit.com.example.org", null], ["notfacebook.com", null], ["example.org", null],
  ];
  for (const [hostname, expected] of cases) assert.equal(detectPlatform(hostname), expected, hostname);
});

test("Reddit maps post attributes, slotted paragraphs and native media", (t) => {
  const { document, items, stop } = collect(t, "reddit", fixture("reddit"), "https://www.reddit.com/");
  stop();
  assert.equal(items.length, 2);
  const { item, anchor } = items[0]!;
  const video = items[1]!.item;
  assert.equal(anchor, document.querySelector("shreddit-post"));
  assert.equal(anchor.dataset.fedoId, "reddit:t3_example");
  assert.equal(item.id, "reddit:t3_example");
  assert.equal(item.platform, "reddit");
  assert.equal(item.title, "A seed swap in the park");
  assert.equal(item.url, "https://www.reddit.com/r/example/comments/example/seed_swap/");
  assert.equal(item.text, "Bring seeds to share.\nWe start at noon. #Garden");
  assert.equal(item.outlet, "r/example");
  assert.equal(item.author.handle, "garden_example");
  assert.deepEqual(item.hashtags, ["garden"]);
  assert.deepEqual(item.labels, { sponsored: true });
  assert.equal(item.media.length, 2);
  assert.deepEqual(item.media[0], { type: "image", url: "https://preview.redd.it/seeds.jpg?width=320", altText: "Packets of seeds" });
  assert.equal(item.media[1]?.url, "https://i.redd.it/map.jpg");
  assert.equal(video.id, "reddit:t3_clip");
  assert.deepEqual(video.media[0], { type: "video", url: "https://v.redd.it/example/DASH_720.mp4", posterUrl: "https://i.redd.it/greenhouse.jpg" });
});

test("Facebook extracts feed articles and keeps fallback IDs stable across scans", (t) => {
  const html = fixture("facebook");
  const { document, items, stop } = collect(t, "facebook", html, "https://www.facebook.com/");
  stop();
  assert.equal(items.length, 2);
  const { item, anchor } = items[0]!;
  assert.equal(anchor, document.querySelector('[role="feed"] [role="article"]'));
  assert.equal(item.id, "facebook:12345");
  assert.equal(item.url, "https://www.facebook.com/example.club/posts/12345");
  assert.deepEqual(item.author, { handle: "example.club", displayName: "Example Club" });
  assert.equal(item.text, "Bring a sketchbook. #Drawing");
  assert.deepEqual(item.hashtags, ["drawing"]);
  assert.deepEqual(item.labels, { sponsored: true });
  assert.deepEqual(item.media.map(({ type, url }) => [type, url]), [
    ["video", "https://www.facebook.com/clip.mp4"], ["image", "https://www.facebook.com/photo.jpg"],
  ]);
  assert.equal(items[1]!.item.labels, undefined);
  const fallback = items[1]!.item.id;
  assert.match(fallback, /^facebook:[a-z0-9]+$/);
  assert.notEqual(fallback, item.id);
  const second = createScraper("facebook").start({ onItem: (item) => items.push({ item, anchor }) });
  second();
  assert.equal(items[3]!.item.id, fallback);
});

test("Instagram captures the caption, media and platform badges without treating caption words as badges", (t) => {
  const { document, items, stop } = collect(t, "instagram", fixture("instagram"), "https://www.instagram.com/");
  stop();
  assert.equal(items.length, 2);
  const { item, anchor } = items[0]!;
  assert.equal(anchor, document.querySelector("main article"));
  assert.equal(item.id, "instagram:Example_9");
  assert.equal(item.url, "https://www.instagram.com/p/Example_9/");
  assert.equal(item.author.handle, "example_studio");
  assert.equal(item.text, "A paper model of a train. #Papercraft");
  assert.deepEqual(item.labels, { sponsored: true, aiGenerated: true });
  assert.deepEqual(item.media.map(({ type, url }) => [type, url]), [
    ["video", "https://www.instagram.com/train.mp4"], ["image", "https://www.instagram.com/train.jpg"],
  ]);
  assert.equal(items[1]!.item.author.handle, "example_studio");
  assert.equal(items[1]!.item.text, "AI info and sponsored posts at the workshop.");
  assert.equal(items[1]!.item.labels, undefined);
  assert.match(items[1]!.item.id, /^instagram:[a-z0-9]+$/);
});

test("Web emits one canonical article with a lead, paragraph text and at most four distinct images", (t) => {
  const { document, items, stop } = collect(t, "web", fixture("web"), "https://example.org/landing?tracking=1");
  document.body.append(document.createElement("article"));
  stop();
  assert.equal(items.length, 1);
  const { item, anchor } = items[0]!;
  assert.equal(anchor, document.querySelector("article"));
  assert.equal(item.id, "web:a10p2po0"); // round 2: "a" for an article or page, "c" for a teaser card
  assert.equal(item.kind, "article");
  assert.equal(item.url, "https://example.org/news/repair");
  assert.equal(item.title, "Library opens a repair space");
  assert.equal(item.outlet, "Example News");
  assert.equal(item.author.displayName, "Example Reporter");
  assert.equal(item.text, "Volunteers will help repair household items.\nThe sessions will take place on Thursdays.");
  assert.deepEqual(item.media.map(({ url }) => url), ["repair", "tools", "table", "chair"].map((name) => `https://example.org/images/${name}.jpg`));
});

test("Web caps long text and uses the densest block and body anchor on a page without semantic containers", (t) => {
  const paragraph = "The repair team will start at noon. ";
  const html = `<!doctype html><html><body>
    <h1>A community workshop</h1><nav><p>${"menu ".repeat(2000)}</p></nav>
    <div><p>Welcome to the website.</p></div>
    <div><p>${paragraph.repeat(100)}</p><p>Bring a repair kit.</p></div>
  </body></html>`;
  const { document, items, stop } = collect(t, "web", html, "https://example.org/workshop#details");
  stop();
  assert.equal(items.length, 1);
  const { item, anchor } = items[0]!;
  assert.equal(anchor, document.body);
  assert.match(item.id, /^web:a[0-9a-z]+$/);
  assert.equal(item.title, "A community workshop");
  assert.equal(item.outlet, "example.org");
  assert.equal(item.url, "https://example.org/workshop");
  assert.ok(item.text.startsWith(paragraph));
  assert.equal(item.text.length, 3000);
});

test("Reddit observes a placeholder becoming a post and removes its detached overlay", async (t) => {
  const { document, MutationObserver } = parseHTML("<html><body><shreddit-post></shreddit-post></body></html>");
  const callbacks: FrameRequestCallback[] = [];
  setTestGlobals(t, {
    document, location: new URL("https://www.reddit.com/"), MutationObserver,
    requestAnimationFrame: (fn: FrameRequestCallback) => callbacks.push(fn),
  });
  const emitted: string[] = [];
  const removed: string[] = [];
  const stop = createScraper("reddit").start({
    onItem: (item) => emitted.push(item.id),
    onItemRemoved: (id) => removed.push(id),
  });
  t.after(stop);
  const post = document.querySelector("shreddit-post")!;
  assert.deepEqual(emitted, []);
  post.setAttribute("thingid", "t3_seed");
  post.setAttribute("post-title", "Seeds for the spring workshop");
  await Promise.resolve();
  for (const callback of callbacks.splice(0)) callback(0);
  assert.deepEqual(emitted, ["reddit:t3_seed"]);
  post.remove();
  await Promise.resolve();
  for (const callback of callbacks.splice(0)) callback(0);
  assert.deepEqual(removed, ["reddit:t3_seed"]);
});

test("Instagram reads a paid-partnership badge that names the partner as a label, without the label words", (t) => {
  const html = `<!doctype html><html><body><main><article>
    <header><a href="/example_runner/">example_runner</a><span>Paid partnership with Acme</span></header>
    <a href="/p/Deal_1/"><time datetime="2026-04-04">4 April</time></a>
    <h1>New shoes for the spring run.</h1>
    <img src="/shoes.jpg" alt="Running shoes">
  </article></main></body></html>`;
  const { items, stop } = collect(t, "instagram", html, "https://www.instagram.com/");
  stop();
  assert.equal(items.length, 1);
  assert.equal(items[0]!.item.text, "New shoes for the spring run.");
  assert.deepEqual(items[0]!.item.labels, { sponsored: true });
});

test("Facebook does not read the word promoted inside a sentence as a label", (t) => {
  const html = `<!doctype html><html><body><div role="feed"><div role="article">
    <h3><a href="/example.club">Example Club</a></h3>
    <a href="/example.club/posts/777"><time>Today</time></a>
    <span>Example Club promoted two members to the first team</span>
    <div data-ad-preview="message">The club promoted two new trainers this week.</div>
  </div></div></body></html>`;
  const { items, stop } = collect(t, "facebook", html, "https://www.facebook.com/");
  stop();
  assert.equal(items.length, 1);
  assert.equal(items[0]!.item.text, "The club promoted two new trainers this week.");
  assert.equal(items[0]!.item.labels, undefined);
});
