import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POST_SITUATIONS, type AnalyzerConfig } from "@contracts";
import { createAnalyzer } from "../../ai/index";
import { analyzerConfig } from "../config";
import { readRows } from "../data";
import { checkSituationRow, isSituationRow, situationSummary, sweepSituations, SWEEP_FROM, SWEEP_LEAD, teeSituationAnswers,
  type Gold, type SituationCheck } from "../situation";

const GOLD = "eval/gold/situations.jsonl";
const idNumber = (id: string) => Number(id.match(/(\d+)$/)?.[1] ?? 0);

test("situations gold: 26 to 30 unique rows, every key bilingual in both splits, targeted hard negatives in both languages", () => {
  const rows = readRows(GOLD, isSituationRow);
  assert.ok(rows.length >= 26 && rows.length <= 30, String(rows.length));
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.equal(new Set(rows.map(r => r.text)).size, rows.length);
  for (const key of POST_SITUATIONS) {
    const positives = rows.filter(r => r.situation === key);
    assert.ok(positives.length >= 4, key);
    assert.deepEqual(new Set(positives.map(r => r.lang)), new Set(["en", "de"]), key);
    assert.ok(positives.some(r => idNumber(r.id) % 2 === 1), key + " has a dev row");
    assert.ok(positives.some(r => idNumber(r.id) % 2 === 0), key + " has a holdout row");
  }
  const none = rows.filter(r => r.situation === "none");
  assert.ok(none.length >= 10);
  for (const lang of ["en", "de"]) assert.ok(none.filter(r => r.lang === lang).length >= 4, lang);
  for (const r of none) assert.ok(r.note?.startsWith("Hard negative for "), r.id);
});

test("situation row guard rejects malformed rows", () => {
  const good = { id: "sit-001", lang: "en", platform: "x", text: "Polls open at 7am.", situation: "election" };
  assert.ok(isSituationRow(good));
  assert.ok(isSituationRow({ ...good, situation: "none", note: "Hard negative for election: x." }));
  for (const bad of [{ ...good, id: "sit-1" }, { ...good, id: "core-001" }, { ...good, lang: "fr" }, { ...good, platform: "tiktok" },
    { ...good, text: "  " }, { ...good, situation: "dispute" }, { ...good, note: 3 }, null, []]) {
    assert.equal(isSituationRow(bad), false, JSON.stringify(bad));
  }
});

test("situationSummary: one-vs-rest on what was shown; fallback rows are excluded from every other number", () => {
  const row = (gold: SituationCheck["gold"], shown: SituationCheck["shown"], latencyMs: number, fallback = false): SituationCheck =>
    ({ id: "sit-" + latencyMs, gold, shown, source: fallback ? "local" : "jev", latencyMs, fallback });
  const s = situationSummary([
    row("election", "election", 100), // right hit
    row("fundraising", "civic_action", 200), // wrong key
    row("none", "legal_case", 300), // shown on a none row
    row("none", "none", 400), // quiet none
    row("election", "none", 9_999, true), // fallback: counts nowhere else
  ]);
  assert.equal(s.rows, 4);
  assert.equal(s.fallbacks, 1);
  assert.equal(s.hits, 1);
  assert.equal(s.positives, 2);
  assert.equal(s.wrongShown, 2);
  assert.equal(s.quietOnNone, 1);
  assert.equal(s.noneTotal, 2);
  const k = Object.fromEntries(s.keys.map(x => [x.key, x]));
  assert.deepEqual(k.election, { key: "election", tp: 1, fp: 0, fn: 0, precision: 1, recall: 1 });
  assert.deepEqual(k.fundraising, { key: "fundraising", tp: 0, fp: 0, fn: 1, precision: null, recall: 0 });
  assert.deepEqual(k.civic_action, { key: "civic_action", tp: 0, fp: 1, fn: 0, precision: 0, recall: null });
  assert.deepEqual(k.legal_case, { key: "legal_case", tp: 0, fp: 1, fn: 0, precision: 0, recall: null });
  assert.equal(s.latencyMs.p50, 250);
  assert.ok(s.latencyMs.p95! < 400 && s.latencyMs.p95! > 300);
});

test("sweepSituations: a stricter FROM never adds hits; the sharpening changes the rows", () => {
  const captured: { gold: Gold; raw: Record<string, number> }[] = [
    { gold: "election", raw: { sit_election: 0.95, sit_fundraising: 0.1 } },
    { gold: "fundraising", raw: { sit_fundraising: 0.75, sit_civic_action: 0.55 } },
    { gold: "none", raw: { sit_legal_case: 0.92, sit_election: 0.6 } },
  ];
  const identity = sweepSituations(captured, p => p);
  const openai = sweepSituations(captured, p => p ** 4);
  for (const sweep of [identity, openai]) {
    assert.equal(sweep.length, SWEEP_FROM.length * SWEEP_LEAD.length);
    for (const lead of SWEEP_LEAD) {
      const hits = SWEEP_FROM.map(from => sweep.find(r => r.from === from && r.lead === lead)!.hits);
      for (let i = 1; i < hits.length; i++) assert.ok(hits[i]! <= hits[i - 1]!, `lead ${lead}: ${hits.join(",")}`);
    }
  }
  assert.deepEqual(identity[0], { from: 0.5, lead: 0.1, hits: 2, wrongShown: 1, quietOnNone: 0 });
  assert.deepEqual(openai[0], { from: 0.5, lead: 0.1, hits: 1, wrongShown: 1, quietOnNone: 0 });
  assert.notDeepEqual(identity, openai);
});

