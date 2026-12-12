/**
 * The dashboard's Panda-Buddy card (ui/dashboard/panda-card.ts) on the real dashboard.html (linkedom) with fake deps: before the
 * readout tiles, off by default, the panda's head as its picture, one save chain whose own echo never flips the switch back, a
 * change from another tab shown, the muted needs line while the switch is on and the layout cannot show the panda.
 * Tests that need the card skip while PANDA_ON is false; the kill test runs either way.
 * Assertions compare strings, numbers and booleans, never DOM nodes.
 *   node --max-old-space-size=768 --import tsx --test ui/test/panda-card.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { DICTS } from "../i18n";
import { DEFAULT_PREFS, type UiPrefs } from "../prefs";
import { PANDA_ON } from "../panda";
import { initPandaCard, pandaCanShow, type PandaCardDeps } from "../dashboard/panda-card";

const html = readFileSync("ui/dashboard/dashboard.html", "utf8");
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
const answered = async () => { await settle(); await new Promise((r) => setTimeout(r, 20)); await settle(); };

/** Fake deps: prefs in a variable, every save recorded as JSON and answered a moment later (like storage); emit() is a storage change. */
function fakeDeps(start: Partial<UiPrefs> = {}) {
  let stored: UiPrefs = { ...DEFAULT_PREFS, lang: "en", ...start };
  const saves: string[] = [];
  let loads = 0;
  let watcher: Parameters<PandaCardDeps["watch"]>[0] | undefined;
  const deps: PandaCardDeps = {
    async load() { loads++; return { ...stored }; },
    async save(patch) {
      saves.push(JSON.stringify(patch));
      await new Promise((r) => setTimeout(r, 5));
      stored = { ...stored, ...patch }; // read-modify-write, like savePrefs
      return { ...stored };
    },
    watch(cb) { watcher = cb; return () => {}; },
  };
  return { deps, saves, loads: () => loads, stored: () => stored, emit: (prefs: UiPrefs) => watcher?.({ prefs }) };
}
/** #pandaCard of the real dashboard.html in its own document. */
function card() {
  const { document, window } = parseHTML(html);
  const root = document.getElementById("pandaCard") as unknown as HTMLElement;
  const input = () => root.querySelector<HTMLInputElement>("#pandaBuddy")!;
  /** a reader's click on the switch: the box flips, then `change` (as in ui/test/filter-pages.test.ts) */
  const flip = (on: boolean) => { input().checked = on; input().dispatchEvent(new window.Event("change")); };
  const on = () => input().checked === true;
  const needs = () => root.querySelector("#pandaNeeds")?.hasAttribute("hidden") === false;
  return { document, root, flip, on, needs };
}

test("dashboard.html: the Panda-Buddy card sits right before the readout tiles; the switch is named by the title and described by the note; the fallbacks are the English strings; the needs line starts hidden; dashboard.ts wires it with one call", () => {
  assert.match(html, /<section class="card" id="pandaCard"[\s\S]*?<\/section>\s*<section class="grid4">/);
  assert.ok(html.includes(`data-i18n="panda.title">${DICTS.en["panda.title"]}<`), "title fallback");
  assert.ok(html.includes(`data-i18n="panda.note">${DICTS.en["panda.note"]}<`), "note fallback");
  assert.ok(html.includes(`data-i18n="panda.needs" hidden>${DICTS.en["panda.needs"]}<`), "needs fallback, hidden");
  assert.match(html, /<input id="pandaBuddy" type="checkbox" aria-labelledby="pandaTitle" aria-describedby="pandaNote" \/>/);
  assert.match(readFileSync("ui/dashboard/dashboard.ts", "utf8"), /initPandaCard\(\$\("pandaCard"\)\);/);
});

