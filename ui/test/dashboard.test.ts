/**
 * The Feed Diet dashboard shows the picture estimate (`synthetic_media`) like the card does: the word "estimate",
 * never its score as a number or a bar, and no row at all when the model found nothing.
 * The page script runs against the real dashboard.html (linkedom) with a fake chrome.storage holding a small log.
 *   node --import tsx --test ui/test/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installDom } from "./dom-env";
import type { AdNotice, ItemMeta } from "@contracts";
import { entryFrom, type LogEntry } from "../log";
import { DICTS } from "../i18n";

// linkedom's `dataset` cannot map `i18n` back to `data-i18n` → the static texts (not under test here) stay English
const { document } = installDom(readFileSync("ui/dashboard/dashboard.html", "utf8").replace(/\sdata-i18n(-[a-z]+)?="[^"]*"/g, ""));
const g = globalThis as Record<string, unknown>;

/** A post as the overlay logs it: the anchor only gives the text, the result gives the signals. */
function logged(id: string, signals: LogEntry["signals"], overall: LogEntry["overall"]): LogEntry {
  const anchor = { innerText: `post ${id}`, textContent: `post ${id}`, querySelector: () => null } as unknown as HTMLElement;
  return { ...entryFrom(id, anchor, { itemId: id, signals, overall, source: "combined", latencyMs: 1 }, false), ts: Date.now() };
}
const quiet = (id: string) => logged(id, [], { level: "none", score: 0 });
/** A post with a slop notice, as the overlay logs it (`slop` = the result carries a notice). */
function noticed(id: string, ai: boolean): LogEntry {
  const anchor = { innerText: `post ${id}`, textContent: `post ${id}`, querySelector: () => null } as unknown as HTMLElement;
  return { ...entryFrom(id, anchor, {
    itemId: id, source: "local", latencyMs: 1, overall: { level: "low", score: 0.3 },
    signals: [{ key: "possible_ai_slop", score: 0.9, evidence: "In today's fast-paced world" }],
    slop: { level: "label", ai, reasons: ai ? ["chatbot_wording"] : ["stock_hook"], provider: "rules" },
  }, true), ts: Date.now() };
}
const LOG: LogEntry[] = [
  // the picture guess is the only thing that counted: 0.9 × its weight 0.6 = the overall score
  logged("x:1", [{ key: "synthetic_media", score: 0.9, evidence: "six fingers" }, { key: "fear_framing", score: 0.05 }], { level: "medium", score: 0.54 }),
  // an ordinary photo: the model found nothing
  logged("x:2", [{ key: "synthetic_media", score: 0.1 }, { key: "sensationalism", score: 0.7, evidence: "SHOCKING" }], { level: "low", score: 0.28 }),
  // Contra: link verdicts and advertising, as the overlay logs them (the two entries above are "old": they carry none of these fields)
  { ...quiet("x:3"), link: { action: "block", kind: "scam" } },
  { ...quiet("x:4"), link: { action: "block", kind: "slop" }, slop: true },
  { ...quiet("x:5"), link: { action: "hint", kind: "scam" } },
  { ...quiet("x:6"), ad: "hidden", postKind: "advertising" },
  { ...quiet("x:7"), ad: "labelled", postKind: "opinion" },
  { ...quiet("x:8"), ad: "hidden" },
  // Contra round 2: a slop notice is a pattern of the post's form ("AI" only with separate evidence); the pattern technique shows a word, no number
  noticed("x:9", false),
  noticed("x:10", true),
  // logged-out X has no test ids to read the author from: the scraper's meta (sent by the glue) names the handle
  { ...entryFrom("x:11", { innerText: "", textContent: "", querySelector: () => null } as unknown as HTMLElement,
    { itemId: "x:11", signals: [], overall: { level: "none", score: 0 }, source: "local", latencyMs: 1 }, false,
    { handle: "@someone", displayName: "Some One", url: "https://x.com/someone/status/11", text: "  A post   read by the scraper " }), ts: Date.now() },
  // an advertising notice that rests on a model's answer alone (ai/ads.ts): logged with `adModel`, worded as an estimate
  { ...entryFrom("x:12", { innerText: "post", textContent: "post", querySelector: () => null } as unknown as HTMLElement,
    { itemId: "x:12", signals: [], overall: { level: "none", score: 0 }, source: "combined", latencyMs: 1, ad: { kind: "labelled", by: "author", provider: "model" } }, false), ts: Date.now() },
  // the demo site: the handle of a web item is the HOST; the newest flagged item is an article with a byline, then two teaser cards without one
  ...(["web:a1", "web:c2", "web:c3"] as const).map((id, i) => ({ ...entryFrom(id, { innerText: `headline ${id}`, textContent: `headline ${id}`, querySelector: () => null } as unknown as HTMLElement,
    { itemId: id, signals: [{ key: "sensationalism" as const, score: 0.8, evidence: "SHOCK" }], overall: { level: "low" as const, score: 0.3 }, source: "local" as const, latencyMs: 1 }, false,
    { handle: "thesun.co.uk", ...(i === 0 ? { displayName: "Jane Reporter" } : {}), text: `headline ${id}` }), ts: Date.now() })),
];

