/**
 * The tools page ("Fact-check a link or a sentence", "Check a picture for AI") and the popup's two views.
 * Pure rules first (ui/tools/tools-logic.ts), then the real tools.html and popup.html in linkedom with a fake `chrome`:
 * no browser, no network, no paid call.
 *   node --import tsx --test ui/test/tools.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { FIXTURE_PICTURE_ANSWERS, UI_PREFS_KEY, type OriginFinding, type PictureAnswer, type PictureCheck } from "@contracts";
import { DICTS, LANGS } from "../i18n";
import { answerLines } from "../picture-lines";
import { loadPrefs, onStorageChange, savePrefs } from "../prefs";
import { OVERLAY_CSS } from "../styles";
import { bytesToBase64, fitSize, lineText, parseInput, pictureLines } from "../tools/tools-logic";
import { installDom } from "./dom-env";

// ── parseInput ──────────────────────────────────────────────────────────────────────────
test("parseInput: a sentence is a claim, a link is a link, nothing is nothing", () => {
  assert.deepEqual(parseInput("  The city voted 31 to 12.  "), { kind: "claim", text: "The city voted 31 to 12." });
  assert.deepEqual(parseInput("https://www.thesun.co.uk/news/1/a-story/"), { kind: "url", url: "https://www.thesun.co.uk/news/1/a-story/" });
  assert.deepEqual(parseInput("HTTP://example.org"), { kind: "url", url: "http://example.org/" });
  assert.deepEqual(parseInput("example.org/page?x=1"), { kind: "url", url: "https://example.org/page?x=1" });
  assert.deepEqual(parseInput("www.thesun.co.uk"), { kind: "url", url: "https://www.thesun.co.uk/" });
  assert.deepEqual(parseInput(""), { kind: "empty" });
  assert.deepEqual(parseInput(" \n\t "), { kind: "empty" });
});

test("parseInput: only http(s) opens a tab; a sentence that starts with a link stays a sentence; a claim is cut at 600 characters", () => {
  // ONE token that is no link Contra can open is never a claim (these five lines pinned "claim": in Cloud mode that was a paid
  // fact-check of an address string; review finding tools-link-becomes-paid-claim)
  assert.deepEqual(parseInput("javascript:alert(1)"), { kind: "bad-url", text: "javascript:alert(1)" });
  assert.equal(parseInput("data:text/html,<b>x</b>").kind, "bad-url");
  assert.equal(parseInput("chrome://settings").kind, "bad-url");
  assert.equal(parseInput("https://").kind, "bad-url");
  assert.equal(parseInput("https://example.org/a says the moon is made of cheese").kind, "claim");
  assert.equal(parseInput("Nope.").kind, "bad-url");
  for (const bad of ["chrome://extensions", "ftp://example.com/x", "htps://example.com/a", "localhost:3000", "hello", "3.5", "U.S.A", "2+2=5", "example", "a.b"]) {
    assert.equal(parseInput(bad).kind, "bad-url", bad);
  }
  // bare addresses the old pattern refused: a host in another script, a port, a query or a fragment right after the host
  assert.deepEqual(parseInput("example.org:8080/a"), { kind: "url", url: "https://example.org:8080/a" });
  assert.deepEqual(parseInput("thesun.co.uk?utm=1"), { kind: "url", url: "https://thesun.co.uk/?utm=1" });
  assert.deepEqual(parseInput("example.com#frag"), { kind: "url", url: "https://example.com/#frag" });
  assert.equal(parseInput("münchen.de/artikel").kind, "url");
  assert.match((parseInput("münchen.de/artikel") as { url: string }).url, /^https:\/\/(xn--mnchen-3ya|münchen)\.de\/artikel$/);
  // a sentence in a script without blanks is still a sentence
  assert.equal(parseInput("地球は平らです。").kind, "claim");
  const long = parseInput("a ".repeat(350));
  assert.equal(long.kind, "claim");
  assert.equal(long.kind === "claim" && long.text.length, 600);
});

// ── fitSize, bytesToBase64 ──────────────────────────────────────────────────────────────
test("fitSize: the longest edge is at most the limit, a small picture is never enlarged", () => {
  assert.deepEqual(fitSize(4000, 3000, 1024), { w: 1024, h: 768 });
  assert.deepEqual(fitSize(3000, 4000, 1024), { w: 768, h: 1024 });
  assert.deepEqual(fitSize(640, 480, 1024), { w: 640, h: 480 });
  assert.deepEqual(fitSize(1024, 1024, 1024), { w: 1024, h: 1024 });
  assert.deepEqual(fitSize(10000, 2, 1024), { w: 1024, h: 1 }, "never 0 pixels");
});

test("bytesToBase64: 100,000 bytes survive the round trip", () => {
  const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 31 + (i >> 8)) & 255);
  const b64 = bytesToBase64(bytes);
  assert.match(b64, /^[A-Za-z0-9+/]+=*$/);
  assert.deepEqual(new Uint8Array(Buffer.from(b64, "base64")), bytes);
  assert.equal(bytesToBase64(new Uint8Array(0)), "");
});

// ── pictureLines ────────────────────────────────────────────────────────────────────────
const UNKNOWN: PictureCheck["verdict"] = { mediaIndex: 0, type: "image", aiScore: 0, label: "unknown", provider: "vision" };
const check = (c: Partial<PictureCheck>): PictureCheck => ({ estimate: "not_checked", verdict: UNKNOWN, ...c });
const origin = (findings: OriginFinding[], hasMetadata = true): PictureCheck["origin"] => ({ format: "jpeg", hasMetadata, findings });
const keys = (c: PictureCheck) => pictureLines(c).map((l) => l.key);

test("pictureLines, Local mode: the origin row comes first, then why no model looked", () => {
  const lines = pictureLines(check({ why: "needs-cloud", origin: origin([{ source: "iptc", claim: "ai_generated" }]) }));
  assert.deepEqual(lines.map((l) => [l.tone, l.key, l.note]), [
    ["fact", "tools.pic.origin.iptcAi", "tools.pic.origin.note"],
    ["none", "tools.pic.why.needs-cloud", undefined],
  ]);
});

test("pictureLines: a fact from the file and a model that found nothing are BOTH shown, the fact first", () => {
  const lines = pictureLines(check({ estimate: "no_signs", origin: origin([{ source: "c2pa", claim: "present" }, { source: "c2pa", claim: "ai_generated" }]) }));
  assert.deepEqual(lines.map((l) => [l.tone, l.key, l.note]), [
    ["fact", "tools.pic.origin.c2paAi", "tools.pic.origin.note"],
    ["estimate", "media.none", "media.hint"],
  ]);
});

test("pictureLines: signs name at most two places; the 'can be wrong' note stands under the block", () => {
  const signs = [{ where: "left hand", what: "Six fingers." }, { where: "sign in the back", what: "Letters melt." }, { where: "third", what: "ignored" }];
  const lines = pictureLines(check({ estimate: "signs", signs }));
  assert.deepEqual(lines.map((l) => [l.tone, l.key]), [["estimate", "media.estimate"], ["estimate", "tools.pic.where"], ["estimate", "tools.pic.where"]]);
  assert.deepEqual(lines.map((l) => l.note), [undefined, undefined, "media.hint"]);
  assert.deepEqual(lines[1]!.vars, { where: "left hand", what: "Six fingers." });
  assert.equal(lineText(lines[2]!, "de").text, "Wo: sign in the back. Letters melt.");
  // signs without a list: the headline alone carries the note
  assert.deepEqual(pictureLines(check({ estimate: "signs" })).map((l) => [l.key, l.note]), [["media.estimate", "media.hint"]]);
  assert.equal(pictureLines(check({ estimate: "signs", signs })).some((l) => l.key.startsWith("tools.pic.origin")), false, "no origin row without origin data");
});

test("pictureLines: cannot tell, a bad file, a missing or unknown reason", () => {
  assert.deepEqual(pictureLines(check({ estimate: "cannot_tell" })).map((l) => [l.tone, l.key]), [["none", "tools.pic.cannotTell"]]);
  assert.deepEqual(pictureLines(check({ why: "bad-file" })).map((l) => [l.tone, l.key]), [["none", "tools.pic.why.bad-file"]]);
  assert.deepEqual(keys(check({})), ["tools.pic.why.no-answer"]);
  assert.deepEqual(keys(check({ why: "surprise" as PictureCheck["why"] })), ["tools.pic.why.no-answer"]);
  assert.deepEqual(keys(check({ estimate: "surprise" as PictureCheck["estimate"] })), ["tools.pic.why.no-answer"]);
  for (const why of ["off", "feature-off", "needs-cloud", "setup", "bad-file", "no-answer"] as const) assert.deepEqual(keys(check({ why })), [`tools.pic.why.${why}`]);
});

test("pictureLines, origin rows: the first matching row over all findings", () => {
  const row = (findings: OriginFinding[], hasMetadata = true) => pictureLines(check({ estimate: "cannot_tell", origin: origin(findings, hasMetadata) }))[0]!;
  assert.equal(row([{ source: "c2pa", claim: "ai_edited" }]).key, "tools.pic.origin.c2paEdit");
  assert.equal(row([{ source: "iptc", claim: "ai_edited" }]).key, "tools.pic.origin.iptcEdit", "not iptcAi");
  assert.equal(row([{ source: "iptc", claim: "capture" }, { source: "iptc", claim: "ai_edited" }, { source: "c2pa", claim: "ai_generated" }]).key, "tools.pic.origin.c2paAi", "order of the table, not of the findings");
  // a generator trace is a fact, with the tool the file names
  const tool = row([{ source: "c2pa", claim: "present" }, { source: "generator", claim: "ai_generated", tool: "ComfyUI" }]);
  assert.deepEqual([tool.tone, tool.key, tool.vars, tool.note], ["fact", "tools.pic.origin.tool", { tool: "ComfyUI" }, "tools.pic.origin.note"]);
  assert.equal(lineText(tool, "en").text, "This file carries settings from an AI image tool: ComfyUI");
  const unnamed = row([{ source: "generator", claim: "present" }]);
  assert.equal(lineText(unnamed, "en").text, "This file carries settings from an AI image tool: not named");
  assert.equal(lineText(unnamed, "de").text, "Diese Datei enthält Einstellungen eines KI-Bildwerkzeugs: nicht genannt");
  // origin data without an AI mention: neutral, and never "carries no origin data"
  const meta = row([{ source: "iptc", claim: "capture" }], true);
  assert.deepEqual([meta.tone, meta.key, meta.note], ["neutral", "tools.pic.origin.metaNoAi", undefined]);
  assert.equal(row([{ source: "iptc", claim: "screen_capture" }]).key, "tools.pic.origin.metaNoAi");
  assert.equal(row([{ source: "c2pa", claim: "screen_capture" }]).key, "tools.pic.origin.noAi");
  assert.equal(row([{ source: "iptc", claim: "capture" }, { source: "c2pa", claim: "present" }]).key, "tools.pic.origin.noAi");
  assert.equal(row([], true).key, "tools.pic.origin.none");
  assert.equal(row([], false).key, "tools.pic.origin.none");
});

test("pictureLines, extras: a screenshot or meme gets its hint, a visible mark is quoted", () => {
  const lines = pictureLines(check({ estimate: "no_signs", kind: "screenshot", mark: " Sora " }));
  assert.deepEqual(lines.map((l) => l.key), ["media.none", "tools.pic.screenshot", "tools.pic.mark"]);
  assert.deepEqual(lines[2]!.vars, { mark: "Sora" });
  assert.equal(lineText(lines[2]!, "en").text, "A visible mark in the picture reads: “Sora”");
  assert.deepEqual(keys(check({ estimate: "signs", kind: "meme" })), ["media.estimate", "tools.pic.screenshot"]);
  assert.deepEqual(keys(check({ estimate: "no_signs", kind: "photo", mark: "  " })), ["media.none"]);
});

// ── pictureLines with the answer of a check the reader started (`explain`, 2026-12-09) ──────
const withAnswer = (answer: PictureAnswer, c: Partial<PictureCheck> = {}): PictureCheck => check({ estimate: "cannot_tell", answer, ...c });
const toneKey = (lines: { tone: string; key: string }[]) => lines.map((l) => [l.tone, l.key]);

test("pictureLines with an answer: the headline first, then exactly the lines of the Details card", () => {
  const probably = FIXTURE_PICTURE_ANSWERS.probably;
  const lines = pictureLines(withAnswer(probably), "en");
  assert.deepEqual([lines[0]!.tone, lines[0]!.key], ["estimate", "pc.probably"]);
  assert.deepEqual(lines.slice(1).map((l) => l.key), answerLines(probably, "en", "file").map((l) => l.key));
  assert.deepEqual(lines.slice(1), answerLines(probably, "en", "file"), "the card's lines for a file, unchanged");
  // a file has no post: no "there is no label and no statement" (nothing was read that could carry one) and no "no post read" either
  for (const a of Object.values(FIXTURE_PICTURE_ANSWERS)) assert.equal(pictureLines(withAnswer(a), "de").some((l) => l.key.startsWith("pc.ev.")), false);
  assert.deepEqual(toneKey(pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.yesMark), "en")).slice(0, 2), [["fact", "pc.yes"], ["fact", "media.said.mark"]]);
  assert.deepEqual(toneKey(pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.cannotTell), "en"))[0], ["none", "pc.cannot"]);
  // the older fields of the same check (estimate, kind, mark) add no line of the old path
  const old = pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.probablyMark, { estimate: "no_signs", kind: "screenshot", mark: "Grok" }), "en");
  assert.equal(old.some((l) => l.key === "media.none" || l.key === "tools.pic.screenshot" || l.key === "tools.pic.mark"), false);
  // the reader's language reaches the card's lines (quotation marks); without one it is English
  const quote = (lang?: "en" | "de") => pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.probablyMark), lang).find((l) => l.key === "pc.look.mark1")!.vars!.quote;
  assert.deepEqual([quote("de"), quote("en"), quote()], ["„Grok“", "“Grok”", "“Grok”"]);
});

test("pictureLines with an answer: the file's origin row comes first unless the evidence already names the file", () => {
  const none = pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.probably, { origin: { format: "png", hasMetadata: false, findings: [] } }), "en");
  assert.deepEqual(toneKey(none).slice(0, 2), [["neutral", "tools.pic.origin.none"], ["estimate", "pc.probably"]]);
  const edited = pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.cannotTell, { origin: origin([{ source: "c2pa", claim: "ai_edited" }]) }), "en");
  assert.deepEqual(toneKey(edited).slice(0, 2), [["fact", "tools.pic.origin.c2paEdit"], ["none", "pc.cannot"]], "an AI-editing mention is no evidence, but it is still shown");
  // evidence from the file itself: NO separate origin row, the headline is "Yes", the file is named once (by the evidence line)
  const fromFile: PictureAnswer = { outcome: "yes", evidence: [{ by: "file-iptc" }], looks: [] };
  const iptc = pictureLines(withAnswer(fromFile, { origin: origin([{ source: "iptc", claim: "ai_generated" }]) }), "en");
  assert.deepEqual(toneKey(iptc), [["fact", "pc.yes"], ["fact", "tools.pic.origin.iptcAi"], ["none", "pc.look.nobody"]]);
});

test("pictureLines with an answer: not checked says why, the timeout names 10 seconds", () => {
  const notChecked = (why: unknown): PictureAnswer => ({ outcome: "not_checked", why: why as PictureAnswer["why"], evidence: [], looks: [] });
  assert.deepEqual(toneKey(pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.needsCloud), "en")), [["none", "tools.pic.why.needs-cloud"]]);
  const timeout = pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.timeout), "en");
  assert.deepEqual(toneKey(timeout), [["none", "pc.why.timeout"]]);
  assert.deepEqual(timeout[0]!.vars, { s: 10 });
  assert.equal(lineText(timeout[0]!, "en").text, "No answer within 10 seconds");
  assert.equal(lineText(timeout[0]!, "de").text, "Keine Antwort in 10 Sekunden");
  assert.deepEqual(keys(withAnswer(notChecked("limit"))), ["pc.why.limit"]);
  for (const why of ["off", "feature-off", "setup", "bad-file", "no-answer"] as const) assert.deepEqual(keys(withAnswer(notChecked(why))), [`tools.pic.why.${why}`]);
  for (const why of ["page-limit", undefined, "surprise", "toString"]) assert.deepEqual(keys(withAnswer(notChecked(why))), ["tools.pic.why.no-answer"], String(why));
  assert.equal(keys(withAnswer({ ...notChecked(undefined), outcome: "surprise" as PictureAnswer["outcome"] }))[0], "tools.pic.why.no-answer", "an unknown outcome is no outcome");
});

test("pictureLines with an answer: a note gets its own placeholders (the small test's numbers)", () => {
  const card = pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.cannotTell), "en");
  const none = card.find((l) => l.key === "pc.look.none")!;
  assert.deepEqual(none.noteVars, { missed: 42, ai: 50 });
  assert.match(lineText(none, "en").note!, /In our small test, 42 of 50 AI-made pictures got exactly this answer/);
  assert.match(lineText(none, "de").note!, /42 von 50 KI-Bildern/);
  const signs = pictureLines(withAnswer(FIXTURE_PICTURE_ANSWERS.probably), "de").find((l) => l.note === "pc.look.probNote")!;
  assert.match(lineText(signs, "de").note!, /bei 0 von 50 gewöhnlichen und 1 von 20 ungewöhnlichen echten Fotos falsch/);
});

test("pictureLines WITHOUT an answer: exactly the old lines, whatever the language", () => {
  const olds: PictureCheck[] = [
    check({ estimate: "signs", signs: [{ where: "a", what: "b" }], kind: "meme", mark: "x", origin: origin([{ source: "generator", claim: "ai_generated" }]) }),
    check({ estimate: "no_signs", origin: origin([]) }), check({ estimate: "cannot_tell" }), check({ why: "needs-cloud" }), check({}),
  ];
  for (const c of olds) for (const lang of LANGS) assert.deepEqual(pictureLines(c, lang), pictureLines(c), lang);
  assert.equal(olds.flatMap((c) => pictureLines(c)).some((l) => l.key.startsWith("pc.")), false, "no line of the new check");
});

test("picture wording: C2PA rows say 'mention', every key exists in both languages, no percentage and no verdict word in the new texts", () => {
  for (const k of ["tools.pic.origin.c2paAi", "tools.pic.origin.c2paEdit"] as const) {
    assert.match(DICTS.en[k], /mention/);
    assert.doesNotMatch(DICTS.en[k], /say:/);
    assert.match(DICTS.de[k], /erwähnen/);
    assert.doesNotMatch(DICTS.de[k], /sagen:/);
  }
  const all: PictureCheck[] = [
    check({ estimate: "signs", signs: [{ where: "a", what: "b" }], kind: "meme", mark: "x", origin: origin([{ source: "generator", claim: "ai_generated" }]) }),
    check({ estimate: "no_signs", origin: origin([]) }), check({ estimate: "cannot_tell", origin: origin([{ source: "c2pa", claim: "present" }]) }),
    check({ origin: origin([{ source: "iptc", claim: "capture" }]) }), check({ origin: origin([{ source: "c2pa", claim: "ai_generated" }]) }),
    check({ origin: origin([{ source: "c2pa", claim: "ai_edited" }]) }), check({ origin: origin([{ source: "iptc", claim: "ai_generated" }]) }),
    check({ origin: origin([{ source: "iptc", claim: "ai_edited" }]) }),
    ...(["off", "feature-off", "needs-cloud", "setup", "bad-file", "no-answer"] as const).map((why) => check({ why })),
  ];
  const seen = new Set<string>();
  for (const c of all) for (const l of pictureLines(c)) { seen.add(l.key); if (l.note) seen.add(l.note); }
  assert.ok(seen.size >= 22, `only ${seen.size} keys reached`);
  for (const lang of LANGS) {
    for (const k of seen) assert.ok(k in DICTS[lang] && DICTS[lang][k as keyof typeof DICTS.en].trim(), `${lang}: ${k}`);
    for (const [k, s] of Object.entries(DICTS[lang])) {
      if (!k.startsWith("tools.") && !k.startsWith("popup.page") && !k.startsWith("popup.reason") && k !== "dash.scam" && k !== "dash.scamHint" && k !== "dash.hiddenAdsHint") continue;
      assert.doesNotMatch(s, /\d\s?%|\bfake\b|\breal\b|\becht/i, `${lang}: ${k}`);
      assert.doesNotMatch(s, /Fedo/, `${lang}: ${k} names the old product`);
    }
  }
  assert.match(DICTS.en["dash.scam"], /^Possible /);
  assert.match(DICTS.de["dash.scam"], /^Mögliche /);
});

// ── popup.html: two views, every old control still there ────────────────────────────────
/** The pages log which path they took (console.debug) and what failed (console.error): expected here, kept out of the test output. */
function muteLogs() {
  const { debug, error } = console;
  console.debug = console.error = () => {};
  return { restore() { console.debug = debug; console.error = error; } };
}

