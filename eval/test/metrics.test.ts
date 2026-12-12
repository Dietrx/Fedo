import test from "node:test";
import assert from "node:assert/strict";
import { precisionRecallF1, bestF1Threshold, rocAuc, reliability, macroAverage, brierScore, logLoss, latencyPercentiles, levelConfusion, type Sample } from "../metrics";

const data: Sample[] = [{ label: 0, score: 0.1 }, { label: 1, score: 0.4 }, { label: 0, score: 0.4 }, { label: 1, score: 0.9 }];
const close = (x: number | null, expected: number) => assert.ok(x !== null && Math.abs(x - expected) < 1e-12, String(x));

test("inclusive threshold, confusion counts and best achievable F1 with ties", () => {
  assert.deepEqual(precisionRecallF1(data, 0.4), { tp: 2, fp: 1, fn: 0, tn: 1, n: 4, positives: 2, precision: 2 / 3, recall: 1, f1: 0.8 });
  assert.equal(precisionRecallF1(data).f1, 2 / 3);
  assert.deepEqual(bestF1Threshold(data), { threshold: 0.4, f1: 0.8 });
  assert.equal(bestF1Threshold([{ label: 0, score: 1 }]), null);
  assert.equal(precisionRecallF1([]).f1, null);
});
test("binary Brier, natural log loss and finite penalty for contradictory certainty", () => {
  close(brierScore(data), 0.135);
  close(logLoss(data), -Math.log(0.9 * 0.4 * 0.6 * 0.9) / 4);
  close(logLoss([{ score: 1, label: 0 }]), -Math.log(1e-15));
  assert.equal(brierScore([]), null);
  assert.throws(() => logLoss([{ score: NaN, label: 0 }]));
});
test("equal-width reliability bins compare mean probability to positive frequency", () => {
  const { bins, ece } = reliability(data);
  close(ece, 0.1);
  assert.equal(bins.length, 10);
  assert.deepEqual(bins[4], { lower: 0.4, upper: 0.5, n: 2, meanScore: 0.4, observedRate: 0.5 });
  assert.equal(bins[0]?.meanScore, null);
  const ends = reliability([{ label: 0, score: 0 }, { label: 1, score: 1 }]);
  assert.equal(ends.ece, 0);
  assert.equal(ends.bins[9]?.n, 1);
  assert.equal(reliability([]).ece, null);
});
test("rank AUC gives a tie half credit and requires both classes", () => {
  close(rocAuc(data), 0.875);
  close(rocAuc([{ score: 0, label: 1 }, { score: 0, label: 0 }]), 0.5);
  close(rocAuc([{ score: 0, label: 1 }, { score: 1, label: 0 }]), 0);
  assert.equal(rocAuc([{ score: 0.6, label: 1 }]), null);
});
test("macro averages omit undefined quantities and preserve zero", () => {
  assert.equal(macroAverage([1, 0.5, 0, null]), 0.5);
  assert.equal(macroAverage([null]), null);
});
test("allowed level sets have one row per item, including missing predictions", () => {
  const r = levelConfusion([{ expected: ["low", "none"], predicted: "low" }, { expected: ["none", "low"], predicted: "high" },
    { expected: ["medium"] }, { expected: ["high"], predicted: "high" }, { predicted: "none" }]);
  assert.equal(r.labelled, 4);
  assert.equal(r.accepted, 2);
  assert.deepEqual(r.matrix["none|low"], { none: 0, low: 1, medium: 0, high: 1, missing: 0 });
  assert.equal(r.matrix.medium?.missing, 1);
});
test("interpolated elapsed-time percentiles handle unsorted and empty data", () => {
  assert.deepEqual(latencyPercentiles([30, 0, 10, 20]), { p50: 15, p90: 27 });
  assert.deepEqual(latencyPercentiles([]), { p50: null, p90: null });
  assert.deepEqual(latencyPercentiles([4]), { p50: 4, p90: 4 });
  assert.throws(() => latencyPercentiles([-1]));
});
