# Fedo Shield v0.3 – Agenten-Plan

Stand: 2026-12-04 · Branch `feat/buddy-factcheck-platforms` · Status: **Entwurf, wartet auf Freigabe**

Dieser Plan legt fest, wer was baut, in welcher Reihenfolge, und woran der Organisator jeden Schritt misst.
Er ist für Menschen und Agenten gleichermaßen geschrieben: Jeder Team-Agent bekommt seinen Abschnitt als Auftrag.

---

## 1. Mission: woran sich jede Entscheidung messen lassen muss

**Ziel:** Menschen merken *während* sie scrollen, mit welchen Techniken, Behauptungen und synthetischen Medien
ihr Feed arbeitet, und sehen über Wochen, *was* ihnen der Algorithmus serviert. Ergebnis: bewussterer Konsum,
mehr Transparenz, weniger Wirkung von Manipulation und Bots.

**Die fünf Leitplanken** (stehen über jedem Feature):

| # | Leitplanke | Konkret heißt das |
|---|---|---|
| M1 | **Techniken, keine Meinungen** | Fedo sagt nie „falsch“ oder „Fake“ über eine Meinung. Fact-Check bewertet nur *prüfbare Behauptungen* und zeigt immer die Quellen. |
| M2 | **Hinweis, nie Zensur** | Nichts wird versteckt. Dimmen, Banner, Buddy-Hinweis: alles mit einem Klick weg. |
| M3 | **Ehrliche Zahlen** | Jede angezeigte Prozentzahl hat eine Herkunft (Modell, Detektor, Plattform-Label) und ist kalibriert oder als „unkalibriert“ markiert. „Nicht prüfbar“ ist eine gültige Antwort. |
| M4 | **Privat by default** | Lokal-Modus schickt nichts weg. Cloud nur nach Opt-in und nur das analysierte Element, nie Browserverlauf. Dashboard-Daten bleiben im Browser. |
| M5 | **Live oder gar nicht** | Ein Hinweis, der kommt, nachdem der Post weggescrollt ist, existiert für den Nutzer nicht. |

**Nicht-Ziele für v0.3:** native Mobile-Apps, Deepfake-Forensik, Bewertung von Accounts als Personen, Server mit Nutzerdaten.

---

## 2. Live-Budgets: was der Organisator nach jedem Merge prüft

Gemessen auf dem M4, Cloud-Modus, gleiche Methode wie in `README.md` → „How we tested it“.

| Pfad | Budget | heute gemessen | Wer misst |
|---|---|---|---|
| Sichtbares Feedback („analysiert…“) nach Post im Viewport | ≤ 100 ms | sofort | UI |
| Text-Post, Ergebnis | p50 ≤ 0,6 s · p90 ≤ 1,5 s | ~0,4 s | Eval |
| Bild-Post inkl. Bildtext | p90 ≤ 4 s (hart: 4 s Cap) | ~1,4 s | Eval |
| Video, erster Score | ≤ 6 s nach Play | ~5–6 s | Eval |
| KI-Banner Bild | p90 ≤ 4 s | – | Truth |
| KI-Banner Video (Frames) | ≤ 8 s nach Play | – | Truth |
| **Fact-Check** | **hart ≤ 15 s**, Ziel p50 ≤ 7 s; danach „Nicht prüfbar (Zeitlimit)“ | – | Truth |
| Content-Script Main-Thread | keine Long Task > 50 ms durch Fedo | – | UI + Platforms |
| Netz-Last pro Post | ≤ 1 Text-Request-Bündel + ≤ 1 Vision-Request, Fact-Check nur auf Klick | – | Organisator |
| Kosten | ≤ Zielwert pro 1.000 Posts (wird nach Modellvergleich gesetzt, `docs/plan/MODELS.md`) | – | Eval |

**Regel:** Ein Feature, das ein Budget reißt, wird nicht gemerged, sondern hinter ein Feature-Flag gelegt
(standardmäßig aus), bis es passt.

