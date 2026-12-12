/**
 * The picture gate (picture-gate.ts): when the scraper may fetch a picture for the single-picture check.
 * Pure, no chrome.*, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ESTIMATE_BADGE_DEFAULT, type AnalysisResult, type FeedItem, type MediaVerdict } from "@contracts";
import { mergeVerdicts } from "../../ai/media-rank";
import { statedVerdicts } from "../../ai/stated";
import { MAX_PICTURES_PER_ITEM, PICTURE_RETRY_MS, automaticVideoUploads, checkerRequest, estimateBadgeOf, isSecondLook, pictureRequest, picturesForFold, retryPicture, tierBeforeResult, wantsPicture, type PictureAsk } from "./picture-gate";
import { foldMedia } from "./post-memory";

/** a web page in Cloud mode with everything on: the case that says yes */
const web = (over: Partial<PictureAsk> = {}): PictureAsk => ({
  enabled: true,
  cloud: true,
  mediaCheck: true,
  platform: "web",
  mediaType: "image",
  platformLabelled: false,
  done: false,
  estimateBadge: false,
  alreadyAsked: false,
  askedForItem: 0,
  ...over,
});
/** a post in a feed whose result is there and has no verdict for the picture */
const feed = (over: Partial<PictureAsk> = {}): PictureAsk => web({ platform: "x", done: true, ...over });

test("web page: yes, also before the result is there", () => {
  assert.equal(wantsPicture(web()), true);
  assert.equal(wantsPicture(web({ done: true, tier: "estimate" })), true);
  assert.equal(wantsPicture(web({ done: true, tier: "none" })), true);
  assert.equal(wantsPicture(web({ tier: "unchecked" })), true);
});

test("web page: a picture whose own caption says it is AI-made (or a stated fact) needs no model", () => {
  assert.equal(wantsPicture(web({ tier: "said" })), false);
  assert.equal(wantsPicture(web({ tier: "fact" })), false);
  assert.equal(wantsPicture(web({ done: true, tier: "said", estimateBadge: true })), false);
});

test("feed: not before the result", () => {
  assert.equal(wantsPicture(feed({ done: false })), false);
  assert.equal(wantsPicture(feed({ done: false, tier: "estimate", estimateBadge: true })), false);
});

test("feed: the four tier rows", () => {
  // nobody looked: the single-picture look, as before
  assert.equal(wantsPicture(feed()), true);
  assert.equal(wantsPicture(feed({ tier: "unchecked" })), true);
  // a fact, a statement, "no signs": nothing is fetched
  assert.equal(wantsPicture(feed({ tier: "fact" })), false);
  assert.equal(wantsPicture(feed({ tier: "said" })), false);
  assert.equal(wantsPicture(feed({ tier: "none" })), false);
  // an estimate: only the reader's switch orders a second look
  assert.equal(wantsPicture(feed({ tier: "estimate" })), false);
});

test("feed: an estimate from one check gets the confirm look only with the reader's switch on AND when the analyzer marked it as worth it", () => {
  // switch on + `recheck`: yes
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 1, recheck: true, estimateBadge: true })), true);
  // `looks` missing = one check
  assert.equal(wantsPicture(feed({ tier: "estimate", recheck: true, estimateBadge: true })), true);
  // `recheck` missing or false (a screenshot, meme, drawing, render, chart, document): the quiet line stands, nothing is fetched
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 1, estimateBadge: true })), false);
  assert.equal(wantsPicture(feed({ tier: "estimate", estimateBadge: true })), false);
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 1, recheck: false, estimateBadge: true })), false);
  // switch off: never, whatever the analyzer says
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 1, recheck: true, estimateBadge: false })), false);
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 1, estimateBadge: false })), false);
  // two checks already agreed: nothing more to ask
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 2, recheck: true, estimateBadge: true })), false);
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 2, estimateBadge: true })), false);
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 2, estimateBadge: false })), false);
  // a picture is fetched once: the same check twice is not agreement
  assert.equal(wantsPicture(feed({ tier: "estimate", looks: 1, recheck: true, estimateBadge: true, alreadyAsked: true })), false);
});

