# Änderungen seit dem letzten Commit: Contra

Stand: 10.12.2026, 07:15; Abschnitt 22 und die Testzahlen am Vormittag des 10.12. ergänzt, Abschnitt 23 (Gegenprüfung durch Codex) um etwa 10:00, Abschnitt 24 (neue Antwortform des Faktenchecks) und die Testzahlen danach um etwa 10:15. Grundlage: `git status`, `git diff HEAD` und der Code in diesem Ordner. Was nicht im Code oder durch
einen Testlauf nachgeprüft werden konnte, ist als „nicht geprüft“ markiert. Alles in diesem Dokument ist **noch nicht
committet**.

## Kurz gesagt

- **Neu am 10.12.:** Der Faktencheck antwortet jetzt verlässlich mit Quellen. Gemessen mit dem echten Anbieter: 48 von 48
  Testaussagen aus dem Netz beantwortet und so beurteilt wie erwartet, im Mittel nach 3,8 s. Vorher bekamen nur 5 von 12 eine
  Antwort. Die Testaussagen sind saubere Lehrbuchsätze; an echten Posts ist das nicht gemessen (Abschnitt 16). Gemessen vor
  der neuen Antwortform aus Abschnitt 24.
- **Neu am 10.12.:** Aufrufe und vage Vorwürfe („WAKE UP: they are hiding it from you!“) bietet Contra nicht mehr zum Prüfen an;
  der konkrete Satz kommt zuerst (Abschnitt 17).
- **Neu am 10.12.:** Hat die Analyse eine Tatsachenbehauptung gefunden, aber kein Satz genug Punkte, bietet Contra trotzdem
  einen Satz zum Prüfen an, etwa „Der Bodensee ist der größte See, der komplett in Deutschland liegt.“ Eine Antwort ohne
  Quelle wird nicht mehr gespeichert. Gemessen an 10 selbst geschriebenen Posts im Feed-Stil: 8 bekamen ein Angebot, alle 8
  eine Antwort aus dem Netz, 6 davon wie erwartet; keine echten Feed-Posts (Abschnitt 22). Ebenfalls vor der neuen
  Antwortform gemessen.
- **Neu am 10.12.:** Dein eigener Inhaltsfilter im Dashboard. Schaltest du „Politik“ oder „Krieg und Konflikte“ ein, deckt
  Contra passende Posts auf deinem Bildschirm mit einer Leiste ab; ein Klick zeigt sie. Nichts wird gelöscht oder gemeldet
  (Abschnitt 18).
- **Neu am 10.12.:** Die Marke unter einem Post nennt die Technik („● Sündenbock +3“ statt „● 4“, Abschnitt 21). Dazu ein
  Panda-Buddy als Prototyp, standardmäßig aus (Abschnitt 19), und zehn kleine Vereinfachungen für Erstnutzer (Abschnitt 20).
- **Neu am 10.12.:** Eine Gegenprüfung durch Codex (OpenAI) fand 15 Punkte. Acht sind behoben, darunter zwei beim Datenschutz:
  Der Faktencheck schickt die Seitenadresse ohne den Teil nach „?“ oder „#“, und von einem Video auf einer Nachrichtenseite geht
  nichts mehr von selbst an den KI-Dienst. Sieben seltenere Fälle sind offen (Abschnitt 23).
- **Neu am 10.12.:** Der Faktencheck begründet erst und urteilt dann. Die KI schreibt zuerst ihre Sätze mit Quellen und das
  Urteil in die letzte Zeile. Beim falschen Satz zum Bodensee sagten vorher 2 von 15 Antworten „gestützt“ und erklärten
  darunter das Gegenteil; jetzt enden 15 von 15 mit „nicht gestützt“. Danach gemessen: 12 von 12 sauberen Testaussagen wie
  erwartet, im Mittel nach 4,0 s (Abschnitt 24).
- Der OpenAI-Key liegt nur in der Datei `.env` (nie in Git). Er steckt aber auch in `dist/`, `dist-firefox/`, `dist-safari/`
  und im Ordner Fedo-Shield-Comet in deinem Benutzerordner. Diese Ordner nie weitergeben.
- Die Erweiterung heißt jetzt **Contra** (vorher „Fedo Shield“). Interne Namen (`fedo.*`, `fedo/…`, `data-fedo-*`) sind absichtlich geblieben.
- Contra verschiebt keinen Post mehr und ändert nicht mehr, wie er gebaut ist: Alles liegt in einer eigenen Ebene über der Seite, Markierungen im Text kommen über die CSS Custom Highlight API. Im Post setzt Contra nur unsichtbare Merker `data-fedo-*` und lässt nach einem Klick etwa eine Sekunde einen Rahmen aufblitzen (Abschnitt 2).
- Neu: Werbe-Hinweis, Art des Posts, Betrugslinks und Massenware (auf X verdeckt), drei Stufen bei KI-Bildern, Tools-Seite, The Sun automatisch, OpenAI als Anbieter.
- Neu am 09.12.: Die Marken unter den Posts sind etwa 30 % größer, und oben rechts sitzt eine kleine Pille „Contra“. Sie zeigt den Post, der gerade zu sehen ist; ein Druck (oder Alt+Umschalt+C) heftet die Contra-Karte darunter an, die beim Scrollen mitgeht (Abschnitt 14).
- Neu: „Prüfe KI“ auf einem Bild, das man geöffnet hat (auf X), auf dem die Maus ruht (Nachrichtenseiten) oder über den Rechtsklick. Antwort in höchstens 10 s: „Ja: KI-erzeugt“, „Wahrscheinlich KI“ oder „Am Aussehen nicht zu erkennen“, nie „echt“. Der Schalter für die „KI?“-Plakette ist weg (Abschnitt 15).
- Kostengrenzen: Bilder 20 pro Minute und 600 pro Tag; Video-Ton 180 s pro Video und 60 Minuten pro Tag.
- Gebaut, aber abgeschaltet: Live-Transkription per Stream (nicht angeschlossen), die zweite Stufe des Inhaltsfilters
  (sexuelle Inhalte und Gewaltaufrufe, mit dem echten Modell nicht gemessen; Abschnitt 18), die „KI?“-Plakette mit ihrem zweiten Blick und das Schätzen einzelner Bilder von selbst (gemessen am 09.12., der Popup-Schalter ist entfernt; Abschnitt 15). Von selbst schätzt Contra Bilder nur noch im Blick, der mit jedem Post im Feed mitläuft (`fedo/analyze`).
- Nichts davon ist committet: 93 geänderte und 203 neue Dateien (gezählt am 10.12. um 07:50) auf `feat/buddy-factcheck-platforms`, letzter Commit `cd87a75` vom 05.12.2026. Auch in der Nacht zum 10.12. wurde nichts committet oder gepusht.
- Lokal sind alle Testsuiten grün (am 10.12. um 10:12, nach den Änderungen aus Abschnitt 23 und 24: 1.915 Tests bestanden, 5 absichtlich übersprungen, dazu 86/86 Regressionsfälle; der Build läuft durch). Die CI führt diese Testsuiten nicht aus.
- Im Browser geprüft nur auf Offline-Testseiten, die X nachbauen (Chromium), ohne Seitenfehler (Abschnitt 13). Nicht im Browser
  geprüft: X mit Login und die echte Seite von The Sun (beide lassen den Testbrowser nicht hinein; The Sun früher nur ohne Login
  und vor der Cookie-Zustimmung), Firefox und Safari; deren Fassungen sind mit dem Stand vom 10.12. nicht neu gebaut.

## Wenn etwas nicht mehr geht

| Symptom | Zuerst prüfen | Datei / Schalter |
|---|---|---|
| Auf einer Seite erscheint nichts | 1. Tab neu laden (nach jedem ↻ in `chrome://extensions` nötig). 2. Popup: Schalter „Eingeschaltet“ an? 3. Läuft Contra dort von selbst? Nur auf X, TikTok, Reddit und `www.thesun.co.uk`; Facebook und Instagram nur mit Schalter; jede andere Seite nur über „Diese Seite prüfen“. 4. The Sun: erst den Cookie-Dialog beantworten. 5. Konsole mit Filter `fedo`: Gibt es Zeilen `[fedo:scraper]`? 6. Comet lädt laut Checkliste aus dem Ordner Fedo-Shield-Comet in deinem Benutzerordner, einer Kopie von `dist/`: nach jedem Build neu kopieren. | `extension/src/content.ts` (`desired()`), `scraper/platforms/`, Popup |
| Ein Post sieht verschoben oder gequetscht aus | 1. Tab neu laden: Ein Tab aus der Zeit vor dem Update hat noch Reste der alten Version im Post. 2. Mit `ui/dev/layout-probe.ts` in der Konsole Contra aus und an vergleichen (Anleitung im Dateikopf). 3. Zum Eingrenzen eine andere Darstellung wählen (Zahnrad → „Ergebnisse zeigen“). | `ui/layer.ts` (Maße in `TAB`), `ui/styles.ts`; Test `ui/test/untouched.test.ts` |
| Keine Markierungen im Text | 1. Zahnrad → „Markierungen im Text“ steht auf „Immer“? Der Ruhemodus wirkt wie „Nur bei geöffnetem Ergebnis“. 2. Verdeckte, abgedunkelte und noch laufende Posts werden nie markiert. 3. Konsole: Zeile `[fedo:ui] marks: sheet`, `style` oder `off`; `off` heißt, Browser oder Seite lassen es nicht zu. 4. Ruhige Posts haben zu Recht keine Markierung. | `ui/marks.ts`, `ui/mark.ts`; die Textstellen markiert der Scraper mit `data-fedo-part` (`scraper/platforms/x.ts`, `web.ts`) |
| Video wird nicht gehört | 1. Ist der Ton am Video an? Stumme Videos werden nicht mitgehört („Ton einschalten, damit Contra die Sprache analysieren kann“). 2. Analyse auf „Cloud“? 3. Build mit Sprache: Die Build-Zeile zeigt `speech: on`. 4. Die Kurzanzeige am Video lesen: „braucht Cloud-Modus“, „nicht eingerichtet“, „vom Player gesperrt“, „eingebetteter Player“, „Tageslimit“. 5. Nach 180 s pro Video ist Schluss. 6. Auf einer Nachrichtenseite (und bei „Diese Seite prüfen“) hört Contra seit dem 10.12. absichtlich nie zu und zeigt dort keinen Hinweis (Abschnitt 23). | `scraper/video.ts`, `extension/src/video-reason.ts`, `extension/src/speech-budget.ts`, `ai/stt.ts` |
| „Tageslimit erreicht“ | Das ist gewollt. Video: 60 Minuten Ton pro Kalendertag. Bilder: 600 pro Tag (dann wird auch Text in Bildern nicht gelesen). Der Stand steht im Popup hinter dem Zahnrad („Heute gehörte Video-Sprache“, „Heute geprüfte Bilder“). Am nächsten Tag beginnt der Zähler neu. War der Tab über Mitternacht offen: neu laden. | `extension/src/speech-budget.ts` (`SPEECH_SEC_PER_DAY`), `extension/src/background.ts` (`perDay: 600`); Speicher `fedo.speech.day`, `fedo.pictures.day` |
| Bilder werden nicht geprüft | Seit dem 09.12. schätzt Contra kein einzelnes Bild mehr von selbst (`AUTOMATIC_PICTURE_LOOKS = false`, Abschnitt 15); ein bestimmtes Bild prüft man mit „Prüfe KI“ (nächste Zeile). Von selbst läuft nur noch der Blick auf die Bilder, der mit jedem Post im Feed mitläuft (`fedo/analyze`; auf Nachrichtenseiten nicht). Für ihn: 1. Analyse auf „Cloud“? 2. Bildgrenze erreicht (siehe oben; auch 20 pro Minute)? 3. Build-Zeile zeigt `pictures: on`? 4. Service-Worker-Konsole: eine Zeile `[fedo:ai] vision …` pro Post. Der Einzelbild-Weg (`picture-gate.ts`, `scraper/pictures.ts`) läuft nicht mehr; dort zu suchen hilft nicht. | `extension/src/picture-budget.ts`, `ai/with-vision.ts`, `ai/vision.ts` |
| Der Knopf „Prüfe KI“ erscheint nicht | 1. Contra eingeschaltet? 2. Zahnrad → „KI-Hinweis auf Bildern“ an? 3. Ist das Bild groß genug? In einer Bildansicht mindestens 240 × 180 px und 12 % des Fensters, beim Ruhen der Maus (nur Nachrichtenseiten) 300 × 200 px. 4. Auf X: das Bild erst anklicken, damit X' eigene Bildansicht offen ist; im Feed erscheint der Knopf nicht von selbst. 5. Sonst: Rechtsklick aufs Bild → „Mit Contra prüfen: Ist dieses Bild KI?“ (erscheint erst, nachdem die Erweiterung einmal neu geladen wurde). 6. Konsole mit Filter `fedo`: `[fedo] picture check …` in der Seite, `[fedo:ai] picture by hand: …` im Service Worker. In einem nativen modalen `<dialog>` gibt es den Knopf absichtlich nicht (Abschnitt 15). | `extension/src/picture-hand.ts`, `scraper/lightbox.ts`, `ui/picture-check.ts`, `ai/picture-answer.ts` |
| Ein harmloser Post ist verdeckt | Verdeckt wird nur auf X, aus zwei Gründen: möglicher Betrugslink, oder Massenware mit Link-Köder. Ein Klick zeigt den Post. Bildschirmfoto machen und den Fall als Regressionsfall aufnehmen. Wie oft das passiert, ist nicht gemessen. | Zahnrad → „Posts mit möglichem Betrugslink abdecken (X)“ und „Massenware-Posts“; `ai/links.ts`, `ai/slop.ts` |
| Das Dashboard ist leer | 1. Seit dem letzten „Zurücksetzen“ schon Posts analysiert? 2. Zeitfenster (Heute / 7 Tage / Alle) und Plattform-Filter prüfen. 3. Contra eingeschaltet? Das Protokoll schreibt die Seite selbst (Overlay), nicht der Hintergrund. | `ui/log.ts` (Speicher `fedo.ui.log`, `fedo.ui.ads`), `ui/dashboard/dashboard.ts` |
| Der Build hat keinen Key | 1. Die Build-Zeile lautet dann `analyzer: mock · speech: off · pictures: off`. 2. Liegt `OPENROUTER_API_KEY` oder `OPENAI_API_KEY` in der Datei `.env` im Projektordner? Keys aus dem Terminal werden absichtlich ignoriert (außer mit `FEDO_ALLOW_SHELL_KEY=1`). 3. Key ablegen mit `bash scripts/save-key.sh`. 4. `FEDO_CLOUD` darf nur `openai` oder `openrouter` sein und braucht den passenden Key, sonst bricht der Build ab. 5. `npm run doctor` prüft gegen den echten Anbieter (kostet unter einem Cent). | `scripts/env.mjs`, `scripts/build.mjs`, `scripts/save-key.sh`, `scripts/doctor.ts` |
| Die CI ist rot | Die CI führt `npm ci`, `npm run check` (Typprüfung, Grenzen, Regressionsfälle, Build) und `npm run dev:ai` aus. Lokal dieselben Schritte laufen lassen. Am 09.12.2026 waren `typecheck`, `check:boundaries` und `eval` grün; Build und `dev:ai` wurden für dieses Dokument nicht ausgeführt. Da nichts gepusht ist, hat die CI diesen Stand noch nie gesehen. | `.github/workflows/ci.yml`, `package.json` |

## Schalter

**Im Popup** (oben die Sprache und der Hauptschalter, alles andere hinter dem Zahnrad). Gespeichert werden die
Einstellungen unter `settings`, die Anzeige-Vorlieben unter `fedo.ui.prefs` (beides `chrome.storage.local`).

