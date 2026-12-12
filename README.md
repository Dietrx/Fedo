# Contra

*Formerly "Fedo Shield". Folder, repository and internal names still say `fedo`.*

**A browser extension that shows you, live in your feed, which persuasion techniques a post is using on you.**
Fear framing, us-vs-them, scapegoating, unsupported numbers, engagement bait, AI-generated images. On X and
(experimentally) TikTok, for text, pictures and the spoken words of videos.

Contra describes **techniques, not opinions**. It never says a post is wrong and never guesses at intent. It adds
context to the post, never changes how the post itself looks, and leaves the decision to you.

Two kinds of posts are **covered by default, on X only**: a post with a possible scam link, and a mass-produced post
that pushes a link. One click shows the post, and each cover has its own switch in the settings.

![The earlier panel layout next to a feed (screenshot from before the rename): overall level, the five strongest techniques, each with a verbatim quote](docs/overview.jpg)

*The screenshot shows the UI playground with synthetic posts (`npm run dev:ui`) in the older "Top right" layout.
The default today is one line on the bottom edge of every post.*

## What it does

- **Scores every post as you scroll.** One line sits on the bottom edge of every analysed post: the strongest
  techniques with a score, or "No strong signals". Opened, it shows the overall level (none / low / medium / high)
  and for each technique the **verbatim quote** that triggered it.
- **Marks the wording in the post itself**, like a text marker: a filled mark for loaded wording, a wavy line under
  a claim worth checking, a dotted line under advertising or bait. The marks are painted over the text; the page's
  own markup, size and layout stay untouched.
- **Reads what is written inside images.** Memes, overlaid headlines and screenshots go through the same analysis.
  A post that is nothing but a picture is no longer invisible.
- **Listens to videos.** The audio of the playing video is transcribed in short windows; scores grow while the person
  speaks, and a timeline shows *when* which technique was used ("00:20 Fear framing").
- **Says what is known about AI-made pictures**, in three clearly different wordings: a label the platform shows,
  a statement by someone ("Stated as AI-made", with the quote and who said it), and a model's estimate. The estimate
  badge ("AI?") is experimental and **off by default**: measured on 120 pictures (2026-12-09, `eval/pictures/`), the
  models flagged no real photo but also caught none of 50 AI-made pictures. Looking alone does not recognise them.
- **Understands tone.** Satire, absurd jokes and memes are not treated as literal statements. Hate dressed up as
  "just joking" still is.
- **Feed Diet dashboard.** What share of your feed uses strong techniques, which ones, and from which accounts.
  Stored only in your browser.
- **Calm mode** dims high-intensity posts (one click to reveal). Four themes, two of them colour-blind safe.
- **Local or cloud, your choice.** "Local" runs a rule engine inside the extension and sends nothing anywhere.
  "Cloud" adds the language models described below.

### New with Contra

- **One line per post plus marks in the text** (see above). Contra puts nothing inside a post: everything it shows
  lives in one layer of its own on top of the page.
- **Advertising:** "Labelled advertising" when the post says so, "Hidden advertising" when it promotes something
  without a label. When this comes from an AI model and not from words Contra read, the chip says "an estimate".
- **Kind of post:** short personal posts get a label such as "Opinion", and short posts show the weaker signals
  that would otherwise stay under the threshold.
- **Possible scam links** (crypto giveaways, look-alike brand addresses, "send X, get Y back") are found by local
  rules and covered on X. **Mass-produced pattern:** posts whose form matches known templates get that label; it says
  nothing about who wrote them, and "AI" is only named with separate evidence.
- **News pages:** `www.thesun.co.uk` runs by itself (teaser cards on the front page, the article on an article page).
  Every other news site or blog still only on click.
- **Tools page** in the popup: fact-check a link or a sentence, and check a picture for signs of AI (drop it in or
  choose a file). Settings moved behind a gear, with one language setting for the whole extension.

### New in v0.3

- **Contra as a buddy.** Four ways to show results: *Buddy* (a small companion that only speaks up when a technique is
  at or above your threshold, 50 % by default), *Focus* (a big side panel with everything about the post in view),
  *Top right* and *Under post* (the default since Contra).
- **Fact-check a claim** in ≤ 15 s: next to a check-worthy sentence, or mark any text on any page → right-click →
  *Check with Contra*. The answer says whether the **sources found** support it ("Supported" / "Not supported" /
  "Disputed" / "Not checkable"), with the links. Only sources returned by the web search are shown, never links the
  model wrote. Cloud mode only.
