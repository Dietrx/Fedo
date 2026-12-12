# Brief: review of G2 fixes + languages (Codex Astra, read-only)

Two parts, one report. Branch `feat/buddy-factcheck-platforms`, base `main @ b6c4279`. No edits, no git writes, no network.

## Part A: G2 re-check (glue + scraper)
You gave BLOCK in `docs/plan/reports/gate-g2.md`. Fixes: `b08c446` (contract), `170be50` (glue), `6eaedf2` (scraper, merged in `5088a83`).
For each of your 10 findings: FIXED / NOT FIXED / PARTIAL with file:line. Deliberate decisions (do not re-raise unless
implemented wrong): Facebook/Instagram stay in the static manifest but the content script must be inert while off;
topics stay in every Jev request; calibration has no popup switch (identity table), applied to cached raw scores.
Focus: can anything bypass the fetch gate in `extension/src/background.ts`; content-script lifecycle in `extension/src/content.ts`;
scraper `networkAllowed` checks before every caption/STT request; Firefox `chrome`→`browser` define in `scripts/build.mjs`.

## Part B: languages (commit `e4f366f`, `git show e4f366f`)
Goal: English is the source language, German is complete, a Language picker in the popup (Automatic / English / Deutsch)
switches popup, dashboard, topic history, all four overlay layouts, the context menu and the fact-check answer language.
Check:
- any user-visible text still hard-coded (overlay `ui/index.ts`, `ui/media-banner.ts`, `ui/factcheck-card.ts`, popup, dashboard, background menu)
- English output must be unchanged (`ui/test/hud-strip.snapshot.json` test) — any path where English now differs
- live switch: overlay `syncLang()` rebuilds fixed panels; can a stale panel, listener or timer survive or throw (TDZ, removed hosts)?
- XSS: every translated string that reaches innerHTML is escaped
- `explanationOf` fallback for old cached results and the dashboard log; `AnalysisResult.explanations` stays optional
- German wording: techniques, not verdicts on people; AI media = "signs", never proof; no "fake/lie/bot"
- boundaries: ui/ must not import ai/ (`npm run check:boundaries`)

Run `npm run typecheck`, `npm run check:boundaries`, `npm run test:all` (the sandbox may refuse the build step; say so, do not count it as a defect).
Report max 500 words: Part A table, Part B findings ranked Critical/High/Medium with file:line and a concrete failure.
End with one line: PASS, PASS WITH NOTES or BLOCK.