---

## 3. Organisation

```
                        ┌──────────────────────────────────────────────┐
                        │  ORGANISATOR (Haupt-Session)                 │
                        │  Plan · contracts/ · Glue · Merge-Reihenfolge │
                        │  Live-Guard  ·  Mission-Guard  ·  Gates       │
                        └───────┬──────────────────────────────┬───────┘
                                │ Aufträge (Briefs)            │ Reviews
     ┌──────────────┬───────────┼──────────────┬───────────────┐     ┌──────────────────────┐
     ▼              ▼           ▼              ▼               ▼     │ REVIEW-ZELLE         │
 ┌────────┐   ┌──────────┐ ┌──────────┐  ┌───────────┐  ┌──────────┐ │ Cross-Model-Review   │
 │ A Eval │   │ B Buddy  │ │ C Truth  │  │ D Platt-  │  │ E Aware- │ │ Adversarial Review   │
 │ & Kali-│   │ UI       │ │ Services │  │ formen    │  │ ness-    │ │ Accessibility Audit  │
 │ brier. │   │          │ │          │  │           │  │ Dashboard│ │ Reality Check (Claims)│
 └────────┘   └──────────┘ └──────────┘  └───────────┘  └──────────┘ └──────────────────────┘
   eval/        ui/          ai/            scraper/       ai/topics
   ai/calib.    (Overlay,    factcheck,     reddit, fb,    ui/dashboard
                 Popup)      media-check    insta, web     Aggregation
```

Jedes Team arbeitet **nur in seinen Ordnern** (wie bisher erzwungen durch `npm run check:boundaries`) und
in einem eigenen Git-Worktree. Gemeinsame Schnittstelle bleibt `contracts/`. Die gehört dem Organisator und
wird in Welle 0 einmal erweitert und dann eingefroren.

### Modell-Besetzung: drei Modelle, zwei Familien

Grundregel: **Wer baut, prüft nicht sich selbst.** Jeder Diff wird von der jeweils anderen Modellfamilie
reviewt (Claude ↔ Codex), mit frischem Kontext und nur mit Diff und Auftrag, nicht mit der Begründung des Bauenden.

| Modell | Stärke | Rolle im Projekt |
|---|---|---|
| **Claude Opus 5.5** (Haupt-Session + Claude-Subagenten) | Architektur, UI/UX, Texte, Integration | Organisator, Team B (Buddy UI), Team C (Truth Services), Reviewer für Codex-Teams |
| **Codex `gpt-6.2-astra`** (xhigh) | schwierige, präzise Logik, gründliches Review | Team A (Eval & Kalibrierung: Metriken, Statistik), **Gate-Reviewer** für Claude-Teams und für jedes Gate (zweite Meinung zu Live- und Mission-Guard) |
| **Codex `gpt-6.2-sol`** | schnell, gut für viele ähnliche Teile | Team D (Plattform-Adapter + Fixtures + Tests), Team E (Themen-Klassifikator, Monats-Aggregate, Dashboard-Karte), schnelle Fix-Runden nach Reviews |

| Team | Baut | Reviewt | Fix-Runden |
|---|---|---|---|
| A Eval & Kalibrierung | Codex Astra | Claude (Model-QA-Blick: stimmen Metriken und Statistik?) | max. 2, dann entscheidet der Organisator |
| B Buddy UI | Claude | Codex Astra + Claude Accessibility-Audit | max. 2 |
| C Truth Services | Claude | Codex Astra (Schwerpunkt: Timeouts, Quellen-Ehrlichkeit, Kosten) | max. 2 |
| D Plattformen | Codex Sol | Claude (Schwerpunkt: Main-Thread-Last, Datenschutz, keine Regression auf X/TikTok) | max. 2 |
| E Awareness-Dashboard | Codex Sol | Claude (Schwerpunkt: Speicher, Wortlaut, Lesbarkeit) | max. 2 |
| Gates G0–G3 | Organisator (Claude) | Codex Astra, adversarial, nur auf dem Gesamt-Diff | – |

