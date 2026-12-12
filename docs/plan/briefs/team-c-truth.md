# Team C – Truth services: fact-check, claims, AI-generated media (builder: Claude)

**Goal.** Checkable claims get a web-grounded verdict in ≤ 15 s with real sources; pictures and videos get an honest
"signs of AI generation" hint. Honesty beats coverage: "not checkable" is a good answer.

**Your files:** `ai/factcheck.ts`, `ai/claims.ts`, `ai/media-check.ts`, `ai/with-vision.ts`, `ai/vision.ts`, new
`ai/detector.ts`, new `ai/dev/run-factcheck.ts`, new `ai/dev/run-media.ts`, new tests under `ai/test/*.test.ts`.
NOT `ai/index.ts`, `ai/enrich.ts`, `ai/topics.ts` (Team E), `ai/calibration*` / `eval/` (Team A), the scoring files
(`jev.ts`, `engine.ts`, `lexicon.ts`, `assess.ts`, `questions.ts`) – technique scores must not change.
Read `ai/CLAUDE.md`, `ai/vision.ts`, `ai/with-vision.ts`, `ai/stt.ts` (OpenRouter chat pattern), `ai/llm.ts`,
`contracts/types.ts` (`Claim`, `FactCheckRequest/Result`, `MediaVerdict`, `VideoFrames`, `PlatformLabels`) and
`contracts/modules.ts` (`FactChecker`, `MediaChecker`, `AnalyzerConfig.factCheck*`, `detectorApi*`),
`docs/plan/MODELS.md`. The wave-0 placeholders show the expected exports (`createFactChecker`, `offlineFactCheck`,
`createMediaChecker`, `platformLabelVerdicts`, `extractClaims`) – keep those names.

**Already wired by the organizer:** the background calls `factChecker.check(req)` only in Cloud mode with the flag on
(local mode answers "needs Cloud" itself) and caches results; video frames arrive via `mediaChecker.checkFrames()`;
`ai/enrich.ts` calls `extractClaims(input, result)` for every result. Config comes from `.env` through
`scripts/env.mjs`: with only `OPENROUTER_API_KEY`, `factCheckApiUrl` = `https://openrouter.ai/api/v1/chat/completions`
and the vision URL are set; `detectorApiUser/Secret` = optional Sightengine keys.

**Deliver:**
1. **Fact-check** (`ai/factcheck.ts`): OpenRouter chat completion, default model `google/gemini-3.1-flash-lite`
   (override `factCheckModel`), with the web plugin `plugins: [{ id: "web", engine: <factCheckSearchEngine ||
   "parallel">, max_results: 5 }]`. Prompt (system + user) asks for ONE JSON object
   `{verdict: supported|unsupported|disputed|unverifiable, confidence: 0..1, summary: string (1–3 neutral sentences in
   req.lang)}`; rules: judge only the factual claim against the retrieved sources, opinions/predictions/value
   judgements → unverifiable, never call a person a liar. Sources: ONLY from `choices[0].message.annotations`
   (`type: "url_citation"`, `url_citation.{url,title}`), http(s) only, deduplicated, max 3; when there are no
   citations the verdict becomes `unverifiable` (never show model-written links). Hard deadline: `AbortSignal.timeout`
   so that the whole call resolves within 14 s → `status: "timeout"`; any error → `status: "error"`; never reject.
   Robust JSON parsing (code fences, trailing text). Cap context at 1,000 chars. `calibrated: false`.
2. **Claims** (`ai/claims.ts`): local, < 2 ms: split item text (+ title, + image text if present) into sentences;
   a sentence is check-worthy when it states a fact (numbers, dates, percentages, named entities, comparatives,
   "is/are/has" statements about the world) and is not a question, opinion marker ("I think", "ich finde"), joke tone or
   a call to action; boost the sentence the `factual_claim` signal's evidence points to. Return ≤ 3 `Claim`s
   (`id: ${itemId}#n`, verbatim text ≤ 280 chars, score 0..1, only ≥ 0.4), DE + EN.
3. **AI media for pictures** (`ai/media-check.ts`, `ai/detector.ts`, `ai/with-vision.ts`, `ai/vision.ts`):
   evidence order platform label → detector → vision model.
   - `detector.ts`: Sightengine `genai` (`GET https://api.sightengine.com/1.0/check.json?models=genai&url=…&api_user=…&api_secret=…`
     → `type.ai_generated`; for frames `POST` multipart `media`), 6 s timeout, never throws.
   - `with-vision.ts`: set `result.media` for every image (and the video poster) – per-image score where possible
     (extend `vision.ts` so the model returns a score per image, keep the 0.9 cap), detector score when configured
     (detector wins over the vision model), platform label wins over both. Labels: ≥ 0.8 `likely_ai`, ≥ 0.5
     `possible_ai`, else `no_signs`; `unknown` when not looked at. Keep the existing `synthetic_media` signal and every
     existing behaviour (OCR text, the 4 s wait, coverage) unchanged.
   - `checkFrames(frames, item)`: up to 4 JPEG data-URL frames → detector (if configured, max score) and/or the vision
     model (frames as images in one request, ask for visible generation artefacts and temporal oddities), capped 0.9,
     platform label wins; resolves within 8 s.
4. **Dev harnesses**: `npx tsx ai/dev/run-factcheck.ts "<claim>" [--lang=de]` and
   `npx tsx ai/dev/run-media.ts <image-url|file>` (they may use the network when the user runs them with a key; tests
   must not).
5. **Tests** (`ai/test/*.test.ts`, `node:test`, offline, fake `fetch`): citation filtering, no-citation →
   unverifiable, timeout → status timeout within the deadline, malformed JSON, claim extraction DE/EN incl.
   non-claims, media label thresholds and evidence order, detector failure fallback.

**Acceptance:** `node --import tsx --test ai/test/*.test.ts` green, `npm run check` green (15/15 regression cases
unchanged), with no key everything degrades to honest offline answers, nothing outside your files changed.
Report the npm script to add (e.g. `test:ai`).
