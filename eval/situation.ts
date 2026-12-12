/**
 * The context row (code name `situation`, reader word "Context"): gold rows, the runner's pieces and the threshold sweep.
 * Gold: eval/gold/situations.jsonl (28 synthetic rows, invented people and places). Runner: eval/run-situations.ts.
 * The set is small and written by the team that wrote the questions, so its numbers are optimistic: it guards against
 * over-firing and gives the sweep something to score, it does not prove accuracy on real feeds.
 */
import { isPostSituation, POST_SITUATIONS, type AnalysisInput, type AnalysisResult, type Analyzer, type PostSituation } from "@contracts";
import { pickSituation, type SituationAnswers } from "../ai/situation";
import { object } from "./data";

export interface SituationRow { id: string; lang: "en" | "de"; platform: "x" | "web"; text: string; situation: PostSituation | "none"; note?: string }
export type Gold = SituationRow["situation"];

export function isSituationRow(x: unknown): x is SituationRow {
  return object(x) && typeof x.id === "string" && /^sit-\d{3}$/.test(x.id)
    && (x.lang === "en" || x.lang === "de") && (x.platform === "x" || x.platform === "web")
    && typeof x.text === "string" && x.text.trim().length > 0
    && (x.situation === "none" || isPostSituation(x.situation))
    && (x.note === undefined || typeof x.note === "string");
}