test("initPandaCard: off by default; the panda's head is the card's picture; a press saves pandaBuddy, presses chain and the last one wins; the echo of the first save never flips the switch back; another tab's change shows", { skip: !PANDA_ON }, async () => {
  const c = card();
  const f = fakeDeps();
  initPandaCard(c.root, f.deps);
  await settle();
  assert.equal(c.on(), false, "not stored = off");
  assert.equal(c.root.querySelectorAll("#pandaArt svg.pb-svg").length, 1);
  assert.equal([...c.document.querySelectorAll("head style")].some((s) => (s.textContent ?? "").includes(".panda-art .pb-fur")), true, "the head's colours from the theme tokens");
  c.flip(true);
  c.flip(false); // a quick second press: the first save has not answered yet
  f.emit({ ...f.stored(), pandaBuddy: true }); // an echo arrives while the saves are on their way
  assert.equal(c.on(), false, "the echo does not flip the switch back");
  await answered();
  assert.deepEqual(f.saves, [JSON.stringify({ pandaBuddy: true }), JSON.stringify({ pandaBuddy: false })]);
  assert.equal(f.stored().pandaBuddy, false);
  assert.equal(c.on(), false);
  f.emit({ ...f.stored(), pandaBuddy: true });
  assert.equal(c.on(), true, "another tab switched it on");
});

test("the needs line: shown only while the switch is on and the reader's layout cannot show the panda (Buddy, Focus, or Contra at the top right switched off)", { skip: !PANDA_ON }, async () => {
  assert.equal(pandaCanShow(DEFAULT_PREFS), true);
  assert.equal(pandaCanShow({ layout: "buddy" }), false);
  assert.equal(pandaCanShow({ layout: "focus" }), false);
  assert.equal(pandaCanShow({ layout: "strip", topPill: false }), false);
  const c = card();
  const f = fakeDeps({ layout: "buddy" });
  initPandaCard(c.root, f.deps);
  await settle();
  assert.equal(c.needs(), false, "off: nothing to say");
  c.flip(true);
  await answered();
  assert.equal(c.needs(), true, "on, but Buddy: the line says what it needs");
  f.emit({ ...f.stored(), layout: "strip" });
  assert.equal(c.needs(), false, "Under each post with the pill: the panda can show");
  f.emit({ ...f.stored(), layout: "strip", topPill: false });
  assert.equal(c.needs(), true, "the pill switched off");
});

test("a missing section and the kill constant: nothing is read; with PANDA_ON false the card stays hidden", async () => {
  const f = fakeDeps();
  initPandaCard(null, f.deps);
  await settle();
  assert.equal(f.loads(), 0);
  if (!PANDA_ON) {
    const c = card();
    initPandaCard(c.root, f.deps);
    await settle();
    assert.equal(c.root.hasAttribute("hidden"), true);
    assert.equal(f.loads(), 0);
  }
});

test("a save that fails before the first load has answered: the switch goes back to off (not stored = off), the needs line stays hidden; the load's answer then shows what is stored", { skip: !PANDA_ON }, async () => {
  const c = card();
  let answer: (p: UiPrefs) => void = () => {};
  const deps: PandaCardDeps = {
    load: () => new Promise<UiPrefs>((r) => { answer = r; }),
    save: async () => { throw new Error("storage unavailable"); },
    watch: () => () => {},
  };
  const errors: string[] = [];
  const keep = console.error;
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")); };
  try {
    initPandaCard(c.root, deps);
    c.flip(true);
    await answered();
    assert.equal(c.on(), false, "nothing was stored: the switch shows off again");
    assert.equal(c.needs(), false, "no needs line for a switch that is off");
    assert.equal(errors.length, 1, "the failed save is logged once");
    answer({ ...DEFAULT_PREFS, lang: "en", pandaBuddy: true });
    await settle();
    assert.equal(c.on(), true, "the load's answer: what is stored");
  } finally {
    console.error = keep;
  }
});

test("dashboard.html: the needs line's live region is always rendered (a status that appears from display:none is often not announced); #pandaNeeds inside it is what is hidden and shown", () => {
  const c = card();
  const status = c.root.querySelector('[role="status"]');
  assert.ok(status !== null, "a status region in the card");
  assert.equal(status!.hasAttribute("hidden"), false, "the region itself is never hidden");
  assert.equal(status!.id === "pandaNeeds", false, "the region is not the line that is hidden");
  assert.equal(status!.querySelector("#pandaNeeds") !== null, true, "the needs line sits inside the region");
});
