# Picture measurement, 2026-12-09

Question: can OpenAI models tell an AI-made picture from a real photo by looking at it, well enough to show an
"AI?" estimate badge by default?

**Answer: no.** The badge stays off (`ESTIMATE_BADGE_DEFAULT = false` in `contracts/types.ts`).

## Files

| File | What it is |
|---|---|
| `set-2026-12-09.jsonl` | The 120 pictures: `id`, `url` (Wikimedia Commons 500 px rendition), `expected`, `group`, `source`, `license`. No picture is stored here, only its address. |
| `answers-2026-12-09.jsonl` | Every raw model answer (485 lines; 5 are failed requests that were asked again). One line per request: run, look, id, model, ms, raw, token usage. No key, no picture. |
| `report-2026-12-09.txt` | The runner's report, computed from the two files above. |

Reproduce the report without sending anything (free):

```sh
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --runs A,B,C,T --offline
```

## How "AI" and "real" were decided

By where the picture comes from, never by how it looks and never by a model's or the author's judgement.

- **AI (50):** files in Commons categories for one named generator (Stable Diffusion 19, Midjourney 13, Gemini 7,
  Grok 4, ChatGPT / GPT Image 4, Leonardo 1, two from a subcategory of generated decor). Real photos that were only
  retouched with a generator were removed by hand (ten rows from "Google Gemini retouched pictures").
- **Real (50):** Commons "Quality images" of people, uploaded **and** taken before 2022, i.e. before photo-realistic
  generators were in public use.
- **Hard real (20):** real photos that look unusual: tone-mapped HDR, motion blur, multiple exposure, night, bokeh.
  They test whether a model mistakes an odd real photo for a generated one.

## Result

Models: `gpt-6-luna` (feed look, strict look) and `gpt-6.1-terra` (confirm look). 480 answers, about 0.38 $ at list prices.

| Rule | AI pictures flagged | Real photos flagged | Hard real flagged |
|---|---|---|---|
| A: feed look as shipped | 6 of 50 | 0 of 50 | 1 of 20 |
| B: strict look | 7 of 50 | 4 of 50 | 2 of 20 |
| C: confirm look, same model | 7 of 50 | 0 of 50 | 1 of 20 |
| T: confirm look, stronger model | 0 of 50 | 0 of 50 | 0 of 20 |
| **Shipped design (A, then T)** | **0 of 50** | **0 of 50** | **0 of 20** |

The stronger model answered "cannot tell" on 35 of the 50 AI pictures. The six pictures the feed look caught were
mostly 3D-style renders with obvious defects, not photo-like pictures. The stop rule asked for at least 15 of 50.

## What this does not show

- Commons categories are what uploaders claim.
- Commons files are not X's files (size, compression, crops, screenshots differ).
- Only 15 of the 50 AI pictures look like a photo to the model; the rest are illustrations and renders. ChatGPT
  pictures are few.
- 0 of 50 still allows a true rate of up to about 7 %.
- Both looks are models of one provider, so "both agree" is weaker than two independent tools.
- The generator-mark reading ("AI · mark") was not tested: the set has no picture with a visible mark.

## What follows

Looking at a picture is not a reliable way to recognise AI with these models. The paths that work stay the ones that
read a statement: the platform's own label, a Community Note, the author's or caption's words, a visible generator
mark. A dedicated detector (not an OpenAI model) was not measured.

## Reader-started check

The badge above stays off. What ships instead is a check the reader starts on ONE picture ("Check for AI",
`ai/picture-answer.ts`). Two looks on the fast model at the same time: the describing look (the feed instruction plus
two description rules) and the confirm instruction. Three outcomes, never "real":

- **yes**: something someone can point at: the platform's label, a statement in the post, the file's own origin data,
  or a generator's mark that BOTH looks read.
- **probably**: the confirm look named a located flaw after its kind gate (`pictureEstimate`), or the describing look
  named a flaw on a photo, or exactly one look read a generator's mark.
- **cannot tell**: a look looked and nothing counted. This does not mean the picture is real.

The same rule on the stored answers (run A as the describing look, run C as the confirm look; pinned in
`ai/test/picture-answer.test.ts`):

| Pictures | Yes | Probably | Cannot tell |
|---|---|---|---|
| AI (50) | 3 | 5 | 42 |
| Real, ordinary (50) | 0 | 0 | 50 |
| Real, unusual (20) | 0 | 1 | 19 |

