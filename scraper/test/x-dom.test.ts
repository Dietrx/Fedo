import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { DOM_MARKS, type FeedItem, type ScraperSink } from "@contracts";
import { BRIDGE_NS } from "../bridge";
import { createPictureWatcher } from "../pictures";
import { videoAttachmentOf, videoItemIdOf } from "../platforms/media";
import { createXScraper } from "../platforms/x";
import { mapTweetResult } from "../platforms/x-graphql";
import { setTestGlobals } from "./test-globals";

const loggedOut = readFileSync(new URL("./fixtures/x-logged-out.html", import.meta.url), "utf8");
const loggedIn = readFileSync(new URL("./fixtures/x-mixed-media.html", import.meta.url), "utf8");
const cells = readFileSync(new URL("./fixtures/x-cell.html", import.meta.url), "utf8");

interface PageOptions {
  /** raw GraphQL posts the bridge hands over when the scraper asks for a replay (the record path) */
  tweets?: unknown[];
  /** runs on the parsed page before the scraper starts */
  before?(document: Document): void;
  /** more of the sink than onItem (onFrames: the scraper then remembers which videos belong to which post) */
  sink?: Partial<ScraperSink>;
}

/** The X scraper on a parsed page, without the bridge unless `tweets` are given. The clock (setTimeout and Date) is the test's. */
function page(t: TestContext, html: string, options: PageOptions = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let stop = () => {};
  t.after(() => stop()); // registered first: it runs before the globals below are taken away again
  const { document, MutationObserver } = parseHTML(html);
  const location = new URL("https://x.com/");
  const window: EventTarget & { postMessage(): void } = Object.assign(new EventTarget(), {
    // The scraper's replay request is answered at once, as the MAIN-world script does.
    postMessage() {
      if (!options.tweets?.length) return;
      const data = { ns: BRIDGE_NS, source: "replay", records: options.tweets.map((tweet) => ({ kind: "x-tweet", tweet })) };
      window.dispatchEvent(Object.assign(new Event("message"), { data, origin: location.origin, source: window }));
    },
  });
  setTestGlobals(t, { document, window, location, MutationObserver, requestAnimationFrame: () => 0 });
  options.before?.(document);
  const items: { item: FeedItem; anchor: HTMLElement }[] = [];
  stop = createXScraper().start({ ...options.sink, onItem: (item, anchor) => items.push({ item, anchor }) });
  return { document, items, byId: (id: string) => items.find((entry) => entry.item.id === id)?.item };
}

/** A raw GraphQL post, as small as the mapper accepts it. */
const tweet = (id: string, handle: string, text: string, extra: object = {}) => ({
  __typename: "Tweet",
  rest_id: id,
  core: { user_results: { result: { legacy: { screen_name: handle, name: handle } } } },
  legacy: { id_str: id, full_text: text },
  ...extra,
});

const partsOf = (document: Document) => Array.from(document.querySelectorAll(`[${DOM_MARKS.part}]`));

test("logged-out markup: articles without testid and without <time> are read by status link, lang block and picture address", (t) => {
  const { document, items, byId } = page(t, loggedOut);
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:2001", "x:2002", "x:2003", "x:2005"], "the article without a status link is no post");
  assert.equal(document.querySelector<HTMLElement>("#suggestion")!.dataset.fedoId, undefined);
  assert.deepEqual(items.map((entry) => entry.anchor.id), ["plain", "link", "video", "photo"]);
  assert.equal(document.querySelector<HTMLElement>("#video")!.dataset.fedoId, "x:2003", "the anchor carries the id a playing video is matched by");

  const plain = byId("x:2001")!;
  assert.equal(plain.platform, "x");
  assert.equal(plain.author.handle, "jane_bakes");
  assert.equal(plain.author.displayName, undefined, "no testid says which element is the name");
  assert.equal(plain.author.verified, undefined);
  assert.equal(plain.url, "https://x.com/jane_bakes/status/2001");
  assert.equal(plain.text, "Sourdough needs time, not tricks. #Baking");
  assert.deepEqual(plain.hashtags, ["baking"]);
  assert.deepEqual(plain.media, [], "the avatar is not a picture of the post");
  assert.equal(plain.createdAt, undefined);
  assert.equal(plain.links, undefined, "no links: the field is left out");
  assert.equal(plain.labels, undefined);

  const link = byId("x:2002")!;
  assert.equal(link.author.handle, "link_fan");
  assert.equal(link.url, "https://x.com/link_fan/status/2002", "what follows the id in the address is dropped");
  assert.equal(link.text, "My notes are here: example.org/page…");
  assert.deepEqual(link.links, [{ url: "https://t.co/abc123", display: "example.org/page", from: "text" }]);
  assert.equal(link.links![0]!.display, "example.org/page");

  const video = byId("x:2003")!;
  assert.equal(video.author.handle, "clip_maker");
  assert.equal(video.text, "Ein kurzer Clip aus der Backstube.");
  assert.deepEqual(video.media, [{ type: "video", url: "blob:https://x.com/5f0c7a1e", posterUrl: undefined }]);

  const photo = byId("x:2005")!;
  assert.equal(photo.author.handle, "photo_pal");
  assert.equal(photo.url, "https://x.com/photo_pal/status/2005");
  assert.deepEqual(photo.media, [{ type: "image", url: "https://pbs.twimg.com/media/ABC?format=jpg&name=small", altText: "A loaf on a board" }], "exactly the photo, not the avatar next to it");
});

