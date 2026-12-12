## Part A — G2 re-check

| Finding | Status | Evidence |
|---|---|---|
| 1. TikTok traffic | PARTIAL | Caption variants, STT probes, downloads and uploads are gated. A Cloud→Local change between the initial settings read and listener registration can leave that gate open. `scraper/transcript/controller.ts:41,127`, `scraper/transcript/stt.ts:71,81`, `extension/src/content.ts:79,139,162` |
| 2. Background consent | PARTIAL | AI requests pass through the fetch gate. Concurrent settings updates can both read Cloud, allowing a later sensitivity write to restore Cloud after the user selected Local. `extension/src/background.ts:41,420` |
| 3. Facebook/Instagram off | PARTIAL | A pending analysis can recreate the overlay after platform switch-off. On startup, platform selection also ignores the master switch. `extension/src/content.ts:85,108,133,267` |
| 4. First selection/page check | PARTIAL | Actions queue synchronously and a selection-only tab can start page analysis. The first selection can still disappear when preferences load. `extension/src/content.ts:56,275`, `ui/index.ts:92` |
| 5. X visibility | FIXED | Saved cover preferences now produce an in-flow hint above the post. `ui/index.ts:673` |
| 6. Wrong verdicts | PARTIAL | Frames resolve their attachment index. Selections omit surrounding context, so two identical claims about different subjects on one page still share a verdict. `scraper/platforms/media.ts:40`, `extension/src/content.ts:103`, `extension/src/background.ts:319` |
| 7. Firefox consent | PARTIAL | Firefox bundles use `browser.*`. Any permission-request exception permits Cloud, including failures on supported versions. `scripts/build.mjs:83`, `ui/popup/popup.ts:115` |
| 8. Keyed ZIP | FIXED | Packaging removes the release ZIP and puts keyed archives under `private/`. `scripts/package.mjs:21,28` |
| 9. Feature switches | PARTIAL | Calibration applies to cached raw scores. Whole-post Jev requests include topics, but sentence requests omit them. `extension/src/background.ts:88`, `ai/jev.ts:47,64` |
| 10. Safari speech | PARTIAL | Missing capture emits an event, but the overlay suppresses the unavailable status. `scraper/video.ts:90`, `ui/index.ts:749` |

## Part B — Languages

- **High** — Reproduced with saved Deutsch and an English browser. The first selection sends `lang=en`, then loading preferences removes the card. Switching languages mid-check also hides the answer. `ui/index.ts:92,200,522,626`
- **High** — Inline checks retain old-language summaries because their keys omit language. A queued Buddy announcement can also speak the previous language. `ui/index.ts:304,334,449,851`
- **Medium** — German research notes, media reasons and popup failure messages retain English. “Wahrscheinlich KI-erzeugt” labels the media itself instead of describing observed signs. `ui/index.ts:824`, `ui/media-banner.ts:50`, `extension/src/background.ts:358`, `ui/i18n/de.ts:67`
- **Medium** — Popup options, dashboard legends and topic headers interpolate translations into `innerHTML`. A quotation mark in a translated tooltip can break its attribute. `ui/popup/popup.ts:23,49`, `ui/dashboard/dashboard.ts:102`, `ui/dashboard/topic-history.ts:132`

The English HUD/strip snapshot passed. English dashboard copy changed from “posts covered” to “posts flagged” (`ui/i18n/en.ts:216`). Legacy explanations fall back correctly. `AnalysisResult.explanations` remains optional.

Typecheck and boundaries passed. `test:all` passed 167 tests before four evaluation tests hit sandbox `EPERM` creating temporary directories. All 104 topic cases passed separately.

BLOCK