- The describing look counts on photos only. That restriction was chosen after seeing the data; it changes no count
  in this set. What it names on a drawing or 3D render is shown to the reader, never counted.
- No human-made drawing or render is in the set (the confirm look calls all 70 real rows a photo, the feed look 69 of
  them and one "other"): how often a look flags one was never measured.
- Correction to the report: "Grok" was read on 3 AI rows (ai-1179d29678, ai-28d6d67884, ai-d5fe7012e9) by every fast
  look (runs A, B and C; run T too), and no mark was read on any of the 70 real rows. The report's "read on 0 of 0"
  counts the group "ai-marked" only, which this set does not have. Nobody checked by eye that the three marks are in
  the pictures.
- The describing look that ships has two description rules run A did not have, and German answers were never measured.

### Run P: the candidate

Run P asks the inventory instruction (`inventoryPrompt` in `ai/vision.ts`) on the vision model with reasoning effort
"low" (OpenAI only). It is scored with the confirm look's own gate and counts only answers that took at most 7,000 ms.
It is compared with ONE number: the shipped looks name a flaw that counts on 7 of 50 AI pictures (`DLOOKS_AI` in
`ai/dev/measure-pictures.ts`; the report prints the count from the data next to it).

Plan and estimated price, nothing sent (120 requests, about 0.14 $ at most, an estimate):

```sh
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --runs P
```

The paid run (orchestrator only) adds `--max-usd 0.30 --yes`; its answers are appended to the same answers file (the
line count under "Files" is from before run P). The report, free, afterwards:

```sh
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --runs A,B,C,T,P --offline
```

Its candidate block ends with one line `CANDIDATE: keep | replace-confirm | add-third` and what to change by hand
(`HAND_LOOKS` and `MEASURED` in `ai/picture-answer.ts`, the pin test's literals, `PICTURE_TEST` in
`contracts/fixtures.ts`). Nothing changes by itself.

**Result (run on 2026-12-09, 120 answers, the answers file now has 605 lines; report in
`report-2026-12-09-with-P.txt`):** run P flagged 0 of 50 AI pictures, 0 of 50 ordinary real photos and 0 of 20 unusual
real photos; 4 of 120 answers were late or failed; it named flaws on 2 AI drawings or renders, which never count.
Median 3.7 s, mean 1,008 tokens in and 333 out per picture (about 0.03 $ for the run at list prices). The shipped looks
stay at 7 of 50. `CANDIDATE: keep`: `HAND_LOOKS` stays `["hand", "confirm"]`, nothing was changed. The slower, more
careful instruction found LESS than the two fast looks, so "look harder" is not the way to a higher catch rate with
this model.

## 2026-12-10: run H, intervals, video clips

### Run H: the reader-started check as it ships

The table "Reader-started check" above is a stand-in: run A (the feed instruction, without the two description rules of
the describing look) as the describing look and run C as the confirm look, in English only. Run H asks what ships: every
look of `HAND_LOOKS` (`"hand"` = `handPrompt`, `"confirm"` = `confirmPrompt`) on the vision model, both at once, through
`rawLook(api, look, picture, lang, { timeoutMs })` as `createPictureAnswerer` sends them (a test compares the request
bodies of the runner and of the engine). The time limit is the reader's countdown less its margin (9,600 ms); a look that
is not back in time is no answer, as in the product. The runner loads the picture itself, as in runs A and C. Every
answer is stored raw, one line per request, with its language (`lang`), so `--offline` recomputes the report for free.
`--lang en|de` (default en): answers in different languages are never mixed; the report names the lines of the other
language and counts them nowhere.

Scored with `settle([], answers)`, per group (ai, ai-marked, real, hard-real, x-real, those present): yes, probably,
cannot tell, and "no answer" when no look answered. Next to each group the stand-in (runs A and C) stays.

- **caught** = yes or probably on AI rows; a row without an answer counts as not caught (the reader got nothing).
- **false alarm** = yes or probably on real rows that got an answer, all real groups together and each one apart; a row
  nobody answered is neither a false alarm nor a clean row.
- Rows not asked in this language, and rows whose picture could not be loaded, are not counted (the block says how many).
- Every "k of n" of the block carries its 95 % Wilson interval (`wilson(k, n, z = 1.96)`). Also median and p90 latency per
  look, the tokens the provider counted and the estimated price.