test("logged-in markup still yields the same item as before", (t) => {
  const { items } = page(t, loggedIn);
  assert.equal(items.length, 1);
  const { item, anchor } = items[0]!;
  assert.equal(anchor.getAttribute("data-testid"), "tweet");
  assert.equal(item.id, "x:42");
  assert.equal(item.url, "https://x.com/example/status/42");
  assert.equal(item.author.handle, "example");
  assert.equal(item.text, "A photo and two clips.");
  assert.equal(item.quotedText, undefined);
  assert.equal(item.createdAt, "2026-09-21");
  assert.equal(item.isRepost, false);
  assert.deepEqual(item.hashtags, []);
  assert.deepEqual(item.media, [
    { type: "image", url: "https://pbs.twimg.com/media/photo.jpg", altText: undefined },
    { type: "video", url: "https://video.twimg.com/second.mp4", posterUrl: undefined },
    { type: "video", url: "https://video.twimg.com/unknown.mp4", posterUrl: undefined },
    { type: "video", url: "blob:https://x.com/clip", posterUrl: "https://pbs.twimg.com/first.jpg" },
  ]);
  assert.equal(item.links, undefined);
  assert.equal(item.labels, undefined);
});

test("the console line of a new post holds the id and counts only: no text, author, permalink or media address", (t) => {
  const lines: unknown[][] = [];
  t.mock.method(console, "debug", (...args: unknown[]) => void lines.push(args));
  page(t, loggedIn);
  const post = lines.filter((args) => args.includes("NEW POST"));
  assert.equal(post.length, 1);
  // debug() puts its own tag and colour first
  assert.deepEqual(post[0]!.slice(2), ["NEW POST", "x:42", { media: 4, chars: 22 }]);
  const printed = JSON.stringify(post);
  for (const kept of ["A photo and two clips.", "example", "https://x.com/example/status/42", "pbs.twimg.com", "video.twimg.com", "blob:"]) assert.equal(printed.includes(kept), false, kept);
});

test("logged-in markup: the permalink next to the timestamp wins over an earlier status link, links come from the post text only", (t) => {
  const { items } = page(t, `<html><body>
    <article data-testid="tweet">
      <div data-testid="socialContext"><a href="/someone/status/7">someone reposted</a></div>
      <div data-testid="User-Name"><span>Example Baker</span><svg data-testid="icon-verified"></svg></div>
      <a href="/example/status/43"><time datetime="2026-09-22"></time></a>
      <div data-testid="tweetText">Two links <a href="https://t.co/one">example.org/one</a> <a href="https://t.co/one">example.org/one</a> <a href="https://t.co/two">bit.ly/3xYz</a> <a href="/hashtag/bread">#bread</a></div>
      <div role="link"><div data-testid="tweetText">The quoted post <a href="https://t.co/quoted">example.net/q</a></div></div>
    </article>
  </body></html>`);
  assert.equal(items.length, 1);
  const { item } = items[0]!;
  assert.equal(item.id, "x:43");
  assert.deepEqual(item.author, { handle: "example", displayName: "Example Baker", verified: true });
  assert.equal(item.isRepost, true);
  assert.ok(item.quotedText?.startsWith("The quoted post"));
  assert.deepEqual(item.links, [
    { url: "https://t.co/one", display: "example.org/one", from: "text" },
    { url: "https://t.co/two", display: "bit.ly/3xYz", from: "text" },
  ]);
});

test("the status link of a quoted post or of a nested article is never taken for the post's own", (t) => {
  const { items } = page(t, `<html><body>
    <article id="outer">
      <div role="link"><a href="/quoted_one/status/1">Sep 1</a><div lang="en">Quoted words</div></div>
      <article id="inner"><a href="/nested_one/status/2">Sep 2</a></article>
      <a href="/outer_one/status/3">Sep 3</a>
      <div lang="en">Outer words</div>
    </article>
  </body></html>`);
  assert.deepEqual(items.map((entry) => [entry.item.id, entry.anchor.id]), [["x:3", "outer"]], "one post; the nested article is part of it");
  assert.equal(items[0]!.item.author.handle, "outer_one");
  assert.equal(items[0]!.item.text, "Outer words", "the quoted words are not the author's, although they come first");
  assert.equal(items[0]!.item.quotedText, "Quoted words");
});

