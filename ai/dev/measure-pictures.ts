/**
 * Contra round 2: THE PICTURE MEASUREMENT. Decides with numbers whether the estimate badge ("AI?") may ever be on by default
 * (`ESTIMATE_BADGE_DEFAULT` in contracts/types.ts, today `false`) and whether the "AI · mark" badge may leave the reader's
 * experimental switch. Run by the orchestrator only. It costs money without `--offline`.
 *
 *   npx tsx ai/dev/measure-pictures.ts --set first.jsonl                       prints the plan and the estimated cost, sends nothing
 *   npx tsx ai/dev/measure-pictures.ts --set first.jsonl --runs A,B,C,T,G --yes    sends the requests, appends every raw answer
 *   npx tsx ai/dev/measure-pictures.ts --set first.jsonl --second second.jsonl --yes     the second set; answers already in the file are not asked again
 *   npx tsx ai/dev/measure-pictures.ts --set first.jsonl --offline --answers a.jsonl     no request at all: computes from stored answers
 *   npx tsx ai/dev/measure-pictures.ts --set first.jsonl --runs H --lang de              run H (the check as it ships) in German: the plan
 *   npx tsx ai/dev/measure-pictures.ts --set clips.jsonl --runs V                         run V (clips by their frames): the plan
 *
 * THE PICTURE LIST is supplied by the orchestrator, one JSON object per line. This runner never builds it from the network:
 *   {"id":"c-001","url":"https://upload.wikimedia.org/…/500px-….jpg","expected":"real","group":"real","source":"Commons, uploaded 2019","license":"CC BY-SA 4.0"}
 *     id        unique over both files
 *     url       https address of the picture (Wikimedia Commons 500 px renditions, as ai/dev/list-commons.ts prints them: asking Commons
 *               for width 512 returns a 960 px file; X-served pictures `…?format=jpg&name=small`)
 *     expected  "ai" | "real"
 *     group     "real" (the 50 screen photos) | "hard-real" (retouched, HDR, heavy JPEG …) | "ai" | "ai-marked" (a visible generator mark) |
 *               "x-real" (a real photo as X serves it)
 *     source, license   where the label comes from; kept for the record, never sent
 *   A VIDEO CLIP row (2026-12-10, additive) carries `frames` instead of relying on `url`:
 *   {"id":"ai-video-…","frames":["https://upload.wikimedia.org/…/500px-seek%3D1-….webm.jpg", …],"expected":"ai","group":"ai-video","source":"…","license":"…"}
 *     frames    2 to 4 https addresses of still frames of ONE clip, in playback order (ai/dev/list-commons.ts --videos prints them)
 *     group     "ai-video" | "real-video"; only run V asks clip rows, and run V asks nothing else
 *
 * RUNS (each answer is stored raw, so a later rule, or a run left out of this round, can be scored or added without paying twice):
 *   A  the feed instruction as shipped (`prompt` in ai/vision.ts), one picture per request; flagged = synthetic >= 0.5. Also returns mark and kind.
 *   B  the strict single-picture instruction (`picturePrompt`); flagged = verdict "signs" after the kind gate (`pictureEstimate`).
 *   C  the confirm instruction (`confirmPrompt`) on the vision model: would the cheap model asked twice do?
 *   T  the confirm instruction on the confirm model (`--confirm-model`, default `OPENAI_CONFIRM_MODEL`): the design. OpenAI only:
 *      the run refuses to start unless the endpoint host is api.openai.com.
 *   G  the feed and the strict instruction again on the rows of group "x-real", BY ADDRESS: the provider loads X's own file, as the feed look does in production.
 *   P  the inventory instruction (`inventoryPrompt`) on the vision model with reasoning_effort low; flagged = `pictureEstimate` says signs (the confirm look's own gate) AND the answer took at most 7,000 ms. OpenAI only.
 *   H  THE READER-STARTED CHECK AS IT SHIPS ("Check for AI", ai/picture-answer.ts): every look of `HAND_LOOKS` on the vision model,
 *      sent in parallel through `rawLook(api, look, picture, lang, { timeoutMs })` as `createPictureAnswerer` sends them, with the
 *      reader's countdown as the time limit (`HAND_DEADLINE_MS` less 400 ms of margin); a look that is not back in time is no answer.
 *      Scored with `settle([], answers)`: yes / probably / cannot tell, or "no answer" when no look answered. `--lang en|de` (default
 *      en): the language goes into every stored line, and answers in different languages are never mixed.
 *   V  VIDEO CLIPS BY THEIR STILL FRAMES: on every frame of a clip row the looks of run H (same storage, plus the frame's index).
 *      A clip's outcome by two rules side by side: V1 = its strongest frame (yes > probably > cannot tell); V2 = "probably" needs two
 *      frames with yes or probably, "yes" needs a generator's mark both looks read in one frame (as `settle` gives it).
 *   In runs A, B, C, T, P, H and V the runner loads the picture itself (into memory, base64, sent, discarded; generic User-Agent "picture-eval/1.0").
 *   Not in the round of 2026-12-09 (run P came after it, for the reader-started check): the detector run.
 *
 * HONEST NUMBERS: every "k of n" of the blocks of runs H and V carries its 95 % Wilson interval (`wilson`). The block of run H ends
 * with the wording gate (`WORDING_GATE`, `wordingGate`): one line `WORDING: keep (…)` or `WORDING: may change (the owner decides)`.
 * Nothing in the product changes by itself.
 *
 * PIPELINES, scored offline from the same stored answers (`--pipeline B|C|T`; default T when T answers exist, else B):
 *   B  what shipped before the confirm look: the feed look flags AND the strict look says "signs".
 *   T  the design: the feed look flags AND the picture is photo-like (`worthConfirm`) AND the confirm model says "signs".
 *   C  the same with the vision model as the second look.
 *   The stop rule is applied to the chosen pipeline; the report prints one comparison line for every second look that has answers.
 *
 * WHAT IS WRITTEN: the answers file (one JSON line per request: run, look, id, model, ms, raw, and the tokens the provider counted;
 * runs H and V add `lang`, run V the frame's index `frame`; a picture that could not be loaded is a line with `error` "picture …") and, with `--json`, one JSON line
 * with the report. Nothing else. No picture is ever stored.
 *
 * KEYS: importing this file reads nothing and sends nothing. `main` asks `readEnv` in ONE place: after the plan was printed, only
 * with `--yes` and without `--offline`. A key is never printed, and never written to the answers file.
 * Every sum of money printed here is an ESTIMATE from list prices (OpenAI's pricing page, read 2026-12-09, with an ASSUMED
 * image-token rule); no invoice was seen. The report prints the tokens the provider counted, so the estimate can be checked.
 */
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PictureAnswer } from "@contracts";
import { readMark, worthConfirm } from "../media-check";
import { HAND_DEADLINE_MS, HAND_LOOKS, settle, type HandLook } from "../picture-answer";
import { jsonObjectIn, modelFor, OPENAI_CONFIRM_MODEL, providerOf, type TokenUsage } from "../provider";
import { DEFAULT_MODEL, perImageVerdicts, pictureEstimate, rawLook, type Api, type ModelAnswer } from "../vision";

// ── the set ────────────────────────────────────────────────────────────────────────────────────────────────────

export type Group = "real" | "hard-real" | "ai" | "ai-marked" | "x-real" | "ai-video" | "real-video";
export type RunName = "A" | "B" | "C" | "T" | "G" | "P" | "H" | "V";
/** Which instruction a request uses. A = feed, B = strict, C and T = confirm, G = feed and strict, P = inventory (the candidate, not shipped), H and V = the looks of `HAND_LOOKS` ("hand", "confirm"). */
export type Look = "feed" | "strict" | "confirm" | "inventory" | "hand";
/** The run whose answers are the SECOND look of a pipeline (the first is always run A, the feed look). */
export type SecondLook = "B" | "C" | "T";
/** The language of runs H and V (the reader's language: the describing look writes its reasons and description in it). */
export type Lang = "en" | "de";

export interface Row {
  id: string;
  /** a picture row's address. A clip row may leave it out: run V asks its `frames`. */
  url?: string;
  /** a clip row: 2 to 4 https addresses of still frames of ONE clip, in playback order */
  frames?: string[];
  expected: "ai" | "real";
  group: Group;
  source?: string;
  license?: string;
}

const GROUPS: readonly Group[] = ["real", "hard-real", "ai", "ai-marked", "x-real", "ai-video", "real-video"];
const CLIP_GROUPS: readonly Group[] = ["ai-video", "real-video"];
const REAL_GROUPS: readonly Group[] = ["real", "hard-real", "x-real", "real-video"];
const RUNS: readonly RunName[] = ["A", "B", "C", "T", "G", "P", "H", "V"];
const LOOKS: readonly Look[] = ["feed", "strict", "confirm", "inventory", "hand"];
const LANGS: readonly Lang[] = ["en", "de"];
const SECOND_LOOKS: readonly SecondLook[] = ["B", "C", "T"];
/** Every run and look of the picture runs that can have answers, in report order. Runs H and V have blocks of their own. */
const RUN_LOOKS = [["A", "feed"], ["B", "strict"], ["C", "confirm"], ["T", "confirm"], ["G", "feed"], ["G", "strict"], ["P", "inventory"]] as const;
/** Runs H and V ask the looks of the reader-started check, the looks of one picture or frame in parallel. */
const isCheckRun = (run: RunName): run is "H" | "V" => run === "H" || run === "V";
/** The fewest and the most frames of one clip row. */
const MIN_FRAMES = 2;
const MAX_FRAMES = 4;

/** The rows of a `.jsonl` text. Throws with the line number on a row that cannot be used (nothing is guessed). */
export function parseRows(text: string): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  const https = (v: unknown): v is string => typeof v === "string" && /^https:\/\//.test(v);
  text.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    let raw: Partial<Row>;
    try {
      raw = JSON.parse(line) as Partial<Row>;
    } catch {
      throw new Error(`line ${i + 1}: not JSON`);
    }
    const bad = (what: string) => new Error(`line ${i + 1}: ${what}`);
    if (typeof raw.id !== "string" || !raw.id) throw bad("no id");
    if (seen.has(raw.id)) throw bad(`id ${raw.id} is used twice`);
    const clip = raw.frames !== undefined;
    if (clip) {
      const frames = raw.frames;
      if (!Array.isArray(frames) || frames.length < MIN_FRAMES || frames.length > MAX_FRAMES) throw bad(`frames must list ${MIN_FRAMES} to ${MAX_FRAMES} addresses`);
      if (!frames.every(https)) throw bad("every frame must be an https address");
      if (new Set(frames).size !== frames.length) throw bad("a frame address is listed twice");
      if (raw.url !== undefined && !https(raw.url)) throw bad("url must be an https address");
    } else if (!https(raw.url)) throw bad("url must be an https address");
    if (raw.expected !== "ai" && raw.expected !== "real") throw bad('expected must be "ai" or "real"');
    if (!GROUPS.includes(raw.group as Group)) throw bad(`group must be one of ${GROUPS.join(", ")}`);
    if ((raw.expected === "real") !== REAL_GROUPS.includes(raw.group as Group)) throw bad(`group ${raw.group} does not fit expected ${raw.expected}`);
    if (clip !== CLIP_GROUPS.includes(raw.group as Group)) throw bad(clip ? `a row with frames needs group ${CLIP_GROUPS.join(" or ")}` : `group ${raw.group} needs frames`);
    seen.add(raw.id);
    rows.push({ id: raw.id, ...(raw.url !== undefined ? { url: raw.url } : {}), ...(clip ? { frames: [...raw.frames!] } : {}), expected: raw.expected, group: raw.group as Group, source: raw.source, license: raw.license });
  });
  return rows;
}

// ── the plan and its price ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Estimated list price of ONE request, in US dollars, for the OpenAI models (vision model 0.10 $ in / 0.50 $ out, confirm
 * model 1 $ in / 5 $ out per 1M tokens; the image-token count is an assumption). Estimates: no invoice was seen.
 */