const JEV: AnalyzerConfig = { mode: "jev", jevApiUrl: "https://example.test/decisions", jevApiKey: "k" };
interface Body { questions: Record<string, unknown> }
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as Body;
const hasSit = (b: Body) => Object.keys(b.questions).some(k => k.startsWith("sit_"));

test("runner pieces: local never calls fetch; a synthetic Jev answer shows the context, the tee captures it and --ab adds one request", async t => {
  const election = readRows(GOLD, isSituationRow).find(r => r.situation === "election")!;

  const net = t.mock.method(globalThis, "fetch", () => { throw new Error("Offline test"); });
  const local = await checkSituationRow(createAnalyzer(analyzerConfig("local").config), election, false);
  assert.equal(local.shown, "none");
  assert.equal(local.fallback, false);
  assert.equal(net.mock.callCount(), 0);
  net.mock.restore();

  const fake = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = bodyOf(init);
    return Response.json({ answers: Object.fromEntries(Object.keys(body.questions).map(k => [k, { type: "noul", noul: k === "sit_election" ? 0.95 : 0.03 }])) });
  });
  const faked = globalThis.fetch;
  const plain = await checkSituationRow(createAnalyzer(JEV), election, true);
  assert.deepEqual([plain.shown, plain.score, plain.fallback], ["election", 0.95, false]);
  const perRow = fake.mock.callCount();

  const tee = teeSituationAnswers();
  try {
    const seen = await checkSituationRow(createAnalyzer(JEV), election, true);
    await tee.settled();
    assert.equal(seen.shown, "election");
    assert.equal(tee.last()?.raw.sit_election, 0.95);
    assert.equal(tee.last()?.raw.sit_legal_case, 0.03);
    assert.equal(tee.last()?.withoutMs, undefined);
    assert.ok(tee.last()!.wholeMs >= 0);
    tee.reset();
    assert.equal(tee.last(), undefined);
  } finally { tee.restore(); }
  assert.equal(globalThis.fetch, faked);
  assert.equal(fake.mock.callCount(), 2 * perRow);

  const ab = teeSituationAnswers({ ab: true });
  const before = fake.mock.callCount();
  try {
    await checkSituationRow(createAnalyzer(JEV), election, true);
    await ab.settled();
    assert.ok(typeof ab.last()?.withoutMs === "number");
  } finally { ab.restore(); }
  assert.equal(globalThis.fetch, faked);
  const calls = fake.mock.calls.slice(before).map(c => bodyOf(c.arguments[1]!));
  assert.equal(calls.length, perRow + 1);
  const whole = calls.filter(b => "humor" in b.questions);
  assert.equal(whole.length, 2);
  const [withSit, without] = whole as [Body, Body];
  assert.ok(hasSit(withSit));
  assert.ok(!hasSit(without));
  // The extra request is the whole-post request minus the four sit_ questions, sent after the analyzer's own one.
  assert.deepEqual(without, { ...withSit, questions: Object.fromEntries(Object.entries(withSit.questions).filter(([k]) => !k.startsWith("sit_"))) });
  assert.ok(calls.indexOf(without) > calls.indexOf(withSit));
});

test("tee on the OpenAI Decisions shape: raw answers stay unsharpened, --ab drops the sit_ predicates from the list", async t => {
  const election = readRows(GOLD, isSituationRow).find(r => r.situation === "election")!;
  interface Predicate { name: string }
  const fake = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { questions } = JSON.parse(String(init.body)) as { questions: Predicate[] };
    return Response.json({ answers: questions.map(q => ({ type: "predicate", name: q.name, probability: q.name === "sit_election" ? 0.97 : 0.5 })) });
  });
  const tee = teeSituationAnswers({ ab: true });
  try {
    const seen = await checkSituationRow(createAnalyzer({ mode: "jev", jevApiUrl: "https://api.openai.com/v1/decisions", jevApiKey: "k" }), election, true);
    await tee.settled();
    assert.deepEqual([seen.shown, seen.score], ["election", 0.89]); // 0.97^4 in the product
    assert.equal(tee.last()?.raw.sit_election, 0.97); // the raw number in the capture
    assert.equal(tee.last()?.raw.sit_civic_action, 0.5);
  } finally { tee.restore(); }
  const lists = fake.mock.calls.map(c => (JSON.parse(String(c.arguments[1]!.body)) as { questions: Predicate[] }).questions.map(q => q.name));
  const whole = lists.filter(names => names.includes("humor"));
  assert.equal(whole.length, 2);
  assert.ok(whole[0]!.includes("sit_legal_case"));
  assert.deepEqual(whole[1], whole[0]!.filter(n => !n.startsWith("sit_")));
});

test("runner never handles the endpoint, so its report file cannot hold it (JEV_API_URL may name a private host or carry a token)", () => {
  const source = readFileSync("eval/run-situations.ts", "utf8");
  assert.ok(!/\bendpoint\b/.test(source), "eval/run-situations.ts mentions the endpoint");
  assert.ok(!/jevApiKey|API_KEY/.test(source), "eval/run-situations.ts mentions a key");
});
