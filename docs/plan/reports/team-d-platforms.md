Implemented Reddit, experimental Facebook and Instagram feeds, and one-shot web article extraction. X and TikTok retain their existing detection paths and now pass through platform labels when available.

**Files changed**

- `scraper/index.ts`, `video.ts`, and `video-frames.ts`
- `scraper/platforms/` adapters for Reddit, Facebook, Instagram, and Web, shared DOM helpers, and the TikTok and X GraphQL mappers
- `scraper/test/` platform and video tests, four synthetic HTML fixtures, and extended TikTok and X tests

**Verification**

- `npm run test:scraper` passed **31/31**, including all 17 existing tests. The new tests cover platform detection, extraction, labels, Firefox audio routing, and one frame batch per item after at least two seconds of visible playback. Cross-origin canvas failures are skipped silently.
- `npm run check` passed strict type checking, import boundaries, **15/15** regression cases, and the Chromium build. `npm run build:firefox` also passed.
- An offline `node --import tsx` benchmark ran 30 times per layout on synthetic pages with over 30,000 elements. The slowest extraction took **20.46 ms**.

**Known limits.** Facebook and Instagram extraction depends on the available page markup. Live-site behavior, Firefox playback, and browser main-thread timing remain unverified. Firefox audio routing was exercised with test doubles.

All edits are under `scraper/`. No contract changes or new npm scripts are needed.