| Schalter (DE / EN) | Intern | Standard |
|---|---|---|
| Sprache (oben) | `UiPrefs.lang` | `auto` = Browsersprache, wenn Deutsch oder Englisch, sonst Englisch |
| „Eingeschaltet“ / “Enabled” | `Settings.enabled` | an |
| „Darstellung“ / “Appearance” | `UiPrefs.theme` | System |
| „Ergebnisse zeigen“ / “Show results” | `UiPrefs.layout` | „Unter jedem Post“ (`strip`) |
| „Contra oben rechts“ / “Contra at the top right” | `UiPrefs.topPill` | an |
| „Farben für Farbenblinde“ | `UiPrefs.colorBlind` | aus |
| „Analyse“: Lokal / Cloud | `Settings.mode` | Lokal (nach neuem „Entpackte Erweiterung laden“ wieder Lokal) |
| „Ruhemodus“ / “Calm mode” | `Settings.calmMode` | aus |
| „Markierungen im Text“: Immer / Nur bei geöffnetem Ergebnis / Aus | `UiPrefs.marks` | Immer |
| „Massenware-Posts“: Aus / Kennzeichnen / Kennzeichnen und Link-Köder abdecken | `UiPrefs.slopMode` | nicht gespeichert = „Kennzeichnen und Link-Köder abdecken“ (`slopModeOf` in `ui/prefs.ts`) |
| „Posts mit möglichem Betrugslink abdecken (X)“ | `UiPrefs.hideScam` | an |
| „Ergebniszeile immer ganz zeigen“ / “Always show the full result line” | `UiPrefs.fullLine` | aus |
| „Behauptungen prüfen“ / “Fact-check claims” | Feature `factCheck` | an |
| „KI-Hinweis auf Bildern“ / “AI banner on pictures” | Feature `mediaCheck` | an |
| Reddit / Facebook / Instagram | Features `reddit`, `facebook`, `instagram` | an / aus / aus |
| „Seiten prüfen“ / “Page checks” | Feature `webPages` | an |
| „Nachrichtenseiten, automatisch“ / “News sites, automatically” | Feature `newsSites` (neu) | an |
| „Empfindlichkeit“ / “Sensitivity” | `Settings.minScore` | 0,5 (Bereich 0,3 bis 0,9) |

**Im Dashboard** (neu am 10.12.; gespeichert ebenfalls unter `fedo.ui.prefs`). Offene Tabs folgen sofort, ohne neu zu laden.

| Schalter (DE / EN) | Intern | Standard |
|---|---|---|
| Karte „Inhaltsfilter“ / “Content filter”: „Politik“ / “Politics” | `UiPrefs.filters.politics` | aus |
| dort: „Krieg und Konflikte“ / “War and conflict” | `UiPrefs.filters.conflict` | aus |
| dort: „Mögliche Betrugs- und Phishing-Links“ | derselbe Schalter wie im Popup, `UiPrefs.hideScam` | an |
| Karte „Panda-Buddy“ | `UiPrefs.pandaBuddy` | aus |

Ist ein Filter an, steht im Popup eine leise Zeile wie „1 Inhaltsfilter an · 3 auf dieser Seite abgedeckt“; ein Klick darauf
öffnet das Dashboard. Die Schalter liest jeder Teil nur über `filtersOf` (`contracts/types.ts`).

**Ohne Schalter im Popup:** Feature `calibration` (Standard aus). Werbe-Hinweis, Art des Posts und Video-Mithören haben
keinen eigenen Schalter; der Lokal-Modus schickt keinen Ton und keine Bilder los.