**Wie Codex läuft:** über das installierte Codex-Plugin (`codex-companion … task --write --model gpt-6.2-astra|gpt-6.2-sol`),
jeweils in einem eigenen Worktree des Teams. Der Organisator schreibt jedem Codex-Team einen in sich
geschlossenen Auftrag (Ziel, Ordner, Verbote, Abnahme, Report-Format). Codex sieht diesen Plan und `START_HERE.md`,
aber nicht die Chat-Historie. Codex-Läufe zählen gegen dein ChatGPT/Codex-Kontingent, nicht gegen OpenRouter.

### 3.0 Organisator (Haupt-Session)

**Verantwortung:** Plan, `contracts/`, `extension/` (Glue, Manifest, Build), Merge-Reihenfolge, Gates, Kommunikation mit dir.

**Was er dauerhaft im Blick behält:**
- **Live-Guard:** nach jedem Merge `npm run check`, Latenz-Messungen aus Abschnitt 2, Long-Task-Check im Playground.
  Hält ein Team ein Budget nicht ein, kommt das Feature hinter ein Flag.
- **Mission-Guard:** Wortlaut-Review jeder neuen Oberfläche gegen M1–M5 (Checkliste in Abschnitt 6).
  „Fake“, „Lüge“, „gefährlich“, „Bot“ als Urteil über eine Person sind verboten.
- **Nicht-kaputt-Guard:** Der heutige X-Flow ist die Basislinie. 15/15 lokale Regressionsfälle, Build und
  das X-Verhalten bei Standard-Einstellungen müssen nach jedem Merge identisch bleiben. Neue Features sind Opt-in.
- **Scope-Guard:** Jede Aufgabe, die keinem Ziel aus Abschnitt 1 dient, wird in den Backlog verschoben.

### 3.A Team Eval & Kalibrierung

**Mission:** Aus „sieht gut aus“ wird „gemessen“. Die angezeigten Prozente sollen stimmen.

| Rolle | Aufgabe |
|---|---|
| Eval Engineer | `eval/` aufbauen: Runner, Metriken, Reports, Prediction-Cache (API-Läufe kosten Geld) |
| Data Curator | Goldstandard-Schema (JSONL), Start-Set aus Regressionsfällen plus ~80 handgelabelten synthetischen Posts DE/EN pro Signal mit harten Negativbeispielen, Importer für SemEval-2020 T11 / 2023 T3 (inkl. Deutsch) / 2024 T4 (Memes), Mapping-Tabelle Technik → Fedo-Signal |
| Model QA | Modellvergleich Jev vs. Chat-Modelle (OpenAI, Mistral, Gemini über OpenRouter) auf demselben Gold-Set: Qualität, Latenz, Kosten |

**Liefert:**
- `eval/run.ts` (CLI: `--analyzer=local|jev|llm --model=… --dataset=…`) mit Precision/Recall/F1 pro Signal,
  Brier-Score, ECE + Reliability-Tabelle, ROC-AUC, Threshold-Sweep, Level-Konfusionsmatrix, Latenz p50/p90, Kosten
- `eval/calibrate.ts` → `ai/calibration.json` (isotonische Regression pro Signal) und `ai/calibration.ts` zur
  Laufzeit. **Standard: Identität**, also ändert sich ohne Datei nichts.
- `eval/gold/claims.jsonl` und `eval/gold/media.jsonl` plus Runner für Fact-Check und KI-Medien
- Unit-Tests für die Metriken. `ai/dev/eval.ts` (CI) bleibt unverändert.

**Abnahme:** Läuft offline auf dem lokalen Engine. Ein Report ist reproduzierbar. Ein Jev-Lauf mit Key
schreibt einen Vergleichsreport nach `eval/reports/`.

### 3.B Team Buddy UI

