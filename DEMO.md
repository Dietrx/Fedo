# DEMO: Contra in fünf Minuten zeigen

Stand: 10.12.2026. Für dich als Vorführenden. Lies es einmal ganz, bevor du zeigst.

**Kurz:** Du zeigst in etwa fünf Minuten auf X und auf www.thesun.co.uk, in dieser Reihenfolge: die Marke unter jedem Post,
die die Technik nennt; das Warum dazu; einen Faktencheck; die ehrliche Bildprüfung; deinen eigenen Inhaltsfilter; das
Dashboard als dein eigenes Protokoll; wenn Zeit ist, den Panda. Faktencheck, Kontext und Bildprüfung brauchen den
Cloud-Modus. Probe den Ablauf vorher auf dem echten X mit Login: Dort hat heute niemand die neuen Teile gesehen. Probe
auch The Sun vorher, nach der Cookie-Zustimmung; dort hat heute ebenfalls niemand die neuen Teile gesehen.

Die Beschriftungen stehen hier so, wie Contra sie auf Deutsch zeigt. In Klammern steht der englische Text, wenn er anders
lautet. Contra folgt der Browsersprache; oben im Popup kannst du die Sprache auch fest wählen. Für Gespräche mit möglichen
Nutzern gibt es eine eigene Anleitung: `docs/FIT-TEST.md`.

## 1. Bevor du anfängst (etwa 10 Minuten vorher)

1. **Neuester Stand in Comet.** Comet lädt Contra aus dem Ordner Fedo-Shield-Comet in deinem Benutzerordner. Nach jedem
   neuen Build muss dieser Ordner neu kopiert sein; das macht, wer gebaut hat. Dann `comet://extensions` öffnen und bei
   Contra auf ↻ (Neu laden) klicken.
2. **Alle X-Tabs neu laden**, auch den Tab mit The Sun. Ein Tab, der schon offen war, arbeitet sonst mit der alten Version
   weiter und zeigt „Analyse nicht verfügbar“ (Analysis unavailable).
3. **Cloud einschalten.** Contra-Symbol in der Browserleiste (steckt es noch im Puzzle-Menü, dort anheften) → Zahnrad
   („Einstellungen“, Settings) → Zeile „Analyse“ (Analysis) → „Cloud“. Nur so laufen Faktencheck, Kontext und Bildprüfung.
   Prüf das nach jedem Neuladen der Erweiterung.
4. **Im selben Menü prüfen:**
   - „Ergebnisse zeigen“ (Show results) steht auf „Unter jedem Post“ (Under each post).
   - „Contra oben rechts“ (Contra at the top right) ist an.
   - „Ruhemodus“ (Calm mode) ist aus. Sonst zeigt die Marke nur eine Zahl statt des Namens der Technik.
   - „Markierungen im Text“ (Marks in the post text) steht auf „Immer“ (Always).
   - „Ergebniszeile immer ganz zeigen“ (Always show the full result line) ist aus. Sonst siehst du die Marke mit dem Namen nicht.
   - Unter „Funktionen“ (Features) sind „Behauptungen prüfen“ (Fact-check claims), „KI-Hinweis auf Bildern“ (AI banner on
     pictures) und „Nachrichtenseiten, automatisch“ (News sites, automatically) an.
5. **Dashboard vorbereiten.** Popup → „Dashboard öffnen“ (Open dashboard). Im Abschnitt „Inhaltsfilter“ (Content filter)
   „Politik“ (Politics) ausschalten, damit du ihn live einschalten kannst. „Panda-Buddy“ ausschalten, wenn du ihn am Ende
   zeigen willst. Drück nie auf „Zurücksetzen“ (Reset): Das löscht dein ganzes Protokoll.
6. **X:** angemeldet, Feed offen. Etwa 20 Posts scrollen, damit das Dashboard etwas zeigt. Dabei die Beispiel-Posts aus
   Abschnitt 4 suchen und in eigenen Tabs offen halten.
