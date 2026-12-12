/**
 * The reader's content filter on Contra's own pages: the dashboard card (ui/dashboard/filter-card.ts), the popup's quiet line
 * (ui/popup/filter-line.ts and its hooks in popup.ts) and the log field `filter` (ui/log.ts entryFrom).
 * Pure parts from strings; the card in a linkedom section with fake deps; the real popup.html + popup.ts with a fake `chrome`.
 * No DOM node is ever handed to an assert comparison: only strings, numbers and booleans.
 *   node --max-old-space-size=768 --import tsx --test ui/test/filter-pages.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { CONTENT_FILTER, FILTER_KEYS, FILTER_KEYS_LIVE, type FilterKey, type FilterPrefs } from "@contracts";
import { entryFrom, type LogEntry } from "../log";
import { DICTS, type Lang } from "../i18n";
import { DEFAULT_PREFS, type UiPrefs } from "../prefs";
import { filterCardHtml, filterCounts, initFilterCard, type FilterCardDeps, type FilterCardState, type FilterRow } from "../dashboard/filter-card";
import { filterLine } from "../popup/filter-line";
import { installDom } from "./dom-env";

/** The card's order; a category row only while it is live. */
const ORDER: readonly FilterRow[] = ["politics", "conflict", "links", "sexual", "violence"];
const rowsFor = (live: readonly FilterKey[]) => ORDER.filter((r) => r === "links" || live.includes(r)).join(",");
const zero = (): Record<FilterRow, number> => ({ politics: 0, conflict: 0, sexual: 0, violence: 0, links: 0 });
const state = (o: Partial<FilterCardState> = {}): FilterCardState => ({ filters: {}, hideScam: true, mode: "local", counts: zero(), ...o });

/** The card html in a throwaway document, read back as plain values. */
function read(html: string) {
  const { document } = parseHTML(`<!doctype html><html><body><section id="filterCard">${html}</section></body></html>`);
  const root = document.getElementById("filterCard")!;
  const inputs = [...root.querySelectorAll("input[data-filter]")];
  return {
    rows: [...root.querySelectorAll("li[data-row]")].map((li) => li.getAttribute("data-row")).join(","),
    checked: inputs.filter((i) => i.hasAttribute("checked")).map((i) => i.getAttribute("data-filter")).join(","),
    labels: inputs.map((i) => i.getAttribute("aria-label") ?? ""),
    label: (row: string) => root.querySelector(`li[data-row="${row}"] b`)?.textContent ?? "",
    count: (row: string) => root.querySelector(`li[data-row="${row}"] [data-count]`)?.textContent ?? "",
    cloud: root.querySelector("[data-cloud]")?.textContent ?? null,
    heading: root.querySelector("#filterHeading")?.textContent ?? "",
    text: root.textContent ?? "",
  };
}

// ── filterCounts ────────────────────────────────────────────────────────────────────────────
const entry = (id: string, o: Partial<LogEntry> = {}): LogEntry => ({ id, platform: "x", handle: "h", text: "t", ts: 1, signals: [], slop: false, ...o });

test("filterCounts: a category counts the entries whose filter names it; links counts posts covered for a possible scam link", () => {
  const c = filterCounts([
    entry("x:1", { filter: ["politics"] }),
    entry("x:2", { filter: ["politics", "conflict"] }),
    entry("x:3"),
    entry("x:4", { link: { action: "block", kind: "scam" } }),
    entry("x:5", { link: { action: "hint", kind: "scam" } }),
    entry("x:6", { link: { action: "block", kind: "slop" } }),
  ]);
  assert.deepEqual(c, { politics: 2, conflict: 1, sexual: 0, violence: 0, links: 1 });
  assert.deepEqual(filterCounts([]), zero());
  // stored data from an older or damaged entry counts as nothing, never throws
  assert.deepEqual(filterCounts([entry("x:7", { filter: "politics" as unknown as FilterKey[] })]), zero());
});

