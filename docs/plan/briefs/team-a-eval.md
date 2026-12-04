# Team A – Eval & calibration (builder: Codex gpt-6.2-astra)

**Goal.** Turn "looks right" into "measured": the percentages Fedo shows must become trustworthy. Today the only
eval is `ai/dev/eval.ts` (15 pass/fail cases in `ai/dev/cases.ts`). Build a proper eval system next to it.
Keep `ai/dev/eval.ts` and `ai/dev/cases.ts` unchanged (CI uses them).

**Your files:** everything under `eval/` (new), plus `ai/calibration.ts` and `ai/calibration.json` (new). Nothing else.
`eval/` is outside the boundary check; it may import `../ai/index`, `../ai/topics`, `../ai/factcheck` and `@contracts`.

**Deliver:**
1. **Gold data, JSONL** (one object per line), schema documented in `eval/README.md`:
   - `eval/gold/core.jsonl`: ≥ 120 short social-media posts, English AND German, written by you (synthetic, no real
     accounts or people). For EVERY text signal key (all `SIGNAL_KEYS` except `synthetic_media`) at least 4 clear
     positives and 4 HARD negatives (look-alikes that must not fire: news reporting violence, sourced statistics,
     "they" as a pronoun, animals called parasites, jokes, prices). Each line: `id, lang, platform, text,
     quotedText?, labels: {<every text signal key>: 0|1}, level?: [allowed levels], topics: [TopicKey…], note?`.
     Also convert the 15 existing cases from `ai/dev/cases.ts` automatically (script) into `eval/gold/regression.jsonl`.
   - `eval/gold/claims.jsonl`: ≥ 40 claims (DE+EN) whose verdict is stable and well established (e.g. clearly
     supported geography/science facts, clearly false ones), plus ≥ 8 opinions/unverifiable statements.
     Fields: `id, lang, claim, expected: supported|unsupported|unverifiable, note`.
   - `eval/gold/media.jsonl` + section in README: schema only (`id, url, expected: ai|real, source, license`), with
     at most a placeholder comment line — do NOT invent image URLs.
2. **Importers** for public research datasets (users download them separately), with a mapping table
   `eval/mapping.ts` from each technique name to a Fedo signal (or `null`), every row commented:
   SemEval-2020 Task 11 (span labels per article), SemEval-2023 Task 3 subtask 3 (paragraph labels, 23 techniques,
   includes German), SemEval-2024 Task 4 (memes, JSON with `text` + `labels`). Document the expected input layout.
   Unit-test each importer with a tiny inline sample.
3. **Metrics** `eval/metrics.ts` (pure functions, unit-tested with known values in `eval/test/metrics.test.ts`
   using `node:test`): precision/recall/F1 at a threshold, best-F1 threshold sweep, Brier score, log loss,
   ECE (10 equal-width bins) + reliability table, ROC-AUC (rank based, ties handled), macro averages,
   confusion matrix for the overall level, latency p50/p90.
4. **Runner** `eval/run.ts`: `npx tsx eval/run.ts --analyzer=local|jev|llm [--model=…] [--dataset=eval/gold/core.jsonl]
   [--limit=N] [--concurrency=4] [--out=eval/reports/…]`. Uses `createAnalyzer` from `ai/index`
   (local = `{mode:"mock"}`; jev/llm read `.env` via the same logic as `ai/dev/eval.ts`, OPENROUTER_API_KEY may fill
   JEV_API_URL=https://openrouter.ai/api/alpha/decisions; llm = JEV_API_URL ending in /chat/completions with
   `#model` fragment, see `ai/llm.ts`). Caches predictions in `eval/.cache/` keyed by analyzer+model+item hash
   (API runs cost money), prints a readable markdown report (per signal table + level confusion + calibration
   summary + latency), writes JSON to `eval/reports/`. Must run fully OFFLINE with `--analyzer=local`.
   Cost column: estimate from a price table `eval/prices.ts` (values from `docs/plan/MODELS.md`).
5. **Fact-check runner** `eval/run-factcheck.ts`: runs `createFactChecker` (from `ai/factcheck`) over
   `claims.jsonl`; reports accuracy per expected class, share answered within 15 s, mean latency, and calibration of
   `confidence`. Must not crash when the checker is offline (then it reports "offline").
6. **Topic runner** `eval/run-topics.ts`: runs `classifyTopics` (from `ai/topics`) over `core.jsonl` topics labels;
   macro-F1 per topic. (Team E is writing the classifier in parallel; today it returns `[]` – your runner must handle that.)
7. **Calibration** `eval/calibrate.ts`: isotonic regression (pool-adjacent-violators) per signal from a report's
   predictions; only for signals with ≥ 30 labelled items and both classes present; writes `ai/calibration.json`
   `{version, createdAt, dataset, analyzer, signals: {key: {x: number[], y: number[], n}}}`.
   `ai/calibration.ts`: `loadCalibration()` reads the bundled JSON, `calibrate(key, score)` interpolates
   (identity for missing keys), `applyCalibration(result)` maps every signal score and marks nothing else.
   Ship `ai/calibration.json` as the identity table (`signals: {}`) so nothing changes until a real fit exists.
   Do not wire it into the analyzer (the organizer does that behind a feature flag).

**Acceptance:** `npx tsx eval/run.ts --analyzer=local` prints a report and writes a JSON file offline;
`node --import tsx --test eval/test/*.test.ts` green; `npm run check` green; nothing outside your files changed.