test("ad badge without testids: only an exact badge word in a leaf span of an article without a timestamp", (t) => {
  const { byId } = page(t, `<html><body>
    <article><a href="/brand/status/11">link</a><div><span>Ad</span></div><div lang="en"><span>Try the new oven.</span></div></article>
    <article><a href="/marke/status/12">link</a><span>Anzeige</span><div lang="de"><span>Der neue Ofen.</span></div></article>
    <article><a href="/writer/status/13">link</a><div lang="en"><span>Ad</span></div></article>
    <article><a href="/timed/status/14"><time datetime="2026-09-21"></time></a><span>Ad</span><div lang="en"><span>A post with a timestamp.</span></div></article>
    <article><a href="/wordy/status/15">link</a><span>Ad break over</span><span><b>Ad</b></span><div lang="en"><span>Back to baking.</span></div></article>
    <article><a href="/quoter/status/16">link</a><div lang="en"><span>Look at this.</span></div><div role="link"><span>Promoted</span></div></article>
    <ul><li><div role="link"><article><a href="/ad_vd_berg"><span>Ad</span></a><a href="/ad_vd_berg/status/17"><span>2h</span></a><div lang="nl"><span>Goedemorgen.</span></div></article></div></li></ul>
    <article><a href="/asker/status/18">link</a><div lang="en"><span>Which one?</span></div><div role="radiogroup"><div role="radio"><span>Promoted</span></div><div role="radio"><span>Organic</span></div></div></article>
    <article><a href="/presser/status/19">link</a><div lang="en"><span>A button.</span></div><button><span>Ad</span></button></article>
    <article><a href="/carder/status/20">link</a><div lang="en"><span>A card.</span></div><div data-testid="card.wrapper"><div><span>Ad</span></div></div></article>
    <article data-testid="tweet"><div data-testid="User-Name"><span>Anzeige</span></div><a href="/named/status/24">link</a><div data-testid="tweetText">My name says it.</div></article>
    <article><a href="/linker/status/25">link</a><div lang="en"><span>Read this.</span></div><a href="https://example.org/ad"><span>Ad</span></a></article>
    <article><div data-testid="socialContext"><a href="/promoted"><span>Promoted</span></a><span> reposted</span></div><a href="/reposted/status/26">link</a><div lang="en"><span>A repost.</span></div></article>
  </body></html>`);
  // x-ad-badge-false-read: the same words where they are ordinary content are no badge (labels.sponsored is worded as a fact).
  assert.equal(byId("x:17")!.labels, undefined, "the author's display name in the link to the profile");
  assert.equal(byId("x:18")!.labels, undefined, "a poll option");
  assert.equal(byId("x:19")!.labels, undefined, "a button");
  assert.equal(byId("x:20")!.labels, undefined, "inside a link card");
  assert.equal(byId("x:24")!.labels, undefined, "the name, where a testid says which element it is");
  assert.equal(byId("x:25")!.labels, undefined, "a link that leaves X");
  assert.equal(byId("x:26")!.labels, undefined, "the name of the account that reposted");
  assert.deepEqual(byId("x:11")!.labels, { sponsored: true, sponsoredLabel: "Ad" });
  assert.deepEqual(byId("x:12")!.labels, { sponsored: true, sponsoredLabel: "Anzeige" });
  assert.equal(byId("x:13")!.labels, undefined, "a post whose text is the word is not an ad");
  assert.equal(byId("x:13")!.text, "Ad");
  assert.equal(byId("x:14")!.labels, undefined, "the markup with a timestamp is not guessed at");
  assert.equal(byId("x:15")!.labels, undefined, "a longer text or a span with children is no badge");
  assert.equal(byId("x:16")!.labels, undefined, "a badge inside a quoted post says nothing about this post");
});

test("late media without testids: a video that has no address yet is waited for, and the post follows once it has one", (t) => {
  const { document, items } = page(t, `<html><body>
    <article><a href="/clip_maker/status/21">Sep 23</a><div lang="en">Clip on its way</div><video id="late"></video></article>
    <article><a href="/jane_bakes/status/22">Sep 23</a><div lang="en">Just words</div></article>
  </body></html>`);
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:22"], "a post without media is not held back");
  t.mock.timers.tick(250);
  assert.equal(items.length, 1, "still waiting");
  t.mock.timers.tick(50);
  document.querySelector("#late")!.setAttribute("src", "blob:https://x.com/late"); // 300 ms after the post appeared
  t.mock.timers.tick(100);
  assert.equal(items.length, 1, "seen at the next look, not before");
  t.mock.timers.tick(100);
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:22", "x:21"], "emitted AFTER the wait");
  assert.deepEqual(items[1]!.item.media, [{ type: "video", url: "blob:https://x.com/late", posterUrl: undefined }]);
  t.mock.timers.tick(5_000);
  assert.equal(items.length, 2, "once");
});

test("late media without testids: a video that never gets an address holds the post back for 2.5 s at most", (t) => {
  const { items } = page(t, `<html><body>
    <article><a href="/clip_maker/status/31">Sep 23</a><div lang="en">Clip that never loads</div><video></video></article>
    <article><a href="/photo_pal/status/32">Sep 23</a><div lang="en">Picture that never loads</div><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></article>
  </body></html>`);
  assert.equal(items.length, 0);
  t.mock.timers.tick(2_250);
  assert.equal(items.length, 0, "still inside the wait");
  t.mock.timers.tick(250);
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:31", "x:32"], "emitted with what is there");
  assert.deepEqual(items[0]!.item.media, [{ type: "video", url: "", posterUrl: undefined }], "the player is still reported: one video, address unknown");
  assert.deepEqual(items[1]!.item.media, [], "a placeholder is no picture of the post");
  t.mock.timers.tick(5_000);
  assert.equal(items.length, 2);
});