7. **The Sun:** www.thesun.co.uk öffnen und den Cookie-Dialog jetzt selbst beantworten, nicht vor Publikum (Abschnitt 5).
8. **Ein Probe-Faktencheck.** Prüf eine Behauptung. Kommt nach einigen Sekunden ein Ergebnis mit Quellen, läuft die Cloud.
   Prüfst du dieselbe Behauptung später noch einmal, kann die Antwort sofort aus dem Zwischenspeicher kommen (bis zu
   6 Stunden). Prüf in der Vorführung deshalb eine andere Behauptung als in der Probe.
9. **Guthaben.** Hat das Konto beim KI-Anbieter kein Guthaben mehr, scheitert jeder Faktencheck, und die Analyse fällt ohne
   Hinweis auf die Wortlisten zurück.
10. **Sicherheitsnetz.** Nimm am Vortag eine kurze Bildschirmaufnahme vom ganzen Ablauf auf.

**Nie weitergeben:** die Build-Ordner und den Ordner Fedo-Shield-Comet in deinem Benutzerordner. Darin steckt der Key des
KI-Anbieters.

**Was jeder Modus sendet.** Sag es dem Publikum offen.

| Modus | Was Contra damit kann | Was deinen Browser verlässt |
|---|---|---|
| „Lokal“ (Local) | Techniken und Markierungen aus Wortlisten (Deutsch und Englisch), Muster für Betrugslinks, Inhaltsfilter aus Wortlisten, Dashboard. Kein Faktencheck, kein Kontext, keine Bildprüfung durch ein Modell. | Nichts. |
| „Cloud“ | Dazu ein KI-Modell, das die Wortwahl liest, Kontext, Faktencheck und Bildprüfung. | An den KI-Anbieter (in eurem Build OpenAI) geht ohne Klick der Text jedes Posts, den Contra beim Scrollen analysiert, und der Text von The Sun. Von The Sun geht nur Text, auch bei Videos (keine Standbilder, kein Ton). Auf X dazu die Bilder eines Posts (ihre Web-Adresse, der Anbieter lädt sie selbst) und bei einem laufenden Video Standbilder, mit Ton an auch der Ton. Beim Faktencheck die Behauptung, bis zu 1.000 Zeichen Text drumherum und die Adresse der Seite ohne den Teil nach „?“ oder „#“. Bei „Prüfe KI“ eine verkleinerte Kopie des Bildes, oder nur seine Web-Adresse, wenn Contra das Bild nicht selbst lesen kann. |

Ein Satz dafür: „Im lokalen Modus verlässt nichts deinen Browser. Im Cloud-Modus, den ich zeige, gehen der Text der Posts
und bei einer Bildprüfung das Bild an einen KI-Anbieter; auf X auch die Bilder der Posts.“

Das Protokoll im Dashboard bleibt in beiden Modi in deinem Browser.

## 2. Die Geschichte in einem Satz

> Beim Scrollen entscheidest du in Sekunden, was glaubwürdig wirkt und was du teilst, und Contra zeigt dir genau in diesem
> Moment, mit welcher Technik ein Post auf diese Entscheidung zielt.

Dahinter steht die Frage: „Woran erkenne ich beim Scrollen, wie ein Beitrag meine Wahrnehmung beeinflusst?“ Eine Behauptung
wirkt plausibel, weil sie oft auftaucht. Ein Video wirkt echt, weil es persönlich aussieht. Eine Überschrift holt den Klick
über Angst, Zeitdruck oder Empörung. Contra steht für vier Dinge: Live-Analyse beim Scrollen (die Hauptfunktion),
Transparenz (Analyse und Dashboard), einen Faktencheck für einzelne Behauptungen und Kontext zu Posts.

## 3. Ablauf (etwa fünf Minuten)

### Schritt 1: Scrollen. Die Marke nennt die Technik (etwa 1 Minute)

