# Video-Plan: Contra in etwa 90 Sekunden

> **ÜBERHOLT (10.12.2026, morgens).** Das aktuelle Skript mit 13 Szenen, Runway-Prompts und Quellen steht auf der
> Erklärseite `docs/contra-explained.html`, Abschnitt „Das Video-Skript“ (Inhalt: `docs/explainer/content/script.de.json`
> und `script.en.json`). Dieser Plan ist die erste Fassung: Er beschreibt die Marke noch mit Zahl statt mit dem Namen der
> Technik. Nimm ihn nur noch als Hintergrund.

Stand: 10.12.2026, für den Dreh heute Abend in Comet. Wenn dieser Plan unter „Was man sieht“ einen Text von Contra in
Anführungszeichen nennt, steht er genau so auf dem Bildschirm, sobald Contra auf Deutsch eingestellt ist (geprüft gegen
`ui/i18n/de.ts` und die anderen Textdateien im Code). Wo die Zahl oder der Wortlaut vom echten Post abhängt, steht
„z. B.“ davor. Sprechertext und Einblendungen sind Vorschläge für den Schnitt, keine Texte aus dem Produkt.

## 1. In einem Satz

Contra zeigt dir beim Scrollen, wie ein Post dich überzeugen will, und prüft eine Behauptung mit einem Klick gegen Quellen
aus dem Netz.

So ist das Video gebaut: Es beginnt mit dem stärksten Beweis, einem echten Faktencheck unter einem echten Post. Danach
kommen drei Fragen, die sich jeder beim Scrollen stellt, und die Antworten von Contra. Am Ende stehen Datenschutz und der
Satz, den es auch im Produkt gibt: „Techniken, keine Meinungen“.

## 2. Die WOW-Momente

### WOW 1: Der Faktencheck im Feed (0 bis 12 s)

**Was passiert:** Ein echter Post auf X, ein Klick auf „Faktencheck“. Die Karte zählt „noch 15 s“ herunter, und kurz darauf
steht da ein Urteil, z. B. „✕ Von Quellen nicht gestützt“, mit einem kurzen Grund und bis zu drei Links.

**Warum es wirkt:** Du hast gesagt, die Faktencheck-Funktion muss echt laufen. Hier sieht man es in den ersten Sekunden,
bevor überhaupt etwas erklärt wird. Wer den Beweis schon gesehen hat, glaubt die Erklärung danach eher. Man spult zurück,
weil man den Grund und die Namen der Quellen lesen will.

**Was auf dem Bildschirm stimmen muss:**
- Analyse steht auf „Cloud“, „Behauptungen prüfen“ ist an. Sonst gibt es den Knopf „Faktencheck“ in der Zeile nicht.
- Der Post hat einen Satz, den Contra prüfen kann (unter dem Satz liegt eine Wellenlinie).
- Das ist der erste Klick auf diesen Post. Wer vorher am selben Post probt, bekommt beim zweiten Mal die gespeicherte Antwort
  sofort und ohne Countdown.
- Seit dem letzten Faktencheck sind mindestens 30 Sekunden vergangen.

### WOW 2: Die Stelle im Post leuchtet (24 bis 39 s)

**Was passiert:** In den Details eines lauten Posts ein Klick auf die oberste Technik. Genau ihre Wörter im Post werden
stärker markiert, und der Post bekommt für etwa eine Sekunde einen Rahmen in der Farbe der Technik.

**Warum es wirkt:** Der Sprung vom Namen der Technik zu den echten Wörtern dauert eine Sekunde. Man will sehen, welche Wörter
es waren. Dabei merkt man: Der Post selbst wurde nicht umgeschrieben.

**Was auf dem Bildschirm stimmen muss:**
- „Markierungen im Text“ steht auf „Immer“.
- Der Post ist ganz zu sehen: nicht gekürzt („Mehr anzeigen“), kein zitierter Post, keine Übersetzung. Sonst sagt Contra
  ehrlich „Diese Stelle ist hier nicht sichtbar (gekürzter, zitierter oder übersetzter Post).“ und es leuchtet nichts.
- Der Rahmen ist im Code so gebaut. Ob er auf X mit Login gut zu sehen ist, in der Probe ansehen. Ist er kaum zu sehen,
  bleibt die stärkere Markierung der Wörter, und der Satz im Sprechertext passt trotzdem.

### WOW 3: „Prüfe KI“ sagt Ja nur mit Beleg (51 bis 65 s)

**Was passiert:** Auf einem Bild zählt der Knopf „Prüfe … 10“, „9“, „8“ herunter, dann steht da „Ja: KI-erzeugt“. Die
Details zeigen den Beleg, z. B. „Ein Wasserzeichen im Bild lautet: „Grok““. Direkt danach ein gewöhnliches Foto mit der
Antwort „Am Aussehen nicht zu erkennen“.

