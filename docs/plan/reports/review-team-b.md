- **Blocker · `ui/index.ts:175,408,493`** — In Cloud mode, a host page can activate Check or Retry through the open shadow root. The extension then submits the claim and, for post checks, surrounding text without a reader action. Require a trusted activation event on every in-page control that starts a cloud request.

- **Major · `ui/media-banner.ts:134`** — `mediaIndex` goes directly into an HTML attribute. A malformed media result containing a string with a quote can inject markup into the fallback pill. Validate `Number.isSafeInteger(mediaIndex)` and reject negative indices before building banners. The reviewed summary, source title, claim, evidence, reason and topic paths escape text. Source links restrict protocols to HTTP(S).

- **Major · `ui/index.ts:215,553`** — Removing a post retains its fact-check requests, results and dismissal IDs. Clearing the overlay leaves its interval and storage subscription active. A later storage update can recreate a retired panel, and a pending check can announce after teardown. Purge per-post state on removal, unsubscribe and stop timers on teardown, and invalidate pending completions.

- **Major · `ui/index.ts:223,256`** — Each stats update rerenders every tracked post. In Buddy and Focus, each render also walks every entry to count completions, making one stats update quadratic in feed length. Ignore stats-only storage changes and maintain the count on state transitions and removal.

- **Major · `ui/index.ts:394`** — Calm mode dims a high-intensity post in Buddy, but its Why panel hardcodes `dim: false` and provides no Show control. Dismissing the bubble leaves the post dimmed. Expose the existing reveal action in Buddy whenever the current post is dimmed.

- **Major · `ui/media-banner.ts:111`** — Two images sharing a parent get pills at the same top-left position. A warning for the second image can appear over the first. Position pills relative to their matched media rectangles, or use the labeled post-level fallback when placement is ambiguous.

- **Major · `ui/index.ts:533`** — After scrolling all observed posts out of view, a late result assigns its offscreen post to `currentId`. Buddy can announce it and Focus can display it until another intersection changes. Let the observer own selection when available and use the first-render fallback only without an observer.

- **Major · `ui/index.ts:491`** — When a floating check finishes, replacing the card destroys keyboard focus if the reader has tabbed to Close. Closing also removes the focused host without restoring the previous page control. Preserve the focused control across updates and restore the invoking element on dismissal.

- **Major · `ui/factcheck-card.ts:65`** — Any string verdict passes validation. An unknown value then throws during translation before the card can display an error, leaving the pending UI visible. Allowlist the four verdicts and validate source fields before accepting the response.

- **Minor · `ui/factcheck-card.ts:14`** — A hung check stays pending for 16 seconds despite the 15-second hard cap. Use `FC_BUDGET_MS` for the guard as well as the countdown.

All 32 permitted UI tests passed, including the HUD and strip snapshots. Review was static plus DOM tests, without a live browser accessibility or scrolling check.

**BLOCK**