# Fedo evaluation

Run commands from the repository root using the existing Node dependencies.

```sh
npx tsx eval/run.ts --analyzer=local
npx tsx eval/run.ts --analyzer=local --dataset=eval/gold/regression.jsonl --out=eval/reports/regression.json
npx tsx eval/run-topics.ts
npx tsx eval/run-factcheck.ts --offline
node --import tsx --test eval/test/*.test.ts
npx tsc --noEmit -p eval/tsconfig.json
```

The first command evaluates the 15 text signals at 0.50, prints Markdown and saves the predictions and metrics in a timestamped JSON file. The local analyzer uses `createAnalyzer({ mode: "mock" })`. Local evaluation needs only the post text and local files.

## Gold files

Use UTF-8 JSON Lines, one object per nonblank line, with unique IDs within each file. Embedded newlines in strings use JSON escapes.

| File | Unit | Fields and meaning |
|---|---|---|
| `gold/core.jsonl` | Synthetic social post | `id`, `lang` (en/de), `platform` from the FeedItem contract, `text`, optional `quotedText`, `labels`, optional `level`, `topics`, optional `note`. Each text key has a 0 (absent) or 1 (present). Every post has at least one of the contract's `TOPIC_KEYS`. |
| `gold/regression.jsonl` | Original CI case | Same layout, with partial labels and the original `hashtags`. An omitted label means unannotated. An empty topic list means the topics were unannotated. |
| `gold/claims.jsonl` | Single claim or subjective statement | `id`, `lang`, `claim`, `expected` (supported, unsupported or unverifiable), `note` giving the rationale. There are 20 established supported facts, 20 contradicted claims and eight subjective or inaccessible statements. |
| `gold/media.jsonl` | One image with documented provenance | `id` (unique string), `url` (image URL), `expected` (ai or real), `source` (provenance supporting that label), `license` (applicable reuse terms). The file is empty pending licensed, provenance-checked examples. The picture measurement of 2026-12-09 (120 Commons pictures, raw answers and report) is in `pictures/`, see `pictures/README.md`. |

The core comprises 128 original posts. Each signal has at least four positives and four explicitly identified hard negatives. Each of those groups includes both languages. Fixtures describe imagined situations. Their figures, prices and mock reports provide examples of wording. Claims about the world for fact-check evaluation live in the separate claims file.

Labels describe techniques in the author's own wording. For example, an account of violence with a named source can be political content without using fear to persuade. Personal receipts, named statistics and neutral prices test the boundary of the unsourced-claim signal. The AI-text label concerns formulaic style only. The optional level is a nonempty array of acceptable intensities from `none`, `low`, `medium` and `high`. Omit it when the intensity has no gold annotation.

Regenerate the 15 non-Jev-only cases directly from the existing assertions. The converter preserves required hits, explicit rejections, quotes and allowed levels.

```sh
npx tsx eval/convert-regression.ts
```

## Model comparison

```sh
npx tsx eval/run.ts --analyzer=jev --limit=20 --concurrency=4
npx tsx eval/run.ts --analyzer=llm --model=openai/gpt-5-nano --dataset=eval/gold/core.jsonl --out=eval/reports/chat.json
```

Cloud modes send selected posts to the configured endpoint and may incur costs. Environment variables take precedence over root `.env` entries as in the original evaluation script. Supply `JEV_API_URL` and `JEV_API_KEY` for a custom endpoint. An `OPENROUTER_API_KEY` supplies the OpenRouter defaults. Jev uses the Decisions endpoint and the LLM uses the chat-completions endpoint. An explicit `--model` overrides the URL's `#model` fragment. The runner selects the matching OpenRouter endpoint when the environment specifies the other OpenRouter API. Custom endpoints must match the requested mode.

The default concurrency is four **posts**. Jev can issue several internal requests per post. `--limit=N` selects the first N records in file order. Use the same items when comparing models. Rows keep their input order across concurrent runs.

Cache files under `.cache/` depend on the analyzer, effective model, endpoint, analyzer/contract source fingerprint and full analyzer input. Gold annotations are joined again on each run, so a corrected label can reuse its prediction. Each fresh observation is written atomically. Cloud-to-local fallbacks appear as such in the report and remain eligible for retry. A provider can update a model at an unchanged name. For a fresh measurement after such an update, use a versioned model or clear the prediction cache.

Each JSON report includes dataset and engine hashes, model, item IDs, gold labels, raw signal scores, source, status, predicted/allowed levels, cache hits, and elapsed milliseconds. No credentials or endpoint strings are stored in the report. Predictions with insufficient coverage or a cloud-to-local fallback contribute to coverage counts and the level matrix's missing column. Signal metrics use only labelled, returned scores from the requested analyzer with sufficient coverage. The per-signal `n` is this denominator.

## Reading the numbers

