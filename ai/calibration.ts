import type { AnalysisResult, SignalKey } from "@contracts";
import bundled from "./calibration.json";

export interface Curve { x: number[]; y: number[]; n: number }
export interface Calibration {
  version: number; createdAt: string | null; dataset: string | null; analyzer: string | null;
  model?: string; datasetHash?: string; engineHash?: string;
  signals: Partial<Record<SignalKey, Curve>>;
}

export function loadCalibration(): Calibration { return bundled; }

export function calibrate(key: SignalKey, score: number, table = loadCalibration()): number {
  const curve = table.signals[key];
  if (!curve?.x.length) return score;
  const { x, y } = curve;
  // Constant boundary values outside the fitted range; binary search keeps per-post work small.
  if (score <= x[0]!) return y[0]!;
  if (score >= x[x.length - 1]!) return y[y.length - 1]!;
  let lo = 0, hi = x.length - 1;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (x[mid]! <= score) lo = mid;
    else hi = mid;
  }
  return y[lo]! + (y[hi]! - y[lo]!) * (score - x[lo]!) / (x[hi]! - x[lo]!);
}

export function applyCalibration(result: AnalysisResult, table = loadCalibration()): AnalysisResult {
  return { ...result, signals: result.signals.map(s => ({ ...s, score: calibrate(s.key, s.score, table) })) };
}
