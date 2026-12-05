Fixed all three G2 scraper findings. `npm run check` passed typechecking, boundary checks, all 15 regression cases, and the Chromium build. `npm run test:scraper` passed all 43 offline tests.

- **Network consent.** Denied caption loads retry when permission returns. Revoking permission during speech-to-text aborts the job and prevents further uploads. The exact gates cover TikTok caption prefetch, caption loading in `setActive`, every caption CDN variant, the loopback speech-to-text probe, the speech-to-text start and media download, and every audio window upload. The audit found no other requests initiated by the extension scraper.
- **Video frames.** Frames use the video’s index in the emitted `FeedItem.media`, with deduplication per item and index. X fixtures verified photo-first posts, multiple videos, and skipped frames when the attachment was unknown or ambiguous.
- **Audio availability.** Missing capture APIs or capture failures report `onAudioUnavailable` once per item. Tests verified that an empty audio track list produces no unavailable status.

**Files changed** under `scraper/`  
`transcript/controller.ts`, `transcript/stt.ts`, `video.ts`, `video-frames.ts`, `platforms/dom.ts`, `platforms/tiktok.ts`, `platforms/watch-posts.ts`, `platforms/x.ts`, and `test/video.test.ts`.

**Files added** under `scraper/`  
`platforms/media.ts`, `test/transcript-controller.test.ts`, `test/video-frames.test.ts`, and `test/fixtures/x-mixed-media.html`.

**Limits.** Live Safari and feed behavior remain unverified. I ran a read-only `git status` before reading the brief’s prohibition on git commands.

**Contract proposals and new npm scripts**  
None.