test("popup: MAIN and SETTINGS in one page; the old controls exist exactly once", () => {
  const { document } = parseHTML(readFileSync("ui/popup/popup.html", "utf8"));
  const main = document.getElementById("viewMain")!, settings = document.getElementById("viewSettings")!;
  assert.ok(main && settings, "both containers");
  assert.equal(main.tagName, "MAIN");
  assert.equal(settings.tagName, "SECTION");
  assert.ok(settings.hasAttribute("hidden") && !main.hasAttribute("hidden"), "the popup opens on MAIN");
  const once = (sel: string) => { const n = document.querySelectorAll(sel).length; assert.equal(n, 1, `${sel}: ${n} times`); };

  for (const id of ["lang", "openSettings", "enabled", "pageLine", "checkPage", "checkMsg", "toolLink", "toolPicture", "open"]) {
    once(`#${id}`);
    assert.ok(main.querySelector(`#${id}`), `#${id} is in the main view`);
  }
  // the four actions, in this order
  assert.deepEqual([...main.querySelectorAll("button.btn")].map((b) => b.id), ["checkPage", "toolLink", "toolPicture", "open"]);
  assert.equal(main.querySelector("#pageLine")!.getAttribute("role"), "status");
  assert.equal(main.querySelector("h1")!.textContent, "Contra");

  // "How to use Contra" (2026-12-09): three lines in the main view, under the actions and above the tagline; nothing in it to press
  const how = main.querySelector("ol.how")!;
  assert.ok(how, "ol.how in the main view");
  once("ol.how");
  assert.equal(how.querySelectorAll('li[data-i18n^="popup.how."]').length, 3);
  assert.deepEqual([...how.querySelectorAll("li")].map((li) => li.getAttribute("data-i18n")), ["popup.how.scroll", "popup.how.top", "popup.how.point"]);
  assert.equal(how.getAttribute("aria-labelledby"), "howTitle");
  assert.equal(main.querySelector("#howTitle")!.getAttribute("data-i18n"), "popup.how.title");
  assert.equal(how.querySelector("button, a, input, select"), null, "nothing to press in the how-to block");
  assert.equal(how.nextElementSibling!.getAttribute("data-i18n"), "common.tagline");
  assert.equal(main.querySelector("#howTitle")!.previousElementSibling, main.querySelector(".acts"));
  assert.deepEqual([...main.querySelectorAll("button.btn")].map((b) => b.id), ["checkPage", "toolLink", "toolPicture", "open"], "still the four actions");

  for (const id of ["closeSettings", "colorBlind", "calmMode", "hideScam", "minScore", "threshold", "reset", "analyzed", "withSignals", "ratio", "dist", "legend", "newsSitesSub",
    "marks", "marksLegend", "slopMode", "slopModeSub", "picturesToday", "speechToday", "topPill"]) {
    once(`#${id}`);
    assert.ok(settings.querySelector(`#${id}`), `#${id} is in the settings view`);
  }
  // Contra round 2: the slop checkbox and its "(≥ 85%)" became a three-way choice; marks and the experimental badge are new
  assert.equal(document.querySelector("#slopCover, #slopMin"), null);
  const options = (id: string) => [...settings.querySelectorAll(`#${id} option`)].map((o) => [o.getAttribute("value"), o.getAttribute("data-i18n")]);
  assert.deepEqual(options("marks"), [["always", "popup.marks.always"], ["open", "popup.marks.open"], ["off", "popup.marks.off"]]);
  assert.deepEqual(options("slopMode"), [["off", "popup.slopMode.off"], ["label", "popup.slopMode.label"], ["collapse", "popup.slopMode.cover"]]);
  for (const id of ["marks", "slopMode"]) assert.ok(settings.querySelector(`label[for="${id}"]`)!.textContent!.trim(), `#${id} has a visible label`);
  // the experimental "AI?" badge switch is gone (2026-12-09): the reader starts a picture check on the picture itself
  assert.ok(document.querySelector("#aiEstimateBadge, #estimateLine, #estimateSub") === null, "no switch, line or sub-line of the old badge");
  assert.doesNotMatch(settings.textContent!, /≥\s?85/);
  for (const f of ["factCheck", "mediaCheck", "reddit", "facebook", "instagram", "webPages", "newsSites"]) {
    once(`input[data-feature="${f}"]`);
    assert.ok(settings.querySelector(`input[data-feature="${f}"]`), `${f} is in the settings view`);
  }
  const radios = (name: string) => [...settings.querySelectorAll(`input[type="radio"][name="${name}"]`)].map((r) => r.getAttribute("value"));
  assert.deepEqual(radios("theme"), ["system", "light", "dark"]);
  // the "Top right" radio is gone (2026-12-09): it became the pill at the top, switched by #topPill; "Under each post" comes first
  assert.deepEqual(radios("layout"), ["strip", "buddy", "focus"]);
  assert.deepEqual(radios("mode"), ["local", "cloud"]);
  assert.equal(document.querySelectorAll('input[type="radio"]').length, 8, "no radio outside the settings view");
  const topPill = settings.querySelector("#topPill")!;
  assert.equal(topPill.getAttribute("type"), "checkbox");
  assert.equal(settings.querySelector(`#${topPill.getAttribute("aria-labelledby")}`)!.getAttribute("data-i18n"), "popup.topPill");
  assert.equal(topPill.closest(".line")!.nextElementSibling!.querySelector("#colorBlind") !== null, true, "the switch sits right before the colour-blind line");
  // every id in the page is unique
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate id");
});