- Precision, recall and F1 use an inclusive threshold. A zero denominator on a nonempty sample yields zero. The best-F1 sweep evaluates all distinct returned scores, groups ties and chooses the highest threshold among equal maxima. The sweep measures in-sample performance. Validate a selected threshold on separate data.
- Brier is mean squared probability error. Binary log loss uses natural logs and floors the probability assigned to the observed outcome at 1e-15. ROC-AUC uses average ranks for ties and needs both classes. Empty samples and undefined quantities appear as `null` in JSON and a dash in Markdown.
- ECE weights the absolute gap between the mean score and fraction positive in each of ten equal-width bins by bin size. The last bin includes 1.0. Markdown shows pooled reliability across all scored signal/item pairs. JSON includes a reliability table per signal. Macro F1 gives equal weight to signals with gold positives. Macro calibration gives equal weight to each signal with observations. Rare positives can coexist with a small pooled ECE and poor recall.
- Level confusion rows are allowed gold sets and columns are predicted levels. A multi-level annotation contributes exactly one count. The accepted total credits any member of the allowed set.
- End-to-end analyzer latency uses elapsed wall time and linearly interpolated empirical p50/p90. Original timings include historical observations read from cache. Fresh latency includes only analyzer calls in this run. Node timings do not measure browser main-thread tasks.
- The cost column uses the rounded planning rates in `docs/plan/MODELS.md` §1 (USD per 1,000 posts). That document assumes seven 600-input-token decision requests or one chat request with 900 input and 200 output tokens. Fresh attempts, including fallbacks, contribute to the estimate. Cache hits cost zero additional requests. Unlisted prices are unknown. Actual token usage and invoices require provider data.

## SemEval imports

Supply a separately obtained labelled split. The importer reads local files. These commands illustrate input paths to replace with the paths on your machine.

```sh
npx tsx eval/import.ts 2020 --articles=ARTICLE_DIR --labels=TC_TSV --out=eval/gold/import-2020.jsonl
npx tsx eval/import.ts 2023 --lang=de --articles=ARTICLE_DIR --labels=PARAGRAPH_TSV --out=eval/gold/import-de.jsonl
npx tsx eval/import.ts 2024 --lang=en --labels=MEME_JSON --out=eval/gold/import-memes.jsonl
```

| Task | Expected layout | Evaluated unit |
|---|---|---|
| SemEval-2020 Task 11, technique classification | `ARTICLE_DIR/article<ID>.txt` plus a headerless TSV with `article ID TAB technique TAB start TAB end`. Alternatively give a labels directory of per-article `*TC.labels` files. Offsets are zero-based, end-exclusive Unicode code points in the unchanged UTF-8 article. A comma inside a compound technique name is part of that label. | Whole article with the union of its annotated span techniques. Only articles represented in the annotations are imported. |
| SemEval-2023 Task 3, subtask 3 | One language per run. `article<ID>.txt` contains one paragraph per physical line. A headerless TSV gives `article ID TAB 1-based paragraph number TAB comma-separated techniques`. Physical line numbering includes blank lines. For exports numbered after blank lines are removed, pass `--nonempty-paragraphs`. A missing or empty technique field represents an explicitly supplied empty list. | One row per annotated paragraph. Multiple records for the same paragraph combine. Misaligned references to empty or missing paragraphs fail. |
| SemEval-2024 Task 4 | A JSON array of labelled objects with string or numeric `id`, nonempty `text` and a string array `labels`. Use a text-labelled split for text evaluation. Other metadata and image files are unused. | One meme's transcribed text. Image-only evidence requires a separate evaluation. |

The commented table in `mapping.ts` defines each crosswalk, including the 23 paragraph techniques. A null mapping means the technique alone gives insufficient evidence for a Fedo signal. Original technique names are retained in the note. Unknown names stop the import for review. All imports use platform `web` and leave topics and intensity unannotated.

Imports default to mapped positives only. This supports checking recall of a proxy technique. For an exhaustively annotated split, `--proxy-negatives` sets absent *mapped* signals to zero, enabling a closed-world precision/F1 comparison against that projection. The research taxonomies cover only part of Fedo's definitions. Keep proxy scores separate from hand-labelled scores, retain the original split boundaries and check each dataset's reuse terms. Unit tests use inline synthetic samples. Full research releases were unavailable for offline verification.

## Fact-checks and topics

`run-factcheck.ts` uses `createFactChecker`, enforces a 15-second deadline per claim, and times the full call. With the web checker installed, configure `FACTCHECK_API_URL`, `FACTCHECK_API_KEY`, optional `FACTCHECK_MODEL` and `FACTCHECK_SEARCH_ENGINE`, or supply the OpenRouter key. `--offline` forces mock mode. Each status has its own count. Per-class accuracy divides correct verdicts by web answers in that class. A web verdict of unverifiable can be correct. Offline, error and timeout states supply no verdict evidence. The deadline share divides web answers within 15 seconds by **all** attempts. Mean latency covers all attempts. Confidence calibration compares confidence in the returned verdict with whether it matched gold. The offline placeholder therefore has zero answered claims and undefined accuracy and calibration.

`run-topics.ts` evaluates each contract topic one-vs-rest at 0.50 on items with topic annotations. It reports per-topic F1, gold support, and macro F1 across represented topics. An empty classifier output predicts no topics and misses each gold topic on that item. Both runners accept `--dataset=PATH`.

## Fitting calibration

```sh
npx tsx eval/calibrate.ts --report=eval/reports/chat.json --out=eval/reports/chat-fit.json
```

The default output is `ai/calibration.json`. Use a separate output for experiments. Each curve requires at least 30 labelled, scored items and both binary outcomes. The fitter groups tied raw scores, then applies weighted pool-adjacent-violators regression in ascending score order. The table stores distinct input scores `x`, monotone fitted probabilities `y`, observation counts `n` and report provenance.

`loadCalibration()` reads the bundled table synchronously. `calibrate(key, score)` interpolates linearly between knots, extends endpoint values outside the fitted range and returns the input for a missing curve. `applyCalibration(result)` copies signal scores and preserves the other result fields. The shipped table is identity. Runtime integration belongs to the organizer's feature flag.

A fit on this small, single-author synthetic set can overfit its wording and class frequencies. Keep fit and assessment items disjoint (group related source articles or memes together). Assess reliability and sample counts on held-out material from the intended languages, platform mix and model before enabling a table for users.
