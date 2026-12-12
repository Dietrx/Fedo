import type { IntensityLevel } from "@contracts";

export type Bit = 0 | 1;
export interface Sample { label: Bit; score: number }

export function probability(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError("Expected a finite probability in [0, 1]");
  return value;
}

function check({ label, score }: Sample) {
  probability(score);
  if (label !== 0 && label !== 1) throw new RangeError("Expected a binary label");
}

export function macroAverage(values: readonly (number | null)[]): number | null {
  const available = values.filter((x): x is number => x !== null);
  return available.length ? available.reduce((a, b) => a + b, 0) / available.length : null;
}

function rates(tp: number, fp: number, fn: number, tn: number) {
  const n = tp + fp + fn + tn;
  return { tp, fp, fn, tn, n, positives: tp + fn,
    precision: n ? tp / (tp + fp || 1) : null,
    recall: n ? tp / (tp + fn || 1) : null,
    f1: n ? 2 * tp / (2 * tp + fp + fn || 1) : null };
}

export function precisionRecallF1(samples: readonly Sample[], threshold = 0.5) {
  probability(threshold);
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const sample of samples) {
    check(sample);
    if (sample.score >= threshold) sample.label ? tp++ : fp++;
    else sample.label ? fn++ : tn++;
  }
  return rates(tp, fp, fn, tn);
}

export function bestF1Threshold(samples: readonly Sample[]) {
  samples.forEach(check);
  const ranked = [...samples].sort((a, b) => b.score - a.score);
  const positives = ranked.reduce((n, s) => n + s.label, 0);
  if (!positives) return null;
  let tp = 0, fp = 0;
  let best = { threshold: 1, f1: 0 };
  for (let i = 0; i < ranked.length; i++) {
    const { score, label } = ranked[i]!;
    label ? tp++ : fp++;
    // A real threshold cannot separate tied predictions.
    if (ranked[i + 1]?.score === score) continue;
    const f1 = 2 * tp / (positives + tp + fp);
    if (f1 > best.f1) best = { threshold: score, f1 };
  }
  return best;
}

export function brierScore(samples: readonly Sample[]) {
  return macroAverage(samples.map(s => { check(s); return (s.score - s.label) ** 2; }));
}

export function logLoss(samples: readonly Sample[]) {
  return macroAverage(samples.map(s => {
    check(s);
    // Clip only the likelihood of the observed outcome, so a certain correct answer costs zero.
    return -Math.log(Math.max(1e-15, s.label ? s.score : 1 - s.score));
  }));
}

export function reliability(samples: readonly Sample[]) {
  const sums = Array.from({ length: 10 }, () => ({ n: 0, scores: 0, positives: 0 }));
  for (const s of samples) {
    check(s);
    const bin = sums[Math.min(9, Math.floor(10 * s.score))]!;
    bin.n++;
    bin.scores += s.score;
    bin.positives += s.label;
  }
  const bins = sums.map(({ n, scores, positives }, i) => ({
    lower: i / 10, upper: (i + 1) / 10, n, meanScore: n ? scores / n : null, observedRate: n ? positives / n : null,
  }));
  const gap = sums.reduce((total, b) => total + Math.abs(b.positives - b.scores), 0);
  return { bins, ece: samples.length ? gap / samples.length : null };
}

export function rocAuc(samples: readonly Sample[]) {
  samples.forEach(check);
  const ranked = [...samples].sort((a, b) => a.score - b.score);
  let positiveRanks = 0, positives = 0;
  for (let start = 0; start < ranked.length;) {
    let end = start + 1;
    while (end < ranked.length && ranked[end]!.score === ranked[start]!.score) end++;
    const meanRank = (start + 1 + end) / 2;
    for (let i = start; i < end; i++) {
      positiveRanks += ranked[i]!.label * meanRank;
      positives += ranked[i]!.label;
    }
    start = end;
  }
  const negatives = ranked.length - positives;
  return positives && negatives ? (positiveRanks - positives * (positives + 1) / 2) / (positives * negatives) : null;
}

export const LEVELS = ["none", "low", "medium", "high"] as const;
export type LevelPair = { expected?: readonly IntensityLevel[]; predicted?: IntensityLevel };

export function levelConfusion(pairs: readonly LevelPair[]) {
  const emptyRow = () => ({ none: 0, low: 0, medium: 0, high: 0, missing: 0 });
  const matrix: Record<string, ReturnType<typeof emptyRow>> = Object.fromEntries(LEVELS.map(level => [level, emptyRow()]));
  let accepted = 0, labelled = 0;
  for (const { expected, predicted } of pairs) {
    if (!expected?.length) continue;
    const key = LEVELS.filter(l => expected.includes(l)).join("|");
    (matrix[key] ??= emptyRow())[predicted ?? "missing"]++;
    labelled++;
    if (predicted && expected.includes(predicted)) accepted++;
  }
  return { matrix, accepted, labelled };
}

export function latencyPercentiles(values: readonly number[]) {
  if (values.some(v => !Number.isFinite(v) || v < 0)) throw new RangeError("Invalid elapsed time");
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = (q: number) => {
    if (!sorted.length) return null;
    const index = (sorted.length - 1) * q;
    const lower = sorted[Math.floor(index)]!, upper = sorted[Math.ceil(index)]!;
    return lower + (upper - lower) * (index % 1);
  };
  return { p50: quantile(0.5), p90: quantile(0.9) };
}