test("popup: the live line words the tab's answer, a failed page check words its code, gear and Escape switch the views", async () => {
  const { document, window } = installDom(readFileSync("ui/popup/popup.html", "utf8").replace(/\sdata-i18n(-[a-z]+)?="[^"]*"/g, ""));
  const g = globalThis as Record<string, unknown>;
  const before = { chrome: g.chrome, navigator: Object.getOwnPropertyDescriptor(g, "navigator"), setInterval: g.setInterval };
  const logs = muteLogs();
  let tick: (() => void) | undefined;
  g.setInterval = ((fn: () => void, ms: number) => { assert.equal(ms, 1000); tick = fn; return 1; }) as unknown as typeof setInterval;
  let enabled = true;
  let tabAnswer: (() => unknown) | undefined = () => ({ platform: "web", analysed: 14, withSignals: 3, pending: 2, hidden: 1, auto: true });
  const asked: unknown[] = [], created: string[] = [], saved: Record<string, unknown>[] = [];
  let mode: "local" | "cloud" = "local";
  const stored: Record<string, unknown> = {};
  const storageListeners: ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
  let closed = 0;
  (window as unknown as { close(): void }).close = () => { closed++; };
  g.chrome = {
    storage: {
      local: { get: async (key?: string | string[]) => Object.fromEntries((typeof key === "string" ? [key] : Array.isArray(key) ? key : []).filter((k) => k in stored).map((k) => [k, stored[k]])), set: async (v: Record<string, unknown>) => { saved.push(v); Object.assign(stored, v); } },
      onChanged: { addListener(fn: (typeof storageListeners)[number]) { storageListeners.push(fn); }, removeListener() {} },
    },
    runtime: {
      getURL: (p: string) => `ext://contra/${p}`,
      sendMessage: async (req: { type: string; settings?: { enabled?: boolean; mode?: "local" | "cloud" } }) => {
        if (req.type === "fedo/setSettings" && typeof req.settings?.enabled === "boolean") enabled = req.settings.enabled;
        if (req.type === "fedo/setSettings" && req.settings?.mode) mode = req.settings.mode;
        if (req.type === "fedo/getSettings" || req.type === "fedo/setSettings") return { ok: true, data: { enabled, minScore: 0.5, mode } };
        if (req.type === "fedo/analyzeActiveTab") return { ok: true, data: { injected: false, reason: "This is a browser page.", code: "no-page" } };
        return { ok: false, error: "not in this test" };
      },
    },
    tabs: {
      query: async () => [{ id: 7 }],
      sendMessage: async (id: number, req: unknown) => { asked.push([id, req]); if (!tabAnswer) throw new Error("Receiving end does not exist."); return tabAnswer(); },
      create: (o: { url: string }) => { created.push(o.url); },
    },
  };
  Object.defineProperty(g, "navigator", { value: { language: "en-US" }, configurable: true });
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
  const $ = (id: string) => document.getElementById(id) as HTMLElement;
  const fire = (el: { dispatchEvent(ev: Event): boolean }, type: string, extra: object = {}) => el.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), extra));
  // linkedom's <select> has a read-only `value`; the popup writes the chosen language into it
  Object.defineProperty($("lang"), "value", { value: "auto", writable: true });
  try {
    await import("../popup/popup");
    await settle();
    assert.ok(tick, "the live line is refreshed once a second");
    assert.deepEqual(asked[0], [7, { type: "fedo/pageStatus" }]);
    assert.equal($("pageLine").textContent, "This page: 14 analyzed · 3 with signals · 2 in progress · 1 hidden\nContra checks this site automatically.");

    // nothing pending, nothing hidden, not an automatic site: the plain line
    tabAnswer = () => ({ platform: "x", analysed: 5, withSignals: 0, pending: 0 });
    tick!(); await settle();
    assert.equal($("pageLine").textContent, "This page: 5 analyzed · 0 with signals");
    // a content script that runs no scraper here, and a tab without a content script: "not running yet"
    tabAnswer = () => ({ platform: null, analysed: 0, withSignals: 0, pending: 0 });
    tick!(); await settle();
    assert.equal($("pageLine").textContent, DICTS.en["popup.page.none"]);
    tabAnswer = undefined;
    tick!(); await settle();
    assert.equal($("pageLine").textContent, DICTS.en["popup.page.none"]);

    // switched off: said at once, and the tab is not asked any more
    const sw = $("enabled") as HTMLInputElement;
    sw.checked = false;
    fire(sw, "change");
    await settle();
    const n = asked.length;
    tick!(); await settle();
    assert.equal($("pageLine").textContent, DICTS.en["popup.page.off"]);
    assert.equal(asked.length, n);

    // "Check this page" failed: the code is worded, the background's English sentence is never printed
    fire($("checkPage"), "click");
    await settle();
    assert.equal($("checkMsg").textContent, "Could not check this page: this is a browser or extension page");

    // the two views
    const hidden = (id: string) => ($(id) as HTMLElement & { hidden: boolean }).hidden === true || $(id).hasAttribute("hidden");
    assert.deepEqual([hidden("viewMain"), hidden("viewSettings")], [false, true]);
    fire($("openSettings"), "click");
    assert.deepEqual([hidden("viewMain"), hidden("viewSettings")], [true, false]);
    fire(document, "keydown", { key: "Escape" });
    assert.deepEqual([hidden("viewMain"), hidden("viewSettings")], [false, true]);
    fire($("openSettings"), "click");
    fire($("closeSettings"), "click");
    assert.deepEqual([hidden("viewMain"), hidden("viewSettings")], [false, true]);

    // the scam-link switch is on by default and saved as a ui preference; the sub-line of the news switch names the site and what leaves the browser
    const scam = $("hideScam") as HTMLInputElement;
    assert.equal(scam.checked, true);
    scam.checked = false;
    fire(scam, "change");
    await settle();
    assert.equal((Object.values(saved.at(-1)!)[0] as { hideScam?: boolean }).hideScam, false);
    assert.match($("newsSitesSub").textContent!, /www\.thesun\.co\.uk.*In Cloud mode their text goes to the AI service, a picture only when you press “Check for AI” on it\./);

    // ── Contra round 2: marks, slop mode, pictures checked today (the experimental "AI?" switch is gone since 2026-12-09) ──
    const lastPrefs = () => stored["fedo.ui.prefs"] as Record<string, unknown>;
    const selected = (id: string) => [...$(id).querySelectorAll("option")].filter((o) => (o as HTMLOptionElement).selected).map((o) => o.getAttribute("value"));
    const pick = (id: string, value: string) => {
      ($(id).querySelector(`option[value="${value}"]`) as HTMLOptionElement).selected = true;
      fire($(id), "change");
    };
    // nothing stored: marks "always", slop "collapse" (label, and a cover for link pushers)
    assert.deepEqual(selected("marks"), ["always"]);
    assert.deepEqual(selected("slopMode"), ["collapse"]);
    assert.match($("marksLegend").innerHTML, /<span/, "the legend shows samples");
    assert.equal($("marksLegend").classList.contains("away"), false);
    const legendBefore = $("marksLegend").innerHTML;
    pick("marks", "off"); await settle();
    assert.equal(lastPrefs().marks, "off");
    assert.equal($("marksLegend").classList.contains("away"), true, "hidden, but it keeps its room (no jump)");
    assert.equal($("marksLegend").innerHTML, legendBefore);
    assert.equal($("marksLegend").hasAttribute("hidden"), false);
    pick("marks", "open"); await settle();
    assert.deepEqual([lastPrefs().marks, $("marksLegend").classList.contains("away")], ["open", false]);
    // slop mode: the old boolean is kept in step
    pick("slopMode", "off"); await settle();
    assert.deepEqual([lastPrefs().slopMode, lastPrefs().slopCover], ["off", false]);
    pick("slopMode", "label"); await settle();
    assert.deepEqual([lastPrefs().slopMode, lastPrefs().slopCover], ["label", true]);
    assert.deepEqual(selected("slopMode"), ["label"]);
    // Local mode: no picture count is shown
    assert.equal($("picturesToday").textContent, "");
    assert.equal($("speechToday").textContent, "");
    // Cloud mode: the count reads the background's key, also before it was ever written
    const cloud = document.querySelector('input[name="mode"][value="cloud"]') as unknown as HTMLInputElement;
    cloud.checked = true;
    fire(cloud, "change"); await settle();
    assert.equal($("picturesToday").textContent, "Pictures checked today: 0 of 600");
    assert.equal($("speechToday").textContent, "", "no video was heard yet: no line");
    // saving one preference keeps the others; the removed "AI?" switch is written as false (2026-12-09)
    const full = $("fullLine") as HTMLInputElement;
    full.checked = true;
    fire(full, "change"); await settle();
    assert.equal(lastPrefs().fullLine, true);
    assert.equal(lastPrefs().slopMode, "label", "saving one preference keeps the others");
    assert.equal(lastPrefs().aiEstimateBadge, false);
    const { budgetLine, localDay, speechLine } = await import("../popup/popup");
    for (const fn of storageListeners) fn({ "fedo.pictures.day": { newValue: { day: localDay(), used: 37, limit: 600 } } }, "local");
    assert.equal($("picturesToday").textContent, "Pictures checked today: 37 of 600");
    for (const fn of storageListeners) fn({ "fedo.pictures.day": { newValue: { day: localDay(), used: 600, limit: 600 } } }, "local");
    assert.equal($("picturesToday").textContent, "Daily picture limit reached (600). Until tomorrow pictures are not checked and text inside pictures is not read.");

    // budgetLine, the pure rule
    assert.equal(budgetLine(undefined, "2026-12-08", "en"), "Pictures checked today: 0 of 600");
    assert.equal(budgetLine({ day: "2026-12-07", used: 412, limit: 600 }, "2026-12-08", "en"), "Pictures checked today: 0 of 600", "yesterday's record");
    assert.equal(budgetLine({ day: "2026-12-08", used: 37, limit: 600 }, "2026-12-08", "en"), "Pictures checked today: 37 of 600");
    assert.equal(budgetLine({ day: "2026-12-08", used: 37, limit: 600 }, "2026-12-08", "de"), "Heute geprüfte Bilder: 37 von 600");
    assert.match(budgetLine({ day: "2026-12-08", used: 600, limit: 600 }, "2026-12-08", "en"), /^Daily picture limit reached \(600\)\..*not checked.*not read/);
    assert.match(budgetLine({ day: "2026-12-08", used: 600, limit: 600 }, "2026-12-08", "de"), /^Tageslimit für Bilder erreicht \(600\)/);
    assert.equal(budgetLine({ day: "2026-12-08", used: 5, limit: 200 }, "2026-12-08", "en"), "Pictures checked today: 5 of 200", "the stored ceiling");
    for (const bad of [null, "x", 7, [], { day: "2026-12-08" }, { day: "2026-12-08", used: "37", limit: Number.NaN }, { day: "2026-12-08", used: -3, limit: 0 }]) {
      assert.equal(budgetLine(bad, "2026-12-08", "en"), "Pictures checked today: 0 of 600", JSON.stringify(bad));
    }
    // ── video speech heard today: the line under the picture count, from the background's own key ──
    assert.equal($("speechToday").getAttribute("role"), "status");
    assert.equal($("picturesToday").nextElementSibling, $("speechToday"), "right under the pictures line");
    for (const fn of storageListeners) fn({ "fedo.speech.day": { newValue: { day: localDay(), usedSec: 754.6, limitSec: 3600 } } }, "local");
    assert.equal($("speechToday").textContent, "Video speech heard today: 12 of 60 min");
    assert.match($("picturesToday").textContent!, /^Daily picture limit reached/, "the pictures line is left alone");
    for (const fn of storageListeners) fn({ "fedo.speech.day": { newValue: { day: localDay(), usedSec: 3600, limitSec: 3600 } } }, "local");
    assert.equal($("speechToday").textContent, "Daily limit for video speech reached (60 min). It starts again tomorrow.");
    for (const fn of storageListeners) fn({ "fedo.speech.day": { newValue: { day: "2026-01-01", usedSec: 3600, limitSec: 3600 } } }, "local");
    assert.equal($("speechToday").textContent, "Video speech heard today: 0 of 60 min", "a record of another day");
    // Local mode: no line; back in Cloud mode it is there again
    const local = document.querySelector('input[name="mode"][value="local"]') as unknown as HTMLInputElement;
    local.checked = true;
    fire(local, "change"); await settle();
    assert.deepEqual([$("picturesToday").textContent, $("speechToday").textContent], ["", ""]);
    cloud.checked = true;
    fire(cloud, "change"); await settle();
    assert.equal($("speechToday").textContent, "Video speech heard today: 0 of 60 min");

    // speechLine, the pure rule
    assert.equal(speechLine(undefined, "2026-12-09", "en"), "", "nothing stored: no line");
    for (const none of [null, "x", 7, 0, false]) assert.equal(speechLine(none, "2026-12-09", "en"), "", JSON.stringify(none));
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 0, limitSec: 3600 }, "2026-12-09", "en"), "Video speech heard today: 0 of 60 min");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 59.9, limitSec: 3600 }, "2026-12-09", "en"), "Video speech heard today: 0 of 60 min", "minutes are rounded down");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 60, limitSec: 3600 }, "2026-12-09", "en"), "Video speech heard today: 1 of 60 min");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 3599.9, limitSec: 3600 }, "2026-12-09", "en"), "Video speech heard today: 59 of 60 min");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 754.6, limitSec: 3600 }, "2026-12-09", "de"), "Heute gehörte Video-Sprache: 12 von 60 Min.");
    assert.equal(speechLine({ day: "2026-12-08", usedSec: 3600, limitSec: 3600 }, "2026-12-09", "en"), "Video speech heard today: 0 of 60 min", "yesterday's record");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 3600, limitSec: 3600 }, "2026-12-09", "en"), "Daily limit for video speech reached (60 min). It starts again tomorrow.");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 3600, limitSec: 3600 }, "2026-12-09", "de"), "Tageslimit für Video-Sprache erreicht (60 Min.). Ab morgen geht es weiter.");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 4000, limitSec: 3600 }, "2026-12-09", "en"), "Daily limit for video speech reached (60 min). It starts again tomorrow.", "a count above the ceiling");
    assert.equal(speechLine({ day: "2026-12-09", usedSec: 300, limitSec: 1800 }, "2026-12-09", "en"), "Video speech heard today: 5 of 30 min", "the stored ceiling");
    for (const bad of [[], {}, { day: "2026-12-09" }, { day: "2026-12-09", usedSec: "754", limitSec: Number.NaN }, { day: "2026-12-09", usedSec: -3, limitSec: 0 }]) {
      assert.equal(speechLine(bad, "2026-12-09", "en"), "Video speech heard today: 0 of 60 min", JSON.stringify(bad));
    }

    assert.equal(localDay(new Date(2026, 11, 8, 23, 59)), "2026-12-08");
    assert.equal(localDay(new Date(2027, 0, 1, 0, 0)), "2027-01-01");

    // the two tools open the tools page in a tab
    fire($("toolLink"), "click");
    fire($("toolPicture"), "click");
    assert.deepEqual(created, ["ext://contra/tools.html#link", "ext://contra/tools.html#picture"]);
    assert.equal(closed, 2, "the popup closes itself");
  } finally {
    logs.restore();
    g.chrome = before.chrome;
    g.setInterval = before.setInterval;
    if (before.navigator) Object.defineProperty(g, "navigator", before.navigator);
  }
});

