import { TEXT_KEYS } from "./data";
import { bestF1Threshold, brierScore, latencyPercentiles, levelConfusion, logLoss, macroAverage, precisionRecallF1, reliability, rocAuc } from "./metrics";
import { samplesFor, type Prediction } from "./predictions";
import { costEstimate } from "./prices";
import type { Mode } from "./config";

export function summarize(rows: Prediction[], mode: Mode, model: string) {
  const groups = TEXT_KEYS.map(key => ({ key, samples: samplesFor(rows, key) }));
  const signals = groups.map(({ key, samples }) => ({
    key, ...precisionRecallF1(samples), best: bestF1Threshold(samples), brier: brierScore(samples),
    logLoss: logLoss(samples), rocAuc: rocAuc(samples), ...reliability(samples),
  }));
  const supported = signals.filter(s => s.positives > 0);
  const fresh = rows.filter(r => !r.cached);
  return { signals, macro: { precision: macroAverage(supported.map(s => s.precision)), recall: macroAverage(supported.map(s => s.recall)),
    f1: macroAverage(supported.map(s => s.f1)), brier: macroAverage(signals.map(s => s.brier)),
    ece: macroAverage(signals.map(s => s.ece)), rocAuc: macroAverage(signals.map(s => s.rocAuc)) },
    pooled: reliability(groups.flatMap(g => g.samples)),
    levels: levelConfusion(rows.map(r => ({ expected: r.expected, predicted: r.status === "ok" ? r.predicted : undefined }))),
    coverage: { items: rows.length, cached: rows.length - fresh.length, insufficient: rows.filter(r => r.status === "insufficient").length,
      fallback: rows.filter(r => r.status === "fallback").length },
    latencyMs: latencyPercentiles(rows.map(r => r.latencyMs)), freshLatencyMs: latencyPercentiles(fresh.map(r => r.latencyMs)),
    cost: costEstimate(mode, model, fresh.length) };
}

export const fmt = (n: number | null | undefined, digits = 3) => n == null ? "—" : n.toFixed(digits);
export function markdown(s: ReturnType<typeof summarize>) {
  const lines = [
    `Items ${s.coverage.items} · cached ${s.coverage.cached} · insufficient ${s.coverage.insufficient} · cloud fallbacks ${s.coverage.fallback}`,
    "", "| Signal (threshold 0.50) | n | + | Precision | Recall | F1 | Best threshold | Best F1 | Brier | Log loss | ECE | AUC |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...s.signals.map(r => `| ${r.key} | ${r.n} | ${r.positives} | ${[r.precision, r.recall, r.f1, r.best?.threshold, r.best?.f1, r.brier, r.logLoss, r.ece, r.rocAuc].map(x => fmt(x)).join(" | ")} |`),
    "", `Macro F1 ${fmt(s.macro.f1)} · macro Brier ${fmt(s.macro.brier)} · macro ECE ${fmt(s.macro.ece)}`,
    "", `### Overall level (${s.levels.accepted}/${s.levels.labelled} within the allowed set)`, "",
    "| Allowed ＼ predicted | none | low | medium | high | missing |", "|---|---:|---:|---:|---:|---:|",
    ...Object.entries(s.levels.matrix).map(([k, r]) => `| ${k.replaceAll("|", " / ")} | ${Object.values(r).join(" | ")} |`),
    "", `### Reliability across labelled signal scores (pooled ECE ${fmt(s.pooled.ece)})`, "",
    "| Bin | n | Mean score | Observed positive rate |", "|---|---:|---:|---:|",
    ...s.pooled.bins.map(b => `| [${b.lower.toFixed(1)}, ${b.upper.toFixed(1)}${b.upper === 1 ? "]" : ")"} | ${b.n} | ${fmt(b.meanScore)} | ${fmt(b.observedRate)} |`),
    "", "| Original p50 ms | Original p90 ms | Fresh p50 ms | Fresh p90 ms | Est. USD/1,000 posts | Est. USD this run |",
    "|---:|---:|---:|---:|---:|---:|", `| ${[s.latencyMs.p50, s.latencyMs.p90, s.freshLatencyMs.p50, s.freshLatencyMs.p90, s.cost.usdPer1000, s.cost.estimatedUsd].map(x => fmt(x, 5)).join(" | ")} |`,
  ];
  return lines.join("\n");
}