- **Was du tust:** Im X-Feed langsam scrollen und bei einem Post mit starker Wortwahl anhalten. Mit der Maus über ein
  markiertes Wort fahren, dann auf die Marke unter dem Post zeigen.
- **Was das Publikum sieht:** Am unteren Rand jedes Posts eine kleine Marke: ein farbiger Punkt, der Name der stärksten
  Technik und wie viele es noch sind, etwa „● Sündenbock +3“ (Scapegoating +3). Ein unauffälliger Post hat nur einen blassen
  Punkt. Im Text sind Stellen markiert: Textmarker auf aufgeladener Wortwahl, eine Wellenlinie unter einer prüfbaren
  Behauptung, eine gepunktete Linie unter Werbung oder Köder. Über einem markierten Wort erscheint ein kleiner Hinweis: was
  diese Wortwahl tut, und dass der Treffer falsch sein kann. Zeigt die Maus auf die Marke, klappt die Zeile auf: bis zu drei
  Techniken mit Prozentwert und „Details ›“. Liegt die Maus nur auf dem Post, klappt nichts auf.
- **Auf The Sun:** In den Tab mit www.thesun.co.uk wechseln. Unter den Kacheln der Startseite stehen dieselben Marken, in den
  Überschriften dieselben Markierungen. Contra verschiebt nichts; seine Marken liegen in einer eigenen Ebene über der Seite.
- **Dein Satz:** „Contra benennt die Technik, nicht die Meinung, und zeigt dir die Worte, die sie tragen.“

### Schritt 2: Das Warum (etwa 45 Sekunden)

- **Was du tust:** Auf die Marke unter dem Post drücken. Oder oben rechts auf „Contra“ drücken: Dann bleibt die Contra-Karte
  offen und folgt beim Scrollen dem Post, der gerade zu sehen ist. In der Karte auf ihre Zeile oder den Pfeil drücken, um sie
  aufzuklappen.
- **Was das Publikum sieht:** Unter dem Post öffnen sich die Details: oben die Gesamtstufe, etwa „hoch“ (high), darunter „Druck
  in der Wortwahl · Techniken gefunden: 4“ (Persuasion in the wording · techniques found: 4). Dann „Stärkste Techniken“ (Top
  techniques), jede mit dem Zitat aus dem Post und der Zeile „Was das mit dir macht“ (What it does to you). Ein Druck auf eine
  Technik zeigt, was sie bedeutet, und eine Zeile zur Forschung dahinter. Im Cloud-Modus kann oben eine Zeile „Kontext“
  (Context) stehen, etwa „Wahl oder Volksabstimmung · eine Schätzung“, und die Art des Posts, etwa „Meinung“ oder „Nachricht“
  (Opinion, News report).
- **Gut zu wissen:** Die Pille oben rechts zeigt immer die Zahl, nicht den Namen. Beim allerersten Anheften erscheint einmal
  eine Zeile „Die Karte folgt dem Post, der gerade zu sehen ist …“ mit dem Knopf „Verstanden“ (Got it).
- **Auf The Sun:** Einen Artikel öffnen. Unter einem Artikel steht keine Marke. Oben rechts zeigt die Pille „Contra Seite ● 2“
  (Contra Page ● 2); ein Druck darauf zeigt die Karte mit dem Ergebnis des Artikels.
- **Dein Satz:** „Zu jeder Technik zeigt Contra das Zitat und was diese Wortwahl mit dir macht. Entscheiden tust du selbst.“

### Schritt 3: Faktencheck einer klaren Behauptung (etwa 1 Minute)

- **Was du tust:** Mit der Maus auf die Marke eines Posts mit einer klaren Tatsachenbehauptung zeigen (Abschnitt 4). In
  der aufgeklappten Zeile auf „Faktencheck“ (Fact-check) drücken. Oder in den Details unter „Prüfbare Behauptungen“ (Checkable
  claims) auf „Prüfen“ (Check). Danach einen Quellen-Link öffnen.