// ── prefs: the removed "AI?" switch (2026-12-09) ────────────────────────────────────────
test("prefs: a stored \"AI?\" switch is read as false and written back as false; the other stored prefs stay", async () => {
  const g = globalThis as Record<string, unknown>;
  const before = g.chrome;
  const stored: Record<string, unknown> = { [UI_PREFS_KEY]: { aiEstimateBadge: true, lang: "de" } };
  const listeners: ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
  g.chrome = {
    storage: {
      local: { get: async (k: string) => (k in stored ? { [k]: stored[k] } : {}), set: async (v: Record<string, unknown>) => { Object.assign(stored, v); } },
      onChanged: { addListener(fn: (typeof listeners)[number]) { listeners.push(fn); }, removeListener() {} },
    },
  };
  try {
    const p = await loadPrefs();
    assert.equal(p.aiEstimateBadge, false);
    assert.equal(p.lang, "de");
    await savePrefs({ marks: "off" });
    const saved = stored[UI_PREFS_KEY] as Record<string, unknown>;
    assert.equal(saved.aiEstimateBadge, false);
    assert.deepEqual([saved.marks, saved.lang], ["off", "de"]);
    // a change written by an older popup is read the same way
    let seen: boolean | undefined;
    const off = onStorageChange((c) => { seen = c.prefs?.aiEstimateBadge; });
    for (const fn of listeners) fn({ [UI_PREFS_KEY]: { newValue: { aiEstimateBadge: true } } }, "local");
    off();
    assert.equal(seen, false);
  } finally {
    g.chrome = before;
  }
});

