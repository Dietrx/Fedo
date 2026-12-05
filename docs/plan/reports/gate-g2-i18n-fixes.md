# Organizer: triage of gate-g2-i18n.md (Astra, BLOCK) — fix round 2 of 2 (last)

| Finding | Decision | What changed |
|---|---|---|
| A1 Cloud→Local during the first settings read | fixed | `extension/src/content.ts`: an early listener catches a change while `getSettings` is in flight |
| A2 concurrent settings writes restore Cloud | fixed | `extension/src/background.ts` `writeSettings()`: writes are serialized |
| A3 late analysis recreates the overlay; startup ignores the master switch | fixed | `show()` renders only items of the running scraper; `desired()` returns null while Fedo is off |
| A4 first selection disappears when prefs load | fixed | `ui/index.ts`: the card is no longer removed on a language change; a selection before prefs load waits for them |
| A6 identical claims on one page share a verdict | fixed | the paragraph around the marked text is sent as `context` (also part of the cache key) |
| A7 any permission exception allows Cloud (Firefox) | fixed | only Firefox < 140 (key unknown) may go on; otherwise a failed request = Local |
| A9 sentence-level Jev requests omit topics | by design | topics are per post; sentence requests only localize techniques |
| A10 Safari: speech unavailable is not shown | fixed | `VideoProgress.reason: "browser"` (optional) → quiet tag "speech not analyzed in this browser" |
| B1 saved Deutsch + English browser: first card lost, wrong language | fixed + test | `ui/test/i18n.test.ts` reproduces the case |
| B2 old-language inline fact-checks / queued announcement | fixed | language change resets inline checks asked in the other language, clears the queued announcement |
| B3 English left: research notes, media reasons, popup failure | partly | popup failure now a code worded per language; research notes are citations, media reasons are the model's own text (both stay English, documented) |
| B3 "Wahrscheinlich KI-erzeugt" | kept (decision) | a likelihood, always shown with "Ein Hinweis, kein Beweis." and the source; same as the English "Likely AI-generated" |
| B4 translations into innerHTML unescaped | fixed | popup options/legend, dashboard legend/titles, topic table headers and notes go through `esc()` |

Verification: `npm run check` exit 0; `test:all` exit 0 (scraper 43, ui 49, ai 60, eval 20, topics 104); `build --target=all` ok; Firefox bundles 0 `chrome.` calls.
Not unit-tested: the content-script changes (A1, A3, A6) — no harness for `extension/src/content.ts`; reviewed by reading. No third review round (cap reached).
