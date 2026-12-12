# Live video: how fast and how exact the spoken text arrives (measured 2026-12-06)

Question: does reading text shown in the picture ("screen text", `scraper/video-text-frames.ts`) slow the live
path down, and is the live path as fast and exact as it can be with one request per piece of audio?

Short answer: the picture path does not touch the audio path. The audio path itself got faster and more exact for
videos with a clear voice. Videos with music under the voice are unchanged.

## How it was measured

Built extension (`dist/`) in Playwright Chromium, a Reddit-shaped page served locally, real OpenAI API
(`gpt-transcribe`, Decisions `gpt-6-luna`, vision `gpt-6-luna`). Harness: `private/e2e/run.mjs` (git-ignored),
compared with `private/e2e/compare.mjs`.

- `clip.webm`: 19.3 s, synthetic voice (`say`), 50 words, six sentences.
- `clip-music.webm`: the same voice with a synthetic music bed about 8 dB below it.
- "Words right" = words of the script found in what the speech model returned, of 50.
- "Wait" = from the moment a piece of audio starts being spoken until its text is back.

Limits of this measurement: one synthetic English voice, one synthetic music bed, 2 to 7 runs per setting. Real
speakers and real music were not measured with a known script. The speech model itself varies from run to run by
about two words on identical audio.

## What changed

1. **Pieces end in a pause** (`scraper/audio-level.ts`, `cutInPause` in `scraper/video.ts`). A level meter listens
   to the captured audio (never routed to the speakers). Once a piece is 2.5 s long it ends at the first pause of
   about 150 ms or more. Without a pause the old fixed lengths apply (4 s for the first piece, then 8 s).
2. **Each piece is sent with the words said before it** (`prompt` field, `ai/stt.ts`).
3. **The language of a video is pinned** once two pieces were reported in the same language (`language` field).
   Before, a short English piece was sometimes reported as German and written down half in German
   ("Share this video right now, bevor es zu spät ist"), in 2 of 6 runs. After: no such sentence in about 20 runs
   on the clean clip. A single word cut off at the edge of a piece can still come back garbled ("gets deleted" →
   "Gets Delität", once), so the pin lowers the risk and does not remove it.
4. **A video heard to its end is not listened to again** when the feed loops it. On tiktok.com the second round
   returned empty recordings and an error line per piece; in a browser where it does return audio, every round
   would have been transcribed and paid for again.

## Numbers

Clean voice (`clip.webm`), three runs per setting, all with changes 2 and 3:

| Pieces end… | Words right of 50 | Longest wait per run | Pieces |
|---|---|---|---|
| at fixed lengths (4 s, 8 s) | 46 · 46 · 46 | 9.5 · 9.0 · 9.3 s | 3 |
| in a pause of ≥ ~250 ms (3 polls) | 44 · 48 · 46 | 7.6 · 8.3 · 7.6 s | 4–5 |
| in a pause of ≥ ~150 ms (2 polls), **chosen** | 48 · 48 · 48 | 5.4 · 5.2 · 5.2 s | 6, one per sentence |

Eight more runs of the chosen setting on later builds: 47 · 48 · 48 · 48 · 48 · 47 · 46 · 48, longest wait
5.0–6.3 s.
The first text is back 3.6–4.0 s after the video starts (fixed lengths: 4.6–4.8 s).

The two words that stay wrong in nearly every run ("Hi everyone" → "Hi Eva Jone", "They are" → "De are") are at
the start of a piece and come back the same way with fixed lengths. They are the synthetic voice, not the cut.

Music under the voice (`clip-music.webm`):

| Setting | Words right of 50 | Longest wait |
|---|---|---|
| chosen setting (no pause is found, so fixed lengths apply) | 44 · 44 · 44 | 9.0 · 9.1 · 10.3 s |
| tried and dropped: end a piece of ≥ 6 s in the next dip between two words | 44 · 42 · 43 | 8.7 · 7.5 · 7.4 s |