test("logged-out markup as measured live: the article itself sits in a role=link wrapper and is still read", (t) => {
  const { items, byId } = page(
    t,
    `<ul><li><div role="link"><article id="wrapped"><div><a href="/nasa_like/status/3001"><span>21h</span></a>
      <div lang="en">Seven images in view.</div><img src="https://pbs.twimg.com/media/AAA?format=jpg">
      <div role="link"><a href="/other/status/9">Sep 1</a><div lang="en">Quoted words</div></div></div></article></div></li></ul>`,
  );
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:3001"]);
  const post = byId("x:3001")!;
  assert.equal(post.text, "Seven images in view.", "the wrapper around the article is not a quote box; the box inside is");
  assert.equal(post.author.handle, "nasa_like");
  assert.equal(post.media.filter((m) => m.type === "image").length, 1);
});

// ── Round 2, task 1: the post's own text block carries data-fedo-part ────────────────────────────────

test("text block mark, with testids: the first tweetText carries the item's id, the quoted one does not", (t) => {
  const { document, byId } = page(t, cells);
  const article = document.querySelector("#cell-in")!;
  const [own, quoted] = Array.from(article.querySelectorAll('[data-testid="tweetText"]'));
  assert.equal(own!.getAttribute(DOM_MARKS.part), "x:5001");
  assert.equal(quoted!.hasAttribute(DOM_MARKS.part), false);
  assert.equal(article.querySelectorAll(`[${DOM_MARKS.part}]`).length, 1, "one marked block per post");
  assert.equal(byId("x:5001")!.text, "The ferry is back from Monday");
  assert.equal(byId("x:5001")!.quotedText, "Timetable changes on Monday.");
  assert.equal(byId("x:5001")!.author.displayName, "Harbour News");
  assert.deepEqual(byId("x:5001")!.media, [{ type: "image", url: "https://pbs.twimg.com/media/AAA?format=jpg&name=small", altText: "The ferry at the pier" }]);
});

test("text block mark, with testids: a post that only quotes marks nothing (its first tweetText is the quoted one)", (t) => {
  const { document, items } = page(t, `<html><body><article data-testid="tweet">
    <a href="/quoter/status/61"><time datetime="2026-12-01"></time></a>
    <div role="link"><div data-testid="tweetText">Only the quoted words <a href="https://t.co/quoted">example.org/x</a></div></div>
  </article></body></html>`);
  assert.equal(items.length, 1);
  assert.deepEqual(partsOf(document), []);
  // x-quote-only-post-text: the quoted words are not the author's, on the testid path either.
  const { item } = items[0]!;
  assert.equal(item.text, "", "no words of its own");
  assert.equal(item.quotedText, "Only the quoted words example.org/x");
  assert.equal(item.links, undefined, "the quoted post's link is not this post's");
  assert.deepEqual(item.hashtags, []);
});

test("media with testids: only the post's own photo, wrapped in X's <a role=link>; photos and videos of the quoted post are not its media", (t) => {
  const { items } = page(t, `<html><body><article data-testid="tweet">
    <a role="link" href="/u/status/1"><time datetime="2026-12-01"></time></a>
    <a role="link" href="/u/status/1/photo/1"><div data-testid="tweetPhoto"><img alt="own" src="https://pbs.twimg.com/media/OWN?format=jpg"></div></a>
    <div role="link" tabindex="0">
      <div data-testid="tweetText">THEY are LYING to you <a href="https://t.co/q">example.org/x</a></div>
      <div data-testid="tweetPhoto"><img alt="quoted" src="https://pbs.twimg.com/media/QUOTED?format=jpg"></div>
      <div data-testid="videoPlayer"><video src="blob:https://x.com/quoted" poster="https://pbs.twimg.com/q.jpg"></video></div>
    </div>
  </article></body></html>`);
  assert.equal(items.length, 1);
  const { item } = items[0]!;
  assert.deepEqual(item.media, [{ type: "image", url: "https://pbs.twimg.com/media/OWN?format=jpg", altText: "own" }]);
  assert.equal(item.text, "");
  assert.equal(item.quotedText, "THEY are LYING to you example.org/x");
  assert.equal(item.links, undefined);
});

test("media with testids: a post whose only media is in the quoted post is not held back to wait for media of its own", (t) => {
  const { items } = page(t, `<html><body><article data-testid="tweet">
    <a role="link" href="/u/status/2"><time datetime="2026-12-01"></time></a>
    <div data-testid="tweetText">Look at this.</div>
    <div role="link" tabindex="0"><div data-testid="tweetText">A clip.</div><div data-testid="videoPlayer"><video src="blob:https://x.com/q"></video></div></div>
  </article></body></html>`);
  assert.deepEqual(items.map((entry) => [entry.item.id, entry.item.media]), [["x:2", []]], "emitted at once, without media");
});

