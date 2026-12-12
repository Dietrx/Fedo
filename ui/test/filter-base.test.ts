/**
 * The base of the reader's content filter (no DOM): the one reader of the switches (`filtersOf`), the guard for hits that cross a
 * boundary (`validFilterHits`), the cut line between the live and the dark categories, the strings in both languages and their
 * wording rules, and prefs stored before the filter existed.
 * Every expectation follows the kill switch `CONTENT_FILTER`: with it false, no switch counts (`filtersOf` gives {}).
 *   node --import tsx --test ui/test/filter-base.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTENT_FILTER, FILTER_CLOUD_KEYS, FILTER_KEYS, FILTER_KEYS_LIVE, filtersOf, isFilterKey, validFilterHits, type FilterPrefs } from "@contracts";
import { DICTS } from "../i18n";
import { FILTER_DE, FILTER_EN } from "../i18n/filter-strings";

const g = globalThis as Record<string, unknown>;
/** what `filtersOf` gives while the kill switch is on; {} while it is off */
const on = (p: FilterPrefs): FilterPrefs => (CONTENT_FILTER ? p : {});

test("filtersOf: only live keys that are exactly true; anything else reads as off", () => {
  for (const bad of [undefined, null, "x", {}, { filters: "yes" }, { filters: [] }, { filters: { politics: "true", conflict: 1 } }]) {
    assert.deepEqual(filtersOf(bad), {}, JSON.stringify(bad) ?? "undefined");
  }
  assert.deepEqual(filtersOf({ filters: { politics: true, conflict: false, bogus: true } }), on({ politics: true }));
  // with the default second argument a key outside FILTER_KEYS_LIVE is never returned
  const all = Object.fromEntries(FILTER_KEYS.map((k) => [k, true]));
  const got = filtersOf({ filters: all });
  assert.deepEqual(got, on(Object.fromEntries(FILTER_KEYS_LIVE.map((k) => [k, true]))));
  for (const k of FILTER_KEYS) if (!FILTER_KEYS_LIVE.includes(k)) assert.equal(k in got, false, `${k} is not live`);
  // `live` is a parameter for tests only
  assert.deepEqual(filtersOf({ filters: { sexual: true } }, FILTER_KEYS), on({ sexual: true }));
  assert.deepEqual(filtersOf({ filters: { sexual: true } }, ["politics"]), {});
  // the key guard
  for (const k of FILTER_KEYS) assert.equal(isFilterKey(k), true, k);
  for (const x of ["links", "scam", "", undefined, 1, null]) assert.equal(isFilterKey(x), false, String(x));
});

test("built defaults: the cut line is all or nothing", () => {
  assert.deepEqual([...FILTER_KEYS_LIVE].filter((k) => FILTER_CLOUD_KEYS.includes(k)).length === 0 || FILTER_KEYS_LIVE.length === FILTER_KEYS.length, true, "the cut line is all or nothing: either politics + conflict, or all four");
  for (const k of [...FILTER_KEYS_LIVE, ...FILTER_CLOUD_KEYS]) assert.ok((FILTER_KEYS as readonly string[]).includes(k), k);
});

test("validFilterHits: each key once, in FILTER_KEYS order, the first entry per key wins, an unknown provider reads as rules", () => {
  for (const bad of [undefined, null, "x", 1, {}, { key: "politics", provider: "model" }]) assert.deepEqual(validFilterHits(bad), [], JSON.stringify(bad) ?? "undefined");
  assert.deepEqual(validFilterHits([]), []);
  assert.deepEqual(
    validFilterHits([{ key: "conflict", provider: "model" }, { key: "politics" }, { key: "x" }, null, { key: "politics", provider: "model" }]),
    [{ key: "politics", provider: "rules" }, { key: "conflict", provider: "model" }],
  );
});

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const EN = FILTER_EN as Record<string, string>;
const DE = FILTER_DE as Record<string, string>;
const VALUES = [...Object.entries(EN).map(([k, v]) => ["en", k, v] as const), ...Object.entries(DE).map(([k, v]) => ["de", k, v] as const)];