export const USD_PER_REQUEST: Record<Exclude<RunName, "H" | "V">, number> = {
  A: 0.0002,
  B: 0.0002,
  G: 0.0002,
  C: 0.0003,
  T: 0.0025,
  // about 1,250 tokens in, up to 2,100 out incl. thinking, on the vision model; an estimate
  P: 0.0012,
};

/**
 * Runs H and V, per look of `HAND_LOOKS`, on the vision model: the describing look is the feed instruction plus two rules (priced
 * as run A), the confirm look the confirm instruction (as run C), the inventory look as run P. Estimates from list prices; the
 * 2026-12-09 runs counted about 760 tokens in and 60 out (run A) and 980 in and 28 out (run C) per picture.
 */
export const USD_PER_LOOK: Record<HandLook, number> = { hand: 0.0002, confirm: 0.0003, inventory: 0.0012 };

/** The estimated list price of one request of `run` with `look`. */
export function usdOf(run: RunName, look: Look): number {
  if (isCheckRun(run)) return USD_PER_LOOK[look as HandLook] ?? 0;
  return USD_PER_REQUEST[run];
}

export interface Planned {
  run: RunName;
  look: Look;
  row: Row;
  /** the address the runner loads (by bytes) or sends (by address): the row's `url`, or for run V one of its `frames` */
  image: string;
  /** run V: the index of the frame in the row's `frames` */
  frame?: number;
  /** runs H and V: the language the looks are asked in */
  lang?: Lang;
  /** bytes = the runner loads the picture and sends it inline · address = the provider loads it */
  by: "bytes" | "address";
  usd: number;
}

/** The key of a request and of its answer line: run, look and id, plus the frame (run V) and the language (runs H and V). */
export const keyOf = (a: { run: string; look: string; id: string; frame?: number; lang?: string }) =>
  `${a.run}:${a.look}:${a.id}${typeof a.frame === "number" ? `#${a.frame}` : ""}${a.lang ? `@${a.lang}` : ""}`;

/**
 * Every request the runs need: A, B, C, T and P one per picture row (by bytes), G two per row of group "x-real", H one per look of
 * `HAND_LOOKS` per picture row, V one per look per frame of a clip row (by bytes). Clip rows are asked by run V only. Row order is kept.
 */
export function plan(rows: Row[], runs: RunName[], lang: Lang = "en"): Planned[] {
  const out: Planned[] = [];
  for (const run of RUNS) {
    if (!runs.includes(run)) continue;
    for (const row of rows) {
      if (run === "V") {
        (row.frames ?? []).forEach((image, frame) => {
          for (const look of HAND_LOOKS) out.push({ run, look, row, image, frame, lang, by: "bytes", usd: USD_PER_LOOK[look] });
        });
        continue;
      }
      if (row.frames || !row.url) continue;
      const image = row.url;
      if (run === "A") out.push({ run, look: "feed", row, image, by: "bytes", usd: USD_PER_REQUEST.A });
      else if (run === "B") out.push({ run, look: "strict", row, image, by: "bytes", usd: USD_PER_REQUEST.B });
      else if (run === "C" || run === "T") out.push({ run, look: "confirm", row, image, by: "bytes", usd: USD_PER_REQUEST[run] });
      else if (run === "P") out.push({ run, look: "inventory", row, image, by: "bytes", usd: USD_PER_REQUEST.P });
      else if (run === "H") for (const look of HAND_LOOKS) out.push({ run, look, row, image, lang, by: "bytes", usd: USD_PER_LOOK[look] });
      else if (row.group === "x-real") {
        out.push({ run, look: "feed", row, image, by: "address", usd: USD_PER_REQUEST.G });
        out.push({ run, look: "strict", row, image, by: "address", usd: USD_PER_REQUEST.G });
      }
    }
  }
  return out;
}

export function estimateUsd(planned: Pick<Planned, "usd">[]): number {
  return round4(planned.reduce((sum, p) => sum + p.usd, 0));
}

// ── numbers ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Wilson score interval of `k` of `n`, as fractions; `z` = 1.96 is the 95 % interval. 2 of 50 → 0.011 to 0.135.
 * No rows → nothing is known: 0 to 1.
 */
export function wilson(k: number, n: number, z = 1.96): { low: number; high: number } {
  if (!(n > 0)) return { low: 0, high: 1 };
  const p = k / n;
  const denominator = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denominator;
  // The ends are exact: none flagged → the interval starts at 0, all flagged → it ends at 1 (no rounding dust).
  return { low: k <= 0 ? 0 : Math.max(0, centre - half), high: k >= n ? 1 : Math.min(1, centre + half) };
}

/**
 * The wording gate of the reader-started check (run H). The words the reader sees ("probably", "cannot tell") may only be changed
 * when the measurement is large enough and clear enough; the owner decides even then. Nothing in the product reads this.
 *   minAi            AI rows measured (the n of "caught")
 *   minReal          real rows with an answer (the n of "false alarm"), all real groups together
 *   minPlatformReal  of them, rows of group "x-real" (a real photo as the platform serves it)
 *   catchLow         the LOWER end of the 95 % interval of "caught" must reach this
 *   falseAlarmHigh   the UPPER end of the 95 % interval of "false alarm" must stay at or below this
 */
export const WORDING_GATE = { minAi: 100, minReal: 100, minPlatformReal: 30, catchLow: 0.5, falseAlarmHigh: 0.05 } as const;

/** The counts the wording gate reads. */
export interface GateCounts {
  /** AI rows measured */
  ai: number;
  /** of them, yes or probably */
  caught: number;
  /** real rows with an answer (all real groups) */
  real: number;
  /** of them, yes or probably */
  falseAlarms: number;
  /** real rows of group "x-real" with an answer */
  platformReal: number;
}

/** "may-change" only when every condition of `WORDING_GATE` holds; otherwise "keep" with every condition that failed, in plain words. */
export function wordingGate(c: GateCounts): { verdict: "keep" | "may-change"; reasons: string[] } {
  const g = WORDING_GATE;
  const reasons: string[] = [];
  if (!(c.ai >= g.minAi)) reasons.push(`only ${c.ai} AI rows were measured, at least ${g.minAi} are needed`);
  if (!(c.real >= g.minReal)) reasons.push(`only ${c.real} real rows have an answer, at least ${g.minReal} are needed`);
  if (!(c.platformReal >= g.minPlatformReal)) reasons.push(`only ${c.platformReal} real rows as a platform serves them (group x-real) have an answer, at least ${g.minPlatformReal} are needed`);
  const caughtLow = wilson(c.caught, c.ai).low;
  if (!(caughtLow >= g.catchLow)) reasons.push(`the catch rate's 95 % interval starts at ${pct(caughtLow)}, it must start at ${pct(g.catchLow)} or higher`);
  const falseHigh = wilson(c.falseAlarms, c.real).high;
  if (!(falseHigh <= g.falseAlarmHigh)) reasons.push(`the false-alarm rate's 95 % interval reaches ${pct(falseHigh)}, it must stay at ${pct(g.falseAlarmHigh)} or lower`);
  return reasons.length ? { verdict: "keep", reasons } : { verdict: "may-change", reasons: [] };
}

/**
 * How often a badge would be right: of all pictures that get a badge, the share that is AI-made.
 * `recall` = AI pictures caught, `falseRate` = real pictures flagged, `share` = AI pictures among all pictures in a feed.
 */
export function ppv(recall: number, falseRate: number, share: number): number {
  const right = recall * share;
  const denominator = right + falseRate * (1 - share);
  return denominator > 0 ? right / denominator : 0;
}

export type Decision = "off" | "experimental" | "second-set" | "on";

/**
 * The stop rule, for the chosen PIPELINE (a badge needs both looks: the feed look flags AND the second look says "signs").
 *   1. fewer than 15 of the 50 AI rows (group "ai") caught (or under 30 % of another number of rows) → "off": not worth a badge.
 *   2. SCREEN, the 50 rows of group "real": more than 2 flagged → "off". Fewer than 50 rows cannot pass a screen → "off".
 *      0 to 2 flagged and no second set → "second-set": nothing is switched on yet.
 *   3. SECOND SET (200 real photos): "on" only with at most 2 of at least 200 flagged AND a badge that is right at least half
 *      the time when 5 % of the pictures in a feed are AI-made. Anything else → "experimental".
 */
export function decide(c: { real: { flagged: number; n: number }; ai: { caught: number; n: number }; second?: { flagged: number; n: number } }): Decision {
  if (c.ai.n <= 0 || c.ai.caught < 15 || c.ai.caught / c.ai.n < 0.3) return "off";
  if (c.real.n < 50 || c.real.flagged > 2) return "off";
  if (!c.second) return "second-set";
  const recall = c.ai.caught / c.ai.n;
  const right = c.second.n >= 200 && c.second.flagged <= 2 && ppv(recall, c.second.flagged / c.second.n, 0.05) >= 0.5;
  return right ? "on" : "experimental";
}

/** A generator mark read on ANY real photo is a false "AI · mark": the badge stays behind the reader's switch. */
export function decideMarks(falseMarks: number): "behind-switch" | "may-show" {
  return falseMarks > 0 ? "behind-switch" : "may-show";
}

// ── run P: the candidate for the reader-started check ("Check for AI" on a picture, ai/picture-answer.ts) ────────────

/** The looks the reader-started check ships with, as runs of this file: run A as the describing look, run C as the confirm look. */
const SHIPPED_LOOKS = ["hand", "confirm"] as const satisfies readonly HandLook[];

/** The shipped rule (`settle` in ai/picture-answer.ts) on two stored raw answers: run A as the describing look, run C as the confirm look. */
function shippedRun(rawA: string | undefined, rawC: string | undefined) {
  return settle([], { hand: rawA, confirm: rawC }, SHIPPED_LOOKS);
}

/** The outcome the shipped rule of the reader-started check gives on stored answers (run A as "hand", run C as "confirm"). */
export function handOutcome(rawA: string | undefined, rawC: string | undefined): PictureAnswer["outcome"] {
  return shippedRun(rawA, rawC).outcome;
}

/**
 * AI pictures of the set on which the shipped looks name a flaw that counts (the confirm look's 7; the describing look adds
 * none on photos). The one number run P is compared with; the report prints the count from the data next to it.
 */
export const DLOOKS_AI = 7;

/** The counts of run P's decision table. Real rows: 50 ordinary (`pReal`) and 20 unusual (`pHard`); `pLate` of 120 answers. */
export interface CandidateCounts {
  /** AI pictures (of 50) run P flags */
  pAi: number;
  /** ordinary real photos (of 50) run P flags */
  pReal: number;
  /** unusual real photos (of 20) run P flags */
  pHard: number;
  /** answers of run P (of 120) slower than `P_LIMIT_MS`, or failed */
  pLate: number;
  /** AI pictures (of 50) flagged by a shipped look or by run P */
  uAi: number;
  /** real and unusual real photos (of 70) where the shipped rule says "probably" or run P flags */
  uFalse: number;
}
export type CandidateDecision = "keep" | "replace-confirm" | "add-third";

/**
 * Run P's decision table, against ONE reference number (`DLOOKS_AI`):
 *   1. pLate > 6 (5 % of 120) OR pReal >= 2 of 50 OR pReal + pHard >= 3 of 70 → keep (`HAND_LOOKS` stays ["hand", "confirm"])
 *   2. else pAi >= 12 of 50 (at least 5 more than DLOOKS_AI; a difference under 5 of 50 is noise) → replace-confirm
 *   3. else uAi >= 12 of 50 AND uFalse <= 2 of 70 → add-third
 *   4. else → keep (the default)
 */
