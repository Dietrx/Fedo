import test from "node:test";
import assert from "node:assert/strict";
import type { AnalysisResult } from "@contracts";
import { applyCalibration, calibrate, loadCalibration, type Calibration } from "../../ai/calibration";
import { isotonic } from "../isotonic";
import type { Bit } from "../metrics";

test("PAV pools multiple adjacent violations with tie weights before interpolation", () => {
  const samples = [[0, 1], [0.2, 1], [0, 0], [0, 1], [0.6, 0], [0.6, 0], [0.6, 0], [1, 1]] as const;
  const curve = isotonic(samples.map(([score, label]) => ({ score, label })));
  assert.deepEqual(curve, { x: [0, 0.2, 0.6, 1], y: [3 / 7, 3 / 7, 3 / 7, 1], n: 8 });
  assert.deepEqual(isotonic([0, 1].map(label => ({ score: 0.4, label: label as Bit }))), { x: [0.4], y: [0.5], n: 2 });
});
test("runtime changes only signal scores, interpolates, and clamps to fitted endpoints", () => {
  const table: Calibration = { ...loadCalibration(), signals: { fear_framing: { x: [0.25, 0.75], y: [0.1, 0.9], n: 40 } } };
  const result: AnalysisResult = { itemId: "a", source: "local", latencyMs: 3, overall: { level: "none", score: 0 },
    signals: [{ key: "fear_framing", evidence: "a phrase", score: 0.25 }, { key: "factual_claim", score: 0.7 }] };
  const identity = { ...table, signals: {} };
  assert.deepEqual(applyCalibration(result, identity), result);
  assert.deepEqual(applyCalibration(result), applyCalibration(result, loadCalibration()));
  const mapped = applyCalibration(result, table);
  assert.deepEqual(mapped, { ...result, signals: [{ ...result.signals[0], score: 0.1 }, result.signals[1]] });
  assert.equal(result.signals[0]?.score, 0.25);
  assert.equal(calibrate("fear_framing", 0.5, table), 0.5);
  assert.equal(calibrate("fear_framing", 0.01, table), 0.1);
  assert.equal(calibrate("fear_framing", 1, table), 0.9);
});
