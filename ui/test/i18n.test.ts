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
      const host = anchor.querySelector("fedo-overlay")!;
      html.push(shadowHtml(host));
      host.shadowRoot!.querySelector<HTMLElement>("[data-toggle]")?.dispatchEvent(new (globalThis as unknown as { window: { Event: typeof Event } }).window.Event("click"));
      html.push(shadowHtml(anchor.querySelector("fedo-overlay")!));
    }
    overlay.render("x:err", anchor, { status: "error", message: "x" });
    html.push(layout === "hud" ? shadowHtml(document.querySelector("fedo-hud")!) : shadowHtml(anchor.querySelectorAll("fedo-overlay")[1]!));
    overlay.clear();
  }
  const text = html.join("\n");
  for (const de of ["Stärkste Techniken", "Angst-Framing", "Überzeugungstechniken", "Die Wortwahl dieses Posts", "Analyse nicht verfügbar", "hoch"]) assert.ok(text.includes(de), de);
  for (const en of ["Top techniques", "Fear framing", "Persuasion techniques", "The wording of this post", "Analysis unavailable", "Details ›", "Techniques, not opinions"]) assert.ok(!text.includes(en), en);
  assert.ok(text.includes("98 %"), "German percent spacing");
});

test("static pages: every data-i18n key in popup and dashboard exists", () => {
  for (const f of ["ui/popup/popup.html", "ui/dashboard/dashboard.html"]) {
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