test("strings: the same keys in both languages, nothing empty, the same {placeholders}; every category has a name and a hint; all are in the dictionaries", () => {
  assert.deepEqual(Object.keys(FILTER_EN), Object.keys(FILTER_DE));
  for (const [lang, k, v] of VALUES) assert.ok(v.trim(), `${lang}: ${k} is empty`);
  for (const k of Object.keys(EN)) assert.deepEqual(holes(DE[k]!), holes(EN[k]!), `${k} placeholders`);
  for (const key of [...FILTER_KEYS, "links"]) {
    for (const part of ["cat", "hint"]) assert.ok(`filter.${part}.${key}` in EN, `filter.${part}.${key}`);
  }
  const en = DICTS.en as Record<string, string>;
  const de = DICTS.de as Record<string, string>;
  for (const k of Object.keys(EN)) {
    assert.equal(en[k], EN[k], `DICTS.en has ${k}`);
    assert.equal(de[k], DE[k], `DICTS.de has ${k}`);
  }
});

test("wording: no motive or camp words, no promise that nobody else learns of it, the cover says covered, scam is always possible, German says du and Post", () => {
  for (const [lang, k, v] of VALUES) {
    assert.doesNotMatch(v, /extrem|radikal|radical|hatespeech|propaganda|\bhate\b|\bhass\b/i, `${lang}: ${k}`);
    assert.doesNotMatch(v, /nobody else|niemand sonst/i, `${lang}: ${k}`);
    if (/scam|betrug/i.test(v)) assert.match(v, /possible|möglich/i, `${lang}: ${k} names a scam without “possible”`);
  }
  for (const k of ["filter.cover", "filter.also"]) {
    for (const v of [EN[k]!, DE[k]!]) assert.doesNotMatch(v, /hidden|blocked|ausgeblendet|gesperrt|blockiert/i, k);
  }
  assert.match(EN["filter.cover"]!, /covered/i);
  assert.match(DE["filter.cover"]!, /abgedeckt/);
  for (const k of Object.keys(EN)) assert.doesNotMatch(k, /scam/i, k);
  for (const [k, v] of Object.entries(DE)) {
    assert.doesNotMatch(v, /\b(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer)\b/, `${k}: German addresses the reader with “du”`);
    assert.doesNotMatch(v, /Beitr[aä]g/i, `${k}: “Post”, not “Beitrag”`);
    if (/\bposts?\b/i.test(EN[k]!)) assert.match(v, /\bPosts?\b|\{posts\}/, `${k}: German says “Post”`);
  }
});

test("the card says its two limits in both languages: the keyboard reaches Show last; an AI match for a post already in view is not covered afterwards", () => {
  assert.match(EN["filter.where"]!, /keyboard its Show button comes last/);
  assert.match(DE["filter.where"]!, /Tastatur kommt ihr Knopf „Anzeigen“ erst ganz am Ende/);
  for (const k of ["filter.hint.politics", "filter.hint.conflict"]) {
    assert.match(EN[k]!, /but not one you already see when the answer arrives\.$/, k);
    assert.match(DE[k]!, /aber keinen, den du schon siehst, wenn die Antwort kommt\.$/, k);
  }
});

/** a fake chrome.storage.local that holds `saved` under the prefs key (copied from ui/test/contra-overlay.test.ts) */
function prefStorage(saved: Record<string, unknown>) {
  const sets: Record<string, unknown>[] = [];
  let stored: Record<string, unknown> = { "fedo.ui.prefs": saved };
  g.chrome = {
    storage: {
      local: { get: async (key: string) => ({ [key]: stored[key] }), set: async (v: Record<string, unknown>) => { sets.push(v); stored = { ...stored, ...v }; } },
      onChanged: { addListener() {}, removeListener() {} },
    },
  };
  return { sets, last: () => (sets.at(-1)?.["fedo.ui.prefs"] ?? {}) as Record<string, unknown> };
}

test("prefs stored before the filter existed: no `filters`, every switch off, the scam switch keeps its stored state", async () => {
  const store = prefStorage({ theme: "dark", hideScam: false });
  try {
    const { loadPrefs } = await import("../prefs");
    const prefs = await loadPrefs();
    assert.equal("filters" in prefs, false);
    assert.deepEqual(filtersOf(prefs), {});
    assert.equal(prefs.hideScam, false);
    assert.equal(prefs.theme, "dark");
    assert.equal(store.sets.length, 0, "reading the prefs writes nothing back");
  } finally {
    delete g.chrome;
  }
});
