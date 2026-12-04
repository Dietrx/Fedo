Changed only [ai/lexicon.ts](</Users/noahheinz/Library/Application Support/Claude/scratch-workspaces/fd38bbf6-d393-4ecb-a6b4-a78b0e8fce56/22a54164-039f-44ed-a90c-2dab4c7a5b24/scratch-2026-12-04-72f698/fedo/.worktrees/a2-lexicon/ai/lexicon.ts>). At the 0.50 threshold, **odd-ID dev macro-F1 rose from 0.453 to 0.892**, exceeding the 0.60 target. False positives fell from four to three, with zero new ones. Every signal met the precision gate.

| Dev signal | Before P / R / F1 | After P / R / F1 | English and German cue changes |
|---|---:|---:|---|
| Political content | .750 / .500 / .600 | .857 / 1 / .923 | Civic bodies, legislation, ballot measures |
| Fear framing | 0 / 0 / 0 | 1 / 1 / 1 | Imagined personal harm, lower weights for isolated disaster words |
| Us vs. them | 0 / 0 / 0 | 1 / 1 / 1 | Opposing camps, demands for allegiance, exclusion |
| Scapegoating | 0 / 0 / 0 | 1 / 1 / 1 | Sweeping group blame, lower weights for bare causal phrases |
| Urgency | .500 / .250 / .333 | 1 / 1 / 1 | Immediate commands and countdowns, stricter last-chance cues |
| Conspiracy framing | 0 / 0 / 0 | 1 / 1 / 1 | Coordinated concealment and suppression |
| Engagement bait | 0 / 0 / 0 | 1 / 1 / 1 | Explicit tagging, sharing, and comment prompts |
| Commercial persuasion | 1 / .250 / .400 | 1 / 1 / 1 | Sales and enrolment prompts, removed standalone price cues |

**Offline verification**

- `npx tsx eval/run.ts --analyzer=local --split=dev --out=/tmp/` scored 64 odd-ID posts. [Baseline report](/tmp/local-2026-12-04T12-52-04.258Z.json) · [Final report](/tmp/local-2026-12-04T12-58-21.183Z.json)
- `npm run check` passed typechecking, boundaries, all 15 regressions, and the Chromium build.
- `npm run test:scraper` passed all 31 tests.
- `node --import tsx /tmp/fedo-a2-probes.mjs` passed all 32 supplemental English and German probes.

German recall evidence comes from the supplemental probes. Holdout and browser scrolling performance remain unverified. Fresh Node dev p90 rose from 25.45 to 42.32 ms.

No contract changes or new npm scripts are needed.