// ── filterCardHtml ──────────────────────────────────────────────────────────────────────────
for (const lang of ["en", "de"] as const) {
  test(`filterCardHtml (${lang}): rows, switches, counts and the note on Local / Cloud`, () => {
    // default `live`: one row per live key plus the links row; nothing about Cloud while no cloud category is live and on
    const built = read(filterCardHtml(lang, state()));
    const raw = filterCardHtml(lang, state());
    const where = raw.indexOf(DICTS[lang]["filter.where"].slice(0, 20));
    // the <ul>, not the class name: "filter-rows" also stands in the card's own <style>, which always comes first
    const list = raw.indexOf('<ul class="filter-rows"');
    assert.ok(where > list && list > 0, "the switches come before the screen-reader note");
    assert.equal(built.rows, rowsFor(FILTER_KEYS_LIVE));
    assert.equal(built.cloud, null, "no cloud note");
    assert.equal(built.heading, lang === "de" ? "Inhaltsfilter" : "Content filter");

    // all five rows, in the card's order
    const five = read(filterCardHtml(lang, state(), FILTER_KEYS));
    assert.equal(five.rows, "politics,conflict,links,sexual,violence");
    assert.equal(five.checked, "links", "the new switches are off, the scam switch on by default");
    assert.equal(five.cloud, null, "no cloud note while no cloud category is on");
    assert.equal(read(filterCardHtml(lang, state({ hideScam: false }), FILTER_KEYS)).checked, "", "the scam switch follows hideScam");
    assert.equal(read(filterCardHtml(lang, state({ filters: { politics: true } }))).checked, "politics,links");
    assert.ok(five.label("links").includes(lang === "de" ? "Mögliche" : "Possible"), five.label("links"));

    // counts per row, in the dashboard's words for post / posts
    const counted = read(filterCardHtml(lang, state({ counts: { ...zero(), politics: 3, conflict: 1 } })));
    assert.equal(counted.count("politics"), lang === "de" ? "3 Posts erkannt" : "3 posts matched");
    assert.equal(counted.count("conflict"), lang === "de" ? "1 Post erkannt" : "1 post matched");
    assert.equal(counted.count("links"), lang === "de" ? "0 Posts erkannt" : "0 posts matched");

    // a cloud category on: Local says it works from word lists, Cloud says it asks ahead
    const sexual = lang === "de" ? "Sexuelle Inhalte" : "Sexual content";
    const local = read(filterCardHtml(lang, state({ filters: { sexual: true } }), FILTER_KEYS)).cloud ?? "";
    assert.ok(local.startsWith(lang === "de" ? "Die Analyse steht auf Lokal" : "Analysis is set to Local"), local);
    assert.ok(local.includes(sexual), local);
    const ahead = read(filterCardHtml(lang, state({ filters: { sexual: true, violence: true }, mode: "cloud" }), FILTER_KEYS)).cloud ?? "";
    assert.ok(ahead.startsWith(lang === "de" ? "Solange „" : "While “"), ahead);
    assert.ok(ahead.includes(`${sexual}, ${lang === "de" ? "Gewaltaufrufe oder entmenschlichende Sprache" : "Calls to violence or dehumanising language"}`), ahead);
    // the built two-key `live`: a stored sexual switch shows no row and no note
    const dark = read(filterCardHtml(lang, state({ filters: { sexual: true } }), ["politics", "conflict"]));
    assert.equal(dark.rows, "politics,conflict,links");
    assert.equal(dark.cloud, null);

    // every switch is named; the card never names a motive or a camp
    for (const l of five.labels) assert.ok(l.trim().length > 0, "aria-label");
    assert.ok(five.labels.includes(`${lang === "de" ? "Posts abdecken" : "Cover posts"}: ${five.label("politics")}`), five.labels.join(" | "));
    const html = filterCardHtml(lang, state({ filters: { sexual: true, violence: true }, mode: "cloud" }), FILTER_KEYS);
    assert.doesNotMatch(html, /extrem/i);
    assert.doesNotMatch(html, /\b(hate|hass)\b/i);
  });
}

