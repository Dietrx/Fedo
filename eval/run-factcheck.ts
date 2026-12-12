import { parseArgs } from "node:util";
import { createFactChecker } from "../ai/factcheck";
import { factConfig, readEnv } from "./config";
import { isClaim, readRows } from "./data";
import { checkClaim, factSummary } from "./factcheck";
import { fmt } from "./report";

const { values } = parseArgs({ options: {
  dataset: { type: "string", default: "eval/gold/claims.jsonl" }, offline: { type: "boolean" },
} });
const checker = createFactChecker(values.offline ? { mode: "mock" } : factConfig(readEnv()));
const rows = [];
for (const row of readRows(values.dataset, isClaim)) rows.push(await checkClaim(checker, row));
const s = factSummary(rows);
console.log("# Fact-check evaluation\n\n" + Object.entries(s.counts).map(([k, v]) => k + " " + v).join(" · "));
console.log("\n| Expected | Claims | Web answers | Correct | Accuracy on answers |\n|---|---:|---:|---:|---:|");
for (const r of s.classes) console.log(`| ${r.expected} | ${r.total} | ${r.answered} | ${r.correct} | ${fmt(r.accuracy)} |`);
console.log(`\nShare of claims answered within 15 s ${fmt(s.within15s)} · mean elapsed ms ${fmt(s.meanLatencyMs)}`);
console.log(`Confidence vs verdict correctness (n=${s.nCalibrated}) · Brier ${fmt(s.brier)} · ECE ${fmt(s.ece)} · log loss ${fmt(s.logLoss)}`);