- **Was das Publikum sieht:** Die Karte „Faktencheck“ zählt herunter: „Suche Quellen… noch 15 s“ (Searching sources… 15 s
  left). Nach etwa 4 Sekunden steht das Ergebnis da: „Von Quellen gestützt“, „Von Quellen nicht gestützt“, „Umstritten“ oder
  „Nicht prüfbar“ (Supported by sources, Not supported by sources, Disputed, Not checkable). Darunter „So sicher ist sich die
  KI: … % (grobe Schätzung)“ (How sure the AI is: … (a rough estimate)), eine kurze Zusammenfassung und unter „Quellen“
  (Sources) bis zu drei Links. Ganz unten: „Zeigt, was gefundene Quellen sagen, kein Urteil über Personen.“
- **Auf jeder anderen Seite:** einen Satz markieren, Rechtsklick, „Mit Contra prüfen: „…““ (Check with Contra: “…”).
- **Dein Satz:** „Eine einzelne Behauptung prüft Contra auf Klick im Netz, mit Quellen, die du selbst öffnen kannst.“
- **Wenn jemand nach der Genauigkeit fragt:** Gemessen mit dem echten Anbieter an 48 Testbehauptungen auf Deutsch und
  Englisch. Alle 48 wurden aus dem Netz beantwortet, alle 48 Urteile wie erwartet (20 gestützt, 20 nicht gestützt, 8 nicht
  prüfbar), im Mittel nach 3,8 Sekunden, alle unter 15 Sekunden. Das waren saubere Lehrbuchsätze. Das Ergebnis dieses
  Messlaufs stand nur auf dem Bildschirm; ein gespeicherter Bericht liegt nicht im Projekt. Dazu kam am 10.12. eine kleine
  Messung an 10 unordentlicheren Posts, die der Entwickler im Feed-Stil geschrieben hat (Emojis, „BREAKING“, Aufrufe): Bei 8
  bot Contra eine Behauptung an, alle 8 bekamen eine Antwort aus dem Netz, 6 davon die erwartete, im Mittel nach 6,1 Sekunden,
  höchstens 9,6. An echten Posts aus dem Feed ist es weiterhin nicht gemessen. Beide Messungen liefen, bevor die KI am 10.12.
  ihre Antwort umgestellt hat: Jetzt schreibt sie erst ihre Gründe mit Quellen und das Urteil zum Schluss. Danach
  nachgemessen: Von 12 der 48 Testbehauptungen (jede vierte) wurden alle 12 aus dem Netz beantwortet und wie erwartet
  beurteilt, im Mittel nach 4,0 Sekunden, und der falsche Satz zum Bodensee kam 5 von 5 Mal als „nicht gestützt“ zurück
  (vorher 3 von 5).
- **Tipp:** Sagt eine Prüfung „Nicht prüfbar“ ohne Quellen, die Karte mit × schließen und noch einmal auf „Faktencheck“
  oder „Prüfen“ drücken. Diese Antwort speichert Contra nicht mehr, der zweite Klick fragt neu.
- **Tipp:** Nimm für die Vorführung eine klare Behauptung. Eine Behauptung aus einer Grauzone kann bei jedem Versuch ein
  anderes Urteil bekommen: „honey never spoils, edible honey was found in Egyptian tombs“ kam bei acht Antworten fünfmal als
  „nicht gestützt“, zweimal als „umstritten“ und einmal als „nicht prüfbar“ zurück.

### Schritt 4: Die ehrliche Bildprüfung (etwa 45 Sekunden)

- **Was du tust:** Auf X ein Bild in einem Post anklicken. X öffnet seine Bildansicht wie immer. Nach höchstens etwa
  1,5 Sekunden sitzt oben in der Mitte des Bildes der Knopf „Prüfe KI“ (Check for AI). Darauf klicken. Auf The Sun: die Maus
  etwa eine halbe Sekunde auf einem großen Bild ruhen lassen. Überall geht auch: Rechtsklick aufs Bild, „Mit Contra prüfen:
  Ist dieses Bild KI?“ (Check with Contra: is this picture AI?).