**Mission:** Fedo wird ein Begleiter statt ein Messgerät: ruhig, wenn nichts ist, klar, wenn etwas ist.

| Rolle | Aufgabe |
|---|---|
| UI Dev | Neue Layouts in `ui/`: **Buddy** (kleine Figur unten rechts, meldet sich nur, wenn ein Signal ≥ Schwelle, Standard 50 %, oder KI-Medien oder eine prüfbare Behauptung vorliegen; Sprechblase mit einem Satz + „Mehr“), **Fokus/großer Screen** (breites Panel mit allen Details, Timeline, Quellen), bestehendes „Oben rechts“ und „Unter dem Post“ bleiben |
| UI Dev | Fact-Check-Knopf an der Behauptung, Ergebnis-Karte „Gestützt (82 %)“ / „Nicht gestützt (74 %)“ / „Umstritten“ / „Nicht prüfbar“, immer mit Quellen-Links, Countdown bis 15 s |
| UI Dev | KI-Banner auf Bild/Video: „Hinweise auf KI-Erzeugung (87 %)“ + Herkunft (Plattform-Label / Detektor / Modell), nie verdeckend außer der bestehende Opt-in-Cover |
| Accessibility | `aria-live` für Buddy-Meldungen (gedrosselt), Tastatur für alle Panels, deutsche und englische Texte, Wortstufen zusätzlich zu Prozenten |

**Abnahme:** Playground (`npm run dev:ui`) zeigt alle vier Layouts mit synthetischen Posts in Hell/Dunkel/farbenblind.
Standard-Layout bleibt bis zu deiner Entscheidung „Oben rechts“.

### 3.C Team Truth Services

**Mission:** Prüfbare Behauptungen und synthetische Medien in ≤ 15 s mit Quellen und ehrlicher Unsicherheit.

| Rolle | Aufgabe |
|---|---|
| AI Engineer (Fact-Check) | `ai/factcheck.ts`: Behauptung + Kontext → Web-gestützte Recherche über OpenRouter (Kandidat: Perplexity Sonar, finale Wahl nach `MODELS.md`) → `{verdict, pSupported, summary, sources[]}`; hartes Timeout 14 s; Cache; offline ehrlich „braucht Cloud“ |
| AI Engineer (Claims) | Prüfbare Behauptungen aus Post/Artikel extrahieren (lokal: bestehendes `factual_claim`-Signal + Satz; Cloud: kurze Extraktion), max. 3 pro Post |
| AI Engineer (Medien) | `ai/media-check.ts`: Reihenfolge **Plattform-Label** (TikTok AI-Label, Meta „AI info“) → **Detektor-API** (z. B. Sightengine `genai`, falls Key) → **Vision-Modell** (bestehendes `vision.ts`, gedeckelt 90 %). Video: 3–5 Frames aus dem laufenden `<video>` |

**Abnahme:** `eval/gold/claims.jsonl`: ≥ 90 % der Antworten innerhalb 15 s; Report über Treffer, Latenz und
Kalibrierung. Ohne Key: sauberer Offline-Zustand, kein Fehler im Feed.

### 3.D Team Plattformen

**Mission:** Fedo dort, wo Menschen lesen: X, TikTok, Reddit, Facebook, Instagram, News-Seiten.

| Rolle | Aufgabe |
|---|---|
| Scraper Dev | `scraper/platforms/reddit.ts` (`shreddit-post`, Text, Bilder, optional Top-Kommentare) |
| Scraper Dev | `facebook.ts` und `instagram.ts`, **experimentell** markiert (verschleierte DOMs, best effort) |
| Scraper Dev | `web.ts`: Artikel-Extraktion auf beliebigen Seiten (Titel, Autor, Publisher, Absätze), **nur auf Klick** (Popup-Knopf oder Kontextmenü „Mit Fedo prüfen“ für markierten Text), über `activeTab`, keine Dauer-Rechte für alle Seiten |
| Scraper Dev | Smoke-Harness pro Plattform (Fixtures aus anonymisiertem HTML, wie bei X/TikTok) |

