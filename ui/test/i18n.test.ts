/**
 * Languages: every text exists in every language with the same placeholders, the reader's choice wins over the browser,
 * and the overlay, the analysis explanation and the store texts really switch. English is the source language.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_FEATURES, FIXTURE_RESULTS, LANGS, SIGNAL_KEYS, TOPIC_KEYS, resolveLang, signalLabel, topicName, type AnalysisResult } from "@contracts";
import { DICTS, explanationOf, t } from "../i18n";
import { installDom, shadowHtml } from "./dom-env";

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("every language has every key, nothing empty, the same {placeholders} as English", () => {
  const en = DICTS.en;
  for (const lang of LANGS) {
    const d = DICTS[lang];
    assert.deepEqual(Object.keys(d).sort(), Object.keys(en).sort(), lang);
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      assert.ok(d[k].trim(), `${lang}: ${k} is empty`);
      assert.deepEqual(holes(d[k]), holes(en[k]), `${lang}: ${k} placeholders`);
    }
  }
});

test("every technique and topic has a name in every language", () => {
  for (const lang of LANGS) {
    for (const k of SIGNAL_KEYS) assert.notEqual(signalLabel(k, lang), k, `${lang}: ${k}`);
    for (const k of TOPIC_KEYS) assert.notEqual(topicName(k, lang), k, `${lang}: ${k}`);
  }
  assert.equal(signalLabel("fear_framing", "en"), "Fear framing");
  assert.equal(signalLabel("fear_framing", "de"), "Angst-Framing");
});

test("language choice: a fixed choice beats the browser, auto follows it, unknown languages fall back to English", () => {
  assert.equal(resolveLang("en", "de-DE"), "en");
  assert.equal(resolveLang("de", "en-US"), "de");
  assert.equal(resolveLang("auto", "de-AT"), "de");
  assert.equal(resolveLang(undefined, "fr-FR"), "en");
  assert.equal(resolveLang("xx", "de"), "de");
});

test("explanation: the UI picks the reader's language; older results (cache, log) fall back to English", () => {
  const r = { explanation: "The wording…", explanations: { en: "The wording…", de: "Die Wortwahl…" } };
  assert.equal(explanationOf(r, "de"), "Die Wortwahl…");
  assert.equal(explanationOf(r, "en"), "The wording…");
  assert.equal(explanationOf({ explanation: "old" }, "de"), "old");
  assert.equal(explanationOf({ explanation: "old", explanations: { de: 5 as unknown as string } }, "de"), "old");
});

test("overlay in German: hud, strip and the open panel carry no English UI text", async () => {
  const { document } = installDom();
  const { createOverlay } = await import("../index");
  const r: AnalysisResult = { ...FIXTURE_RESULTS[0]!, explanations: { de: "Die Wortwahl dieses Posts zeigt Muster von: Angst-Framing." } };
  const html: string[] = [];
  for (const layout of ["hud", "strip"] as const) {
    document.body.innerHTML = "";
    const anchor = document.createElement("article");
    anchor.innerHTML = `<div class="author">Name <span class="handle">@handle</span></div>`;
    document.body.appendChild(anchor);
    const overlay = createOverlay({ theme: "dark", layout, stats: false, minScore: 0.5, lang: "de" });
    overlay.render(r.itemId, anchor, { status: "done", result: r });
    if (layout === "hud") html.push(shadowHtml(document.querySelector("fedo-hud")!));
    else {
      // Contra round 2: the per-post line is a box in the page layer, never a child of the post
      const host = document.querySelector("fedo-layer fedo-overlay")!;
      html.push(shadowHtml(host));
      host.shadowRoot!.querySelector<HTMLElement>("[data-toggle]")?.dispatchEvent(new (globalThis as unknown as { window: { Event: typeof Event } }).window.Event("click"));
      html.push(shadowHtml(document.querySelector("fedo-layer fedo-overlay")!));
    }
    overlay.render("x:err", anchor, { status: "error", message: "x" });
    html.push(layout === "hud" ? shadowHtml(document.querySelector("fedo-hud")!) : shadowHtml(document.querySelectorAll("fedo-layer fedo-overlay")[1]!));
    overlay.clear();
  }
  const text = html.join("\n");
  for (const de of ["Stärkste Techniken", "Angst-Framing", "Druck in der Wortwahl", "Die Wortwahl dieses Posts", "Analyse nicht verfügbar", "hoch"]) assert.ok(text.includes(de), de);
  for (const en of ["Top techniques", "Fear framing", "Persuasion in the wording", "The wording of this post", "Analysis unavailable", "Details ›", "Techniques, not opinions"]) assert.ok(!text.includes(en), en);
  assert.ok(text.includes("98 %"), "German percent spacing");
});

test("static pages: every data-i18n key in popup, dashboard and the tools page exists", () => {
  for (const f of ["ui/popup/popup.html", "ui/dashboard/dashboard.html", "ui/tools/tools.html"]) {
    const keys = [...readFileSync(f, "utf8").matchAll(/data-i18n(?:-aria|-title|-placeholder)?="([^"]+)"/g)].map((m) => m[1]!);
    assert.ok(keys.length > 10, f);
    for (const k of keys) assert.ok(k in DICTS.en, `${f}: ${k}`);
  }
  assert.equal(t("de", "popup.shows", { pct: "50 %" }), "zeigt ab 50 %");
});

test("store texts: manifest uses the locale messages, every language has name and a description ≤ 132 chars", () => {
  const m = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
  assert.equal(m.default_locale, "en");
  assert.equal(m.name, "__MSG_extName__");
  for (const lang of LANGS) {
    const msg = JSON.parse(readFileSync(`extension/_locales/${lang}/messages.json`, "utf8"));
    assert.ok(msg.extName?.message, lang);
    assert.ok(msg.extDescription?.message && msg.extDescription.message.length <= 132, lang);
  }
});

test("saved Deutsch + English browser: the first marked text waits for the language, the card survives, the check asks in German", async () => {
  const { document } = installDom();
  const listeners: ((c: Record<string, chrome.storage.StorageChange>, area: string) => void)[] = [];
  const g = globalThis as Record<string, unknown>;
  const before = g.chrome;
  g.chrome = {
    storage: {
      local: { get: async () => ({ "fedo.ui.prefs": { lang: "de" } }), set: async () => {} },
      onChanged: { addListener: (f: (typeof listeners)[number]) => listeners.push(f), removeListener() {} },
    },
  };
  try {
    const { createOverlay } = await import("../index");
    const asked: (string | undefined)[] = [];
    const o = createOverlay({ layout: "buddy", theme: undefined, stats: false, cloud: true, features: { ...DEFAULT_FEATURES, factCheck: true },
      actions: { factCheck: (req) => { asked.push(req.lang); return new Promise(() => {}); } } });
    o.showFactCheck!({ claim: "The city voted 31 to 12." });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    const card = () => document.querySelector("fedo-factcheck")?.shadowRoot?.innerHTML ?? "";
    assert.deepEqual(asked, ["de"]);
    assert.match(card(), /Suche Quellen/);
    // switching to English while the check runs: the card stays and speaks English
    for (const f of listeners) f({ "fedo.ui.prefs": { newValue: { lang: "en" } } as chrome.storage.StorageChange }, "local");
    assert.match(card(), /Searching sources/);
    o.clear();
  } finally {
    g.chrome = before;
  }
});

// ── review fixes 2026-12-09: wording that broke an honesty rule or read wrong ────────────────────────
test("scam wording: always “possible”, and the switch covers (it never says “hide” as a flat promise about “scam links”)", () => {
  for (const lang of LANGS) {
    const d = DICTS[lang] as Record<string, string>;
    assert.match(d["popup.hideScam"]!, /possible|möglich/i, lang);
    assert.doesNotMatch(d["popup.hideScam"]!, /\bHide\b|ausblenden/i, lang);
    assert.match(d["block.scam.title"]!, /covered|abgedeckt/, `${lang}: the post is covered, not hidden`);
    for (const [k, v] of Object.entries(d)) {
      if (!/scam/i.test(k) && !/scam|betrug/i.test(v)) continue;
      assert.match(v, /possible|möglich/i, `${lang}: ${k} names a scam without “possible”`);
    }
  }
  // the popup's static fallback text says the same as the dictionary
  const popup = readFileSync("ui/popup/popup.html", "utf8");
  for (const k of ["popup.hideScam", "popup.cloudHint"] as const) assert.ok(popup.includes(`data-i18n="${k}">${DICTS.en[k]}<`), `popup.html fallback of ${k}`);
});

test("advertising wording: a model's label is an estimate in both languages; the German limit note is about Contra, not about the post", () => {
  assert.match(DICTS.en["ad.labelled.model"], /^An AI model's estimate: /);
  assert.match(DICTS.de["ad.labelled.model"], /^Schätzung eines KI-Modells: /);
  assert.equal(DICTS.de["ad.hidden.limit"], "Gelesen wurde nur der Text. Einen Hinweis im Bild oder Video kann Contra übersehen haben.");
  assert.doesNotMatch(DICTS.de["ad.hidden.limit"], /kann fehlen/);
});

test("“not marked” line of an old-style quote states no cause the ui does not know; the pattern's value word never doubles its name", async () => {
  const { signalValue, techniqueLabel, techniqueSentence } = await import("../i18n");
  for (const lang of LANGS) {
    assert.doesNotMatch(DICTS[lang]["panel.notInText"], /video|picture|Video|Bild/i, lang);
    const shown = `${techniqueLabel("possible_ai_slop", lang)} ${signalValue("possible_ai_slop", 0.9, lang)}`;
    assert.doesNotMatch(shown, /pattern pattern|Muster Muster/, shown);
    assert.doesNotMatch(techniqueSentence("possible_ai_slop", 0.9, lang), /pattern · pattern|Muster · Muster/);
    assert.doesNotMatch(shown, /\d\s?%/);
  }
  // the causes that ARE known keep their own sentences
  assert.match(DICTS.en["panel.spoken"], /video/);
  assert.match(DICTS.en["panel.inPicture"], /picture/);
});

test("German wording: a visible generator mark is a “Wasserzeichen” (not a brand), “Post” (not “Beitrag”), no internal product name, idiomatic sentences", () => {
  const de = DICTS.de as Record<string, string>;
  for (const k of ["badge.said.mark", "media.said.mark", "media.said.markNote", "media.by.mark"]) assert.doesNotMatch(de[k]!, /\bMarke(n)?\b|Bildmarke/, k);
  for (const k of ["badge.said", "media.said.author", "media.said.label", "media.by.author", "media.by.label", "media.fact.post"]) assert.doesNotMatch(de[k]!, /Beitrag/, k);
  for (const lang of LANGS) for (const [k, v] of Object.entries(DICTS[lang])) assert.doesNotMatch(v, /\bJev\b/, `${lang}: ${k}`);
  for (const [k, v] of Object.entries(de)) {
    assert.doesNotMatch(v, /in der Zeit\./, k);
    assert.doesNotMatch(v, /gesperrten Zeichen/, k);
    assert.doesNotMatch(v, /^Die Medien /, k);
    assert.doesNotMatch(v, /Contra-Reiter/, k);
    assert.doesNotMatch(v, /konnte es an diesem Bild/, k);
  }
  assert.doesNotMatch(DICTS.en["mark.claim.how"], /Contra tab/);
});

// ── visible and live, 2026-12-09: the popup's "How to use Contra", the "Contra at the top right" switch, the renamed strip layout ──
test("how-to texts: both languages, popup fallbacks are the English text", () => {
  const popup = readFileSync("ui/popup/popup.html", "utf8");
  for (const k of ["popup.how.title", "popup.how.scroll", "popup.how.top", "popup.how.point", "popup.topPill", "popup.layout.strip"] as const) {
    assert.ok(popup.includes(`data-i18n="${k}">${DICTS.en[k]}<`), `popup.html fallback of ${k}`);
    assert.notEqual(DICTS.de[k], DICTS.en[k], `${k} is translated`);
  }
  assert.equal(DICTS.en["popup.layout.strip"], "Under each post");
  assert.equal(DICTS.de["popup.layout.strip"], "Unter jedem Post");
  // the keyboard chord is named the same way in the pill's tooltip and in the popup, in the reader's language
  for (const k of ["top.pill.title", "popup.how.top"] as const) {
    assert.ok(DICTS.en[k].includes("Alt+Shift+C"), `en: ${k}`);
    assert.ok(DICTS.de[k].includes("Alt+Umschalt+C"), `de: ${k}`);
    assert.ok(!DICTS.de[k].includes("Shift"), `de: ${k} says Umschalt`);
  }
  // the right-click line quotes the context menu and the popup button word for word (extension/src/background.ts MENU_TITLE: "Check with Contra: “%s”")
  assert.ok(DICTS.en["popup.how.point"].includes(`“Check with Contra”`) && DICTS.en["popup.how.point"].includes(`“${DICTS.en["popup.checkPage"]}”`));
  assert.ok(DICTS.de["popup.how.point"].includes("„Mit Contra prüfen“") && DICTS.de["popup.how.point"].includes(`„${DICTS.de["popup.checkPage"]}“`));
  // what a text does, never a verdict; German says "Post", never "Beitrag"; the old product name never comes back
  for (const lang of LANGS) {
    for (const k of ["popup.how.title", "popup.how.scroll", "popup.how.top", "popup.how.point", "popup.topPill", "popup.run.where.top"] as const) {
      const s = DICTS[lang][k];
      assert.doesNotMatch(s, /\bfake\b|\breal\b|\becht|lügt|liar|manipul|propaganda|\blies?\b|Beitrag|Fedo/i, `${lang}: ${k}`);
    }
  }
});

test("the pill's texts say what Contra measures (the post in view), never what the reader is doing", () => {
  // Contra only knows which post is most in view; whether the reader reads it (or a reply, or a side column) is not known
  for (const k of ["top.pill.title", "top.tip", "popup.how.top"] as const) {
    assert.ok(DICTS.en[k].includes("the post in view"), `en: ${k}`);
    assert.ok(DICTS.de[k].includes("der gerade zu sehen ist"), `de: ${k}`);
    assert.doesNotMatch(DICTS.en[k], /\breading\b|\bread\b|you are|you're/i, `en: ${k}`);
    assert.doesNotMatch(DICTS.de[k], /\bliest\b|\blesen\b|\bgelesen\b/i, `de: ${k}`);
  }
});
