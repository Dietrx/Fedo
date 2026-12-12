# Team A2 – local engine recall (builder: Codex gpt-6.2-sol)

The local rule engine (Fedo's default "Local" mode: offline, nothing leaves the browser) was measured for the first
time on an independent gold set (`eval/gold/core.jsonl`): macro-F1 0.415 at the 0.5 display threshold. At 0.5 it
finds NOTHING for fear_framing, us_vs_them, scapegoating and conspiracy_framing (conspiracy has AUC 0.99, so its cues
work but weigh too little), and recall is low for political_content, urgency_language, engagement_bait,
commercial_persuasion. Goal: better recall in English AND German without new false alarms.

**Your files:** `ai/lexicon.ts` only (cue patterns and weights). Read `ai/engine.ts` (how cues combine: noisy-OR ×
segment weight, context rules), `ai/assess.ts`, `ai/dev/cases.ts`, `ai/CLAUDE.md`. Do not edit the engine, the
thresholds, the cases, or anything else.

**Rules for honest measurement:**
- Tune ONLY against gold rows with an ODD numeric id: `npx tsx eval/run.ts --analyzer=local --split=dev --out=/tmp/`.
  Do NOT open, print or grep the even-id rows (holdout, measured by the organizer). Do not paste gold sentences into
  the lexicon: add general phrasing patterns (DE + EN) of each technique, as documented in propaganda-technique
  research (e.g. SemEval persuasion technique definitions), and adjust weights.
- Hard negatives matter as much as hits: neutral news about violence, sourced statistics, "they" as a pronoun,
  animals called parasites, jokes, prices must stay clean.
- `npm run eval` (the 15 regression cases) must stay 15/15 — this is the anchor of the running product.

**Acceptance:** dev macro-F1 ≥ 0.60 with no signal's dev precision dropping below 0.6 where it was ≥ 0.6, `npm run
check` green (incl. 15/15). Report: dev table before/after, what you changed per signal.
