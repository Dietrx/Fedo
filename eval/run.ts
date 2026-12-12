import { statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createAnalyzer } from "../ai/index";
import { isPost, readRows, writeAtomic } from "./data";
import { analyzerConfig, readEnv } from "./config";
import { concurrentMap, engineFingerprint, hash, predict } from "./predictions";
import { markdown, summarize } from "./report";

const { values } = parseArgs({ options: {
  analyzer: { type: "string", default: "local" }, model: { type: "string" },
  dataset: { type: "string", default: "eval/gold/core.jsonl" }, limit: { type: "string" },
  concurrency: { type: "string", default: "4" }, out: { type: "string" },
  // dev = odd ids (may be looked at while tuning), holdout = even ids (only for measuring), all = both
  split: { type: "string", default: "all" },
  // openrouter (Jev and friends, default) or openai (its Decisions API with --analyzer=jev, a chat model with --analyzer=llm)
  provider: { type: "string", default: "openrouter" },
} });
function positiveInt(value: string) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error("Expected a positive integer, got " + value);
  return n;
}
const concurrency = positiveInt(values.concurrency);
const idNumber = (id: string) => Number(id.match(/(\d+)$/)?.[1] ?? 0);
const inSplit = (id: string) => values.split === "all" || (values.split === "dev" ? idNumber(id) % 2 === 1 : idNumber(id) % 2 === 0);
const all = readRows(values.dataset, isPost).filter(r => inSplit(r.id));
const rows = values.limit ? all.slice(0, positiveInt(values.limit)) : all;
if (!rows.length) throw new Error("No labelled posts in dataset");
const { mode, model, endpoint, config } = analyzerConfig(values.analyzer, values.model, values.analyzer === "local" ? {} : readEnv(), values.provider);
const analyzer = createAnalyzer(config), engineHash = engineFingerprint();
const namespace = JSON.stringify([1, mode, model, endpoint, engineHash]);
const predictions = await concurrentMap(rows, concurrency, r => predict(r, analyzer, mode, namespace, "eval/.cache"));
const summary = summarize(predictions, mode, model);
const report = { version: 1, createdAt: new Date().toISOString(), dataset: values.dataset, datasetHash: hash(JSON.stringify(rows)),
  analyzer: mode, model, engineHash, concurrency, summary, predictions };
const filename = `${mode}${values.provider === "openai" && mode !== "local" ? "-openai" : ""}-${report.createdAt.replace(/:/g, "-")}.json`;
const target = values.out ?? "eval/reports/";
const isDirectory = target.endsWith("/") || statSync(target, { throwIfNoEntry: false })?.isDirectory();
const out = isDirectory ? join(target, filename) : target;
writeAtomic(out, JSON.stringify(report, null, 2) + "\n");
console.log(`# Fedo text evaluation · ${mode} / ${model}\n\n${values.dataset}\n\n${markdown(summary)}\n\nReport written to ${out}`);
