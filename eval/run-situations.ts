/**
 * The context row (`AnalysisResult.situation`) on eval/gold/situations.jsonl.
 * Local (default): free and offline; no tee, no fetch, no report file. Every row shows "none" there by design
 * (the row is Cloud only). A cloud run (--analyzer=jev, paid) is the orchestrator's, never a builder's.
 *   npx tsx eval/run-situations.ts [--split=all|dev|holdout]
 *   npx tsx eval/run-situations.ts --analyzer=jev --provider=openai [--ab]   (paid)
 */
import { parseArgs } from "node:util";
import { POST_SITUATIONS } from "@contracts";
import { createAnalyzer } from "../ai/index";
import { OPENAI_SHARPEN } from "../ai/jev";
import { analyzerConfig, readEnv } from "./config";
import { readRows, writeAtomic } from "./data";
import { fmt } from "./report";
import { checkSituationRow, isSituationRow, percentiles, situationSummary, sweepSituations, teeSituationAnswers,
  type SituationCapture, type SituationCheck } from "./situation";

const { values } = parseArgs({ options: {
  analyzer: { type: "string", default: "local" }, model: { type: "string" },
  // openrouter (Jev and friends, default) or openai (its Decisions API with --analyzer=jev)
  provider: { type: "string", default: "openrouter" },
  dataset: { type: "string", default: "eval/gold/situations.jsonl" },
  // dev = odd ids (may be looked at while tuning), holdout = even ids (only for measuring), all = both
  split: { type: "string", default: "all" },
  // Cloud only: send every whole-post request once more WITHOUT the four sit_ questions and report both latencies.
  ab: { type: "boolean", default: false },
} });
if (!["all", "dev", "holdout"].includes(values.split)) throw new Error("Expected --split=all|dev|holdout");
const idNumber = (id: string) => Number(id.match(/(\d+)$/)?.[1] ?? 0);
const inSplit = (id: string) => values.split === "all" || (values.split === "dev" ? idNumber(id) % 2 === 1 : idNumber(id) % 2 === 0);
const rows = readRows(values.dataset, isSituationRow).filter(r => inSplit(r.id));
if (!rows.length) throw new Error("No rows in dataset");
// Only mode, model and config: the report names the provider, never the URL (JEV_API_URL can be a private host) or a key.
const { mode, model, config } = analyzerConfig(values.analyzer, values.model, values.analyzer === "local" ? {} : readEnv(), values.provider);
const cloud = mode !== "local";
if (values.ab && !cloud) throw new Error("--ab needs a cloud analyzer (Local mode sends no request)");
const analyzer = createAnalyzer(config);

// One row at a time, so the captured answers belong to exactly this row. Local mode never installs the tee.
type Row = SituationCheck & Partial<SituationCapture> & { lang: string };
const checked: Row[] = [];
const tee = cloud ? teeSituationAnswers({ ab: values.ab }) : undefined;
try {
  for (const row of rows) {
    tee?.reset();
    const result = await checkSituationRow(analyzer, row, cloud);
    await tee?.settled();
    checked.push({ ...result, lang: row.lang, ...tee?.last() });
  }
} finally { tee?.restore(); }

const summary = situationSummary(checked);
const counted = checked.filter(r => !r.fallback);
const sharpen = values.provider === "openai" ? (p: number) => p ** OPENAI_SHARPEN : (p: number) => p;
const captured = counted.filter(r => r.raw && Object.keys(r.raw).length).map(r => ({ gold: r.gold, raw: r.raw! }));
const sweep = sweepSituations(captured, sharpen);
const timed = counted.filter(r => typeof r.wholeMs === "number");
const whole = percentiles(timed.map(r => r.wholeMs!));
const paired = timed.filter(r => typeof r.withoutMs === "number");
const pairedWhole = percentiles(paired.map(r => r.wholeMs!)), without = percentiles(paired.map(r => r.withoutMs!));
const ms = (n: number | null) => fmt(n, 0);

const lines = [
  `# Context row (situation) · ${mode} / ${model}`, "",
  `${values.dataset} · split ${values.split} · ${rows.length} rows${cloud ? ` · provider ${values.provider}` : " · Local mode asks no model, so nothing can show"}`, "",
  "| Context | Gold rows | Shown right | Shown wrongly | Missed | Precision | Recall |", "|---|---:|---:|---:|---:|---:|---:|",
  ...summary.keys.map(k => `| ${k.key} | ${k.tp + k.fn} | ${k.tp} | ${k.fp} | ${k.fn} | ${fmt(k.precision)} | ${fmt(k.recall)} |`), "",
  `Wrong context shown ${summary.wrongShown} of ${summary.rows}`,
  `None rows kept quiet ${summary.quietOnNone} of ${summary.noneTotal}`,
  `Positives shown right ${summary.hits} of ${summary.positives}`,
  `Fallbacks to local ${summary.fallbacks} (excluded from every other number)`,
  `Analyzer latency p50 ${ms(summary.latencyMs.p50)} ms · p95 ${ms(summary.latencyMs.p95)} ms`,
  cloud ? `Whole-request latency p50 ${ms(whole.p50)} ms · p95 ${ms(whole.p95)} ms (${timed.length} rows)` : "Whole-request latency — (Local mode sends no request)",
  ...(values.ab ? [`Same rows with / without the four sit_ questions (${paired.length} rows): p50 ${ms(pairedWhole.p50)} / ${ms(without.p50)} ms · p95 ${ms(pairedWhole.p95)} / ${ms(without.p95)} ms`] : []),
  "",
  `### Threshold sweep (${captured.length} rows with raw answers; ${values.provider === "openai" ? `sharpened p^${OPENAI_SHARPEN} as on OpenAI` : "not sharpened, as on Jev/OpenRouter"})`, "",
  "Humour and advertising gating are ignored in the sweep (the product applies them), so it can be a little more permissive.",
  `Gate column: at most 1 wrong context and at most 1 none row shown (the ship gate's first two numbers).`, "",
  "| FROM | LEAD | Hits | Wrong shown | None kept quiet | Gate |", "|---:|---:|---:|---:|---:|---|",
  ...(captured.length
    ? sweep.map(s => `| ${s.from.toFixed(2)} | ${s.lead.toFixed(2)} | ${s.hits} of ${summary.positives} | ${s.wrongShown} | ${s.quietOnNone} of ${summary.noneTotal} | ${s.wrongShown <= 1 && s.quietOnNone >= summary.noneTotal - 1 ? "passes" : "—"} |`)
    : ["| — | — | — | — | — | no raw answers |"]),
  "", "### Rows", "", `| Row | Lang | Gold | Shown | Score | Raw ${POST_SITUATIONS.join(" / ")} |`, "|---|---|---|---|---:|---|",
  ...checked.map(r => `| ${r.id} | ${r.lang} | ${r.gold} | ${r.fallback ? "fallback" : r.shown} | ${fmt(r.score, 2)} | ${r.raw ? POST_SITUATIONS.map(k => fmt(r.raw![`sit_${k}`], 2)).join(" / ") : "—"} |`),
];
if (cloud) {
  const createdAt = new Date().toISOString();
  const out = `eval/reports/situations-${mode}${values.provider === "openai" ? "-openai" : ""}-${createdAt.replace(/:/g, "-")}.json`;
  writeAtomic(out, JSON.stringify({ version: 1, createdAt, dataset: values.dataset, split: values.split, analyzer: mode, provider: values.provider,
    model, ab: values.ab, rows: checked, summary, sweep }, null, 2) + "\n");
  lines.push("", `Report written to ${out}`);
}
console.log(lines.join("\n"));
