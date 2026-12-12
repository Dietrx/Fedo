import { parseArgs } from "node:util";
import { TOPIC_KEYS } from "@contracts";
import { classifyTopics } from "../ai/topics";
import { inputOf, isPost, readRows } from "./data";
import { macroAverage, precisionRecallF1 } from "./metrics";
import { fmt } from "./report";

const { values } = parseArgs({ options: {
  dataset: { type: "string", default: "eval/gold/core.jsonl" },
  // dev = odd ids (may be looked at while tuning), holdout = even ids (only for measuring), all = both
  split: { type: "string", default: "all" },
} });
const idNumber = (id: string) => Number(id.match(/(\d+)$/)?.[1] ?? 0);
const inSplit = (id: string) => values.split === "all" || (values.split === "dev" ? idNumber(id) % 2 === 1 : idNumber(id) % 2 === 0);
const rows = readRows(values.dataset, isPost).filter(r => r.topics.length && inSplit(r.id)).map(r => {
  const found = classifyTopics(inputOf(r)).filter(t => t.score >= 0.5).map(t => t.key);
  // Same rule as the background: an item without any topic is counted as "other".
  return { gold: r.topics, predicted: new Set<string>(found.length ? found : ["other"]) };
});
console.log(`# Topics at 0.50 · split ${values.split} · ${rows.length} labelled posts · ${rows.filter(r => r.predicted.has("other")).length} counted as other\n`);
console.log("| Topic | Gold positives | Precision | Recall | F1 |\n|---|---:|---:|---:|---:|");
const f1s = TOPIC_KEYS.map(key => {
  const s = precisionRecallF1(rows.map(r => ({ label: r.gold.includes(key) ? 1 : 0, score: r.predicted.has(key) ? 1 : 0 })));
  console.log(`| ${key} | ${s.positives} | ${fmt(s.precision)} | ${fmt(s.recall)} | ${fmt(s.f1)} |`);
  return s.positives ? s.f1 : null;
});
console.log("\nMacro F1 over represented topics " + fmt(macroAverage(f1s)));