- **Was das Publikum sieht:** Der Knopf zählt herunter, „Prüfe … 10“ (Checking … 10), und zeigt dann eine von drei Antworten.
  „Ja: KI-erzeugt“ (Yes: AI-made) kommt nur mit etwas, worauf man zeigen kann: das Label der Plattform, eine Angabe im Post,
  ein Community-Hinweis, die Bildunterschrift, oder das Wasserzeichen eines Bildgenerators, das beide Prüfungen gelesen haben.
  „Wahrscheinlich KI“ (Probably AI) ist eine Schätzung. „Am Aussehen nicht zu erkennen“ (Cannot tell from looks) heißt genau
  das. „Details“ öffnet „So hat Contra dieses Bild geprüft“ (How Contra checked this picture): wer was sagt, was die
  Prüfungen benannt haben, was das Bild zeigt.
- **Dein Satz:** „Contra sagt nie ‚echt‘. Ohne etwas, worauf man zeigen kann, lautet die ehrliche Antwort: am Aussehen nicht
  zu erkennen.“
- **Wenn jemand nach Zahlen fragt:** Von 50 KI-Bildern im Test bekamen 3 „Ja“, 5 „Wahrscheinlich KI“ und 42 „Am Aussehen nicht
  zu erkennen“. Von 50 gewöhnlichen echten Fotos wurde keins markiert, von 20 ungewöhnlichen echten Fotos eins. Die Bilder
  kamen aus Wikimedia Commons, nicht von X.

### Schritt 5: Dein eigener Filter (etwa 45 Sekunden)

- **Was du tust:** Popup → „Dashboard öffnen“ (Open dashboard), oder in der Contra-Karte „Dashboard ↗“. Im Abschnitt
  „Inhaltsfilter“ (Content filter) den Schalter „Politik“ (Politics) einschalten. Zurück in den X-Tab, ohne ihn neu zu laden.
  Bei einem abgedeckten Post auf „Anzeigen“ (Show) drücken.
- **Was das Publikum sieht:** Im Dashboard die Schalter „Politik“, „Krieg und Konflikte“ (War and conflict) und „Mögliche
  Betrugs- und Phishing-Links“ (Possible scam and phishing links), jeder mit der Zahl der Posts, die dazu passten. Auf X liegt
  über passenden Posts eine Leiste „Von deinem Filter abgedeckt: Politik“ (Covered by your filter: Politics) mit dem Knopf
  „Anzeigen“ und der Zeile „Ein Treffer aus Contras Wortlisten. Kann falsch sein.“ Ein Klick zeigt den Post. Solange ein Post
  abgedeckt ist, sagt auch Contras Karte oben rechts nur diese eine Zeile. Der Post darunter behält Größe und Platz. Auf The Sun
  wirkt der Filter auf den Kacheln der Startseite, nie auf einem geöffneten Artikel.
- **Dein Satz:** „Du entscheidest, was du heute nicht sehen willst. Nichts wird gelöscht oder gemeldet, ein Klick zeigt den
  Post.“
- **Danach:** „Politik“ wieder ausschalten, sonst bleibt dein eigener Feed gefiltert.

### Schritt 6: Das Dashboard als dein eigenes Protokoll (etwa 30 Sekunden)

- **Was du tust:** Im Dashboard nach oben scrollen. Zeitraum „Heute“ (Today) oder „7 Tage“ (7 days) wählen. Unter „Techniken“
  (Techniques) auf eine Technik klicken: Die Liste „Posts“ zeigt dann nur noch Posts mit dieser Technik.
