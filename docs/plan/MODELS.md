# Modelle und APIs – Vergleich (Stand 2026-12-04)

Preise aus der Live-Modellliste von OpenRouter (`/api/v1/models`, abgerufen 2026-12-04), sonst mit Quelle.
**UNGEPRÜFT** = nur aus Suchsnippets oder Drittseiten. Alle Qualitäts- und Kalibrierungsaussagen sind
Herstellerangaben, bis `eval/` sie auf unserem Gold-Set misst (Team A, Welle 3).

## 1. Decision-Modelle (für die 16 Ja/Nein-Fragen pro Post)

Annahme pro Post: 7 Aufrufe × 600 Input-Tokens. Bei Chat-Modellen alternativ 1 JSON-Aufruf (900 in / 200 out).

| Modell | $ pro 1M in / out | pro 1.000 Posts | Bemerkung |
|---|---|---|---|
| **Jev 1.13 / 1.14** (`~typesafe/jev-latest`) – heute im Einsatz | 0,042 / 0 | **0,18 $** | gibt Wahrscheinlichkeiten direkt zurück; Kalibrierung laut Hersteller nur aggregiert; Latenz 70–500 ms UNGEPRÜFT |
| `perplexity/pplx-decider-flash-v1.2` (v1.3 aktuell `:free`) | 0,01 / 0 | 0,04 $ | Kandidat für den A/B-Test |
| `openai/gpt-6-luna-decisions` | 0,10 / 0 | 0,42 $ | OpenAIs Decision-Modell; Wahrscheinlichkeiten laut einer Analyse selbstberichtet, nicht kalibriert (UNGEPRÜFT) |
| `google/gemini-decision-1` | 0,10 / 0 | 0,42 $ | nimmt auch Bild, Audio, **Video**; Websuche optional 0,014 $/Aufruf |
| `liquid/d1.2` · `microsoft/microsoft-decision-1.1` | 0,02 · 0,042 / 0 | 0,08 · 0,18 $ | |
| `parallel/decisions-fast` | 0,001 $ pro Request | ~1 $ | web-gestützt, Kandidat für einfache Fact-Checks |
| **Mistral** | – | – | **kein Decision-Modell**; Classifier Factory ist eingestellt; Moderation 2 gratis, aber falsches Problem; Mistral Small 4 ohne Logprobs auf OpenRouter (1 JSON-Aufruf ≈ 0,26 $) |
| OpenAI Chat (gpt-5-nano / gpt-5-mini) | 0,05/0,40 · 0,25/2,00 | 0,13 · 0,63 $ (1 Aufruf, ohne versteckte Reasoning-Tokens) | keine Logprobs auf OpenRouter → keine echten Wahrscheinlichkeiten |
| gemini-3.1-flash-lite (Chat) | 0,25 / 1,50 | 0,53 $ (1 Aufruf) | |

**Fazit:** Jev ist schon das Günstigste mit nativen Wahrscheinlichkeiten. Mistral bietet nichts Vergleichbares.
OpenAI und Google haben Decision-Modelle, die mehr als doppelt so teuer sind. Vor jedem Wechsel muss auf unserem
Gold-Set gemessen werden: Jev vs. `pplx-decider-flash` vs. `gpt-6-luna-decisions` vs. `gemini-decision-1`.

## 2. Web-gestützter Fact-Check (≤ 15 s)

| Option | Preis | Suchlatenz | Quelle |
|---|---|---|---|
| OpenRouter Web-Plugin, Engine **Parallel** (turbo/fast) | 0,001 $ / Suche | ~200–550 ms | openrouter.ai/docs/guides/features/plugins/web-search |
| OpenRouter Web-Plugin, Engine **Exa** (fast) | 0,007 $ / Suche | ~450 ms | dito |
| OpenRouter Web-Plugin, native Suche (OpenAI/Claude · Gemini) | 0,01 · 0,014 $ | UNGEPRÜFT | ORm |
| Perplexity `sonar` über OpenRouter | 1/1 $ pro 1M + 0,005 $ | 2,4–5,9 s bis erstes Token (UNGEPRÜFT) | bei Perplexity direkt eingestellt → nur Fallback |
| OpenAI Web-Search-Tool direkt | 10 $ / 1.000 + Tokens | – | developers.openai.com/api/docs/pricing |
| Gemini Grounding direkt | 5.000 gratis/Monat, dann 14 $ / 1.000 | – | aistudio.google.com/docs/pricing |
| Exa · Tavily direkt | 7 $ / 1.000 · 0,008 $/Credit | – | exa.ai/pricing · tavily.com/pricing |

