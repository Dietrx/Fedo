All 49 offline tests passed. Five of the eight prior findings remain open end to end.

| Prior finding | Verdict | Evidence |
|---|---|---|
| Vision cache indexes | **FIXED** | Cached scores use attachment order. Each caller gets its own media index and type, including when a photo reappears as a video poster (`ai/vision.ts:145`). |
| Four-second deadline | **NOT FIXED** | OCR reanalysis starts promptly, but image-only posts still await both eight-second vision attempts, and OCR scoring can also overrun. Race both stages against the original deadline (`ai/with-vision.ts:63`, `:77`). |
| Media-check switch | **NOT FIXED** | The detector defaults on. Only tests call its setter. Ordinary Cloud analysis reads `mode` and ignores `featuresOf(settings).mediaCheck`, so disabling checks still permits paid requests (`extension/src/background.ts:45`). |
| Detector credentials and private URLs | **NOT FIXED** | Credentials moved into the POST body and logs use sanitized tokens. The hostname filter still forwards DNS names that resolve privately. Enforce public destinations at the fetch boundary, including redirects (`ai/detector.ts:55`). |
| Invalid frame scores | **NOT FIXED** | `{}` now yields `unknown`. I verified that `-1` still yields `no_signs` and `2` yields `likely_ai`. Validate the 0–1 range before capping (`ai/vision.ts:240`). |
| Duplicate frame charges | **FIXED** | Identical batches share work. At most two detector calls run, and vision runs only after detector failure within the remaining budget (`ai/media-check.ts:132`). |
| Clipped selections | **NOT FIXED** | The checker handles its full input, but the context menu silently slices selections at 600 characters before validation. Pass the full selection so the checker can reject it (`extension/src/background.ts:324`). |
| Summary cleanup | **FIXED** | Decimal points survive sentence truncation, and link removal handles uppercase schemes (`ai/factcheck.ts:232`). |

**New major defects**

- `ai/media-check.ts:167` — Different frames from the same video share a cache key. I verified that a later high-scoring batch inherited `no_signs` without another vision call. Include a digest of the submitted frames in the key.
- `ai/media-check.ts:156` — When vision consumes the entire `checkItem` budget, the checker still starts paid detector requests and returns `unknown` before their answers arrive. Check the remaining budget before invoking `detectRefs`.

BLOCK