export function decideCandidate(c: CandidateCounts): CandidateDecision {
  if (c.pLate > 6 || c.pReal >= 2 || c.pReal + c.pHard >= 3) return "keep";
  if (c.pAi >= DLOOKS_AI + 5) return "replace-confirm";
  if (c.uAi >= DLOOKS_AI + 5 && c.uFalse <= 2) return "add-third";
  return "keep";
}

// ── scoring stored answers ─────────────────────────────────────────────────────────────────────────────────────

/** One line of the answers file. `raw` is the model's text as it came; `error` instead when there was no answer. */
export interface Answer {
  run: RunName;
  look: Look;
  id: string;
  /** run V: the index of the frame in the clip row's `frames` */
  frame?: number;
  /** runs H and V: the language the looks were asked in (the lines of the other runs carry none: they were asked in English) */
  lang?: string;
  model?: string;
  ms?: number;
  raw?: string;
  /** the tokens the provider counted for this request, when it reported them */
  usage?: TokenUsage;
  /** no answer. "picture …" = the picture or frame could not be loaded, and no model was asked */
  error?: string;
}

export function parseAnswers(text: string): Answer[] {
  return text.split("\n").flatMap((line) => {
    if (!line.trim()) return [];
    try {
      const a = JSON.parse(line) as Answer;
      if (typeof a?.id !== "string" || !RUNS.includes(a.run) || !LOOKS.includes(a.look)) return [];
      if (a.frame !== undefined && !(Number.isInteger(a.frame) && a.frame >= 0)) return [];
      if (a.lang !== undefined && typeof a.lang !== "string") return [];
      return [a];
    } catch {
      return [];
    }
  });
}

/** The picture or frame of this answer line could not be loaded (so no model was asked). */
const notLoaded = (a: Answer) => typeof a.raw !== "string" && typeof a.error === "string" && a.error.startsWith("picture ");

interface Reading {
  /** undefined = no usable answer */
  flagged?: boolean;
  cannotTell?: boolean;
  /** the mark as the model wrote it, whatever it is */
  mark?: string;
  /** the mark when production would turn it into a statement (known generator, allowed kind) */
  saidMark?: string;
  /** feed look only: the picture's score as production reads it (validated and capped). Never shown to a reader. */
  score?: number;
  /** feed look only: production would mark an estimate on this picture as worth the confirm look (`worthConfirm`: a photo, or no kind named) */
  recheck?: boolean;
  /** inventory look only: slower than `P_LIMIT_MS`, or the request failed. Never flagged. */
  late?: boolean;
  /** inventory look only: the raw answer says "signs" on an illustration or render. Reported, never flagged (no human-made drawing or render is in the set). */
  onDrawing?: boolean;
  ms?: number;
}

/**
 * Run P: an inventory answer counts only when it took at most this long. The reader's countdown is 10 s, and the live run
 * spends up to about 1 s on the copy and the worker before the looks start.
 */
export const P_LIMIT_MS = 7_000;

/** One stored answer, read exactly as production reads it. */
export function readAnswer(a: Answer): Reading {
  // Run P: a failed request, or an answer slower than `P_LIMIT_MS`, is late (the reader would have waited for nothing).
  const inventory = a.look === "inventory";
  if (typeof a.raw !== "string") return inventory ? { late: true, ...(typeof a.ms === "number" ? { ms: a.ms } : {}) } : {};
  const late = inventory && typeof a.ms === "number" && a.ms > P_LIMIT_MS;
  const unusable = (): Reading => ({ ms: a.ms, ...(late ? { late: true } : {}) });
  let parsed: ModelAnswer;
  try {
    parsed = jsonObjectIn<ModelAnswer>(a.raw, "answer");
  } catch {
    return unusable();
  }
  if (a.look === "feed") {
    const v = perImageVerdicts(parsed, [{ mediaIndex: 0, type: "image", url: "" }])[0];
    if (!v) return { ms: a.ms };
    return { flagged: v.synthetic >= 0.5, mark: v.mark, saidMark: readMark(v.mark, v.kind), score: v.synthetic, recheck: worthConfirm("image", v.kind), ms: a.ms };
  }
  const est = pictureEstimate(parsed);
  if (!est) return unusable();
  const reading: Reading = { flagged: est.verdict === "signs", cannotTell: est.verdict === "cannot_tell", mark: est.mark, saidMark: readMark(est.mark, est.kind), ms: a.ms };
  if (!inventory) return reading;
  // Run P: the same gate as the confirm look (`pictureEstimate`), plus the time. What it names on drawings is only reported.
  const onDrawing = parsed.verdict === "signs" && (est.kind === "illustration" || est.kind === "render");
  return { ...reading, ...(late ? { flagged: false, cannotTell: false, late: true } : {}), ...(onDrawing ? { onDrawing: true } : {}) };
}

export interface Count {
  x: number;
  n: number;
  low: number;
  high: number;
}
const count = (x: number, n: number): Count => ({ x, n, ...wilson(x, n) });

/** Mean tokens per answered request of one run, over the `n` answers that carried a count. Whole numbers. */
export interface MeanTokens {
  n: number;
  prompt?: number;
  image?: number;
  completion?: number;
  reasoning?: number;
}

export interface Report {
  models: string[];
  /** per run and look ("A feed", "B strict", "C confirm", "T confirm", "G feed", "G strict"), per group */
  runs: { name: string; medianMs?: number; tokens?: MeanTokens; groups: { group: Group; flagged: Count; cannotTell: number; noAnswer: number }[] }[];
  /**
   * The chosen pipeline (`secondLook`): both looks flag the picture. A real row counts as flagged when ANY path it was measured on
   * flags it. `ai` = the rows of group "ai" only (rows with a visible mark are caught by the mark, not by an estimate).
   */
  pipeline: { secondLook: SecondLook; groups: { group: Group; flagged: Count }[]; real: Count; ai: Count; second?: Count; secondXReal?: number };
  /** the same three counts for every second look that has answers: AI rows caught, screen rows flagged, all real rows (both sets) flagged */
  comparisons: { secondLook: SecondLook; ai: Count; real: Count; allReal: Count }[];
  /** for information only, pipelines C and T: the same rule with the feed look's bar at 0.3 instead of 0.5 */
  looseBar?: { bar: number; ai: Count; allReal: Count };
  marks: { onMarked: { x: number; n: number; words: string[] }; onReal: { x: number; n: number; found: { id: string; mark: string; run: string }[] } };
  ppv: { share: number; value: number; sentence: string }[];
  recall: number;
  falseRate: { flagged: number; n: number; of: string };
  decision: Decision;
  decisionNote?: string;
  /** set when rows have no usable pair of answers: they are not counted, and a screen with fewer than 50 measured rows cannot pass */
  unmeasured?: string;
  marksDecision: "behind-switch" | "may-show";
  /** why the marks stay behind the switch although none was read on a real row: the real rows of BOTH sets must have been read */
  marksNote?: string;
  /** estimated list price of the answers in the file that were answered by a model */
  usd: number;
  /** only when run P has answers: the candidate for the reader-started check, compared with what ships (first set only) */
  candidate?: Candidate;
  /** picture rows of both sets (rows without `frames`). None: the report is about clips only, and the picture blocks are left out. */
  pictureRows: number;
  /** only when run H has answer lines (in any language): the reader-started check as it ships */
  hand?: HandBlock;
  /** only when run V has answer lines (in any language): video clips by their still frames */
  clips?: ClipBlock;
}

/** What the reader would have seen for one picture or frame: `settle([], answers)`, with "not_checked" (no look answered) as "no_answer". */
export type CheckOutcome = "yes" | "probably" | "cannot_tell" | "no_answer";

/** Outcomes of one group, each with its 95 % interval over `n`. */
export interface OutcomeTally {
  n: number;
  yes: Count;
  probably: Count;
  cannotTell: Count;
  noAnswer: Count;
}

/** One look of runs H and V: how many requests were answered, how fast, what they cost in tokens. */
export interface LookStats {
  look: Look;
  answered: number;
  /** answer lines without an answer, the pictures that could not be loaded included */
  failed: number;
  medianMs?: number;
  p90Ms?: number;
  tokens?: MeanTokens;
}

/**
 * Run H in one language. Rows that were not asked in this language, and rows whose picture could not be loaded, are not counted.
 * caught = yes or probably on AI rows (a row without an answer counts as not caught: the reader got nothing);
 * false alarm = yes or probably on real rows that got an answer (a row nobody answered says nothing either way).
 */
export interface HandBlock {
  lang: Lang;
  looks: LookStats[];
  /** estimated list price of the answered requests of run H in this language */
  usd: number;
  groups: { group: Group; tally: OutcomeTally; standIn?: OutcomeCounts & { n: number } }[];
  caught: Count;
  /** per AI group, when the set has more than one */
  caughtBy: { group: Group; count: Count }[];
  falseAlarm: Count;
  falseAlarmBy: { group: Group; count: Count }[];
  notAsked: number;
  notLoaded: number;
  /** answer lines of run H in other languages: never mixed in, only named */
  otherLangs: { lang: string; answers: number }[];
  gate: { verdict: "keep" | "may-change"; reasons: string[]; counts: GateCounts };
}

/** One rule of run V: how a clip's frames become one outcome. */
export interface ClipRule {
  rule: "V1" | "V2";
  groups: { group: Group; tally: OutcomeTally }[];
  caught: Count;
  falseAlarm: Count;
}

/** Run V in one language. Clips not asked in this language, and clips of which no frame could be loaded, are not counted. */
export interface ClipBlock {
  lang: Lang;
  looks: LookStats[];
  usd: number;
  /** frames of the clips that were asked (those of which no frame could be loaded included): all, asked, could not be loaded, asked but no look answered */
  frames: { total: number; asked: number; notLoaded: number; noAnswer: number };
  rules: ClipRule[];
  notAsked: number;
  notLoaded: number;
  otherLangs: { lang: string; answers: number }[];
}

/** Outcome counts of a rule of the reader-started check, per group. */
export interface OutcomeCounts {
  yes: number;
  probably: number;
  cannotTell: number;
  notChecked: number;
}

export interface Candidate {
  /** per group of the first set: what run P did, and what the shipped rule (`handOutcome`) gives */
  groups: { group: Group; n: number; p: { flagged: number; cannotTell: number; late: number; onDrawing: number; noAnswer: number }; shipped: OutcomeCounts }[];
  /** AI rows (group "ai") on which the shipped looks name a flaw that counts, counted from the data; compared with `DLOOKS_AI` */
  shippedLooks: { x: number; n: number };
  /** the inputs of `decideCandidate`. `pLate` also counts rows of the first set without any answer of run P. */
  counts: CandidateCounts;
  /** of `rows` rows of the first set, `noAnswer` have no answer line of run P at all */
  rows: number;
  noAnswer: number;
  /** real rows on which run P read a generator's mark (any time) */
  marksOnReal: number;
  decision: CandidateDecision;
  /** replace-confirm or add-third: the rule with the inventory look in place, per group, and the literal for `MEASURED` */
  measured?: { key: string; groups: { group: Group; outcomes: OutcomeCounts }[]; test: NonNullable<PictureAnswer["test"]> };
}

/**
 * Everything the report says, from stored answers. `rows` = the first set, `second` = the second set of real photos.
 * When a request was answered more than once, the last answer counts.
 * `opts.second` = the second look of the pipeline the stop rule is applied to; missing = T when T answers exist, else B.
 * `opts.lang` = the language whose answers of runs H and V are scored (default en); answers in other languages are only named.
 * Clip rows (with `frames`) count for run V only; every other block reads the picture rows.
 */
