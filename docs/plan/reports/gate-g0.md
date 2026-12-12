- **Blocker — `scripts/env.mjs:33`.** Setting only `OPENROUTER_API_KEY` configures cloud transcription. Playing an audible X or TikTok video in Local mode then uploads captured audio because the background transcription handler never checks the saved mode. Require `enabled` and Cloud mode in that handler before calling the transcriber.

- **Blocker — `scripts/env.mjs:32`.** Endpoint and credential defaults are filled independently. An existing custom `STT_API_URL` with no service-specific key receives the OpenRouter key as a bearer token. Only inherit that key for endpoints on the exact HTTPS OpenRouter origin.

- **Blocker — `scripts/package.mjs:12`.** I verified in memory that esbuild emits `detectorApiSecret: "value"`. The release scanner expects compact, quoted JSON properties, so a Sightengine secret can pass into all three shareable ZIPs. Build releases with credentials excluded and reject populated secret fields before bundling.

- **Blocker — `extension/src/background.ts:290`.** On an already-loaded tab, a context-menu selection is broadcast as a DOM event readable by page scripts. Selecting text inside a cross-origin iframe exposes it to the top page because injection targets only `tabId`. Deliver the selection through private extension messaging scoped to the originating frame, or display it in extension UI.

- **Major — `extension/src/content.ts:70`, `ai/factcheck.ts:21`.** Clicking “Check with Fedo” produces no answer within 15 seconds or afterward. The overlay has no `showFactCheck` implementation, and even a direct Cloud request returns the offline stub. Wire the card to a working checker and enforce a 15-second deadline from the click, including a visible timeout result.

- **Major — `extension/src/background.ts:322`.** On iOS Safari, where `contextMenus` is unavailable, the unconditional `onClicked` access throws before the runtime message router registers. Feed analysis and popup requests then lose their background handler. Guard menu registration and keep the router independent.

- **Major — `scripts/build.mjs:48`.** The Firefox 128 target includes an audio watcher that checks only `video.captureStream`. Firefox 128 exposes `mozCaptureStream`, so audible feed videos silently skip that capture path. Select the supported method and call it with the video as receiver.

- **Major — `scraper/index.ts:20`, `extension/manifest.json:22`.** The build requests persistent access to three additional social sites although `detectPlatform` recognizes none of them. Generic web pages also receive a no-op scraper while the background reports successful injection. Defer those host grants and report page checks as unavailable until the adapters produce items.

- **Major — `extension/src/background.ts:242`.** After upgrading, rescoring a stored X post subtracts its old contribution from an empty monthly aggregate. The first rescore can leave `total` at zero and a signal count negative. Seed aggregates from retained records before applying deltas, or track which records have contributed.

- **Major — `extension/src/background.ts:104`, `extension/src/background.ts:113`.** Clearing history while a record update is pending can restore deleted records or topic history. Monthly totals and records also use separate writes, so an interrupted update can commit only one. Serialize clearing on the record queue and persist both values in one storage write.

**Verdict: BLOCK**