- **Was das Publikum sieht:** die Zahlen „Analysiert“ (Analyzed), „Mit Signalen“ (With signals), „Starker Einsatz“ (Heavy use),
  „Massenware-Posts“ (Mass-produced posts), „Mögliche Betrugslinks“ (Possible scam links) und „Versteckte Werbung“ (Hidden
  advertising); den Abschnitt „Werbung, die dir gezeigt wurde“ (Advertising you were shown); „Quellen mit den meisten Signalen“
  (Sources with most signals); die Liste aller analysierten Posts mit Suche und „Post öffnen ↗“ (Open post ↗); den Knopf „JSON
  exportieren“ (Export JSON).
- **Dein Satz:** „Keine Plattform zeigt dir, was dein Feed mit dir macht. Das hier ist dein eigenes Protokoll, und es liegt
  nur in deinem Browser.“

### Schritt 7, wenn Zeit ist: der Panda (etwa 20 Sekunden)

- **Was du tust:** Im Dashboard „Panda-Buddy“ einschalten. Zurück in den X-Tab. Oben rechts auf „Contra“ drücken, falls die
  Karte nicht schon offen ist. Langsam scrollen.
- **Was das Publikum sieht:** Ein kleiner Panda schaut mit zwei Pfoten über die Contra-Karte. Bleibt ein Post kurz im Blick,
  ändert er seine Haltung: ruhig bei einem unauffälligen Post, aufmerksam bei mittlerer Stufe, wach bei hoher Stufe. Jede
  Bewegung läuft einmal und hört dann auf. Er nimmt nie einen Klick weg.
- **Dein Satz:** „Ein Prototyp für einen ruhigen Begleiter: Er reagiert auf den Post, der gerade zu sehen ist, und stört die
  Seite nicht.“
- **Gut zu wissen:** Er erscheint nur mit „Unter jedem Post“, eingeschaltetem „Contra oben rechts“ und angehefteter Karte, und
  nur, wenn über der Karte Platz ist. Danach im Dashboard wieder ausschalten, wenn du ihn selbst nicht willst.

## 4. Gute Beispiel-Posts

**Such dir vorher:**

- **Für Schritt 1 und 2:** einen Post mit deutlicher Wortwahl: Angst, Zeitdruck („sofort teilen“), „wir gegen die“, eine
  Gruppe als Schuldige. Politische Posts im Feed liefern das oft. Dazu einen ruhigen Post als Gegenbeispiel, etwa eine sachliche
  Meldung: blasser Punkt, aufgeklappt „Keine starken Signale“ (No strong signals).
- **Für Schritt 3:** einen Post mit **einer** klaren Tatsachenbehauptung, die einen Namen, eine Zahl oder ein Datum nennt und
  sich im Netz nachschlagen lässt. Von der Art: „Die Chinesische Mauer ist vom Mond aus mit bloßem Auge zu sehen.“ Die
  Wellenlinie im Text zeigt dir, welchen Satz Contra prüfen würde.