export function score(answers: Answer[], allRows: Row[], allSecond: Row[] = [], opts: { second?: SecondLook; lang?: Lang } = {}): Report {
  const last = new Map<string, Answer>();
  for (const a of answers) last.set(keyOf(a), a);
  const rows = allRows.filter((r) => !r.frames);
  const second = allSecond.filter((r) => !r.frames);
  const clipRows = [...allRows, ...allSecond].filter((r) => !!r.frames);
  const lang = opts.lang ?? "en";
  // "has answers" = at least one request of the run was answered by a model
  const has = (run: RunName) => [...last.values()].some((a) => a.run === run && typeof a.raw === "string");
  const secondLook: SecondLook = opts.second ?? (has("T") ? "T" : "B");
  const reading = (run: RunName, look: Look, row: Row) => {
    const a = last.get(keyOf({ run, look, id: row.id }));
    return a ? readAnswer(a) : undefined;
  };
  const all = [...rows, ...second];

  // per run and look, per group
  const runs: Report["runs"] = [];
  for (const [run, look] of RUN_LOOKS) {
    const asked = all.filter((r) => last.has(keyOf({ run, look, id: r.id })));
    if (!asked.length) continue;
    const times: number[] = [];
    const groups = GROUPS.flatMap((group) => {
      const read = asked.filter((r) => r.group === group).map((r) => reading(run, look, r)!);
      if (!read.length) return [];
      for (const r of read) if (typeof r.ms === "number") times.push(r.ms);
      const usable = read.filter((r) => r.flagged !== undefined);
      return [{ group, flagged: count(usable.filter((r) => r.flagged).length, usable.length), cannotTell: usable.filter((r) => r.cannotTell).length, noAnswer: read.length - usable.length }];
    });
    const tokens = meanTokens(asked.map((r) => last.get(keyOf({ run, look, id: r.id }))!.usage));
    runs.push({ name: `${run} ${look}`, medianMs: median(times), ...(tokens ? { tokens } : {}), groups });
  }

  // A pipeline. `undefined` = the pair was not measured on any path for this row.
  //   by bytes     the feed look (run A) flags AND the second look says "signs". Second look C or T: the picture must also be
  //                photo-like (`recheck`), as the gate in production asks the confirm look for nothing else.
  //   by address   run G as before (feed and strict look, X-served rows): the confirm look was not measured by address.
  const pair = (feed: Reading | undefined, then: Reading | undefined, needsRecheck: boolean, bar: number): boolean | undefined => {
    if (feed?.flagged === undefined || feed.score === undefined || then?.flagged === undefined) return undefined;
    return feed.score >= bar && (!needsRecheck || feed.recheck === true) && then.flagged;
  };
  const pipelineOf = (by: SecondLook, bar = 0.5) => (row: Row): boolean | undefined => {
    const bytes = pair(reading("A", "feed", row), reading(by, by === "B" ? "strict" : "confirm", row), by !== "B", bar);
    const address = pair(reading("G", "feed", row), reading("G", "strict", row), false, bar);
    const paths = [bytes, address].filter((p): p is boolean => p !== undefined);
    return paths.length ? paths.some(Boolean) : undefined;
  };
  const tallyBy = (flaggedOn: (row: Row) => boolean | undefined) => (list: Row[]): Count => {
    const measured = list.map(flaggedOn).filter((p): p is boolean => p !== undefined);
    return count(measured.filter(Boolean).length, measured.length);
  };
  const tally = tallyBy(pipelineOf(secondLook));
  const screenRows = rows.filter((r) => r.group === "real");
  // Group "ai" only: a row with a visible mark is caught by its mark (a statement), which is not what the stop rule is about.
  const aiRows = rows.filter((r) => r.group === "ai");
  const realRows = all.filter((r) => r.expected === "real");
  const real = tally(screenRows);
  const ai = tally(aiRows);
  const secondCount = second.length ? tally(second) : undefined;
  const secondXReal = second.filter((r) => r.group === "x-real").length;
  const comparisons = SECOND_LOOKS.filter(has).map((by) => {
    const t = tallyBy(pipelineOf(by));
    return { secondLook: by, ai: t(aiRows), real: t(screenRows), allReal: t(realRows) };
  });
  const LOOSE_BAR = 0.3;
  const loose = tallyBy(pipelineOf(secondLook, LOOSE_BAR));
  const looseBar = secondLook === "B" ? undefined : { bar: LOOSE_BAR, ai: loose(aiRows), allReal: loose(realRows) };

  // Marks: a mark that production would show as "said" (known generator, allowed kind), in any run.
  const marksOn = (list: Row[]) => {
    const found: { id: string; mark: string; run: string }[] = [];
    const rowsWithMark = new Set<string>();
    let read = 0;
    for (const row of list) {
      let usable = false;
      for (const [run, look] of RUN_LOOKS) {
        const r = reading(run, look, row);
        if (r?.flagged !== undefined) usable = true;
        const said = r?.saidMark;
        if (!said) continue;
        rowsWithMark.add(row.id);
        found.push({ id: row.id, mark: said, run: `${run} ${look}` });
      }
      if (usable) read++;
    }
    return { x: rowsWithMark.size, n: list.length, found, read };
  };
  const marked = marksOn(all.filter((r) => r.group === "ai-marked"));
  const { read: realRead, ...onReal } = marksOn(all.filter((r) => r.expected === "real"));
  // "may-show" needs every real row of BOTH sets read without a single mark. Until then the badge stays behind the switch.
  const marksNote = onReal.x > 0 ? undefined : !second.length ? "the second set was not run yet" : realRead < onReal.n ? `only ${realRead} of ${onReal.n} real rows have a usable answer` : undefined;

  // How often a badge would be right, with the largest real set at hand.
  const firstReal = tally(rows.filter((r) => r.expected === "real"));
  const largest = secondCount && secondCount.n >= firstReal.n ? { ...secondCount, of: "the second set" } : { ...firstReal, of: "all real rows of the first set" };
  const recall = ai.n ? ai.x / ai.n : 0;
  const falseRate = largest.n ? largest.x / largest.n : 0;
  const ppvs = [0.01, 0.05, 0.2].map((share) => {
    const value = ppv(recall, falseRate, share);
    return { share, value, sentence: ppvSentence(share, value) };
  });

  let decision = decide({ real: { flagged: real.x, n: real.n }, ai: { caught: ai.x, n: ai.n }, second: secondCount ? { flagged: secondCount.x, n: secondCount.n } : undefined });
  let decisionNote: string | undefined;
  if (decision === "on" && secondXReal < 100) {
    decision = "experimental";
    decisionNote = `the second set holds ${secondXReal} X-served photos; at least 100 are needed before anything is switched on`;
  }

  const missing = [
    ["screen rows", real.n, screenRows.length],
    ["AI rows", ai.n, aiRows.length],
    ["second-set rows", secondCount?.n ?? 0, second.length],
  ].filter(([, measured, total]) => (measured as number) < (total as number));
  const unmeasured = missing.length ? `${missing.map(([what, measured, total]) => `${measured} of ${total} ${what}`).join(", ")} have a usable pair of answers. The others are not counted.` : undefined;

  // Run P, when it has answer lines (answered or failed): the candidate for the reader-started check, on the first set.
  const candidate = [...last.values()].some((a) => a.run === "P") ? candidateOf(rows, (run, look, row) => last.get(keyOf({ run, look, id: row.id }))) : undefined;

  // Runs H and V, when they have answer lines in any language: the reader-started check as it ships, on pictures and on clips.
  const lines = [...last.values()];
  const hand = lines.some((a) => a.run === "H") ? handBlockOf(all, lines, last, lang) : undefined;
  const clips = lines.some((a) => a.run === "V") ? clipBlockOf(clipRows, lines, last, lang) : undefined;

  const answered = [...last.values()].filter((a) => typeof a.raw === "string");
  return {
    models: [...new Set(answered.map((a) => a.model).filter((m): m is string => typeof m === "string"))],
    runs,
    pipeline: { secondLook, groups: GROUPS.flatMap((group) => (all.some((r) => r.group === group) ? [{ group, flagged: tally(all.filter((r) => r.group === group)) }] : [])), real, ai, second: secondCount, secondXReal: second.length ? secondXReal : undefined },
    comparisons,
    ...(looseBar ? { looseBar } : {}),
    marks: { onMarked: { x: marked.x, n: marked.n, words: [...new Set(marked.found.map((f) => f.mark))] }, onReal },
    marksNote,
    ppv: ppvs,
    recall,
    falseRate: { flagged: largest.x, n: largest.n, of: largest.of },
    decision,
    decisionNote,
    unmeasured,
    marksDecision: marksNote ? "behind-switch" : decideMarks(onReal.x),
    usd: round4(answered.reduce((sum, a) => sum + usdOf(a.run, a.look), 0)),
    ...(candidate ? { candidate } : {}),
    pictureRows: all.length,
    ...(hand ? { hand } : {}),
    ...(clips ? { clips } : {}),
  };
}

// ── runs H and V: the reader-started check as it ships ───────────────────────────────────────────────────────────

/** The order of the groups in the blocks of runs H and V. */
const CHECK_GROUPS: readonly Group[] = ["ai", "ai-marked", "real", "hard-real", "x-real", "ai-video", "real-video"];
const flags = (o: CheckOutcome) => o === "yes" || o === "probably";

/** What one picture or frame got: not asked, not loaded, or the outcome of `settle([], answers)` and whether a mark two looks read decided it. */
type CheckState = { status: "not-asked" } | { status: "not-loaded" } | { status: "answered"; outcome: CheckOutcome; agreedMark: boolean };

/** `lines` = the answer lines of the looks of `HAND_LOOKS`, in that order (undefined = not asked). */
function checkOf(lines: (Answer | undefined)[]): CheckState {
  const asked = lines.filter((l): l is Answer => !!l);
  if (!asked.length) return { status: "not-asked" };
  if (asked.every(notLoaded)) return { status: "not-loaded" };
  const raw: Partial<Record<HandLook, string>> = {};
  HAND_LOOKS.forEach((look, i) => {
    const text = lines[i]?.raw;
    if (typeof text === "string") raw[look] = text;
  });
  const settled = settle([], raw);
  return {
    status: "answered",
    outcome: settled.outcome === "not_checked" ? "no_answer" : settled.outcome,
    agreedMark: settled.evidence.some((e) => e.by === "visible-mark"),
  };
}

function tallyOf(outcomes: CheckOutcome[]): OutcomeTally {
  const n = outcomes.length;
  const of = (o: CheckOutcome) => count(outcomes.filter((x) => x === o).length, n);
  return { n, yes: of("yes"), probably: of("probably"), cannotTell: of("cannot_tell"), noAnswer: of("no_answer") };
}

/** caught: yes or probably over all outcomes (no answer = not caught). */
const caughtOf = (outcomes: CheckOutcome[]) => count(outcomes.filter(flags).length, outcomes.length);
/** false alarm: yes or probably over the outcomes that are not "no answer". */
const falseAlarmOf = (outcomes: CheckOutcome[]) => {
  const answered = outcomes.filter((o) => o !== "no_answer");
  return count(answered.filter(flags).length, answered.length);
};

/** Latency, tokens and failures per look of `HAND_LOOKS`, over the answer lines of one run in one language. */
function lookStatsOf(lines: Answer[]): LookStats[] {
  return HAND_LOOKS.map((look) => {
    const mine = lines.filter((a) => a.look === look);
    const answered = mine.filter((a) => typeof a.raw === "string");
    const times = answered.map((a) => a.ms).filter((ms): ms is number => typeof ms === "number" && Number.isFinite(ms));
    const tokens = meanTokens(answered.map((a) => a.usage));
    return { look, answered: answered.length, failed: mine.length - answered.length, medianMs: median(times), p90Ms: p90(times), ...(tokens ? { tokens } : {}) };
  });
}

/** Answer lines of one run in languages other than `lang`, counted per language. */
function otherLangsOf(lines: Answer[], run: "H" | "V", lang: Lang): { lang: string; answers: number }[] {
  const by = new Map<string, number>();
  for (const a of lines) if (a.run === run && (a.lang ?? "en") !== lang) by.set(a.lang ?? "en", (by.get(a.lang ?? "en") ?? 0) + 1);
  return [...by].map(([l, answers]) => ({ lang: l, answers }));
}