### The wording gate

`WORDING_GATE = { minAi: 100, minReal: 100, minPlatformReal: 30, catchLow: 0.5, falseAlarmHigh: 0.05 }` and
`wordingGate(counts)` in `ai/dev/measure-pictures.ts`. The block of run H ends with ONE line:

- `WORDING: may change (the owner decides)` only when at least 100 AI rows were measured, at least 100 real rows got an
  answer, at least 30 of them of group `x-real` (a real photo as the platform serves it), the LOWER end of the catch
  interval is at least 50 % and the UPPER end of the false-alarm interval is at most 5 %;
- `WORDING: keep (…)` otherwise, with every condition that failed in plain words.

Nothing in the product reads this line. The set of 2026-12-09 cannot pass it (50 AI rows, 70 real rows, no `x-real` row):
run H on it can only say `keep`.

### Run V: video clips by their still frames

A row may carry `frames` (2 to 4 https addresses of still frames of ONE clip) instead of `url`, with group `ai-video` or
`real-video`. Run V asks every frame of every clip row with the looks of run H (same storage, plus the frame's index
`frame`). A clip's outcome by two rules, side by side, so the rule can be chosen with data:

- **V1**: the strongest frame (yes > probably > cannot tell).
- **V2**: "probably" needs at least two frames with yes or probably; "yes" needs a generator's mark both looks read in
  one frame (as `settle` gives it).

Per group with intervals, caught and false alarm as in run H, and how many frames could not be loaded. No wording gate.

### Commands

Plans and prices, nothing sent (free):

```sh
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --runs H
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --runs H --lang de
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-video-2026-12-10.jsonl --answers eval/pictures/answers-video-2026-12-10.jsonl --runs V
```

The plans say: run H 240 requests (120 pictures × 2 looks), about 0.06 $ per language; run V 312 requests (39 clips × 4
frames × 2 looks), about 0.08 $. Estimates from list prices, no invoice seen. The paid runs, **architect only**:

```sh
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --runs H --max-usd 0.10 --yes
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --runs H --lang de --max-usd 0.10 --yes
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-video-2026-12-10.jsonl --answers eval/pictures/answers-video-2026-12-10.jsonl --runs V --max-usd 0.12 --yes
```

They use the picture endpoint a build would use (`.env`, as for the other runs); the report names the model that answered.
The answers of run H go into the same answers file as runs A and C, so the stand-in sits next to it in one report (the
pin test of the old report leaves run H out). The report, free, afterwards:

```sh
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --offline
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-2026-12-09.jsonl --answers eval/pictures/answers-2026-12-09.jsonl --offline --lang de
npx tsx ai/dev/measure-pictures.ts --set eval/pictures/set-video-2026-12-10.jsonl --answers eval/pictures/answers-video-2026-12-10.jsonl --offline
```

### The video set `set-video-2026-12-10.jsonl`

39 clip rows, 20 AI and 19 real (40 were listed; the architect removed one real row, `real-video-00edf452e1`, before
any request, because its title names an adult-industry trade fair), each with four frame addresses at 1, 3, 5 and 8 s (the moments the product samples a
playing video at), built on 2026-12-10 with `ai/dev/list-commons.ts --videos` (about 140 requests to Commons in all,
listings, checks and spot-checks together). Labelled ONLY by where a clip comes from; nobody watched the clips.

- **AI (20 of 20 wanted):** every subcategory of `Category:AI-generated videos` that names a video generator, chosen by name
  before any clip was seen: Videos by Sora (with its subcategory "First videos by Sora"), Videos by Veo (text-to-video
  model), Videos by Hailuo AI, Videos by Seedance, Videos by Dream Machine (text-to-video model), Videos by Meta AI,
  Videos by Amazon Nova, Videos by CogVideo, VideoPoet. Left out by name: Videos by Stable Diffusion and Videos by Disco
  Diffusion (picture generators), Videos by Claude (a language model), Deep Nostalgia (moves old photos), Videos by
  unidentified AI software (no named generator), and the topical subcategories. 44 files were listed, 24 were shorter than
  10 s, so exactly 20 remained and all are in the set: Sora 14 (10 from "First videos by Sora"), Veo 2, Seedance 2,
  Dream Machine 1, Amazon Nova 1; uploaded 2024-02-16 to 2026-10-24, 10 to 99 s long.

  ```sh
  npx tsx ai/dev/list-commons.ts --videos --category "Videos by Sora" --category "Videos by Veo (text-to-video model)" --category "Videos by Hailuo AI" --category "Videos by Seedance" --category "Videos by Dream Machine (text-to-video model)" --category "Videos by Meta AI" --category "Videos by Amazon Nova" --category "Videos by CogVideo" --category "VideoPoet" --group ai-video --limit 20 --max-requests 40
  ```

