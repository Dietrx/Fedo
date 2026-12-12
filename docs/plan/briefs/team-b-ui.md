# Team B – Buddy UI (builder: Claude)

**Goal.** Fedo becomes a companion instead of a meter: quiet when nothing is going on, clear when something is.
It must stay live (no lag while scrolling) and accessible.

**Your files:** `ui/index.ts`, `ui/styles.ts`, `ui/prefs.ts`, `ui/theme.ts`, `ui/log.ts`, `ui/popup/**`,
`ui/playground/**`, `ui/test/**`, and new files under `ui/` (e.g. `ui/i18n.ts`, `ui/buddy.ts`, `ui/factcheck-card.ts`,
`ui/media-banner.ts`). NOT `ui/dashboard/**` (Team E). Read `ui/CLAUDE.md`, `ui/index.ts` fully, `ui/styles.ts`,
`contracts/types.ts` (`AnalysisResult.topics/claims/media`, `FactCheckRequest/Result`, `MediaVerdict`, `FeatureFlags`,
`featuresOf`, `PLATFORM_LABELS`) and `contracts/modules.ts` (`OverlayRenderer.showFactCheck`).

**Already wired by the organizer:** `extension/src/content.ts` creates the overlay with
`createOverlay({ minScore, calmMode, features, cloud, actions: { factCheck(req) → Promise<FactCheckResult> } })`
(these option fields already exist in `OverlayOptions`), calls `overlay.showFactCheck?.(req)` when the user marked text
and chose "Check with Fedo" in the context menu, and merges video frame verdicts into `result.media`.
The popup can call `send({type:"fedo/analyzeActiveTab"})` → `{injected, reason?}` and save settings with
`send({type:"fedo/setSettings", settings:{features: <the FULL FeatureFlags object>}})` (shallow merge: always send
the whole `features` object).

**Deliver:**
1. **Layouts** (`Layout` in `ui/prefs.ts`): keep `"hud"` (top right) and `"strip"` (under post) exactly as they are,
   add:
   - `"buddy"`: a small round companion fixed bottom-right (Fedo eye mark, status ring). It stays quiet (only a tiny
     "✓ 12 checked" counter on hover/focus) and speaks only for the post most in view when at least one of: a
     technique ≥ `minScore` (default 50 %), overall level medium/high, a media verdict `likely_ai`/`possible_ai`, or a
     claim exists and `features.factCheck` is on. Then a speech bubble with ONE plain sentence in the user's language
     (e.g. DE "Hier wird mit Angst gearbeitet · 78 %", EN "This post uses fear framing · 78%"), plus buttons
     "Why?" (opens the existing panel content compactly) and "Check claim" (when a claim exists). One bubble per post,
     it fades when the post scrolls away; dismiss with one click or Esc. Announce via an `aria-live="polite"` region,
     throttled to at most one announcement per 5 s.
   - `"focus"`: the big screen: a right-side panel (~420 px wide, full height, its own scroll) with everything for the
     post in view: level, all techniques with quotes and research lines, timeline for videos, topics, claims with
     "Check" buttons and their results, media verdicts, platform labels (`item.labels` are not available to the UI —
     show only what is in the result). A button collapses it into the buddy.
   Default layout stays `"hud"` (the organizer switches the default after integration).
2. **Fact-check card** (all layouts + `showFactCheck(req)` for marked text, which floats bottom-right):
   pending state with a visible 15 s countdown; results:
   supported → DE "Von Quellen gestützt" / EN "Supported by sources",
   unsupported → "Von Quellen nicht gestützt" / "Not supported by sources",
   disputed → "Umstritten" / "Disputed", unverifiable → "Nicht prüfbar" / "Not checkable";
   confidence in % plus "(not calibrated yet)" when `calibrated` is not true; the summary; up to 3 source links
   (only http(s) URLs, `target="_blank" rel="noopener noreferrer"`, show publisher/host); status texts for
   offline / timeout / error. When `cloud` is false, the button explains that checks need the Cloud mode instead of
   failing. When `features.factCheck` is false, no button.
3. **AI-media banner**: for `result.media` entries with `likely_ai` (≥ 0.8: DE "Wahrscheinlich KI-erzeugt" /
   EN "Likely AI-generated") or `possible_ai` ("Mögliche KI-Spuren" / "Possible signs of AI"), a small pill over the
   matching `<img>`/`<video>` inside the anchor (match by order of media elements, fall back to the top of the post)
   with the percentage; tapping shows reason, provider ("platform label", "content credentials", "detector",
   "AI model") and "A hint, not proof". It never covers the picture. Only when `features.mediaCheck` is on.
   Keep the existing opt-in "AI slop" cover working.
4. **Topics** as quiet tags in the panels (`result.topics`, top 2, labels from `TOPICS` in `@contracts`).
5. **Popup** (`ui/popup/**`): layout choice Buddy / Focus / Top right / Under post; a "Features / Funktionen" card
   with switches for fact-check, AI banner, Reddit, Facebook (experimental), Instagram (experimental), page checks;
   a "Check this page / Diese Seite prüfen" button (shows the `reason` when it could not run). Keep everything else.
6. **i18n** (`ui/i18n.ts`): DE/EN strings for all NEW text, picked by `navigator.language` (de* → German).
7. **Playground** (`npm run dev:ui`, http://localhost:8000): a layout switcher and synthetic examples for every new
   state (buddy quiet / speaking, focus, fact-check pending → each verdict via a fake `actions.factCheck` with a ~2 s
   delay, offline, timeout; media verdicts on an image post; topics; a marked-text card). Verify visually if you can
   (the Claude Browser pane can open http://localhost:8000); describe what you checked.
8. **Accessibility & live**: every control reachable by keyboard with visible focus, `prefers-reduced-motion`
   respected, all four themes incl. colour-blind work, contrast WCAG AA. No per-scroll work beyond the existing
   IntersectionObserver; no layout thrashing.

**Acceptance:** `npm run check` green, `node --import tsx --test ui/test/*.test.ts` green (add tests for new pure
helpers, e.g. buddy "should speak?" logic, verdict labels, safe URLs), playground shows all states, the `hud` and
`strip` layouts render exactly as before for the same input, nothing outside your files changed.