test("filterCardHtml: a label passed through the escape helper cannot inject markup", () => {
  const dict = DICTS.en as Record<string, string>;
  const before = dict["filter.cat.politics"]!;
  dict["filter.cat.politics"] = `<img src=x onerror=alert(1)>"Politics'`;
  try {
    const html = filterCardHtml("en", state());
    assert.doesNotMatch(html, /<img/);
    const got = read(html);
    assert.equal(got.label("politics"), `<img src=x onerror=alert(1)>"Politics'`, "shown as text");
    assert.ok(got.labels.includes(`Cover posts: <img src=x onerror=alert(1)>"Politics'`), "the aria-label stays one attribute");
    assert.equal(got.rows, rowsFor(FILTER_KEYS_LIVE));
  } finally {
    dict["filter.cat.politics"] = before;
  }
});

// ── initFilterCard ──────────────────────────────────────────────────────────────────────────
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };

/** Fake deps: prefs in a variable, every save recorded as JSON and answered a moment later (like storage). */
function fakeDeps(start: Partial<UiPrefs> = {}) {
  let stored: UiPrefs = { ...DEFAULT_PREFS, lang: "en", ...start };
  const saves: string[] = [];
  let loads = 0;
  let watcher: Parameters<FilterCardDeps["watch"]>[0] | undefined;
  const deps: FilterCardDeps = {
    async load() { loads++; return { ...stored }; },
    async save(patch) {
      saves.push(JSON.stringify(patch));
      await new Promise((r) => setTimeout(r, 5));
      stored = { ...stored, ...patch }; // read-modify-write, like savePrefs
      return { ...stored };
    },
    watch(cb) { watcher = cb; return () => {}; },
    async mode() { return "local"; },
  };
  return { deps, saves, loads: () => loads, stored: () => stored, emit: (c: { prefs?: UiPrefs; settings?: Record<string, unknown> }) => watcher?.(c) };
}

function section() {
  const { document, window } = parseHTML(`<!doctype html><html><body><section class="card" id="filterCard" aria-labelledby="filterHeading" hidden></section></body></html>`);
  const root = document.getElementById("filterCard") as unknown as HTMLElement;
  const input = (row: string) => root.querySelector<HTMLInputElement>(`input[data-filter="${row}"]`)!;
  /** a reader's click on a switch: the box flips, then `change` */
  const flip = (row: string, on: boolean) => { const i = input(row); i.checked = on; i.dispatchEvent(new window.Event("change")); };
  const view = () => read(root.innerHTML);
  return { document, window, root, input, flip, view };
}

test("initFilterCard: shown after load; switches save through one chain; the watch and render() redraw", { skip: !CONTENT_FILTER }, async () => {
  const s = section();
  const f = fakeDeps();
  const card = initFilterCard(s.root, f.deps);
  assert.equal(s.root.hasAttribute("hidden"), true, "hidden until the prefs are read");
  await settle();
  assert.equal(s.root.hasAttribute("hidden"), false, "shown after load");
  assert.equal(s.view().rows, rowsFor(FILTER_KEYS_LIVE));
  assert.equal(s.view().checked, "links");

  // one switch: the content filter's own field, from the live switches only
  s.flip("politics", true);
  await settle();
  assert.deepEqual(f.saves, [JSON.stringify({ filters: { politics: true } })]);
  assert.equal(s.view().checked, "politics,links", "redrawn from the saved prefs");

  // the scam row writes hideScam and nothing else
  s.flip("links", false);
  await settle();
  assert.equal(f.saves.at(-1), JSON.stringify({ hideScam: false }));
  assert.equal(s.view().checked, "politics");

  // another page changed the prefs (the popup's scam switch, a second dashboard): the card follows
  f.emit({ prefs: { ...f.stored(), hideScam: true, filters: { conflict: true } } });
  assert.equal(s.view().checked, "conflict,links");

  // the dashboard's render(): its language and its window's log
  const log = [entry("x:1", { filter: ["politics"] }), entry("x:2", { filter: ["politics", "conflict"] }), entry("x:3", { filter: ["politics"] })];
  card.render("de", log);
  assert.equal(s.view().heading, "Inhaltsfilter");
  assert.equal(s.view().count("politics"), "3 Posts erkannt");
  assert.equal(s.view().count("conflict"), "1 Post erkannt");
  card.render("en", []);
  assert.equal(s.view().count("politics"), "0 posts matched");
});

