# Übergabe: Fedo v0.3, 2026-12-05

## Braucht dich (max. drei, jeweils ja/nein)
1. **OpenRouter-Key in `.env` eintragen?** Eine Zeile: `OPENROUTER_API_KEY=sk-or-…`, dann `npm run build:all`.
   Meine Empfehlung: ja. Ohne Key läuft alles im Lokal-Modus (offline), aber Fact-Check, KI-Bild-Check, Video-Sprache
   und die genaueren Jev-Prozente brauchen ihn. Kosten grob: 0,18 $ pro 1.000 Posts (Jev) plus ca. 0,1–0,7 ct pro Fact-Check.
2. **Sightengine-Keys (optional) eintragen?** `SIGHTENGINE_API_USER` / `SIGHTENGINE_API_SECRET`, Gratis-Stufe
   2.000 Prüfungen im Monat. Meine Empfehlung: erst nach der Demo. Ohne sie erkennt das Bildmodell KI-Bilder, nur etwas schwächer.
3. **Branch pushen und PR öffnen?** Meine Empfehlung: ja, nachdem du die Extension einmal in Chrome auf x.com
   ausprobiert hast (5 Minuten, Anleitung unten).

## Fertig und geprüft
- **Alle Tests grün** (2026-12-05): Scraper 43/43, UI 49/49, KI 60/60, Eval 20/20, Themen 104/104, Regression 15/15,
  `npm run check` ok. Befehl: `npm run check && npm run test:all`.
- **Builds für alle Browser** entstehen fehlerfrei: `dist/` (Chrome & Co.), `dist-firefox/`, `dist-safari/`. Firefox-Bundles
  enthalten 0 `chrome.`-Aufrufe (nutzen `browser.*`).
- **Sprachen:** Englisch ist die Grundsprache, Deutsch ist vollständig. Popup → „Sprache“: Automatisch / English / Deutsch.
  Umgeschaltet werden Popup, Dashboard, Themenverlauf, alle vier Overlay-Layouts, Rechtsklick-Menü, die Antwortsprache
  des Faktenchecks und die „Warum?“-Erklärung der Analyse. Geprüft mit Tests (jede Sprache hat jeden Text, deutsches
  Overlay ohne englische Reste, englische Ansicht byte-gleich wie vorher) und per Sichtprüfung (Popup, Dashboard, Strip-
  und Fokus-Layout auf Deutsch).
- **Sichtprüfung früher:** Themen-Dashboard, Buddy-Sprechblase 91 %, Faktencheck-Karte (wartet → 82 %), Fokus-Panel.
- **Gegenprüfung Codex Astra** (G2 + Sprachen): BLOCK mit 14 Punkten, 11 behoben, 3 bewusst so gelassen
  (Begründung in `docs/plan/reports/gate-g2-i18n-fixes.md`). Das war die letzte erlaubte Korrekturrunde.
- **G2-Gate-Funde** behoben: Lokal-Modus sendet nichts (zentrale Sperre plus Scraper), Auswahl-Check geht nicht mehr
  verloren, Slop-Hinweis verdeckt nichts, Faktencheck-Cache pro Kontext/Sprache, Firefox-Einwilligung, Builds mit Key nur in `private/`.

## Fertig, nicht geprüft
- **Content-Script-Korrekturen** (Umschalten während des Ladens, Markierungs-Kontext, Overlay nach dem Ausschalten)
  sind gelesen und gebaut, aber ohne eigenen Test: Für das Content-Script gibt es keine Testumgebung.
- **Echte Webseiten:** Reddit, Facebook, Instagram, News-Seiten wurden nur mit nachgebauten Seiten (Fixtures)
  getestet, nicht live. Grund: Chrome lädt auf diesem Mac keine entpackte Extension per Kommandozeile, und für einen
  zweiten Browser fehlte der Speicherplatz.
- **Firefox und Safari:** Builds entstehen fehlerfrei (`dist-firefox/`, `dist-safari/`), wurden aber nicht in
  einem echten Firefox/Safari gestartet. Safari braucht zusätzlich Xcode (fehlt auf diesem Mac).
- **Studienzitate** im „Warum?“-Kasten bleiben englisch (Literaturangaben). Der UI-Spielplatz zeigt feste englische
  Beispiel-Erklärungen, die echte Extension schreibt sie auf Deutsch.
- **Echte API-Antworten:** Fact-Check, Bild-Check und Jev-Themenfragen sind mit gefälschten Antworten getestet.
  Der erste echte Lauf passiert, sobald dein Key in `.env` steht.