/** Run H on the picture rows of both sets, in one language; next to it the stand-in of 2026-12-09 (run A as "hand", run C as "confirm"). */
function handBlockOf(pictures: Row[], lines: Answer[], last: Map<string, Answer>, lang: Lang): HandBlock {
  const mine = lines.filter((a) => a.run === "H" && (a.lang ?? "en") === lang);
  const state = new Map(pictures.map((row) => [row.id, checkOf(HAND_LOOKS.map((look) => last.get(keyOf({ run: "H", look, id: row.id, lang }))))]));
  const measured = pictures.filter((r) => state.get(r.id)!.status === "answered");
  const outcomeOf = (row: Row) => (state.get(row.id) as Extract<CheckState, { status: "answered" }>).outcome;
  const raw = (run: RunName, look: Look, row: Row) => {
    const a = last.get(keyOf({ run, look, id: row.id }));
    return typeof a?.raw === "string" ? a.raw : undefined;
  };
  const groups = CHECK_GROUPS.flatMap((group): HandBlock["groups"] => {
    const all = pictures.filter((r) => r.group === group);
    if (!all.length) return [];
    const tally = tallyOf(measured.filter((r) => r.group === group).map(outcomeOf));
    // the stand-in: the rule on runs A and C, on the rows of this group that have an answer line of either
    const standInRows = all.filter((r) => last.has(keyOf({ run: "A", look: "feed", id: r.id })) || last.has(keyOf({ run: "C", look: "confirm", id: r.id })));
    const standIn = standInRows.length
      ? standInRows.reduce(
          (c, r) => {
            const o = handOutcome(raw("A", "feed", r), raw("C", "confirm", r));
            if (o === "yes") c.yes++;
            else if (o === "probably") c.probably++;
            else if (o === "cannot_tell") c.cannotTell++;
            else c.notChecked++;
            return c;
          },
          { n: standInRows.length, yes: 0, probably: 0, cannotTell: 0, notChecked: 0 },
        )
      : undefined;
    return [{ group, tally, ...(standIn ? { standIn } : {}) }];
  });
  const aiRows = measured.filter((r) => r.expected === "ai");
  const realRows = measured.filter((r) => r.expected === "real");
  const aiGroups = [...new Set(aiRows.map((r) => r.group))];
  const realGroups = CHECK_GROUPS.filter((g) => realRows.some((r) => r.group === g));
  const caught = caughtOf(aiRows.map(outcomeOf));
  const falseAlarm = falseAlarmOf(realRows.map(outcomeOf));
  const xReal = falseAlarmOf(realRows.filter((r) => r.group === "x-real").map(outcomeOf));
  const counts: GateCounts = { ai: caught.n, caught: caught.x, real: falseAlarm.n, falseAlarms: falseAlarm.x, platformReal: xReal.n };
  return {
    lang,
    looks: lookStatsOf(mine),
    usd: round4(mine.filter((a) => typeof a.raw === "string").reduce((sum, a) => sum + usdOf(a.run, a.look), 0)),
    groups,
    caught,
    caughtBy: aiGroups.length > 1 ? CHECK_GROUPS.filter((g) => aiGroups.includes(g)).map((group) => ({ group, count: caughtOf(aiRows.filter((r) => r.group === group).map(outcomeOf)) })) : [],
    falseAlarm,
    falseAlarmBy: realGroups.map((group) => ({ group, count: falseAlarmOf(realRows.filter((r) => r.group === group).map(outcomeOf)) })),
    notAsked: pictures.filter((r) => state.get(r.id)!.status === "not-asked").length,
    notLoaded: pictures.filter((r) => state.get(r.id)!.status === "not-loaded").length,
    otherLangs: otherLangsOf(lines, "H", lang),
    gate: { ...wordingGate(counts), counts },
  };
}

/** V1: the strongest frame (yes > probably > cannot tell); no frame answered = no answer. */
export function clipV1(frames: { outcome: CheckOutcome; agreedMark: boolean }[]): CheckOutcome {
  const rank: Record<CheckOutcome, number> = { no_answer: 0, cannot_tell: 1, probably: 2, yes: 3 };
  return frames.reduce<CheckOutcome>((best, f) => (rank[f.outcome] > rank[best] ? f.outcome : best), "no_answer");
}

/**
 * V2: "yes" needs a generator's mark that both looks read in one frame (the only way `settle` says yes without evidence); "probably"
 * needs at least two frames with yes or probably; else "cannot tell" when any frame was answered, else no answer.
 */
export function clipV2(frames: { outcome: CheckOutcome; agreedMark: boolean }[]): CheckOutcome {
  if (frames.some((f) => f.agreedMark)) return "yes";
  if (frames.filter((f) => flags(f.outcome)).length >= 2) return "probably";
  return frames.some((f) => f.outcome !== "no_answer") ? "cannot_tell" : "no_answer";
}

/** Run V on the clip rows, in one language. */
function clipBlockOf(clipRows: Row[], lines: Answer[], last: Map<string, Answer>, lang: Lang): ClipBlock {
  const mine = lines.filter((a) => a.run === "V" && (a.lang ?? "en") === lang);
  const per = clipRows.map((row) => {
    const frames = (row.frames ?? []).map((_, frame) => checkOf(HAND_LOOKS.map((look) => last.get(keyOf({ run: "V", look, id: row.id, frame, lang })))));
    const answered = frames.filter((f): f is Extract<CheckState, { status: "answered" }> => f.status === "answered");
    const status = frames.every((f) => f.status === "not-asked") ? "not-asked" : answered.length ? "counted" : "not-loaded";
    return { row, frames, answered, status, v1: clipV1(answered), v2: clipV2(answered) };
  });
  const counted = per.filter((c) => c.status === "counted");
  const ruleOf = (rule: "V1" | "V2"): ClipRule => {
    const outcome = (c: (typeof counted)[number]) => (rule === "V1" ? c.v1 : c.v2);
    const groups = CHECK_GROUPS.flatMap((group) => (clipRows.some((r) => r.group === group) ? [{ group, tally: tallyOf(counted.filter((c) => c.row.group === group).map(outcome)) }] : []));
    return {
      rule,
      groups,
      caught: caughtOf(counted.filter((c) => c.row.expected === "ai").map(outcome)),
      falseAlarm: falseAlarmOf(counted.filter((c) => c.row.expected === "real").map(outcome)),
    };
  };
  // the frames of every clip that was asked, the clips of which no frame could be loaded included
  const frames = per.filter((c) => c.status !== "not-asked").flatMap((c) => c.frames);
  return {
    lang,
    looks: lookStatsOf(mine),
    usd: round4(mine.filter((a) => typeof a.raw === "string").reduce((sum, a) => sum + usdOf(a.run, a.look), 0)),
    frames: {
      total: frames.length,
      asked: frames.filter((f) => f.status !== "not-asked").length,
      notLoaded: frames.filter((f) => f.status === "not-loaded").length,
      noAnswer: frames.filter((f) => f.status === "answered" && f.outcome === "no_answer").length,
    },
    rules: [ruleOf("V1"), ruleOf("V2")],
    notAsked: per.filter((c) => c.status === "not-asked").length,
    notLoaded: per.filter((c) => c.status === "not-loaded").length,
    otherLangs: otherLangsOf(lines, "V", lang),
  };
}

/**
 * Run P against the shipped looks, on the rows of the first set (the decision table counts 50 AI, 50 ordinary and 20 unusual
 * real photos, 120 answers). The shipped rule reads run A as the describing look and run C as the confirm look. A row without
 * any answer of run P counts as late: the decision never rests on rows that were not asked.
 */
function candidateOf(rows: Row[], answerOf: (run: RunName, look: Look, row: Row) => Answer | undefined): Candidate {
  const rawOf = (run: RunName, look: Look, row: Row) => {
    const a = answerOf(run, look, row);
    return typeof a?.raw === "string" ? a.raw : undefined;
  };
  const per = rows.map((row) => {
    const answer = answerOf("P", "inventory", row);
    const p = answer ? readAnswer(answer) : undefined;
    const rawA = rawOf("A", "feed", row);
    const rawC = rawOf("C", "confirm", row);
    const shipped = shippedRun(rawA, rawC);
    return {
      row,
      p,
      asked: !!answer,
      pFlags: p?.flagged === true,
      shippedOutcome: shipped.outcome,
      shippedSigns: shipped.looks.some((l) => l.result === "signs"),
      // what the product would have had in time: a late answer is no answer
      raw: { hand: rawA, confirm: rawC, inventory: p && !p.late && typeof answer?.raw === "string" ? answer.raw : undefined },
    };
  });
  const inGroup = (group: Group) => per.filter((x) => x.row.group === group);
  const tallyOutcomes = (outcomes: PictureAnswer["outcome"][]): OutcomeCounts => ({
    yes: outcomes.filter((o) => o === "yes").length,
    probably: outcomes.filter((o) => o === "probably").length,
    cannotTell: outcomes.filter((o) => o === "cannot_tell").length,
    notChecked: outcomes.filter((o) => o === "not_checked").length,
  });
  const present = GROUPS.filter((group) => inGroup(group).length);
  const groups: Candidate["groups"] = present.map((group) => {
    const list = inGroup(group);
    return {
      group,
      n: list.length,
      p: {
        flagged: list.filter((x) => x.pFlags).length,
        cannotTell: list.filter((x) => x.p?.cannotTell).length,
        late: list.filter((x) => x.p?.late).length,
        onDrawing: list.filter((x) => x.p?.onDrawing).length,
        noAnswer: list.filter((x) => !x.asked).length,
      },
      shipped: tallyOutcomes(list.map((x) => x.shippedOutcome)),
    };
  });
  const ai = inGroup("ai");
  const realRows = [...inGroup("real"), ...inGroup("hard-real")];
  const noAnswer = per.filter((x) => !x.asked).length;
  const counts: CandidateCounts = {
    pAi: ai.filter((x) => x.pFlags).length,
    pReal: inGroup("real").filter((x) => x.pFlags).length,
    pHard: inGroup("hard-real").filter((x) => x.pFlags).length,
    pLate: per.filter((x) => x.p?.late).length + noAnswer,
    uAi: ai.filter((x) => x.shippedSigns || x.pFlags).length,
    uFalse: realRows.filter((x) => x.shippedOutcome === "probably" || x.pFlags).length,
  };
  const decision = decideCandidate(counts);
  let measured: Candidate["measured"];
  if (decision !== "keep") {
    const order: readonly HandLook[] = decision === "replace-confirm" ? ["hand", "inventory"] : ["hand", "confirm", "inventory"];
    const outcomesOf = (group: Group) => tallyOutcomes(inGroup(group).map((x) => settle([], x.raw, order).outcome));
    const of = (group: Group) => ({ n: inGroup(group).length, ...outcomesOf(group) });
    const [a, r, h] = [of("ai"), of("real"), of("hard-real")];
    measured = {
      key: order.join("+"),
      groups: present.map((group) => ({ group, outcomes: outcomesOf(group) })),
      test: { ai: a.n, aiCannotTell: a.cannotTell, real: r.n, realProbably: r.probably, hard: h.n, hardProbably: h.probably },
    };
  }
  return {
    groups,
    shippedLooks: { x: ai.filter((x) => x.shippedSigns).length, n: ai.length },
    counts,
    rows: rows.length,
    noAnswer,
    marksOnReal: per.filter((x) => x.row.expected === "real" && !!x.p?.saidMark).length,
    decision,
    ...(measured ? { measured } : {}),
  };
}

function ppvSentence(share: number, value: number): string {
  const feed = `With ${Math.round(share * 100)} in 100 pictures AI-made`;
  if (value <= 0) return `${feed}, no badge would sit on an AI picture (nothing was caught).`;
  if (value >= 0.95) return `${feed}, nearly every badge would sit on an AI picture.`;
  if (value <= 0.5) return `${feed}, about 1 badge in ${Math.round(1 / value)} would sit on an AI picture.`;
  return `${feed}, about ${Math.round(value * 10)} badges in 10 would sit on an AI picture.`;
}