- **Real (20):** `Category:Videos of people` and its 36 direct subcategories, uploaded before 2022-01-01, listed
  completely (62 requests, 1,374 files, 771 kept: 490 uploaded too late, 61 shorter than 10 s, 12 too narrow, 9 without a
  length, 7 not a video); the first 20 in the order of the title's hash. Interview videos 6, Videos of men 5, Videos of
  speeches 3, Videos of dance 2, and one each from Videos of women, of children, of facial expressions and the category
  itself; uploaded 2005 to 2021, 13.8 to 854 s long.

  ```sh
  npx tsx ai/dev/list-commons.ts --videos --category "Videos of people" --group real-video --uploaded-before 2022-01-01 --limit 20 --max-requests 70
  ```

Every `source` (category, upload date, length, file name) and `license` is what the Commons API answered. The frames of
the first 3 rows of each group were loaded once (24 addresses: all 200 `image/jpeg`, four different pictures per clip);
how Commons serves a frame at a time offset is written in the header of `ai/dev/list-commons.ts`. upload.wikimedia.org
answers 429 when frames are asked for quickly: the runner keeps the server's wait and leaves 4 s between new frames, so
run V takes some minutes. Frames that still could not be loaded are counted as such; the same command with `--yes`
asks only for what has no answer yet.

What this set cannot show:

- Commons is not what a platform serves: no platform re-encoding, no overlays, no crops, other sizes. 36 clips have 500 px
  frames; 2 real clips have 330 px and 2 have 250 px frames (Commons serves its next smaller standard width for narrow
  clips), where the product reads frames of up to 512 px.
- Categories are what uploaders claim, on both sides. Some AI clips are, by their titles, edited films or advertisements,
  and some real clips are old or small; in a long clip the frames at 1 to 8 s may show a title card rather than the scene.
- Frames from Commons thumbnails are not frames grabbed from a playing video: Commons renders one still per `seek`, the
  product draws the playing video onto a canvas at those moments.
- 20 clips per group: an interval of 0 of 20 still reaches about 16 %. 14 of the 20 AI clips are Sora clips, many of
  them the well-known demonstration clips of February 2024, which a model may have seen.

**RESULT (2026-12-10, measured by the architect):**

- Run H, English: caught 6 of 49 AI rows (95 % interval 5.7 % to 24.2 %; yes 3, probably 3), false alarm 1 of 70 real
  rows (0.3 % to 7.7 %; real 0 of 50, hard-real 1 of 20). 238 requests (2 picture loads failed), about 0.06 $.
- Run H, German: caught 5 of 50 (4.3 % to 21.4 %; yes 2, probably 3), false alarm 3 of 70 (1.5 % to 11.9 %; real 1 of 50,
  hard-real 2 of 20). 240 requests, about 0.06 $. English and German do not differ beyond their intervals.
- Both end with `WORDING: keep` (too few rows, no `x-real` row, catch interval far below 50 %, false-alarm interval above 5 %).
- Run V, 39 clips (one real row removed before any request, see above), all 156 frames answered after a second pass
  (the first pass could not load 25 frames from upload.wikimedia.org): rule V1 caught 6 of 20 AI clips (14.5 % to 51.9 %),
  rule V2 2 of 20 (2.8 % to 30.1 %); false alarm 0 of 19 real clips under both rules (0 % to 16.8 %). 312 requests in all,
  about 0.08 $. "Yes" came once (both looks read "Veo" in one frame); one look alone read "Sora 2" in another AI clip.
  On two REAL clips the looks read broadcaster logos ("VOA", "ITU", "WTDC-14") as a mark; none is a generator name, so no
  outcome changed, but any rule built on marks must keep the fixed list of generator names.
- Costs are estimates from list prices; no invoice was seen.