// ── tools.html + tools.ts in a fake browser ─────────────────────────────────────────────
test("tools page: a sentence is checked in a card inside its own shadow root, a click made by script never starts a second check; a link is opened; a picture ends in sentences", async () => {
  // linkedom's `dataset` cannot map `i18n` back to `data-i18n` → the static texts (not under test here) stay English
  const { document, window } = installDom(readFileSync("ui/tools/tools.html", "utf8").replace(/\sdata-i18n(-[a-z]+)?="[^"]*"/g, ""));
  const g = globalThis as Record<string, unknown>;
  const before = { chrome: g.chrome, navigator: Object.getOwnPropertyDescriptor(g, "navigator") };
  const logs = muteLogs();
  const sent: { type: string; [k: string]: unknown }[] = [];
  let mode: "local" | "cloud" = "local";
  let pictureAnswer: (req: { picture: { original?: string } }) => unknown = () => ({ ok: false, error: "unset" });
  /** set: the fact-check answers only when this promise resolves (a check that is still running) */
  let holdFact: Promise<void> | undefined;
  g.chrome = {
    storage: { local: { get: async () => ({ "fedo.ui.prefs": { lang: "en" } }), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } },
    runtime: {
      sendMessage: async (req: { type: string; req?: { claim: string }; url?: string }) => {
        sent.push(req);
        if (req.type === "fedo/getSettings") return { ok: true, data: { enabled: true, minScore: 0.5, mode } };
        // the backend could not run the check: the card then offers "Try again"
        if (req.type === "fedo/factCheck" && holdFact) await holdFact;
        if (req.type === "fedo/factCheck") return { ok: true, data: { claim: req.req!.claim, verdict: "unverifiable", confidence: 0, summary: "", sources: [], checkedAt: 1, latencyMs: 1, status: "error" } };
        if (req.type === "fedo/checkLink") return { ok: true, data: { opened: true, started: false } };
        if (req.type === "fedo/checkPicture") return pictureAnswer(req as unknown as { picture: { original?: string } });
        return { ok: false, error: "not in this test" };
      },
    },
  };
  Object.defineProperty(g, "navigator", { value: { language: "en-US" }, configurable: true });
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
  const click = (el: Element, trusted = false) => {
    const ev = new window.Event("click", { bubbles: true });
    if (trusted) Object.defineProperty(ev, "isTrusted", { value: true }); // what only a real click of the reader has in a browser
    el.dispatchEvent(ev);
  };
  const count = (type: string) => sent.filter((m) => m.type === type).length;
  try {
    await import("../tools/tools");
    await settle();
    const input = document.getElementById("linkInput") as HTMLInputElement, go = document.getElementById("linkGo")!;
    const result = () => document.getElementById("linkResult")!.textContent!;
    const cardHost = () => document.querySelector("#linkCard > div") as HTMLElement | null;

    // nothing typed: nothing happens
    click(go);
    await settle();
    assert.equal(count("fedo/factCheck") + count("fedo/checkLink"), 0);

    // Local mode: explained, nothing sent
    input.value = "The city voted 31 to 12.";
    click(go);
    await settle();
    assert.equal(result(), DICTS.en["fc.needsCloud"]);
    assert.equal(count("fedo/factCheck"), 0);
    assert.ok(cardHost() === null, "no card in Local mode");

    // Cloud mode: one check, rendered in a shadow root whose first child is the overlay sheet
    mode = "cloud";
    click(go);
    await settle();
    assert.equal(count("fedo/factCheck"), 1);
    assert.deepEqual((sent.find((m) => m.type === "fedo/factCheck") as unknown as { req: unknown }).req, { claim: "The city voted 31 to 12.", lang: "en" });
    const root = cardHost()!.shadowRoot!;
    assert.ok(root, "the card has its own shadow root");
    const first = root.firstChild as Element;
    assert.equal(first.nodeName, "STYLE");
    assert.equal(first.textContent, OVERLAY_CSS);
    assert.ok(root.querySelector(".fc q.fc-claim")!.textContent!.includes("31 to 12"));
    assert.ok(document.querySelector("main .fc") === null, "the card is not in the page's own tree");

    // "Try again": a scripted click is ignored, a trusted one starts the same check again
    const retry = () => cardHost()!.shadowRoot!.querySelector("[data-fc-retry]")!;
    assert.ok(retry(), "an error result offers a retry");
    click(retry());
    await settle();
    assert.equal(count("fedo/factCheck"), 1, "an untrusted click starts no second check");
    click(retry(), true);
    await settle();
    assert.equal(count("fedo/factCheck"), 2, "the reader's own click does");

    // close: the card is gone
    click(cardHost()!.shadowRoot!.querySelector("[data-fc-close]")!);
    assert.ok(cardHost() === null, "close removes the card");

    // ── a check is paid: Enter twice in one tick, Enter / click / a held key while the same sentence is still being checked
    // → ONE request (review finding fc-paid-twice-tools; the Enter key never asked the disabled button) ──
    const enter = (repeat = false) => input.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Enter", repeat }));
    let release!: () => void;
    holdFact = new Promise<void>((r) => (release = r));
    const paid = count("fedo/factCheck");
    enter();
    enter();
    await settle();
    assert.equal(count("fedo/factCheck"), paid + 1, "two Enters in one tick start one check");
    assert.ok(cardHost()!.shadowRoot!.querySelector("[data-fc-deadline]"), "the check is still running");
    enter();
    click(go);
    await settle();
    assert.equal(count("fedo/factCheck"), paid + 1, "the same sentence is not sent again while its answer is on the way");
    assert.ok(cardHost(), "and the running card stays");
    release();
    await settle();
    holdFact = undefined;
    assert.ok(retry(), "the held check finished");
    // a held-down Enter key repeats: the repeats start nothing, also after the answer came
    enter(true);
    await settle();
    assert.equal(count("fedo/factCheck"), paid + 1, "a held-down Enter key starts nothing");
    // once the answer is there, asking again with a new press is the reader's choice
    enter();
    await settle();
    assert.equal(count("fedo/factCheck"), paid + 2);
    click(cardHost()!.shadowRoot!.querySelector("[data-fc-close]")!);
    const checksSoFar = count("fedo/factCheck");

    // Cloud mode, one token that is no link ("htps://…"): said on the page, and NOT sent to the paid fact-check
    const fcBefore = count("fedo/factCheck"), linkBefore = count("fedo/checkLink");
    input.value = "htps://example.com/a";
    click(go);
    await settle();
    assert.equal(result(), DICTS.en["tools.link.bad"]);
    assert.equal(count("fedo/factCheck"), fcBefore, "no fact-check for an address string");
    assert.equal(count("fedo/checkLink"), linkBefore, "and no tab");

    // a link: the background opens it; the sentence says what happens there (Contra does not run on that site by itself)
    input.value = "example.org/story";
    click(go);
    await settle();
    assert.deepEqual(sent.at(-1), { type: "fedo/checkLink", url: "https://example.org/story" });
    assert.equal(result(), DICTS.en["tools.link.openedOnly"]);
    assert.equal(count("fedo/factCheck"), checksSoFar, "a link is never sent to the fact-check");

    // ── a pasted picture: reduced copy + original bytes go to the check; the file's fact and the model's estimate are both shown ──
    const canvases: { width: number; height: number }[] = [];
    const realCreate = document.createElement.bind(document);
    (document as unknown as { createElement(tag: string): unknown }).createElement = (tag: string) => {
      if (tag !== "canvas") return realCreate(tag);
      const c = { width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL: (type: string) => `data:${type};base64,AAAA` };
      canvases.push(c);
      return c;
    };
    g.createImageBitmap = async (f: { broken?: boolean }) => { if (f.broken) throw new Error("cannot decode"); return { width: 2000, height: 1000, close() {} }; };
    const file = (over: object = {}) => ({ type: "image/png", size: 3, arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer, ...over });
    const paste = (f: object) => document.dispatchEvent(Object.assign(new window.Event("paste", { bubbles: true }), { clipboardData: { files: [f] } }));
    const pic = () => document.getElementById("picResult")!;
    const answer = { estimate: "signs", signs: [{ where: "<b>left hand</b>", what: "Six fingers." }], origin: { format: "png", hasMetadata: true, findings: [{ source: "c2pa", claim: "ai_generated" }] }, verdict: UNKNOWN };
    pictureAnswer = () => ({ ok: true, data: answer });
    paste(file());
    await settle();
    assert.deepEqual(canvases.at(-1) && [canvases.at(-1)!.width, canvases.at(-1)!.height], [1024, 512]);
    const { deadlineAt, ...picture } = (sent.at(-1) as unknown as { picture: { deadlineAt?: number } }).picture;
    assert.deepEqual(picture, { preview: "data:image/jpeg;base64,AAAA", original: "AQID", lang: "en", explain: true });
    assert.ok(typeof deadlineAt === "number" && deadlineAt > Date.now() && deadlineAt <= Date.now() + 10_000, "Cloud mode: the end of the 10 s countdown goes along");
    assert.equal(pic().querySelector("img.prev")!.getAttribute("src"), "data:image/jpeg;base64,AAAA");
    assert.deepEqual([...pic().querySelectorAll("p")].map((p) => p.textContent), [
      DICTS.en["tools.pic.origin.c2paAi"], DICTS.en["tools.pic.origin.note"],
      DICTS.en["media.estimate"], "Where: <b>left hand</b>. Six fingers.", DICTS.en["media.hint"],
    ]);
    assert.ok(pic().querySelector("b") === null, "text from the model is never HTML");
    assert.doesNotMatch(pic().textContent!, /\d\s?%/);

    // the call with the original bytes is rejected (message too large): once more without them, and the reader is told
    pictureAnswer = (req) => (req.picture.original ? { ok: false, error: "Message length exceeded" } : { ok: true, data: { estimate: "no_signs", verdict: UNKNOWN } });
    const n = count("fedo/checkPicture");
    paste(file());
    await settle();
    assert.equal(count("fedo/checkPicture"), n + 2);
    assert.deepEqual([...pic().querySelectorAll("p")].map((p) => p.textContent), [DICTS.en["media.none"], DICTS.en["media.hint"], DICTS.en["tools.pic.tooLarge"]]);

    // a file over 10 MB: its bytes are not sent, and the reader is told that the origin data was not read. Local mode (no model
    // looked): no "still checked". Cloud mode with an estimate: both sentences.
    const big = () => file({ size: 11 * 1024 * 1024, arrayBuffer: async () => { throw new Error("must not be read"); } });
    pictureAnswer = () => ({ ok: true, data: { estimate: "not_checked", why: "needs-cloud", verdict: UNKNOWN } });
    paste(big());
    await settle();
    assert.equal((sent.at(-1) as unknown as { picture: { original?: string } }).picture.original, undefined, "the original bytes are not sent");
    assert.deepEqual([...pic().querySelectorAll("p")].map((p) => p.textContent), [DICTS.en["tools.pic.why.needs-cloud"], DICTS.en["tools.pic.tooLargeOrigin"]]);
    assert.ok(!pic().textContent!.includes("still checked"));
    pictureAnswer = () => ({ ok: true, data: { estimate: "no_signs", verdict: UNKNOWN } });
    paste(big());
    await settle();
    assert.deepEqual([...pic().querySelectorAll("p")].map((p) => p.textContent), [DICTS.en["media.none"], DICTS.en["media.hint"], `${DICTS.en["tools.pic.tooLargeOrigin"]} ${DICTS.en["tools.pic.stillChecked"]}`]);

    // no answer at all, a file the browser cannot decode, a file that is no picture: each ends in a sentence, the last two send nothing
    pictureAnswer = () => ({ ok: false, error: "down" });
    paste(file());
    await settle();
    assert.equal(pic().querySelector("p")!.textContent, DICTS.en["tools.pic.why.no-answer"]);
    const m = count("fedo/checkPicture");
    paste(file({ broken: true }));
    await settle();
    assert.equal(pic().textContent, DICTS.en["tools.pic.why.bad-file"]);
    paste(file({ type: "application/pdf" }));
    await settle();
    assert.equal(pic().textContent, DICTS.en["tools.pic.why.bad-file"]);
    assert.equal(count("fedo/checkPicture"), m);

    // ── the check the reader started (2026-12-09): a dropped file goes with `explain`; the answer's headline is bold, the card's
    // lines follow; the only sentence with "real" is the one that says the answer does NOT mean that ──
    const drop = (f: object) => document.dispatchEvent(Object.assign(new window.Event("drop", { bubbles: true, cancelable: true }), { dataTransfer: { types: ["Files"], files: [f] } }));
    // while the model looks: the same countdown as the pill on a page, not one sentence for up to 10 s
    let answerNow!: () => void;
    const held = new Promise<void>((r) => (answerNow = r));
    pictureAnswer = async () => { await held; return { ok: true, data: { estimate: "cannot_tell", kind: "render", verdict: UNKNOWN, answer: FIXTURE_PICTURE_ANSWERS.cannotTell } }; };
    drop(file());
    await settle();
    assert.equal(pic().querySelector("p")!.textContent, `${DICTS.en["tools.pic.sending"]} 10 s left`);
    assert.ok(pic().querySelector("[data-pic-left]") !== null, "the number has its own element (one text node changes per second)");
    answerNow();
    await settle();
    assert.ok(pic().querySelector("[data-pic-left]") === null, "the countdown goes with the answer");
    assert.equal(count("fedo/checkPicture"), m + 1);
    assert.equal((sent.at(-1) as unknown as { picture: { explain?: unknown } }).picture.explain, true);
    const strong = pic().querySelectorAll("strong");
    assert.equal(strong.length, 1, "one headline");
    assert.equal(strong[0]!.textContent, "Cannot tell from looks");
    assert.equal(strong[0]!.parentElement!.getAttribute("class"), "pl none");
    const paras = [...pic().querySelectorAll("p")].map((p) => p.textContent!);
    assert.equal(paras[0], "Cannot tell from looks");
    assert.ok(paras.some((s) => s.includes("42 of 50")), "the sentence with the small test's number");
    assert.deepEqual(paras.filter((s) => /\breal\b/i.test(s)), [lineText(pictureLines(check({ answer: FIXTURE_PICTURE_ANSWERS.cannotTell }), "en").find((l) => l.key === "pc.look.none")!, "en").note]);
    assert.ok(paras.includes("What the picture shows (3D graphic): A machine with pipes in a workshop."));
    // a file over 10 MB: "…still checked" only when a look of the answer answered
    paste(big());
    await settle();
    assert.equal([...pic().querySelectorAll("p")].at(-1)!.textContent, `${DICTS.en["tools.pic.tooLargeOrigin"]} ${DICTS.en["tools.pic.stillChecked"]}`);
    pictureAnswer = () => ({ ok: true, data: { estimate: "not_checked", why: "needs-cloud", verdict: UNKNOWN, answer: FIXTURE_PICTURE_ANSWERS.needsCloud } });
    paste(big());
    await settle();
    assert.deepEqual([...pic().querySelectorAll("p")].map((p) => p.textContent), [DICTS.en["tools.pic.why.needs-cloud"], DICTS.en["tools.pic.tooLargeOrigin"]]);
    assert.ok(pic().querySelector("strong") === null, "no outcome, no headline");
  } finally {
    logs.restore();
    delete g.createImageBitmap;
    g.chrome = before.chrome;
    if (before.navigator) Object.defineProperty(g, "navigator", before.navigator);
  }
});