**Warum es wirkt:** Der Countdown baut Spannung auf. Der Gegensatz ist ungewohnt: Ja mit Beleg, und sonst ein ehrliches
„Am Aussehen nicht zu erkennen“ statt einer geratenen Prozentzahl. So wird die bekannte Schwäche zum Beweis für Ehrlichkeit.

**Was auf dem Bildschirm stimmen muss:**
- Analyse auf „Cloud“, „KI-Hinweis auf Bildern“ an.
- Nur ein Bild, das in der Probe „Ja: KI-erzeugt“ ergab. Am sichersten ist ein Post, der es selbst sagt
  (z. B. „made with Grok“, „#aiart“, „mit KI erstellt“). Ein sichtbarer Schriftzug wie „Grok“ im Bild wirkt stärker,
  gibt aber nur dann „Ja“, wenn beide Blicke des Modells ihn lesen.
- Die Seite wurde nach der Probe neu geladen. Sonst zeigt dasselbe Bild sofort das alte Ergebnis, ohne Countdown.

## 3. Drehbuch (ca. 75 bis 90 Sekunden)

Geplante Länge: 89 Sekunden. Alle Szenen in Comet, deutsche Oberfläche, Analyse auf „Cloud“.

| Zeit | Was man sieht (Seite, genaue Klicks) | Sprechertext (wörtlich) | Einblendung |
|---|---|---|---|
| 0–8 s | **Einstieg, Faktencheck.** x.com in einem eigenen Tab, der vorher ausgesuchte Post mit einem Satz mit Zahl oder Datum. 1) Maus auf den Post: Die Zeile unter dem Post klappt auf, darin der Knopf „Faktencheck“. 2) Klick auf „Faktencheck“. 3) Unter der Zeile erscheint die Karte „Faktencheck“: der Satz in Anführungszeichen, „Suche Quellen…“, „noch 15 s“ und ein laufender Balken. 4) Das Urteil erscheint, z. B. „✕ Von Quellen nicht gestützt“, darunter „Sicherheit … (noch nicht kalibriert)“, ein kurzer Grund auf Deutsch, „Quellen“ mit bis zu drei Links und „Zeigt, was gefundene Quellen sagen, kein Urteil über Personen.“ Maus stillhalten. | (Bis das Urteil steht, nur der Klick-Ton.) „Ein Klick, und diese Behauptung ist geprüft. Im Netz, mit Quellen, direkt in deinem Feed.“ | 0–2 s: „Stimmt das?“ |
| 8–12 s | **Die Quellen.** Dieselbe Aufnahme läuft weiter. Im Schnitt langsam auf den Block „Quellen“ vergrößern. Die Maus fährt über den ersten Link. Karte nicht schließen, Tab nicht neu laden. | „Die Quellen kommen direkt aus der Websuche. Du kannst selbst nachlesen.“ | „Quellen aus der Websuche“ |
| 12–16 s | **Drei Fragen.** Abgedunkeltes Standbild aus dem Feed (aus der Aufnahme von Szene 4). Darauf erscheinen nacheinander drei Fragen. | „Warum macht mich das wütend? Stimmt das überhaupt? Gibt es einen Beleg, dass das Bild KI ist?“ | „Warum macht mich das wütend?“ / „Stimmt das überhaupt?“ / „Gibt es einen Beleg, dass das Bild KI ist?“ |
| 16–24 s | **Live beim Scrollen.** x.com, Startseite „Für dich“ (oder deine Lesezeichen). Ruhig scrollen, etwa ein Post alle 1,5 s, nichts anklicken. Unter jedem Post sitzt die kleine Marke: ein farbiger Punkt mit Zahl bei Posts mit Signalen, ein grauer Punkt ohne Zahl bei ruhigen Posts. Oben rechts wechselt die Pille „Contra ● n ˅“ mit jedem Post. In lauten Posts liegen Textmarker auf einzelnen Wörtern. | „Das ist Contra, eine Erweiterung für deinen Browser. Beim Scrollen steht unter jedem Post ein Punkt. Die Zahl zählt die Überzeugungstechniken.“ | „Contra verschiebt nichts und löscht nichts.“ |
| 24–39 s | **Details und die leuchtende Stelle (WOW 2).** Halt am ausgesuchten wütenden Post, Marke z. B. „● 4“. 1) Maus auf die Marke: Die Zeile klappt auf, z. B. „Wut-Framing 86 % · Wir gegen die 71 % · Sündenbock 60 % Details ›“. 2) Klick auf die Marke: Unter dem Post öffnen sich die Details. Oben die Stufe, z. B. „hoch“, dann z. B. „Überzeugungstechniken · 3 von 9 ab 50 %“, dann „Stärkste Techniken“: jede Technik mit Prozent, Balken, dem wörtlichen Zitat aus dem Post und „Was das mit dir macht“, z. B. „Empörung macht Lust, sofort zu reagieren und zu teilen, bevor man prüft.“ 3) Klick auf die oberste Technik: Ihre Wörter im Post werden stärker markiert, der Post bekommt kurz einen Rahmen in ihrer Farbe, und unter der Technik klappt eine kurze Erklärung auf. | „Der hier macht wütend. Zeig auf den Punkt, und du siehst, warum. Drück drauf: das Zitat, und was das mit dir macht. Ein Klick, und die Stelle leuchtet. Ob die Meinung stimmt? Sagt Contra nie.“ | „Techniken, keine Meinungen“ |
| 39–45 s | **Kontext.** Ein Post über eine Wahl (oder ein Spendenaufruf oder ein Gerichtsverfahren). Klick auf seine Marke, die Details öffnen sich. Unter „Thema …“ steht die leise Zeile „Kontext  Wahl oder Volksabstimmung · eine Schätzung“. Maus ein bis zwei Sekunden auf der Zeile ruhen lassen: Als kleiner Hinweis des Browsers erscheint „Der Post bezieht sich auf eine anstehende, laufende oder gerade beendete Wahl oder Volksabstimmung. So liest ein KI-Modell den Post. Das kann falsch sein.“ Ob dieser Hinweis mit aufgenommen wird, in der Probe prüfen. Sonst bleibt nur die Zeile selbst. | „Bei manchen Posts sagt Contra auch, worum es geht. Hier: eine Wahl. Wer recht hat, sagt Contra nicht.“ | „Kontext: eine Schätzung“ |
| 45–51 s | **Contra oben rechts.** Details mit „Ausblenden“ schließen. Klick auf die Pille oben rechts „Contra ● n ˅“. Darunter heftet sich die Contra-Karte an, zuerst zugeklappt: der Autor und eine Zeile mit Stufe und stärksten Techniken. Der Pfeil klappt sie auf. Langsam drei Posts weiterscrollen: Die Karte wechselt jedes Mal zum Post, der gerade zu sehen ist. Zum Schluss Klick auf × an der Karte. | „Oben rechts kannst du Contra offen lassen. Die Karte geht mit, Post für Post.“ | „Alt+Umschalt+C“ |
| 51–65 s | **Prüfe KI (WOW 3).** x.com, der Post mit dem vorher getesteten Bild. 1) Klick aufs Bild im Feed: X öffnet seine Bildansicht. 2) Nach einem kurzen Moment (bis etwa eineinhalb Sekunden) sitzt oben in der Mitte des Bildes der Knopf „Prüfe KI“. 3) Klick darauf: „Prüfe … 10“, „Prüfe … 9“, „Prüfe … 8“. 4) Nach etwa 3 s: „Ja: KI-erzeugt“. 5) Klick auf „Details“: Die Karte „So hat Contra dieses Bild geprüft“ zeigt den Beleg, z. B. „Ein Wasserzeichen im Bild lautet: „Grok““ oder „Der Post selbst sagt: „…““, darunter „Was das Bild zeigt (…)“. 6) Harter Schnitt: ein gewöhnliches Nachrichtenfoto, dieselben Schritte, Antwort „Am Aussehen nicht zu erkennen“. | „Und Bilder? Prüfe KI.“ (Countdown abwarten.) „Ja: KI-erzeugt. Mit Beleg: das Zeichen des KI-Programms im Bild, hier z. B. „Grok“. Ohne Beleg rät Contra nicht. Dann steht da ehrlich: Am Aussehen nicht zu erkennen.“ | „Ja nur mit Beleg“ |
| 65–73 s | **Nachrichtenseite, zweiter Faktencheck.** www.thesun.co.uk, ein Artikel mit Zahlen, Cookie-Dialog vorher beantwortet. 1) Oben rechts steht „Contra Seite ● n ˅“. Klick darauf: Die Karte zeigt das Ergebnis des ganzen Artikels. 2) Im Artikel einen Satz mit einer Zahl markieren, Rechtsklick, Menüpunkt „Mit Contra prüfen: „…““. 3) Eine Karte „Faktencheck“ mit dem markierten Satz erscheint: „Suche Quellen…“, „noch 15 s“, dann Urteil, Grund auf Deutsch und Quellen. Eigene Aufnahme, mindestens eine Minute nach dem letzten Faktencheck. | „Auch auf Nachrichtenseiten liest Contra den ganzen Artikel. Die Zahl hier klingt schräg? Markieren, Rechtsklick, prüfen.“ | „Rechtsklick: Mit Contra prüfen“ |
| 73–80 s | **Dashboard.** Klick auf das Contra-Symbol in der Leiste, im Popup „Dashboard öffnen“. Ein neuer Tab „Contra — Dashboard“ geht auf, oben steht klein „Analyse-Dashboard“. Der Zeitraum „7 Tage“ ist vorgewählt. Willst du „Heute“ zeigen, klick es vorher an. Zu sehen: „Analysiert“, „Mit Signalen“ mit „… des Feeds“, „Starker Einsatz“. Klick auf eine Technik unter „Techniken · klicken, um Posts zu filtern“: Die Liste „Posts“ zeigt nur noch diese Posts. Nicht auf „Zurücksetzen“ klicken. Der Satz der Einblendung steht nicht im Dashboard, sondern im Popup (Zahnrad, Block „Gesamt“). Entweder das Popup dort kurz filmen, oder die Einblendung ist ein eigener Text des Videos. | „Das Dashboard zeigt, was Contra in deinem Feed gezählt hat. Es zählt nur. Es bewertet nie deinen Feed.“ | „Zählt nur, bewertet nie deinen Feed.“ |
| 80–86 s | **Lokal oder Cloud.** Popup, Zahnrad „Einstellungen“. Die Zeile „Analyse (Cloud = KI-Dienst im Internet)“ mit den Knöpfen „Lokal“ und „Cloud“. Die Maus zeigt erst auf „Lokal“, dann auf „Cloud“. Als letzte Aufnahme des Abends drehen. | „Standard ist Lokal. Dann verlässt nichts deinen Browser. Für Faktencheck und Bildprüfung schaltest du Cloud ein, also einen KI-Dienst im Internet.“ | „Lokal ist Standard“ |
| 86–89 s | **Schluss.** Schwarzes Bild, weiße Schrift „Contra“, darunter „Techniken, keine Meinungen“. | „Contra. Techniken, keine Meinungen.“ | „Contra“ / „Techniken, keine Meinungen“ |