## Hat nicht geklappt
- **Themen-Erkennung offline ist schwach:** auf dem unabhängigen Testset nur 0,29 F1 (auf den eigenen Beispielen 0,92:
  das Wortlisten-Verfahren passt sich an seine Beispiele an). Im Cloud-Modus entscheiden stattdessen Jev-Fragen, die
  sind nicht gemessen (kein Key). Das Dashboard zeigt im Lokal-Modus also grobe Tendenzen, keine genauen Zahlen.
- **Lokale Technik-Erkennung:** Holdout-F1 0,356 (vorher 0,335). Die Wortliste allein kommt nicht weiter, der Hebel
  ist Jev in der Cloud plus Kalibrierung auf dem Gold-Set (vorbereitet, braucht den Key).
- **Safari-Build** kann ich ohne Xcode nicht in eine App verpacken.

## Entscheidungen, die ich für dich getroffen habe
- Neue Features sind standardmäßig **an** (Fact-Check, KI-Banner, Reddit, „Seite prüfen“), Facebook/Instagram **aus**
  (experimentell). Grund: einfache Demo, und im Lokal-Modus bleibt alles offline.
- **Buddy** ist jetzt das Standard-Layout. Er meldet sich erst ab 50 %, alle Werte gibt es mit einem Klick.
- Ein Key für alles: `OPENROUTER_API_KEY` in `.env` füllt alle Cloud-Endpunkte. Der Key aus deiner Shell wird
  **nicht** automatisch verwendet, damit er nicht versehentlich in einen Build kompiliert wird.
- **Lokal-Modus heißt: nichts verlässt den Browser.** Es gibt eine zentrale Sperre im Hintergrund, die jeden
  Netz-Request ablehnt, sobald Cloud aus ist, auch bereits geplante Wiederholungen. Der Scraper holt im Lokal-Modus auch
  keine Untertitel oder Videos nach.
- Der frühere Vollbild-Deckel über „AI slop“-Posts ist jetzt ein **schmaler Hinweis über dem Post**. Er verdeckt
  nichts und lässt sich wegklicken. Grund: Fedo versteckt nie etwas.
- Webseiten nur auf Klick („Diese Seite prüfen“ / Rechtsklick „Mit Fedo prüfen“), keine Dauer-Rechte für alle Seiten.
- Facebook/Instagram stehen fest im Manifest. Wenn der Schalter aus ist, tut das Skript dort nichts. Dynamisches
  Nachladen der Rechte habe ich vor der Demo bewusst nicht gebaut (Risiko in mehreren Browsern).
- Themenfragen laufen in jeder Jev-Anfrage mit (für das Dashboard, ca. 0,002 Cent extra pro Post).
- Kalibrierung ist eingebaut, aber aus und ohne Schalter. Die mitgelieferte Tabelle verändert nichts, bis sie mit
  echtem Jev auf dem Gold-Set gelernt wurde (`npm run eval:calibrate`, braucht den Key).
- **Sprachen:** Englisch ist die Quelle, jede andere Sprache übersetzt sie Schlüssel für Schlüssel (eine Datei pro Sprache
  in `ui/i18n/`). Standard ist „Automatisch“: Browsersprache, wenn Fedo sie spricht, sonst Englisch. Eine neue Sprache
  sind fünf kleine Schritte, beschrieben oben in `contracts/locales.ts`. Die Tests melden fehlende Texte.
- Release-ZIPs (`npm run package`) enthalten nie einen Key. Ein Build mit Key landet nur unter `private/…-WITH-KEYS.zip`.

## So probierst du es aus
1. Optional: `OPENROUTER_API_KEY=…` in `fedo/.env` eintragen.
2. Im Ordner `fedo`: `npm run build:all`
3. **Chrome/Edge/Brave/Arc/Opera/Vivaldi:** `chrome://extensions` → Entwicklermodus an → „Entpackte Erweiterung
   laden“ → Ordner `fedo/dist`.
4. **Firefox:** `about:debugging` → „Dieser Firefox“ → „Temporäres Add-on laden“ → `fedo/dist-firefox/manifest.json`.
5. **Safari:** braucht Xcode, Schritte in `docs/INSTALL.md`.
6. x.com öffnen und scrollen. Popup → „Analyse: Cloud“, sobald der Key drin ist.
7. Sprache testen: Popup → „Sprache“ → English bzw. Deutsch. Alles auf der Seite wechselt sofort.

## Wo alles liegt
- Branch `feat/buddy-factcheck-platforms` (nicht gepusht), Basis `main @ b6c4279` unverändert.
- Plan `docs/plan/AGENT_PLAN.md`, Modelle und Preise `docs/plan/MODELS.md`, Status `docs/plan/STATE.md`,
  Reviews `docs/plan/reports/`, Installation `docs/INSTALL.md`, Eval `eval/README.md`.
