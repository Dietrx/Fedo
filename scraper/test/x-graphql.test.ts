import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collectTweetResults, mapTweetResult, parseCreatedAt, type TweetResultRaw } from "../platforms/x-graphql";

/** A raw post with keys the mapper's type does not know: what X really sends is not known either. */
const rawPost = (post: object) => post as TweetResultRaw;

const timeline = JSON.parse(readFileSync(new URL("./fixtures/x-graphql-timeline.json", import.meta.url), "utf8"));

// FIRST in this file on purpose: the two probe lines are printed once per session (module state), so this test has to
// be the first that maps a post.
test("probe lines: the note pivot's title once per session, and the NAMES of keys that could be X's AI label, each once", (t) => {
  const lines: unknown[][] = [];
  t.mock.method(console, "debug", (...args: unknown[]) => void lines.push(args.slice(2)));
  const [first, second, third, flagged, stringly] = collectTweetResults(timeline);

  assert.ok(mapTweetResult(first!)!.item.labels?.note, "a post with a birdwatch_pivot still fills labels.note");
  assert.deepEqual(lines, [["X note pivot", "Readers added context they thought people might want to know"]]);
  mapTweetResult(first!);
  mapTweetResult(second!);
  mapTweetResult(third!);
  assert.equal(lines.length, 1, "the pivot once; posts without such a key print nothing");

  mapTweetResult(flagged!);
  assert.deepEqual(lines[1], ["X raw AI keys", ["made_with_ai"]]);
  mapTweetResult(stringly!);
  assert.deepEqual(lines[2], ["X raw AI keys", ["media.ai_generated"]], "only a name that was not printed yet");
  mapTweetResult(flagged!);
  mapTweetResult(stringly!);
  assert.equal(lines.length, 3);

  const secret = "do-not-print-this-value";
  mapTweetResult(rawPost({
    __typename: "Tweet", rest_id: "60", grok_analysis_button: secret, ai_trends: { text: secret }, repair_shop: secret, mail: secret,
    legacy: { full_text: `Secret text ${secret}`, is_synthetic: secret, disclosure_type: secret, extended_entities: { media: [{ made_with_grok: secret }, { made_with_grok: secret }] } },
  }));
  assert.deepEqual(lines[3], ["X raw AI keys", ["grok_analysis_button", "ai_trends", "legacy.is_synthetic", "legacy.disclosure_type", "media.made_with_grok"]]);
  assert.ok(!JSON.stringify(lines).includes(secret), "names only: never a value, never text of a post");
  assert.equal(lines.length, 4);
});

test("collectTweetResults finds every top-level tweet in a timeline response", () => {
  const results = collectTweetResults(timeline);
  assert.equal(results.length, 5);
});

test("long post: note_tweet text, expanded links, structured hashtags, alt text, counts, community note", () => {
  const [first] = collectTweetResults(timeline);
  const mapped = mapTweetResult(first!, 5);
  assert.ok(mapped);
  const { item, extras } = mapped;
  assert.equal(item.id, "x:1001");
  assert.equal(item.url, "https://x.com/jane_bakes/status/1001");
  assert.equal(item.author.handle, "jane_bakes");
  assert.equal(item.author.displayName, "Jane");
  assert.equal(item.author.verified, true);
  assert.ok(item.text.startsWith("Finally nailed the sourdough"));
  assert.ok(item.text.includes("https://example.org/sourdough-notes"), "t.co link expanded");
  assert.ok(!item.text.includes("t.co"), "no t.co left");
  assert.ok(!item.text.includes("…"), "full note text, not the truncated legacy text");
  assert.deepEqual(item.hashtags, ["sourdough", "baking"]);
  assert.equal(item.media.length, 1);
  assert.equal(item.media[0]!.altText, "A round loaf with a deep ear on a wooden board");
  assert.equal(item.createdAt, "2026-09-21T10:00:00.000Z");
  assert.equal(item.scrapedAt, 5);
  assert.equal(item.isRepost, undefined);
  assert.equal(extras.counts.views, 123456);
  assert.equal(extras.counts.likes, 10);
  assert.equal(extras.language, "en");
  assert.ok(extras.communityNote?.includes("personal blog"));
  assert.deepEqual(item.labels, { note: "The linked write-up is a personal blog, not a peer-reviewed source." });
  assert.deepEqual(extras.links, ["https://example.org/sourdough-notes"]);
});

test("repost: keyed on the ORIGINAL id, original author, best mp4 variant, verified via `verification`", () => {
  const [, second] = collectTweetResults(timeline);
  const mapped = mapTweetResult(second!);
  assert.ok(mapped);
  assert.equal(mapped.item.id, "x:1000");
  assert.equal(mapped.item.isRepost, true);
  assert.equal(mapped.item.author.handle, "growth_guru");
  assert.equal(mapped.item.author.verified, true);
  assert.equal(mapped.item.text, "Seven tips for better focus");
  assert.equal(mapped.item.media[0]!.type, "video");
  assert.equal(mapped.item.media[0]!.url, "https://video.twimg.com/ext_tw_video/1000/pu/vid/720x1280/high.mp4");
  assert.match(mapped.item.media[0]!.posterUrl!, /poster\.jpg$/);
});

test("quote inside TweetWithVisibilityResults: quotedText filled, quote link removed, HTML entities decoded", () => {
  const [, , third] = collectTweetResults(timeline);
  const mapped = mapTweetResult(third!);
  assert.ok(mapped);
  assert.equal(mapped.item.id, "x:1003");
  assert.equal(mapped.item.text, "Interesting take on cold proofing & scoring 👇");
  assert.equal(mapped.item.quotedText, "Cold proof overnight, then score deep. That's the whole secret.");
  assert.deepEqual(mapped.extras.links, []);
});

