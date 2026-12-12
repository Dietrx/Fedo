# Team E – Topics & awareness dashboard (builder: Codex gpt-6.2-sol)

**Goal.** Show people WHAT their feed served them over the last months (topics), not only how it was worded.
Mission: awareness and more conscious consumption, never a score for the person.

**Your files:** `ai/topics.ts`, `ai/dev/test-topics.ts` (new), and `ui/dashboard/**` (dashboard.ts, dashboard.html).
Nothing else (another team is changing `ui/index.ts`, `ui/popup/**`, `ui/styles.ts` in parallel; the eval team owns
`eval/`). Read `ai/CLAUDE.md`, `ui/CLAUDE.md`, `contracts/types.ts` (`TOPIC_KEYS`, `TopicScore`, `TopicMonth`,
`PLATFORM_LABELS`) and `contracts/topics.ts` (labels DE/EN).

**Already wired by the organizer (do not edit):** `ai/enrich.ts` calls `classifyTopics(input)` for every result;
the background (`extension/src/background.ts`) stores topics ≥ 0.5 per item and keeps one `TopicMonth` aggregate per
calendar month; the dashboard can read them with
`send({ type: "fedo/getTopicHistory", months: n })` from `@contracts/messages` → `TopicMonth[]` (oldest first).

**Deliver:**
1. `ai/topics.ts` → `classifyTopics(input: AnalysisInput): TopicScore[]`: offline, deterministic, < 1 ms per post.
   Weighted multilingual (DE + EN) cue lexicon per topic (word-boundary regex like `ai/lexicon.ts`), using post text,
   `title`, `outlet`, hashtags, quoted text, captions, transcript text (for `kind: "transcript"`), and image text
   (`(item as { imageText?: string }).imageText`). Noisy-OR per topic, return at most 3 topics with score ≥ 0.35,
   strongest first; return `[]` when nothing matches (the background then counts it as "other").
   Political content must be recognised but topic ≠ technique: no judgement in wording.
2. `ai/dev/test-topics.ts`: ≥ 50 labelled synthetic examples (DE + EN, every topic ≥ 3 times, plus hard cases such as
   "Apple" fruit vs company, "virus" computer vs health), prints accuracy / macro-F1, exits 1 below 0.8 macro-F1.
   Runnable with `npx tsx ai/dev/test-topics.ts`.
3. Dashboard: a new section "Your topics / Deine Themen" in `ui/dashboard/dashboard.html` + `dashboard.ts`:
   - window switch 3 / 6 / 12 months; stacked bar per month (top 6 topics + "other"), legend with labels from
     `TOPICS` (German labels when `navigator.language` starts with "de", else English);
   - per topic: items, share of the feed, "of which with strong techniques" (flagged / items), change vs. previous month;
   - per month: platform mix (use `PLATFORM_LABELS`) and "AI-generated media seen" (`aiMedia`);
   - one calm awareness sentence on top, e.g. "In November, 41 % of what you saw was politics; 1 in 4 of those posts
     used strong persuasion techniques." Never moralise, never call the user's feed good or bad.
   - Without a chrome context (opened as a file) render demo data (follow the existing demo-data pattern in
     `dashboard.ts`).
   - Accessible: keyboard reachable, every bar has a text equivalent (a table or `aria-label`), works in all four
     themes (`ui/theme.ts` tokens; add topic colours locally in the dashboard, distinguishable in the colour-blind
     themes too), respects `prefers-reduced-motion`.
   - Replace the hard-coded `platform === "x" ? "X" : "TikTok"` in the dashboard with `PLATFORM_LABELS`.

**Acceptance:** `npx tsx ai/dev/test-topics.ts` ≥ 0.8 macro-F1, `npm run check` green, dashboard renders demo data
when `dist/dashboard.html` is opened as a file (describe how you checked), nothing outside your files changed.
