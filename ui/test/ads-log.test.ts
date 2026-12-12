/**
 * The advertising record (ui/log.ts): what a log entry keeps of the result's AdNotice, the second store "fedo.ui.ads"
 * next to the log, and the grouping and counts the dashboard draws from it. No DOM: a fake chrome.storage and plain objects.
 *   node --import tsx --test ui/test/*.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AdNotice, AnalysisResult, ItemMeta } from "@contracts";
import { adCounts, adKindOf, adRecord, appendLog, clearLog, entryFrom, exportEntries, flushLog, groupAds, loadAds, loadLog, onAdsChange, onLogChange, withEntry, type LogEntry } from "../log";

const g = globalThis as Record<string, unknown>;
const LOG = "fedo.ui.log", ADS = "fedo.ui.ads";

const anchor = (text = "post") => ({ innerText: text, textContent: text, querySelector: () => null }) as unknown as HTMLElement;
const result = (id: string, ad?: AdNotice): AnalysisResult => ({ itemId: id, signals: [], overall: { level: "none", score: 0 }, source: "local", latencyMs: 1, ...(ad ? { ad } : {}) });
/** A log entry as the overlay builds it, with a fixed time. */
const entry = (id: string, ts: number, ad?: AdNotice, meta?: ItemMeta): LogEntry => ({ ...entryFrom(id, anchor(`post ${id}`), result(id, ad), false, meta), ts });

