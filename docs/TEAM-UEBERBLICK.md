# Contra: Überblick für Projektplanung und Engineering

Stand: 12.12.2026. Für alle, die nach einer Pause schnell wieder einsteigen. Was „geprüft“ heißt, steht jeweils dabei.
Tiefer: `docs/FEATURES.md` (alle Funktionen mit Stand), `docs/KONZEPT-VIDEO-UND-KI-ERKENNUNG.md` (Video und KI-Erkennung),
die `CLAUDE.md` in `ai/`, `ui/`, `scraper/` (Regeln je Teil).

> **Wichtig zum Repo:** Auf GitHub (`Dietrx/Fedo`) liegt auf `main` der Stand vom 21.09.2026. Die ganze Arbeit seitdem
> liegt im Branch `feat/buddy-factcheck-platforms`. Dessen letzter Commit ist vom 05.12. Alles danach ist noch nicht
> committet, und der Branch ist nicht gepusht. Bis Noah committet und pusht, sieht das Team den hier beschriebenen Stand
> nicht.

---

## 1. Was Contra ist und welches Problem es löst

Contra (früher „Fedo Shield“) ist eine Browser-Erweiterung. Sie zeigt beim Scrollen durch Social Media, **mit welchen
Überzeugungstechniken ein Beitrag arbeitet**, etwa Angst-Framing, Zeitdruck, Sündenbock oder Behauptung ohne Quelle.

- **Kernfrage der Nutzer:** „Woran erkenne ich beim Scrollen, wie ein Beitrag meine Wahrnehmung beeinflusst?“
- **Leitsatz, steht auch im Produkt:** „Techniken, keine Meinungen.“ Contra beschreibt Wortwahl. Es urteilt nie über
  Meinungen, Menschen oder Absichten und sagt nicht, ob etwas wahr ist. Wahrheit prüft nur der Faktencheck auf Klick,
  und der zeigt, was gefundene Quellen sagen.
- **Hauptfall heute:** Posts aus Video plus Text. Der Text ist meist eine Meinung zum Video.
- **Erste Zielgruppe:** Leute, die X regelmäßig am Desktop im Browser nutzen.

## 2. Die Kernfunktionen (das wollen wir eigentlich lösen)

| Säule | Funktion | Modus | Stand |
|---|---|---|---|
| 1. Live-Analyse | Unter jedem analysierten Post eine ruhige Marke („● Sündenbock +3“), Markierungen der Wörter im Text, Details auf Klick, die Leiste „Contra“ oben rechts | Lokal und Cloud | im Test-Browser geprüft |
| 1. Videos | Contra hört bei laufendem Video mit Ton mit, bewertet jeden Satz mit Zeitangabe und vergleicht ihn mit dem Text zum Video („Mehr erfahren“) | Cloud | im Test-Browser mit dem echten KI-Dienst geprüft |
| 1. Live-Zusammenfassung (neu, 10.–12.12.) | Ein günstiges Modell schreibt beim Video kurze Zeilen mit, worum es geht, mit einem Satz Begründung pro markierter Stelle; am Ende alles nachlesbar | Cloud | im Test-Browser mit dem echten KI-Dienst geprüft |
| 2. Faktencheck | Prüfbare Behauptung im Post → Urteil mit Quellen aus der Websuche, auch per Rechtsklick auf markierten Text | Cloud | am 10.12. gemessen: 12 von 12 Testbehauptungen, im Schnitt 4 s (saubere Testsätze, nicht an echten Posts) |
| 3. Kontext | Eine Zeile in den Details, um welche Art von Lage es geht (z. B. Wahl), immer als Schätzung | Cloud | gebaut; Schwellen nicht gemessen |
| 4. Transparenz | Dashboard: was Contra im eigenen Feed analysiert hat, nach Techniken und Themen; Daten nur im Browser | Lokal und Cloud | gebaut |

Weitere Funktionen:

- **„Prüfe KI“ auf einem Bild.** Sagt „Ja“ nur mit Beleg: Label der Plattform, Angabe im Post oder Marke eines
  Generators. Am Aussehen erkennt es die meisten KI-Bilder nicht; gemessen wurden 6 von 49 erkannt. Es sagt nie „echt“.
- **Nachrichtenseiten:** derzeit nur The Sun automatisch. Dazu „Diese Seite prüfen“ im Popup für jede Seite auf Klick.
- **Inhaltsfilter**, vom Nutzer eingeschaltet: Politik, Krieg und Konflikte, mögliche Betrugslinks. Er deckt Posts mit
  einer Leiste ab, ein Klick zeigt sie.
- **Sprache:** Deutsch und Englisch. Englisch ist die Grundsprache, Deutsch ist vollständig.
- **Panda-Buddy:** Prototyp, standardmäßig aus.

**Modi:** „Lokal“ (Standard) prüft mit Wortlisten im Browser, es geht nichts hinaus; eine zentrale Sperre im Hintergrund
lehnt dann jede Netzanfrage ab. „Cloud“ schickt Text, Bildadressen und Videoton an den KI-Dienst. Faktencheck,
Bildprüfung, Kontext und Video gibt es nur in Cloud.

**Plattformen:** X ist der Schwerpunkt. Im Manifest stehen dazu TikTok, Reddit, Facebook und Instagram; Facebook und
Instagram sind experimentell und standardmäßig aus. Getestet wurde nur auf nachgebauten Seiten im Test-Browser
(Chromium). **Das echte, eingeloggte X ist nicht getestet**: X und The Sun lassen den Test-Browser nicht hinein.

## 3. Wie die Codebase aussieht

Chrome-Erweiterung (Manifest V3), TypeScript, Build mit esbuild. Builds für Chrome & Co. (`dist/`), Firefox
(`dist-firefox/`) und Safari (`dist-safari/`, braucht Xcode). Etwa 38.600 Zeilen Code ohne Tests, 107 Testdateien.

```
x.com usw. (Content Script)                     Hintergrund (Service Worker)
 scraper/  Seite → FeedItem, Videoton, Standbilder ──► ai/  FeedItem/Transkript → AnalysisResult
 ui/       AnalysisResult → Marke, Details, Popup  ◄──
           verbunden in extension/src/ (die „Glue“, bewusst dünn)
           alle gemeinsamen Typen in contracts/ (die einzige Schnittstelle)
```

Ein Beispiel: Der Seitenleser meldet einen Post. Die Glue zeigt „wird analysiert“ und schickt ihn an den Hintergrund.
Die Analyse liefert Techniken mit Werten und Zitaten, die Anzeige legt die Marke unter den Post. Bei einem Video kommen
Tonstücke dazu: Sie werden zu Text, jeder Satz wird bewertet, und die Marke aktualisiert sich, während das Video läuft.

| Ordner | Aufgabe | Wichtigste Dateien |
|---|---|---|
| `contracts/` | gemeinsame Typen und Schnittstellen: `FeedItem`, `AnalysisResult`, 16 Signale, Beispieldaten | `types.ts`, `signals.ts`, `modules.ts`, `fixtures.ts`, `messages.ts` |
| `scraper/` | liest Posts, Videoton und Standbilder je Plattform | `platforms/x.ts`, `x-graphql.ts`, `tiktok.ts`, `reddit.ts`, `news-sites.ts` |
| `ai/` | Analyse: lokale Wortliste (`engine.ts`, `lexicon.ts`) oder Cloud über OpenAI (`jev.ts`, Decisions-API, eine Frage pro Signal und Satz); Video live (`live.ts`), Sprache zu Text (`stt.ts`), Bilder (`vision.ts`, `picture-answer.ts`), Faktencheck (`factcheck.ts`), Live-Zusammenfassung (`video-summary.ts`) | `index.ts` setzt alles zusammen; Modelle in `provider.ts` |
| `ui/` | alles Sichtbare im Shadow DOM: Marke, Details, Fokus-Ansicht, Leiste oben, Popup, Dashboard, Werkzeugseite | `index.ts`, `styles.ts`, `theme.ts`, `i18n/en.ts` + `de.ts` |
| `extension/src/` | Glue: verbindet die drei Teile, Budgets (60 Min. Videoton am Tag), Zwischenspeicher, Sperren | `content.ts`, `background.ts` |
| `eval/`, `ai/dev/` | Messungen: Gold-Sets, Regressionsfälle, Bild- und Video-Messung mit 95-%-Spannen | `eval/README.md`, `eval/pictures/README.md` |
| `docs/` | Funktionsliste, Konzepte, Erklärseite (`contra-explained.html`), Pläne zum Launch-Video | `FEATURES.md`, `KONZEPT-…md` |