// x-ownpart-anchor-role-link: logged-in X (react-native-web) gives its anchors role="link". An anchor is never a quote box.
test("an <a role=link> is not a quote box: its status link is the post's permalink, and a label inside it is read", (t) => {
  const { items, byId } = page(t, `<html><body>
    <article data-testid="tweet"><a role="link" href="/shop/status/9/photo/1"><div><img src="https://pbs.twimg.com/media/SHOP?format=jpg"></div></a><div><span>Ad</span></div>
      <div data-testid="tweetText">Try the new oven.</div></article>
    <article data-testid="tweet"><a role="link" href="/maker/status/10"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">A harbour at dawn.</div><a role="link" href="/i/help/ai"><span>Made with AI</span></a></article>
    <article data-testid="tweet"><a role="link" href="/quoter/status/11"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">Look.</div><div role="link"><a role="link" href="/other/status/12">Dec 1</a><div data-testid="tweetText">Quoted.</div><a role="link" href="/i/help/ai"><span>Made with AI</span></a></div></article>
    <article><div role="link"><a role="link" href="/other/status/13">Dec 1</a><div lang="en">Quoted only.</div></div></article>
  </body></html>`);
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:9", "x:10", "x:11"], "the status link inside a div[role=link] quote box still makes no post");
  assert.deepEqual(byId("x:9")!.labels, { sponsored: true, sponsoredLabel: "Ad" }, "a promoted post without <time> is read, and its badge with it");
  assert.equal(byId("x:9")!.author.handle, "shop");
  assert.deepEqual(byId("x:10")!.labels, { aiLabelText: "Made with AI" }, "a label that is a link on X");
  assert.equal(byId("x:11")!.labels, undefined, "the quoted post's label stays the quoted post's");
  assert.equal(byId("x:11")!.quotedText, "Quoted.");
});

// quoted-video-owned-by-outer-post: a clip inside a quoted post is not the quoting post's video.
test("a video inside a quoted post has no owner, on the record path and on the DOM path; the post's own video keeps it", (t) => {
  const quoting = (id: string) => `<article data-testid="tweet" id="p${id}"><a role="link" href="/quoter/status/${id}"><time datetime="2026-12-01"></time></a>
    <div data-testid="tweetText">Look at this.</div>
    <div role="link" tabindex="0"><div data-testid="tweetText">A clip.</div><video class="quoted" src="blob:https://x.com/q${id}"></video></div></article>`;
  const { document, byId } = page(t, `<html><body>${quoting("7005")}${quoting("7006")}
    <article data-testid="tweet" id="p7007"><a role="link" href="/clipper/status/7007"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">My clip.</div><div data-testid="videoPlayer"><video class="own" src="blob:https://x.com/own"></video></div>
      <div role="link" tabindex="0"><div data-testid="tweetText">Another clip.</div><video class="quoted" src="blob:https://x.com/q7007"></video></div></article>
  </body></html>`, { tweets: [tweet("7005", "quoter", "Look at this.")], sink: { onFrames() {} } });
  const video = (selector: string) => document.querySelector<HTMLVideoElement>(selector)!;
  assert.deepEqual(byId("x:7005")!.media, [], "record path");
  assert.deepEqual(byId("x:7006")!.media, [], "DOM path: the quoted clip is not this post's media");
  for (const id of ["7005", "7006", "7007"]) {
    assert.equal(videoItemIdOf(video(`#p${id} .quoted`)), undefined, `x:${id}: its sound is not the quoting post's speech`);
    assert.equal(videoAttachmentOf(video(`#p${id} .quoted`)), undefined, `x:${id}: nor are its frames`);
  }
  assert.equal(videoItemIdOf(video("#p7007 .own")), "x:7007");
  assert.deepEqual(byId("x:7007")!.media, [{ type: "video", url: "blob:https://x.com/own", posterUrl: undefined }]);
  assert.deepEqual(videoAttachmentOf(video("#p7007 .own")), { itemId: "x:7007", mediaIndex: 0 }, "the only OWN player, although the article holds two");
});

test("a video inside a quoted post has no owner either when the sink wants no frames", (t) => {
  const { document } = page(t, `<html><body><article data-testid="tweet"><a role="link" href="/quoter/status/7008"><time datetime="2026-12-01"></time></a>
    <div data-testid="tweetText">Look at this.</div><video id="own"></video>
    <div role="link" tabindex="0"><div data-testid="tweetText">A clip.</div><video id="quoted"></video></div></article></body></html>`);
  assert.equal(videoItemIdOf(document.querySelector<HTMLVideoElement>("#quoted")!), undefined);
  assert.equal(videoItemIdOf(document.querySelector<HTMLVideoElement>("#own")!), "x:7008");
});

test("text block mark, without testids: the own [lang] block is marked, also inside the role=link wrapper; a post that only quotes marks nothing", (t) => {
  const { document, items } = page(t, cells + `<ul><li><div role="link"><article id="quote-only">
    <a href="/quoter/status/62"><span>2h</span></a>
    <div role="link"><a href="/other/status/9">Sep 1</a><div lang="en">Quoted words only</div></div>
  </article></div></li>
  <li><div role="link"><article id="both">
    <a href="/both/status/63"><span>3h</span></a>
    <div role="link"><a href="/other/status/9">Sep 1</a><div lang="en" id="q">Quoted first</div></div>
    <div lang="en" id="own">Own words after the quote</div>
  </article></div></li></ul>`);
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:5001", "x:5002", "x:62", "x:63"]);
  assert.equal(document.querySelector("#cell-out [lang]")!.getAttribute(DOM_MARKS.part), "x:5002");
  assert.equal(document.querySelectorAll("#cell-out [data-fedo-part]").length, 1);
  assert.equal(document.querySelectorAll("#quote-only [data-fedo-part]").length, 0, "no own text: nothing to paint in");
  assert.equal(items[2]!.item.text, "");
  assert.equal(document.querySelector("#own")!.getAttribute(DOM_MARKS.part), "x:63");
  assert.equal(document.querySelector("#q")!.hasAttribute(DOM_MARKS.part), false);
});

