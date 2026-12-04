# Brief: G2 scraper fixes (Codex Sol)

Read `docs/plan/briefs/_common.md` first; its hard rules apply. Read `docs/plan/reports/gate-g2.md` for context.

## Goal
Fix three findings of the final gate review that live in `scraper/`. The glue (`extension/src/content.ts`) is being
changed by the organizer in parallel to call the two new optional sink members described below; you only make the
scraper honour them.

## New contract members (already in `contracts/modules.ts`, do not edit contracts)
- `ScraperSink.networkAllowed?(): boolean` — asked before EVERY request the scraper makes itself. Missing = allowed.
- `ScraperSink.onAudioUnavailable?(itemId: string): void` — the browser cannot capture this video's audio.

## Tasks
1. **No scraper traffic when not allowed (Critical).** `scraper/transcript/controller.ts` prefetches caption files
   (`prefetch`, `load`) and, for videos without captions, probes the localhost speech-to-text server and downloads +
   uploads audio (`startStt` → `sttAvailable`, `transcribeFromUrl` in `scraper/transcript/stt.ts`). Check
   `sink.networkAllowed?.() !== false` before each of: caption prefetch, caption load in `setActive`, the STT probe,
   the STT start, and before each further STT chunk (abort the job's AbortController as soon as it returns false,
   so at most an already-running request finishes). A prefetch that was refused must be retried later when allowed
   (do not cache an empty result for a refused load). Check every other place in `scraper/` that calls `fetch` or
   XHR on its own (grep) and gate it the same way; reading the page's DOM or the page's own bridge messages is fine.
2. **Correct media index for video frames (High).** `scraper/video-frames.ts` always sets `mediaIndex: 0` and
   dedupes by post (`completed` keyed by itemId). In a post with a photo first and a video second the video's
   verdict overwrites the photo's. Make `mediaIndex` the index of that video in the post's `FeedItem.media` order
   (the same order the platform adapter uses when it builds `media`, see `scraper/platforms/*.ts` and
   `scraper/dom.ts`), and dedupe per (itemId, mediaIndex). If the index cannot be determined reliably, do not emit
   frames for that video (an `unknown` is better than a wrong label). Keep the existing per-video budgets.
3. **Safari 17: say "unavailable" instead of silence (Medium).** `scraper/video.ts` `start()` returns silently when
   `MediaRecorder`/`captureStream`/`mozCaptureStream` is missing or capture throws. Call
   `sink.onAudioUnavailable?.(itemId)` once per item in those cases (not for a video that merely has no audio track
   yet because it is muted/not loaded — check what the existing code treats as "no tracks").

## Files you may change
`scraper/transcript/controller.ts`, `scraper/transcript/stt.ts`, `scraper/video.ts`, `scraper/video-frames.ts`,
`scraper/platforms/*.ts`, `scraper/dom.ts`, `scraper/test/**` (new tests welcome). Nothing else.

## Acceptance
- Offline tests (linkedom / fakes) for: refused prefetch does no fetch and retries later; STT aborts when
  `networkAllowed` flips to false; frames carry the right mediaIndex for photo+video posts on X (fixture) and are
  skipped when unknown; `onAudioUnavailable` fires once when capture APIs are missing.
- `npm run check` and `npm run test:scraper` green (add new test files so `test:scraper` picks them up, check how
  it globs). Report per `_common.md`, plus the exact list of places gated in task 1.