**KI-Dienst:** Im Moment nur OpenAI, ein Schlüssel in `.env` (in `.gitignore`; Vorlage `.env.example`). Der Schlüssel
wird in jeden Build hineinkompiliert. **Gebaute Ordner (`dist*`) deshalb nie weitergeben oder hochladen.** Release-ZIPs
aus `npm run package` enthalten keinen Schlüssel.

**Befehle:** `npm run build` baut, `npm run check` prüft alles vor jedem Commit (Typen, Ordnergrenzen, 87
Regressionsfälle, Build). Tests: `npm run test:ai | test:ui | test:glue | test:scraper`. Zuletzt am 12.12. grün: ai 642
Tests, ui 695, glue 400 (je 0 Fehler). `npm run doctor` prüft den Schlüssel und die Modelle mit echten Anfragen.
`npm run dev:ui` öffnet eine Spielwiese mit Beispieldaten.

## 4. Designset

- **Vier Themes:** hell und dunkel, dazu je eine farbenblind-sichere Variante (Okabe-Ito-Farben). In diesen Varianten
  bekommt jede Signalgruppe zusätzlich ein Zeichen: ◆ politisch, ▲ Rhetorik, ● Glaubwürdigkeit, ■ synthetisch.
  Farbe allein trägt also nie eine Bedeutung.
- **Tokens nur in `ui/theme.ts`.** Alles andere liest `var(--…)`. Schriften sind die Systemschriften (SF Pro / Segoe UI),
  Zahlen in Monospace.
- **Bausteine:**
  - die ruhige Marke unter dem Post: Punkt · Zahl · ein Wort, oder Punkt · Name der Technik · +N
  - die aufklappbare Zeile neben der Marke
  - die Details mit Gesamtstufe, Techniken als Balken, Zitaten, Faktencheck-Karte und den Abschnitten „Video und Text“
    und „Im Video“
  - die Leiste „Contra“ oben rechts
  - Fokus-Ansicht, Popup, Dashboard
- **Ebene:** Alles liegt in Contras eigener Ebene über der Seite (Shadow DOM). Im Post selbst setzt Contra nur unsichtbare
  Merker, die Markierungen im Text und einen Rahmen, der nach einem Klick kurz aufblitzt.

## 5. Vorgaben (gelten für alle)

**Produkt:**
- **UX zuerst, in Noahs Worten:** „Keiner nutzt das Tool, wenn es einem das Interneterlebnis kaputt macht.“ Das heißt:
  - Contra ist von sich aus ruhig.
  - Es öffnet nichts von selbst.
  - Nichts liegt über einem Video.
  - Kein Post springt, und Contra verschiebt oder löscht nichts.
  - Es gibt keine Dauer-Animationen und keine komplizierten Funktionen.
- **Ehrliche Worte:**
  - Contra benennt Techniken, nie Absichten, und sagt nie „echt“.
  - Jede Zahl steht mit Stichprobe und Spanne da (0 von 50 heißt „bis etwa 7 %“, nicht „keine Fehler“).
  - Die Liste verbotener Sätze steht in `docs/explainer/content/script.en.json` unter `must_not_claim`. Beispiele: „erkennt
    KI-Bilder“, „prüft Videos auf KI“, „erkennt Fake News“.
