Dev macro-F1 rose from **0.223 to 0.918**, exceeding the 0.70 target. At the dashboard’s 0.50 threshold, posts counted as `other` fell from 57 to 15 out of 64. The holdout remains sealed for organizer evaluation.

| Topic | F1 before | F1 after | Precision after | Recall after |
|---|---:|---:|---:|---:|
| Politics | 0.500 | 1.000 | 1.000 | 1.000 |
| Migration | 1.000 | 1.000 | 1.000 | 1.000 |
| Climate | 0.000 | 1.000 | 1.000 | 1.000 |
| Economy | 0.000 | 1.000 | 1.000 | 1.000 |
| Health | 0.000 | 1.000 | 1.000 | 1.000 |
| Conflict | 0.400 | 0.800 | 1.000 | 0.667 |
| Tech and AI | 0.000 | 0.933 | 1.000 | 0.875 |
| Crypto and finance | 1.000 | 1.000 | 1.000 | 1.000 |
| Science | 0.000 | 0.857 | 1.000 | 0.750 |
| Society | 0.000 | 1.000 | 1.000 | 1.000 |
| Sports | 0.000 | 0.750 | 1.000 | 0.600 |
| Entertainment | 0.000 | 0.909 | 1.000 | 0.833 |
| Lifestyle | 0.000 | 0.909 | 1.000 | 0.833 |
| Other | 0.215 | 0.696 | 0.533 | 1.000 |

- `ai/topics.ts` expands everyday German and English vocabulary, indexes words and stems, and handles camelCase and closed hashtags. Context distinguishes Apple from the fruit, computer viruses from illness, and election usage of *Wahl*. Film titles such as *Krieg der Sterne* can coexist with genuine conflict cues elsewhere in the post.
- `ai/dev/test-topics.ts` retains all 75 original cases and adds 29 regressions. The suite now measures at the dashboard threshold.

**Offline verification**

- `npx tsx eval/run-topics.ts --split=dev` measured **0.918 macro-F1**.
- `npx tsx ai/dev/test-topics.ts` passed **104/104**, with **1.000 macro-F1**.
- `npm run check` passed typecheck, boundaries, all **15** regression cases, and the Chromium build.
- `npm run test:scraper` passed **31/31**.
- An inline `node --import tsx` benchmark measured **0.008 ms p99** across 10,000 dev classifications and **0.296 ms p99** in the slower capped-input stress case.

Implicit topics still lose recall, especially sports. Migration, climate, and health each had one positive dev example. Timing was measured in Node.

**Contract proposals and new npm scripts**  
None.