test("text block mark, logged-out fixture: one block per post, and an article that is no post is not touched", (t) => {
  const { document } = page(t, loggedOut);
  assert.deepEqual(partsOf(document).map((el) => [el.getAttribute(DOM_MARKS.part), el.localName, el.parentElement!.id]), [
    ["x:2001", "div", "plain"], ["x:2002", "div", "link"], ["x:2003", "div", "video"], ["x:2005", "div", "photo"],
  ]);
  assert.equal(document.querySelectorAll("#suggestion [data-fedo-part], #suggestion[data-fedo-id]").length, 0);
});

test("text block mark, record path: the block is marked too, and the item is still the one from the record", (t) => {
  const raw = tweet("5001", "harbour_news", "The ferry is back from Monday, says https://example.org/ferry-timetable-in-full");
  const { document, items, byId } = page(t, cells, { tweets: [raw] });
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:5001", "x:5002"]);
  const block = document.querySelector('#cell-in [data-testid="tweetText"]')!;
  assert.equal(block.getAttribute(DOM_MARKS.part), "x:5001");
  assert.equal(document.querySelectorAll("#cell-in [data-fedo-part]").length, 1);
  const expected = mapTweetResult(raw)!.item;
  assert.deepEqual({ ...byId("x:5001")!, scrapedAt: 0 }, { ...expected, scrapedAt: 0 });
  assert.equal(byId("x:5001")!.text, raw.legacy.full_text, "the record's text, not the rendered one");
  assert.equal(byId("x:5001")!.labels, undefined);
});

test("text block mark: a second and third look at the same article do not write the attribute again", (t) => {
  const writes: string[][] = [];
  const { document, items } = page(t, `<html><body><article data-testid="tweet">
    <a href="/slow_photo/status/71"><time datetime="2026-12-01"></time></a>
    <div data-testid="tweetText">The picture is still loading.</div>
    <div data-testid="tweetPhoto"></div>
  </article></body></html>`, {
    before(document) {
      const block = document.querySelector<HTMLElement>('[data-testid="tweetText"]')!;
      const write = block.setAttribute.bind(block);
      block.setAttribute = (name: string, value: string) => {
        writes.push([name, value]);
        write(name, value);
      };
    },
  });
  assert.equal(items.length, 0, "held back while the photo box is empty");
  t.mock.timers.tick(1_000); // four more looks
  assert.deepEqual(writes, [[DOM_MARKS.part, "x:71"]]);
  t.mock.timers.tick(2_000);
  assert.equal(items.length, 1);
  assert.deepEqual(writes, [[DOM_MARKS.part, "x:71"]], "written once");
  assert.equal(document.querySelector('[data-testid="tweetText"]')!.getAttribute(DOM_MARKS.part), "x:71");
});

/** The picture watcher with fakes: nothing is fetched from anywhere. */
function pictureRig() {
  const fetched: string[] = [];
  const watcher = createPictureWatcher(
    { onItem() {}, onPicture() {}, wantsPicture: () => true },
    {
      async fetchBlob(url) {
        fetched.push(url);
        return new Blob(["picture"], { type: "image/jpeg" });
      },
      toJpeg: async () => "data:image/jpeg;base64,AAAA",
      inView: (_el, cb) => (cb(), () => {}),
      now: () => 0,
      later: () => () => {},
    },
  );
  return { watcher, fetched };
}

/** The test DOM has no layout: every picture gets the size a browser would report. */
function sized(document: Document, width: number, height: number) {
  for (const img of document.querySelectorAll("img")) {
    Object.assign(img, { getBoundingClientRect: () => ({ width, height }) });
  }
}

test("an emoji picture inside the marked text block is never a candidate and never gets a media mark", async (t) => {
  const { document, items } = page(t, cells);
  sized(document, 600, 400); // even at the size of a photo
  const { watcher, fetched } = pictureRig();
  for (const { item, anchor } of items) watcher.watch(item, anchor);
  await new Promise((resolve) => setImmediate(resolve));
  const emoji = document.querySelector<HTMLImageElement>(`#cell-in [${DOM_MARKS.part}] img`)!;
  assert.match(emoji.getAttribute("src")!, /emoji/);
  assert.equal(emoji.hasAttribute(DOM_MARKS.media), false);
  assert.deepEqual(fetched, ["https://pbs.twimg.com/media/AAA?format=jpg&name=small", "https://pbs.twimg.com/media/BBB?format=jpg&name=small"]);
  assert.deepEqual(
    Array.from(document.querySelectorAll(`[${DOM_MARKS.media}]`), (el) => el.getAttribute(DOM_MARKS.media)),
    ["x:5001#0", "x:5002#0"],
    "the two photos, not the emoji and not the avatar",
  );
});

// ── Round 2, task 2: X's own AI label read from the page ─────────────────────────────────────────────