test("`recheck` changes nothing outside the estimate row", () => {
  // the first look at a picture nobody looked at, "no signs", facts and statements: as before, with or without it
  for (const recheck of [true, false, undefined]) {
    assert.equal(wantsPicture(feed({ recheck })), true);
    assert.equal(wantsPicture(feed({ tier: "unchecked", recheck })), true);
    assert.equal(wantsPicture(feed({ tier: "none", recheck, estimateBadge: true })), false);
    assert.equal(wantsPicture(feed({ tier: "said", recheck, estimateBadge: true })), false);
    assert.equal(wantsPicture(feed({ tier: "fact", recheck, estimateBadge: true })), false);
    assert.equal(wantsPicture(feed({ done: false, tier: "estimate", recheck, estimateBadge: true })), false);
    // web pages ask for every picture at once, switch or not
    assert.equal(wantsPicture(web({ done: true, tier: "estimate", recheck })), true);
  }
});

test("a fact or a statement is never checked again, whatever the switch says", () => {
  for (const ask of [web, feed]) {
    for (const tier of ["fact", "said"] as const) {
      assert.equal(wantsPicture(ask({ done: true, tier, estimateBadge: true })), false, tier);
      assert.equal(wantsPicture(ask({ done: true, tier, estimateBadge: false })), false, tier);
    }
  }
});

test("isSecondLook: a yes for a feed picture with an estimate asks the confirm look; a first look and every web picture do not", () => {
  for (const platform of ["x", "tiktok", "reddit", "facebook", "instagram"] as const) {
    assert.equal(isSecondLook({ platform, tier: "estimate" }), true, platform);
    // the first look at a picture nobody looked at (pictures 3 and 4 of a post): the single strict look
    assert.equal(isSecondLook({ platform, tier: undefined }), false, platform);
    assert.equal(isSecondLook({ platform, tier: "unchecked" }), false, platform);
  }
  // a web page: the gate says yes also for a picture with an estimate, and that stays the single strict look
  const ask = web({ done: true, tier: "estimate", recheck: true, estimateBadge: true });
  assert.equal(wantsPicture(ask), true);
  assert.equal(isSecondLook(ask), false);
  // the whole path on a feed: the gate's yes for a marked estimate is a second look
  const flagged = feed({ tier: "estimate", looks: 1, recheck: true, estimateBadge: true });
  assert.deepEqual([wantsPicture(flagged), isSecondLook(flagged)], [true, true]);
});

test("every feed follows the same rule", () => {
  for (const platform of ["x", "tiktok", "reddit", "facebook", "instagram"] as const) {
    assert.equal(wantsPicture(feed({ platform })), true, platform);
    assert.equal(wantsPicture(feed({ platform, done: false })), false, platform);
  }
});

test("Local mode, switched off, feature off: nothing is fetched", () => {
  for (const ask of [web, feed]) {
    assert.equal(wantsPicture(ask({ cloud: false })), false);
    assert.equal(wantsPicture(ask({ enabled: false })), false);
    assert.equal(wantsPicture(ask({ mediaCheck: false })), false);
  }
});

test("only pictures: a video, a gif or a missing media entry is not fetched", () => {
  for (const ask of [web, feed]) {
    assert.equal(wantsPicture(ask({ mediaType: "video" })), false);
    assert.equal(wantsPicture(ask({ mediaType: "gif" })), false);
    assert.equal(wantsPicture(ask({ mediaType: undefined })), false);
  }
});

test("the platform's own label is a stated fact: no estimate on top", () => {
  assert.equal(wantsPicture(web({ platformLabelled: true })), false);
  assert.equal(wantsPicture(feed({ platformLabelled: true })), false);
});

test("no picture twice, and four per item at most", () => {
  assert.equal(wantsPicture(web({ alreadyAsked: true })), false);
  assert.equal(wantsPicture(feed({ alreadyAsked: true })), false);
  assert.equal(MAX_PICTURES_PER_ITEM, 4);
  assert.equal(wantsPicture(web({ askedForItem: 3 })), true);
  assert.equal(wantsPicture(web({ askedForItem: 4 })), false);
  assert.equal(wantsPicture(feed({ askedForItem: 4 })), false);
});