**Zusatz, nur wenn Zeit bleibt (2 s, vor dem Schluss):** zurück zum Tab aus der ersten Szene, der nie neu geladen wurde.
Dort steht entweder die Karte noch offen, oder, wenn du zwischendurch woanders geklickt hast, der Knopf
„Faktencheck: Ergebnis ›“. Den siehst du, wenn die Maus auf der Marke unter dem Post ruht. Ein Klick darauf holt die Karte
zurück, ohne neue Anfrage. Nie auf das × der Karte drücken, das löscht das Ergebnis.
Ist der Tab inzwischen neu geladen, lass den Zusatz weg. Starte dafür keinen neuen Faktencheck.

**Ersatz-Sprechertexte, falls das Bild anders ausfällt:**
- Urteil „Von Quellen gestützt“: Der Satz der ersten Szene passt weiter. Wenn du willst, dazu: „Hier stützen die Quellen die Behauptung. Auch das ist eine Antwort.“
- Urteil „Umstritten“: dazu: „Die Quellen sind sich nicht einig. Auch das sagt Contra.“
- Bild mit Beleg im Posttext statt Wasserzeichen: „Mit Beleg: Der Post sagt es selbst.“
- Bild mit „Wahrscheinlich KI“: „Wahrscheinlich KI. Und Contra sagt, warum.“
- Die Technik-Namen nennt der Sprechertext absichtlich nicht. Willst du sie nennen, dann nur die, die im Bild stehen.
  Ein Name mit „Framing“ braucht dann einen kurzen Satz dazu, z. B. „Wut-Framing: macht wütend, um zu überzeugen.“