/** Mean of each count over the answers that carried it. Undefined when no answer carried any. */
function meanTokens(usages: (TokenUsage | undefined)[]): MeanTokens | undefined {
  const counted = usages.filter((u): u is TokenUsage => !!u && typeof u === "object");
  if (!counted.length) return undefined;
  const mean = (name: keyof TokenUsage) => {
    const values = counted.map((u) => u[name]).filter((n): n is number => typeof n === "number" && Number.isFinite(n));
    return values.length ? Math.round(values.reduce((sum, n) => sum + n, 0) / values.length) : undefined;
  };
  const out: MeanTokens = { n: counted.length };
  for (const name of ["prompt", "image", "completion", "reasoning"] as const) {
    const value = mean(name);
    if (value !== undefined) out[name] = value;
  }
  return out;
}

function tokensLine(t: MeanTokens): string {
  const part = (label: string, total?: number, inner?: number, innerLabel?: string) => (total === undefined ? [] : [`${label} ${total}${inner !== undefined ? ` (${innerLabel} ${inner})` : ""}`]);
  const parts = [...part("in", t.prompt, t.image, "picture"), ...part("out", t.completion, t.reasoning, "thinking")];
  return `  mean tokens the provider counted, over ${t.n} answers: ${parts.join(", ") || "none reported"}`;
}

/** The second look of each pipeline, in the words of the report. */
const SECOND_LOOK_WORDS: Record<SecondLook, string> = {
  B: "the strict look says signs",
  C: "the picture is photo-like and the confirm look on the vision model says signs",
  T: "the picture is photo-like and the confirm look on the confirm model says signs",
};

const pct = (f: number) => `${(Math.round(f * 1000) / 10).toFixed(1)} %`;
const interval = (c: Count) => `${c.x} of ${c.n}${c.n ? ` (95 % interval ${pct(c.low)} to ${pct(c.high)})` : ""}`;

/** The report as plain lines; the stop rule comes last. */
export function render(r: Report): string[] {
  const out: string[] = [];
  out.push(`Model: ${r.models.join(", ") || "unknown"}. Answers in the file: about ${r.usd.toFixed(4)} $ at list prices (estimate).`);
  // A set of clips only: the picture blocks (pipelines, marks, the stop rule) have nothing to say.
  if (!r.pictureRows) {
    if (r.hand) out.push("", ...handLines(r.hand));
    if (r.clips) out.push("", ...clipLines(r.clips));
    return out;
  }
  for (const run of r.runs) {
    out.push("", `Run ${run.name}${run.medianMs !== undefined ? `, median ${Math.round(run.medianMs)} ms` : ""}`);
    if (run.tokens) out.push(tokensLine(run.tokens));
    for (const g of run.groups) {
      const tell = !run.name.endsWith("feed") && g.flagged.n ? `, "cannot tell" ${g.cannotTell} of ${g.flagged.n} (${pct(g.cannotTell / g.flagged.n)})` : "";
      out.push(`  ${g.group.padEnd(10)} flagged ${interval(g.flagged)}${tell}${g.noAnswer ? `, no usable answer ${g.noAnswer}` : ""}`);
    }
  }
  out.push("", `Pipeline ${r.pipeline.secondLook} (a badge needs BOTH looks: the feed look flags and ${SECOND_LOOK_WORDS[r.pipeline.secondLook]})`);
  for (const g of r.pipeline.groups) out.push(`  ${g.group.padEnd(10)} ${g.group === "ai" || g.group === "ai-marked" ? "caught " : "flagged"} ${interval(g.flagged)}`);
  out.push(`  AI rows caught: ${interval(r.pipeline.ai)}. Screen (group "real"): flagged ${interval(r.pipeline.real)}.`);
  if (r.pipeline.second) out.push(`  Second set: flagged ${interval(r.pipeline.second)}, ${r.pipeline.secondXReal ?? 0} of its rows are X-served.`);
  if (r.comparisons.length) {
    out.push("", "Second looks compared (the same feed look first; a difference under 5 of 50 AI rows is noise)");
    for (const c of r.comparisons) out.push(`  ${c.secondLook}: AI rows caught ${c.ai.x} of ${c.ai.n}, screen flagged ${c.real.x} of ${c.real.n}, all real rows flagged ${c.allReal.x} of ${c.allReal.n}`);
  }
  if (r.looseBar) out.push(`  For information only, the feed look's bar at ${r.looseBar.bar} instead of 0.5: AI rows caught ${r.looseBar.ai.x} of ${r.looseBar.ai.n}, all real rows flagged ${r.looseBar.allReal.x} of ${r.looseBar.allReal.n}. Not a rule that ships.`);
  if (r.candidate) out.push("", ...candidateLines(r.candidate));
  if (r.hand) out.push("", ...handLines(r.hand));
  if (r.clips) out.push("", ...clipLines(r.clips));

  out.push("", "Marks (a generator's name read in the picture, on a photo, illustration or render)");
  out.push(`  on the rows with a visible mark: read on ${r.marks.onMarked.x} of ${r.marks.onMarked.n}${r.marks.onMarked.words.length ? `: ${r.marks.onMarked.words.join(", ")}` : ""}`);
  out.push(`  on REAL rows (each one would be a false "AI · mark"): ${r.marks.onReal.x} of ${r.marks.onReal.n}`);
  for (const f of r.marks.onReal.found) out.push(`    ${f.id}: "${f.mark}" (run ${f.run})`);

  out.push("", `How often a badge would be right (caught ${pct(r.recall)} of the AI rows; flagged ${r.falseRate.flagged} of ${r.falseRate.n} real rows, ${r.falseRate.of})`);
  for (const p of r.ppv) out.push(`  ${p.sentence}`);

  out.push("", `What these numbers cannot say: 0 of 50 still allows up to about 7 %. The two looks are ${r.pipeline.secondLook === "T" ? "two models of one provider" : "the same model asked twice"}, so`);
  out.push('"both flagged" is weaker than two independent tools. Commons photos are not X\'s files, and well-known photos are in every model\'s training data.');
  out.push("Commons categories are what uploaders claim. Commons 500 px files are smaller than the 680 px X serves, so the catch rate is if anything understated.");
  out.push("The pipeline never catches more than the feed look catches, and the feed look is told to be conservative.");
  out.push("", ...decisionLines(r));
  return out;
}

/** What the orchestrator changes by hand after run P. */
const CANDIDATE_CHANGE: Record<CandidateDecision, string> = {
  keep: 'HAND_LOOKS stays ["hand", "confirm"] in ai/picture-answer.ts; nothing to change.',
  "replace-confirm":
    'By hand: HAND_LOOKS = ["hand", "inventory"] and MEASURED["hand+inventory"] (the literal above) in ai/picture-answer.ts, the pin test\'s literals in ai/test/picture-answer.test.ts, PICTURE_TEST in contracts/fixtures.ts; then run the ai and ui tests.',
  "add-third":
    'By hand: HAND_LOOKS = ["hand", "confirm", "inventory"] (three requests per check, the budget takes 3) and MEASURED["hand+confirm+inventory"] (the literal above) in ai/picture-answer.ts, the pin test\'s literals in ai/test/picture-answer.test.ts, PICTURE_TEST in contracts/fixtures.ts; then run the ai and ui tests.',
};

const outcomesLine = (o: OutcomeCounts) => `yes ${o.yes}, probably ${o.probably}, cannot tell ${o.cannotTell}${o.notChecked ? `, not checked ${o.notChecked}` : ""}`;

/** Run P against the shipped looks; the last line is the decision and what to change by hand. */
function candidateLines(c: Candidate): string[] {
  const out = [`Candidate run P (the inventory instruction on the vision model, effort low; flagged = "signs" after the confirm look's gate in at most ${P_LIMIT_MS.toLocaleString("en")} ms; late = slower, or failed)`];
  for (const g of c.groups) {
    const p = `P flagged ${g.p.flagged} of ${g.n}, "cannot tell" ${g.p.cannotTell}, late ${g.p.late}, flaws named on drawings or renders ${g.p.onDrawing} (never counted)${g.p.noAnswer ? `, no answer of run P ${g.p.noAnswer}` : ""}`;
    out.push(`  ${g.group.padEnd(10)} ${p}. Shipped rule: ${outcomesLine(g.shipped)}`);
  }
  const same = c.shippedLooks.x === DLOOKS_AI ? "" : `; the data DIFFER from DLOOKS_AI = ${DLOOKS_AI}`;
  out.push(`  shipped looks: ${c.shippedLooks.x} of ${c.shippedLooks.n} AI rows with a flaw that counts (DLOOKS_AI = ${DLOOKS_AI}, the number run P is compared with${same})`);
  const k = c.counts;
  out.push(`  pAi ${k.pAi}, pReal ${k.pReal}, pHard ${k.pHard}, pLate ${k.pLate} of ${c.rows}; uAi ${k.uAi} (AI rows flagged by a shipped look or by P), uFalse ${k.uFalse} (real and unusual real rows: the shipped rule says probably, or P flags)`);
  if (c.noAnswer) out.push(`  ${c.noAnswer} of ${c.rows} rows have no answer of run P; they count as late.`);
  if (c.marksOnReal) out.push(`  Run P read a generator's mark on ${c.marksOnReal} real row(s): marks of the inventory look are not used (one line in looksFromRaw, ai/picture-answer.ts).${c.measured ? " The numbers below still count them; recompute after that line." : ""}`);
  if (c.measured) {
    for (const g of c.measured.groups) out.push(`  with ${c.measured.key}: ${g.group.padEnd(10)} ${outcomesLine(g.outcomes)}`);
    const t = c.measured.test;
    out.push(`  MEASURED["${c.measured.key}"] = { ai: ${t.ai}, aiCannotTell: ${t.aiCannotTell}, real: ${t.real}, realProbably: ${t.realProbably}, hard: ${t.hard}, hardProbably: ${t.hardProbably} }`);
  }
  out.push(`CANDIDATE: ${c.decision}. ${CANDIDATE_CHANGE[c.decision]}`);
  return out;
}

const LOOK_WORDS: Partial<Record<Look, string>> = { hand: "describing look (hand)", confirm: "confirm look (confirm)", inventory: "inventory look (inventory)" };
const LANG_WORDS: Record<Lang, string> = { en: "English", de: "German" };

/** Latency, failures and tokens per look of runs H and V. */
function lookLines(looks: LookStats[]): string[] {
  return looks.flatMap((l) => {
    const time = l.medianMs !== undefined ? `; median ${Math.round(l.medianMs)} ms, p90 ${Math.round(l.p90Ms ?? l.medianMs)} ms` : "";
    return [`  ${LOOK_WORDS[l.look] ?? l.look}: ${l.answered} answered, ${l.failed} without an answer${time}`, ...(l.tokens ? ["  " + tokensLine(l.tokens)] : [])];
  });
}

/** One group of runs H or V: its outcomes, one per line, each with its interval. */
function tallyLines(label: string, t: OutcomeTally, indent: string): string[] {
  return [
    `${indent}${label}`,
    `${indent}  yes          ${interval(t.yes)}`,
    `${indent}  probably     ${interval(t.probably)}`,
    `${indent}  cannot tell  ${interval(t.cannotTell)}`,
    `${indent}  no answer    ${interval(t.noAnswer)}`,
  ];
}

const otherLangsLine = (other: { lang: string; answers: number }[]) =>
  other.length ? [`  In other languages, never mixed in: ${other.map((o) => `${o.answers} answer lines in "${o.lang}"`).join(", ")} (report them with --lang ${other[0]!.lang}).`] : [];