/** A fake chrome.storage.local that answers one key or a list of keys per read, counts the reads and records every write. */
function fakeStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const sets: Record<string, unknown>[] = [];
  const gets: unknown[] = [];
  const listeners: ((changes: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
  const set = async (o: Record<string, unknown>) => {
    sets.push(o);
    Object.assign(store, o);
    for (const l of [...listeners]) l(Object.fromEntries(Object.keys(o).map((k) => [k, { newValue: o[k] }])), "local");
  };
  g.chrome = { storage: {
    local: {
      get: async (key: string | string[]) => {
        gets.push(key);
        return Object.fromEntries((Array.isArray(key) ? key : [key]).map((k) => [k, store[k]]));
      },
      set,
    },
    onChanged: { addListener: (l: (typeof listeners)[number]) => listeners.push(l), removeListener: (l: (typeof listeners)[number]) => listeners.splice(listeners.indexOf(l), 1) },
  } };
  return { store, sets, gets, set, ids: (key: string) => (store[key] as LogEntry[]).map((e) => e.id) };
}
/** A copy of ui/log.ts with its own buffer and listeners, as a second tab (or a fresh page) runs it. */
const freshLog = async (tag: string) => (await import(`../log?${tag}`)) as typeof import("../log");

test("entryFrom keeps who marked it, the pattern and the evidence of the result's advertising notice", () => {
  const labelled = entryFrom("x:1", anchor(), result("x:1", { kind: "labelled", by: "author", evidence: "  #ad \n", provider: "rules" }), false);
  assert.deepEqual([labelled.ad, labelled.adBy, labelled.adEvidence, labelled.adPattern], ["labelled", "author", "#ad", undefined]);
  const hidden = entryFrom("x:2", anchor(), result("x:2", { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code GLOW20", provider: "rules" }), false);
  assert.deepEqual([hidden.ad, hidden.adBy, hidden.adPattern, hidden.adEvidence], ["hidden", undefined, "personal_recommendation", "Use my code GLOW20"]);
  assert.equal(entryFrom("web:a1", anchor(), result("web:a1", { kind: "hidden", pattern: "paid_links" }), false).adPattern, "paid_links");
  assert.equal(entryFrom("x:3", anchor(), result("x:3", { kind: "labelled", by: "platform" }), false).adBy, "platform");
});

test("entryFrom: the evidence is trimmed and cut to 80 characters, and only a string is kept", () => {
  const long = `  ${"a".repeat(79)} b and more words after the cut  `;
  const cut = entryFrom("x:1", anchor(), result("x:1", { kind: "labelled", by: "author", evidence: long }), false).adEvidence!;
  assert.equal(cut, "a".repeat(79), "80 characters, the space at the cut trimmed away");
  assert.equal(entryFrom("x:1", anchor(), result("x:1", { kind: "labelled", by: "author", evidence: "x".repeat(200) }), false).adEvidence!.length, 80);
  // a cut in the middle of an emoji leaves no half character
  const emoji = entryFrom("x:1", anchor(), result("x:1", { kind: "labelled", by: "author", evidence: `${"x".repeat(79)}😀 tail` }), false).adEvidence!;
  assert.equal(emoji, "x".repeat(79));
  for (const evidence of [42, null, { toString: () => "<b>" }, ["#ad"], "   "]) {
    const e = entryFrom("x:1", anchor(), result("x:1", { kind: "labelled", by: "author", evidence: evidence as unknown as string }), false);
    assert.equal("adEvidence" in e, false, JSON.stringify(evidence));
  }
  // values the contract does not know are not stored
  const odd = entryFrom("x:1", anchor(), result("x:1", { kind: "labelled", by: "someone" as "author", pattern: "other" as "paid_links" }), false);
  assert.equal("adBy" in odd, false);
  assert.equal("adPattern" in odd, false);
  // no advertising notice: none of the fields
  const plain = entryFrom("x:1", anchor(), result("x:1"), false);
  for (const k of ["ad", "adBy", "adPattern", "adEvidence", "adModel"]) assert.equal(k in plain, false, k);
});

test("withEntry: an id is in each list once, the newest first; the log keeps 500, the advertising record 300", () => {
  let log: LogEntry[] = [], ads: LogEntry[] = [];
  for (let i = 0; i < 320; i++) ({ log, ads } = withEntry(log, ads, entry(`x:ad${i}`, i, { kind: "open" })));
  assert.equal(ads.length, 300);
  assert.equal(ads[0]!.id, "x:ad319");
  assert.equal(ads[299]!.id, "x:ad20", "the oldest advertising left at the cap");
  // the same id again: moved to the front, not doubled
  ({ log, ads } = withEntry(log, ads, entry("x:ad100", 999, { kind: "hidden" })));
  assert.equal(ads.filter((e) => e.id === "x:ad100").length, 1);
  assert.equal(log.filter((e) => e.id === "x:ad100").length, 1);
  assert.deepEqual([ads[0]!.id, ads[0]!.ad, log[0]!.id], ["x:ad100", "hidden", "x:ad100"]);
  // 500 ordinary posts push all advertising out of the log; the record keeps it
  for (let i = 0; i < 500; i++) ({ log, ads } = withEntry(log, ads, entry(`x:p${i}`, 2000 + i)));
  assert.equal(log.length, 500);
  assert.equal(log.some((e) => e.ad), false);
  assert.equal(ads.length, 300);
  assert.equal(ads.every((e) => e.ad), true);
});

test("withEntry: a post whose later result has no advertising leaves the record and stays in the log", () => {
  const first = withEntry([], [], entry("x:1", 1, { kind: "hidden", pattern: "personal_recommendation" }));
  assert.deepEqual([first.log.length, first.ads.length], [1, 1]);
  const later = withEntry(first.log, first.ads, entry("x:1", 2));
  assert.deepEqual(later.ads, []);
  assert.deepEqual(later.log.map((e) => [e.id, e.ad]), [["x:1", undefined]]);
});

test("appendLog collects; flushLog writes the log and the advertising record in ONE read and ONE write; clearLog empties both", async () => {
  const s = fakeStorage();
  try {
    await appendLog(entry("x:1", 1));
    await appendLog(entry("x:2", 2, { kind: "labelled", by: "platform", evidence: "Ad" }));
    await appendLog(entry("tiktok:3", 3, { kind: "hidden", pattern: "personal_recommendation", evidence: "Use my code" }));
    assert.deepEqual([s.gets.length, s.sets.length], [0, 0], "appendLog itself touches no storage");
    await flushLog();
    assert.deepEqual(s.gets, [[LOG, ADS]], "one read of both keys");
    assert.equal(s.sets.length, 1, "one write for the three entries");
    assert.deepEqual(Object.keys(s.sets[0]!).sort(), [ADS, LOG]);
    assert.deepEqual(s.ids(LOG), ["tiktok:3", "x:2", "x:1"]);
    assert.deepEqual(s.ids(ADS), ["tiktok:3", "x:2"]);
    assert.deepEqual((await loadAds()).map((e) => [e.id, e.adBy ?? e.adPattern, e.adEvidence]), [["tiktok:3", "personal_recommendation", "Use my code"], ["x:2", "platform", "Ad"]]);
    // analysed again without advertising: out of the record in the same write
    await appendLog(entry("x:2", 4));
    await flushLog();
    assert.deepEqual(s.ids(ADS), ["tiktok:3"]);
    assert.deepEqual(s.ids(LOG), ["x:2", "tiktok:3", "x:1"]);
    await flushLog();
    assert.equal(s.sets.length, 2, "nothing waiting: nothing written");

    await clearLog();
    assert.deepEqual(s.sets.at(-1), { [LOG]: [], [ADS]: [] });
    assert.deepEqual([await loadLog(), await loadAds()], [[], []]);
    // after a clear the record is not filled from the (empty) log again
    await appendLog(entry("x:9", 9));
    await flushLog();
    assert.deepEqual([s.ids(LOG), s.ids(ADS)], [["x:9"], []]);
  } finally { delete g.chrome; }
});

test("50 appends, then flushLog: exactly 1 read and 1 write; newest first; the advertising entry is in the record", async () => {
  const s = fakeStorage({ [LOG]: [entry("x:old", 0)], [ADS]: [] });
  try {
    for (let i = 1; i <= 50; i++) void appendLog(entry(`x:${i}`, i, i === 17 ? { kind: "open" } : undefined));
    await flushLog();
    assert.deepEqual([s.gets.length, s.sets.length], [1, 1]);
    const ids = s.ids(LOG);
    assert.equal(ids.length, 51);
    assert.deepEqual(ids.slice(0, 3), ["x:50", "x:49", "x:48"]);
    assert.equal(ids.at(-1), "x:old", "the stored entries stay behind the new ones");
    assert.deepEqual(s.ids(ADS), ["x:17"]);
  } finally { delete g.chrome; }
});

test("a later entry for the same id replaces the earlier one before the write, and takes the later place", async () => {
  const s = fakeStorage();
  try {
    void appendLog(entry("x:1", 1, { kind: "open" }));
    void appendLog(entry("x:2", 2));
    void appendLog(entry("x:1", 3)); // analysed again: no advertising any more
    await flushLog();
    assert.deepEqual(s.ids(LOG), ["x:1", "x:2"]);
    assert.deepEqual(s.ids(ADS), []);
    assert.equal((s.store[LOG] as LogEntry[])[0]!.ts, 3);
  } finally { delete g.chrome; }
});

test("clearLog after buffered appends: both lists stay empty after a later flush", async () => {
  const s = fakeStorage({ [LOG]: [entry("x:old", 0, { kind: "open" })], [ADS]: [entry("x:old", 0, { kind: "open" })] });
  try {
    void appendLog(entry("x:1", 1, { kind: "open" }));
    void appendLog(entry("x:2", 2));
    await clearLog();
    await flushLog();
    assert.deepEqual([s.store[LOG], s.store[ADS]], [[], []]);
    assert.equal(s.sets.length, 1, "only the clear was written");
  } finally { delete g.chrome; }
});

test("results that arrive together all land in one write", async () => {
  const s = fakeStorage();
  try {
    await Promise.all([1, 2, 3, 4].map((i) => appendLog(entry(`x:${i}`, i, i % 2 ? { kind: "open" } : undefined))));
    await flushLog();
    assert.deepEqual(s.ids(LOG), ["x:4", "x:3", "x:2", "x:1"]);
    assert.deepEqual(s.ids(ADS), ["x:3", "x:1"]);
    assert.equal(s.sets.length, 1);
  } finally { delete g.chrome; }
});

test("the first entry after a quiet spell is written with the next task; later ones wait until 5 s after the last write", async () => {
  const s = fakeStorage();
  try {
    const page = await freshLog("quiet");
    await page.appendLog(entry("x:1", 1));
    await page.appendLog(entry("x:2", 2));
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(s.sets.length, 1, "written by itself, both entries together");
    assert.deepEqual(s.ids(LOG), ["x:2", "x:1"]);
    await page.appendLog(entry("x:3", 3));
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(s.sets.length, 1, "within 5 s of the last write: it waits");
    await page.flushLog();
    assert.equal(s.sets.length, 2);
  } finally { delete g.chrome; }
});

test("a hidden or left page writes what waits at once", async () => {
  const s = fakeStorage();
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  g.window = win;
  g.document = doc;
  try {
    const page = await freshLog("hidden");
    await page.appendLog(entry("x:1", 1));
    await page.flushLog(); // a write a moment ago: the next entries would wait about 5 s
    await page.appendLog(entry("x:2", 2));
    doc.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setImmediate(r));
    assert.equal(s.sets.length, 1, "still visible: x:2 waits");
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setImmediate(r));
    assert.equal(s.sets.length, 2, "hidden: written at once");
    assert.deepEqual(s.ids(LOG), ["x:2", "x:1"]);
    doc.hidden = false;
    await page.appendLog(entry("x:3", 3));
    win.dispatchEvent(new Event("pagehide"));
    await new Promise((r) => setImmediate(r));
    assert.equal(s.sets.length, 3, "left: written at once");
    assert.deepEqual(s.ids(LOG), ["x:3", "x:2", "x:1"]);
    await page.flushLog();
    assert.equal(s.sets.length, 3, "nothing left to write");
  } finally {
    delete g.chrome;
    delete g.window;
    delete g.document;
  }
});

test("a closed tab: what waits is written within the event, without a read whose answer would never arrive; other tabs' writes stay", async () => {
  const s = fakeStorage({ [LOG]: [entry("x:0", 0)], [ADS]: [] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  g.window = win;
  g.document = doc;
  try {
    const tabA = await freshLog("closedA");
    const tabB = await freshLog("closedB");
    await tabA.appendLog(entry("x:1", 1));
    await tabA.flushLog();
    // another tab writes after it: tab A hears of it (storage.onChanged) and keeps that state
    await tabB.appendLog(entry("x:2", 2, { kind: "open" }));
    await tabB.flushLog();
    await tabA.appendLog(entry("x:3", 3)); // a write a moment ago: x:3 waits
    // the tab is closed: its context goes away, no read is answered any more
    (g.chrome as { storage: { local: { get: unknown } } }).storage.local.get = () => new Promise(() => {});
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("pagehide"));
    assert.equal(s.sets.length, 3, "one write, sent within the event");
    assert.deepEqual(s.ids(LOG), ["x:3", "x:2", "x:1", "x:0"]);
    assert.deepEqual(s.ids(ADS), ["x:2"], "tab B's advertising entry is kept");
  } finally {
    delete g.chrome;
    delete g.window;
    delete g.document;
  }
});

test("a page left while its own write is under way: what waits goes on the queue behind it (nothing written twice or out of order)", async () => {
  const s = fakeStorage();
  const win = new EventTarget();
  g.window = win;
  try {
    const page = await freshLog("busy");
    await page.appendLog(entry("x:1", 1));
    await page.flushLog();
    const local = (g.chrome as { storage: { local: { get: (k: unknown) => Promise<Record<string, unknown>> } } }).storage.local;
    const realGet = local.get;
    let answer: () => void = () => {};
    local.get = (k) => new Promise((r) => { answer = () => r(realGet(k)); });
    await page.appendLog(entry("x:2", 2));
    const first = page.flushLog(); // its read waits
    await new Promise((r) => setImmediate(r));
    await page.appendLog(entry("x:3", 3));
    win.dispatchEvent(new Event("pagehide"));
    assert.equal(s.sets.length, 1, "no write from a copy while a read of this page is unanswered");
    local.get = realGet;
    answer();
    await first;
    await page.flushLog();
    assert.deepEqual(s.ids(LOG), ["x:3", "x:2", "x:1"]);
    assert.equal(s.sets.length, 3);
  } finally {
    delete g.chrome;
    delete g.window;
  }
});

test("clearLog rejects when the clearing write fails (the dashboard keeps its view); the next write goes on", async (t) => {
  t.mock.method(console, "debug", () => {});
  const s = fakeStorage({ [LOG]: [entry("x:old", 0)], [ADS]: [] });
  const local = (g.chrome as { storage: { local: { set: (o: Record<string, unknown>) => Promise<void> } } }).storage.local;
  const realSet = local.set;
  local.set = async () => { throw new Error("QUOTA_BYTES quota exceeded"); };
  try {
    await assert.rejects(clearLog(), /QUOTA_BYTES/);
    local.set = realSet;
    await appendLog(entry("x:1", 1));
    await flushLog();
    assert.deepEqual(s.ids(LOG), ["x:1", "x:old"], "the history was not cleared, and the queue still runs");
  } finally { delete g.chrome; }
});

test("a clear in another page (the dashboard) drops what this page still holds: seen before the clear, it does not come back", async () => {
  const s = fakeStorage({ [LOG]: [entry("x:old", 0)], [ADS]: [] });
  try {
    const page = await freshLog("clear");
    await page.appendLog(entry("x:1", 1));
    await page.flushLog();
    await page.appendLog(entry("x:2", 2));
    await s.set({ [LOG]: [], [ADS]: [] }); // the dashboard's clear
    await page.flushLog();
    assert.deepEqual([s.store[LOG], s.store[ADS]], [[], []]);
    // a post analysed after the clear is logged as usual
    await page.appendLog(entry("x:3", 3));
    await page.flushLog();
    assert.deepEqual(s.ids(LOG), ["x:3"]);
  } finally { delete g.chrome; }
});

test("two tabs that write one after the other: each entry lands, each tab in one write", async () => {
  const s = fakeStorage({ [LOG]: [entry("x:2", 2), entry("x:1", 1, { kind: "open" })], [ADS]: [entry("x:1", 1, { kind: "open" })] });
  try {
    const tabB = await freshLog("tabB");
    void appendLog(entry("x:3", 3, { kind: "labelled", by: "platform", evidence: "Ad" }));
    void tabB.appendLog(entry("web:a4", 4));
    await flushLog();
    await tabB.flushLog();
    assert.deepEqual(s.ids(LOG), ["web:a4", "x:3", "x:2", "x:1"]);
    assert.deepEqual(s.ids(ADS), ["x:3", "x:1"]);
    assert.equal(s.sets.length, 2);
  } finally { delete g.chrome; }
});

test("a write that fails is logged and dropped; the next one goes on", async (t) => {
  const debug = t.mock.method(console, "debug", () => {});
  const s = fakeStorage();
  const local = (g.chrome as { storage: { local: { set: (o: Record<string, unknown>) => Promise<void> } } }).storage.local;
  const realSet = local.set;
  local.set = async () => { throw new Error("QUOTA_BYTES quota exceeded"); };
  try {
    await appendLog(entry("x:1", 1));
    await flushLog();
    assert.equal(debug.mock.callCount(), 1);
    local.set = realSet;
    await appendLog(entry("x:2", 2));
    await flushLog();
    assert.deepEqual(s.ids(LOG), ["x:2"]);
  } finally { delete g.chrome; }
});

test("the first write after an update moves advertising that is still in the log into the record", async () => {
  // a log written before the record existed: `ad` only, no adBy / adEvidence, and no "fedo.ui.ads" key
  const old: LogEntry[] = [{ ...entry("x:old2", 20), ad: "labelled" }, entry("x:old1", 10), { ...entry("x:old0", 5), ad: "hidden" }];
  const s = fakeStorage({ [LOG]: old });
  try {
    assert.deepEqual(await loadAds(), []);
    await appendLog(entry("x:new", 30));
    await flushLog();
    assert.deepEqual(s.ids(ADS), ["x:old2", "x:old0"]);
    assert.deepEqual(s.ids(LOG), ["x:new", "x:old2", "x:old1", "x:old0"]);
  } finally { delete g.chrome; }
});

test("loadAds tolerates a broken value; onAdsChange reports the record like onLogChange reports the log", async () => {
  const s = fakeStorage({ [ADS]: "not a list" });
  try {
    assert.deepEqual(await loadAds(), []);
    s.store[ADS] = [];
    const seen: string[][] = [], seenLog: string[][] = [];
    const off = onAdsChange((a) => seen.push(a.map((e) => e.id)));
    const offLog = onLogChange((l) => seenLog.push(l.map((e) => e.id)));
    await appendLog(entry("x:1", 1, { kind: "open" }));
    await flushLog();
    await appendLog(entry("x:2", 2));
    await flushLog();
    assert.deepEqual(seen, [["x:1"], ["x:1"]]);
    assert.deepEqual(seenLog, [["x:1"], ["x:2", "x:1"]]);
    off(); offLog();
    await appendLog(entry("x:3", 3, { kind: "open" }));
    await flushLog();
    assert.equal(seen.length, 2, "no call after unsubscribing");
  } finally { delete g.chrome; }
});

test("no extension context: nothing is kept, read or written, nothing throws", async () => {
  delete g.chrome;
  await appendLog(entry("x:1", 1, { kind: "open" }));
  await flushLog();
  await clearLog();
  assert.deepEqual(await loadAds(), []);
  assert.equal(typeof onAdsChange(() => {}), "function");
});

test("adKindOf / adCounts: four kinds, older labelled entries apart, model estimates counted per kind", () => {
  const list: LogEntry[] = [
    entry("x:1", 1, { kind: "labelled", by: "platform", evidence: "Ad" }),
    entry("x:2", 2, { kind: "labelled", by: "platform", provider: "model" }), // a platform label is a fact whoever read it: no estimate
    entry("x:3", 3, { kind: "labelled", by: "author", evidence: "#ad" }),
    entry("x:4", 4, { kind: "labelled", by: "author", provider: "model" }),
    entry("x:5", 5, { kind: "hidden", pattern: "personal_recommendation", provider: "model" }),
    entry("x:6", 6, { kind: "hidden", pattern: "paid_links", provider: "rules" }),
    entry("x:7", 7, { kind: "open", provider: "model" }),
    { ...entry("x:8", 8), ad: "labelled" }, // logged before `adBy` existed
    entry("x:9", 9), // no advertising
  ];
  assert.deepEqual(list.map(adKindOf), ["platform", "platform", "author", "author", "hidden", "hidden", "open", "labelled", undefined]);
  assert.deepEqual(adCounts(list), {
    platform: { n: 2, model: 0 }, author: { n: 2, model: 1 }, labelled: { n: 1, model: 0 }, hidden: { n: 2, model: 1 }, open: { n: 1, model: 0 },
  });
  assert.equal(adKindOf({ ad: "sponsored" as "open" }), undefined, "a kind this version does not know is not counted");
});

test("adRecord: the record plus advertising only in the log; per id the newer entry wins, one without advertising drops out", () => {
  const ads = [entry("x:3", 30, { kind: "open" }), entry("x:2", 20, { kind: "hidden" }), entry("x:1", 10, { kind: "open" })];
  const log = [
    entry("x:4", 40), // ordinary post
    entry("x:2", 35), // analysed again, advertising gone
    { ...entry("x:0", 5), ad: "labelled" as const }, // old advertising that is only in the log
    entry("x:1", 10, { kind: "open" }), // in both
  ];
  assert.deepEqual(adRecord(ads, log).map((e) => e.id), ["x:3", "x:1", "x:0"]);
  assert.deepEqual(adRecord([], []), []);
  assert.deepEqual(adRecord(undefined as unknown as LogEntry[], null as unknown as LogEntry[]), [], "a broken store value is an empty list");
});

test("exportEntries: the log inside the time window plus advertising that is only in the record, newest first", () => {
  const log = [entry("x:9", 90), entry("x:8", 80, { kind: "open" }), entry("x:7", 20)];
  const ads = [
    entry("x:8", 80, { kind: "open" }), // still in the log: once in the file
    entry("x:5", 85, { kind: "hidden", pattern: "paid_links" }), // left the log, inside the window
    entry("x:4", 10, { kind: "labelled", by: "platform", evidence: "Ad" }), // left the log, before the window
  ];
  assert.deepEqual(exportEntries(log, ads, 50).map((e) => e.id), ["x:9", "x:5", "x:8"]);
  assert.deepEqual(exportEntries(log, ads, 0).map((e) => e.id), ["x:9", "x:5", "x:8", "x:7", "x:4"]);
  assert.deepEqual(exportEntries(log, [], 0), log, "no record: the log as before");
  assert.deepEqual(exportEntries(log, "broken" as unknown as LogEntry[], 50).map((e) => e.id), ["x:9", "x:8"]);
});

test("groupAds: by account, or by host for a news site; most frequent first, then the most recent; kinds and topics of the group", () => {
  const political = { key: "political_content" as const, score: 0.9 };
  const list: LogEntry[] = [
    { ...entry("x:1", 100, { kind: "labelled", by: "platform", evidence: "Ad" }, { handle: "brand", displayName: "Brand old name" }), signals: [political] },
    { ...entry("x:2", 300, { kind: "labelled", by: "platform", evidence: "Ad" }, { handle: "brand", displayName: "Brand" }), signals: [political] },
    { ...entry("x:3", 200, { kind: "open" }, { handle: "brand" }), signals: [{ key: "political_content", score: 0.4 }, { key: "fear_framing", score: 0.9 }] },
    entry("tiktok:4", 400, { kind: "hidden", pattern: "personal_recommendation", provider: "model" }, { handle: "brand" }),
    entry("web:a5", 250, { kind: "hidden", pattern: "paid_links" }, { handle: "news.example", displayName: "Jane Reporter" }),
    entry("web:c6", 150, { kind: "labelled", by: "platform", evidence: "Advertorial" }, { handle: "news.example" }),
    entry("x:7", 500), // no advertising: in no group
  ];
  const groups = groupAds(list);
  assert.deepEqual(groups.map((x) => [x.key, x.n, x.last]), [["x:brand", 3, 300], ["web:news.example", 2, 250], ["tiktok:brand", 1, 400]]);
  const [brand, site, tiktok] = groups as [typeof groups[0], typeof groups[0], typeof groups[0]];
  assert.deepEqual(brand.posts.map((e) => e.id), ["x:2", "x:3", "x:1"], "newest first");
  assert.equal(brand.displayName, "Brand", "the name on the newest post");
  assert.deepEqual(brand.kinds, [{ kind: "platform", n: 2, model: 0 }, { kind: "open", n: 1, model: 0 }]);
  assert.deepEqual(brand.topics, [{ key: "political_content", n: 2 }], "topics from 0.5 up; a technique is not a topic");
  // one article's byline never stands for the site
  assert.deepEqual([site.platform, site.handle, site.displayName], ["web", "news.example", undefined]);
  assert.deepEqual(site.kinds.map((k) => k.kind), ["platform", "hidden"]);
  assert.deepEqual(site.topics, []);
  // the same name on another platform is another account
  assert.deepEqual(tiktok.kinds, [{ kind: "hidden", n: 1, model: 1 }]);
  assert.deepEqual(groupAds([]), []);
});

test("groupAds: advertising whose account could not be read is not merged into one account", () => {
  // no handle in the meta and none in the page: authorFrom falls back to "unknown" for each of them
  const list: LogEntry[] = [
    entry("x:1", 100, { kind: "hidden", pattern: "personal_recommendation" }),
    entry("x:2", 300, { kind: "open" }),
    entry("x:3", 200, { kind: "labelled", by: "author", evidence: "#ad" }),
    entry("x:4", 50, { kind: "open" }, { handle: "brand" }),
  ];
  assert.deepEqual(list.slice(0, 3).map((e) => e.handle), ["unknown", "unknown", "unknown"]);
  const groups = groupAds(list);
  assert.deepEqual(groups.map((x) => [x.key, x.n, x.posts.map((e) => e.id)]), [
    ["x:unknown:x:2", 1, ["x:2"]], ["x:unknown:x:3", 1, ["x:3"]], ["x:unknown:x:1", 1, ["x:1"]], ["x:brand", 1, ["x:4"]],
  ]);
  assert.deepEqual(groups[0]!.kinds.map((k) => k.kind), ["open"], "its own kinds, not those of the others");
});