## 4. Vor dem Dreh

**Erweiterung und Einstellungen**
- [ ] Beim Entwickler nachfragen: Ist die neueste Version schon in der Comet-Kopie (`~/Fedo-Shield-Comet`)?
- [ ] In Comet `chrome://extensions` öffnen (geht das nicht: `comet://extensions` oder über das Menü des Browsers zu den
  Erweiterungen). Vorher einmal ausprobieren. Bei Contra auf den runden Pfeil (Neu laden) drücken.
- [ ] Danach jeden offenen X- und The-Sun-Tab neu laden. Ein Tab von vorher kann Reste der alten Version zeigen.
- [ ] Contra-Symbol in der Leiste anheften (Puzzle-Symbol, dann die Nadel bei Contra).
- [ ] Popup öffnen: oben die Sprache auf „Deutsch“ stellen. Der Schalter oben rechts im Popup (neben dem Zahnrad) steht
  auf an. Er hat keine Beschriftung, beim Daraufzeigen erscheint „Eingeschaltet“.
- [ ] Zahnrad „Einstellungen“:
  - „Analyse“ auf „Cloud“. Ohne Cloud gibt es keinen Faktencheck, keine Bildprüfung und keine Kontext-Zeile. Nach jedem Neuladen der Erweiterung nachsehen, ob es noch auf „Cloud“ steht.
  - „Ergebnisse zeigen“ auf „Unter jedem Post“, „Contra oben rechts“ an.
  - „Markierungen im Text“ auf „Immer“.
  - „Ruhemodus“ aus, „Ergebniszeile immer ganz zeigen“ aus, „Farben für Farbenblinde“ aus.
  - Unter „Funktionen“: „Behauptungen prüfen“ an, „KI-Hinweis auf Bildern“ an, „Seiten prüfen“ an, „Nachrichtenseiten, automatisch“ an.
  - „Darstellung“: eine Wahl treffen und für alle Aufnahmen gleich lassen.
  - Abgedeckte Posts: Auf X deckt Contra von sich aus Posts mit möglichem Betrugslink und Massenware mit Link-Köder mit einer Leiste ab („… · abgedeckt“, ein Klick auf „Anzeigen“ zeigt den Post). Willst du keine Leiste im Bild: „Posts mit möglichem Betrugslink abdecken (X)“ aus und „Massenware-Posts (mögliche KI-Massenware)“ auf „Kennzeichnen“. Sonst einen abgedeckten Post nicht filmen.
