import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { AnalysisResult, Analyzer, IntensityLevel } from "@contracts";
import { inputOf, object, TEXT_KEYS, writeAtomic, type Labels, type TextKey, type Post } from "./data";
import { LEVELS, probability } from "./metrics";
import type { Mode } from "./config";

export interface Observation {
  scores: Partial<Record<TextKey, number>>;
  predicted?: IntensityLevel;
  latencyMs: number;
  source: AnalysisResult["source"];
  status: "ok" | "insufficient" | "fallback";
}
export interface Prediction extends Observation {
  id: string; labels: Labels; expected?: IntensityLevel[]; cached: boolean;
}

export function hash(data: string) { return createHash("sha256").update(data).digest("hex"); }

export function engineFingerprint() {
  const h = createHash("sha256");
  for (const dir of ["ai", "contracts"]) {
    for (const name of readdirSync(dir).filter(n => n.endsWith(".ts") || n.endsWith(".json")).sort()) {
      h.update(name).update(readFileSync(join(dir, name)));
    }
  }
  return h.digest("hex");
}

export function validObservation(x: unknown): x is Observation {
  return object(x) && object(x.scores) && Object.entries(x.scores).every(([k, v]) =>
    TEXT_KEYS.some(key => key === k) && typeof v === "number" && v >= 0 && v <= 1)
    && typeof x.latencyMs === "number" && Number.isFinite(x.latencyMs) && x.latencyMs >= 0
    && (x.predicted === undefined || LEVELS.some(l => x.predicted === l))
    && ["local", "mock", "jev", "combined", "vision"].some(s => s === x.source)
    && ["ok", "insufficient", "fallback"].some(s => s === x.status);
}

export async function predict(row: Post, analyzer: Analyzer, mode: Mode, namespace: string, cacheDir: string): Promise<Prediction> {
  const input = inputOf(row);
  const path = join(cacheDir, hash(JSON.stringify([namespace, input])) + ".json");
  let observation: Observation | undefined;
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (validObservation(value) && value.status !== "fallback") observation = value;
  } catch (e) {
    if (!(e instanceof SyntaxError) && (e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const cached = observation !== undefined;
  if (!observation) {
    const start = performance.now();
    const result = await analyzer.analyze(input);
    const latencyMs = performance.now() - start;
    const scores: Observation["scores"] = {};
    for (const s of result.signals) if (s.key !== "synthetic_media") scores[s.key] = probability(s.score);
    const fallback = mode !== "local" && (result.source === "local" || result.source === "mock");
    observation = { scores, predicted: result.overall?.level, source: result.source, latencyMs,
      status: fallback ? "fallback" : result.coverage === "insufficient" ? "insufficient" : "ok" };
    // A temporary provider outage must not poison future model comparisons.
    if (!fallback) writeAtomic(path, JSON.stringify(observation));
  }
  return { id: row.id, labels: row.labels, expected: row.level, cached, ...observation };
}

export async function concurrentMap<T, R>(rows: T[], concurrency: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const result = new Array<R>(rows.length);
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const i = next++;
      result[i] = await fn(rows[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, worker));
  return result;
}

export function samplesFor(rows: Prediction[], key: TextKey) {
  return rows.flatMap(row => {
    const score = row.scores[key], label = row.labels[key];
    return row.status === "ok" && score !== undefined && label !== undefined ? [{ score, label }] : [];
  });
}