test("unknown shapes map to null, legacy timestamps parse", () => {
  assert.equal(mapTweetResult({}), null);
  assert.equal(mapTweetResult({ rest_id: "1" }), null);
  assert.equal(parseCreatedAt("Wed Oct 10 20:19:24 +0000 2018"), "2018-10-10T20:19:24.000Z");
  assert.equal(parseCreatedAt("nonsense"), undefined);
});

test("X carries a timeline item's promoted marker into the tweet, including visibility wrappers", () => {
  const tweet = { __typename: "Tweet", rest_id: "42", legacy: { full_text: "Example bake sale" } };
  const promoted = {
    itemContent: {
      promotedMetadata: { advertiser_results: { result: { rest_id: "73" } } },
      tweet_results: { result: { __typename: "TweetWithVisibilityResults", tweet } },
    },
  };
  const results = collectTweetResults([promoted, { tweet_results: { result: tweet } }]);
  assert.equal(results.length, 2);
  assert.equal(mapTweetResult(results[0]!)?.item.labels?.sponsored, true);
  assert.equal(mapTweetResult(results[1]!)?.item.labels, undefined);
});

test("links: item.links carries where each link leads and what the reader sees; quote and media links are left out", () => {
  const [first, second, third] = collectTweetResults(timeline);
  assert.deepEqual(mapTweetResult(first!)!.item.links, [
    { url: "https://example.org/sourdough-notes", display: "example.org/sourdough-notes", from: "text" },
  ]);
  assert.equal(mapTweetResult(second!)!.item.links, undefined, "no links: the field is left out");
  const quote = mapTweetResult(third!)!;
  assert.equal(quote.item.links, undefined, "the link to the quoted post is not a link the post carries");
  assert.deepEqual(quote.extras.links, []);
});

test("links: unique by address, eight at most, the shortened address when X gives no expanded one", () => {
  const urls = [
    { url: "https://t.co/a", expanded_url: "https://example.org/a", display_url: "example.org/a" },
    { url: "https://t.co/a2", expanded_url: "https://example.org/a", display_url: "example.org/a" },
    { url: "https://t.co/short" },
    { url: "https://t.co/pic", expanded_url: "https://x.com/example/status/50/photo/1", display_url: "pic.x.com/pic" },
    ...Array.from({ length: 9 }, (_, i) => ({ url: `https://t.co/n${i}`, expanded_url: `https://example.net/${i}`, display_url: `example.net/${i}` })),
  ];
  const mapped = mapTweetResult({
    __typename: "Tweet", rest_id: "50",
    legacy: { full_text: "Many links", entities: { urls, media: [{ url: "https://t.co/pic" }] } },
  })!;
  const links = mapped.item.links!;
  assert.equal(links.length, 8);
  assert.deepEqual(links.slice(0, 3), [
    { url: "https://example.org/a", display: "example.org/a", from: "text" },
    { url: "https://t.co/short", from: "text" },
    { url: "https://example.net/0", display: "example.net/0", from: "text" },
  ]);
  assert.ok(links.every((link) => !link.url.includes("/photo/")), "the link that stands for the media is not among them");
  assert.equal(mapTweetResult({ __typename: "Tweet", rest_id: "51", legacy: { full_text: "Promoted", entities: { urls } }, promoted: true })!.item.labels?.sponsoredLabel, undefined);
});

test("X's own AI flag: only the boolean true under one of the guessed names sets labels.aiGenerated", () => {
  const [, , , flagged, stringly] = collectTweetResults(timeline);
  const made = mapTweetResult(flagged!)!;
  assert.equal(made.item.id, "x:1004");
  assert.deepEqual(made.item.labels, { aiGenerated: true });
  assert.equal(made.item.text, "A harbour at dawn, drawn for the calendar.");
  const not = mapTweetResult(stringly!)!;
  assert.equal(not.item.id, "x:1005");
  assert.equal(not.item.labels, undefined, 'the string "true" and a media key with another value are no flag');

  const base = { __typename: "Tweet", rest_id: "70", legacy: { full_text: "A picture" } };
  const map = (extra: object, legacy: object = {}) =>
    mapTweetResult(rawPost({ ...base, ...extra, legacy: { ...base.legacy, ...legacy } }))!.item.labels;
  assert.deepEqual(map({ is_ai_generated: true }), { aiGenerated: true });
  assert.deepEqual(map({ ai_generated: true }), { aiGenerated: true });
  assert.deepEqual(map({}, { made_with_ai: true }), { aiGenerated: true });
  assert.deepEqual(map({}, { extended_entities: { media: [{ type: "photo" }, { type: "photo", ai_generated: true }] } }), { aiGenerated: true }, "any media entry marks the post");
  assert.deepEqual(map({}, { extended_entities: { media: [{ type: "photo", made_with_ai: true }] } }), { aiGenerated: true });
  assert.deepEqual(map({ promoted: true, made_with_ai: true, birdwatch_pivot: { subtitle: { text: "A note." } } }), { sponsored: true, note: "A note.", aiGenerated: true });
  for (const value of [1, "true", "yes", {}, null, false]) assert.equal(map({ made_with_ai: value, ai_generated: value }), undefined, JSON.stringify(value));
  assert.equal(map({ source: "Grok", grok_analysis_button: true }), undefined, "no guess from the source or from Grok");
  // A repost: the flag of the ORIGINAL post counts, as for every other field.
  const repost = mapTweetResult({
    __typename: "Tweet", rest_id: "72", made_with_ai: true,
    legacy: { full_text: "RT", retweeted_status_result: { result: { __typename: "Tweet", rest_id: "71", legacy: { full_text: "The original" } } } },
  })!;
  assert.equal(repost.item.id, "x:71");
  assert.equal(repost.item.labels, undefined);
});