- [ ] Einmal auf die Pille oben rechts drücken. Beim ersten Mal erscheint eine Hilfezeile mit „Verstanden“: wegklicken. Die Karte startet zugeklappt. Mit dem Pfeil auf- oder zuklappen, so wie sie in Szene 7 aussehen soll, und so lassen. Dann die Karte mit × schließen. Contra merkt sich, ob die Karte offen und ob sie aufgeklappt ist. Vor jeder Szene kurz nachsehen.
- [ ] Im Cloud-Modus vorher mindestens 50 Posts scrollen, damit Pille und Dashboard Zahlen haben. Im Dashboard nie „Zurücksetzen“ drücken, das löscht alle Zahlen.

**Posts suchen (das kostet am meisten Zeit, also zuerst)**
- [ ] **Ein wütender politischer Post.** In der Suche von X ein aktuelles Thema eingeben, mit `min_faves:500` dahinter für bekannte Posts. Einen Post nehmen, dessen Marke 3 oder mehr zeigt. Details öffnen und prüfen: Die Zitate sind gut lesbar, der Post ist ganz zu sehen. Nimm einen öffentlichen Account. Damit das Video nicht gegen eine Seite wirkt, zeig in Szene 4 auch einen markierten Post der anderen Seite.
- [ ] **Zwei bis drei Posts mit einer prüfbaren Behauptung.** Ein kurzer Post mit einem Satz mit Zahl oder Datum zu einem Thema, über das große Medien berichtet haben. Schnell findest du solche Posts, wenn sie schon einen Community-Hinweis von X haben (der Kasten unter dem Post, in dem Leser Kontext ergänzt haben). Unter dem Satz muss eine Wellenlinie liegen. Details öffnen (das startet noch keinen Check) und unter „Prüfbare Behauptungen“ nachsehen, welcher Satz oben steht: Den prüft der Knopf „Faktencheck“. Lieber Posts von großen Accounts oder Medien nehmen.
- [ ] **Ein Bild mit Beleg und ein gewöhnliches Foto.** Suche zum Beispiel `"made with grok" filter:images` oder `#aiart filter:images`. Am sichersten ist ein Post, der es im Text selbst sagt („made with Grok“, „made with Midjourney“, „mit KI erstellt“, ein einzelnes „#aiart“ oder „#kigeneriert“ am Ende). Dazu ein gewöhnliches Nachrichtenfoto für die zweite Hälfte der Szene. Keine Bilder von Privatpersonen.
- [ ] **Ein Post für die Kontext-Zeile.** Ein Post über eine Wahl (oder ein Spendenaufruf oder ein Gerichtsverfahren). Drei bis vier Kandidaten öffnen und Details ansehen, die Zeile kommt nicht bei jedem. Ist der wütende Post selbst ein Wahl-Post mit Kontext-Zeile, reicht er für beide Szenen.
- [ ] **Ein Artikel auf www.thesun.co.uk** mit einem Satz mit einer Zahl. Den Cookie-Dialog zuerst beantworten, mit der sparsamsten Wahl (nicht nötige Cookies ablehnen). Dann die Seite neu laden und nachsehen, ob oben rechts „Contra Seite ● n“ steht.
- [ ] Die Posts auf X als Lesezeichen speichern, in umgekehrter Reihenfolge (das zuletzt gespeicherte steht oben). Dann sieht `x.com/i/bookmarks` aus wie ein Feed. Ob Contra auf der Lesezeichen-Seite die Marken zeigt, ist nicht geprüft. Wenn nicht: die Posts auf der Startseite ansteuern.

**Bilder vorher testen**
- [ ] Zwei bis drei Bild-Kandidaten mit „Prüfe KI“ testen. Höchstens 5 Prüfungen direkt hintereinander, dann eine Minute Pause. Höchstens 60 pro geladener Seite.
- [ ] Nach dem Test die Seite neu laden, sonst fehlt in der Aufnahme der Countdown.
- [ ] Bildprüfungen und Faktenchecks nicht in derselben Minute machen. Ob sie beim Anbieter dasselbe Limit teilen, ist nicht sicher.

**Fenster, Privates, Ruhe**
- [ ] Comet-Fenster mindestens etwa 1280 Bildpunkte breit (auf dem Laptop also fast die ganze Breite), aber nicht im Vollbild. In sehr schmalen Fenstern und im Vollbild verschwindet die Pille oben rechts.
- [ ] Browser-Zoom auf 100 %. Nicht mit dem Browser vergrößern, nur später im Schnitt.
- [ ] Lesezeichenleiste ausblenden (⌘⇧B, wie in Chrome, Edge und Brave), die Assistent-Seitenleiste von Comet schließen, alle anderen Tabs schließen.
- [ ] Private Dinge weg: andere Fenster, Desktop, Mails, Chats. Auf X zeigt die linke Leiste dein Profil und Zähler. Das im Schnitt abdecken oder wegschneiden.
- [ ] Mitteilungen aus: Kontrollzentrum, „Fokus“, „Nicht stören“. Handy stumm.
- [ ] Bildschirmaufnahme mit ⌘⇧5, unter „Optionen“ „Mausklicks anzeigen“ einschalten. In voller Auflösung aufnehmen.
- [ ] Videos auf X stumm lassen. Läuft ein Video mit Ton, hört Contra mit und zeigt „Hört dem Video zu“. Das lenkt ab.
- [ ] Handy-Timer bereitlegen, für die Pausen zwischen den Faktenchecks.
- [ ] Zwei Minuten proben, aber nicht am Faktencheck-Post. X mit Login hat das Team nie gesehen: Liegt die Marke auf dem Profilbild des nächsten Posts? Sitzt die Pille frei unter dem Suchfeld? Sieht etwas schief aus: Tab neu laden.

## 5. Beim Dreh

**Reihenfolge der Aufnahmen** (nicht die Reihenfolge im Video)
1. Faktencheck auf X (Szenen 1 und 2) in einem eigenen Tab. Den Tab danach offen lassen und nie neu laden.
2. Scrollen und Details (Szenen 4 und 5), dann Kontext (Szene 6), dann Contra oben rechts (Szene 7).
3. Prüfe KI (Szene 8).
4. The Sun mit dem zweiten Faktencheck (Szene 9), mindestens eine Minute nach dem letzten Faktencheck.
5. Dashboard (Szene 10).
6. Lokal oder Cloud (Szene 11) ganz zuletzt. Wenn du auf „Lokal“ geklickt hast, danach wieder auf „Cloud“ stellen.
7. Wenn gewünscht: der Rückblick auf den ersten Tab.

**Grundregeln**
- Eine Aufnahme pro Szene. Jede Szene zweimal aufnehmen.
- Bei den Faktencheck-Szenen heißt zweimal: mit einem zweiten Post. Derselbe Post antwortet beim zweiten Klick oft sofort
  aus dem Zwischenspeicher, ohne Countdown. Diese schnelle Antwort taugt für eine Nahaufnahme der Karte, nicht für den
  Countdown.
- Die Aufnahme läuft immer schon vor dem ersten Klick.
- Maus langsam bewegen. Wenn etwas zu lesen ist, Maus stillhalten.

**Faktencheck: das Limit**
- Der Anbieter lässt etwa 4 Faktenchecks pro Minute zu. Plan mit höchstens 3 pro Minute. Jeder Klick zählt mit, auch Tests
  und „Link oder Satz prüfen“ im Popup.
- Zwischen zwei Faktenchecks mindestens 30 Sekunden warten (Handy-Timer). Nie mehr als 3 in einer Minute, auch nicht bei
  Wiederholungen und Proben. Nach einer Fehlermeldung eine volle Minute.
- Nie doppelt auf „Faktencheck“ oder „Nochmal“ klicken.
- Im fertigen Video sind es nur zwei Checks: Szene 1 und Szene 9. Mit den Wiederholungen werden es beim Dreh mehr.

**Wenn die Antwort langsam ist**
- Weiter aufnehmen. Die Karte zählt bis 15 Sekunden.
- Im Schnitt darfst du kürzen, aber ehrlich: Die letzte Zahl des Countdowns vor dem Urteil bleibt im Bild, damit man sieht,
  wie lange es wirklich gedauert hat. Den Countdown nie beschleunigen oder nachbauen.
- Zeigt die Karte „Keine Antwort innerhalb von 15 s.“, „Die Prüfung konnte nicht laufen. Versuch es später noch einmal.“
  oder „Zu viele Prüfungen in kurzer Zeit.“: aufhören, eine Minute warten, dann mit „Nochmal“ oder dem zweiten Post neu
  aufnehmen. Diese Aufnahme nicht verwenden.

**Wenn das Urteil anders ausfällt**
- „Von Quellen nicht gestützt“, „Von Quellen gestützt“ und „Umstritten“ sind gute Aufnahmen. Passende Sätze stehen oben
  unter „Ersatz-Sprechertexte“.
- „Nicht prüfbar“ heißt meist: Die Websuche hat nichts gefunden. Das ist ehrlich, aber schwach für den Einstieg. Mit dem
  zweiten Post neu aufnehmen.

**Wenn „Prüfe KI“ „Am Aussehen nicht zu erkennen“ sagt**
- Das ist der Normalfall bei KI-Bildern: Im Test bekamen 42 von 50 KI-Bildern genau diese Antwort. Es ist kein Fehler.
- Für die erste Hälfte der Szene ist diese Aufnahme nicht geeignet. Nimm ein anderes Bild aus der Probe, das „Ja: KI-erzeugt“ ergab.
- Für die zweite Hälfte ist genau das die richtige Aufnahme. Wenn du „Details“ öffnest, steht dort: „Das heißt nicht, dass
  das Bild echt ist.“ Das darf ins Bild.
- „Wahrscheinlich KI“ ist auch eine gute Aufnahme. Dann sagst du: „Wahrscheinlich KI. Und Contra sagt, warum.“

**Wenn etwas fehlt**
- Kein Knopf „Faktencheck“ in der Zeile: Details öffnen, unter „Prüfbare Behauptungen“ auf „Prüfen“. Oder den Satz
  markieren, Rechtsklick, „Mit Contra prüfen: „…““.
- Kein „Prüfe KI“ in der Bildansicht von X: eine Sekunde warten, Maus über das Bild bewegen. Sonst Rechtsklick aufs Bild,
  „Mit Contra prüfen: Ist dieses Bild KI?“. Dann erscheint der Knopf und zählt schon. Das Bild immer aus dem Feed öffnen.
- Keine Kontext-Zeile: Szene 6 weglassen. Nicht nachstellen.
- Keine Pille oben rechts: Tab neu laden, Fensterbreite prüfen, Alt+Umschalt+C (auf dem Mac ⌥⇧C) drücken. Hilft das nicht,
  Szene 7 weglassen.
- Auf The Sun keine Pille oder kein Ergebnis: Popup, „Diese Seite prüfen“. Es läuft ein Countdown („Noch 15 s · …“), danach
  steht das Ergebnis im Popup.

## 6. Schnitt

**Reihenfolge:** wie im Drehbuch. Erst der Faktencheck, dann die Quellen, die drei Fragen, Scrollen, Details, Kontext,
Contra oben rechts, Prüfe KI, The Sun, Dashboard, Lokal oder Cloud, Schluss.

**Wo schneiden**
- Szene 1 beginnt, wenn die Maus schon fast am Post ist. Das Urteil mindestens 3 Sekunden stehen lassen, erst dann auf die
  Quellen vergrößern.
- Szene 5: vom Aufklappen der Zeile direkt zu den offenen Details schneiden.
- Szene 8: harter Schnitt vom „Ja“-Bild zum gewöhnlichen Foto.
- Szene 9: die Wartezeit nur ehrlich kürzen (siehe oben).

**Wo vergrößern** (im Schnitt, nicht im Browser)
- die Marke unter dem Post (sie ist sehr klein), am besten auf das Zwei- bis Dreifache
- die Pille oben rechts und die Karte darunter
- den Countdown „noch 15 s“ und „Prüfe … 10“
- den Block „Quellen“
- die Kontext-Zeile
- die Beleg-Zeile in der Bild-Karte, beim Wasserzeichen zusätzlich die Bildecke
- Nicht auf „Sicherheit … (noch nicht kalibriert)“ vergrößern.

**Einblendungen:** kurz, weiße Schrift, unten in der Mitte, nie über einem Contra-Element. Die Texte stehen in der Tabelle.
„Techniken, keine Meinungen“ steht genau so im Produkt. „Zählt nur, bewertet nie deinen Feed.“ steht genau so im Popup
(Zahnrad, Block „Gesamt“), nicht im Dashboard. Im Schnitt nicht so tun, als stehe er im Dashboard.
Die Behauptung aus dem Post nicht groß einblenden, damit eine falsche Behauptung nicht weiter verbreitet wird.

**Musik:** ja, leise, ohne Gesang, keine Fanfare. Sie setzt erst nach dem ersten Urteil ein (etwa bei 8 Sekunden). Bis
dahin nur der Klick. Unter dem Sprechertext deutlich leiser.

**Personen:** Name und Profilbild von Privatkonten unkenntlich machen. Bei Anzeigen auf X nicht verweilen.

**Länge:** Ziel 85 bis 90 Sekunden. Wird es länger, in dieser Reihenfolge kürzen: Szene 6 (Kontext), Szene 7 auf 4
Sekunden, Szene 11 auf 4 Sekunden. Kürzer als 75 Sekunden muss es nicht werden.

**Kurzfassung, 15 Sekunden** (aus denselben Aufnahmen, nichts neu drehen)

| Zeit | Bild | Sprechertext |
|---|---|---|
| 0–6 s | Szene 1: Klick auf „Faktencheck“, Countdown, Urteil mit Quellen | „Ein Klick, und die Behauptung ist geprüft. Mit Quellen.“ |
| 6–10 s | Szene 5: Klick auf die Technik, die Stelle leuchtet | „Contra zeigt, wie ein Post dich überzeugen will.“ |
| 10–14 s | Szene 8: „Prüfe … 10, 9, 8“, dann „Ja: KI-erzeugt“ | „Und bei Bildern sagt es nur mit Beleg Ja.“ |
| 14–15 s | Schluss: „Contra“ / „Techniken, keine Meinungen“ | (keiner) |

Für Hochformat: um Post und Karte herum zuschneiden. Die Pille oben rechts fällt dabei meist aus dem Bild.

## 7. Was das Video nicht behaupten darf

| Nicht sagen | Warum nicht | So ist es ehrlich |
|---|---|---|
| „Contra erkennt KI-Bilder.“ | Am Aussehen erkennt Contra die meisten KI-Bilder nicht. Im Test bekamen 42 von 50 KI-Bildern „Am Aussehen nicht zu erkennen“. | „Contra sagt nur mit Beleg Ja.“ |
| „Das Bild ist echt.“ | Diese Antwort gibt es absichtlich nicht. | „Am Aussehen nicht zu erkennen.“ |
| „Contra erkennt Fake News.“ / „Contra sagt dir, was wahr ist.“ | Contra beschreibt Techniken, nicht Wahrheit. Der Faktencheck zeigt, was gefundene Quellen sagen. Findet die Suche nichts, heißt es „Nicht prüfbar“. | „Contra zeigt, was die Quellen sagen.“ |
| „Diese Meinung ist falsch.“ oder ein Urteil über eine Person | Contra bewertet nie eine Meinung und nie eine Person. | „Techniken, keine Meinungen.“ |
| „Zu 85 % sicher.“ | „Sicherheit … (noch nicht kalibriert)“ ist die Einschätzung des Modells, keine gemessene Genauigkeit. | Die Zahl nicht erwähnen. |
| „In 2 Sekunden geprüft.“ | Gemessen an 4 Checks, die Zeit schwankt. | „Ein Klick.“ (ohne Sekunden) |
| „Contra schützt dich.“ | Contra zeigt und zählt. Entscheiden tust du. | „Contra zeigt dir, wie ein Post dich überzeugen will.“ |
| „Contra verändert nichts an der Seite.“ | Contra legt Marken, Textmarker und Rahmen auf die Seite. | „Contra verschiebt nichts und löscht nichts.“ |
| „Nichts verlässt deinen Browser.“ (ohne Zusatz) | Das gilt nur im Lokal-Modus. Im Cloud-Modus liest ein KI-Dienst den Text. | „Standard ist Lokal. Dann verlässt nichts deinen Browser.“ |
| „Contra weiß, worum es in jedem Post geht.“ | Die Kontext-Zeile ist eine Schätzung und kommt nur bei vier Arten von Posts. | „Bei manchen Posts sagt Contra auch, worum es geht.“ |

Bewusst nicht im Video, solange es nicht fertig und ausprobiert ist: der „Inhaltsfilter“ (wird heute gebaut), das
Mithören von Videos und der Wiederholversuch beim Faktencheck (im Code fertig, im Browser noch nicht ausprobiert).
