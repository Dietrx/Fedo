# Team E – fix round 1 (builder: Codex gpt-6.2-sol)

Your topic classifier (`ai/topics.ts`) scored macro-F1 1.000 on your own 75 examples but only **0.22 (dev) / 0.16
(holdout)** on the independent gold set written by another team (`eval/gold/core.jsonl`, field `topics`): most posts
get NO topic, because the lexicon only knows a narrow vocabulary. That is overfitting to your own examples.

**Task:** make `classifyTopics` generalise: broad everyday vocabulary per topic in German AND English (inflections,
compounds via `~`, synonyms, typical nouns/verbs, well-known organisations/places/brands where unambiguous), better
use of hashtags (split camelCase / German compounds), keep precision high (hard cases: Apple fruit vs company, virus
computer vs health, "Krieg der Sterne" film vs war, "Wahl" choice vs election). Keep it offline, deterministic,
< 1 ms per post, scores ≥ 0.5 for clear topics (the dashboard counts topics ≥ 0.5).

**Rules for honest measurement:**
- You may read and tune against ONLY the gold rows with an ODD numeric id (core-001, core-003, …):
  `npx tsx eval/run-topics.ts --split=dev`. Do NOT open, print or grep the even-id rows; they are the holdout the
  organizer measures with `--split=holdout`. Do not copy sentences from the gold file into the lexicon; generalise.
- Keep `ai/dev/test-topics.ts` ≥ 0.8 macro-F1 (you may add cases, do not delete any).

**Your files:** `ai/topics.ts`, `ai/dev/test-topics.ts`. Nothing else.
**Acceptance:** dev macro-F1 ≥ 0.70, `npx tsx ai/dev/test-topics.ts` ≥ 0.8, `npm run check` green.
Report: dev F1 before/after, per-topic table, what you changed.