/** The block of run H; it ends with the WORDING line. */
function handLines(h: HandBlock): string[] {
  const out = [`Run H: the reader-started check as it ships (the looks ${HAND_LOOKS.join(" + ")} on the vision model, in parallel, ${LANG_WORDS[h.lang]}; outcome = settle([], answers))`];
  out.push(...lookLines(h.looks));
  out.push(`  answered requests of run H in ${LANG_WORDS[h.lang]}: about ${h.usd.toFixed(4)} $ at list prices (estimate)`);
  for (const g of h.groups) {
    out.push(...tallyLines(`${g.group} (${g.tally.n} pictures)`, g.tally, "  "));
    if (g.standIn) out.push(`    stand-in, run A as the describing look and run C as the confirm look (English): yes ${g.standIn.yes}, probably ${g.standIn.probably}, cannot tell ${g.standIn.cannotTell}${g.standIn.notChecked ? `, no answer ${g.standIn.notChecked}` : ""} of ${g.standIn.n}`);
  }
  const by = h.caughtBy.length ? `; ${h.caughtBy.map((c) => `${c.group} ${interval(c.count)}`).join(", ")}` : "";
  out.push(`  caught (yes or probably on AI rows; a row without an answer counts as not caught): ${interval(h.caught)}${by}`);
  const falseBy = h.falseAlarmBy.length ? `; ${h.falseAlarmBy.map((c) => `${c.group} ${interval(c.count)}`).join(", ")}` : "";
  out.push(`  false alarm (yes or probably on real rows that got an answer): ${interval(h.falseAlarm)}${falseBy}`);
  if (h.notAsked || h.notLoaded) out.push(`  Not counted: ${h.notAsked} pictures not asked in ${LANG_WORDS[h.lang]} yet, ${h.notLoaded} pictures that could not be loaded.`);
  out.push(...otherLangsLine(h.otherLangs));
  out.push(h.gate.verdict === "may-change" ? "WORDING: may change (the owner decides)" : `WORDING: keep (${h.gate.reasons.join("; ")})`);
  return out;
}

const CLIP_RULE_WORDS: Record<ClipRule["rule"], string> = {
  V1: "Rule V1 (a clip takes its strongest frame: yes > probably > cannot tell)",
  V2: "Rule V2 (probably needs two frames with yes or probably; yes needs a generator's mark both looks read in one frame)",
};

/** The block of run V: both rules side by side. */
function clipLines(c: ClipBlock): string[] {
  const out = [`Run V: video clips by their still frames (on every frame the looks ${HAND_LOOKS.join(" + ")} as in run H, ${LANG_WORDS[c.lang]})`];
  out.push(`  frames of the clips asked: ${c.frames.asked} of ${c.frames.total} asked, ${c.frames.notLoaded} could not be loaded, ${c.frames.noAnswer} got no answer from any look`);
  out.push(...lookLines(c.looks));
  out.push(`  answered requests of run V in ${LANG_WORDS[c.lang]}: about ${c.usd.toFixed(4)} $ at list prices (estimate)`);
  for (const rule of c.rules) {
    out.push(`  ${CLIP_RULE_WORDS[rule.rule]}`);
    for (const g of rule.groups) out.push(...tallyLines(`${g.group} (${g.tally.n} clips)`, g.tally, "    "));
    out.push(`    caught (yes or probably on AI clips; a clip without an answer counts as not caught): ${interval(rule.caught)}`);
    out.push(`    false alarm (yes or probably on real clips that got an answer): ${interval(rule.falseAlarm)}`);
  }
  if (c.notAsked || c.notLoaded) out.push(`  Not counted: ${c.notAsked} clips not asked in ${LANG_WORDS[c.lang]} yet, ${c.notLoaded} clips of which no frame could be loaded.`);
  out.push(...otherLangsLine(c.otherLangs));
  out.push("  Commons thumbnails at fixed seconds are not frames grabbed from a playing video, Commons files are not what a platform serves, and categories are what uploaders claim.");
  return out;
}

function decisionLines(r: Report): string[] {
  const text: Record<Decision, string> = {
    off: "DECISION: off. No automatic estimate badge. The reader's switch stays, marked experimental, default off.",
    "second-set": 'DECISION: second-set. The screen passed, and that switches nothing on. Run the second set (--second: 200 real photos, at least 100 of group "x-real").',
    experimental: "DECISION: experimental. The estimate badge stays behind the reader's switch, default off (ESTIMATE_BADGE_DEFAULT stays false).",
    on: "DECISION: on. The estimate badge may be on by default on feeds (the orchestrator sets ESTIMATE_BADGE_DEFAULT in contracts/types.ts).",
  };
  return [
    ...(r.unmeasured ? [`NOT COMPLETE: only ${r.unmeasured} Run again with the same --answers file: answered requests are not asked again.`] : []),
    text[r.decision] + (r.decisionNote ? ` Reason: ${r.decisionNote}.` : ""),
    "News sites: the estimate badge stays off whatever this result is (the ui enforces it).",
    r.marksDecision === "may-show"
      ? 'MARKS: may-show. No generator mark was read on any real row of both sets; the "AI · mark" badge may leave the experimental switch in a later change.'
      : r.marksNote
        ? `MARKS: behind-switch. No generator mark was read on a real row so far, but ${r.marksNote}; the "AI · mark" badge stays behind the experimental switch.`
        : `MARKS: behind-switch. A generator mark was read on ${r.marks.onReal.x} real row(s); the "AI · mark" badge stays behind the experimental switch.`,
  ];
}

// ── the run loop ───────────────────────────────────────────────────────────────────────────────────────────────

export interface Keys {
  /** chat-completions endpoint of the picture model */
  url: string;
  key: string;
  model: string;
  /** run T only: the model of the confirm look. Missing = `OPENAI_CONFIRM_MODEL`. */
  confirmModel?: string;
}

export interface RunDeps {
  fetch: typeof fetch;
  keys: Keys;
  now: () => number;
  append: (file: string, line: string) => void;
  /** the wait after a 429 of the picture host (tests hand in their own); missing = a real timer */
  sleep?: (ms: number) => Promise<void>;
}

export interface RunOptions {
  runs: RunName[];
  answersFile: string;
  maxUsd: number;
  /** runs H and V: the language of the looks (default en) */
  lang?: Lang;
  /** requests (see `keyOf`) that already have an answer and are not sent again */
  skip?: Set<string>;
  /** progress lines */
  out?: (line: string) => void;
}

const USER_AGENT = "picture-eval/1.0";
const MAX_PICTURE_BYTES = 8 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 20_000;
/**
 * Runs H and V: the time limit of every look, as the reader-started check gives it at best (`HAND_DEADLINE_MS` less its 400 ms of
 * margin, `MARGIN_MS` in ai/picture-answer.ts, not exported). A look that is not back in time is aborted and stored as no answer.
 */
export const CHECK_TIMEOUT_MS = HAND_DEADLINE_MS - 400;
/** Run V: at least this long between the starts of two frame downloads (Commons thumbnails; see `download` for its 429). */
export const FRAME_PAUSE_MS = 4_000;

/**
 * Sends the planned requests and appends every answer as one JSON line. Runs A to P: one request after the other. Runs H and V:
 * the looks of one picture (or one frame) leave together and in parallel, as `createPictureAnswerer` sends them.
 * Returns code 3 (answers kept) as soon as the next request (runs H and V: the next looks of one picture) would take the running
 * estimate past `maxUsd`. A request that fails is written down with `error` and the run goes on. Never rejects.
 * Run T sends the confirm model's name to `keys.url` as it is: `main` refuses run T on any endpoint but OpenAI's before it gets here.
 */
export async function run(rows: Row[], opts: RunOptions, deps: RunDeps): Promise<{ code: 0 | 3; answers: Answer[]; usd: number; sent: number }> {
  const api: Api = { url: deps.keys.url, key: deps.keys.key, model: deps.keys.model, fetch: deps.fetch };
  const answers: Answer[] = [];
  const loaded = new Map<string, { image?: string; error?: string }>(); // one download per address and invocation; discarded with this function
  const sleep = deps.sleep ?? realSleep;
  let lastFrame: number | undefined;
  let usd = 0;
  let sent = 0;
  const todo = plan(rows, opts.runs, opts.lang).filter((p) => !opts.skip?.has(keyOf({ run: p.run, look: p.look, id: p.row.id, frame: p.frame, lang: p.lang })));
  // the looks of one check of runs H and V travel together; every other request alone
  const batches: Planned[][] = [];
  for (const p of todo) {
    const prev = batches.at(-1)?.[0];
    if (prev && isCheckRun(p.run) && prev.run === p.run && prev.row.id === p.row.id && prev.frame === p.frame) batches.at(-1)!.push(p);
    else batches.push([p]);
  }
  const load = async (address: string) => {
    let got = loaded.get(address);
    if (!got) {
      try {
        got = { image: await download(address, deps.fetch, sleep) };
      } catch (e) {
        const message = e instanceof Error ? e.message : "unknown error";
        // "picture …" marks an answer line whose picture never reached a model (see `notLoaded`)
        got = { error: message.startsWith("picture ") ? message : `picture not loaded: ${message}` };
      }
      loaded.set(address, got);
    }
    return got;
  };
  for (const batch of batches) {
    const cost = batch.reduce((sum, p) => sum + p.usd, 0);
    if (round4(usd + cost) > opts.maxUsd) {
      opts.out?.(`Stopped: the next request would take the running estimate past ${opts.maxUsd.toFixed(2)} $. ${sent} requests sent, answers kept.`);
      return { code: 3, answers, usd: round4(usd), sent };
    }
    const first = batch[0]!;
    // run V: a new frame waits until FRAME_PAUSE_MS have passed since the last new frame was asked for
    if (first.run === "V" && !loaded.has(first.image)) {
      if (lastFrame !== undefined) {
        const wait = FRAME_PAUSE_MS - (deps.now() - lastFrame);
        if (wait > 0) await sleep(wait);
      }
      lastFrame = deps.now();
    }
    const picture = first.by === "bytes" ? await load(first.image) : { image: first.image };
    const before = sent;
    const done = await Promise.all(
      batch.map(async (p): Promise<Answer> => {
        const asked: Api = p.run === "T" ? { ...api, model: deps.keys.confirmModel || OPENAI_CONFIRM_MODEL } : api;
        const answer: Answer = { run: p.run, look: p.look, id: p.row.id, ...(p.frame !== undefined ? { frame: p.frame } : {}), ...(p.lang ? { lang: p.lang } : {}), model: asked.model };
        if (picture.error !== undefined || picture.image === undefined) {
          answer.error = redact(picture.error ?? "picture not loaded", deps.keys.key).slice(0, 200);
          return answer;
        }
        const t0 = deps.now();
        usd += p.usd; // counted when the request leaves, answered or not
        sent++;
        try {
          const got = isCheckRun(p.run)
            ? await rawLook(asked, p.look as HandLook, picture.image, p.lang ?? "en", { timeoutMs: CHECK_TIMEOUT_MS })
            : await rawLook(asked, p.look as Exclude<Look, "hand">, picture.image, "en");
          answer.raw = got.text;
          answer.ms = deps.now() - t0;
          if (got.usage) answer.usage = got.usage;
        } catch (e) {
          answer.error = redact(e instanceof Error ? e.message : "unknown error", deps.keys.key).slice(0, 200);
        }
        return answer;
      }),
    );
    for (const answer of done) {
      answers.push(answer);
      deps.append(opts.answersFile, JSON.stringify(answer));
    }
    if (Math.floor(sent / 25) > Math.floor(before / 25)) opts.out?.(`  ${sent} of ${todo.length} requests sent, about ${usd.toFixed(4)} $ (estimate)`);
  }
  return { code: 0, answers, usd: round4(usd), sent };
}

/**
 * A 429 from the picture host: how often its wait is kept, the wait when it names none, and the longest wait accepted.
 * Measured 2026-12-10: upload.wikimedia.org answers 429 with `retry-after: 10` after about ten video frames it had to make new.
 */