**Abnahme:** `npm run test:scraper` grün mit neuen Fixtures. X- und TikTok-Tests unverändert grün.

### 3.E Team Awareness-Dashboard

**Mission:** Sichtbar machen, *was* man konsumiert, nicht nur *wie* es formuliert ist.

| Rolle | Aufgabe |
|---|---|
| AI Engineer | `ai/topics.ts`: lokaler Themen-Klassifikator DE/EN (ca. 14 Themen: Politik, Migration, Klima, Wirtschaft, Gesundheit, Krieg/Konflikt, Tech/KI, Krypto/Finanzen, Wissenschaft, Sport, Unterhaltung, Lifestyle, Lokales, Sonstiges), offline, deterministisch |
| UI Dev | Monats-Aggregate in `chrome.storage.local` (das Post-Log ist auf 500 Einträge begrenzt und reicht nicht für Monate); Dashboard-Karte „Deine Themen der letzten 6 Monate“ (gestapelte Balken pro Monat), pro Thema der Anteil mit starken Techniken, Plattform-Mix, Export |

**Abnahme:** Dashboard mit Demo-Daten zeigt 6 Monate. Speicherbedarf für 6 Monate ≤ 200 KB.

### 3.F Review-Zelle (ohne eigenen Code)

- **Cross-Model-Review** jedes Team-Diffs vor dem Merge, nach der Tabelle „Modell-Besetzung“ (Claude ↔ Codex)
- **Gate-Review durch Codex Astra** auf dem Gesamt-Diff bei G0–G3: adversarial (Saboteur / Neuling / Security)
  plus die Fragen „Bleibt es live?“ und „Dient es noch der Mission?“
- **Accessibility Audit** der neuen UI gegen WCAG 2.2 AA (Claude-Subagent)
- **Reality Check** aller Behauptungen in README, Demo und Pitch gegen gemessene Zahlen (Claude-Subagent)

---

## 4. Ablauf in Wellen

| Welle | Wer | Inhalt | Gate (Organisator prüft) |
|---|---|---|---|
| **0** Fundament | Organisator | `contracts/` additiv erweitern (neue Plattformen, `topics`, `FactCheck*`, `MediaVerdict`, Messages, optionale Settings), Feature-Flags, **ein `OPENROUTER_API_KEY` füllt alle Endpunkte**, Manifest-Rechte, Plan-Dokumente | `npm run check` grün, 15/15 Regression, X-Flow unverändert. Contracts danach eingefroren |
| **1** Parallelbau | A (Astra), B (Claude), C (Claude), D (Sol), E (Sol) in eigenen Worktrees | Abschnitte 3.A–3.E | Jedes Team: eigene Abnahme + `npm run check` im Worktree + Cross-Model-Review |
| **2** Integration | Organisator + Review-Zelle | Merge-Reihenfolge **A → C → B → E → D** (Messung zuerst, Plattformen zuletzt, weil sie am meisten DOM-Risiko tragen); Glue verdrahten; Sol macht Fix-Runden | Nach jedem Merge Live-Guard + Mission-Guard + Nicht-kaputt-Guard; am Ende Gate-Review durch Astra |
| **3** Echtbetrieb | Organisator + A | Mit OpenRouter-Key: Modellvergleich, Fact-Check- und Medien-Eval, Kalibrierungsdatei, Demo-Probe auf X + Reddit + News-Seite | Budgets aus Abschnitt 2 erfüllt, `DEMO.md` aktualisiert, `UPDATE.md`-Eintrag |

---

## 5. Feature-Flags (Schutz des laufenden Produkts)

