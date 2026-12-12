import type { FactChecker, FactCheckResult } from "@contracts";
import { CLASSES, type ClaimRow } from "./data";
import { brierScore, logLoss, macroAverage, reliability, type Sample } from "./metrics";

export interface Checked {
  expected: ClaimRow["expected"];
  status: FactCheckResult["status"];
  verdict?: FactCheckResult["verdict"];
  confidence?: number;
  elapsedMs: number;
}
export async function checkClaim(checker: FactChecker, row: ClaimRow, deadlineMs = 15_000): Promise<Checked> {
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      checker.check({ claim: row.claim, lang: row.lang }),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), deadlineMs); }),
    ]);
    const elapsedMs = performance.now() - start;
    if (!result || elapsedMs > deadlineMs) return { expected: row.expected, status: "timeout", elapsedMs };
    return { expected: row.expected, status: result.status, verdict: result.verdict, confidence: result.confidence, elapsedMs };
  } catch {
    return { expected: row.expected, status: "error", elapsedMs: performance.now() - start };
  } finally { clearTimeout(timer); }
}

export function factSummary(rows: Checked[]) {
  const answered = rows.filter(r => r.status === "web");
  const calibration: Sample[] = answered.map(r => ({ score: r.confidence!, label: r.verdict === r.expected ? 1 : 0 }));
  const counts = { web: 0, offline: 0, timeout: 0, error: 0 };
  for (const r of rows) counts[r.status]++;
  return { counts, classes: CLASSES.map(expected => {
    const total = rows.filter(r => r.expected === expected).length;
    const predictions = answered.filter(r => r.expected === expected);
    const correct = predictions.filter(r => r.verdict === expected).length;
    return { expected, total, answered: predictions.length, correct, accuracy: predictions.length ? correct / predictions.length : null };
  }), within15s: rows.length ? answered.filter(r => r.elapsedMs <= 15_000).length / rows.length : null,
    meanLatencyMs: macroAverage(rows.map(r => r.elapsedMs)), nCalibrated: calibration.length,
    brier: brierScore(calibration), logLoss: logLoss(calibration), ...reliability(calibration) };
}
