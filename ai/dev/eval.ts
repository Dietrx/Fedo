/**
 * Checks an analyzer against ai/dev/cases.ts.
 *   npx tsx ai/dev/eval.ts          → local engine (offline)
 *   npx tsx ai/dev/eval.ts --jev    → real API from .env (JEV_API_URL / JEV_API_KEY)
 * Exit code 1 if a case fails.
 */
import { existsSync, readFileSync } from "node:fs";
import { createAnalyzer } from "../index";
import { CASES } from "./cases";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1]! in process.env)) process.env[m[1]!] = m[2]!;
  }
}
const mode = process.argv.includes("--jev") ? "jev" : "mock";
const verbose = process.argv.includes("-v");
const analyzer = createAnalyzer({ mode, jevApiUrl: process.env.JEV_API_URL, jevApiKey: process.env.JEV_API_KEY });

const mismatch = (what: string, expected: string | undefined, actual: string, detail?: string) =>
  expected === undefined || expected === actual ? [] : [`${what} ${actual}${detail ? ` (${detail})` : ""}, expected ${expected}`];

let failed = 0;
const NOT_MARKED = new Set<string>(["political_content", "possible_ai_slop", "synthetic_media"]);
const marks = { flagged: 0, markable: 0, phrase: 0, sentence: 0 };
const cases = CASES.filter((c) => mode === "jev" || !c.jevOnly);
for (const c of cases) {
  const result = await analyzer.analyze({ kind: "post", item: c.item });
  const { signals } = result;
  const on = new Set(signals.filter((s) => s.score >= 0.5).map((s) => s.key));
  const { level, score } = result.overall ?? { level: "none" as const, score: 0 };
  const problems = [
    ...c.expect.filter((k) => !on.has(k)).map((k) => `missing ${k} (${signals.find((s) => s.key === k)?.score})`),
    ...c.reject.filter((k) => on.has(k)).map((k) => `unexpected ${k} (${signals.find((s) => s.key === k)?.score})`),
    ...(c.level.includes(level) ? [] : [`level ${level} (${score}), expected ${c.level.join("|")}`]),
    // Contra fields: checked only when the case says what to expect.
    ...mismatch("ad", c.ad, result.ad?.kind ?? "none"),
    ...mismatch("kind", c.kind, result.postKind?.key ?? "none"),
    ...mismatch("link", c.link, result.link ? `${result.link.action}` : "none", result.link?.reasons.join(", ")),
    // The weak-signal line depends on scores just under the display line → the expectation only holds for the local scores.
    ...(mode === "mock" ? mismatch("weak signal", c.weak === undefined ? undefined : String(c.weak), String(Boolean(result.weakSignal)), result.weakSignal?.key) : []),
    // The slop notice: written for the local rules → only checked offline.
    ...(mode === "mock" ? mismatch("slop", c.slop, result.slop ? "label" : "none", result.slop?.reasons.join(", ")) : []),
  ];
  // Marks (a number for the orchestrator, no pass / fail): a flagged case = at least one technique at 0.5 or more
  // (the topic, the slop form and the picture estimate aside); markable = a span in the text or the headline.
  const flagged = signals.filter((s) => s.score >= 0.5 && !NOT_MARKED.has(s.key));
  if (flagged.length) {
    marks.flagged++;
    const markable = flagged.flatMap((s) => s.spans ?? []).filter((span) => span.field === "text" || span.field === "title");
    if (markable.length) marks.markable++;
    if (markable.some((span) => span.precision === "phrase")) marks.phrase++;
    if (markable.some((span) => span.precision === "sentence")) marks.sentence++;
  }
  if (problems.length) failed++;
  console.log(`${problems.length ? "✗" : "✓"} [${result.source} ${level.padEnd(6)} ${score.toFixed(2)}] ${c.item.text.slice(0, 70)}`);
  for (const p of problems) console.log(`      ${p}`);
  if (verbose && result.explanation) console.log(`      why: ${result.explanation.slice(0, 140)}`);
  if (verbose) console.log(`      on: ${signals.filter((s) => s.score >= 0.5).map((s) => `${s.key} ${s.score.toFixed(2)}`).join(", ")}`);
  if (verbose) {
    const extra = [
      result.ad && `ad ${result.ad.kind}`,
      result.postKind && `kind ${result.postKind.key}`,
      result.link && `link ${result.link.action} (${result.link.reasons.join(", ")})`,
      result.weakSignal && `weak ${result.weakSignal.key} ${result.weakSignal.score.toFixed(2)}`,
      result.slop && `slop ${result.slop.level} (${result.slop.reasons.join(", ")})`,
    ].filter(Boolean);
    if (extra.length) console.log(`      also: ${extra.join(" · ")}`);
  }
}
if (mode === "mock") console.log(`\nmarks: ${marks.markable} of ${marks.flagged} flagged cases carry a markable span (phrase ${marks.phrase}, sentence ${marks.sentence})`);
console.log(`\n${cases.length - failed}/${cases.length} cases passed (${mode})`);
process.exit(failed ? 1 : 0);