The dropped variant brought the text about 2 s sooner but the word after the cut was misheard more often
("before it | gets deleted" → "Gibt dielichkeit"). Accuracy comes first, so only real pauses end a piece.

Time per request in the final build (medians of three runs): speech to text 0.58–0.75 s, one technique decision
0.37–0.40 s, reading one frame 0.87–1.1 s. Frame reads run beside the audio requests, not in front of them: with
and without screen text the speech and decision times are the same within run-to-run noise.

## Still open

- **Music under the voice** is the normal case for reels and gains nothing from the pause cutting: an energy threshold
  cannot tell a pause from a music bed. What was measured afterwards (2026-12-06/07, same clips, real API):
  - The words are lost at the cuts, not by the model: the WHOLE music clip in one upload to the same `gpt-transcribe`
    gave 47 of 50 (3 runs, answer after 1.6-3.7 s) against 44 in 8 s pieces; German with music 46 of 46.
    A final pass over the whole audio is therefore built (2026-12-07): when a listening session is over, its audio
    is uploaded once more in one piece and that text replaces the text of the pieces (`scraper/video.ts` →
    `AudioChunk.whole` → `ai/stt.ts` → `extension/src/whole-audio.ts`). It runs only when at least two pieces were
    sent and at least one of them was cut by the timer, so those sessions are uploaded twice. Not for sessions
    longer than 90 s of sound (the answer must be back within 28 s; nothing longer than 19 s was measured), mostly
    silent sessions, or videos with platform captions. Measured in the browser harness on 2026-12-07 (real API, `clip-music.webm`, 3 runs): the pieces gave 41 · 45 · 45 of 50, the
    one upload at the end 48 · 48 · 46, and the last scoring request held exactly that text once (no line twice). The answer came
    1.4-1.8 s after the video ended. Clean voice (`clip.webm`, 2 runs): every piece ended in a pause, so no second upload, 47 · 48
    as before. Pause after 7 s in mid-word and play again: 45 (music, two sessions, each sent whole) and 46 (clean, no second
    upload); the word cut by the pause itself stays lost.
    Longer sessions (62 s of distinct sentences, synthetic voice, with and without a music bed, 1 run each): pieces 192 and
    193 of 194, whole 194 of 194 both times, answer after 5.2-5.4 s (the deadline is 28 s). A 77 s clip that repeats the same
    six sentences four times: the whole text left one round out (147 of 200, pieces 177). The word-count guard was
    therefore raised from 60 % to 85 % (`WHOLE_MIN_WORD_SHARE`): a whole text that is clearly shorter than the pieces is
    dropped and the pieces stay. On tiktok.com (1 video, logged out) the whole audio was produced (51 s) and not uploaded
    because the video has platform captions, as designed. Not measured: real speakers, sessions between 62 and 90 s,
    Firefox, a real site without captions.
  - Streaming (`gpt-live-transcribe` over the realtime socket, one uncommitted turn per video): 47-49 of 50 with music,
    text about 1 s after the word, $0.017 per minute instead of $0.0045. The provider does NOT detect speech pauses for
    this model (an earlier version of this report said it would); the text simply arrives word by word. Commits inside a
    video and streams that start in mid-speech garble the text.
    The parts for it exist and are tested (`ai/stt-live.ts`, `ai/stream-text.ts`, `ai/seam.ts`, `scraper/audio-pcm.ts`,
    `extension/src/stream-client.ts`) but are NOT connected in `content.ts` / `background.ts`: parked on 2026-12-07 as
    too complicated for the product. Nothing of it runs in a build.
- **Videos shorter than about 4 s** that loop: the jump back is only recognised in a piece that started after 0 s.
- **Still pictures on tiktok.com**: the vision model is given the cover URL and TikTok's CDN refuses the download
  (HTTP 403, "Error while downloading file"). Frames taken from the playing video are sent as data and work.
- Not measured: German speech in the browser harness (the `npm run doctor` self-test transcribes a German sentence
  correctly), real speakers with a known script, Firefox and Safari (the level meter is Chromium only; both keep the
  fixed lengths).