test("the fifth picture of an item is not fetched", () => {
  assert.equal(wantsPicture(feed({ askedForItem: 4, tier: "estimate", recheck: true, estimateBadge: true })), false);
  assert.equal(wantsPicture(feed({ askedForItem: 3, tier: "estimate", recheck: true, estimateBadge: true })), true);
  assert.equal(wantsPicture(feed({ askedForItem: 3 })), true);
});

test("estimateBadgeOf: the switch is gone (2026-12-09), every stored value reads as off, as in ui/prefs.ts", () => {
  assert.equal(ESTIMATE_BADGE_DEFAULT, false);
  assert.equal(estimateBadgeOf(undefined), false);
  assert.equal(estimateBadgeOf(null), false);
  assert.equal(estimateBadgeOf({}), false);
  assert.equal(estimateBadgeOf({ aiEstimateBadge: "yes" }), false);
  assert.equal(estimateBadgeOf("nonsense"), false);
  assert.equal(estimateBadgeOf({ aiEstimateBadge: false }), false);
  // a switch the reader turned on before it was removed cannot bring back the second look
  assert.equal(estimateBadgeOf({ aiEstimateBadge: true }), false);
  assert.equal(estimateBadgeOf({ lang: "de", aiEstimateBadge: true }), false);
});

// ── web pages: what the page says about a picture, before any result ─────────────────
const page = (over: Partial<FeedItem> = {}): FeedItem => ({
  id: "web:1",
  platform: "web",
  url: "https://news.example/article",
  author: { handle: "news.example" },
  text: "An article about a storm on the coast, with two pictures.",
  hashtags: [],
  media: [
    { type: "image", url: "https://news.example/a.jpg", altText: "AI-generated image" },
    { type: "image", url: "https://news.example/b.jpg" },
  ],
  scrapedAt: 1,
  ...over,
});

test("web page, before the result: a picture stated as AI-made is not fetched", () => {
  assert.equal(wantsPicture(web({ done: false, tier: "said" })), false);
  assert.equal(wantsPicture(web({ done: false, tier: undefined })), true);
});

test("tierBeforeResult: a web picture whose own caption says it is AI-made is 'said', the others have no tier", () => {
  assert.equal(tierBeforeResult(page(), 0, statedVerdicts), "said");
  assert.equal(tierBeforeResult(page(), 1, statedVerdicts), undefined);
  assert.equal(tierBeforeResult(page(), 7, statedVerdicts), undefined);
  // the whole path: the gate says no for the stated picture and yes for the other one
  assert.equal(wantsPicture(web({ tier: tierBeforeResult(page(), 0, statedVerdicts) })), false);
  assert.equal(wantsPicture(web({ tier: tierBeforeResult(page(), 1, statedVerdicts) })), true);
});