test("AI label in the page: an exact leaf label outside the text becomes labels.aiLabelText (words, not a platform fact)", (t) => {
  const debugLines: unknown[][] = [];
  t.mock.method(console, "debug", (...args: unknown[]) => void debugLines.push(args));
  const { byId } = page(t, `<html><body>
    <article data-testid="tweet"><a href="/maker/status/81"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">A harbour at dawn.</div><div><span data-testid="ai-note">Made with AI</span></div></article>
    <article data-testid="tweet"><a href="/writer/status/82"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">This was <span>Made with AI</span></div></article>
    <article data-testid="tweet"><a href="/quoter/status/83"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">Look at this.</div><div role="link"><div data-testid="tweetText">A picture.</div><span>Made with AI</span></div></article>
    <ul><li><div role="link"><span>Made with AI</span><article><a href="/wrapped/status/84"><span>2h</span></a><div lang="en">A wrapped post.</div></article></div></li></ul>
    <article><a href="/zeichner/status/85"><span>3h</span></a><div lang="de">Ein Hafen im Nebel.</div><span>✦ Mit KI erstellt</span></article>
    <article><a href="/wordy/status/86"><span>3h</span></a><div lang="en">Tools.</div><span>Made with AI tools daily</span><span><b>Made with AI</b></span></article>
    <article data-testid="tweet"><a href="/asker/status/87"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">Which one is it?</div><div role="radiogroup"><div role="radio"><span>AI-generated</span></div><div role="radio"><span>Real</span></div></div></article>
    <article data-testid="tweet"><a href="/linker/status/88"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">Read this.</div><a href="https://example.org/x"><span>AI-generated</span></a></article>
    <article data-testid="tweet"><a href="/carder/status/89"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">Read that.</div><div data-testid="card.wrapper"><div><span>AI-generated</span></div></div></article>
    <article data-testid="tweet"><a href="/presser/status/90"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">A button.</div><button><span>Made with AI</span></button><a href="https://t.co/abc">Made with AI</a></article>
    <article data-testid="tweet"><div data-testid="User-Name"><span>Made with AI</span></div><a href="/named/status/91"><time datetime="2026-12-01"></time></a>
      <div data-testid="tweetText">My name says it.</div></article>
    <article><a href="/Made_Up"><span>AI-generated</span></a><a href="/made_up/status/92"><span>4h</span></a><div lang="en">My name says it too.</div></article>
    <article><a href="/brand/status/93">link</a><span>Ad</span><div lang="en">Try the new brush.</div><a href="/i/help/ai-label"><span>KI-generiert</span></a></article>
    <ul role="list"><li role="listitem"><article><a href="/listed/status/94"><span>5h</span></a><div lang="en">A post in a list.</div><span>Hecho con IA</span></article></li></ul>
    <article data-testid="tweet"><div data-testid="socialContext"><a href="/mwai"><span>Made with AI</span></a><span> reposted</span></div>
      <a href="/painter/status/98"><time datetime="2026-12-01"></time></a><div data-testid="tweetText">A harbour.</div><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/H?format=jpg"></div></article>
    <article data-testid="tweet"><a role="link" href="/mwai"><span>Made with AI</span></a><span> replied</span>
      <a role="link" href="/painter/status/99"><time datetime="2026-12-01"></time></a><div data-testid="tweetText">A harbour.</div></article>
  </body></html>`);
  // x-ai-label-reposter-name: an account's name is not a label, whoever's account it is.
  assert.equal(byId("x:98")!.labels, undefined, "the reposter's display name in the 'X reposted' line");
  assert.equal(byId("x:99")!.labels, undefined, "any link to a bare profile is a name, also X's <a role=link>");
  assert.deepEqual(byId("x:81")!.labels, { aiLabelText: "Made with AI" }, "the words, and NO aiGenerated");
  assert.equal(byId("x:82")!.labels, undefined, "the same words inside the post text");
  assert.equal(byId("x:83")!.labels, undefined, "inside the quoted post");
  assert.equal(byId("x:84")!.labels, undefined, "in the wrapper around the article, outside the post");
  assert.deepEqual(byId("x:85")!.labels, { aiLabelText: "Mit KI erstellt" }, "one leading symbol is dropped");
  assert.equal(byId("x:86")!.labels, undefined, "a longer text or a span with children is no label");
  assert.equal(byId("x:87")!.labels, undefined, "a poll option");
  assert.equal(byId("x:88")!.labels, undefined, "the title of a link card that leaves X");
  assert.equal(byId("x:89")!.labels, undefined, "inside a card");
  assert.equal(byId("x:90")!.labels, undefined, "a button, a shortened link");
  assert.equal(byId("x:91")!.labels, undefined, "the author's name");
  assert.equal(byId("x:92")!.labels, undefined, "without testids the name is the link to the author's profile");
  assert.deepEqual(byId("x:93")!.labels, { sponsored: true, sponsoredLabel: "Ad", aiLabelText: "KI-generiert" }, "merged with the ad badge; a relative link is X's own");
  assert.deepEqual(byId("x:94")!.labels, { aiLabelText: "Hecho con IA" }, "a list AROUND the post does not make the label a list item");

  const lines = debugLines.filter((args) => args.includes("X AI label")).map((args) => args.slice(args.indexOf("X AI label") + 1));
  assert.deepEqual(lines.map((line) => line[0]), ["81", "85", "93", "94"], "one line per post with a label");
  assert.deepEqual(lines[0], ["81", "Made with AI", "span[ai-note] in div[]", "said"]);
});