/** Same item shape as inputOf in eval/data.ts. */
export function situationInput(row: SituationRow): AnalysisInput {
  return { kind: "post", item: { id: row.id, platform: row.platform, author: { handle: "" }, text: row.text,
    hashtags: Array.from(row.text.matchAll(/#([\p{L}\p{N}_]+)/gu), m => m[1]!), media: [], scrapedAt: 0 } };
}

export interface SituationCheck {
  id: string; gold: Gold; shown: Gold; score?: number; source: AnalysisResult["source"]; latencyMs: number;
  /** A cloud run that fell back to the local engine: excluded from every other number. */
  fallback: boolean;
}
export async function checkSituationRow(analyzer: Analyzer, row: SituationRow, cloud: boolean): Promise<SituationCheck> {
  const result = await analyzer.analyze(situationInput(row));
  return { id: row.id, gold: row.situation, shown: result.situation?.key ?? "none", score: result.situation?.score,
    source: result.source, latencyMs: result.latencyMs, fallback: cloud && result.source === "local" };
}

/** p50 / p95 with linear interpolation (same method as latencyPercentiles in ./metrics, which stops at p90). */
export function percentiles(values: readonly number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const quantile = (q: number) => {
    if (!sorted.length) return null;
    const index = (sorted.length - 1) * q;
    const lower = sorted[Math.floor(index)]!, upper = sorted[Math.ceil(index)]!;
    return lower + (upper - lower) * (index % 1);
  };
  return { p50: quantile(0.5), p95: quantile(0.95) };
}

export function situationSummary(rows: readonly SituationCheck[]) {
  const counted = rows.filter(r => !r.fallback);
  const none = counted.filter(r => r.gold === "none"), positives = counted.filter(r => r.gold !== "none");
  // One-vs-rest on what was shown: a key shown on a row of another key is a false positive for the shown key and a
  // false negative for the gold key.
  const keys = POST_SITUATIONS.map(key => {
    const tp = counted.filter(r => r.shown === key && r.gold === key).length;
    const fp = counted.filter(r => r.shown === key && r.gold !== key).length;
    const fn = counted.filter(r => r.gold === key && r.shown !== key).length;
    return { key, tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
  });
  return {
    rows: counted.length, keys,
    wrongShown: counted.filter(r => r.shown !== "none" && r.shown !== r.gold).length,
    quietOnNone: none.filter(r => r.shown === "none").length, noneTotal: none.length,
    hits: positives.filter(r => r.shown === r.gold).length, positives: positives.length,
    fallbacks: rows.length - counted.length,
    latencyMs: percentiles(counted.map(r => r.latencyMs)),
  };
}

// ── Capture (cloud runs only) ───────────────────────────────────────────────────────────────────────────────────────

export interface SituationCapture {
  /** The UNSHARPENED sit_* answers as the provider sent them (`probability`, else `noul`). */
  raw: Record<string, number>;
  /** Round trip of the whole-post request, body included. */
  wholeMs: number;
  /** --ab only: the same request without the sit_ questions, sent after the analyzer's own request returned. */
  withoutMs?: number;
}

const SIT = "sit_";
const isSit = (name: string) => name.startsWith(SIT);
/** Jev: `questions` is a map by name. OpenAI Decisions: a list of { name }. */
function questionNames(body: unknown): string[] {
  const q = object(body) ? body.questions : undefined;
  if (Array.isArray(q)) return q.map(x => (object(x) && typeof x.name === "string" ? x.name : ""));
  return object(q) ? Object.keys(q) : [];
}
function withoutSituations(body: Record<string, unknown>): Record<string, unknown> {
  const q = body.questions;
  if (Array.isArray(q)) return { ...body, questions: q.filter(x => !(object(x) && typeof x.name === "string" && isSit(x.name))) };
  return { ...body, questions: Object.fromEntries(Object.entries(q as Record<string, unknown>).filter(([k]) => !isSit(k))) };
}
/** Answers as a list with `name` (OpenAI) or a map by name (Jev, tolerated for OpenAI too). */
function situationAnswers(json: unknown): Record<string, number> {
  const answers = object(json) ? json.answers : undefined;
  const entries: [string, unknown][] = Array.isArray(answers)
    ? answers.map((a): [string, unknown] => [object(a) && typeof a.name === "string" ? a.name : "", a])
    : object(answers) ? Object.entries(answers) : [];
  const raw: Record<string, number> = {};
  for (const [name, a] of entries) {
    if (!isSit(name) || !object(a)) continue;
    const value = typeof a.probability === "number" ? a.probability : a.noul;
    if (typeof value === "number" && Number.isFinite(value)) raw[name] = value;
  }
  return raw;
}
function parseBody(body: unknown): Record<string, unknown> | undefined {
  if (typeof body !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    return object(parsed) ? parsed : undefined;
  } catch { return undefined; }
}

/**
 * Wraps globalThis.fetch. Only the whole-post request (its questions contain sit_election) is timed and its raw
 * sit_* answers stored; every other request passes through untouched. With `ab` the same request is sent once more
 * through the ORIGINAL fetch without the sit_ questions, AFTER the analyzer's own request returned (its 3 s budget
 * is already running, so never before), with its own 10 s timeout; only its latency is kept.
 * `settled()` resolves once that extra request is done, so the runner can read `last()` with `withoutMs`.
 */
export function teeSituationAnswers(opts: { ab?: boolean } = {}) {
  const original = globalThis.fetch;
  let capture: SituationCapture | undefined;
  let pending: Promise<void> = Promise.resolve();
  const measureWithout = async (input: Parameters<typeof fetch>[0], init: RequestInit, body: Record<string, unknown>, into: SituationCapture) => {
    const start = performance.now();
    try {
      const res = await original(input, { ...init, body: JSON.stringify(withoutSituations(body)), signal: AbortSignal.timeout(10_000) });
      await res.text();
      if (res.ok) into.withoutMs = performance.now() - start;
    } catch { /* no number for this row: the report counts the measured rows */ }
  };
  const tee = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const body = parseBody(init?.body);
    if (!init || !body || !questionNames(body).includes(SIT + "election")) return original(input, init);
    const start = performance.now();
    const res = await original(input, init);
    // A 429 is retried by the analyzer (the retry is captured instead); any other error becomes a fallback row.
    // Neither gets an --ab request, so a rate limit is never made worse.
    if (!res.ok) return res;
    let raw: Record<string, number> = {};
    try { raw = situationAnswers(await res.clone().json()); } catch { /* not JSON: no answers to keep */ }
    const current: SituationCapture = { raw, wholeMs: performance.now() - start };
    capture = current;
    if (opts.ab) pending = Promise.all([pending, measureWithout(input, init, body, current)]).then(() => {});
    return res;
  }) as typeof fetch;
  globalThis.fetch = tee;
  return {
    last: () => capture,
    reset() { capture = undefined; },
    restore() { if (globalThis.fetch === tee) globalThis.fetch = original; },
    settled: () => pending,
  };
}

// ── Threshold sweep ─────────────────────────────────────────────────────────────────────────────────────────────────

export const SWEEP_FROM = [0.5, 0.6, 0.7, 0.8] as const;
export const SWEEP_LEAD = [0.1, 0.15, 0.2, 0.25] as const;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

/**
 * pickSituation on the sharpened raw answers for every FROM x LEAD pair. Humour and advertising gating are ignored
 * here (situationOf applies them in the product), so these numbers can be a little more permissive than the product.
 * Raw answers are clamped to 0..1 first, as ai/jev.ts does for both providers.
 */
export function sweepSituations(captured: readonly { gold: Gold; raw: Record<string, number> }[], sharpen: (p: number) => number) {
  const answers = captured.map(c => ({ gold: c.gold, answers: Object.fromEntries(Object.entries(c.raw)
    .filter(([k, v]) => isSit(k) && Number.isFinite(v)).map(([k, v]) => [k, sharpen(clamp(v))])) as SituationAnswers }));
  return SWEEP_FROM.flatMap(from => SWEEP_LEAD.map(lead => {
    let hits = 0, wrongShown = 0, quietOnNone = 0;
    for (const c of answers) {
      const shown: Gold = pickSituation(c.answers, from, lead)?.key ?? "none";
      if (c.gold !== "none" && shown === c.gold) hits++;
      if (shown !== "none" && shown !== c.gold) wrongShown++;
      if (c.gold === "none" && shown === "none") quietOnNone++;
    }
    return { from, lead, hits, wrongShown, quietOnNone };
  }));
}