- **Für Schritt 4:** ein Bild, zu dem der Post selbst sagt, dass es mit KI gemacht ist (etwa „#aiart“). Das ergibt „Ja:
  KI-erzeugt“ mit Quelle. Ein gewöhnliches Foto zeigt die ehrliche Antwort „Am Aussehen nicht zu erkennen“. Beides ist eine gute
  Vorführung.
- **Für Schritt 5:** Posts, die eindeutig über Parteien, Wahlen, Regierungen oder Gesetze sprechen.
- **Auf The Sun:** Kacheln mit lauten Überschriften.

**Meide:**

- **Reine Rhetorik ohne Behauptung**, etwa „WAKE UP: they are hiding it from you!“ oder „Teilen, bevor es gelöscht wird!“.
  Dafür bietet Contra absichtlich keinen Faktencheck an: Es gibt nichts Konkretes zu prüfen. Die Marke zeigt die Technik
  trotzdem.
- **Sehr kurze Posts** mit weniger als vier echten Wörtern: „Zu wenig Text für eine Einschätzung“ (Not enough text to assess).
- **Ganz frische Eilmeldungen** für den Faktencheck: Oft gibt es noch keine Quellen, dann heißt das Ergebnis „Nicht prüfbar“.
- **Posts über Privatpersonen** und Posts von Leuten im Raum.

## 5. Was schiefgehen kann

| Was du siehst | Was du tust |
|---|---|
| Unter den Posts erscheint nichts, oder „Analyse nicht verfügbar“ (Analysis unavailable) | Tab neu laden. Im Popup: Ist „Eingeschaltet“ (Enabled) an? Die Zeile oben im Popup sagt, ob Contra hier läuft, etwa „Diese Seite: 12 analysiert · 5 mit Signalen“ (This page: 12 analysed · 5 with signals). |
| Nach dem Neuladen immer noch nichts auf X | X hat vielleicht sein Seitenlayout geändert; das kann Contra nicht abfangen. Sag es offen und wechsle zu The Sun oder zeig die Aufnahme. Satz markieren und Rechtsklick „Mit Contra prüfen“ geht auf jeder Seite. |
| Die Marke zeigt eine Zahl statt des Namens | Ruhemodus aus? Oder der Post trägt ein Hinweiswort wie „Meinung“ (Opinion), „Link?“ oder „Werbung?“ (Ad?): Dann stehen Zahl und dieses Wort da. Das ist so gewollt. |
| „Analysiere noch · 6 s“ oder „Dauert länger als üblich · 14 s“ (Still analyzing, Taking longer than usual) | Langsames Netz oder langsamer Anbieter. Weiterreden, weiterscrollen. Antwortet die Cloud nicht rechtzeitig, kommt das Ergebnis aus den Wortlisten. |
| Faktencheck: „Keine Antwort innerhalb von 15 s.“ (No answer within 15 s.) | „Nochmal“ (Try again) drücken oder weitergehen. |
| Faktencheck: „Die Prüfung konnte nicht laufen. Versuch es später noch einmal.“, darunter „Zu viele Prüfungen in kurzer Zeit.“ (The check could not run. Try again later., Too many checks in a short time.) Darüber steht dann auch „Nicht prüfbar“. | Das ist die Grenze des Anbieters. Etwa eine Minute warten, dann „Nochmal“. Starte nie mehrere Checks auf einmal: Höchstens zwei laufen gleichzeitig, der Rest wartet. |
| Faktencheck: jedes Mal „Die Prüfung ist fehlgeschlagen. Die Aussage konnte nicht geprüft werden.“ | Warten hilft dann nicht. Oft fehlt das Guthaben beim Anbieter, oder das Netz ist weg. Weitergehen. |
| Faktencheck: nur „Nicht prüfbar“ (Not checkable) mit einer kurzen Begründung, ohne die Meldungen oben | Ein Urteil, kein Fehler: Es gab keine Quelle, oder die Aussage lässt sich nicht prüfen. Nimm eine andere Behauptung. |
| Faktencheck erklärt nur: „Faktenchecks suchen im Netz und laufen deshalb nur im Cloud-Modus …“ | Die Analyse steht auf Lokal. Zahnrad → „Analyse“ → „Cloud“. |
| Kein Knopf „Faktencheck“ | Lokal-Modus, oder der Post enthält keine prüfbare Behauptung, oder „Behauptungen prüfen“ ist aus. |
| „Prüfe KI“ erscheint auf X nicht | Das Bild einmal anklicken, damit X' Bildansicht offen ist, und kurz warten. Sonst Rechtsklick aufs Bild → „Mit Contra prüfen: Ist dieses Bild KI?“; dieser Eintrag erscheint erst, nachdem die Erweiterung einmal neu geladen wurde. „KI-Hinweis auf Bildern“ muss an sein. X' Bildansicht mit Login hat mit Contra noch niemand gesehen. |
| Bildprüfung: „Keine Antwort in 10 Sekunden“, „Zu viele Bildprüfungen auf einmal. In einer Minute noch einmal.“ oder „Genug Bildprüfungen auf dieser Seite. Seite neu laden, um weiterzumachen.“ | „Noch einmal“ (Try again) drücken, eine Minute warten, oder die Seite neu laden. |
| In den Details steht die Zeile „Mögliche KI-Medien“ mit dem Wort „Schätzung“ (Synthetic media signals, estimate), die Bildprüfung sagt aber „Am Aussehen nicht zu erkennen“ | Das sind zwei verschiedene Blicke: Die Zeile in den Details ist ein einzelner schneller Blick, der beim Scrollen mitläuft. Sag das offen. Nimm für Schritt 4 lieber einen Post ohne diese Zeile. |
| Der Filter deckt nichts ab | Wortlisten übersehen manche Posts. Scroll zu einem Post, der Parteien oder Wahlen klar beim Namen nennt. |
| Der Panda erscheint nicht | „Panda-Buddy“ an, „Unter jedem Post“ und „Contra oben rechts“ an, Karte oben rechts angeheftet, Platz über der Karte. Sonst lass ihn weg: Er ist optional. |
| Die Pille oben rechts fehlt | Das Fenster ist schmaler als 500 Pixel, im Vollbild, oder ein Dialog der Seite bedeckt den Großteil des Fensters (Cookie-Dialog, X' Bildansicht). Fenster breiter machen oder den Dialog schließen. |

**Der Cookie-Dialog von The Sun.** Beantworte ihn vor der Vorführung selbst, mit der sparsamsten Wahl, die angeboten wird.
Taucht er vor Publikum auf, klick ihn nie weg, ohne es zu sagen: Sag laut, dass du gerade einer Cookie-Abfrage antwortest
und was du wählst. Solange der Dialog den Großteil des Fensters bedeckt, bleibt Contras Pille weg. Auf The Sun nach der
Cookie-Zustimmung wurde Contra noch nicht geprüft.

## 6. Was du nicht behaupten darfst

- **Nicht: „Contra erkennt Fake News.“** Contra benennt Techniken in der Wortwahl und prüft einzelne Behauptungen gegen Quellen
  im Netz. Die Markierungen sagen nichts darüber, ob etwas stimmt; Contra selbst schreibt dazu: „Markierungen zeigen
  Formulierungen, nicht ob etwas stimmt.“
- **Nie „echt“ für ein Bild.** „Am Aussehen nicht zu erkennen“ heißt nicht echt: 42 von 50 KI-Bildern bekamen im Test genau
  diese Antwort.
- **Keine „100 %“.** Auch nicht aus „48 von 48“: Das waren saubere Testbehauptungen. Die Prozentzahl im Faktencheck ist die
  eigene grobe Schätzung der KI und nicht geeicht.
- **Nicht „an echten Feeds gemessen“.** Gemessen sind der Faktencheck an 48 Testbehauptungen und die Bildprüfung an
  120 Bildern aus Wikimedia Commons. Nicht gemessen sind echte Posts aus dem Feed, die Wortlisten für die Wahl der Behauptung
  und für den Filter, und wie oft ein harmloser Post abgedeckt wird.
- **Nicht „Contra blockiert“, „löscht“ oder „zensiert“.** Es deckt nur auf deinem Bildschirm ab, ein Klick zeigt den Post,
  nichts wird gemeldet.
- **Nicht „Contra sagt, wer lügt“.** Es beschreibt Texte, nie Personen.
- **Im Cloud-Modus nicht „nichts verlässt den Browser“.** Das gilt nur im Lokal-Modus.
- **Nicht „überall getestet“.** Heute im Browser geprüft wurde auf nachgebauten Testseiten, die X imitieren. Nicht getestet
  sind ein echter X-Feed mit Login, die echte Seite von The Sun, die neue Marke mit Namen in schmalen Kacheln, Firefox und
  Safari.
- **Der Panda ist ein Prototyp**, kein fertiges Feature.