test("AI label, record path: the words are merged into a COPY of the record's labels; X's own flag wins over the words", (t) => {
  const withFlag = tweet("95", "maker", "A harbour at dawn.", { made_with_ai: true });
  const withNote = tweet("96", "noted", "A harbour at dusk.", { birdwatch_pivot: { subtitle: { text: "The picture is from 2019." } } });
  const plain = tweet("97", "plain", "A harbour at noon.");
  const stored = [withFlag, withNote, plain].map((raw) => JSON.stringify(raw));
  const label = "<div><span>Made with AI</span></div>";
  const post = (handle: string, id: string) => `<article data-testid="tweet"><a href="/${handle}/status/${id}"><time datetime="2026-12-01"></time></a>
    <div data-testid="tweetText">A harbour.</div>${label}</article>`;
  const { byId } = page(t, `<html><body>${post("maker", "95")}${post("noted", "96")}${post("plain", "97")}</body></html>`, { tweets: [withFlag, withNote, plain] });
  assert.deepEqual(byId("x:95")!.labels, { aiGenerated: true }, "the flag in X's data is the fact; the words are not added");
  assert.deepEqual(byId("x:96")!.labels, { note: "The picture is from 2019.", aiLabelText: "Made with AI" });
  assert.deepEqual(byId("x:97")!.labels, { aiLabelText: "Made with AI" });
  assert.equal(byId("x:97")!.text, "A harbour at noon.", "still the record's item");
  assert.deepEqual([withFlag, withNote, plain].map((raw) => JSON.stringify(raw)), stored, "what came over the bridge is not changed");
});

// ── Round 2, task 5: the scraper never changes how a post looks ──────────────────────────────────────

const SCRAPER_MARKS: string[] = [DOM_MARKS.id, DOM_MARKS.part, DOM_MARKS.media, DOM_MARKS.root];

/** What the page looks like to its own layout: the markup, the number of elements, every class and style. */
function shape(body: Element) {
  const elements = Array.from(body.querySelectorAll("*"));
  return { html: body.outerHTML, count: elements.length, looks: elements.map((el) => [el.getAttribute("class"), el.getAttribute("style")]) };
}

for (const [name, html, tweets, expected] of [
  ["both cell shapes, read from the page", cells, [], ["x:5001", "x:5002"]],
  ["both cell shapes, one with a record", cells, [tweet("5001", "harbour_news", "The ferry is back from Monday")], ["x:5001", "x:5002"]],
  ["a post with a photo and three players", loggedIn, [], ["x:42"]],
  ["the logged-out fixture", loggedOut, [], ["x:2001", "x:2002", "x:2003", "x:2005"]],
] as const) {
  test(`the scraper writes nothing into X's page except its four data attributes: ${name}`, async (t) => {
    const untouched = parseHTML(html).document;
    const before = shape(untouched.body);
    const { document, items } = page(t, html, { tweets: [...tweets] });
    t.mock.timers.tick(3_000); // every post is out, also one that waited for its media
    assert.deepEqual(items.map((entry) => entry.item.id), expected);
    // The picture watcher marks the pictures it matched: it belongs to the scraper too.
    sized(document, 600, 400);
    const { watcher } = pictureRig();
    for (const { item, anchor } of items) watcher.watch(item, anchor);
    await new Promise((resolve) => setImmediate(resolve));

    const written = new Set(Array.from(document.querySelectorAll("*")).flatMap((el) => el.getAttributeNames().filter((attribute) => attribute.startsWith("data-fedo-"))));
    assert.ok(written.has(DOM_MARKS.id) && written.has(DOM_MARKS.part), "the marks are there");
    assert.deepEqual([...written].filter((attribute) => !SCRAPER_MARKS.includes(attribute)), []);
    assert.notEqual(document.body.outerHTML, before.html);

    const copy = document.body.cloneNode(true) as HTMLElement;
    for (const el of [copy, ...copy.querySelectorAll("*")]) for (const attribute of SCRAPER_MARKS) el.removeAttribute(attribute);
    const after = shape(copy);
    assert.equal(after.html, before.html, "byte-identical once the four attributes are taken off");
    assert.equal(after.count, before.count);
    assert.deepEqual(after.looks, before.looks, "no class and no style that was not there");
    assert.equal(document.body.querySelectorAll("*").length, before.count, "no element was added to the page");
    assert.equal(document.documentElement.querySelectorAll("*").length, untouched.documentElement.querySelectorAll("*").length, "and none beside <body>");
  });
}

test("text block mark: when the same article shows another post at the next look, the block carries the new id", (t) => {
  const { document, items } = page(t, `<html><body><article data-testid="tweet">
    <a id="permalink" href="/first/status/72"><time datetime="2026-12-01"></time></a>
    <div data-testid="tweetText">A row that X fills again.</div>
    <div data-testid="tweetPhoto"></div>
  </article></body></html>`);
  const block = document.querySelector('[data-testid="tweetText"]')!;
  assert.equal(block.getAttribute(DOM_MARKS.part), "x:72");
  document.querySelector("#permalink")!.setAttribute("href", "/second/status/73");
  t.mock.timers.tick(250);
  assert.equal(block.getAttribute(DOM_MARKS.part), "x:73", "overwritten, never two ids on one block");
  t.mock.timers.tick(2_500);
  assert.deepEqual(items.map((entry) => entry.item.id), ["x:73"]);
});