- **Messen vor Umformulieren:** Ein stärkeres Wort im Produkt gibt es nur, wenn eine Messung die feste Regel erfüllt
  (`WORDING_GATE` in `ai/dev/measure-pictures.ts`: je 100 Beispiele, Erkennung sicher über 50 %, Fehlalarm sicher unter
  5 %). Danach entscheidet Noah.

**Technik:**
- **Jeder arbeitet nur in seinem Ordner.** Importe nur aus `@contracts`; `npm run check:boundaries` prüft das.
- **`contracts/` nur ergänzen.** Neue Felder sind immer optional und werden mit dem Team abgesprochen. Die Anzeige muss
  `undefined` immer verkraften.
- **Die Glue (`extension/src/`) bleibt dünn.**
- **`npm run check` muss grün sein** vor jedem Commit.
- **Keine Schlüssel ins Repo.**
- **Jede neue Funktion bekommt einen Ausschalter** als Konstante im Code, zum Beispiel `VIDEO_LEARN_MORE`,
  `VIDEO_SUMMARY`, `PANDA_ON`.

## 6. Teilprojekte und ihr Stand

| Teilprojekt | Stand | Nächster Schritt |
|---|---|---|
| Live-Analyse Text (X) | gebaut, im Test-Browser geprüft | Test auf dem echten X |
| Video: Mithören, „Mehr erfahren“, Live-Zusammenfassung | gebaut, im Test-Browser mit dem echten Dienst geprüft | Test auf dem echten X; Kosten pro Video im Alltag beobachten |
| Faktencheck | gemessen, stabil | Grauzonen-Behauptungen schwanken noch |
| KI-Erkennung Bild/Video | Bild auf Klick gebaut und gemessen; Video nur gemessen (Standbilder), nicht gebaut | Belege aus dem Video lesen (Marke eines Generators, gesprochener Satz); ein zweiter, dafür gebauter Dienst nur als Messung, Entscheidung bei Noah |
| Inhaltsfilter | Stufe 1 an; Sexuelles und Gewalt aus, bis eine Messung sie trägt | Gold-Set und Messung |
| Weitere Plattformen (TikTok, Reddit, Facebook, Instagram), Firefox, Safari | Code und Builds da, nicht live getestet | Live-Test je Plattform |
| Messungen (`eval/`) | Bild- und Video-Messung mit Spannen; Regressionsfälle; Faktencheck-Set | eigene Testclips (30 KI, 30 echt) |
| Erklärseite und Launch-Video | Seite gebaut (`docs/contra-explained.html`), Video-Plan in `docs/VIDEO-PLAN.md`, `VIDEO-DREHPLAN.md` | Dreh |

## 7. Offen und bekannt

- **Nicht committet und nicht gepusht** (siehe oben).
- **Nicht auf dem echten X getestet.** Das kann nur jemand mit Login.
- **Veraltet:** `START_HERE.md` beschreibt noch das Hackathon-Projekt „Fedo Shield“ mit OpenRouter. Aktuell sind dieses
  Dokument, `docs/FEATURES.md` und die `CLAUDE.md` je Ordner.
- **Fünf zurückgestellte Befunde aus einer Code-Prüfung:**
  - Eine schon offene Karte kann Wörter zeigen, wenn der Filter erst danach angeht.
  - Eine Bildprüfung kann in einem zweiten Post mit demselben Bild wiederverwendet werden.
  - Eine Abdeckung fängt Klicks auf dem ganzen Post ab.
  - Der Filter kann in den ersten 400 ms eine Überschrift abdecken.
  - Der Punkt pulsiert während der Analyse.
- **Kosten:** Es gibt keine Rechnung im Repo. Die Zahlen in den Messberichten sind Schätzungen nach Listenpreisen.
