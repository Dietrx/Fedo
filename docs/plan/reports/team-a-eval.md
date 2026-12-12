All acceptance checks passed offline. On 128 synthetic English and German posts, the local analyzer scored **macro F1 0.415**, macro Brier 0.029 and macro ECE 0.023. At the 0.50 threshold, it missed every labelled positive for fear framing, us-vs-them, scapegoating and conspiracy framing. [Full local report](</Users/noahheinz/Library/Application Support/Claude/scratch-workspaces/fd38bbf6-d393-4ecb-a6b4-a78b0e8fce56/22a54164-039f-44ed-a90c-2dab4c7a5b24/scratch-2026-12-04-72f698/fedo/.worktrees/a-eval/eval/reports/local-2026-12-04T12-49-16.962Z.json>)

**Files delivered.** `eval/` contains the gold datasets, regression converter, three SemEval importers and mapping table, metrics, cached runners, pricing estimates, calibration fitter, tests and report. Every text signal has at least four positives and four targeted hard negatives. `ai/calibration.ts` and `ai/calibration.json` provide the unwired runtime helper and identity table. [Schemas and usage](</Users/noahheinz/Library/Application Support/Claude/scratch-workspaces/fd38bbf6-d393-4ecb-a6b4-a78b0e8fce56/22a54164-039f-44ed-a90c-2dab4c7a5b24/scratch-2026-12-04-72f698/fedo/.worktrees/a-eval/eval/README.md>)

| Verification | Result |
|---|---|
| `npx tsx eval/run.ts --analyzer=local` | Printed Markdown and wrote JSON. A repeat reused 128/128 predictions with identical signal metrics. |
| `node --import tsx --test eval/test/*.test.ts` | 20/20 passed. |
| `tsc --noEmit -p eval/tsconfig.json` | Strict eval typecheck passed. |
| `npm run check` | Typecheck, boundaries, 15/15 existing regressions and build passed. |
| `npm run test:scraper` | 17/17 passed. |
| `tsx eval/calibrate.ts --report=… --out=…` | Temporary fit produced 15 monotone curves. The bundled table retained zero curves. |
| `tsx eval/run-factcheck.ts --offline` | All 48 claims reported offline. Accuracy and calibration were unavailable. |
| `tsx eval/run-topics.ts` | Current classifier returned no topics on 128 posts. Macro F1 was 0. |

**Limits.** Production calibration still needs held-out representative data. Cloud paths and importers were tested with offline fixtures. Live providers, full SemEval releases and image accuracy remain unmeasured.

**Contract proposals:** None.

**Suggested npm scripts**

| Name | Command |
|---|---|
| `eval:text` | `tsx eval/run.ts` |
| `eval:topics` | `tsx eval/run-topics.ts` |
| `eval:factcheck` | `tsx eval/run-factcheck.ts` |
| `eval:calibrate` | `tsx eval/calibrate.ts` |
| `test:eval` | `tsc --noEmit -p eval/tsconfig.json && node --import tsx --test eval/test/*.test.ts` |