test("tierBeforeResult: feeds are not asked before the result, and a failing rule never stops the check", () => {
  let asked = 0;
  const stated = (): MediaVerdict[] => {
    asked++;
    return [{ mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision", said: { by: "author", quote: "made with AI" } }];
  };
  assert.equal(tierBeforeResult(page({ id: "x:1", platform: "x" }), 0, stated), undefined);
  assert.equal(asked, 0);
  assert.equal(tierBeforeResult(page(), 0, stated), "said");
  const lines: unknown[][] = [];
  const debug = console.debug;
  console.debug = (...a: unknown[]) => void lines.push(a);
  try {
    assert.equal(tierBeforeResult(page(), 0, () => { throw new Error("rule bug"); }), undefined);
  } finally {
    console.debug = debug;
  }
  assert.equal(lines.length, 1);
});

// ── a single-picture check without an answer ─────────────────────────────────────────
test("retryPicture: 'no answer' is sent once more, once per picture; every other outcome stands", () => {
  assert.equal(retryPicture({ estimate: "not_checked", why: "no-answer" }, false), true);
  assert.equal(retryPicture({ estimate: "not_checked", why: "no-answer" }, true), false);
  for (const why of ["off", "feature-off", "needs-cloud", "setup", "bad-file"] as const) assert.equal(retryPicture({ estimate: "not_checked", why }, false), false, why);
  assert.equal(retryPicture({ estimate: "not_checked" }, false), false);
  for (const estimate of ["signs", "no_signs", "cannot_tell"] as const) assert.equal(retryPicture({ estimate }, false), false, estimate);
  assert.equal(retryPicture(undefined, false), false);
  // long enough for the per-minute bucket to hold a token again (one per 3 s)
  assert.ok(PICTURE_RETRY_MS >= 3_000);
});

// ── the confirm look: what counts as agreement, and the two requests on its way ──────────────────────────
const estimate = (over: Partial<MediaVerdict> = {}): MediaVerdict => ({ mediaIndex: 0, type: "image", aiScore: 0.6, label: "possible_ai", provider: "vision", ...over });
const unchecked: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" };
const rawWith = (media: MediaVerdict[]): AnalysisResult => ({ itemId: "x:1", signals: [], source: "combined", latencyMs: 1, media });
/** the shown verdict for picture 0, folded as content.ts does it */
const shownFor = (platform: PictureAsk["platform"], own: MediaVerdict[], pictures: MediaVerdict[], confirmed?: Set<number>) =>
  foldMedia(rawWith(own), { pictures: picturesForFold(platform, own, pictures, confirmed) }, mergeVerdicts).media![0]!;

test("feed: a plain strict look and a look with the post that answered later are not agreement (no looks 2 without the confirm look)", () => {
  // The look with the post gave no answer, so the gate ordered the plain strict look (tier unchecked, no second look). It saw signs.
  const strict = estimate({ aiScore: 0.7, reason: "left hand: six fingers" });
  assert.equal(shownFor("x", [unchecked], [strict]).looks, undefined, "one look: the quiet line");
  // The post is mounted again and the look with the post answers now, with an estimate of its own.
  const later = estimate({ recheck: true });
  assert.equal(foldMedia(rawWith([later]), { pictures: [strict] }, mergeVerdicts).media![0]!.looks, 2, "what the plain fold made of it: the badge from the same model asked twice");
  const shown = shownFor("x", [later], [strict]);
  assert.equal(shown.looks, undefined, "no agreement: the confirm look never took part");
  assert.equal(shown.second, undefined);
  assert.deepEqual(shown, later, "the analyzer's one-look estimate stands");
  // also when the confirm look was asked for ANOTHER picture of the post
  assert.equal(shownFor("x", [later], [strict], new Set([1])).looks, undefined);
});

test("feed: an estimate plus the confirm look is agreement, as before; everything that is not two estimates folds as before", () => {
  const first = estimate({ recheck: true });
  const confirm = estimate({ aiScore: 0.8, reason: "sign: letters melt" });
  const shown = shownFor("x", [first], [confirm], new Set([0]));
  assert.deepEqual([shown.looks, shown.second, shown.reason, shown.recheck], [2, "vision", "sign: letters melt", undefined]);
  // a plain strict look on a picture the analyzer did not flag: the estimate shows with one look
  const none: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 0.1, label: "no_signs", provider: "vision" };
  assert.deepEqual([shownFor("x", [none], [confirm]).label, shownFor("x", [none], [confirm]).looks], ["possible_ai", undefined]);
  assert.equal(shownFor("x", [], [confirm]).looks, undefined);
  // a later "no signs" or a mark the model read are no second estimate: passed on unchanged
  const said: MediaVerdict = { mediaIndex: 0, type: "image", aiScore: 1, label: "unknown", provider: "vision", said: { by: "mark", quote: "Made with AI" } as never };
  for (const later of [none, said, unchecked]) assert.deepEqual(picturesForFold("x", [first], [later], undefined), [later]);
  assert.equal(picturesForFold("x", [first], undefined, undefined), undefined);
});

test("web page: the fold is left alone (no confirm look there, and no badge)", () => {
  const pictures = [estimate({ aiScore: 0.7 })];
  assert.equal(picturesForFold("web", [estimate()], pictures, undefined), pictures);
});

test("pictureRequest: the second look at a feed picture is sent with confirm, a first look and a web picture without", () => {
  const p = { itemId: "x:1", mediaIndex: 2, image: "data:image/jpeg;base64,AAAA" };
  assert.deepEqual(pictureRequest(p, undefined, true), { preview: p.image, itemId: "x:1", mediaIndex: 2 });
  assert.deepEqual(pictureRequest(p, new Set([0]), true), { preview: p.image, itemId: "x:1", mediaIndex: 2 }, "another picture of the post was the second look");
  assert.deepEqual(pictureRequest(p, new Set([2]), true), { preview: p.image, itemId: "x:1", mediaIndex: 2, confirm: true });
  // the whole path: the gate's yes for a flagged estimate → remembered as a second look → the request carries confirm
  const seconds = new Set<number>();
  const flagged = feed({ tier: "estimate", looks: 1, recheck: true, estimateBadge: true });
  if (wantsPicture(flagged) && isSecondLook(flagged)) seconds.add(2);
  assert.equal(pictureRequest(p, seconds, true)?.confirm, true);
  // a web page: the gate says yes for a picture with an estimate too, and it stays the single strict look
  const webSeconds = new Set<number>();
  const onWeb = web({ done: true, tier: "estimate", recheck: true, estimateBadge: true });
  if (wantsPicture(onWeb) && isSecondLook(onWeb)) webSeconds.add(2);
  assert.equal("confirm" in pictureRequest({ ...p, itemId: "web:a1" }, webSeconds, true)!, false);
});

test("pictureRequest: the reader switched the badge off meanwhile: a second look is not sent at all, a first look still is", () => {
  const p = { itemId: "x:1", mediaIndex: 0, image: "data:image/jpeg;base64,AAAA" };
  assert.equal(pictureRequest(p, new Set([0]), false), undefined, "its answer could never be shown, and the picture has its estimate");
  assert.deepEqual(pictureRequest(p, undefined, false), { preview: p.image, itemId: "x:1", mediaIndex: 0 });
});

test("checkerRequest: confirm reaches the checker only as `true` and only with an item id; only what the contract names is passed on", () => {
  const base = { preview: "data:image/jpeg;base64,AAAA", lang: "de", mediaIndex: 1 };
  assert.deepEqual(checkerRequest({ ...base, itemId: "x:1", confirm: true }), { preview: base.preview, lang: "de", itemId: "x:1", mediaIndex: 1, confirm: true });
  assert.deepEqual(checkerRequest({ ...base, itemId: "x:1" }), { preview: base.preview, lang: "de", itemId: "x:1", mediaIndex: 1 });
  // a file from the tools page has no item id: never the confirm look
  assert.equal("confirm" in checkerRequest({ ...base, confirm: true }), false);
  assert.equal("itemId" in checkerRequest({ ...base, itemId: 7, confirm: true }), false);
  assert.equal("confirm" in checkerRequest({ ...base, itemId: 7, confirm: true }), false);
  for (const confirm of ["true", 1, {}, false, null]) assert.equal("confirm" in checkerRequest({ ...base, itemId: "x:1", confirm }), false, JSON.stringify(confirm));
  assert.deepEqual(checkerRequest({ original: "QUJD", lang: "en" }), { original: "QUJD", lang: "en" });
});

// ── 2026-12-10: the popup's promise about news sites ("a picture only when you press “Check for AI” on it") ──
test("automaticVideoUploads: a web item's text frames and audio chunks are not sent by themselves; an x item's still are", () => {
  // content.ts asks it with the entry's platform before `fedo/readFrames` (onTextFrames) and `fedo/transcribe` (onAudio)
  assert.equal(automaticVideoUploads("web"), false, "a news page or 'Check this page': no still frame and no audio leaves the browser");
  assert.equal(automaticVideoUploads("x"), true, "X reads and listens as before");
  for (const platform of ["tiktok", "reddit", "facebook", "instagram"] as const) assert.equal(automaticVideoUploads(platform), true, platform);
});