/** An entry of the advertising record ("fedo.ui.ads"), as the overlay logs it: `id` names the platform, the number in it is also its age in minutes. */
function shown(id: string, daysAgo: number, ad: AdNotice, meta: ItemMeta, signals: LogEntry["signals"] = []): LogEntry {
  const anchor = { innerText: "", textContent: "", querySelector: () => null } as unknown as HTMLElement;
  const e = entryFrom(id, anchor, { itemId: id, signals, overall: { level: "none", score: 0 }, source: "local", latencyMs: 1, ad }, false, meta);
  return { ...e, ts: Date.now() - daysAgo * 864e5 - Number(/\d+$/.exec(id)![0]) * 60e3 };
}
const HOSTILE_HANDLE = "<img src=x onerror=alert(1)>", HOSTILE_EVIDENCE = `"><script>alert(1)</script>`;
/** Advertising that has already left the log (none of these ids is in LOG): the dashboard reads it from the record. */
const ADS: LogEntry[] = [
  shown("x:20", 0, { kind: "labelled", by: "platform", evidence: "Ad", provider: "rules" }, { handle: "glowlab", displayName: "GlowLab", text: "The serum everyone reorders", url: "https://x.com/glowlab/status/20" }, [{ key: "political_content", score: 0.9 }]),
  shown("x:21", 1, { kind: "labelled", by: "platform", evidence: "Ad", provider: "rules" }, { handle: "glowlab", displayName: "GlowLab", text: "20% off until Sunday" }),
  // older than the default window of 7 days
  shown("x:22", 10, { kind: "open", provider: "rules" }, { handle: "glowlab", displayName: "GlowLab", text: "Shop the winter sale" }),
  shown("tiktok:23", 9, { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code LENA15", provider: "rules" }, { handle: "lena.moves", text: "The only protein powder I finish" }),
  shown("web:a24", 3, { kind: "hidden", pattern: "paid_links", provider: "rules" }, { handle: "thesun.co.uk", displayName: "Jane Reporter", text: "The five best mattresses", url: "https://www.thesun.co.uk/money/24/" }),
  // everything a web page controls is hostile: handle, name, text, evidence; the stored link is not http(s)
  { ...shown("x:25", 0, { kind: "labelled", by: "author", evidence: HOSTILE_EVIDENCE, provider: "rules" }, { handle: HOSTILE_HANDLE, displayName: "<b>Bold</b>", text: "<u>text</u>" }), url: "javascript:alert(1)" },
  // only a model's answer found it
  shown("x:26", 0, { kind: "hidden", pattern: "personal_recommendation", provider: "model" }, { handle: "homegym_tom", text: "Six weeks with this bench" }),
];

let lang = "en";
let ads: LogEntry[] = ADS;
const store = (): Record<string, unknown> => ({ "fedo.ui.log": LOG, "fedo.ui.ads": ads, "fedo.ui.prefs": { lang } });
const listeners: ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
/** The record changes in storage while the page is open. */
function storeAds(next: LogEntry[]) { ads = next; for (const l of listeners) l({ "fedo.ui.ads": { newValue: next } }, "local"); }
g.chrome = {
  storage: { local: { get: async (key: string) => ({ [key]: store()[key] }), set: async () => {} }, onChanged: { addListener: (l: (typeof listeners)[number]) => listeners.push(l), removeListener() {} } },
  runtime: { sendMessage: async () => ({ ok: false, error: "no background in this test" }) },
  tabs: { create() {} },
};
Object.defineProperty(g, "navigator", { value: { language: "en-US" }, configurable: true });

/** Checks one radio of a group the way a click does (linkedom reads the attribute) and fires its change event. */
function choose(name: string, value: string) {
  const Ev = (document.defaultView as unknown as { Event: typeof Event }).Event;
  const radios = [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
  for (const r of radios) { r.checked = r.value === value; if (r.checked) r.setAttribute("checked", ""); else r.removeAttribute("checked"); }
  radios.find((r) => r.value === value)!.dispatchEvent(new Ev("change"));
}
/** The advertising section as rendered now. */
const adsView = () => ({
  counts: Object.fromEntries([...document.querySelectorAll("#shownCounts li")].map((li) => [li.getAttribute("data-kind")!, li.querySelector("b")!.textContent])),
  groups: [...document.querySelectorAll("#shownList .shown-group")].map((el) => el.getAttribute("data-key")),
  group: (key: string) => [...document.querySelectorAll("#shownList .shown-group")].find((el) => el.getAttribute("data-key") === key)!,
  post: (id: string) => [...document.querySelectorAll("#shownList .shown-post")].find((el) => el.getAttribute("data-id") === id)!,
});
const texts = (root: Element, sel: string) => [...root.querySelectorAll(sel)].map((el) => el.textContent);
/** the rows of the log's four advertising entries whose account could not be read (ui/log.ts groupAds: one row each) */
const UNKNOWN = ["x:unknown:x:12", "x:unknown:x:6", "x:unknown:x:7", "x:unknown:x:8"];

/** Loads the page script once per language (a fresh module instance each time) and returns the rendered post list. */
async function posts(l: "en" | "de"): Promise<Element[]> {
  lang = l;
  await import(`../dashboard/dashboard.ts?${l}`);
  await new Promise((r) => setTimeout(r, 20)); // init() awaits the (fake) storage
  return [...document.querySelectorAll("#posts .post")];
}

for (const l of ["en", "de"] as const) {
  test(`dashboard (${l}): the picture estimate has no percentage, no bar, and no row when it found nothing`, async () => {
    const word = l === "de" ? "Schätzung" : "estimate";
    const [guess, photo] = await posts(l);
    assert.ok(guess && photo, "both logged posts are listed");

    // label line and expanded row of the post whose picture the model scored 0.9
    assert.equal(guess.querySelector(".labs b")!.textContent, word);
    const rows = [...guess.querySelectorAll(".det .row")];
    const row = rows.find((r) => r.querySelector(".n")!.textContent === word);
    assert.ok(row, "the estimate row says the word");
    assert.equal(row.querySelector(".meter"), null, "no bar that encodes the score");
    assert.match(row.textContent!, /six fingers/, "the visible sign is still quoted");
    assert.doesNotMatch(`${guess.querySelector(".labs")!.textContent} ${row.textContent}`, /\d\s?%/);
    // the level word stays; the number behind it would be nothing but the guess
    const title = guess.querySelector(".lvl")!.getAttribute("title")!;
    assert.ok(title.endsWith(word), title);
    assert.doesNotMatch(title, /\d/);

    // an ordinary photo: no estimate row, the text technique keeps its number and bar
    const quiet = [...photo.querySelectorAll(".det .row")];
    assert.deepEqual(quiet.map((r) => r.querySelector(".n")!.textContent), [l === "de" ? "70 %" : "70%"]);
    assert.ok(quiet[0]!.querySelector(".meter .fill"));
    assert.doesNotMatch(photo.textContent!, new RegExp(word));
    assert.match(photo.querySelector(".lvl")!.getAttribute("title")!, /28\s?%$/);
  });

  // reads the page the test above rendered in this language
  test(`dashboard (${l}): the scam-link tile counts from the log, the hidden-advertising tile from the advertising record; rows carry quiet tags`, () => {
    const num = (id: string) => document.getElementById(id)!.textContent;
    // block + scam only: the slop-link block (x:4) and the hint (x:5) are not scam-link blocks
    assert.equal(num("nScam"), "1");
    // x:6 and x:8 from the log, web:a24 and x:26 only in the record (they left the log); labelled advertising is not hidden advertising.
    // Was pinned at "2" (the log alone) next to a section that said 4 for the same time: a review finding.
    assert.equal(num("nHiddenAds"), "4");
    assert.equal(num("nHiddenAds"), adsView().counts.hidden, "the tile and the section below it say the same number");
    assert.equal(num("nSlop"), "3", "the tile counts `slop` only: the slop-link block and the two posts with a notice");
    assert.equal(num("nAll"), String(LOG.length));
    assert.equal(document.getElementById("hiddenAdsTitle")!.textContent, l === "de" ? "Versteckte Werbung" : "Hidden advertising");

    const tags = (id: string) => [...document.querySelectorAll(`#posts .post[data-id="${id}"] .tag`)].map((el) => el.textContent);
    // the kind "advertising" is not printed a second time next to the advertising tag (was pinned as two tags: a review finding)
    assert.deepEqual(tags("x:6"), l === "de" ? ["Versteckte Werbung"] : ["Hidden advertising"]);
    // a notice that rests on a model's answer is an estimate, never a flat "Labelled advertising"
    assert.deepEqual(tags("x:12"), l === "de" ? ["Gekennzeichnete Werbung · eine Schätzung"] : ["Labelled advertising · an estimate"]);
    assert.equal(LOG.find((e) => e.id === "x:12")!.adModel, true);
    assert.equal(LOG.filter((e) => e.adModel !== undefined).length, 1, "`adModel` is only set for a model's notice");
    assert.deepEqual(tags("x:7"), l === "de" ? ["Meinung", "Gekennzeichnete Werbung"] : ["Opinion", "Labelled advertising"]);
    assert.deepEqual(tags("x:8"), l === "de" ? ["Versteckte Werbung"] : ["Hidden advertising"]);
    // old entries, and entries with a link verdict only: no tag
    for (const id of ["x:1", "x:2", "x:3", "x:4", "x:5"]) assert.deepEqual(tags(id), [], id);
  });

  test(`dashboard (${l}): a slop notice is named as a pattern, "AI" only with separate evidence; the pattern technique shows a word, no number, no bar`, () => {
    const post = (id: string) => document.querySelector(`#posts .post[data-id="${id}"]`)!;
    // the pill of ONE post names the pattern (was pinned as the plural tile title "Mass-produced posts": a review finding)
    assert.equal(post("x:9").querySelector(".lvl")!.textContent, l === "de" ? "Massenware-Muster" : "Mass-produced pattern");
    assert.equal(post("x:10").querySelector(".lvl")!.textContent, l === "de" ? "Mögliche KI-Massenware" : "Possible AI slop");
    assert.equal(post("x:4").querySelector(".lvl")!.textContent, l === "de" ? "Massenware-Muster" : "Mass-produced pattern", "an older entry without `slopAi`");
    assert.doesNotMatch(post("x:9").textContent!, /\bAI\b|\bKI\b|generated|generiert/, "no word about AI without evidence");
    const word = l === "de" ? "Treffer" : "match", name = l === "de" ? "Massenware-Muster" : "Mass-produced pattern";
    for (const id of ["x:9", "x:10"]) {
      assert.match(post(id).querySelector(".labs")!.textContent!, new RegExp(`${name}\\s+${word}`), "the label line");
      const rows = [...post(id).querySelectorAll(".det .row")];
      assert.equal(rows.length, 1);
      assert.match(rows[0]!.querySelector(".lbl")!.textContent!, new RegExp(name));
      assert.equal(rows[0]!.querySelector(".n")!.textContent, word);
      assert.equal(rows[0]!.querySelector(".meter"), null, "no bar that encodes the score");
      assert.doesNotMatch(`${post(id).querySelector(".labs")!.textContent} ${rows[0]!.textContent}`, /\d\s?%/);
    }
    assert.equal(LOG.filter((e) => e.slopAi !== undefined).length, 2, "`slopAi` is only set with a notice");
  });

  test(`dashboard (${l}): the author comes from the scraper's meta when the page has nothing to read`, () => {
    const post = document.querySelector('#posts .post[data-id="x:11"]')!;
    assert.match(post.querySelector(".who")!.textContent!, /^Some One\s+@someone$/);
    assert.match(post.querySelector(".ex")!.textContent!, /^A post read by the scraper/);
    assert.equal(post.querySelector("a.open")!.getAttribute("href"), "https://x.com/someone/status/11");
    assert.doesNotMatch(post.textContent!, /unknown/);
  });

  test(`dashboard (${l}): a news site is listed by its host, never under one article's byline and never with "@"`, () => {
    const rows = [...document.querySelectorAll("#src .row")];
    const sun = rows.find((r) => r.getAttribute("data-handle") === "thesun.co.uk")!;
    assert.ok(sun, "the host has a sources row");
    assert.match(sun.querySelector(".who")!.textContent!, /^thesun\.co\.uk\s+Web$/);
    assert.equal(sun.querySelector(".n")!.textContent, "3");
    assert.doesNotMatch(sun.textContent!, /Jane Reporter|@thesun/);
    // the article's own row may keep its byline; the host is printed without "@"
    const article = document.querySelector('#posts .post[data-id="web:a1"] .who')!;
    assert.match(article.textContent!, /^Jane Reporter\s+thesun\.co\.uk$/);
    assert.equal(document.querySelector('#posts .post[data-id="web:c2"] .who')!.textContent!.trim(), "thesun.co.uk");
    // an X account still reads "Name @handle"
    assert.match(document.querySelector('#posts .post[data-id="x:11"] .who')!.textContent!, /^Some One\s+@someone$/);
    const x2 = rows.find((r) => r.getAttribute("data-handle") !== "thesun.co.uk")!;
    assert.match(x2.querySelector(".who")!.textContent!, /@\S+ · X$/);
  });

  test(`dashboard (${l}): "Advertising you were shown": four counts and the accounts and sites, most frequent first`, () => {
    const de = l === "de", v = adsView();
    // default window (7 days), every platform. From the log: x:6 + x:8 hidden, x:7 labelled (old entry, no `adBy`), x:12 marked in the post (model).
    assert.deepEqual(v.counts, { platform: "2", author: "2", hidden: "4", open: "0", labelled: "1" });
    assert.deepEqual(texts(document.getElementById("shownCounts")!, "li span:first-of-type"), de
      ? ["Von der Plattform oder Seite als Anzeige gekennzeichnet", "Im Post selbst als Werbung gekennzeichnet", "Versteckte Werbung", "Offenes Verkaufsangebot", "Gekennzeichnete Werbung"]
      : ["Marked as an ad by the platform or site", "Marked as advertising in the post itself", "Hidden advertising", "Open sales pitch", "Labelled advertising"]);
    // a count that holds a model's answer says how many
    const est = de ? "davon 1 nach Schätzung eines KI-Modells" : "1 of them by an AI model's estimate";
    for (const kind of ["author", "hidden"]) assert.ok(texts(document.querySelector(`#shownCounts li[data-kind="${kind}"]`)!, "span").includes(est), kind);
    assert.equal(texts(document.querySelector('#shownCounts li[data-kind="platform"]')!, "span").length, 1, "a platform label is no estimate");
    assert.equal(document.getElementById("shownCount")!.textContent, de ? "· 9 Posts" : "· 9 posts");

    // most frequent first; the log's four advertising entries have no handle to read: four rows, not one account "@unknown"
    assert.equal(v.groups[0], "x:glowlab");
    assert.deepEqual(v.groups.slice(-3), [`x:${HOSTILE_HANDLE}`, "x:homegym_tom", "web:thesun.co.uk"]);
    assert.deepEqual(v.groups.slice(1, 5).sort(), UNKNOWN);
    const glow = v.group("x:glowlab");
    assert.match(glow.querySelector(".who")!.textContent!, /^GlowLab\s+@glowlab · X$/);
    // how many POSTS, not how often they were shown (the record keeps one entry per post): was "2×", a review finding
    assert.equal(glow.querySelector(".seen")!.textContent, de ? "2 Posts · zuletzt: 20 Min." : "2 posts · last: 20 min");
    assert.match(v.group("x:homegym_tom").querySelector(".seen")!.textContent!, de ? /^1 Post · / : /^1 post · /);
    // hidden advertising carries the overlay's limit sentence, once, under its count
    assert.ok(texts(document.querySelector('#shownCounts li[data-kind="hidden"]')!, "span").includes(DICTS[l]["ad.hidden.limit"]));
    for (const kind of ["platform", "author", "open"]) assert.ok(!texts(document.querySelector(`#shownCounts li[data-kind="${kind}"]`)!, "span").includes(DICTS[l]["ad.hidden.limit"]), kind);
    assert.deepEqual(texts(glow, ".tag").slice(0, 1), [de ? "Von der Plattform oder Seite als Anzeige gekennzeichnet" : "Marked as an ad by the platform or site"]);
    assert.deepEqual(texts(glow, ".kinds .topic"), [de ? "Thema Politik" : "Political topic"]);
    assert.deepEqual(texts(glow, ".shown-post .ex"), ["The serum everyone reorders", "20% off until Sunday"], "its posts, newest first; the one from 10 days ago is outside the window");
    // the label that was found, in the item's own words and in quotes; a link only when it is http(s)
    assert.match(v.post("x:20").querySelector(".why")!.textContent!, de ? /Die Seite kennzeichnet das als Werbung: „Ad“$/ : /The site marks this as advertising: “Ad”$/);
    const link = v.post("x:20").querySelector("a")!;
    assert.deepEqual([link.getAttribute("href"), link.getAttribute("rel"), link.getAttribute("target")], ["https://x.com/glowlab/status/20", "noopener noreferrer", "_blank"]);
    // a news site: the host, no "@", never the byline of one article
    const sun = v.group("web:thesun.co.uk");
    assert.match(sun.querySelector(".who")!.textContent!, /^thesun\.co\.uk\s+Web$/);
    assert.doesNotMatch(sun.textContent!, /Jane Reporter|@/);
    assert.match(v.post("web:a24").querySelector(".why")!.textContent!, de ? /bezahlte Links/ : /paid links/);

    // a row opens to its posts and closes again
    const row = glow.querySelector(".row")!;
    assert.deepEqual([row.getAttribute("role"), row.getAttribute("aria-expanded"), glow.classList.contains("open")], ["button", "false", false]);
    const Ev = (document.defaultView as unknown as { Event: typeof Event }).Event;
    row.dispatchEvent(new Ev("click"));
    assert.deepEqual([row.getAttribute("aria-expanded"), glow.classList.contains("open")], ["true", true]);
    row.dispatchEvent(new Ev("click"));
    assert.deepEqual([row.getAttribute("aria-expanded"), glow.classList.contains("open")], ["false", false]);
  });

  test(`dashboard (${l}): advertising a model alone found is worded as an estimate; entries from before the new fields still render`, () => {
    const de = l === "de", v = adsView();
    const estimate = de ? "Versteckte Werbung · eine Schätzung" : "Hidden advertising · an estimate";
    assert.deepEqual(texts(v.group("x:homegym_tom"), ".kinds .tag"), [estimate]);
    assert.equal(v.post("x:26").querySelector(".tag")!.textContent, estimate);
    assert.match(v.post("x:26").querySelector(".why")!.textContent!, de ? /Schätzung eines KI-Modells: Dieser Post empfiehlt/ : /An AI model's estimate: this post recommends/);
    // the log's four advertising entries have no handle to read: each is a row of its own with its own kind, and none is called "@unknown"
    // (was ONE row "unknown @unknown" with 4 posts and three kinds mixed: a review finding). Only x:12 knows who marked it.
    for (const key of UNKNOWN) {
      const row = v.group(key);
      assert.equal(texts(row, ".shown-post").length, 1, key);
      assert.equal(row.querySelector(".who")!.textContent!.replace(/\s+/g, " "), de ? "Unbekanntes Konto X" : "Unknown account X", key);
    }
    assert.deepEqual(texts(v.group("x:unknown:x:12"), ".kinds .tag"), [de ? "Im Post selbst als Werbung gekennzeichnet · eine Schätzung" : "Marked as advertising in the post itself · an estimate"]);
    assert.deepEqual(texts(v.group("x:unknown:x:7"), ".kinds .tag"), [de ? "Gekennzeichnete Werbung" : "Labelled advertising"]);
    assert.deepEqual(texts(v.group("x:unknown:x:6"), ".kinds .tag"), [de ? "Versteckte Werbung" : "Hidden advertising"]);
    // an old entry: the kind and nothing made up about it
    for (const [id, name] of [["x:7", de ? "Gekennzeichnete Werbung" : "Labelled advertising"], ["x:6", de ? "Versteckte Werbung" : "Hidden advertising"]] as const) {
      assert.equal(v.post(id).querySelector(".why")!.textContent, name, id);
      assert.equal(v.post(id).querySelector(".ex")!.textContent, `post ${id}`);
    }
    assert.match(v.post("x:12").querySelector(".why")!.textContent!, de ? /· eine Schätzung Schätzung eines KI-Modells: Dieser Post trägt einen Werbehinweis/ : /· an estimate An AI model's estimate: this post carries an advertising label/);
    // the older entries' count explains itself
    assert.ok(texts(document.querySelector('#shownCounts li[data-kind="labelled"]')!, "span").includes(DICTS[l]["dash.ads.labelledOld"]));
  });

  test(`dashboard (${l}): a hostile handle, name, text, evidence and link in the advertising record stay text`, () => {
    const v = adsView(), advs = document.getElementById("shownList")!;
    const bad = v.group(`x:${HOSTILE_HANDLE}`);
    assert.equal(advs.querySelectorAll("img, script, u, b, iframe").length, 0, "no element was built from stored text");
    // the group's key is an attribute value (quoted, so "<" in it is inert): everything outside attributes carries no markup of the page's
    assert.doesNotMatch(advs.innerHTML.replace(/ data-key="[^"]*"/g, ""), /<img|<script|<u>|<b>|javascript:/);
    assert.equal(bad.getAttribute("data-key"), `x:${HOSTILE_HANDLE}`);
    assert.equal(bad.querySelector(".who")!.textContent!.replace(/\s+/g, " "), `<b>Bold</b> @${HOSTILE_HANDLE} · X`);
    const post = v.post("x:25");
    assert.equal(post.querySelector(".ex")!.textContent, "<u>text</u>");
    assert.ok(post.querySelector(".why")!.textContent!.includes(HOSTILE_EVIDENCE), "the evidence is shown as it stood in the post");
    assert.equal(post.querySelector("a"), null, "a link that is not http(s) is not offered");
    assert.equal(ADS.find((e) => e.id === "x:25")!.adEvidence, HOSTILE_EVIDENCE);
  });

  // changes the time window and the platform filter and puts them back
  test(`dashboard (${l}): the advertising section follows the time window and the platform filter; nothing there has its own sentence`, () => {
    const de = l === "de";
    choose("win", "all");
    let v = adsView();
    assert.deepEqual(v.counts, { platform: "2", author: "2", hidden: "5", open: "1", labelled: "1" });
    assert.equal(v.groups[0], "x:glowlab");
    assert.match(v.group("x:glowlab").querySelector(".seen")!.textContent!, /^3 (posts|Posts) /);
    assert.ok(v.groups.includes("tiktok:lena.moves"));
    assert.match(v.post("tiktok:23").querySelector(".why")!.textContent!, de ? /persönlichem Code oder Shop-Link.* „Use my code LENA15“$/ : /personal code or shop link.* “Use my code LENA15”$/);

    choose("pf", "tiktok");
    v = adsView();
    assert.deepEqual(v.groups, ["tiktok:lena.moves"]);
    assert.deepEqual(v.counts, { platform: "0", author: "0", hidden: "1", open: "0" }, "no fifth count without older labelled entries");
    choose("pf", "web");
    assert.deepEqual(adsView().groups, ["web:thesun.co.uk"]);

    // TikTok advertising is 9 days old: nothing in the 7-day window
    choose("pf", "tiktok"); choose("win", "7d");
    assert.deepEqual(adsView().groups, []);
    assert.equal(document.getElementById("shownList")!.textContent, DICTS[l]["dash.ads.empty"]);
    assert.equal(document.getElementById("shownCounts")!.hasAttribute("hidden"), true);
    assert.equal(document.getElementById("shownCount")!.textContent, "");

    choose("pf", "all");
    assert.equal(adsView().groups.length, 8);
    assert.equal(document.getElementById("shownCounts")!.hasAttribute("hidden"), false);
    assert.equal(document.querySelectorAll("#posts .post").length, LOG.length, "the post list is back to everything");
  });

  test(`dashboard (${l}): the advertising section follows the record while the page is open`, () => {
    storeAds([shown("x:31", 0, { kind: "open", provider: "rules" }, { handle: "deskly", text: "Standing desks from 249" }), ...ADS]);
    assert.equal(adsView().counts.open, "1");
    assert.match(adsView().post("x:31").querySelector(".why")!.textContent!, l === "de" ? /Hier wird etwas verkauft\.$/ : /This post is selling something\.$/);
    // the record emptied elsewhere: the advertising still in the log stays listed
    storeAds([]);
    assert.deepEqual([...adsView().groups].sort(), UNKNOWN);
    storeAds(ADS);
    assert.equal(adsView().groups.length, 8);
  });

  test(`dashboard (${l}): "Export JSON" holds the advertising the page lists, also what has left the log`, () => {
    const real = { Blob: g.Blob, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    let json = "";
    g.Blob = class { constructor(parts: string[]) { json = parts[0]!; } };
    URL.createObjectURL = () => "blob:test";
    URL.revokeObjectURL = () => {};
    try {
      const Ev = (document.defaultView as unknown as { Event: typeof Event }).Event;
      document.getElementById("export")!.dispatchEvent(new Ev("click"));
    } finally { g.Blob = real.Blob; URL.createObjectURL = real.create; URL.revokeObjectURL = real.revoke; }
    const ids = (JSON.parse(json) as LogEntry[]).map((e) => e.id);
    // default window (7 days): the whole log, and from the record everything but the two entries that are 9 and 10 days old
    for (const id of [...LOG.map((e) => e.id), "x:20", "x:21", "web:a24", "x:25", "x:26"]) assert.ok(ids.includes(id), id);
    for (const id of ["x:22", "tiktok:23"]) assert.ok(!ids.includes(id), id);
    assert.equal(ids.length, new Set(ids).size, "no post twice");
    assert.equal(ids.length, LOG.length + 5);
  });

  // LAST per language: it changes the platform filter and puts it back
  test(`dashboard (${l}): the platform filter offers the platforms in the log; "News sites" lists only web items`, () => {
    const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="pf"]')];
    assert.deepEqual(radios.map((r) => r.value), ["all", "x", "tiktok", "web"], "one radio per platform in the log, none twice");
    const web = radios.find((r) => r.value === "web")!, all = radios.find((r) => r.value === "all")!;
    assert.equal(web.parentElement!.textContent, l === "de" ? "Nachrichtenseiten" : "News sites");
    const Ev = (document.defaultView as unknown as { Event: typeof Event }).Event;
    const pick = (on: HTMLInputElement, off: HTMLInputElement) => { off.checked = false; off.removeAttribute("checked"); on.checked = true; on.setAttribute("checked", ""); on.dispatchEvent(new Ev("change")); };
    pick(web, all);
    assert.deepEqual([...document.querySelectorAll("#posts .post")].map((p) => p.getAttribute("data-id")), ["web:a1", "web:c2", "web:c3"]);
    pick(all, web);
    assert.equal(document.querySelectorAll("#posts .post").length, LOG.length);
  });
}

test("the page ships with a news filter and the advertising section; there is no YouTube filter", () => {
  const html = readFileSync("ui/dashboard/dashboard.html", "utf8");
  const pf = [...html.matchAll(/<input type="radio" name="pf" value="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(pf, ["all", "x", "tiktok", "web"], "fixed entries of the platform filter");
  assert.match(html, /name="pf" value="web" \/><span data-i18n="dash\.pf\.web" data-pf="web">News sites<\/span>/);
  assert.doesNotMatch(html, /youtube/i);
  // the section sits right under the readout tiles, with its heading and the note in the page's own (English) text
  assert.match(html, /<section class="grid4">[\s\S]*?<\/section>\s*<section class="card" id="shown"/);
  for (const key of ["dash.ads.title", "dash.ads.note", "dash.ads.by"] as const) {
    assert.ok(html.includes(`data-i18n="${key}">${DICTS.en[key]}<`), key);
  }
  assert.equal(DICTS.en["dash.ads.note"], "Contra records what was shown to you, not why you were chosen. Banner ads on news pages are not recorded, only posts and articles.");
  assert.equal(DICTS.de["dash.ads.note"], "Contra hält fest, was dir gezeigt wurde, nicht warum gerade dir. Werbebanner auf Nachrichtenseiten werden nicht erfasst, nur Beiträge und Artikel.");
});

test("the export file carries the product's name (Contra), not the old one", () => {
  const src = readFileSync("ui/dashboard/dashboard.ts", "utf8");
  assert.match(src, /download: `contra-analyses-/);
  assert.doesNotMatch(src, /download: `fedo-/);
});
