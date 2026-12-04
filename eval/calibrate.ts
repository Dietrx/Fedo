import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { object, isLabels, TEXT_KEYS, writeAtomic, type TextKey } from "./data";
import { isotonic } from "./isotonic";
import { samplesFor, validObservation, type Prediction } from "./predictions";

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  report: { type: "string" }, out: { type: "string", default: "ai/calibration.json" },
} });
const path = values.report ?? positionals[0];
if (!path) throw new Error("Usage: tsx eval/calibrate.ts --report=FILE [--out=FILE]");
const report: unknown = JSON.parse(readFileSync(path, "utf8"));
if (!object(report) || report.version !== 1 || typeof report.dataset !== "string" || typeof report.analyzer !== "string" ||
    !Array.isArray(report.predictions)) throw new Error("Expected a v1 text evaluation report");
const seen = new Set<string>();
const predictions = report.predictions.map((r: unknown): Prediction => {
  if (!object(r) || typeof r.id !== "string" || seen.has(r.id) || !isLabels(r.labels)
    || !validObservation(r)) throw new Error("Invalid or duplicate report prediction");
  seen.add(r.id);
  return { ...r, id: r.id, labels: r.labels, cached: r.cached === true };
});
const signals: Partial<Record<TextKey, ReturnType<typeof isotonic>>> = {};
for (const key of TEXT_KEYS) {
  const samples = samplesFor(predictions, key);
  if (samples.length >= 30 && samples.some(s => s.label === 0) && samples.some(s => s.label === 1)) signals[key] = isotonic(samples);
}
const table = { version: 1, createdAt: new Date().toISOString(), dataset: report.dataset, datasetHash: report.datasetHash,
  analyzer: report.analyzer, model: report.model, engineHash: report.engineHash, signals };
writeAtomic(values.out, JSON.stringify(table, null, 2) + "\n");
console.log("Fit %d signal curves from %s → %s", Object.keys(signals).length, path, values.out);
