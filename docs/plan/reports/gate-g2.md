- **Critical — Local mode sends TikTok traffic.** `scraper/platforms/tiktok.ts:50` prefetches captions with credentials. For an uncaptioned video, `scraper/transcript/controller.ts:98` probes the loopback Whisper server and, if reachable, downloads the video and posts its audio (`scraper/transcript/stt.ts:63,84`). This inherited path bypasses the background transcription guard. Gate scraper networking on enabled Cloud mode and abort outstanding work on changes.

- **Critical — Switching to Local can still start Cloud requests.** `extension/src/background.ts:48–53` selects Cloud before a second settings read. Queued transcripts and vision retries can dispatch after the switch (`ai/live.ts:60`, `ai/vision.ts:136`). Disabled Cloud also permits context-menu fact-checks at `background.ts:280`. Check current consent at each network dispatch and cancel queued work on disable or mode change.

- **High — Facebook and Instagram run while off.** `extension/manifest.json:23` grants persistent script access. `extension/src/content.ts:64,78,130` mounts Buddy before checking the platform, skips the settings listener on inactive feeds, and leaves active scrapers running after switch-off. Request optional origins on enable and start or stop the scraper and overlay on settings changes.

- **High — First selection checks can disappear.** `extension/src/background.ts:309–317` sends the selection before `extension/src/content.ts:50,73` finishes loading settings and registers its listener. A later “Check this page” can report success on that selection-only tab without analyzing it. Register synchronously, queue actions until ready, and acknowledge each action after it starts.

- **High — Default X behavior violates the visibility rule.** `ui/prefs.ts:20` retains the baseline’s enabled cover. At `ui/index.ts:652`, an AI/slop score ≥85% obscures the entire post until dismissed. Replace the cover with a non-obscuring hint, including for saved preferences.

- **High — Wrong verdicts can reach readers.** `extension/src/background.ts:283` caches “It doubled last year” across subjects and languages. Include context, URL, and language in the key. Separately, `scraper/video-frames.ts:33,58` assigns every video index zero and deduplicates by post. An X video can overwrite a preceding photo’s verdict. Track the actual attachment index.

- **High — Firefox compatibility and consent.** `contracts/messages.ts:44` and `extension/src/background.ts:40` await callback-oriented `chrome.*` APIs on the Firefox 128 event-page path. Use Firefox’s promise-based `browser` namespace. `scripts/build.mjs:61` declares optional `websiteContent`, but `ui/popup/popup.ts:88` enables Cloud without requesting it. Honor grants and revocation where supported.

- **High — Keyed release ZIP.** `scripts/package.mjs:18–25` lets `--allow-keys` write the ordinary release filename. A subsequent refused build leaves that ZIP available to share. Build release artifacts without credentials and isolate private builds. The OpenRouter default correctly checks the exact HTTPS origin.

- **Medium — Feature switches are incomplete.** Topics always enter Jev requests (`ai/jev.ts:64`). Calibration lacks a popup control, and cached posts bypass recalibration (`extension/src/background.ts:49–54`). Add controls, gate topic collection, and apply calibration to cached raw scores.

- **Medium — Safari 17 silently loses speech analysis.** `scraper/video.ts:79–81` returns when stream capture is unavailable. An uncaptioned X video gets no transcription status. Surface unavailability or provide a supported fallback.

Typecheck, boundary checks, and 128 offline scraper/UI/AI tests passed. Browser behavior was reviewed statically. In steady Local mode, background analysis, Jev topics, vision/detector, transcription, fact-checks, and frame checks stay offline. Once a fact-check reaches the card, its 15-second timeout is wired.

**BLOCK**