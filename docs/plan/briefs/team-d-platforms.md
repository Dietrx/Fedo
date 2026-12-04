# Team D – Platforms (builder: Codex gpt-6.2-sol)

**Goal.** Fedo runs where people read: X and TikTok (exist), plus Reddit, Facebook, Instagram and any news/web page
(on request). Also make video capture work in Firefox and capture a few still frames for the AI-media check.

**Your files:** `scraper/**` only (incl. new files and tests under `scraper/test/`). Read `scraper/CLAUDE.md` and
`scraper/RESEARCH.md` §1, §7, §12 first. The contract is in `contracts/types.ts` (`FeedItem`, `Platform`,
`PlatformLabels`, `VideoFrames`) and `contracts/modules.ts` (`Scraper`, `ScraperSink.onFrames`).

**How the glue uses you** (already wired in `extension/src/content.ts`, do not edit it): `detectPlatform(hostname)`
picks the feed; Reddit/Facebook/Instagram run only when their feature flag is on; platform `"web"` is used when the
user clicked "Check this page" on any other site (the glue then calls `createScraper("web")`).
`createScraper()` in `scraper/index.ts` currently returns a no-op scraper for the new platforms: replace that.

**Deliver:**
1. `detectPlatform`: `www.reddit.com`/`reddit.com` → `"reddit"`, `www.facebook.com`/`facebook.com` → `"facebook"`,
   `www.instagram.com` → `"instagram"`. Keep X/TikTok exactly as they are. Unit test it.
2. `scraper/platforms/reddit.ts` (new Reddit, `shreddit-post` web components with attributes like `post-title`,
   `author`, `permalink`, `subreddit-prefixed-name`, `id`, `post-type`; body in `[slot="text-body"]`; images from
   `i.redd.it` / `preview.redd.it`; video `shreddit-player`). `FeedItem`: `id: reddit:<t3 id>`, `title`, `text` (body),
   `outlet` (r/…), author, media, `labels.sponsored` for promoted posts. Anchor = the post element.
3. `scraper/platforms/facebook.ts` and `scraper/platforms/instagram.ts`: EXPERIMENTAL, best effort on obfuscated
   DOMs (feed `[role="feed"] [role="article"]` / Instagram `main article`). Text, author, permalink-based id (stable
   hash fallback via `hash()` in `observe.ts`), images/videos, `labels.sponsored` ("Sponsored"/"Gesponsert"),
   Instagram "AI info"/"KI-Info" → `labels.aiGenerated`. Mark the files clearly as experimental; never throw.
4. `scraper/platforms/web.ts`: one-shot article extraction on any page: the main `<article>` (or `main`, or the
   densest text block), `title` (og:title / h1), `outlet` (og:site_name / hostname), author (meta), `text` = lead +
   paragraphs up to ~3,000 characters, images (og:image + article images, max 4), `kind: "article"`,
   `id: web:<hash of canonical URL>`, `url` = canonical URL. Anchor = the article element (or `document.body`).
   Emits exactly one item; must finish in well under 50 ms on a large page (no layout-forcing loops).
5. Platform labels where the data already exists: TikTok item JSON AI-generated label and ad flag
   (see `scraper/platforms/tiktok-item.ts` and `RESEARCH.md`) → `labels.aiGenerated` / `labels.sponsored`;
   X GraphQL Community Notes / promoted → `labels.note` / `labels.sponsored` if the mapper can see them.
   Extend the existing tests.
6. `scraper/video.ts`:
   - Firefox: use `mozCaptureStream()` when `captureStream` is missing; in Firefox capturing can silence the
     element, so route the captured audio back to an `AudioContext.destination` there (guarded, Chromium unchanged).
   - Frames: once per video, when it has played ≥ 2 s while visible, grab up to 4 frames (≈ 1 s, 3 s, 5 s, 8 s or
     what is available) via a canvas scaled to ≤ 512 px, JPEG quality ~0.7, call `sink.onFrames({itemId, mediaIndex:
     0, frames, t})`. Wrap in try/catch (a cross-origin video throws `SecurityError` → skip silently). Spread the
     work (one frame per timer tick), never block scrolling. Only when `sink.onFrames` exists.
7. Tests (`node:test`, offline): small synthetic, anonymised HTML fixtures per platform under
   `scraper/test/fixtures/`, parsed with `linkedom` (`import { parseHTML } from "linkedom"`), asserting the
   `FeedItem` fields. Do not copy real users' content.

**Acceptance:** `npm run test:scraper` green (old 17 tests + new ones), `npm run check` green, X/TikTok code paths
unchanged in behaviour, nothing outside `scraper/` changed.