**Im Build (`.env`):** `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `FEDO_CLOUD` (welcher Anbieter die Lücken füllt, wenn beide
Keys da sind; Standard `openrouter`), `FEDO_ANALYZER`, je Dienst `JEV_/STT_/VISION_/FACTCHECK_API_URL` und Modell,
`SIGHTENGINE_API_USER/SECRET`. Werte aus `.env` gehen immer vor. Neu für den Faktencheck auf OpenAI (Abschnitt 16):
`FACTCHECK_MODEL` mit „search“ im Namen nimmt nur den alten Weg, jeder andere Name nur den neuen; ohne den Eintrag versucht Contra
erst den neuen Weg und dann den alten.

**Feste Werte im Code** (kein Schalter, nur durch Code-Änderung): Bilder `perMinute: 20`, `burst: 10`, `perDay: 600`
(`extension/src/background.ts`); Video-Ton `SPEECH_SEC_PER_DAY = 60 * 60` (`extension/src/speech-budget.ts`) und
`MAX_SEC = 180` pro Video (`scraper/video.ts`); Liste der Nachrichtenseiten `scraper/platforms/news-hosts.json`.
Bildprüfung von Hand (Abschnitt 15): `MAX_RUNS_PER_PAGE = 60` (`extension/src/picture-hand.ts`); `HAND_LOOKS = ["hand", "confirm"]`
und `MEASURED` (`ai/picture-answer.ts`; nur nach einer Messung und zusammen mit `ai/test/picture-answer.test.ts` ändern); der
eigene Topf `perMinute: 20`, `burst: 10` (`handPictureBudget` in `extension/src/background.ts`). Faktencheck (Abschnitt 16):
höchstens 2 Prüfungen gleichzeitig (`MAX_IN_FLIGHT`) und harte Frist 14 s (`DEADLINE_MS`, beide in `ai/factcheck.ts`);
höchstens 4 Versuche pro Prüfung, keiner mit weniger als 4 s Restzeit (`MAX_TRIES`, `MIN_LEFT_MS` in `ai/rate-limit.ts`).

**Not-Aus im Code.** Jede Zeile ist ein fester Wert. Zum Umstellen: den Wert ändern, neu bauen, die Erweiterung neu laden und
den Ordner Fedo-Shield-Comet in deinem Benutzerordner neu kopieren. Alle Werte am 10.12.2026 im Code nachgesehen.

| Konstante | Datei | Gebaut | Was das Umstellen bewirkt |
|---|---|---|---|
| `OPENAI_RESPONSES_SEARCH` | `ai/factcheck.ts` | `true` | `false`: Jeder Faktencheck auf OpenAI nimmt wieder nur den alten Weg über das Suchmodell, wie vor dem 10.12. Dann passen wieder nur etwa drei Prüfungen in eine Minute (Abschnitt 16). |
| `CONTENT_FILTER` | `contracts/types.ts` | `true` | `false`: Der ganze Inhaltsfilter ist weg. Kein Schalter zählt, nichts wird abgedeckt, die Karte im Dashboard und die Zeile im Popup verschwinden. Der Betrugslink-Schalter im Popup bleibt. |
| `FILTER_KEYS_LIVE` | `contracts/types.ts` | `["politics", "conflict"]` | Die Kategorien, die du einschalten kannst. Nimmst du eine heraus, verschwindet ihr Schalter, und sie deckt nichts mehr ab, auch wenn sie gespeichert ist. Die zweite Stufe kommt nur zusammen mit `ASK_FILTER = true` hinein. |
| `ASK_FILTER` | `ai/content-filter.ts` | `false` | So gebaut: Die zwei Zusatzfragen der zweiten Filterstufe gehen nicht mit der Cloud-Anfrage mit; die Anfrage ist unverändert. `true` erst nach der Messung und nur zusammen mit `FILTER_KEYS_LIVE = FILTER_KEYS`. |
| `AHEAD_ON` | `extension/src/filter-gate.ts` | `true` | `false`: Contra fragt nie Posts unterhalb des sichtbaren Bereichs vorab an. Wirkt heute nicht: Vorab gefragt wird nur für die abgeschaltete zweite Stufe im Cloud-Modus auf X. |
| `PANDA_ON` | `ui/panda.ts` | `true` | `false`: kein Panda und keine Panda-Karte im Dashboard, egal was gespeichert ist. |
| `REST_NAMES_TECHNIQUE` | `ui/index.ts` | `true` | `false`: Die Marke unter dem Post zeigt wieder nur die Zahl („● 4“), wie vor dem 10.12. |
| `ASK_SITUATION` | `ai/situation.ts` | `true` | `false`: Die vier Fragen zur Kontextzeile in den Details (Wahl oder Volksabstimmung, Spendenaufruf, Aufruf zu Petition, Protest oder Boykott, Gerichtsverfahren oder Ermittlungen; nur Cloud) gehen nicht mit; kein Ergebnis hat dann eine Kontextzeile. |
| `AUTOMATIC_PICTURE_LOOKS` | `extension/src/picture-gate.ts` | `false` | So gebaut: Kein Einzelbild und kein Video-Standbild wird von selbst geschätzt (Abschnitt 15). `true` schickt sie wieder von selbst zur Schätzung; Plakette und zweiter Blick bleiben trotzdem aus (`estimateBadgeOf` liest immer „aus“). |
| `HOVER_ON_NEWS` | `extension/src/picture-hand.ts` | `true` | `false`: kein „Prüfe KI“ beim Ruhen der Maus auf Nachrichtenseiten; Klick und Rechtsklick bleiben. |
| `CLAIM_FALLBACK` | `ai/claims.ts` | `true` | `false`: Contra bietet wieder nur Sätze an, die allein 0,4 Punkte erreichen, wie vor dem 10.12. Ein Post wie der zum Bodensee bekommt dann keinen Knopf „Prüfen“ (Abschnitt 22). |

## Die Änderungen im Einzelnen

### 1. Name: aus Fedo Shield wird Contra

- **Umbenannt:** der Name der Erweiterung in `extension/_locales/en/messages.json` und `de/messages.json`
  (`extension/manifest.json` selbst ist unverändert, es liest den Namen von dort), alle sichtbaren Texte in Popup,
  Dashboard, Tools-Seite und Kontextmenü („Mit Contra prüfen“), `README.md`, `DEMO.md`, `docs/INSTALL.md`, der
  App-Name für Safari, die Kennung `X-Title: Contra` bei OpenRouter-Anfragen.
- **Absichtlich alt geblieben:** Speicherschlüssel (`fedo.ui.prefs`, `fedo.ui.stats`, `fedo.ui.log`, neu
  `fedo.ui.ads`, `fedo.pictures.day`, `fedo.speech.day`, `fedo.seen.texts`), Nachrichtentypen `fedo/…`, Port
  `fedo/stream`, Attribute `data-fedo-*`, das Element `<fedo-layer>`, Highlight-Namen `fedo-…`, das Konsolenpräfix
  `[fedo…]`, die Variablen `FEDO_ANALYZER`, `FEDO_CLOUD`, `FEDO_ALLOW_SHELL_KEY`, der Paketname `fedo`, der Ordner
  `fedo`, das Repository `Dietrx/Fedo`, der Comet-Ordner `Fedo-Shield-Comet`. Grund: Neue Speicherschlüssel würden
  gespeicherte Einstellungen und Statistiken verlieren.
- **Noch mit altem Namen:** `CLAUDE.md` (Titelzeile „Fedo Shield“) und `START_HERE.md` (im Text, Zeile 10), die Pläne in `docs/plan/`.

### 2. Regel: Contra verändert nie, wie ein Post aussieht

- **Was:** Alles, was Contra an einem Post zeigt (Ergebniszeile, Abdeckung, Ruhemodus-Schleier, Bild-Plaketten), ist
  eine Box in einer eigenen Ebene `<fedo-layer>` direkt unter `<html>`, ausgerichtet am Rechteck des Posts. In einen Post
  schreibt Contra nur Attribute `data-fedo-*` (Liste `DOM_MARKS` in `contracts/types.ts`: `id`, `part`, `at`, `media`,
  `root`, `collapsed`). Markierungen im Text sind `Range`-Objekte der CSS Custom Highlight API; der Text der Seite wird
  nicht in Elemente gepackt. Drei Arten: Textmarker für aufgeladene Wörter, Wellenlinie unter einer prüfbaren
  Behauptung, gepunktete Linie unter Werbung oder Köder; ein ganzer bewerteter Satz bekommt nur eine dünne Linie.
- **Wo:** `ui/layer.ts`, `ui/mark.ts` (Textsuche, Darstellung), `ui/marks.ts` (welche Wörter, wie viele, wann),
  `ui/tip.ts` (Hinweis beim Darüberfahren), `ui/scan.ts` (ein Umriss auf dem Post, der nach dem Öffnen der Details oder einem
  Klick auf eine Technik etwa eine Sekunde aufblitzt; als Animation am Post-Element, ohne Platz zu nehmen; der Puls während der
  Analyse ist gebaut, wird aber nirgends aufgerufen). Tests:
  `ui/test/untouched.test.ts`, `layer.test.ts`, `mark.test.ts`, `marks.test.ts`. Prüfwerkzeug: `ui/dev/layout-probe.ts`.
- **Abschalten:** Markierungen über „Markierungen im Text“ → „Aus“. Die Ebene selbst hat keinen Schalter, nur „Eingeschaltet“.
- **Nicht geprüft:** X mit Login; Highlight API in Firefox und Safari; Seiten mit strenger Content-Security-Policy (dort
  kann die Ersatz-Stilregel abgelehnt werden). Die Tests laufen in einem nachgebauten DOM (linkedom), nicht im Browser.

### 3. Die Ergebniszeile: ruhige Marke, volle Zeile bei Bedarf

- **Was:** In der Darstellung „Unter jedem Post“ (vorher „Unter dem Post“) ruht ein Ergebnis als kleine Marke (14 px hoch,
  höchstens 182 px breit, in schmalen Kacheln einer Nachrichten-Startseite 140 px; Abschnitt 14).
  Die volle Zeile erscheint, solange der Mauszeiger auf der Marke oder der aufgeklappten Zeile ist (nie schon, wenn er nur auf
  dem Post liegt; `idAt` in `ui/index.ts`), solange die Marke den
  Tastaturfokus hat und solange die Details offen sind. Einstellung „Ergebniszeile immer ganz zeigen“ (Standard aus)
  zeigt immer die volle Zeile, etwa für eine Demo. Gilt nur für „Unter jedem Post“.
- **Wo:** `ui/index.ts` (`restingNow`), `ui/styles.ts`, `ui/layer.ts` (`TAB`), `ui/prefs.ts`, `ui/popup/`. Test `ui/test/rest-chip.test.ts`.
- **Nicht geprüft:** ob die Marke auf x.com sicher über dem Rand des nächsten Posts endet (laut Kommentar in `ui/layer.ts`
  aus Kenntnis von X' Markup abgeleitet, nicht gemessen).

### 4. Werbung

- **Was:** Ein Chip pro Post: „Gekennzeichnete Werbung“ (Plattform, Seite oder der Post selbst nennt es Werbung),
  „Versteckte Werbung“ (etwas wird beworben, als persönlicher Tipp mit Code oder Link, und kein Werbehinweis wurde
  gefunden), „Werbung“ (offenes Verkaufsangebot im Feed). Auf Nachrichtenseiten zählen nur der Hinweis der Seite, eine
  Hinweiszeile oder ein Hashtag und bezahlte Links; dort nie „Werbung“ allein. Stammt der Befund von einem KI-Modell,
  steht „eine Schätzung“ dabei. Neu im Dashboard: der Abschnitt „Werbung, die dir gezeigt wurde“ mit eigenem Speicher
  `fedo.ui.ads` (höchstens 300 Einträge, gelöscht mit „Zurücksetzen“). Werbebanner auf Nachrichtenseiten werden nicht
  erfasst. Der Plattform-Filter im Dashboard hatte im letzten Commit nur Alle / X / TikTok; jetzt gibt es
  „Nachrichtenseiten“, Nachrichtenseiten stehen unter ihrem Hostnamen (nicht unter dem Autor eines Artikels), und
  weitere Plattformen bekommen einen Filter, sobald sie im Protokoll vorkommen.
- **Wo:** `ai/ads.ts` (Regeln), `ai/questions.ts` (`AD_QUESTIONS`, zwei Fragen im Cloud-Modus), `ui/log.ts`,
  `ui/dashboard/dashboard.ts` und `.html`. Tests `ai/test/ads.test.ts`, `ui/test/ads-log.test.ts`, `ui/test/dashboard.test.ts`.
- **Abschalten:** kein eigener Schalter.
- **Nicht geprüft:** Die Schwelle 0,6 für Modell-Antworten ist ungemessen. Ein Werbehinweis, der nur gesprochen oder im
  Bild gezeigt wird, kann übersehen werden (die Oberfläche sagt das neben dem Chip).

### 5. Art des Posts, Link-Befunde, Massenware

- **Art des Posts** (`ai/kind.ts`): Meinung, Behauptung, Nachricht, Werbung, Frage, Humor oder Satire. Sagt, wie der Post
  formuliert ist, nicht ob er stimmt. Ein persönlicher Post und jeder Post ohne klaren Gewinner bekommt keinen Chip.
  Cloud: drei Zusatzfragen plus die Humor-Antwort; Lokal: Wortregeln. Schwellen ungemessen.
- **Schwaches Signal** (`ai/weak.ts`): Bei kurzen Posts steht die stärkste Technik knapp unter der Schwelle, aber nur mit Zitat.
  Zählt nirgends mit.
- **Link-Befunde** (`ai/links.ts`): lokale Regeln, kein Link wird geöffnet oder aufgelöst. Ergebnis „möglicher
  Betrugslink“ (Krypto-Geschenke, nachgemachte Markenadressen, „schick X, bekomme Y zurück“) oder Massenware-Link. Die
  Seite rechnet das sofort selbst aus (`extension/src/content.ts`), damit ein Post schon vor der Cloud-Antwort verdeckt
  werden kann.
- **Massenware-Muster** (`ai/slop.ts`, `ai/with-slop.ts`): Die Form des Posts folgt Mustern von Massenware (Standard-Einstiege,
  Füllsätze, Listengerüste). Ein Muster allein reicht nie. „KI“ wird nur genannt bei eingefügter Chatbot-Anrede oder
  KI-Label der Plattform. Wiederholte Texte werden pro Browser-Sitzung gezählt, nur als gesalzene Hashes
  (`extension/src/seen-texts.ts`, `chrome.storage.session`).
- **Verdecken:** nur auf X (Prüfung `itemId.startsWith("x:")` in `ui/index.ts`). Ein Klick zeigt den Post.
- **Abschalten:** „Posts mit möglichem Betrugslink abdecken (X)“ aus (dann nur ein Hinweis); „Massenware-Posts“ auf
  „Kennzeichnen“ oder „Aus“. Für die Art des Posts gibt es keinen Schalter.
- **Nicht geprüft:** Laut `ai/slop.ts` wurde keine Massenware-Regel an echten Posts ausprobiert. Wie oft ein harmloser
  Post verdeckt wird, ist nicht gemessen.

### 6. Bilder

- **Seit dem 09.12.2026 abgeschaltet (Abschnitt 15):** das Einzelbild von selbst, der zweite Blick und die „KI?“-Plakette, die
  dieser Abschnitt beschreibt (`AUTOMATIC_PICTURE_LOOKS = false` in `extension/src/picture-gate.ts`); der Popup-Schalter der
  Plakette ist entfernt. Von selbst läuft nur noch der Blick auf die Bilder, der mit jedem Post im Feed mitläuft
  (`fedo/analyze`). Ein bestimmtes Bild prüft der Leser mit „Prüfe KI“; das hat einen eigenen Topf (Abschnitt 15).
- **Drei Stufen**, die stärkste gilt (`mediaTier` in `contracts/types.ts`): *Tatsache* (Label der Plattform oder
  signierte Herkunftsdaten) > *Angabe* (jemand Benennbares sagt es: der Post selbst, ein Community-Hinweis, ein Label auf
  der Seite, eine Bildunterschrift; `ai/stated.ts`) > *Schätzung* (Bildmodell oder Detektor). Eine niedrigere Stufe ersetzt
  nie eine höhere. Prozentzahlen werden nie gezeigt.
- **Bildgrenze:** alle automatischen Bildanfragen zusammen höchstens 20 pro Minute (Spitze 10) und 600 pro Kalendertag.
  Darüber bleibt ein Bild „nicht geprüft“. Prüfungen von Hand (Tools-Seite und „Prüfe KI“) haben seit dem 09.12. einen
  eigenen Topf und zählen hier nicht (Abschnitt 15). Für das Einzelbild von selbst holte die Seite die Bilddaten selbst
  (höchstens 4 pro Post, Logos und Profilbilder ausgenommen); seit `AUTOMATIC_PICTURE_LOOKS = false` geschieht das nicht
  mehr, und auch nicht auf Nachrichtenseiten. Der Blick, der mit jedem Post mitläuft, schickt auf X nur die Web-Adressen von
  höchstens 2 Bildern (`MAX_IMAGES` in `ai/vision.ts`), der Anbieter lädt sie selbst; auf Nachrichtenseiten schickt er keine
  Bilder (`ai/with-vision.ts`).
  Dateien: `extension/src/picture-budget.ts`, `extension/src/picture-gate.ts`, `scraper/pictures.ts`.
- **Zweiter Blick:** Eine Schätzung auf einem fotoähnlichen Bild wird bei eingeschalteter „KI?“-Plakette ein zweites Mal
  geprüft. Auf einem OpenAI-Endpunkt mit dem stärkeren Modell `OPENAI_CONFIRM_MODEL` = `gpt-6.1-terra` (`ai/provider.ts`),
  sonst mit demselben Bildmodell. Nur wenn auch dieser Blick Anzeichen sieht, erscheint die Plakette. Ein 403 oder 404
  auf das Modell schaltet den zweiten Blick ab. Dateien: `ai/vision.ts`, `ai/media-check.ts`, `ai/media-rank.ts`.
- **„KI?“-Plakette standardmäßig aus:** `ESTIMATE_BADGE_DEFAULT = false` in `contracts/types.ts`. Bleibt so: siehe
  Messung unten.
- **Messung vom 09.12.2026** (`eval/pictures/README.md`, Liste, Rohantworten und Bericht liegen daneben): 50 KI-Bilder,
  50 echte Fotos und 20 ungewöhnliche echte Fotos aus Wikimedia Commons; „KI“ oder „echt“ steht durch die Herkunft
  fest (Generator-Kategorie bzw. vor 2022 aufgenommen), nicht durch Ansehen. Ergebnis: Beide Blicke zusammen markierten
  0 von 70 echten Fotos, erkannten aber auch 0 von 50 KI-Bildern. Der schnelle Blick allein erkannte 6 von 50, fast nur
  Renderbilder mit sichtbaren Fehlern. Das stärkere Modell antwortete bei 35 von 50 KI-Bildern „nicht erkennbar“.
  Folge: Mit Ansehen allein erkennen diese Modelle KI-Bilder nicht verlässlich; die Plakette bleibt aus. Verlässlich
  bleiben Plattform-Label, Aussagen (Post, Community Note, Bildunterschrift) und sichtbare Generator-Zeichen.
  Kosten: rund 0,38 $.
- **Messwerkzeuge** (nicht Teil der Erweiterung): `ai/dev/list-commons.ts` listet Kandidatenbilder aus
  einer Wikimedia-Commons-Kategorie (öffentliche API, lädt und bewertet keine Bilder). `ai/dev/measure-pictures.ts`
  schickt die Bilder an die Modelle (Läufe A, B, C, T, G); ohne `--yes` zeigt es nur Plan und Kosten, mit `--offline`
  rechnet es aus gespeicherten Antworten. **Kostet Geld.**
- **Abschalten:** „KI-Hinweis auf Bildern“ aus; der Lokal-Modus schickt keine Bilder los.
- **Nicht geprüft:** Fehlalarmrate der Schätzung; das Modell `gpt-6.1-terra` wurde laut Code-Kommentar nie angefragt;
  Plattform-Labels auf Instagram und TikTok.

### 7. Video

- **Was:** Stumme oder auf null gestellte Videos werden nicht mitgehört, es geht kein Ton los (`scraper/video.ts`,
  `audible`). Höchstens 180 s Ton pro Video. Neu: höchstens 60 Minuten Ton pro Kalendertag
  (`extension/src/speech-budget.ts`), gezählt wird der gesendete Ton einschließlich des Schlussdurchgangs; die Anzeige im
  Popup heißt „Heute gehörte Video-Sprache“. Ab der ersten Sekunde zeigt das Video „Hört dem Video zu“ mit Countdown
  „nächstes Ergebnis in … s“ (`extension/src/video-reason.ts`, `ui/index.ts`). Schlussdurchgang: Am Ende einer
  Hör-Sitzung wird der ganze Ton noch einmal in einem Stück geschickt (nur bei mindestens zwei Stücken, höchstens 90 s,
  nicht bei Videos mit Plattform-Untertiteln) und ersetzt den gestückelten Text (`extension/src/whole-audio.ts`). Text,
  der im Video eingeblendet ist, wird aus Standbildern gelesen (`scraper/video-text-frames.ts`, `fedo/readFrames`); das
  zählt zur Bildgrenze. Seit dem 10.12. nicht mehr auf Nachrichtenseiten: Dort geht von einem Video weder Ton noch Standbild
  von selbst hinaus (Abschnitt 23).
- **Geparkt:** Live-Transkription per Stream (`ai/stt-live.ts`, `ai/stream-text.ts`, `ai/seam.ts`,
  `extension/src/stream-client.ts`) ist gebaut und getestet, aber **nicht angeschlossen**: `content.ts` und
  `background.ts` binden sie nicht ein, die Seite streamt deshalb nichts.
- **Abschalten:** Lokal-Modus (kein Ton geht los). Kein eigener Video-Schalter.
- **Nicht geprüft:** Video mit Ton auf dem echten X seit der Korrektur (laut Checkliste nur in Tests); Firefox
  (`mozCaptureStream`); Safari 17 kann den Ton nicht abgreifen.

### 8. Faktencheck, Zwischenspeicher, Tools-Seite

- **Was:** Faktencheck in der Ergebniszeile, über das Kontextmenü („Mit Contra prüfen“) und auf der Tools-Seite.
  `extension/src/fact-cache.ts`: Ein fertiger Check mit Webquellen wird 6 Stunden gehalten (höchstens 200, nur im
  Speicher des Hintergrundprozesses). Läuft dieselbe Anfrage schon, bekommt der zweite Aufruf dasselbe Ergebnis, es geht
  nichts doppelt los. Der Schlüssel enthält Satz, Umfeld, Seitenadresse und Sprache. „Offline“, Zeitüberschreitung und
  Fehler werden nicht gespeichert.
- **Tools-Seite** (`ui/tools/tools.html`, `tools.ts`, `tools-logic.ts`; Popup: „Link oder Satz prüfen“, „Bild auf KI
  prüfen“): Ein Link öffnet sich in einem neuen Tab, und die Seitenprüfung startet dort, wo Contra von selbst läuft;
  sonst steht dort der Hinweis auf „Diese Seite prüfen“ (`fedo/checkLink`, `extension/src/link-check.ts`). Ein Bild kann
  hineingezogen, eingefügt oder gewählt werden (`fedo/checkPicture`); Herkunftsdaten der Datei werden lokal gelesen
  (`ai/provenance.ts`), das Bildmodell nur im Cloud-Modus.
- **Abschalten:** „Behauptungen prüfen“ aus; im Lokal-Modus gibt es keine Websuche.
- **Nicht geprüft:** Tools-Seite in Firefox und Safari.

### 9. Sprachen

- **Was:** Eine Spracheinstellung oben im Popup, Englisch und Deutsch (`LANGS` in `contracts/locales.ts`). Sie gilt für
  Popup, Ergebnisse auf der Seite, Dashboard, Tools-Seite, Kontextmenü und die Texte, die Modelle schreiben. Posts und
  Zitate bleiben in ihrer Sprache. Die Auswahl selbst gab es schon im Commit `e4f366f`; neu sind ihr Platz oben im
  Popup, alle neuen Texte in beiden Sprachen und gemeinsame Tabellen in `contracts/locales.ts` (Wirkung jeder Technik,
  Forschungszeile auf Deutsch, Art des Posts, Werbe-Namen).
- **Wo:** `ui/i18n/en.ts`, `ui/i18n/de.ts`, `contracts/locales.ts`, `extension/src/reader-lang.ts`. Test `ui/test/i18n.test.ts`
  prüft, dass jede Sprache jeden Schlüssel hat.
- **Geändert:** Der deutsche Name von `synthetic_media` heißt jetzt „Mögliche KI-Medien“ (vorher „Spuren synthetischer Medien“).

### 10. Nachrichtenseiten

- **Was:** `www.thesun.co.uk` läuft von selbst: Marken unter den Kacheln der Startseite, der Artikel auf einer Artikelseite.
  Der Build trägt die Hosts aus `scraper/platforms/news-hosts.json` in das erzeugte Manifest ein; `extension/manifest.json`
  bleibt unverändert. Die Seitenregeln stehen in `scraper/platforms/news-sites.ts`, das Lesen in `scraper/platforms/web.ts`.
  Eine fast leere Seite eines Nachrichten-Hosts, die kein Artikel ist (weniger als 12 Wörter, `MIN_AUTO_SNAPSHOT_WORDS`,
  etwa die Seite „Verification failed“), wird nicht analysiert. Längere Artikel können im Cloud-Modus die Zeile
  „Einseitige Darstellung“ bekommen, ausdrücklich als Schätzung.
- **Datenschutz:** Im Cloud-Modus geht der Text von The Sun ohne Klick an den Anbieter. Von einem Video dort geht seit dem
  10.12. nichts von selbst hinaus (Abschnitt 23).
- **Abschalten:** „Nachrichtenseiten, automatisch“ aus. Andere Seiten nur über „Diese Seite prüfen“.
- **Nicht geprüft:** The Sun nach der Cookie-Zustimmung und Artikel nur für Mitglieder (laut `news-sites.ts`).

### 11. OpenAI als Anbieter

- **Key:** `OPENROUTER_API_KEY` oder `OPENAI_API_KEY` in `.env` (nie in Git, steht in `.gitignore`). Sind beide da,
  entscheidet `FEDO_CLOUD`. Ein Key geht nur an die Adressen seines Anbieters. Der Build schreibt die Keys in `dist/`,
  `dist-firefox/`, `dist-safari/` (alle von Git ignoriert): Diese Ordner nie weitergeben. `scripts/save-key.sh` legt einen
  Key ab, ohne ihn anzuzeigen.
- **Welches Modell was macht** (`ai/provider.ts`, `OPENAI_MODELS`; Werte aus `.env` gehen vor):

| Aufgabe | OpenAI | OpenRouter (Standard) |
|---|---|---|
| Technik-Werte | `gpt-6-luna` über `/v1/decisions` | Jev `typesafe/jev-1.13` |
| Technik-Werte per Chat (wenn `JEV_API_URL` eine Chat-Adresse ist) | `gpt-6-luna` | `anthropic/claude-haiku-4.5` |
| Bilder | `gpt-6-luna`; zweiter Blick `gpt-6.1-terra` | `google/gemini-3.1-flash-lite` |
| Sprache in Videos | `gpt-transcribe` | `google/gemini-3.1-flash-lite` |
| Faktencheck mit Websuche | `gpt-5-search-api` | `google/gemini-3.1-flash-lite`, Suche `parallel` |
| Live-Transkription (nicht angeschlossen) | `gpt-live-transcribe` | – |

- `ai/provider.ts` passt die Anfrage an das jeweilige Modell an und repariert sie nach einer Ablehnung (HTTP 400).
  `npm run doctor` prüft jede Funktion gegen den echten Anbieter (kostet Geld). Berichte: `docs/plan/reports/openai-*.md`,
  `eval/reports/openai-*.json`.
- **Abschalten:** „Analyse“ auf Lokal; anderer Anbieter über `FEDO_CLOUD` und neuen Build.
- **Nicht geprüft:** Die Modellnamen stammen laut Kommentar aus der OpenAI-Dokumentation vom 06.12.2026, der Name des zweiten Bild-Modells (`gpt-6.1-terra`) vom 09.12.2026.

### 12. Gemeinsame Schnittstelle (`contracts/`)

Die vollständige Liste steht unten unter „Für das Team“. Die Projektregel: `contracts/` ändert sich nur nach Absprache.

### 13. Tests und Prüfungen

Am 10.12.2026 um 10:12 vom Lead auf dem letzten Stand ausgeführt, mit allem aus Abschnitt 14 bis 24 (also nach den Fixes der
Gegenprüfung durch Codex und nach der neuen Antwortform des Faktenchecks):

| Befehl | Ergebnis |
|---|---|
| `npm run typecheck` | grün |
| `npm run check:boundaries` | grün („path boundaries OK“) |
| `npm run test:glue` (neu) | 397 von 397 |
| `npm run test:ui` | 667 von 668, 1 übersprungen: der Test, der nur bei `PANDA_ON = false` läuft |
| `npm run test:ai` | 586 von 590, 4 übersprungen: die 3 Tests der zweiten Filterstufe, die erst mit `ASK_FILTER = true` laufen, und der Test, der nur bei `CLAIM_FALLBACK = false` läuft |
| `npm run test:scraper` | 238 von 238 |
| `npm run test:eval` | 27 von 27 (plus Typprüfung von `eval/`) |
| `npm run eval` | 86 von 86 Regressionsfällen (lokale Engine) |
| `npm run build` | durchgelaufen |
| `npx tsx ui/dev/contract-coverage.ts` | „UI covers the contract.“ (früherer Lauf am 10.12., nach Abschnitt 14; nicht wiederholt) |

Zusammen: 1.915 Tests bestanden, 5 absichtlich übersprungen, keiner fehlgeschlagen. **Nicht ausgeführt:** `npm run check`
als ein Befehl (seine Teile Typprüfung, Grenzen, Regressionsfälle und Build liefen einzeln grün), `npm run dev:ai`,
`npm run test:topics` (gehört zu `npm run test:all`), `npm run doctor` und `npm run package`.

**Im Browser** (Chromium, 10.12., vom Lead): Offline-Testseiten, die X nachbauen. Angesehen: Marken unter den
Posts, die Pille oben rechts, die angeheftete Karte, „Prüfe KI“ auf einem Bild, die Abdeckung des Inhaltsfilters und sein
Schalter im Dashboard, der Panda und ein echter Faktencheck auf Deutsch und Englisch. Ergebnis: kein Seitenfehler, die Boxen der
Posts unverändert, in Ruhe läuft keine Animation. **Nicht dabei:** X mit Login und die echte Seite von The Sun (beide lassen den
Testbrowser nicht hinein), schmale Kacheln mit der neuen Marke (Abschnitt 21), Firefox und Safari.

**Messung mit dem echten Anbieter:** der Faktencheck an 48 Testaussagen (Abschnitt 16). Die Aussagen liegen in
`eval/gold/claims.jsonl`; `npm run eval:factcheck` prüft sie gegen den echten Anbieter (kostet Geld) und schreibt das Ergebnis nur
auf den Bildschirm, ein Bericht liegt nicht im Repository. Dazu am 10.12. 10 selbst geschriebene Posts im Feed-Stil
(Abschnitt 22); das Skript dafür liegt außerhalb der gemeinsamen Projektdateien. Beide Messungen liefen noch mit der alten
Antwortform (Urteil zuerst); was danach gemessen wurde, steht in Abschnitt 24.

**Die CI** (`.github/workflows/ci.yml`, bei jedem Push und Pull Request) führt nur `npm ci`, `npm run check` und
`npm run dev:ai` aus. **Die Testsuiten (`test:glue`, `test:ui`, `test:ai`, `test:scraper`, `test:eval`, `test:topics`)
laufen in der CI nicht.** Sie müssen vor einem Merge von Hand laufen. Die Befehlstabelle in `README.md` („Run it“) nennt
die neuen Testbefehle noch nicht.

### 14. Größere Marken und „Contra oben rechts“

- **Was, Marken:** Die ruhige Marke unter jedem Post ist etwa 30 % größer: Punkt 8 statt 6 px, Zahl, Wort und Ohr 13 statt
  10 px, höchstens 182 statt 140 px breit; schmale Kacheln einer Nachrichten-Startseite (`data-compact`) bleiben bei 140 px.
  Die Höhe bleibt 14 px, davon 2 px auf dem Post und 12 px darunter: Auf X sind zwischen zwei Posts nur etwa 12 px frei, eine
  höhere Marke läge auf dem nächsten Post. Die Marke wird deshalb nur breiter. Werte in `TAB` (`ui/layer.ts`) und `REST_CSS`
  (`ui/styles.ts`).
- **Was, die Pille:** In der Darstellung „Unter jedem Post“ sitzt oben rechts eine kleine feste Pille „Contra ● 2 ˅“
  (`<fedo-top>`, direkt unter `<body>`). Sie zeigt die Marke des Posts, der gerade am meisten zu sehen ist, und wechselt beim
  Scrollen ohne Bewegung. Sie erscheint erst, wenn Contra auf der Seite etwas gelesen hat. Buddy und Fokus haben keine Pille.
- **Die Karte darunter:** Ein Druck auf die Pille heftet die Contra-Karte (die Karte der früheren Darstellung „Oben rechts“)
  6 px unter die Pille. Sie folgt dem Post, der gerade am meisten zu sehen ist (was man liest, kann Contra nicht wissen;
  die Texte sagen deshalb „der Post, der gerade zu sehen ist“). Ein zweiter Druck, das × oder Esc (mit dem Fokus in Pille
  oder Karte) schließt sie, die Pille bleibt. Contra merkt sich das (`UiPrefs.topPinned`), auch für die nächste Seite. Beim
  ersten Anheften erklärt eine Zeile mit „Verstanden“ die Bedienung, danach nie wieder (`UiPrefs.topTipSeen`).
- **Alt+Umschalt+C:** setzt den Fokus auf die Pille, ohne die Seite zu scrollen, und heftet die Karte an. Nicht, solange man
  in ein Feld der Seite tippt, und nicht, solange die Pille ausgeblendet ist (dann geschieht nichts, und nichts wird
  gespeichert). Contra nimmt der Seite die Tasten nicht weg (kein `preventDefault`).
- **„Oben rechts“ fällt weg:** Das Popup bietet „Unter jedem Post“ (vorher „Unter dem Post“), Buddy und Fokus. Eine gespeicherte
  Darstellung `hud` wird als „Unter jedem Post“ mit angehefteter Karte gelesen (`withDefaults` in `ui/prefs.ts`) und beim
  nächsten Speichern so geschrieben. Ein erzwungenes `hud` (Spielwiese, Snapshot, Tests) zeichnet wie bisher nur die Karte.
- **Nachrichtenartikel:** Unter einem Artikel steht keine Marke, und die Karte öffnet sich nicht mehr von selbst. Die Pille
  zeigt „Contra Seite ● 2“, ein Druck zeigt die Karte mit dem Ergebnis des Artikels; ein Artikel im Bild geht dabei einer
  Kachel daneben vor. „Diese Seite prüfen“ endet bei einem Artikel mit „Details: oben rechts auf der Seite auf Contra
  drücken.“ Ist „Contra oben rechts“ aus, gilt das Alte: Der Artikel bekommt die zugeklappte Karte oben rechts, und das
  Popup sagt „Details: in der Contra-Karte auf der Seite.“
- **Platz und Ausblenden:** Die Pille beginnt 12 px unter dem oberen und 16 px vor dem rechten Fensterrand. Sie rutscht unter
  Eingabefelder, unter Bedienelemente von Kopfleiste, Navigation und Reitern und unter Bedienelemente fester oder klebender
  Leisten bis 160 px Höhe (auf X soll sie so unter dem Suchfeld landen). Gewöhnliche Links im Inhalt schieben sie nie. Ist
  das obere Drittel belegt, geht sie nach unten rechts (16 px). Ist auch dort kein Platz, blendet sie sich mit ihrer Karte
  aus (`data-hide="nofree"`), statt auf Bedienelementen der Seite zu liegen, schreibt einmal
  `[fedo:ui] top pill: no free place, hidden until the next look` in die Konsole und erscheint beim nächsten Nachsehen
  wieder, sobald ein Platz frei ist. Wird oben (12 px) wieder frei, geht sie dorthin zurück; solange oben belegt ist,
  behält sie einen tieferen Platz, der frei bleibt. Bis zu ihrem ersten Nachsehen (eine Aufgabe nach dem Anlegen) ist sie
  ausgeblendet (`data-hide="start"`), damit sie nicht für einen Moment am Startplatz oder über einem offenen Dialog erscheint.
  Mit ihrer Karte verschwindet sie im Vollbild, unter einem sichtbaren Dialog der Seite (`dialog[open]`,
  `[aria-modal="true"]`), unter einer festen Ebene über mindestens 60 % des Fensters (gedacht für Fotoansicht und
  Cookie-Dialog) und in Fenstern unter 500 px Breite. Sie sieht nur nach einem Ereignis der Seite neu nach (Größenänderung,
  Ende des Scrollens, Klick, Enter, Esc oder Leertaste, Vollbild, Zurück); kein Timer läuft dauernd.
- **Popup:** Unter den Knöpfen steht „So nutzt du Contra“ mit drei Zeilen (Scrollen, Contra oben rechts, alles andere). Der
  Schalter „Contra oben rechts“ steht unter „Ergebnisse zeigen“ und ist samt Beschriftung ausgegraut, solange nicht „Unter
  jedem Post“ gewählt ist. Ein Hinweis in Klammern daneben sagt, dass er nur mit „Unter jedem Post“ wirkt
  (`popup.topPillHint`, auch als Beschreibung des Schalters für Screenreader). Ändern sich Schalter oder Darstellung anderswo
  (etwa im Popup eines anderen Fensters), folgen ein offenes Popup und seine Zeile „Details: …“ sofort.
- **Wo:** `ui/top-pill.ts` (neu), `ui/index.ts`, `ui/prefs.ts`, `ui/layer.ts`, `ui/styles.ts`, `ui/popup/popup.html`,
  `popup.ts`, `check-view.ts`, `ui/i18n/en.ts` und `de.ts` (`top.*`, `popup.how.*`, `popup.topPill`, `popup.run.where.top`).
  Tests: `ui/test/top-pill.test.ts` und `top-card.test.ts` (neu), `rest-chip.test.ts`, `layer.test.ts`, `untouched.test.ts`,
  `contra-overlay.test.ts`, `popup-check.test.ts`, `tools.test.ts`, `i18n.test.ts`. `ui/test/hud-strip.snapshot.json` ist unverändert.
- **Abschalten:** Zahnrad → „Contra oben rechts“ aus (`UiPrefs.topPill`). Die größeren Marken haben keinen Schalter.
- **Nicht geprüft:** X mit Login (steht die Pille frei vom Suchfeld, liegt die Marke auf dem Profilbild des nächsten Posts?)
  und The Sun nach der Cookie-Zustimmung. Im Browser nur auf Offline-Testseiten gesehen, die X nachbauen (10.12., Abschnitt 13:
  Marken, Pille und angeheftete Karte). Die Tests laufen in linkedom, das kein Layout und kein `elementsFromPoint` kennt. Platz
  und Ausblenden sind in den Tests deshalb nur mit reinen Funktionen und Attrappen geprüft, die Tastenkombination nur mit
  nachgebauten Tastendrücken.

### 15. Bild auf KI prüfen, dort wo es ist

- **Was:** Auf einem Bild, das man vor sich hat, erscheint ein kleiner Knopf „Prüfe KI“ (oben in der Mitte des Bildes, 10 px
  unter seiner Oberkante, in Contras eigener Ebene). Contra nimmt der Seite dabei keinen Klick weg: Der Klick aufs Bild bleibt
  der Seite. Erst ein Klick auf den Knopf startet eine Prüfung; ein Klick, den ein Skript auslöst, startet nichts. Der Knopf
  zählt „Prüfe … 10“, „Prüfe … 9“ … herunter (feste Frist 10 s) und zeigt dann eine von drei Antworten:
  - **„Ja: KI-erzeugt“** nur mit etwas, worauf man zeigen kann: das KI-Label der Plattform, eine Angabe im Post (etwa
    „#aiart“), ein Community-Hinweis, die Bildunterschrift, auf der Tools-Seite die Herkunftsdaten der Datei, oder das
    Wasserzeichen eines Bildgenerators (etwa „Grok“), wenn **beide** Blicke es gelesen haben.
  - **„Wahrscheinlich KI“**: Ein Modell hat auf einem Foto einen Fehler benannt, den man selbst nachsehen kann, oder nur einer
    der beiden Blicke hat ein Generator-Wasserzeichen gelesen. Eine Schätzung.
  - **„Am Aussehen nicht zu erkennen“**: Ein Modell hat hingesehen, und nichts davon zählt. Das heißt **nicht** „echt“; ein
    „Nein“ gibt es absichtlich nicht.
  - sonst ein Grund, etwa „Keine Antwort in 10 Sekunden“ (mit „Noch einmal“) oder „Bildprüfung braucht den Cloud-Modus“.
  „Details“ öffnet eine Karte unter dem Knopf: wer was sagt, was die beiden Blicke benannt haben (die Karte sagt
  „Prüfungen“), was das Bild zeigt (die Anweisung an das Modell verlangt, Personen nur zu beschreiben und nie nach dem
  Aussehen zu benennen; prüfen kann der Code das nicht), Text im Bild und ob eine verkleinerte Kopie oder nur die Web-Adresse
  des Bildes an den KI-Dienst ging. „Zu diesem Bild gibt es keine Kennzeichnung …“ steht nur, wenn Contra den Post (oder
  Artikel) zu dem Bild gelesen hat; sonst (Rechtsklick auf einer anderen Seite, ein Post, den Contra nicht kennt) sagt die
  Karte, dass kein Post gelesen wurde, und auf der Tools-Seite fehlt der Satz. Esc oder × schließt die Karte. Das × am Knopf
  („Für dieses Bild ausblenden“) gibt es schon an „Prüfe KI“ und blendet den Knopf für dieses Bild aus. Esc blendet einen
  Knopf aus, der nicht auf X' Bildansicht sitzt, aber nie während einer laufenden Prüfung. Dasselbe Bild noch einmal auf
  derselben Seite zeigt das Ergebnis sofort, ohne neue Anfrage; läuft seine Prüfung noch (Bildansicht geschlossen, ein
  anderes Foto dazwischen), zählt der Knopf weiter, ohne zweite Anfrage.
- **So benutzt man es:**
  - **Auf X:** ein Bild anklicken. X öffnet seine Bildansicht wie immer; Contra sieht 0,25, 0,7 und 1,5 s nach dem Klick
    nach, und dann sitzt „Prüfe KI“ auf dem großen Bild. Ein Pfeil zum nächsten Foto nimmt den Knopf mit. Eine direkt
    geöffnete `/photo/`-Adresse wird ebenso 0,25, 0,7 und 1,5 s nach dem Laden angesehen. Im Feed erscheint nichts von
    selbst, auch nicht beim Ruhen der Maus.
  - **Auf Nachrichtenseiten:** Die Maus 0,6 s auf einem großen Bild ruhen lassen (mindestens 300 × 200 px; kleine Kacheln
    bleiben ruhig), oder das Bild anklicken: Liegt es 0,7 s später noch unter dem Klickpunkt, erscheint der Knopf. Er geht mit
    der Maus wieder weg, außer während einer Prüfung oder solange ein Ergebnis steht. Das Ruhen der Maus ist das Einzige an
    dieser Funktion, das ohne Klick erscheint; `HOVER_ON_NEWS = false` in `extension/src/picture-hand.ts` schaltet nur das ab
    (Klick und Rechtsklick bleiben).
  - **Überall, auch im Feed von X:** Rechtsklick aufs Bild → „Mit Contra prüfen: Ist dieses Bild KI?“. Der Knopf erscheint
    auf diesem Bild und zählt schon. Der Menüeintrag erscheint erst, nachdem die Erweiterung einmal neu geladen wurde.
  - **Tools-Seite** (Popup → „Bild auf KI prüfen“): Datei hineinziehen; im Cloud-Modus zählt die Seite dieselben 10 s
    herunter wie der Knopf (und schickt dieses Ende als `deadlineAt` mit), dann zeigt sie dieselbe Antwort (fett) und
    dieselben Zeilen wie die Karte, dazu, was die Datei selbst sagt.
  - **Lokal-Modus:** derselbe Knopf, aber nichts wird geladen oder gesendet. „Ja: KI-erzeugt“, wenn der Post selbst ein Label
    oder eine Angabe trägt (auf der Tools-Seite: wenn die Herkunftsdaten der Datei KI-Erzeugung nennen), sonst
    „Bildprüfung braucht den Cloud-Modus“.
- **Tastatur und Bildschirmleser:** Der Knopf bleibt beim Herunterzählen derselbe (`aria-disabled`, er behält den Fokus);
  lag der Fokus auf Contras Knopf, liegt er nach dem Ergebnis auf „Details“ und nach dem Schließen der Karte wieder dort.
  Einen Fokus in der Seite nimmt Contra nie weg. Das Ergebnis sagt eine Statuszeile an, die von Anfang an da ist. Nicht
  gelöst: Der Knopf steht am Ende der Tab-Reihenfolge, und X' Bildansicht hält den Fokus in sich fest; ein Tastenkürzel gibt
  es nicht, weil Contra der Seite keine Taste wegnimmt. Mit der Tastatur allein ist dort die Tools-Seite der Weg.
- **Wie gut:** Gemessen an den gespeicherten Antworten vom 09.12.2026 (`eval/pictures/`, 50 KI-Bilder, 50 gewöhnliche und
  20 ungewöhnliche echte Fotos aus Wikimedia Commons): KI-Bilder 3 „Ja“ (Wasserzeichen von beiden Blicken gelesen),
  5 „Wahrscheinlich KI“, 42 „Am Aussehen nicht zu erkennen“; echte Fotos 0 von 50 gewöhnlichen und 1 von 20 ungewöhnlichen
  „Wahrscheinlich KI“. Diese Zahlen stehen auch in der Karte („In unserem kleinen Test …“) und sind im Test
  `ai/test/picture-answer.test.ts` festgeschrieben. Zeichnungen und 3D-Grafiken bekommen vom Aussehen her nie „Wahrscheinlich
  KI“: Wie oft menschengemachte fälschlich markiert würden, ist nicht gemessen. Lauf P (eine gründlichere Anweisung auf
  demselben Modell) fand 0 von 50 KI-Bildern; deshalb bleibt alles, wie es ist (`eval/pictures/README.md`).
- **Grenzen und Kosten:** Eine Prüfung sind 2 Anfragen an dasselbe schnelle Bildmodell, gleichzeitig. Sie haben einen eigenen
  Topf im Hintergrund: 20 Anfragen pro Minute, höchstens 10 auf einmal (also 5 Prüfungen hintereinander); zählen **nicht**
  zum Tageswert „Heute geprüfte Bilder“ und werden vom Tageslimit von 600 nie gestoppt. Höchstens 60 gesendete Prüfungen pro
  geladener Seite, danach „Genug Bildprüfungen auf dieser Seite“. Kann die Seite das Bild nicht selbst lesen, geht statt der
  Kopie die Web-Adresse des Bildes an den KI-Dienst; die Karte sagt dann genau das. In einem nativen modalen `<dialog>` des
  Browsers gibt es keinen Knopf (er läge unter dem Dialog oder wäre tot); die Tools-Seite ist dann der Weg.
- **Was wegfällt:** Der Popup-Schalter für die „KI?“-Plakette auf Bildern (experimentell) ist verschwunden. Ein gespeicherter
  Wert `aiEstimateBadge: true` wird als `false` gelesen und beim nächsten Speichern so geschrieben (`withDefaults` in
  `ui/prefs.ts`; das Content-Skript liest ihn ebenso als `false`, `estimateBadgeOf` in `extension/src/picture-gate.ts`);
  damit gibt es keine Plakette und keinen zweiten Blick aus Abschnitt 6 mehr. Mit
  `AUTOMATIC_PICTURE_LOOKS = false` schickt Contra auch keine Einzelbilder und keine Video-Standbilder mehr von selbst zur
  Schätzung, auch nicht auf Nachrichtenseiten.
- **Was noch von selbst läuft:** Der Blick auf die Bilder, der mit jedem Post im Feed mitläuft (in `fedo/analyze`), schätzt
  weiter. Er füllt im Ergebnis die Zeile „Mögliche KI-Medien“ mit dem Wort „Schätzung“ (Signal `synthetic_media`) und in der
  Fokus-Darstellung die Zeile „Eine Prüfung sah mögliche KI-Anzeichen · eine Schätzung“ (`media.oneLook`). Diese Zeilen
  können eine Schätzung zeigen, während die Prüfung von Hand desselben Bildes „Am Aussehen nicht zu erkennen“ sagt. Sie
  werden heute nicht entfernt.
- **Wo:** `ai/picture-verdict.ts`, `ai/picture-answer.ts` (neu); `scraper/lightbox.ts` (neu), `scraper/pictures.ts`
  (`pictureCopy`); `ui/picture-check.ts`, `ui/picture-lines.ts`, `ui/i18n/picture-check.ts` (neu; `ui/index.ts` und
  `ui/styles.ts` unverändert); `extension/src/picture-hand.ts` (neu), `extension/src/picture-gate.ts`, `content.ts`,
  `background.ts` (Menüeintrag, eigener Topf); `ui/tools/tools.ts`, `tools-logic.ts` (sendet `explain: true`);
  `ui/popup/popup.html`, `popup.ts`, `ui/prefs.ts` (Schalter entfernt). Gemeinsame Schnittstelle: neue Typen
  `PictureEvidence`, `PictureLook`, `PictureAnswer`, optionale Felder `explain`, `evidence`, `deadlineAt` und `answer`,
  `FIXTURE_PICTURE_ANSWERS` in `contracts/fixtures.ts`. Tests: `ai/test/picture-answer.test.ts`, `picture-verdict.test.ts`,
  `scraper/test/lightbox.test.ts`, `ui/test/picture-check.test.ts`, `picture-lines.test.ts`, `tools.test.ts`,
  `extension/src/picture-hand.test.ts`.
- **Abschalten:** Zahnrad → „KI-Hinweis auf Bildern“ aus (dann kein Knopf und kein Menüergebnis); Lokal-Modus (nichts wird
  gesendet); nur das Ruhen der Maus: `HOVER_ON_NEWS = false` und neu bauen.
- **Nicht geprüft:** Im Browser nur auf einer Offline-Testseite gesehen (10.12., Abschnitt 13), nicht auf X mit Login.
  X' Bildansicht mit Login hat niemand gesehen: Die Erkennung
  beruht auf allgemeinem Wissen über X' Markup und einer selbst geschriebenen Testseite (`scraper/test/fixtures/x-lightbox.html`);
  klappt sie nicht, ist der Rechtsklick der Weg. Ob X Fokus oder Klicks im Dialog abfängt, bevor Contras Knopf sie bekommt,
  ist offen. Fokus und Ansage sind nur in einer nachgebauten Seite getestet, nie mit einem echten Bildschirmleser. Deutsche
  Antworten des Modells und die zwei neuen Beschreibungsregeln wurden nie gemessen. Die Zahlen stammen aus
  120 Commons-Bildern mit 500 px, nicht aus X' Bilddateien.

### 16. Faktencheck: ein zweiter Weg ins Netz und Geduld bei „zu viele Anfragen“

- **Was:** Ein Druck auf „Prüfen“ bei einer Behauptung bringt auf OpenAI jetzt nach etwa 4 s ein Urteil („Von Quellen gestützt“,
  „Von Quellen nicht gestützt“, „Umstritten“ oder „Nicht prüfbar“), eine kurze Zusammenfassung und Links zu den Quellen, auf
  Deutsch und Englisch. Vorher kam bei 5 von 12 Testaussagen eine Antwort aus dem Netz. Der Grund: Das Suchmodell hat ein Budget
  von 45.000 Tokens pro Minute, eine Prüfung braucht dort etwa 16.500, also passen nur etwa drei Prüfungen in eine Minute; den Rest
  hat der Anbieter abgelehnt. Der neue Weg braucht etwa 8.700 Tokens pro Prüfung bei 2.000.000 pro Minute.
- **So läuft eine Prüfung:** Zuerst fragt Contra das normale Textmodell mit eingeschalteter Websuche (die Responses API,
  `/v1/responses` mit dem Werkzeug `web_search` und `tool_choice: "required"`: das Modell muss suchen, bevor es antwortet). Die
  Antwort hat eine feste Form: erste Zeile „VERDICT: … CONFIDENCE: …“, dann ein bis drei Sätze, jeder mit seiner Quelle
  (`SYSTEM_CITED`; gelesen von `parseProse`). Abschnitt 24 hat diese Reihenfolge umgedreht: erst die Sätze mit Quellen,
  das Urteil in der letzten Zeile. Scheitert dieser Weg, gibt er kein lesbares Urteil oder keine Quelle, übernimmt
  innerhalb derselben Frist das Suchmodell wie bisher. Nach zwei solchen Übergaben hintereinander ruht der neue Weg 10 Minuten.
  Quellen kommen nur aus den Zitat-Angaben des Anbieters (`url_citation`), nie aus Links, die das Modell selbst schreibt; ohne
  Quelle heißt das Urteil „Nicht prüfbar“. Höchstens 2 Prüfungen laufen gleichzeitig, die anderen warten der Reihe nach; harte
  Frist 14 s.
- **Wenn der Anbieter „zu viele Anfragen“ sagt:** Contra versucht es nur bei diesen Antworten noch einmal (HTTP 429, dazu einmal
  pro Prüfung ein 503) und wartet so lange, wie der Anbieter sagt (aus seinen Kopfzeilen oder seinem Fehlertext, sonst 800 ms).
  Höchstens 4 Versuche, keiner mit weniger als 4 s Restzeit. Klappt es nicht, nennt die Karte als Grund „Zu viele Prüfungen in
  kurzer Zeit.“ statt nur einer allgemeinen Fehlermeldung. Die Zeilen im Protokoll enthalten keinen Key und keine Organisationskennung.
- **Wo:** `ai/rate-limit.ts` (neu; die Regel `afterRefusal`, die Warteschlange `createSlots`), `ai/responses-search.ts` (neu),
  `ai/factcheck.ts`. Gilt nur für OpenAI; der Weg über OpenRouter ist unverändert. Tests: `ai/test/rate-limit.test.ts`,
  `ai/test/responses-search.test.ts`, `ai/test/factcheck.test.ts`.
- **Geprüft:** Gemessen mit dem echten Anbieter an 48 Testaussagen (`eval/gold/claims.jsonl`: 24 auf Englisch, 24 auf Deutsch;
  20 stimmen, 20 stimmen nicht, 8 sind nicht prüfbar). Alle 48 wurden aus dem Netz beantwortet, alle 48 Urteile wie erwartet, im
  Mittel nach 3,8 s, alle innerhalb von 15 s. Ein erster Bau des neuen Wegs kam auch nur auf 5 von 12: Die Anweisung verlangte
  eine JSON-Antwort ohne Links, und so kam keine Quelle zurück; deshalb die feste Antwortform oben. Im Browser auf der
  Offline-Testseite: „Prüfen“ zeigt nach etwa 4 s Urteil, Zusammenfassung und Quellen, auf Deutsch und Englisch. Das alles
  ist mit der alten Antwortform gemessen (Urteil zuerst); die Messungen danach stehen in Abschnitt 24.
- **Abschalten:** `OPENAI_RESPONSES_SEARCH = false` (`ai/factcheck.ts`) und neu bauen: dann nur noch der alte Weg. Über `.env`:
  `FACTCHECK_MODEL` mit „search“ im Namen erzwingt den alten Weg, ein anderer Name nur den neuen. „Behauptungen prüfen“ im Popup
  schaltet den Faktencheck ganz ab.
- **Nicht geprüft:** Die Testaussagen sind saubere Lehrbuchsätze. Echte Posts sind unordentlicher; an Behauptungen aus echten
  Feeds ist nichts gemessen. Die Sicherheit in Prozent ist die eigene Zahl des Modells, nicht geeicht.

### 17. Welche Behauptung Contra zum Prüfen anbietet

- **Was:** Aufrufe und vage Vorwürfe bietet Contra nicht mehr als prüfbare Behauptung an, etwa „WAKE UP: they are hiding it from
  you!“ oder „Share before it gets deleted!“. Ihre Prüfung konnte nur „Nicht prüfbar“ ergeben. Steht ein Aufruf am Satzanfang
  („WAKE UP:“, „Wacht auf!“), schneidet Contra ihn ab und beurteilt nur den Rest. Ein Vorwurf (jemand verschweigt, lügt oder
  zensiert, und wer, bleibt offen, oder es richtet sich an dich, oder im Satz steht ein Aufruf) ohne Zahl oder Datum fällt weg,
  auch wenn ein Name darin steht („Sie verschweigen es euch“, „Biden is lying to you“; `isAccusation` in `ai/claims.ts`). Ein
  Vorwurf mit Zahl oder Datum („they lied to us about 1969“) wird noch angeboten, aber ganz hinten. Der konkrete Satz mit Name, Zahl oder
  Datum kommt zuerst.
- **Quellentitel:** Sie sehen ordentlicher aus. Ein Datum am Anfang, Striche und ein einzelnes „#“ fallen weg (`tidyTitle`).
  Hat der Anbieter einen Titel mitten im Wort abgeschnitten, endet er mit „…“ statt mit einem einzelnen Buchstaben.
- **Wo:** `ai/claims.ts` (Auswahl und Reihenfolge, für Lokal und Cloud), `tidyTitle` in `ai/factcheck.ts`,
  `ui/factcheck-card.ts` (der abgeschnittene Buchstabe). Tests: `ai/test/claims.test.ts`, `ai/test/factcheck.test.ts`,
  `ui/test/fc-source-title.test.ts`.
- **Geprüft:** nur mit Tests. Anlass war ein beobachteter Fall, in dem „WAKE UP: they are hiding it from you!“ als erste
  Behauptung angeboten wurde.
- **Abschalten:** kein Schalter.
- **Nicht geprüft:** Die Wortlisten für Aufrufe und Vorwürfe sind von Hand geschrieben, auf Englisch und Deutsch, und nicht an
  echten Feeds gemessen. Ein echter Satz kann deshalb zu Unrecht wegfallen, ein vager durchrutschen.

### 18. Dein eigener Inhaltsfilter

- **Was:** Im Dashboard gibt es die Karte „Inhaltsfilter“ (“Content filter”) mit den Schaltern „Politik“, „Krieg und
  Konflikte“ und dem schon bekannten Schalter für mögliche Betrugslinks. Die beiden neuen Kategorien sind aus, bis du sie
  einschaltest. Passt ein Post auf X oder eine Kachel auf der Startseite einer Nachrichtenseite zu einer eingeschalteten
  Kategorie, legt Contra in seiner eigenen Ebene eine Leiste darüber: „Von deinem Filter abgedeckt: Politik“ mit dem Knopf
  „Anzeigen“. Ein Klick zeigt den Post. Nichts wird gelöscht oder gemeldet, der Post darunter behält Größe und Platz. Ein Artikel, den
  du öffnest, wird nie abgedeckt. Solange ein Post abgedeckt ist, sagen Contras Karte, die Pille und der Buddy nur diese eine Zeile
  über ihn, und der Panda bleibt ruhig. Die Filter-Karte im Dashboard zählt, wie viele analysierte Posts im gewählten Zeitraum zu
  jeder Kategorie gepasst haben. Im Popup steht dann eine leise Zeile wie „1 Inhaltsfilter an · 3 auf dieser Seite abgedeckt“.
- **Wie Contra entscheidet:** Zuerst mit kurzen Wortlisten: ein eindeutiges Wort oder zwei unabhängige Wortgruppen. Dieser
  Treffer ist sofort da, deshalb liegt die Leiste auf X meist schon, bevor der Post ins Bild scrollt. Im Cloud-Modus kann die
  Antwort der KI danach eine falsche Abdeckung aufheben oder einen übersehenen Post abdecken, aber keinen, den du schon siehst,
  wenn die Antwort kommt: Eine Leiste, die auf einen Post fällt, den du gerade liest, wäre schlimmer als ein übersehener Post.
- **Zweite Stufe, gebaut, aber aus:** „Sexuelle Inhalte“ und „Gewaltaufrufe oder entmenschlichende Sprache“ sind gebaut und
  getestet, aber nicht einschaltbar, weil sie mit dem echten Modell nicht gemessen sind. `ASK_FILTER = false`
  (`ai/content-filter.ts`) schickt ihre zwei Zusatzfragen nicht mit, und `FILTER_KEYS_LIVE` (`contracts/types.ts`) enthält nur
  Politik und Krieg. Beide werden erst nach der Messung und nur zusammen umgestellt.
- **Wo:** `ai/content-filter.ts` (neu; was ein Post trifft, für jede Analyse), `ui/filter-cover.ts` (neu; wann abgedeckt wird und
  der Text der Leiste; die Leiste ist die vorhandene Abdeckung aus `ui/index.ts`), `ui/dashboard/filter-card.ts`,
  `ui/popup/filter-line.ts`, `ui/i18n/filter-strings.ts` (alle neu), `ui/prefs.ts` (`UiPrefs.filters`), `ui/log.ts`,
  `extension/src/filter-gate.ts` (neu) und `content.ts` (der frühe Treffer). Gemeinsame Schnittstelle: der Filter-Block in
  `contracts/types.ts` (Liste unter „Für das Team“). Tests: `ai/test/content-filter.test.ts`, `ui/test/filter-cover.test.ts`,
  `filter-base.test.ts`, `filter-pages.test.ts`, `extension/src/filter-gate.test.ts`.
- **Geprüft:** Tests; die 3 Tests der zweiten Stufe sind übersprungen, solange sie aus ist. Im Browser auf der Offline-Testseite:
  Abdeckung und Dashboard-Schalter, ohne Seitenfehler, die Boxen der Posts unverändert.
- **Abschalten:** die Schalter in der Karte; der ganze Filter mit `CONTENT_FILTER = false` (`contracts/types.ts`) und neu bauen.
- **Nicht geprüft:** wie oft ein Post zu Unrecht abgedeckt oder übersehen wird. Die Wortlisten sind ungemessen, ein Treffer kann
  falsch sein. Im Cloud-Modus wird ein Post, den nur das Modell erkennt, meist nicht abgedeckt, wenn er schon zu sehen ist.
  Bekannte Grenze: Die Abdeckung ist nur fürs Auge. Ein Screenreader liest den Post weiter vor, und der Knopf „Anzeigen“ steht am
  Ende der Tab-Reihenfolge. X mit Login und echte Nachrichten-Startseiten hat niemand damit gesehen.

### 19. Panda-Buddy (Prototyp)

- **Was:** Ein kleiner Panda schaut mit zwei Pfoten über den oberen Rand der angehefteten Contra-Karte oben rechts und reagiert
  auf den Post, der gerade zu sehen ist: ruhig, aufmerksam (während der Analyse oder bei mittlerer Stufe) oder alarmiert (bei
  hoher Stufe). Er ist aus, bis du ihn im Dashboard einschaltest (Karte „Panda-Buddy“, `UiPrefs.pandaBuddy`). Er erscheint nur in
  der Darstellung „Unter jedem Post“ mit eingeschaltetem „Contra oben rechts“ und nur, wenn die Karte angeheftet ist (oben rechts
  auf „Contra“ drücken). Jede Bewegung läuft einmal und hört auf. Er nimmt keinen Klick und keine Taste (`pointer-events: none`).
  Ist im System „Bewegung reduzieren“ an, steht er still. Liegt über der Karte ein Feld oder Bedienelement der Seite, bleibt er
  hinter der Karte.
- **Wo:** `ui/panda.ts`, `ui/dashboard/panda-card.ts`, `ui/i18n/panda-strings.ts` (alle neu), `ui/index.ts`, `ui/prefs.ts`,
  `ui/dashboard/dashboard.html`. Tests: `ui/test/panda.test.ts`, `panda-card.test.ts`, `panda-overlay.test.ts`.
- **Geprüft:** Tests; ein Test, der nur bei `PANDA_ON = false` läuft, ist übersprungen. Im Browser auf der Offline-Testseite:
  kein Seitenfehler, die Boxen der Posts unverändert, in Ruhe läuft keine Animation.
- **Abschalten:** der Schalter im Dashboard (Standard aus); überall mit `PANDA_ON = false` (`ui/panda.ts`), dann gibt es auch
  die Karte im Dashboard nicht.
- **Nicht geprüft:** Ob der Panda beim Scrollen hilft oder stört, hat niemand gemessen. X mit Login nicht gesehen.

### 20. Einfacher für Erstnutzer

- **Was:** Zehn kleine Änderungen nach vier Durchgängen aus der Sicht von jemandem, der Contra zum ersten Mal benutzt, auf Deutsch
  und Englisch. Unter anderem:
  - Die einmalige Erklärung in der angehefteten Karte ist kürzer („Die Karte folgt dem Post, der gerade zu sehen ist. Für Details
    drück auf den Punkt unter einem Post.“), und ihr Knopf „Verstanden“ sieht wie ein Knopf aus.
  - Die Legende der Markierungen bricht um, wenn sie nicht in eine Zeile passt.
  - Unter der Stufe steht, was sie meint: „Druck in der Wortwahl · Techniken gefunden: 4“.
  - Im Faktencheck heißt die Sicherheit „So sicher ist sich die KI: 99 % (grobe Schätzung)“.
  - Die Filter-Karte hat einen kürzeren Einleitungstext; der Hinweis zu Screenreader und Tastatur steht unter den Schaltern.
  - Auf Englisch heißt es „Click“ statt „Press“.
  - Im Lokal-Modus nennt der Faktencheck den genauen Weg zur Cloud: „Contra-Popup öffnen, aufs Zahnrad klicken, Analyse auf
    Cloud stellen.“
- **Wo:** die Texte in `ui/i18n/en.ts`, `de.ts` und `filter-strings.ts`; `ui/index.ts` (Zeile unter der Stufe),
  `ui/factcheck-card.ts` (Sicherheit, Hinweis im Lokal-Modus), `ui/mark.ts` (`legendHtml`), `ui/dashboard/filter-card.ts`.
  Tests: die UI-Tests, darunter `ui/test/i18n.test.ts` (jede Sprache hat jeden Text).
- **Geprüft:** Tests; die angeheftete Karte und der Faktencheck liefen im Browser auf der Offline-Testseite.
- **Abschalten:** kein Schalter (nur Texte und Darstellung).
- **Nicht geprüft:** Ob die neuen Texte Erstnutzern wirklich helfen, ist nicht gemessen.

### 21. Die Marke unter einem Post nennt die Technik

- **Was:** Die ruhende Marke unter einem Post sagt schon beim ersten Blick, welche Technik am stärksten ist: „● Sündenbock +3“
  statt „● 4“. Bei nur einer Technik steht der Name allein. Ein zu langer Name endet mit „…“; Punkt und „+3“ bleiben ganz. So
  bleibt es wie bisher: Im Ruhemodus und in der Pille oben rechts steht weiter die Zahl. Steht schon ein Hinweiswort an der Marke
  (etwa die Warnung vor einem Link), bleibt es. Auf einer schmalen Kachel, während Contra dem Video zuhört, bleibt ebenfalls die
  Zahl: Neben Ohr und Countdown blieben vom Namen nur etwa fünf Buchstaben.
- **Wo:** `ui/index.ts` (`restChip`, `restNames`, `restCount`), `ui/styles.ts` (`.qw`, `.qn`). Test: `ui/test/rest-chip.test.ts`.
- **Geprüft:** Tests; im Browser auf der Offline-Testseite die Marken ohne Seitenfehler.
- **Abschalten:** `REST_NAMES_TECHNIQUE = false` (`ui/index.ts`) und neu bauen: wieder nur die Zahl.
- **Nicht geprüft:** schmale Kacheln einer Nachrichten-Startseite (höchstens 140 px breit) mit der neuen Marke hat niemand
  gesehen, X mit Login auch nicht.

### 22. Faktencheck: ein Angebot auch ohne Zahl, kein Speichern ohne Quelle, unordentliche Posts gemessen

- **Was, Rückfall bei der Auswahl:** Bisher bot Contra „Prüfen“ nur für Sätze an, die allein 0,4 Punkte erreichen (Zahlen,
  Daten, Namen und Vergleiche bringen Punkte). Ein schlichter deutscher Satz über die Welt ohne Zahl kam nicht so weit.
  Gesehen in einem echten Cloud-Lauf im Browser: Beim Post „Unfassbar!!! Der Bodensee ist der größte See, der komplett in
  Deutschland liegt. Und die Politik schweigt dazu 🙄“ stand die Technik „Behauptung ohne Quelle“ bei 47 %, aber es gab keinen
  Knopf zum Prüfen. Jetzt gilt: Erreicht kein Satz 0,4 und hat die Analyse selbst eine Tatsachenbehauptung gefunden (Signal
  `factual_claim` ab 0,4), bietet Contra genau einen Satz an: den besten, der nicht aussortiert wurde und allein mindestens
  0,3 Punkte hat. Nie einen Satz mit einem Wertungswort (Liste `EVALUATIVE`: Lüge, Witz, Idiot, Chaos, best, worst und
  ähnliche), und nie an Stelle des Satzes, auf den das Zitat der Analyse selbst zeigt.
- **Neue Hinweise, ebenfalls am 10.12.:** Punkte bringen jetzt auch vervielfachende Zahlwörter („zehnmal“, „dreifach“,
  „ten times“; nicht „einmal“ oder „once“), „enthält“ / „contains“ und messbare Superlative („längste“, „älteste“, „longest“,
  „oldest“ und ähnliche).
- **Was, Zwischenspeicher:** Eine Antwort aus dem Netz ohne jede Quelle („Die Websuche hat keine Quellen zu dieser Aussage
  gefunden …“) wird nicht mehr 6 Stunden gehalten; der nächste Klick fragt neu. Antworten mit mindestens einer Quelle bleiben
  wie bisher bis zu 6 Stunden.
- **Wo:** `ai/claims.ts` (Rückfall, `CLAIM_FALLBACK`, `EVALUATIVE`, die neuen Hinweise), `extension/src/fact-cache.ts` (eine
  Bedingung). Tests: `ai/test/claims.test.ts`, `extension/src/fact-cache.test.ts`.
- **Geprüft:** Im Browser in einem echten Cloud-Lauf: Der Post zum Bodensee zeigt jetzt „Prüfen“. Nach 4,4 Sekunden sagt die
  Karte „Von Quellen nicht gestützt“ und „So sicher ist sich die KI: 99 % (grobe Schätzung)“, mit den Quellen destatis.de und
  umweltbundesamt.de (der größte See, der ganz in Deutschland liegt, ist die Müritz). Die Testsuiten danach: Abschnitt 13.
- **Messung an unordentlichen Posts** (echter Anbieter, 10.12.2026, noch mit der alten Antwortform aus Abschnitt 16; das
  Skript liegt außerhalb der gemeinsamen Projektdateien): 10 Posts, vom Entwickler im Feed-Stil geschrieben, 5 auf Englisch und 5 auf Deutsch, mit Emojis,
  „BREAKING“, Aufrufen und persönlichem Drumherum um die Behauptung. Es sind keine echten Posts aus einem Feed.
  - Bei 8 von 10 bot Contra eine Behauptung an, und alle 8 wurden aus dem Netz beantwortet. Bei 2 kam kein Angebot: ein Post
    im Witz-Ton („lol …“), der eine prüfbare Behauptung enthielt (verpasst), und ein Wutausbruch ohne Behauptung (richtig).
  - 6 der 8 Urteile waren die, die der Entwickler erwartet hatte. Die zwei anderen: „honey never spoils, edible honey was found
    in Egyptian tombs“ kam als „Umstritten“ zurück, weil sich die gefundenen Quellen beim Honig aus den Gräbern nicht einig
    sind; das ist vertretbar. „Die Zugspitze ist mit 2962 Metern der höchste Berg Deutschlands, war am Wochenende oben, mega
    Aussicht“ kam einmal als „Nicht prüfbar“ ohne Quellen zurück. Vier Wiederholungen derselben Prüfung sagten alle „Von
    Quellen gestützt“, mit zugspitze.de als Quelle, nach 4,2 bis 5,2 Sekunden.
  - Zeit: im Mittel 6,1 Sekunden, die längste 9,6 Sekunden (die 48 sauberen Testaussagen aus Abschnitt 16: im Mittel 3,8).
  - Das ist eine kleine, von Hand geschriebene Stichprobe, keine Messung an echten Posts aus dem Feed. Das frühere Ergebnis
    bleibt: 48 von 48 sauberen Testaussagen beantwortet und wie erwartet.
- **Abschalten:** den Rückfall mit `CLAIM_FALLBACK = false` (`ai/claims.ts`) und neu bauen. Die Regel im Zwischenspeicher hat
  keinen eigenen Schalter.
- **Nicht geprüft, bekannte Lücken:** Ein einzelner deutscher Eigenname zählt noch nicht als Name, deshalb wird „Berlin ist die
  Hauptstadt von Deutschland.“ allein noch nicht angeboten. Wertungswörter, die nicht in der Liste stehen („das größte
  Problem“), können noch angeboten werden. Witz-Ton („lol“, 😂) sortiert den ganzen Satz aus, deshalb bekommt „lol … the Great
  Wall of China is visible from the Moon …“ keinen Knopf. In all diesen Fällen kann man den Satz markieren und per Rechtsklick
  „Mit Contra prüfen“ wählen. An echten Posts aus dem Feed ist nichts davon gemessen.

### 23. Gegenprüfung durch Codex: 15 Befunde, 8 behoben, 7 offen

- **Was:** Am 10.12.2026 von 09:31 bis 09:43 hat Codex (OpenAI, eine andere Modellfamilie) diesen Stand unabhängig geprüft.
  Codex lief über deinen Codex-Plan, nicht über den API-Key, und durfte nur lesen. Es fand 15 Punkte. Acht davon wurden am
  selben Vormittag behoben, jeder mit einem Test. Sieben seltenere Fälle sind bis zur Frist offen geblieben (unten).
- **Behoben:**
  - **F1, Datenschutz (Faktencheck):** Die Adresse der Seite ging ganz an den KI-Anbieter, auch mit dem Teil nach „?“ oder
    „#“; dort kann etwa ein Einladungs- oder Zugangscode stehen. Jetzt gehen nur Schema, Host und Pfad mit: kein Teil nach
    „?“ oder „#“, kein „Name:Passwort@“. (`pageOf` in `ai/factcheck.ts`)
  - **F2 (Faktencheck):** Eine Antwort mit dem Urteil „VERDICT: unsupported“, deren Erklärung ein JSON-Objekt mit „supported“
    zitierte, wurde als „gestützt“ gelesen. Jetzt dreht ein zitiertes JSON-Objekt das Urteil nicht mehr um. (`ai/factcheck.ts`)
  - **F3 (Faktencheck):** „CONFIDENCE: 10%“ wurde als 100 % gelesen. Jetzt liest Contra Anteile (0,85) und Prozent (85 %)
    beide richtig. (`ai/factcheck.ts`)
  - **F4 (Behauptungen):** Ein deutsches Datum verlor beim Zerlegen in Sätze seinen Tag: Aus „Am 4. Oktober 1990 wurde
    Deutschland wiedervereinigt.“ wurde „Oktober 1990 wurde …“. Jetzt bleibt der Satz ganz. (`ai/claims.ts`)
  - **F5 (Behauptungen):** Der Rückfall aus Abschnitt 22 konnte einen unpassenden Meinungssatz anbieten, wenn das Zitat der
    Analyse selbst auf eine Frage zeigte. Behoben. (`ai/claims.ts`)
  - **F6 (Behauptungen):** „Share prices rose by 12 percent in London.“ fiel als Aufruf zum Teilen weg. Jetzt zählen „share“
    und „teilt“ nur in der Befehlsform als Aufruf („Share this …“, „Teilt das …“). (`ai/claims.ts`)
  - **F7, Datenschutz (Nachrichtenseiten; hält das Versprechen im Popup):** Im Cloud-Modus konnte ein laufendes Video auf einer
    Nachrichtenseite Standbilder (um eingeblendeten Text zu lesen) und mit Ton auch den Ton an den KI-Anbieter schicken. Das
    Popup sagt aber: Von Nachrichtenseiten geht nur der Text hinaus, ein Bild nur bei „Prüfe KI“. Jetzt geht von einem Video
    auf einer Nachrichtenseite nichts von selbst hinaus: keine Standbilder, kein Ton, und dort erscheint kein Hinweis zum
    Mithören. Laut Code gilt das für jede Webseite, also auch für „Diese Seite prüfen“ auf anderen Seiten. X, TikTok, Reddit,
    Facebook und Instagram sind unverändert: Dort können im Cloud-Modus Standbilder und Ton eines laufenden Videos weiter
    hinausgehen. (`automaticVideoUploads` in `extension/src/picture-gate.ts`, `extension/src/content.ts`)
  - **F8 (Konsole):** Auf X schrieb Contra jeden gelesenen Post ganz in die Entwicklerkonsole des Browsers: Text, Autor,
    Adresse, Adressen der Medien. Das blieb im Browser, nichts ging hinaus. Jetzt stehen dort nur die Kennung und zwei Zahlen
    (Medien, Zeichen). (`scraper/platforms/x.ts`)
- **Geprüft:** Jeder Fix hat einen Test. F4 außerdem im Browser in einem echten Cloud-Lauf, so wie beim Bodensee in
  Abschnitt 22: Der Satz „Am 4. Oktober 1990 wurde Deutschland wiedervereinigt.“ wird mit dem Tag angeboten. Nach 4,1
  Sekunden sagt die Karte „Von Quellen nicht gestützt“, Sicherheit 100 %, mit der Zusammenfassung „Deutschland wurde am
  3. Oktober 1990 wiedervereinigt, nicht am 4. Oktober“ und der Quelle bundesregierung.de. Die Testsuiten nach den Fixes
  (09:56) waren grün; Abschnitt 13 zeigt den späteren Lauf um 10:12, nach Abschnitt 24. Codex' eigener Lauf der ai-Tests
  zeigte 14 Fehlschläge, nur weil seine Umgebung, die nur lesen durfte, keine temporären Dateien anlegen konnte; die Läufe
  des Leads sind grün.
- **Für die Erklärseite:** Codex hat auch eine eigene Erklärung des Aufbaus geschrieben (`docs/explainer/content/codex-walkthrough.json`,
  Abschnitt „Zweiter Blick: Codex erklärt den Aufbau“) und zehn ungenaue Stellen im Text der Seite genannt; sie sind
  korrigiert. In Codex' eigenem Text sind nur die Sätze angepasst, die durch F1 und F7 nicht mehr stimmten.
- **Abschalten:** kein Schalter.
- **Aus den Fixes noch offen:** Nach einer Ordnungszahl vor einem großgeschriebenen Nomen („der 2. Platz“) trennt Contra den
  Satz noch. Die gleiche Art Konsolenzeile für TikTok-Videos („NEW VIDEO“ in `scraper/platforms/tiktok.ts`) zeigt noch den
  ganzen Eintrag; sie ist nicht geändert.
- **Offen geblieben** (seltenere Fälle, bis zur Frist nicht behoben):
  - **O1:** Eine schon offene Faktencheck-Karte oder Bild-Details-Karte kann die Wörter eines Posts weiter zeigen, wenn du
    danach den Inhaltsfilter einschaltest und er diesen Post abdeckt.
  - **O2:** Der Zwischenspeicher des Faktenchecks unterscheidet nicht zwischen Groß- und Kleinschreibung: „1 MW equals 1000 kW“
    und „1 mW equals 1000 kW“ teilen sich eine gespeicherte Antwort (Tools-Seite).
  - **O3:** Wechselst du zwischen Lokal und Cloud, während ein Post analysiert wird, kann für diesen Post das Ergebnis des
    anderen Modus stehen bleiben.
  - **O4:** Die Antwort einer Bildprüfung kann für dasselbe Bild in einem zweiten Post wieder erscheinen, samt dem, was der
    Autor des ersten Posts darüber gesagt hat.
  - **O5:** Eine Abdeckung (Filter, Betrugslink, Massenware) nimmt Klicks auf dem ganzen abgedeckten Post an, nicht nur auf
    „Anzeigen“. Das ist gewollt, damit ein verdeckter Post nicht aus Versehen aufgeht, weicht aber von der Regel „Contra nimmt
    der Seite keinen Klick weg“ ab.
  - **O6:** Der Filter kann eine Schlagzeile, die du schon siehst, noch abdecken, wenn die Antwort in den ersten 400
    Millisekunden kommt.
  - **O7:** Der Punkt unter einem Post pulsiert, solange der Post analysiert wird; er hört auf, wenn das Ergebnis da ist.

### 24. Faktencheck: erst begründen, dann urteilen

- **Was:** Die Antwort der KI beim Faktencheck hat eine neue Reihenfolge. Vorher stand das Urteil in der ersten Zeile
  („VERDICT: … CONFIDENCE: …“), danach kamen ein bis drei Sätze mit ihren Quellen. Jetzt schreibt die KI zuerst die ein bis
  drei Sätze mit ihren Quellen und das Urteil in die letzte Zeile. In einfachen Worten: Die KI nennt erst ihre Gründe und
  entscheidet dann. Contra liest das Urteil aus der letzten Zeile. Ein Urteil in der ersten Zeile liest es weiterhin; stehen
  beide da, gilt die letzte Zeile. Ein „VERDICT“ mitten in der Erklärung zählt nie als Urteil.
- **Warum:** Gemessen mit dem echten Anbieter am Satz „Der Bodensee ist der größte See, der komplett in Deutschland liegt.“
  Er stimmt nicht, der größte ist die Müritz. Mit dem Urteil zuerst begannen 2 von 15 Antworten mit „supported, 99 %“ und
  erklärten danach, dass der Bodensee NICHT ganz in Deutschland liegt. Die Karte hätte also „Von Quellen gestützt“ über einen
  Text gesetzt, der das Gegenteil sagt. Mit der Erklärung zuerst endeten 15 von 15 Antworten mit „unsupported“.
- **Was, Länge der Antwort:** Die Antwort darf jetzt bis zu 1.200 Tokens lang sein statt 600. Grund, gemessen: Bei einer
  Behauptung mit uneinigen Quellen („honey never spoils, edible honey was found in Egyptian tombs“) hatte eine von fünf
  Antworten die 600 vor ihrer letzten Zeile aufgebraucht. Damit fehlte das Urteil, und die Prüfung lief in die Frist von
  14 Sekunden. Mit 1.200 waren acht von acht Antworten vollständig (186 bis 615 Tokens, 4,0 bis 12,0 Sekunden).
- **Wo:** `ai/factcheck.ts` (die Anweisung `SYSTEM_CITED` und `parseProse`), `ai/responses-search.ts` (die Konstante
  `RESPONSES_MAX_OUTPUT_TOKENS`).
- **Geprüft** (echter Anbieter, nach beiden Änderungen):
  - 12 saubere Testaussagen (jede vierte der 48): 12 von 12 aus dem Netz beantwortet und wie erwartet, im Mittel nach 4,0 s.
  - Der Satz zum Bodensee durch den ganzen Prüfer: 5 von 5 „unsupported“ (vor der Änderung: 3 von 5).
  - Echter Cloud-Lauf im Browser: Auf Deutsch zeigte der Post zum Bodensee nach 3,9 Sekunden „Von Quellen nicht gestützt“,
    99 %, mit den Quellen bundesumweltministerium.de und brockhaus.de. Auf Englisch zeigte der Post zur Chinesischen Mauer
    nach 3,9 Sekunden „Not supported by sources“, 99 %, mit der Quelle nasa.gov.
  - Die Testsuiten danach: Abschnitt 13.
  - Die früheren Zahlen bleiben als Verlauf stehen, gelten aber der alten Reihenfolge: 48 von 48 sauberen Testaussagen
    (im Mittel 3,8 s, Abschnitt 16) und die 10 selbst geschriebenen Posts im Feed-Stil (8 mit Angebot, 8 beantwortet, 6 wie
    erwartet, im Mittel 6,1 s, Abschnitt 22).
- **Grauzone:** Die Behauptung zum Honig ist eine echte Grauzone. Bei acht Antworten lautete das Urteil fünfmal
  „nicht gestützt“, zweimal „umstritten“ und einmal „nicht prüfbar“. Die gefundenen Quellen sind sich beim Honig aus den Gräbern
  nicht einig. Bei so einer Behauptung kann ein zweiter Versuch ein anderes Urteil bringen.
- **Zurückdrehen:** Es gibt keinen Schalter. Die alte Form kommt nur über den Code zurück: die Anweisung `SYSTEM_CITED` in
  `ai/factcheck.ts` wieder auf „erst das Urteil“ umschreiben und die Konstante `RESPONSES_MAX_OUTPUT_TOKENS` in
  `ai/responses-search.ts` wieder auf 600 setzen. Danach neu bauen, die Erweiterung neu laden und den Ordner Fedo-Shield-Comet
  in deinem Benutzerordner neu kopieren. Ein Urteil in der ersten Zeile liest Contra weiterhin.

## Für das Team

**Stand im Repository:** Branch `feat/buddy-factcheck-platforms`, lokal kein Upstream eingetragen. Letzter Commit
`cd87a75` (05.12.2026, „Review fixes (Astra gate-g2-i18n, round 2 of 2)“). Nicht committet, gezählt am 10.12.2026 um 07:50:
93 geänderte Dateien (rund +14.400 / −1.500 Zeilen) und 203 neue Dateien ohne dieses Dokument (`ai/` 52, `ui/` 52,
`extension/` 32, `docs/` 34, `scraper/` 17, `eval/` 14, `scripts/` 2). Unter `docs/` sind neu unter anderem `FEATURES.md`,
`FEATURES.en.md`, `FIT-TEST.md` und `contra-explained.html`; 25 der 34 liegen in `docs/explainer/`, an dem gerade gearbeitet
wird, die Zahl kann sich also noch ändern. Kein Stash vorhanden. Nichts ist gepusht.

**Glue:** `extension/src/background.ts` (+332 / −93 Zeilen) und `content.ts` (+673 / −59) sind deutlich gewachsen, dazu
16 neue Module mit je einer Testdatei in `extension/src/`, darunter `filter-gate.ts` (Abschnitt 18) und `page-check.ts`
(„Diese Seite prüfen“). Laut `CLAUDE.md` soll die Glue dünn bleiben und Änderungen daran angekündigt werden.

**Neu am 10.12. (Abschnitt 22):** `extension/src/fact-cache.ts` (Glue) ist um eine Bedingung geändert (eine Antwort ohne
Quelle wird nicht gespeichert), und `ai/claims.ts` hat den Rückfall bekommen (`CLAIM_FALLBACK`).

**Neu am 10.12., nach der Gegenprüfung (Abschnitt 23):** In der Glue sind `extension/src/content.ts` und
`extension/src/picture-gate.ts` geändert: Von einem Video auf einer Webseite geht nichts mehr von selbst hinaus
(`automaticVideoUploads`). Beim Scraper ist `scraper/platforms/x.ts` geändert, eine Regel und eine Logzeile (in der Konsole
pro Post nur noch Kennung und zwei Zahlen). Die Änderungen in `ai/factcheck.ts` und `ai/claims.ts` stehen in Abschnitt 23.

**Neu am 10.12., neue Antwortform (Abschnitt 24):** In `ai/responses-search.ts` ist die Konstante
`RESPONSES_MAX_OUTPUT_TOKENS` von 600 auf 1.200 geändert. In `ai/factcheck.ts` sind die Anweisung `SYSTEM_CITED` (Urteil
jetzt in der letzten Zeile) und `parseProse` (liest die letzte Zeile, weiterhin auch die erste) geändert.

**UPDATE.md:** Wer nach `main` merged, schreibt oben einen Eintrag: was sich geändert hat und was die anderen tun müssen.
Für die Contra-Arbeit gibt es einen Eintrag vom 09.12.2026, aber nur für „Diese Seite prüfen“ (selbst noch nicht committet);
für alles andere, auch Abschnitt 14 bis 23, noch **keinen**. Vor dem Merge außerdem `npm run check` grün und die Testsuiten
von Hand.

**Änderungen an `contracts/` seit `HEAD`** (zur Zustimmung). „Zusätzlich“ = neues Feld, neuer Typ oder neue Funktion;
bestehender Code kompiliert weiter. Nichts wurde entfernt oder umbenannt.

| Datei | Änderung | Art |
|---|---|---|
| `types.ts` | `FeedItem.links?` (neuer Typ `LinkRef`), `FeedItem.textComplete?` | zusätzlich, optional |
| `types.ts` | `PlatformLabels.aiLabelText?`, `.sponsoredLabel?`, `.paidLinks?` | zusätzlich, optional |
| `types.ts` | `TranscriptChunk.source` um `"screen"` erweitert | **erweitert**: Code, der alle Werte abfragt, muss `"screen"` kennen |
| `types.ts` | `VideoProgress.reason` von `"browser"` auf `VideoUnavailableReason` (8 Werte) erweitert; `VideoProgress.nextAt?` | **erweitert**; `nextAt` optional |
| `types.ts` | `AudioChunk.whole?`, `TranscriptionResult.limit?`, `AnalysisInput.lang?` | zusätzlich, optional |
| `types.ts` | `AudioFrame`, `StreamUp`, `StreamDown` (nur für die geparkte Live-Transkription) | neu |
| `types.ts` | `Signal.spans?` mit `TextSpan`, `SpanField` | zusätzlich, optional |
| `types.ts` | `AnalysisResult.ad?`, `.postKind?`, `.link?`, `.weakSignal?`, `.articleSignals?`, `.slop?` mit `AdNotice`, `POST_KINDS`/`PostKind`/`PostKindResult`, `LinkReason`, `LinkVerdict`, `SlopReason`, `SeenCount`, `SlopNotice`, `ARTICLE_SIGNAL_KEYS`/`ArticleSignal` | zusätzlich, optional |
| `types.ts` | `MediaVerdict.said?`, `.looks?`, `.second?`, `.recheck?`, Typ `MediaSaid` | zusätzlich, optional |
| `types.ts` | `MediaTier`, `MEDIA_TIER_RANK`, Funktion `mediaTier()` | neu; **Logik in `contracts/`** |
| `types.ts` | `OriginClaim`, `OriginFinding`, `OriginReport`, `PictureCheckRequest`, `PictureCheck`, `PictureBytes`, `ScreenText` | neu |
| `types.ts` | `PICTURE_BUDGET_KEY` + `PictureBudget`, `SPEECH_BUDGET_KEY` + `SpeechBudget`, `ESTIMATE_BADGE_DEFAULT` | neu |
| `types.ts` | `PictureEvidence`, `PictureLook`, `PictureAnswer`; `PictureCheckRequest.explain?`, `.evidence?`, `.deadlineAt?`; `PictureCheck.answer?` (Abschnitt 15) | neu bzw. zusätzlich, optional |
| `fixtures.ts` | `FIXTURE_PICTURE_ANSWERS` (sieben feste Antworten für Tests) | neu |
| `fixtures.ts` | `PICTURE_TEST` (die Messzahlen in diesen festen Antworten; nicht exportiert, ändert sich nur mit `MEASURED`) | intern |
| `types.ts` | `PageStatus.check?` mit `PageCheck` und `PageCheckSummary` (Countdown und Ergebnis von „Diese Seite prüfen“ im Popup; Erzeuger `extension/src/page-check.ts`) | neu bzw. zusätzlich, optional |
| `types.ts` | `POST_SITUATIONS`, `PostSituation`, `PostSituationResult`, `AnalysisResult.situation?` (die Kontextzeile in den Details, nur Cloud; Erzeuger `ai/situation.ts`) | neu bzw. zusätzlich, optional |
| `locales.ts` | `SITUATION_LABELS`, `SITUATION_HINTS`, `SITUATION_HEADING`, `SITUATION_NOTE`, `situationLabel()`, `situationHint()`, `isPostSituation()` | neu |
| `types.ts` | Inhaltsfilter (Abschnitt 18): `CONTENT_FILTER`, `FILTER_KEYS`, `FILTER_KEYS_LIVE`, `FILTER_CLOUD_KEYS`, `FilterKey`, `FilterHit`, `FilterPrefs`, `isFilterKey()`, `filtersOf()`, `validFilterHits()` | neu; **Logik und zwei Not-Aus-Schalter in `contracts/`** |
| `types.ts` | `AnalysisResult.filter?`, `OverlayState` (pending) `.filter?`, `PageCounts.filtered?` | zusätzlich, optional |
| `types.ts` | `OverlayState`: `link?` und `meta?` (pending), `meta?` (done), Typ `ItemMeta` | zusätzlich, optional |
| `types.ts` | `FeatureFlags.newsSites?`; `DEFAULT_FEATURES.newsSites: true` | optional, aber **neues Verhalten an**: The Sun läuft ohne Klick |
| `types.ts` | `DOM_MARKS`, `PageCounts`, `PageStatus`, `OverlayLiveOptions` | neu |
| `messages.ts` | `fedo/transcribe` bekommt `after?`; Antwort von `fedo/analyzeActiveTab` bekommt `code?` | zusätzlich, optional |
| `messages.ts` | neue Anfragen `fedo/readFrames`, `fedo/checkPicture`, `fedo/checkLink`; Typen `PageCheckCode`, `LinkCheckStart` | neu |
| `messages.ts` | Nachrichten an den Tab: `TabRequest` (`fedo/selection`, `fedo/webPage`, `fedo/pageStatus`), `TabResponseMap`, `sendTab()`; `STREAM_PORT` (geparkt) | neu |
| `modules.ts` | `ScraperSink`: `onAudioFrame?` (geparkt), `onTextFrames?`, `onListening?`, `onPicture?`, `wantsPicture?`; `onAudioUnavailable` bekommt optional `why` | zusätzlich, optional |
| `modules.ts` | `AnalyzerConfig.sttLive?`, `.pictureBudget?` | zusätzlich, optional |
| `modules.ts` | `MediaChecker.checkFrames` bekommt optional `lang`; neue optionale Methode `checkPicture?` | zusätzlich, optional |
| `modules.ts` | `OverlayRenderer.counts?()`, `.configure?()` | zusätzlich, optional |
| `signals.ts` | `ARTICLE_SIGNALS` (`one_sided_framing`) | neu |
| `locales.ts` | deutscher Name und Beschreibung von `synthetic_media` geändert | **Textänderung** |
| `locales.ts` | `UI_PREFS_KEY`, `SIGNAL_EFFECTS`/`signalEffect()`, `RESEARCH_LINES`/`researchLine()`, `ARTICLE_SIGNAL_TEXTS` mit drei Funktionen, `POST_KIND_LABELS`/`_HINTS`/`_NOTE` mit zwei Funktionen, `AD_LABELS`/`adLabel()` | neu |

**Was jede Rolle tun muss:** Nichts, damit alles weiter läuft. Alle neuen Felder sind optional, nichts wurde entfernt oder
umbenannt, bestehender Code kompiliert weiter.

- **Scraper:** nichts. Keine der Ergänzungen betrifft den Scraper.
- **AI:** nichts Pflicht. `AnalysisResult.situation` und `.filter` setzt `ai/` schon selbst (`ai/situation.ts`,
  `ai/content-filter.ts`). Ein Analyzer, der sie nicht setzt, liefert keine Kontextzeile und keine Abdeckung; sonst ändert sich
  nichts.
- **UI:** nichts Pflicht. Wer die Filter-Schalter liest, nimmt `filtersOf()` und nie `UiPrefs.filters` direkt; Treffer aus
  Nachrichten oder Speicher gehen durch `validFilterHits()`.
- **Glue:** nichts Pflicht. `PageStatus.check` und der frühe Filter-Treffer im wartenden Zustand kommen schon aus
  `extension/src/page-check.ts`, `filter-gate.ts` und `content.ts`.
- **Absprache nötig:** `CONTENT_FILTER` und `FILTER_KEYS_LIVE` sind Schalter in der gemeinsamen Schnittstelle. Sie umzustellen,
  etwa um die zweite Filterstufe einzuschalten, ist eine Änderung an `contracts/` und braucht nach der Projektregel die
  Zustimmung des Teams. `filtersOf()` kennt das Feld `filters` im Wert unter `UI_PREFS_KEY`; die übrigen Felder dieses Werts
  stehen nur in `ui/prefs.ts`.

## Zurück zum alten Stand

**Warnung:** `git reset --hard`, `git checkout -- .`, `git restore .` und `git clean` löschen die nicht committete
Arbeit endgültig (93 geänderte und gut 200 neue Dateien, Stand 10.12.2026). Es gibt keine andere Kopie im Repository. Diese Befehle erst nach
Schritt 1 verwenden.

1. **Erst sichern**, eine der beiden Möglichkeiten:
   - einen eigenen Branch anlegen und dort committen: `git switch -c contra-wip`, dann `git status` lesen
     (`.env`, `dist*/` und `private/` dürfen nicht auftauchen; sie sind in `.gitignore`), dann `git add -A` und `git commit`;
   - oder den ganzen Ordner `fedo` an einen anderen Ort kopieren. Die Kopie enthält `.env` mit dem Key: nicht teilen,
     nicht in eine Cloud legen.
2. **Den alten Stand ansehen, ohne etwas zu zerstören:** `git worktree add ../fedo-alt cd87a75` legt einen zweiten
   Ordner mit dem letzten Commit an; der jetzige Ordner bleibt unverändert. Dort `npm install`, `.env` hineinkopieren,
   `npm run build`, dann dessen `dist/` laden.
3. **Eine einzelne Datei im alten Zustand lesen:** `git show HEAD:pfad/zur/datei` (ändert nichts).
4. **Nur eine Funktion stört:** zuerst den passenden Schalter nutzen (Abschnitt „Schalter“) statt Code zurückzudrehen. Für die
   Teile vom 10.12. gibt es dort Not-Aus-Werte im Code (Tabelle „Not-Aus im Code“): einen Wert ändern, neu bauen, die
   Erweiterung neu laden und den Ordner Fedo-Shield-Comet in deinem Benutzerordner neu kopieren.

Gespeicherte Einstellungen im Browser bleiben erhalten, weil die Speicherschlüssel gleich geblieben sind. Dass die alte
Version die neuen Einträge (`fedo.ui.ads`, `fedo.pictures.day`, `fedo.speech.day`, in `fedo.ui.prefs` die Felder `filters`
und `pandaBuddy`) einfach liegen lässt, ist nicht im Browser ausprobiert.

## Offene Punkte

- **Nichts ist committet oder gepusht** (Stand 10.12.2026, 07:15). Die ganze Arbeit liegt nur in diesem Ordner; zuerst sichern
  (Abschnitt „Zurück zum alten Stand“, Schritt 1). `.env`, `dist*/` und der Ordner Fedo-Shield-Comet in deinem Benutzerordner
  enthalten den Key: nie teilen.
- Faktencheck (Abschnitt 16 und 22): gemessen an 48 sauberen Testaussagen und an 10 selbst geschriebenen Posts im Feed-Stil,
  nicht an Behauptungen aus echten Posts. Beides lief noch mit der alten Antwortform; danach sind 12 der 48 nachgemessen
  (Abschnitt 24). Bekannte Lücken bei der Auswahl (einzelner deutscher Eigenname, Wertungswörter
  außerhalb der Liste, Witz-Ton) stehen in Abschnitt 22; dort hilft der Rechtsklick „Mit Contra prüfen“.
- Inhaltsfilter (Abschnitt 18): Die zweite Stufe (sexuelle Inhalte, Gewaltaufrufe) ist mit dem echten Modell nicht gemessen und
  bleibt aus. Die Wortlisten der ersten Stufe sind ebenfalls ungemessen: Wie oft ein Post zu Unrecht abgedeckt oder übersehen
  wird, weiß niemand. Die Abdeckung ist nur fürs Auge (Screenreader, Tab-Reihenfolge).
- Behauptungen (Abschnitt 17): Die Wortlisten für Aufrufe und vage Vorwürfe sind nicht an echten Feeds gemessen.
- Gegenprüfung durch Codex (Abschnitt 23): sieben seltenere Fälle sind offen.
  - O1: Eine schon offene Faktencheck-Karte oder Bild-Details-Karte kann die Wörter eines Posts weiter zeigen, wenn danach der
    Inhaltsfilter eingeschaltet wird und diesen Post abdeckt.
  - O2: Der Zwischenspeicher des Faktenchecks unterscheidet nicht zwischen Groß- und Kleinschreibung („1 MW equals 1000 kW“ und
    „1 mW equals 1000 kW“ teilen sich eine Antwort; Tools-Seite).
  - O3: Ein Wechsel zwischen Lokal und Cloud während einer laufenden Analyse kann das Ergebnis des anderen Modus stehen lassen.
  - O4: Die Antwort einer Bildprüfung kann für dasselbe Bild in einem zweiten Post wieder erscheinen, samt dem, was der Autor
    des ersten Posts darüber gesagt hat.
  - O5: Eine Abdeckung (Filter, Betrugslink, Massenware) nimmt Klicks auf dem ganzen Post an, nicht nur auf „Anzeigen“; gewollt,
    weicht aber von der Regel „Contra nimmt der Seite keinen Klick weg“ ab.
  - O6: Der Filter kann eine Schlagzeile, die du schon siehst, noch abdecken, wenn die Antwort in den ersten 400 Millisekunden kommt.
  - O7: Der Punkt unter einem Post pulsiert, solange der Post analysiert wird.
  - Dazu aus den Fixes: „der 2. Platz“ (Ordnungszahl vor großgeschriebenem Nomen) trennt den Satz noch; die Konsolenzeile
    „NEW VIDEO“ für TikTok (`scraper/platforms/tiktok.ts`) ist nicht gekürzt.
- Panda-Buddy (Abschnitt 19): ein Prototyp; ob er beim Scrollen hilft oder stört, ist nicht gemessen.
- „KI?“-Plakette: gemessen am 09.12.2026 (Abschnitt 6, `eval/pictures/`), sie erkennt praktisch nichts und bleibt aus;
  ihr Popup-Schalter ist entfernt (Abschnitt 15). Offen: ob ihr Code und der zweite Blick, beide unerreichbar
  (`AUTOMATIC_PICTURE_LOOKS = false`), im Projekt bleiben sollen; nicht gemessen sind X' eigene Bilddateien, das Lesen von
  Generator-Zeichen und ein eigener Detektor.
- „Prüfe KI“ (Abschnitt 15): Der Popup-Schalter der Plakette ist seit dem 09.12. entfernt, ihr Code bleibt unerreichbar im
  Projekt. Im Browser nur auf einer Offline-Testseite gesehen (10.12.), nicht X' Bildansicht mit Login; der Rechtsklick ist dort
  der Ausweg.
- Verdecken (Betrugslink, Massenware): wie oft ein harmloser Post verdeckt wird, ist nicht gemessen; die
  Massenware-Regeln liefen nie auf echten Posts.
- Ungemessene Schwellen: Werbung (0,6), Art des Posts, „Einseitige Darstellung“.
- Nicht im Browser gesehen: X mit Login (auch am 10.12. nicht: X und The Sun lassen den Testbrowser des Leads nicht hinein;
  alles vom 10.12. lief nur auf Offline-Testseiten, die X nachbauen), The Sun nach der Cookie-Zustimmung, Instagram, TikTok,
  Facebook; Video mit Ton auf dem echten X seit der Korrektur. Die Checkliste dafür ist `docs/plan/echte-seiten-checkliste.md`; ein Ergebnis
  liegt im Repository nicht vor.
- Firefox und Safari: Markierungen (Highlight API), Ton-Abgriff, `chrome.storage.session` und die Tools-Seite nicht geprüft.
  Ihre Fassungen sind mit den Änderungen vom 10.12. nicht neu gebaut.
- Lage der ruhenden Marke auf x.com nicht gemessen. Die Marke mit dem Namen der Technik (Abschnitt 21) auf schmalen Kacheln
  einer Nachrichten-Startseite hat niemand gesehen.
- Live-Transkription per Stream: geparkt, nicht angeschlossen.
- `npm run check` als ein Befehl, `npm run dev:ai` und `npm run test:topics` für diesen Stand nicht ausgeführt (Build und die
  Teile von `check` liefen am 10.12. einzeln grün); die CI hat ihn nie gesehen.
- Die zwei Produkttexte im Popup sind seit dem 10.12. korrigiert: Unter „Nachrichtenseiten, automatisch“
  (`popup.newsSitesSub`) steht jetzt, dass im Cloud-Modus der Text an den KI-Dienst geht und ein Bild nur, wenn du darauf
  „Prüfe KI“ drückst, und die Kurzanleitung (`popup.how.scroll`) nennt unter jedem Post den Punkt mit der stärksten Technik
  statt einer Zahl. Das englische „press“ bleibt bewusst so.
- `UPDATE.md` nur mit dem Eintrag zu „Diese Seite prüfen“, für den Rest ohne Eintrag; `CLAUDE.md` und `START_HERE.md` mit altem Namen; README-Befehlstabelle ohne die neuen Testbefehle.
- Zustimmung des Teams zu den Änderungen an `contracts/` steht aus.