| Flag | Standard | Wirkung |
|---|---|---|
| `layout` | `hud` (wie heute) | `buddy`, `focus`, `hud`, `strip` |
| `factCheck` | aus | Fact-Check-Knopf und Kontextmenü |
| `mediaCheck` | aus | KI-Banner auf Bildern/Videos |
| `platforms.reddit/facebook/instagram` | Reddit an, FB/IG aus („experimentell“) | Content-Script aktiv |
| `webPages` | aus | „Diese Seite prüfen“ im Popup |
| `calibration` | aus, bis eine Kalibrierungsdatei mit genug Daten existiert | Prozente durch Kalibrierung |

---

## 6. Mission-Guard-Checkliste (für jedes Review)

- [ ] Beschreibt die Oberfläche eine **Technik oder eine prüfbare Behauptung**, nicht die Meinung oder Person?
- [ ] Gibt es zu jeder Prozentzahl eine Herkunft und ein „Warum“?
- [ ] Gibt es den Zustand „Nicht prüfbar / zu wenig Daten“, und wird er auch gezeigt?
- [ ] Lässt sich jeder Hinweis mit einem Klick schließen? Wird nichts versteckt?
- [ ] Verlässt nur das analysierte Element den Browser, und nur im Cloud-Modus?
- [ ] Wird das Live-Budget eingehalten (Abschnitt 2)?
- [ ] Ist der Text verständlich für jemanden ohne Medienkompetenz-Vorwissen (DE + EN)?

---

## 7. Was der Organisator von dir braucht

| Entscheidung / Input | Empfehlung | Blockiert |
|---|---|---|
| OpenRouter-Key in `.env` (nicht in den Chat) | ein Key für alles | Welle 3, nicht Welle 0–2 |
| Optional: Detektor-Key für KI-Bilder (z. B. Sightengine) | für die Demo ja, falls Free-Tier reicht (wird geprüft) | nur bessere KI-Banner |
| Standard-Layout nach dem Merge | Buddy, sobald Welle 2 durch ist | nichts |
| Web-Seiten automatisch oder nur auf Klick | nur auf Klick (Datenschutz, weniger Browser-Rechte, schnelleres Store-Review) | Team D |
| Facebook/Instagram in der Demo | als „experimentell“ zeigen oder weglassen | nichts |
| Contracts-Änderung mit Felix und Franz abstimmen | additive, optionale Felder; Eintrag in `UPDATE.md` | Merge nach `main` |
| Am Ende: Branch pushen und PR öffnen | ja, nach deiner Durchsicht | nichts |

**Cursor-Key:** wird nicht gebraucht. Er steuert Cursor-eigene Agenten, ist aber keine Modell-API für die Extension.

---

## 8. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Facebook/Instagram ändern DOM ständig | experimentell, Flag aus, Fixture-Tests, keine Demo-Abhängigkeit |
| Fact-Check-Modell halluziniert Quellen | nur Quellen aus der Such-API zeigen (URLs aus den `citations`), keine vom Modell geschriebenen Links |
| KI-Bild-Erkennung liegt daneben | Wortlaut „Hinweise“, Herkunft anzeigen, Deckel 90 %, Plattform-Label hat Vorrang |
| Kosten laufen weg | Fact-Check nur auf Klick, Cache, Kosten pro 1.000 Posts im Eval-Report |
| Parallelarbeit bricht Hauptprodukt | Worktrees, Ordner-Grenzen, Merge-Reihenfolge, Flags, Basislinien-Tests |
| Codex- und Claude-Teams interpretieren Contracts verschieden | Contracts in Welle 0 eingefroren, jeder Auftrag nennt die exakten Typen; Boundary-Check in CI |
| Codex-Kontingent läuft leer | Astra nur für Team A und Gate-Reviews; Sol für die Masse; bei Limit übernimmt ein Claude-Subagent |
| Reviews werden zur Endlosschleife | max. 2 Fix-Runden pro Team, danach entscheidet der Organisator und dokumentiert offene Punkte |
| Synthetisches Gold-Set ist zu leicht | als Start-Set kennzeichnen; echte annotierte Posts plus SemEval-Daten sind Welle-3-Pflicht |
