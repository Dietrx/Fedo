# Common rules for every team (read first)

**Project.** Fedo Shield is a browser extension (MV3, TypeScript, esbuild) that shows, live while people scroll,
which persuasion techniques a post uses, checks claims, and flags signs of AI-generated media. Mission: awareness and
more conscious social-media consumption. Read `README.md`, `START_HERE.md`, `docs/plan/AGENT_PLAN.md` (sections 1, 2, 6)
and the `CLAUDE.md` of your folder before you start.

**Mission rules for anything a user sees** (AGENT_PLAN §1, §6):
- Describe TECHNIQUES or checkable CLAIMS, never judge opinions or people. Never write "fake", "lie", "liar", "bot"
  as a verdict. AI media = "signs of", never proof. Fact-checks = "supported / not supported by the sources found".
- Nothing is ever hidden; every hint can be dismissed with one click.
- "Not checkable / not enough data" is a valid state and must be shown honestly.
- Local mode sends nothing anywhere. New UI text exists in German and English.

**Live budgets** (AGENT_PLAN §2): no main-thread task > 50 ms from Fedo code in a page; fact-check hard cap 15 s;
image results ≤ 4 s; work per post must stay cheap while the user scrolls.

**Hard rules.**
1. Work ONLY in the files listed in your brief. Code in `scraper/`, `ai/`, `ui/` imports only from its own folder
   and from `@contracts` (enforced by `npm run check:boundaries`). Do NOT edit `contracts/`, `extension/`,
   `package.json`, `scripts/` or another team's files. If you need a contract change, write it as a proposal in your
   report instead.
2. No git commands (no commit, branch, stash, checkout). No `npm install`, no new dependencies, no network access
   (tests must run offline; use fakes for `fetch`). `node_modules` is already present (incl. `linkedom` for DOM tests).
3. Existing behaviour must not change: `npm run check` (typecheck + boundaries + 15/15 regression cases + build)
   and `npm run test:scraper` must stay green. Run them before you finish.
4. TypeScript strict, small focused files, comments in English explaining WHY (match the existing style).
5. Do not invent facts, URLs, datasets or measurements. If something cannot be verified offline, say so.

**Report** (your final message, max ~400 words, English):
- Files created/changed
- What works, each with evidence (command + result)
- What is not done / known limits
- Contract change proposals (if any)
- New npm scripts the organizer should add to `package.json` (name → command)