- **AI-media banner** on pictures and videos, never with a percentage: a platform label, a statement ("Stated as
  AI-made"), or an estimate. The estimate needs Cloud mode and the experimental "AI?" switch, and shows only when a
  second look agrees or a model reads a generator's mark in the picture; it can be wrong on real photos. Words read
  on an X page are worded as a statement, because it is not confirmed that they are X's own label. Platform labels on
  Instagram and TikTok were not confirmed on the live sites. Content credentials (C2PA) are planned, not built.
- **More places:** X, TikTok, **Reddit**, **Facebook** and **Instagram** (experimental, off by default), and **any
  news site or blog** via *Check this page* in the popup (only on click, no permanent access to every site; the one
  exception is `www.thesun.co.uk`, see above).
- **Topics dashboard:** what your feed served you over the last 3 / 6 / 12 months, by topic and platform, and how
  much of each topic used strong persuasion techniques.
- **Every browser:** Chrome, Edge, Brave, Arc, Opera, Vivaldi, Firefox 128+, Safari 17+ (`npm run build:all`, see
  [`docs/INSTALL.md`](docs/INSTALL.md)).
- **One key:** `OPENROUTER_API_KEY` or `OPENAI_API_KEY` in `.env` switches on every cloud feature.
- **Measured, not guessed:** an eval system with a labelled gold set, calibration metrics and research-dataset
  importers ([`eval/README.md`](eval/README.md)).

## How the analysis works

```
post text · hashtags · quoted post · captions            ┌─ whole post ──► 15 yes/no questions ─► probability per technique
text inside images  (vision model)               ──────► │
spoken words of the video (speech-to-text)               ├─ each sentence ► same questions ────► quote + plausibility check
                                                         └─ tone ─────────► humor? sarcasm? real group targeted?
                                                                    │
                        corrections (measured, see below) ◄─────────┘
                                                                    │
                     overall level · explanation · timeline · coverage  ──►  UI
```

1. **Scores come from [Jev](https://docs.typesafe.ai/concepts/system-one)** (TypeSafe), a decision model rather than a
   chatbot: it gets the post plus one yes/no question per technique, each with explicit criteria for what counts and
   what does not, and returns a calibrated probability. A score of 0.93 means "93 % likely that this technique is
   used", not "93 % dangerous".
2. **Every sentence is scored on its own, in parallel.** The best sentence becomes the evidence quote. A technique
   that no single sentence supports is pulled down, because on aggressive posts the model otherwise rates almost
   everything at 90 %.
3. **Corrections we added after testing on real posts:**
   pattern-defined signals (a number without a source, engagement bait, AI-sounding text) also need a hit from our
   local rule engine · humor without a real target dampens sincerity-dependent signals, humor aimed at a real group
   does not · quoted posts count less than the author's own words · posts with fewer than four real words get no
   verdict at all.
4. **Overall level.** Techniques are weighted by severity (dehumanizing language 1.0 … engagement bait 0.3; a
   political *topic* counts 0). Several techniques stack with diminishing returns.
5. **Quotes are always verbatim** from the post, the image or the transcript. The model never writes them.

If the cloud is unreachable, out of credit or slow, the same pipeline runs on the local engine
(several hundred weighted patterns in English and German). The feed never shows an error because an API is down.

### The 16 signals

| Group | Signals |
|---|---|
| Rhetoric | Fear framing · Anger framing · Us vs. them · Scapegoating · Urgency · Sensational language · Personal attack · Dehumanizing language |
| Credibility | Conspiracy framing · Unsupported factual claim · Engagement bait · Commercial persuasion |
| Political | Political persuasion · Political content (*a topic tag, never counted as a technique*) |
| Synthetic | Possible AI-generated text · Synthetic media signals |

Each signal is tied to published research (propaganda-technique taxonomies, virality and inoculation studies).
The one-line references are in [`contracts/signals.ts`](contracts/signals.ts) and appear in the panel when you tap a technique.

## How we tested it

Everything in `ai/` runs in Node without a browser, so it can be measured:

| What | Result |
|---|---|
| Regression cases (`npm run eval`, `npx tsx ai/dev/eval.ts --jev`) | 86/86 with the local engine (`npm run eval`, offline, run on 2026-12-09) · 20/20 with Jev at v0.3, not run again since. Includes cases that must **not** fire: neutral news, sourced statistics, "they" as a plain pronoun, a zoo talking about parasites, absurd jokes |
| 328 real public posts (news, partisan accounts, satire, memes, ads, recipes) | 57 % none · 28 % low · 11 % medium · 3 % high. Hits without an evidence quote: ~85 % → ~10 % after adding sentence-level scoring |
| Latency per post (Jev, median) | ~0.4 s text · +~1 s when a picture has to be read |
| Video | speech-to-text ~1.1 s per audio window (first window 4 s, then 8 s); measured in Node, end to end |
| Images | real X image URLs. The AI estimate was measured on 2026-12-09 on 50 AI-made pictures, 50 real photos and 20 unusual real photos from Wikimedia Commons (`eval/pictures/README.md`): the shipped two-look rule flagged 0 of 70 real photos and caught 0 of 50 AI-made pictures; the quick look alone caught 6 of 50. Not measured on X's own files |

The real-post sampler (`ai/dev/fetch-live.ts`) pulls public posts without login; the raw data is deliberately not in
this repository. Findings from those runs became regression cases in [`ai/dev/cases.ts`](ai/dev/cases.ts).

## Architecture

```
 x.com / tiktok.com (content script)            background service worker
┌───────────────────────────────┐             ┌──────────────────────────────┐
│ scraper/   page → FeedItem    │  FeedItem   │ ai/   FeedItem → Result      │
│            audio → AudioChunk ├────────────►│       audio   → transcript   │
│                               │             │                              │
│ ui/        Result → panel     │◄────────────┤                              │
└───────────────────────────────┘  Result     └──────────────────────────────┘
        ▲ wired together in extension/src/ (glue, deliberately thin)
        ▲ all shared types live in contracts/ (the only interface between the three parts)
```

Three people built the three parts in parallel. They only meet in `contracts/`:
`npm run check:boundaries` fails (locally and in CI) if one part imports from another directly.

| Folder | What is in it |
|---|---|
| [`scraper/`](scraper/) | X: DOM plus interception of X's own GraphQL responses (full text, media URLs). TikTok: item JSON and caption files. Video audio capture via `captureStream()`. Research notes in [`scraper/RESEARCH.md`](scraper/RESEARCH.md) |
| [`ai/`](ai/) | Jev client, local rule engine, sentence-level evidence, tone, vision, speech-to-text, live-video throttling, timeline, overall level. Dev harnesses in `ai/dev/` |
| [`ui/`](ui/) | Panel in a shadow DOM, popup, Feed Diet dashboard, themes, playground |
| [`contracts/`](contracts/) | `FeedItem`, `AnalysisResult`, the three module interfaces, signal definitions, fixtures |
| [`extension/`](extension/) | Manifest and the glue: content script and background worker |

## Run it

```bash
git clone https://github.com/Dietrx/Fedo && cd Fedo
npm install
npm run build            # → dist/
```

Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → select `dist/` → open x.com.
After every rebuild click ↻ on the extension **and reload the tab**.

Without configuration Contra runs fully local. For the cloud features copy `.env.example` to `.env`:

```bash
FEDO_ANALYZER=jev
JEV_API_URL=https://openrouter.ai/api/alpha/decisions        # Jev via the OpenRouter Decisions API
JEV_API_KEY=<your OpenRouter key>
STT_API_URL=https://openrouter.ai/api/v1/chat/completions    # speech-to-text and vision (multimodal model)
STT_API_KEY=<your OpenRouter key>
```

Rebuild, then choose **Analysis → Cloud** in the popup. Keys are compiled into `dist/`, so never share that folder;
`.env` and `dist/` are git-ignored.

| Command | Purpose |
|---|---|
| `npm run check` | type check + boundaries + regression cases + build (this is what CI runs) |
| `npm run dev:ui` | UI playground with synthetic posts on http://localhost:8000 |
| `npm run dev:ai` | run the fixture posts through the analyzer in Node (`-- --jev` for the real API) |
| `npx tsx ai/dev/run-stt.ts <wav> --jev` | video pipeline end to end: audio → transcript → scores → timeline |
| `npx tsx ai/dev/run-vision.ts <image or url>` | image pipeline end to end |
| `npm run test:scraper` · `node --import tsx --test ui/test/*.test.ts` | unit tests |

## Privacy

- **Local mode:** nothing leaves the browser.
- **Cloud mode:** post text goes to the decision model (Jev). Pictures of posts (the picture itself, fetched in your
  browser, not just its address) and short audio windows of the video you are watching go to a multimodal model. A
  fact-check sends the sentence to a model with web search. All of it goes to the one provider your key belongs to
  (OpenRouter or OpenAI). Nothing is stored by us; there is no server of ours.
- A muted video is not listened to: no audio of it is sent.
- Automatic picture checks are capped at 20 per minute and 600 per day. Beyond that nothing is sent and the picture
  stays "not checked".
- Speech-to-text for video audio is capped at 60 minutes of sound per local calendar day (and 180 s per video). Beyond
  that no audio is sent and the video says that the daily limit is reached. The count is kept in the browser
  (`chrome.storage.local`) and nowhere else; the popup shows it.
- New with Contra, Cloud mode only: up to two more (smaller) pictures of a multi-photo post are sent to the picture
  model; with the experimental "AI?" switch on, a flagged photo is sent once more for a second look, as a copy of up
  to 1024 px (on an OpenAI endpoint to a second, stronger model of the same provider; unmeasured so far). Nothing else
  new leaves the browser: marks in the text, the scam-link and mass-production rules, the picture counter and the
  memory of posts already analysed work locally. The count of repeated texts keeps only salted hashes, in session
  storage, and is gone when the browser closes.
- The Feed Diet statistics live in `chrome.storage.local` and can be exported as JSON from the dashboard.
- The dashboard's record of the advertising you were shown stays in the browser's local storage
  (`chrome.storage.local`), holds at most 300 entries and is removed when you clear the log ("Reset" in the dashboard).
- The extension runs by itself only on the sites listed in its manifest (X, TikTok, Reddit, Facebook, Instagram,
  `www.thesun.co.uk`); any other page only after you click.

## Honest limits

- Videos: we analyse the **speech** and one still frame (the poster). The moving picture itself is not watched.
- "Synthetic media signals" means a model noticed typical generator artefacts in a compressed image. It is an
  estimate, shown without a percentage or a bar (in the overlay and in the dashboard) and only listed when the model
  saw possible signs, because its false-alarm rate was never measured: it can be wrong on real photos, and a
  well-made fake will pass. This is not deepfake forensics.
- Jev is trained mainly on English; German works but is weaker. The local fallback engine cannot read tone or irony.
- Thresholds and corrections are calibrated on a few hundred posts, not tens of thousands. That is why the wording is
  "shows patterns of", never "is manipulation".
- X is the primary platform. TikTok support is experimental. Logged-out X pages use different markup and are read
  through a fallback (about five posts, then X shows its login wall).
- The covers for scam links and mass-produced posts follow rules on the wording and the link. How often they cover a
  harmless post on a real feed is not measured yet.
- Speech-to-text has a daily cap: 60 minutes of video sound per local calendar day, counted in the browser (the popup
  shows "Video speech heard today"). Per video the cap is still 180 s. The count is the audio that was sent, and a
  listening session is sometimes sent a second time in one piece to repair words lost at the cuts, so 60 minutes of
  count can be less than 60 minutes of video. When the cap is reached, videos say so and are not listened to until
  the next day; what was heard before stays. A tab that stays open over midnight needs a reload: a video that played
  to its end (or past its 180 s) while the cap was reached is not listened to again in that tab and can keep the note.

### Measurements on the v0.3 gold set (`eval/gold/core.jsonl`, 128 synthetic posts DE/EN)

Split into a *dev* half (odd ids, used for tuning) and a *holdout* half (even ids, only for measuring), so the numbers
show how well a change generalises. Small sets (2–8 positives per signal): treat as a direction, not a benchmark.

| What | dev | holdout |
|---|---|---|
| Local engine, macro-F1 at 0.5 (before → after v0.3 lexicon work) | 0.45 → 0.89 | 0.34 → 0.36 |
| Offline topic word list, macro-F1 (before → after) | 0.22 → 0.92 | 0.16 → 0.29 |
| Jev (Cloud) on the same set | needs a key: `npm run eval:text -- --analyzer=jev` | |

Lesson: tuning word lists on a few dozen examples barely generalises. The real levers are more labelled data
(SemEval importers are included) and the Cloud models. In Cloud mode Jev now also answers the topic questions.

## How we built it

A hackathon project by Felix Dietrich, Franz Kushnarev and Noah Heinz. Each of us owned one part and paired with an
AI coding assistant; the contract-first layout and the boundary check are what made parallel work possible without
stepping on each other. [`START_HERE.md`](START_HERE.md) is the onboarding we gave to every developer and assistant,
[`UPDATE.md`](UPDATE.md) is the running team log, [`DEMO.md`](DEMO.md) the demo run-of-show.
[`docs/AENDERUNGEN-CONTRA.md`](docs/AENDERUNGEN-CONTRA.md) (German) lists every change since the last commit, its switches, and what to check first when something breaks.
