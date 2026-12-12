# Brief: G2 re-check, glue part (Codex Astra, read-only)

You reviewed this branch before: `docs/plan/reports/gate-g2.md` (verdict BLOCK). The organizer fixed the glue-side
findings in commit `170be50` (see `git show 170be50`) plus the contract addition in `b08c446`. Scraper-side findings
(TikTok caption/STT traffic inside `scraper/`, video-frame mediaIndex, Safari "unavailable") are being fixed separately
and are OUT of scope here, except: check that the glue passes `networkAllowed` / `onAudioUnavailable` correctly.

Decisions the organizer made on purpose (do not re-raise unless the implementation is wrong):
- Facebook/Instagram stay in the static manifest; when their switch is off the content script must be inert (no
  overlay, no observer, no scraper, no network). Dynamic registration is deferred (cross-browser risk before the demo).
- Topics stay part of every Jev request (they feed the dashboard; no switch exists). Calibration has no popup control
  because the shipped table is the identity; it is applied to cached raw scores now.

For each of your 10 prior findings that touches the glue, give FIXED / NOT FIXED / PARTIAL with file:line evidence.
Then list NEW defects the fixes introduced (regressions in the X flow matter most: X must behave exactly as before
apart from the slop hint). Focus on: the fetch gate in `extension/src/background.ts` (can anything bypass it, can it
block something that must work, service-worker restart before settings load), the content-script lifecycle in
`extension/src/content.ts` (listener registered before the first await, queue + ack, sync() start/stop/switch,
overlay lazily created), Firefox `chrome`→`browser` define in `scripts/build.mjs` (anything in the bundles that relies on
callback-style chrome APIs or on `chrome` existing), popup consent, package script.

Run `npm run check` and `npm run test:all`. No edits, no git writes, no network. Report max 450 words, end with
one line: PASS, PASS WITH NOTES or BLOCK.