**Wahl für die Demo:** `gemini-3.1-flash-lite` + `plugins:[{id:"web", engine:"parallel"}]` (Fallback: Exa fast).
Etwa 0,0015–0,0075 $ pro Prüfung. Gesamtlatenz geschätzt 5–8 s, Messung folgt in `eval/`.
Quellen-Links nur aus den Such-Annotationen übernehmen, nie vom Modell geschriebene URLs.

## 3. KI-erzeugte Bilder und Videos

| Option | Preis | Video | Bemerkung |
|---|---|---|---|
| Plattform-Labels (TikTok AI-Label, Meta „AI info“) | gratis | ja | höchste Priorität, steht schon in TikToks Item-JSON |
| **C2PA** im Browser: `@contentauth/c2pa-web` 0.17.3 (WASM) | gratis | – | die meisten Feed-Bilder haben kein Manifest (X entfernt es laut Sekundärquellen, UNGEPRÜFT) |
| **Sightengine** `genai` | Free: 2.000 Ops/Monat (max. 500/Tag); 29 $/Monat für 10.000 | ja (eigenes Modell, 0,5–2 fps) | bester Zweit-Key für die Demo |
| AI or Not | 5 $/Monat für 500 Bilder + 1.000 s Video | ja | |
| Hive | Contact Sales | ja | für Demo zu langsam zu bekommen |
| Reality Defender | 50 Scans/Monat gratis, nur Bild (UNGEPRÜFT) | nein | |
| Vision-LLM (heute: gemini-3.1-flash-lite) | ~0,28 $ / 1.000 Bilder | nativ | Benchmark (arXiv 2608.30210): bis 92,8 % balanced accuracy auf Porträts, aber **schlecht kalibriert** → nur als schwaches Signal, gedeckelt |

## 4. Vision-Modelle über OpenRouter

| Modell | $ pro 1M in/out | natives Video |
|---|---|---|
| gemini-3.1-flash-lite (heute) | 0,25 / 1,50 | ja (auch Audio) |
| gemini-3.5-flash-lite · gemini-3.8-flash | 0,30/2,50 · 0,825/4,125 | ja |
| qwen3.5-flash · qwen3.8-flash | 0,065/0,26 · 0,15/0,47 | ja |
| gpt-5-nano · gpt-5-mini | 0,05/0,40 · 0,25/2,00 | nein |
| claude-haiku-5.5 | 0,10 / 0,50 | nein |
| mistral-small-2603 · pixtral-large | 0,15/0,60 · 2/6 | nein |

Gemini 3.x: 1.120 Tokens pro Bild (280 bei niedriger Auflösung), 70 Tokens pro Video-Frame.
Video über OpenRouter als `video_url` oder base64.

## 5. Empfehlung (ein OpenRouter-Key, optional ein Sightengine-Key)

1. **Text-Signale:** Jev bleiben (`~typesafe/jev-latest`), A/B gegen `pplx-decider-flash` auf dem Gold-Set.
2. **Bild/Audio/Video-Verständnis:** gemini-3.1-flash-lite bleiben; Video-Frames als zusätzliche Bilder.
3. **Fact-Check:** flash-lite + Web-Plugin (Parallel fast, Fallback Exa fast), hartes Timeout 14 s.
4. **KI-Medien:** Plattform-Label → C2PA → Sightengine (falls Key) → Vision-LLM, immer als „Hinweise“ formuliert.
5. **Kostenrahmen Demo:** Text ~0,2 $ / 1.000 Posts, Bilder ~0,3 $ / 1.000, Fact-Check ~0,002–0,008 $ pro Klick.
