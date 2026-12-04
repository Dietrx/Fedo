import { parseArgs } from "node:util";
import { TOPIC_KEYS } from "@contracts";
import { classifyTopics } from "../ai/topics";
import { inputOf, isPost, readRows } from "./data";
import { macroAverage, precisionRecallF1 } from "./metrics";
import { fmt } from "./report";

const { values } = parseArgs({ options: { dataset: { type: "string", default: "eval/gold/core.jsonl" } } });
const rows = readRows(values.dataset, isPost).filter(r => r.topics.length).map(r => ({
  gold: r.topics, predicted: new Set(classifyTopics(inputOf(r)).filter(t => t.score >= 0.5).map(t => t.key)),
}));
console.log(`# Topics at 0.50 · ${rows.length} labelled posts · ${rows.filter(r => r.predicted.size === 0).length} with no prediction\n`);
console.log("| Topic | Gold positives | Precision | Recall | F1 |\n|---|---:|---:|---:|---:|");
const f1s = TOPIC_KEYS.map(key => {
  const s = precisionRecallF1(rows.map(r => ({ label: r.gold.includes(key) ? 1 : 0, score: r.predicted.has(key) ? 1 : 0 })));
  console.log(`| ${key} | ${s.positives} | ${fmt(s.precision)} | ${fmt(s.recall)} | ${fmt(s.f1)} |`);
  return s.positives ? s.f1 : null;
});
console.log("\nMacro F1 over represented topics " + fmt(macroAverage(f1s)));