test("initFilterCard: two switches flipped without waiting end with a save that holds both", { skip: !CONTENT_FILTER }, async () => {
  const s = section();
  const f = fakeDeps({ filters: { sexual: true } as FilterPrefs });
  initFilterCard(s.root, f.deps);
  await settle();
  s.flip("politics", true);
  s.flip("conflict", true); // the first save has not answered yet
  await settle();
  await new Promise((r) => setTimeout(r, 20));
  await settle();
  // a stored switch of a dark category is dropped on the next save (kept once the category is live)
  const keep: FilterPrefs = FILTER_KEYS_LIVE.includes("sexual") ? { sexual: true } : {};
  assert.equal(f.saves.length, 2);
  assert.deepEqual(JSON.parse(f.saves[0]!), { filters: { ...keep, politics: true } });
  assert.deepEqual(JSON.parse(f.saves[1]!), { filters: { ...keep, politics: true, conflict: true } }, "the second save holds both");
  assert.deepEqual(f.stored().filters, { ...keep, politics: true, conflict: true });
  assert.equal(s.view().checked, ORDER.filter((r) => r === "politics" || r === "conflict" || r === "links" || (r in keep)).join(","));
});

test("initFilterCard: a redraw gives the keyboard focus back to the switch that had it; a failed save shows the stored state", { skip: !CONTENT_FILTER }, async () => {
  const s = section();
  const f = fakeDeps();
  const card = initFilterCard(s.root, f.deps);
  await settle();
  // linkedom keeps no focus: the switch that has it is named here, and focus() is recorded
  let focused: string | null = null;
  let active: Element | null = s.input("conflict");
  Object.defineProperty(s.document, "activeElement", { configurable: true, get: () => active });
  const proto = Object.getPrototypeOf(s.input("conflict")) as { focus: () => void };
  const had = proto.focus;
  proto.focus = function (this: Element) { focused = this.getAttribute("data-filter"); active = this; };
  try {
    card.render("en", [entry("x:1", { filter: ["conflict"] })]);
    assert.equal(focused, "conflict");
    assert.ok(s.input("conflict").isConnected, "the new switch");
  } finally {
    proto.focus = had;
  }
  // the save fails: the switch goes back to what is stored
  const { error } = console;
  console.error = () => {};
  f.deps.save = async () => { throw new Error("quota"); };
  try {
    const old = s.input("politics");
    s.flip("politics", true);
    await settle();
    assert.equal(old.isConnected, false, "redrawn after the failure");
    assert.equal(s.view().checked, "links", "not saved, not shown as on");
  } finally {
    console.error = error;
  }
});

test("initFilterCard(null) and the kill switch: render does nothing and nothing is read", async () => {
  const f = fakeDeps();
  const card = initFilterCard(null, f.deps);
  card.render("en", [entry("x:1", { filter: ["politics"] })]);
  await settle();
  assert.equal(f.loads(), 0);
  if (!CONTENT_FILTER) {
    const s = section();
    initFilterCard(s.root, f.deps).render("en", []);
    await settle();
    assert.equal(s.root.hasAttribute("hidden"), true, "the card stays hidden");
  }
});