const MAX_PICTURE_WAITS = 4;
const DEFAULT_PICTURE_WAIT_S = 15;
const MAX_PICTURE_WAIT_S = 60;
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The picture as a data URL, read into memory. Nothing is written. A 429 is asked again after the wait the server names. */
async function download(url: string, fetcher: typeof fetch, sleep: (ms: number) => Promise<void> = realSleep): Promise<string> {
  const get = () => fetcher(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  let res = await get();
  for (let again = 0; res.status === 429 && again < MAX_PICTURE_WAITS; again++) {
    const asked = Number(res.headers.get("retry-after"));
    await sleep((Number.isFinite(asked) && asked > 0 ? Math.min(asked, MAX_PICTURE_WAIT_S) : DEFAULT_PICTURE_WAIT_S) * 1000 + 1_000);
    res = await get();
  }
  if (!res.ok) throw new Error(`picture ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (!data.length || data.length > MAX_PICTURE_BYTES) throw new Error("picture empty or too large");
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  const mime = /^image\/(jpeg|png|webp)$/.test(type) ? type : /\.png(\?|$)|format=png/i.test(url) ? "image/png" : /\.webp(\?|$)|format=webp/i.test(url) ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${data.toString("base64")}`;
}

const redact = (text: string, key: string) => (key ? text.split(key).join("[key]") : text);

// ── the command line ───────────────────────────────────────────────────────────────────────────────────────────

export interface MainDeps {
  fetch: typeof fetch;
  readEnv: () => Record<string, string>;
  out: (line: string) => void;
  append: (file: string, line: string) => void;
  /** the waits of run V and after a 429 of the picture host (tests hand in their own); missing = a real timer */
  sleep?: (ms: number) => Promise<void>;
}

const USAGE = "usage: npx tsx ai/dev/measure-pictures.ts --set <file.jsonl> [--runs A,B,C,T,G,P,H,V] [--lang en|de] [--pipeline B|C|T] [--confirm-model <name>] [--second <file.jsonl>] [--offline] [--answers <file>] [--max-usd <n>] [--limit <n>] [--json <file>] [--yes]";
const OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions";
const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";

/** Returns the exit code: 0 done (or plan only) · 1 bad call or no key · 2 the plan is over `--max-usd`, nothing sent · 3 stopped at `--max-usd`, answers kept. */
export async function main(argv: string[], deps: MainDeps): Promise<number> {
  const value = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const setFile = value("--set");
  if (!setFile) {
    deps.out(USAGE);
    return 1;
  }
  const runs = (value("--runs") ?? "A,B").split(",").map((r) => r.trim().toUpperCase());
  if (!runs.length || runs.some((r) => !RUNS.includes(r as RunName))) {
    deps.out(`unknown run in --runs ${runs.join(",")} (known: ${RUNS.join(", ")})`);
    return 1;
  }
  const pipeline = value("--pipeline")?.trim().toUpperCase();
  if (pipeline !== undefined && !SECOND_LOOKS.includes(pipeline as SecondLook)) {
    deps.out(`unknown pipeline in --pipeline ${pipeline} (known: ${SECOND_LOOKS.join(", ")})`);
    return 1;
  }
  const maxUsd = Number(value("--max-usd") ?? "0.60");
  const limit = value("--limit") === undefined ? Infinity : Number(value("--limit"));
  if (!(maxUsd >= 0) || !(limit > 0)) {
    deps.out("--max-usd and --limit need a number");
    return 1;
  }
  const lang = (value("--lang") ?? "en").trim().toLowerCase() as Lang;
  if (!LANGS.includes(lang)) {
    deps.out(`unknown language in --lang ${lang} (known: ${LANGS.join(", ")})`);
    return 1;
  }
  const offline = argv.includes("--offline");
  // The other runs were measured in English and their lines carry no language: a German request of them would be stored as theirs.
  if (!offline && lang !== "en" && runs.some((r) => !isCheckRun(r as RunName))) {
    deps.out(`--lang ${lang} applies to runs H and V only; the other runs are asked in English. Nothing was sent. Ask them in a call of their own.`);
    return 1;
  }
  // Default under the temp folder of this run (the orchestrator sets TMPDIR to its scratchpad).
  const answersFile = value("--answers") ?? join(process.env.TMPDIR || tmpdir(), "contra-picture-answers.jsonl");

  let rows: Row[];
  let second: Row[] = [];
  try {
    rows = parseRows(readFileSync(setFile, "utf8")).slice(0, limit);
    const secondFile = value("--second");
    if (secondFile) second = parseRows(readFileSync(secondFile, "utf8")).slice(0, limit);
    const twice = second.find((s) => rows.some((r) => r.id === s.id));
    if (twice) throw new Error(`id ${twice.id} is in both files`);
  } catch (e) {
    deps.out(`cannot read the picture list: ${e instanceof Error ? e.message : "unknown error"}`);
    return 1;
  }
  const stored = existsSync(answersFile) ? parseAnswers(readFileSync(answersFile, "utf8")) : [];
  const report = (answers: Answer[]) => {
    const r = score(answers, rows, second, { second: pipeline as SecondLook | undefined, lang });
    for (const line of render(r)) deps.out(line);
    const jsonFile = value("--json");
    if (jsonFile) deps.append(jsonFile, JSON.stringify(r));
  };

  if (offline) {
    deps.out(`Offline: no request. ${stored.length} stored answers from ${answersFile}.`);
    report(stored);
    return 0;
  }

  // Run T: a stored answer is the answer of the confirm model that gave it. With another --confirm-model it would be skipped as
  // "already answered" and reported as the new model's (the key of an answer is run, look and id). Refused instead.
  const confirmModel = value("--confirm-model") || OPENAI_CONFIRM_MODEL;
  const otherT = runs.includes("T") ? stored.find((a) => a.run === "T" && typeof a.raw === "string" && a.model !== undefined && a.model !== confirmModel) : undefined;
  if (otherT) {
    deps.out(`${answersFile} holds run T answers from ${otherT.model}, and this call names ${confirmModel} as the confirm model. Nothing was sent. Use another --answers file for another confirm model.`);
    return 1;
  }

  // The plan: what is not answered yet.
  const skip = new Set(stored.filter((a) => typeof a.raw === "string").map(keyOf));
  const all = [...rows, ...second];
  const todo = plan(all, runs as RunName[], lang).filter((p) => !skip.has(keyOf({ run: p.run, look: p.look, id: p.row.id, frame: p.frame, lang: p.lang })));
  const usd = estimateUsd(todo);
  const clipRows = all.filter((r) => r.frames);
  const clipNote = clipRows.length ? ` (${clipRows.length} of them clips with ${clipRows.reduce((n, r) => n + r.frames!.length, 0)} frames, asked by run V only)` : "";
  deps.out(`Plan: ${rows.length} rows${second.length ? ` + ${second.length} rows of the second set` : ""}${clipNote}, runs ${runs.join(", ")}.`);
  for (const run of RUNS) {
    const mine = todo.filter((p) => p.run === run);
    if (!mine.length) continue;
    if (!isCheckRun(run)) {
      deps.out(`  run ${run}: ${mine.length} requests × ${USD_PER_REQUEST[run].toFixed(4)} $ (estimate)`);
      continue;
    }
    const what = run === "V" ? `${new Set(mine.map((p) => `${p.row.id}#${p.frame}`)).size} frames of ${new Set(mine.map((p) => p.row.id)).size} clips` : `${new Set(mine.map((p) => p.row.id)).size} pictures`;
    const perLook = HAND_LOOKS.map((look) => `${mine.filter((p) => p.look === look).length} × ${USD_PER_LOOK[look].toFixed(4)} $ ${look}`).join(", ");
    deps.out(`  run ${run} in ${LANG_WORDS[lang]}: ${mine.length} requests for ${what} (${perLook}), about ${estimateUsd(mine).toFixed(4)} $ (estimate)`);
  }
  if (skip.size) deps.out(`  ${skip.size} answers are already in ${answersFile} and are not asked again (use another --answers file to ask again).`);
  deps.out(`  ${todo.length} requests, about ${usd.toFixed(4)} $ at list prices (estimate; ceiling --max-usd ${maxUsd.toFixed(2)} $). Answers go to ${answersFile}.`);
  if (usd > maxUsd) {
    deps.out(`The plan is over --max-usd. Nothing was sent.`);
    return 2;
  }
  if (!argv.includes("--yes")) {
    deps.out("Nothing was sent. Add --yes to send these requests.");
    return 0;
  }

  // The ONE place that reads keys.
  const env = deps.readEnv();
  // Same order as a build (scripts/env.mjs `withCloudDefaults`): an explicit VISION_API_URL, else the provider FEDO_CLOUD names, else
  // OpenRouter when its key is there, else OpenAI. A provider key only ever goes to its own provider's address.
  const openAiFirst = String(env.FEDO_CLOUD ?? "").toLowerCase() === "openai" && !!env.OPENAI_API_KEY;
  const url = env.VISION_API_URL || (openAiFirst ? OPENAI_CHAT : env.OPENROUTER_API_KEY ? OPENROUTER_CHAT : env.OPENAI_API_KEY ? OPENAI_CHAT : "");
  const own = providerOf(url) === "openai" ? env.OPENAI_API_KEY : providerOf(url) === "openrouter" ? env.OPENROUTER_API_KEY : "";
  const key = env.VISION_API_KEY || own || "";
  if (!url || !key) {
    deps.out("No picture model is set up: .env needs VISION_API_URL and VISION_API_KEY, or OPENROUTER_API_KEY, or OPENAI_API_KEY. Nothing was sent.");
    return 1;
  }
  // Run T names an OpenAI model: on any other endpoint the request could only fail, or reach a model nobody chose.
  if (runs.includes("T") && providerOf(url) !== "openai") {
    deps.out("Run T needs the picture model on api.openai.com (the confirm model is an OpenAI model). Nothing was sent. Leave T out of --runs, or point VISION_API_URL at OpenAI.");
    return 1;
  }
  // Run P asks with reasoning_effort "low": that field exists only on OpenAI's endpoint, elsewhere the run would measure another request.
  if (runs.includes("P") && providerOf(url) !== "openai") {
    deps.out("Run P needs the picture model on api.openai.com (the effort field exists only there). Nothing was sent. Leave P out of --runs, or point VISION_API_URL at OpenAI.");
    return 1;
  }
  const keys: Keys = { url, key, model: modelFor(url, "vision", env.VISION_MODEL, DEFAULT_MODEL), confirmModel };
  const say = (line: string) => deps.out(redact(line, key));
  const done = await run(all, { runs: runs as RunName[], answersFile, maxUsd, lang, skip, out: say }, { fetch: deps.fetch, keys, now: Date.now, append: deps.append, ...(deps.sleep ? { sleep: deps.sleep } : {}) });
  say(`${done.sent} requests sent, about ${done.usd.toFixed(4)} $ at list prices (estimate).`);
  report([...stored, ...done.answers]);
  return done.code;
}

/** Reads `.env` the way ai/dev/run-media.ts does (file first; OPENROUTER_API_KEY from the shell only with FEDO_ALLOW_SHELL_KEY=1). Never prints a value. */
function readEnvFile(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ["VISION_API_URL", "VISION_API_KEY", "VISION_MODEL"]) if (process.env[name]) env[name] = process.env[name]!;
  if (process.env.FEDO_ALLOW_SHELL_KEY === "1" && process.env.OPENROUTER_API_KEY) env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
  if (existsSync(".env")) {
    for (const line of readFileSync(".env", "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && m[2]) env[m[1]!] = m[2];
    }
  }
  return env;
}

function median(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The 90th percentile by nearest rank: the smallest value that at least 90 % of the values do not exceed. */
export function p90(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.9 * sorted.length) - 1]!;
}

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

// Only when started as a script. Importing this file (the test does) runs nothing above this line.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2), { fetch, readEnv: readEnvFile, out: (line) => console.log(line), append: (file, line) => appendFileSync(file, line + "\n") }).then((code) => process.exit(code));
}
