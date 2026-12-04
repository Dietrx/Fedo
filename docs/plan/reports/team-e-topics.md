Implemented the offline topic classifier and the bilingual **Your topics / Deine Themen** dashboard. The dashboard shows 3, 6, or 12 calendar months, with stacked topic bars, platform mix, posts with signs of AI-generated media, and a month-by-month breakdown of topic shares and persuasion techniques.

**Files**

- Updated `ai/topics.ts`, `ui/dashboard/dashboard.ts`, and `ui/dashboard/dashboard.html`.
- Added `ai/dev/test-topics.ts` and `ui/dashboard/topic-history.ts`.
- A SHA-256 comparison confirmed that only these five source files changed.

**Verification**

- `npx tsx ai/dev/test-topics.ts` passed 75 synthetic cases with **1.000 accuracy and 1.000 macro-F1**. In a separate warm Node benchmark, p99 was 0.009 ms for a short post and 0.700 ms for an oversized transcript fixture.
- `npm run check` passed type checking, import boundaries, all 15 regression cases, and the build. `npm run test:scraper` passed 17/17 and the UI tests passed 10/10.
- An offline Linkedom harness read `dist/dashboard.html` from disk and executed its built bundle. It verified the English and German demo, all three windows, accessible bar labels, monthly calculations, missing-data states, and all four theme selections.

**Known limits**

Visual browser verification remains open. Chrome aborted before rendering, and the sandbox blocked WebKit startup. Classifier accuracy is measured on synthetic examples. The classifier accepts image text, but the current vision pipeline adds OCR text downstream of the topic classifier’s input. The organizer should pass vision-enriched input to topic classification.

**Contract proposals** None.  
**Suggested npm script** `test:topics` → `tsx ai/dev/test-topics.ts`