// ── filterLine ──────────────────────────────────────────────────────────────────────────────
test("filterLine: nothing while no switch is on; the count of switches; the covered part only with covered posts", () => {
  assert.equal(filterLine("en", {}), "");
  assert.equal(filterLine("en", { politics: false }), "");
  assert.equal(filterLine("en", { politics: true }), "1 content filter on");
  assert.equal(filterLine("en", { politics: true, conflict: true }), "2 content filters on");
  assert.equal(filterLine("en", { politics: true, conflict: true }, { filtered: 5 }), "2 content filters on · 5 covered on this page");
  assert.equal(filterLine("en", { politics: true, conflict: true }, { filtered: 0 }), "2 content filters on");
  assert.equal(filterLine("en", { politics: true }, {}), "1 content filter on");
  assert.equal(filterLine("en", { politics: true }, { filtered: Number.NaN }), "1 content filter on");
  assert.equal(filterLine("de", { politics: true }), "1 Inhaltsfilter an");
  assert.equal(filterLine("de", { politics: true, conflict: true }, { filtered: 5 }), "2 Inhaltsfilter an · 5 auf dieser Seite abgedeckt");
});

// ── the log field ───────────────────────────────────────────────────────────────────────────
test("entryFrom: the categories a post matched, from result.filter; nothing for an older or damaged result", () => {
  const fake = { innerText: "post x:1", textContent: "post x:1", querySelector: () => null } as unknown as HTMLElement;
  const base = { itemId: "x:1", signals: [], source: "local" as const, latencyMs: 1 };
  const hit = entryFrom("x:1", fake, { ...base, filter: [{ key: "politics", provider: "rules" }] }, false);
  assert.deepEqual(hit.filter, ["politics"]);
  const two = entryFrom("x:1", fake, { ...base, filter: [{ key: "conflict", provider: "model" }, { key: "politics", provider: "rules" }] }, false);
  assert.deepEqual(two.filter, ["politics", "conflict"], "in FILTER_KEYS order");
  assert.ok(!("filter" in entryFrom("x:1", fake, base, false)), "no field without hits");
  assert.ok(!("filter" in entryFrom("x:1", fake, { ...base, filter: "x" as never }, false)), "a damaged value adds nothing");
  assert.ok(!("filter" in entryFrom("x:1", fake, { ...base, filter: [] }, false)), "an empty list adds nothing");
});

// ── the two static lines ────────────────────────────────────────────────────────────────────
test("markup: the card is the second block of the dashboard, the popup line sits under the page line; neither carries data-i18n", () => {
  const dash = readFileSync("ui/dashboard/dashboard.html", "utf8");
  assert.equal(dash.match(/id="filterCard"/g)?.length, 1);
  const d = parseHTML(dash).document;
  const card = d.getElementById("filterCard")!;
  assert.equal(card.hasAttribute("hidden"), true);
  assert.equal(card.getAttribute("aria-labelledby"), "filterHeading");
  assert.equal(card.nextElementSibling?.id, "shown");
  assert.equal(card.previousElementSibling?.classList.contains("grid4"), true, "directly under the readout tiles");
  assert.equal(card.outerHTML.includes("data-i18n"), false);

  const pop = readFileSync("ui/popup/popup.html", "utf8");
  assert.equal(pop.match(/id="filterLine"/g)?.length, 1);
  const p = parseHTML(pop).document;
  const line = p.getElementById("filterLine")!;
  assert.equal(line.previousElementSibling?.id, "pageLine");
  assert.equal(line.hasAttribute("hidden"), true);
  assert.equal(line.querySelector("a")?.id, "filterLink");
  assert.equal(line.outerHTML.includes("data-i18n"), false);
});

