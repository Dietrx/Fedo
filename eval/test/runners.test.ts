import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import type { Analyzer, FactChecker } from "@contracts";
import { createAnalyzer } from "../../ai/index";
import { analyzerConfig, CHAT, DECISIONS } from "../config";
import type { ClaimRow, Post } from "../data";
import { checkClaim, factSummary, type Checked } from "../factcheck";
import { predict, type Prediction } from "../predictions";
import { summarize } from "../report";
import { costEstimate } from "../prices";

const post: Post = { id: "p", lang: "en", platform: "x", text: "What a lovely rainy afternoon.",
  labels: { urgency_language: 0 }, topics: ["other"] };
test("local entry point never calls fetch; a cache hit picks up corrected gold and original latency", async t => {
  const temp = mkdtempSync(join(tmpdir(), "fedo-local-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const net = t.mock.method(globalThis, "fetch", () => { throw new Error("Offline test"); });
  const a = createAnalyzer(analyzerConfig("local").config);
  const first = await predict(post, a, "local", "local-test", temp);
  const cached = await predict({ ...post, labels: { urgency_language: 1 } }, a, "local", "local-test", temp);
  assert.equal(first.status, "ok");
  assert.equal(first.cached, false);
  assert.equal(cached.cached, true);
  assert.equal(cached.labels.urgency_language, 1);
  assert.equal(cached.latencyMs, first.latencyMs);
  assert.equal(net.mock.callCount(), 0);
});
test("LLM and Jev use the selected endpoint and model, with synthetic fetch responses", async t => {
  const temp = mkdtempSync(join(tmpdir(), "fedo-cloud-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const calls: { url: string; model: string }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { model } = JSON.parse(String(init.body));
    calls.push({ url, model });
    return url === CHAT
      ? Response.json({ choices: [{ message: { content: JSON.stringify({ signals: { fear_framing: 0.62 } }) } }] })
      : Response.json({ answers: { fear_framing: { type: "noul", noul: 0.62 } } });
  });
  for (const mode of ["llm", "jev"] as const) {
    const c = analyzerConfig(mode, "fixture-model", { OPENROUTER_API_KEY: "fixture", JEV_API_URL: DECISIONS });
    const row = await predict(post, createAnalyzer(c.config), mode, mode, temp);
    assert.ok(calls.length > 0);
    assert.ok(calls.splice(0).every(r => r.url === (mode === "llm" ? CHAT : DECISIONS) && r.model === "fixture-model"));
    assert.equal(row.scores.fear_framing, 0.62);
    assert.equal(row.status, "ok");
  }
  assert.equal(analyzerConfig("llm", undefined, { JEV_API_URL: CHAT + "#custom", JEV_API_KEY: "fixture" }).model, "custom");
  assert.throws(() => analyzerConfig("jev", "m", { JEV_API_URL: "https://example.org/report", OPENROUTER_API_KEY: "fixture" }), /requires/);
  assert.deepEqual(costEstimate("jev", "typesafe/jev-1.13", 500), { attempts: 500, usdPer1000: 0.18, estimatedUsd: 0.09 });
  assert.equal(costEstimate("llm", "unlisted", 1).estimatedUsd, null);
});
test("provider fallbacks stay visible and retryable; missing scores add no observations", async t => {
  const temp = mkdtempSync(join(tmpdir(), "fedo-fallback-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const a: Analyzer = { async analyze() { return { itemId: "p", source: "local", latencyMs: 0, signals: [{ key: "urgency_language", score: 0 }] }; } };
  const failed = await predict(post, a, "llm", "unavailable", temp);
  const r = summarize([failed], "llm", "unlisted");
  assert.equal(failed.status, "fallback");
  assert.equal(readdirSync(temp).length, 0);
  assert.equal(r.coverage.fallback, 1);
  assert.ok(r.signals.every(s => s.n === 0));
  const partial = summarize([{ ...failed, status: "ok", labels: { fear_framing: 1 } }], "local", "local");
  assert.ok(partial.signals.every(s => s.n === 0));
});
test("fact-check counts offline, deadline and errors separately from answered unverifiable claims", async () => {
  const claim: ClaimRow = { id: "c", claim: "I like warm bread.", lang: "en", expected: "unverifiable", note: "Taste." };
  const stuck: FactChecker = { check: () => new Promise(() => {}) };
  const failed: FactChecker = { check: async () => { throw new Error("Unavailable"); } };
  const timeout = await checkClaim(stuck, claim, 5);
  const error = await checkClaim(failed, claim);
  assert.equal(timeout.status, "timeout");
  assert.equal(error.status, "error");
  const rows: Checked[] = [{ expected: "unverifiable", status: "offline", verdict: "unverifiable", confidence: 0, elapsedMs: 1 },
    { expected: "unverifiable", status: "web", verdict: "unverifiable", confidence: 0.8, elapsedMs: 5 },
    { expected: "supported", status: "web", verdict: "disputed", confidence: 0.2, elapsedMs: 10 }, timeout, error];
  const r = factSummary(rows);
  assert.equal(r.within15s, 2 / 5);
  assert.equal(r.nCalibrated, 2);
  assert.ok(Math.abs(r.brier! - 0.04) < 1e-12);
  assert.equal(r.classes.find(c => c.expected === "unverifiable")?.answered, 1);
  assert.equal(r.classes.find(c => c.expected === "supported")?.accuracy, 0);
  assert.equal(r.classes.find(c => c.expected === "unsupported")?.accuracy, null);
});
test("calibration CLI fits only 30+ usable labelled predictions with both outcomes", t => {
  const temp = mkdtempSync(join(tmpdir(), "fedo-fit-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const rows = Array.from({ length: 31 }, (_, i): Prediction => ({
    id: String(i), cached: false, latencyMs: 1, source: "local", status: i < 30 ? "ok" : "insufficient",
    scores: { fear_framing: i / 30, anger_framing: 0.5, ...(i > 0 ? { sensationalism: 0.3 } : {}) },
    labels: { fear_framing: i % 2 ? 1 : 0, anger_framing: 0, sensationalism: i % 2 ? 0 : 1 },
  }));
  const report = join(temp, "report.json"), out = join(temp, "calibration.json");
  writeFileSync(report, JSON.stringify({ version: 1, dataset: "inline", analyzer: "local", predictions: rows }));
  execFileSync(process.execPath, ["--import", "tsx", "eval/calibrate.ts", "--report=" + report, "--out=" + out]);
  const fit = JSON.parse(readFileSync(out, "utf8"));
  assert.deepEqual(Object.keys(fit.signals), ["fear_framing"]);
  assert.equal(fit.signals.fear_framing.n, 30);
});