// ── the real popup ──────────────────────────────────────────────────────────────────────────
test("popup: the quiet line follows the stored switches and the tab's count, and opens the dashboard at the card", { skip: !CONTENT_FILTER }, async () => {
  const { document, window } = installDom(readFileSync("ui/popup/popup.html", "utf8").replace(/\sdata-i18n(-[a-z]+)?="[^"]*"/g, ""));
  const g = globalThis as Record<string, unknown>;
  const before = { chrome: g.chrome, navigator: Object.getOwnPropertyDescriptor(g, "navigator") };
  const { debug, error } = console;
  console.debug = console.error = () => {};
  const stored: Record<string, unknown> = { "fedo.ui.prefs": { lang: "en", filters: { politics: true, conflict: true, sexual: true } } };
  const onChanged: ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
  const changedElsewhere = (key: string, value: unknown) => { stored[key] = value; for (const fn of onChanged) fn({ [key]: { newValue: value } }, "local"); };
  const opened: string[] = [];
  g.chrome = {
    storage: {
      local: {
        get: async (key?: string | string[]) => Object.fromEntries((typeof key === "string" ? [key] : Array.isArray(key) ? key : []).filter((k) => k in stored).map((k) => [k, stored[k]])),
        set: async (v: Record<string, unknown>) => void Object.assign(stored, v),
      },
      onChanged: { addListener(fn: (typeof onChanged)[number]) { onChanged.push(fn); }, removeListener() {} },
    },
    runtime: {
      getURL: (p: string) => `ext://contra/${p}`,
      sendMessage: async (req: { type: string }) => (req.type === "fedo/getSettings" ? { ok: true, data: { enabled: true, minScore: 0.5, mode: "local" } } : { ok: false, error: "not in this test" }),
    },
    tabs: {
      query: async () => [{ id: 7 }],
      sendMessage: async () => ({ platform: "x", analysed: 12, withSignals: 4, pending: 0, hidden: 6, filtered: 5 }),
      create(o: { url: string }) { opened.push(o.url); },
    },
  };
  Object.defineProperty(g, "navigator", { value: { language: "en-US" }, configurable: true });
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };
  const $ = (id: string) => document.getElementById(id) as HTMLElement;
  Object.defineProperty($("lang"), "value", { value: "auto", writable: true });
  try {
    await import("../popup/popup");
    await settle();
    const live = FILTER_KEYS_LIVE.filter((k) => k === "politics" || k === "conflict" || k === "sexual").length;
    assert.equal($("filterLine").hasAttribute("hidden"), false, "shown while a switch is on");
    assert.equal($("filterLink").textContent, `${live} content filters on · 5 covered on this page`);
    assert.equal($("filterLink").getAttribute("title"), "Open the content filter in the dashboard");
    // 6 covered, 5 of them by the filter: the filter's 5 are said once, in its own line, never as "hidden"
    assert.equal($("pageLine").textContent, "This page: 12 analyzed · 4 with signals · 1 hidden", "the page line counts only the other covers");

    // a click opens the dashboard at the card, never follows the empty href
    const click = new window.Event("click", { bubbles: true, cancelable: true });
    $("filterLink").dispatchEvent(click);
    assert.equal(opened.join(","), "ext://contra/dashboard.html#filterCard");
    assert.equal(click.defaultPrevented, true);

    // switched off in the dashboard: the line goes away at once
    changedElsewhere("fedo.ui.prefs", { lang: "en", filters: { politics: false } });
    assert.equal($("filterLine").hasAttribute("hidden"), true, "no switch on: no line");
    assert.equal($("filterLink").textContent, "");

    // one switch on again, in German
    changedElsewhere("fedo.ui.prefs", { lang: "de", filters: { conflict: true } });
    assert.equal($("filterLink").textContent, "1 Inhaltsfilter an · 5 auf dieser Seite abgedeckt");
    assert.equal($("filterLink").getAttribute("title"), "Inhaltsfilter im Dashboard öffnen");
  } finally {
    console.debug = debug;
    console.error = error;
    g.chrome = before.chrome;
    if (before.navigator) Object.defineProperty(g, "navigator", before.navigator);
  }
});

// the expected strings above are the plan's: a guard that the dictionaries still say them
test("strings used above exist in both languages", () => {
  for (const lang of ["en", "de"] as Lang[]) for (const k of ["filter.count", "filter.popup.one", "filter.popup.many", "filter.popup.covered", "filter.popup.open", "filter.switch"] as const) {
    assert.ok(typeof DICTS[lang][k] === "string" && DICTS[lang][k].length > 0, `${lang} ${k}`);
  }
});
