# Drehplan: Contra-Demo, 90 Sekunden

Stand: 10.12.2026. Grundlage ist das fertige Skript `docs/explainer/content/script.en.json`; es bleibt, wie es ist.
Hier steht, was du heute in welcher Reihenfolge tust. Alles, was im Film zu hören oder zu sehen ist, steht auf Englisch,
wörtlich aus dem Skript. Contras Beschriftungen stehen in Anführungszeichen, so wie Contra sie auf Englisch zeigt.

## 1. In einem Satz

Der Film sagt: Der Feed formt, wie du Dinge siehst, und du siehst nicht, wie; Contra zeigt dir beim Scrollen auf X,
womit ein Post arbeitet, prüft auf Klick eine Behauptung gegen Quellen und ein Bild auf KI, und du entscheidest.

- Titel: „Contra: They analyze you. Now you analyze your feed.“
- Länge: 90 Sekunden, 13 Szenen.
- Der Film ist auf Englisch.

## 2. Problem und Lösung

Deine Frage ist der Kern: „Woran erkenne ich beim Scrollen, wie ein Beitrag meine Wahrnehmung beeinflusst?“ Der Feed
formt, wie du Dinge siehst, und du siehst nicht, wie. Contra zeigt es genau dort, beim Scrollen, und du entscheidest.

| Problem, in deinen Worten | Beleg (Titel aus references.json, Herausgeber wie im Skript) | Was Contra tut | Problem in Szene | Antwort in Szene |
|---|---|---|---|---|
| Ich weiß nicht, was Plattformen mit meinen Daten machen, und widersprechen kann ich kaum. | „FTC Staff Report Finds Large Social Media and Video Streaming Companies Have Engaged in Vast Surveillance of Users (report: A Look Behind the Screens)“, US Federal Trade Commission (FTC), Pressemitteilung vom 19.09.2024 | Du analysierst deinen Feed selbst: deine eigene Auswertung dessen, was Contra in deinem Feed analysiert hat, gespeichert in deinem Browser. Contra holt keine Daten von den Plattformen zurück. | 1 (Tafel), 2 | 1 (Aufnahme), 11 |
| Bei TikTok, Instagram und Facebook hört der Feed nie auf. | „Commission preliminarily finds TikTok's addictive design in breach of the Digital Services Act“ und „Commission preliminarily finds the addictive design of Instagram and Facebook in breach of the Digital Services Act“, European Commission, vorläufig | Contra verschiebt und löscht nichts; es legt unter jedem analysierten Post eine Marke hin und zeigt, womit der Post arbeitet. | 3 | 5 |
| Ich sehe nicht, mit welcher Wortwahl ein Post arbeitet, zum Beispiel mit Wut. | „Engagement, user satisfaction, and the amplification of divisive content on social media“, Milli et al., PNAS Nexus 2025 | Die Marke nennt die stärkste Technik, etwa „Anger framing“, und markiert die Wörter. Ein Klick zeigt mehr, auch „What it does to you“. | 4 | 1, 5, 6 |
| Dieselbe Meldung kommt immer wieder. Stimmt die überhaupt? | „Prior exposure increases perceived accuracy of fake news“, Pennycook, Cannon & Rand, Journal of Experimental Psychology: General, 2018 | Ein Klick auf „Fact-check“ zeigt, was Quellen aus einer Websuche sagen. Das Urteil schreibt die KI. | 7 | 8 |
| Ist dieses Foto von einer KI? | „A Representative Study on Human Detection of Artificially Generated Media Across Countries“, Frank et al., arXiv, December 2023 | „Check for AI“ sagt „Yes: AI-made“ nur mit Beleg, meistens „Cannot tell from looks“, nie „real“. | 9 | 10 |

Warum das passt: Jede Problemszene ist eine Tafel oder ein KI-Clip, und jede Antwort ist eine echte
Bildschirmaufnahme. Der Film verspricht nichts, was nicht im Bild passiert: Contra holt keine Daten von den Plattformen
zurück und verschiebt oder löscht keinen Post. Keine der Studien hat Contra getestet; sie stehen nur beim Problem, nie als Beweis, dass Contra wirkt.

## 3. Was du brauchst

**Zuerst: Contra auf Englisch stellen.** Contra folgt sonst der Sprache deines Browsers, und die ist Deutsch.

- [ ] 1. Klick auf das Contra-Symbol in der Browserleiste. Das Popup öffnet sich.
- [ ] 2. Oben im Popup im Sprachfeld (dort steht bis jetzt „Automatisch (Deutsch)“) „English“ wählen.
- [ ] 3. Den X-Tab neu laden.

Heute im Test-Browser geprüft: Danach kommen Karte, Erklärung und Faktencheck auf Englisch, auch in einem deutschen
Browser. Posts und Zitate bleiben in ihrer eigenen Sprache.

**Comet, Contra, X**

- [ ] Der Entwickler hat die Erweiterung neu gebaut und die Comet-Kopie (Ordner Fedo-Shield-Comet) abgeglichen.
- [ ] `comet://extensions` öffnen, bei Contra auf ↻ klicken. Danach alle X-Tabs neu laden; ein alter Tab zeigt sonst
  „Analysis unavailable“.
- [ ] Das Contra-Symbol ist in der Leiste angeheftet (sonst im Puzzle-Menü anheften).
- [ ] Beim KI-Anbieter ist Guthaben da. Ohne Guthaben scheitert jeder Faktencheck.
- [ ] X: angemeldet, die Anzeigesprache von X auf Englisch (dann heißt der Tab „For you“), englischsprachige Posts.

Wörter in diesem Plan: Die „Marke“ ist die kleine Zeile unter einem Post: ein farbiger Punkt, der Name der stärksten
Technik und „+N“ für die anderen, zum Beispiel „● Anger framing +2“. Die „Pille“ ist der kleine Knopf oben rechts,
„Contra ● n“; sie zeigt immer nur die Zahl. Ein „Hinweiswort“ ist ein Zusatzwort an der Marke, zum Beispiel „Link?“ oder
„Ad?“; dann stehen Zahl und Wort da statt des Namens.

**Einstellungen** (Popup, Zahnrad „Settings“)

| Einstellung | So stellen | Warum |
|---|---|---|
| „Analysis“ | „Cloud“ | Faktencheck und Bildprüfung gehen nur mit Cloud. Nach jedem Neuladen der Erweiterung nachsehen. |
| „Show results“ | „Under each post“ | Die Marke sitzt unter dem Post. |
| „Marks in the post text“ | „Always“ | Die Wörter sind markiert. |
| „Calm mode“ | aus | Sonst zeigt die Marke nur Punkt und Zahl. |
| „Always show the full result line“ | aus | Sonst siehst du die Marke mit dem Namen nicht. |
| „Fact-check claims“ (unter „Features“) | an | für Szene 8 |
| „AI banner on pictures“ (unter „Features“) | an | Sonst erscheint „Check for AI“ auf X nicht. Erscheint im Feed ein KI-Hinweis auf einem Bild, nicht darauf vergrößern: Automatische KI-Schätzungen auf Bildern sind nicht Teil des Films. |
| „Cover posts with a possible scam link (X)“ | aus | Steht ab Werk an; sonst liegt ein Balken über einem Post. |
| „Mass-produced posts (possible AI slop)“ | nicht „Label and cover link pushers“ | wie oben |

**Welcher Modus für welche Szene**

| Szene | Modus | Hinweis |
|---|---|---|
| 1 und 6 | „Cloud“ | eine Aufnahme für beide |
| 5 | „Cloud“ | frisch geladener Feed |
| 8 | „Cloud“ | eigener Tab |
| 10 | „Cloud“ | Bildansicht von X |
| 11 | bleibt „Cloud“ | Dashboard |
| 12 | bleibt „Cloud“ | nur zeigen, nicht klicken |

**Aufnahme und Werkzeuge**

- [ ] Fenster mindestens 1280 px breit, nicht im Vollbild, Browser-Zoom 100 %. Vergrößern (2- bis 3-fach) erst im Schnitt.
- [ ] Mausklicks sichtbar, Mitteilungen aus, nichts Privates im Bild.
- [ ] Unkenntlich machen: Kontonamen und Profilbilder (im Hook auch bei öffentlichen Konten), in Szene 5 Privatkonten,
  im Dashboard @handles, Namen und Posttexte. Nie auf Prozentwerte vergrößern.
- [ ] KI-Video: Runway. Picsart: möglich, sobald verbunden.
- [ ] Stimme: ein Akzent für den ganzen Film; ruhig, bestimmt, gegen das System gerichtet, nie herablassend.
- [ ] Editor: kann Untertitel einbrennen, Bereiche unkenntlich machen und vergrößern.
- [ ] Musik: leiser, gespannter Puls unter Hook-Tafel und Szenen 2 bis 4, harter Stopp zu Beginn von Szene 5, dann ein
  ruhiger, warmer Takt. Keine Fanfare; die Stimme liegt klar darüber.

## 4. Reihenfolge für heute

**Vorher, beim Entwickler (blockierend):** 1) Erweiterung neu bauen, Comet-Kopie abgleichen. 2) Bestätigen, ob die
Version, mit der du drehst, einen Zugang hat, mit dem Contra Bilder an den KI-Dienst schickt (Bild-Schlüssel), und eine
Spracherkennung für den Ton von Videos; was fehlt, fliegt aus der Cloud-Zeile in Szene 12.
3) Einmal im Lokal-Modus mit offenem Netzwerk-Panel scrollen und bestätigen, dass Contra nichts sendet.

**Stand 10.12., nachmittags (im Test-Browser geprüft, nicht auf echtem X):** 1) erledigt: Die Comet-Kopie ist gleich
dem letzten Bau von 10:13. 2) bestätigt: Mit dem eingebauten Zugang antworten Bildprüfung und Spracherkennung des
KI-Dienstes. 3) bestätigt: Im Lokal-Modus hat Contra beim Scrollen und beim Klick auf „Check“ keine einzige Anfrage ins
Netz geschickt; der Faktencheck sagt dort nur, dass er den Cloud-Modus braucht.

| Block | Was | Zeit (grob geschätzt) |
|---|---|---|
| A | Probelauf, dann Bildschirmaufnahmen: 1 und 6, 5, 8, 10, 11, 12 | 2 h 30 min |
| B | KI-Clips 3, 4, 7, 9 in Runway | 1 h |
| C | Texttafeln und Einblendungen; vorher die drei Behördenseiten öffnen und abgleichen | 45 min |
| D | Sprecher: Szene 12 zuerst, Timing prüfen, dann der Rest | 45 min |
| E | Schnitt: Bild, Stimme, Musik, Untertitel, Etiketten, Unschärfe | 2 h |
| F | 15-Sekunden-Fassung | 30 min |
| G | Endkontrolle (Abschnitt 10) | 45 min |
| | **Gesamt** | **etwa 8 h 15 min, ohne Pausen** |

Warum diese Reihenfolge: X mit Login hat mit Contra noch niemand gesehen. Erst die Aufnahmen zeigen, ob eine Szene
bleiben kann. Fällt Szene 8 oder 10 weg, fällt der Clip davor mit weg, und du erzeugst ihn gar nicht erst. Die Stimme
nimmst du erst auf, wenn feststeht, welche Szenen bleiben. Szene 11 braucht echte Einträge vom Drehtag, Szene 12 kommt
ganz zuletzt. Während Runway rechnet, baust du die Tafeln.

## 5. Bildschirmaufnahmen

Für alle Szenen: Im Probelauf andere Posts und Bilder prüfen als im Dreh, sonst kommen gespeicherte Antworten ohne
Countdown. Im Zweifel die Erweiterung direkt vor dem Dreh neu laden. Zeigt Contra auf X mit Login gar nichts, auch nach
Neuladen: anhalten und den Entwickler fragen. Nichts nachbauen und keine andere Seite einsetzen.

### Szene 1 (0-4 s): der Hook

1. Vor dem Dreh: Probelauf in Comet mit deinem eigenen X-Login. X mit Login ist im Test-Browser nicht geprüft.
2. Einstellungen: Contra auf Englisch („Language“: „English“), „Analysis“ auf „Cloud“, „Marks in the post text“ auf
   „Always“, „Cover posts with a possible scam link (X)“ aus, „Mass-produced posts (possible AI slop)“ nicht auf
   „Label and cover link pushers“.
3. Die Anzeigesprache von X selbst auf Englisch stellen.
4. Post wählen: englischsprachig; die oberste Technik ist „Anger framing“, und ihre Wörter sind einzeln wie mit
   Textmarker hinterlegt, nicht nur ein dünner Strich unter dem ganzen Satz; die markierten Wörter sind nach dem Öffnen
   der Details noch im Bild. Sonst rollt der Klick auf die Technik die Seite zu ihnen.
5. Der Post ist ganz zu sehen: nicht gekürzt, nicht zitiert, nicht übersetzt.
6. Die Aufnahme läuft schon, bevor du anfängst.
7. Maus auf die Marke unter dem Post: Die Zeile klappt auf.
8. Klick auf die Marke: Die Details öffnen sich, und der Post blitzt schon einmal mit einem Rahmen auf.
9. Klick auf die oberste Technik: Ihre Wörter werden stärker markiert, und der Post bekommt noch einmal kurz einen
   Rahmen.
10. Für Szene 1 nimmst du nur Schritt 9 (etwa 2,2 s, ab kurz vor dem Klick). Dieselbe Aufnahme liefert Szene 6.
11. Die Tafel davor ist dieselbe Grafik wie in Szene 2.
12. Kontoname und Profilbild im Schnitt unkenntlich machen, auch bei öffentlichen Konten.

Weil es eine Aufnahme ist, gelten gleich die Schritte von Szene 6: Dort hältst du nach dem Öffnen der Details die Maus
still, bis Zitat und „What it does to you“ lesbar sind.

**Am Ende sichtbar:** Die Wörter von „Anger framing“ leuchten kräftig auf, der Post hat etwa 1 s einen Rahmen in der
Farbe der Gruppe dieser Technik. Im Schnitt 2- bis 3-fach vergrößert.

**Wenn es nicht klappt:** Ist die oberste Technik nicht „Anger framing“, gibt es nur eine dünne Linie oder rollen die
Wörter weg, nimm einen anderen Post. Bei „Analysis unavailable“: Tab neu laden, im Popup prüfen, ob „Enabled“ an ist.
Findest du keinen Post mit „Anger framing“ ganz oben: offen, das Skript nennt keinen Ersatz (Abschnitt 11).

### Szene 5 (27-34 s): Marken beim Scrollen

1. Einstellungen wie in Szene 1, Abdeckungen aus.
2. Auf x.com die Startseite „For you“ neu laden, damit frische, noch nicht analysierte Posts kommen.
3. Vorher nicht durch den Feed scrollen. Sonst stehen Ergebnisse aus dem Speicher sofort da und täuschen ein Tempo vor,
   das niemand gemessen hat.
4. Die Aufnahme läuft. Ruhig scrollen, etwa ein Post alle 1,5 s, nichts anklicken.
5. Markierte Posts von mehr als einer politischen Seite zeigen.
6. Im Schnitt nicht so kürzen, dass die Marken sofort zu erscheinen scheinen.
7. Für die Vergrößerung einen Post wählen, dessen Marke einen Namen zeigt, kein Hinweiswort wie „Link?“; diese Marke
   zeigt weiter die Zahl.
8. „Calm mode“ bleibt aus, sonst zeigt jede Marke nur Punkt und Zahl.
9. Im Probelauf prüfen, ob oben rechts die Pille „Contra ● n“ mit Login erscheint, und nur zeigen, was wirklich kommt.
   Die Pille zeigt die Zahl, keinen Namen.
10. Namen und Profilbilder von Privatkonten unkenntlich machen.

**Am Ende sichtbar:** Unter Posts mit Signalen ein farbiger Punkt, der Name der stärksten Technik und „+N“, etwa
„● Anger framing +2“; unter ruhigen Posts ein grauer Punkt ohne Namen; Textmarker auf einzelnen Wörtern;
Wartezustände bleiben im Bild. Einmal 2- bis 3-fach auf eine Marke mit Namen, mit den markierten Wörtern im Bild.

**Wenn es nicht klappt:** Zeigt die Marke eine Zahl statt des Namens, prüf „Calm mode“, oder der Post trägt ein
Hinweiswort; dann nimm einen anderen Post für die Vergrößerung. Bei „Still analyzing“ oder „Taking longer than usual“
ruhig weiterscrollen; das darf im Bild bleiben. Ohne diese Szene zeigt der Film Contra nicht beim Scrollen; was dann
passiert, sagt das Skript nicht: offen.

### Szene 6 (34-41 s): die Details

1. Dieselbe Aufnahme wie Szene 1, hier ganz verwendet.
2. Maus auf die Marke: Die Zeile klappt auf.
3. Klick auf die Marke: Die Details öffnen sich, der Post blitzt einmal mit Rahmen auf.
4. Maus stillhalten, bis das Zitat und „What it does to you“ lesbar sind.
5. Klick auf die oberste Technik („Anger framing“): Ihre Wörter werden stärker markiert, der Rahmen erscheint noch
   einmal.
6. Im Schnitt von der aufgeklappten Zeile direkt zu den offenen Details schneiden.

**Am Ende sichtbar:** die Details mit der Zeile „Persuasion in the wording · techniques found: n“, „Top techniques“,
dem wörtlichen Zitat und „What it does to you“, dann die aufleuchtenden Wörter und der Rahmen. Was die aufgeklappte
Zeile genau zeigt, siehst du erst im Probelauf.

**Wenn es nicht klappt:** Ist das Zitat nicht lesbar, neu aufnehmen und die Maus länger stillhalten. Klappt es gar
nicht, fehlt auch das Bild für Szene 1, denn beide nutzen dieselbe Aufnahme. Das Skript nennt für diesen Fall keinen
Ersatz: offen (Abschnitt 11). Ohne Szene 6 wird der Film 7 s kürzer; Szene 5 wird nicht gestreckt.

### Szene 8 (46-54 s): der Faktencheck

1. Vorher, blockierend: Der Entwickler baut die Erweiterung neu und gleicht die Comet-Kopie ab.
2. „Fact-check claims“ ist an.
3. Ein eigener Tab mit x.com.
4. Der vorher gesuchte Post hat einen konkreten, englischsprachigen Tatsachensatz mit Name, Zahl oder Datum, zu einem
   Thema, über das große Medien berichtet haben, mit einer Wellenlinie darunter.
5. Keinen Post wählen, der nur aus Aufrufen oder vagen Vorwürfen besteht („WAKE UP!“, „They are hiding it from you“,
   „Share before it gets deleted!“). Solche Sätze bietet Contra nicht zum Prüfen an.
6. Vorher, ohne zu prüfen, in den Details unter „Checkable claims“ nachsehen, dass genau dieser Satz an erster Stelle
   steht.
7. Im Probelauf einen anderen Post prüfen. Fertige Checks bleiben 6 Stunden gespeichert und kämen sonst ohne Countdown
   zurück.
8. Der Dreh-Post wurde in den letzten 6 Stunden nicht geprüft (oder du lädst die Erweiterung vorher neu), und der
   letzte Faktencheck ist mindestens 30 s her.
9. Die Aufnahme läuft.
10. Maus auf die Marke: In der Zeile erscheint der Knopf „Fact-check“.
11. Ein Klick auf „Fact-check“.
12. Die Karte zeigt „Searching sources…“ und den Countdown.
13. Das Urteil steht. Mindestens 3 s halten.
14. Maus langsam über den ersten Link unter „Sources“, nicht klicken.
15. Karte nicht schließen, Tab nicht neu laden.
16. Die Wartezeit nur ehrlich kürzen: Die letzte Zahl des Countdowns vor dem Urteil bleibt im Bild.
17. Bei „Not checkable“ oder einer Fehlermeldung mit einem anderen Post neu aufnehmen.
18. Nie auf die Zeile „How sure the AI is: … (a rough estimate)“ vergrößern.

**Am Ende sichtbar:** der Countdown ab „15 s left“, dann das Urteil, das wirklich kommt (etwa „Not supported by
sources“), ein kurzer Grund auf Englisch, „Sources“ mit bis zu drei Links und „Shows what the sources found say, not a
verdict on a person.“ Langsame Vergrößerung auf den Block „Sources“. Die Behauptung selbst nicht groß.

**Wenn es nicht klappt:** Kein Knopf „Fact-check“: Lokal-Modus, keine prüfbare Behauptung, oder „Fact-check claims“
ist aus. Bei „No answer within 15 s.“: „Try again“. Bei einer Meldung über zu viele Prüfungen: etwa eine Minute
warten, dann „Try again“; nie mehrere Checks auf einmal. Fehlermeldung bei jedem Versuch: oft fehlt Guthaben oder Netz. Klappt es mit
keinem Post, fallen Szene 7 und 8 zusammen weg, denn die Frage in Szene 7 braucht die Antwort. Keine Nachbarszene wird
gestreckt; der Film wird 13 s kürzer.

### Szene 10 (59-67 s): die Bildprüfung

1. Vorher: Probelauf in Comet mit deinem eigenen X-Login. Die Bildansicht ist nur auf gespeicherten X-Seiten geprüft.
2. Auf x.com einen Post mit einem gewöhnlichen Nachrichtenfoto suchen (keine Privatperson).
3. „Analysis“ auf „Cloud“.
4. Im Probelauf ein anderes Bild prüfen als im Dreh. Neuladen der Seite reicht nicht: Contra merkt sich bis zu 100
   Antworten, solange die Erweiterung läuft, und liefert sie ohne echten Countdown zurück.
5. Muss es dasselbe Bild sein, vor dem Dreh die Erweiterung neu laden.
6. Die Aufnahme läuft.
7. Klick aufs Bild im Feed: X öffnet seine Bildansicht.
8. Warten, bis oben in der Mitte „Check for AI“ sitzt.
9. Klick: Der Countdown läuft. Die Zahlen so lassen, wie sie kommen, nie beschleunigen oder nachbauen.
10. Die Antwort „Cannot tell from looks“.
11. Klick auf „Details“, Maus stillhalten, bis der Satz mit „42 of 50“ lesbar ist.
12. Kein Einschub mit „Yes: AI-made“.
13. Höchstens 5 Bildprüfungen hintereinander, danach eine Minute Pause.

**Am Ende sichtbar:** „Check for AI“ oben in der Mitte, der Countdown „Checking … n“, die Antwort „Cannot tell from
looks“, dann vergrößert: „That does not mean the picture is real. In our small test, 42 of 50 AI-made pictures got
exactly this answer …“.

**Wenn es nicht klappt:** Erscheint „Check for AI“ nicht: Bild einmal anklicken, kurz warten, „AI banner on pictures“
muss an sein. DEMO.md nennt als zweiten Weg Contras Eintrag im Rechtsklick-Menü des Bildes (erst nach einmaligem
Neuladen der Erweiterung); dann passt du die Bildbeschreibung an das an, was wirklich kommt. Kommt eine andere Antwort,
nimm ein anderes gewöhnliches Nachrichtenfoto. Kam keine Antwort oder liefen zu viele Prüfungen: „Try again“, eine
Minute warten oder die Seite neu laden. Klappt es gar nicht, fallen Szene 9 und 10 zusammen weg; der Film wird 13 s
kürzer.

### Szene 11 (67-74 s): das Dashboard

1. Erst nach den Aufnahmen auf X drehen, damit das Dashboard echte Einträge vom Drehtag hat.
2. Klick auf das Contra-Symbol in der Leiste, im Popup „Open dashboard“.
3. Zeitraum „Today“.
4. Maus langsam über „Analyzed“, „With signals“ und „… of feed“.
5. Klick auf „Anger framing“ unter „Techniques · click to filter posts“ (im Probelauf prüfen, dass die Technik dort
   steht): Die Liste zeigt nur noch diese Posts.
6. Nicht auf „Reset“ klicken.
7. Den Bereich mit den Filter-Schaltern („Content filter“) und die Liste „Advertising you were shown“ aus dem Bild
   halten.
8. Im Schnitt @handles, Namen und Posttexte in der Liste unkenntlich machen.

**Am Ende sichtbar:** der Tab „Analysis dashboard“, „Today“, oben „Analyzed“, „With signals“ mit „… of feed“, „Heavy
use“, darunter „Techniques · click to filter posts“ und die gefilterte, unkenntlich gemachte Liste.

**Wenn es nicht klappt:** Ist das Dashboard leer, fehlen die Aufnahmen auf X. Steht „Anger framing“ nicht unter
„Techniques“, klick die Technik, die wirklich dasteht, und pass die Bildbeschreibung an (das Skript sagt: nur zeigen,
was wirklich erscheint). Klappt es gar nicht, fällt Szene 11 weg und der Film wird 7 s kürzer. Das Skript sagt nicht,
wer die Sekunden bekommt: offen (Abschnitt 11). Szene 12 wird nicht gestreckt.

### Szene 12 (74-82 s): Lokal und Cloud

1. Als letzte Aufnahme des Abends drehen.
2. Klick auf das Contra-Symbol in der Leiste, im Popup das Zahnrad („Settings“), Zeile „Analysis (Cloud = AI service on
   the internet)“.
3. Nur zeigen, nicht klicken: Maus auf „Local“, dann auf „Cloud“.
4. Ein Klick auf „Local“ würde den Modus umstellen.
5. Den Ausschnitt so eng wählen, dass keine Liste mit Posts im Bild ist.

**Am Ende sichtbar:** eng auf die Zeile „Analysis (Cloud = AI service on the internet)“; die Maus zeigt erst auf
„Local“, dann auf „Cloud“. Der Modus bleibt „Cloud“.

**Wenn es nicht klappt:** Aus Versehen geklickt: wieder „Cloud“ einstellen, neu aufnehmen. Hat der Entwickler nicht
bestätigt, dass Lokal nichts sendet, heißt die Stimme laut Skript: „Local is the default: Contra checks with word lists
in your browser.“

## 6. KI-Clips

Diese Prompts sind für Runway geschrieben; Picsart ist möglich, sobald verbunden, mit denselben Prompts.

Für alle Clips: keine echten Personen, keine Logos, keine lesbaren Oberflächen. Erzeugt Runway Text oder ein Logo, neu
erzeugen. Das Etikett steht durchgehend oben links.

### Szene 3 (10-18 s): Bus in der Dämmerung

Mit 10 s erzeugen, auf 8 s kürzen. Etikett: „AI-generated clip · illustration“.

```
Interior of a city bus at dusk, half-dark. Three passengers of different ages sit in a row, seen at a slight angle from behind, each looking down at a smartphone; the screens show only a soft, abstract glow, nothing readable. Their thumbs keep scrolling upward, slowly and steadily, and nobody looks up. Warm orange streetlight streaks slide across the windows and their shoulders. Slow lateral dolly along the row at seat height, one continuous shot. Calm, muted, everyday mood. 10 seconds. No text, no logos, no readable screens.
```

Nicht lesbar: Die Bildschirme leuchten nur weich. Eine Illustration des endlosen Feeds, keine Aussage über diese
Menschen.

### Szene 4 (18-27 s): nachts im Bett

Mit 10 s erzeugen, auf 9 s kürzen. Etikett: „AI-generated clip · illustration, not the study setup“.

```
A young adult lies in bed in a dark bedroom at night, face lit only by the cold blue glow of a smartphone held above them; the screen faces away from the camera. Their thumb keeps scrolling at a steady pace; the face stays still and tired, eyes fixed on the screen, blinking slowly. Faint city light leaks through the curtains. Very slow push-in from a medium close-up to a close-up of the face, one continuous shot. Quiet late-night mood. 10 seconds. No text, no logos, no readable screen.
```

Nicht lesbar: Der Bildschirm zeigt von der Kamera weg. Keine Wut im Gesicht, sonst neu erzeugen: Die Studie hat Wut in
den gezeigten Tweets gemessen, nicht die Stimmung der Menschen.

### Szene 7 (41-46 s): Küchentisch am Morgen

Mit 5 s erzeugen. Etikett: „AI-generated clip · illustration, not the study setup“.

```
A middle-aged parent sits alone at a kitchen table in soft morning daylight, a coffee mug beside them, holding a smartphone. Seen over the shoulder, the screen shows only blurred, abstract chat bubble shapes and a small grey card shape, nothing readable. The parent's thumb hovers over the screen and their eyebrows lift in quiet doubt. Slow camera drift from over-the-shoulder toward a side profile, one continuous shot. Warm, familiar, quietly uneasy mood. 5 seconds. No text, no logos, no readable screen.
```

Nicht lesbar: nur unscharfe Sprechblasen und eine kleine graue Karte.

### Szene 9 (54-59 s): Hörsaal

Mit 10 s erzeugen, auf 5 s kürzen. Etikett: „AI-generated clip · illustration, not the study setup“.

```
A university student sits in a half-full lecture hall, earbuds in, looking at a vertical photo on a smartphone; the screen shows only a soft, blurred image of a sunny beach with a small figure, no interface, nothing readable. The student spreads two fingers to zoom into the photo, leans closer and frowns, then slowly lowers the phone and looks away, unsure. Cool fluorescent light, a projector glow out of focus in the background. Slow push-in from the side with a gentle handheld feel, one continuous shot. Skeptical, doubtful mood. 10 seconds. No text, no logos, no readable screen.
```

Nicht lesbar: nur unscharfe Formen, keine Oberfläche. Ein Foto statt eines Videos, weil die Studie kein Video getestet
hat und Contra nur Bilder prüft.

## 7. Texttafeln

Schwarzer Grund, weiße Schrift, kein Etikett. Untertitel immer wörtlich wie gesprochen. Die Texte in der rechten
Spalte stehen ohne Anführungszeichen, außer wo das Skript sie verlangt.

| Tafel | Wo und wie | Text, wörtlich |
|---|---|---|
| Hook, 0 bis 1,8 s | groß, in Anführungszeichen | “Vast Surveillance of Users” |
| | klein, Quellenzeile | Headline of a press release by the US Federal Trade Commission (FTC), Sep 19, 2024 · staff report on nine large social media and video streaming companies, not an enforcement action |
| | Untertitel | They analyze you. |
| Hook, ab 1,8 s, auf der Aufnahme | oben links klein | Real screen recording · Cloud mode |
| | groß in der Mitte, im Takt der Stimme, zugleich Untertitel | Now you analyze your feed. |
| Szene 2 (4-10 s), dieselbe Grafik | oben klein | Vast Surveillance of Users |
| | groß | User data went into algorithms and AI. |
| | groß | Users had little or no way to opt out. |
| | klein, Quellenzeile | US Federal Trade Commission (FTC), press release of Sep 19, 2024 on the staff report A Look Behind the Screens · nine large social media and video streaming companies · a report, not an enforcement action · findings not attributed to any single company |
| Szene 13 (82-90 s), kein Logo | nacheinander | They analyze you. |
| | | Now you analyze. |
| | groß, gleich groß, bleiben zusammen stehen | You see what a post runs on. You decide. |
| | | Your mind is your own. |
| | Name | Contra |
| | | Techniques, not opinions |
| | Link, groß und lesbar | [insert real link] |
| | klein | Browser extension for X, in your desktop browser · Local by default |

Die FTC-Zeilen stehen nie über dem Post. Blockierend: Prüf am Drehtag auf der FTC-Seite, dass „Vast Surveillance of
Users“ genau so im Titel steht. Sonst fällt das Zitat weg, und die Hook-Tafel zeigt „User data went into algorithms and
AI.“ mit „according to an FTC report“.

**Einblendungen in den übrigen Szenen**, wörtlich aus dem Skript:

| Szene | Einblendung |
|---|---|
| 3 | Oben links durchgehend: “AI-generated clip · illustration”. Faktenzeile unten Mitte, ab dem zweiten Satz: “European Commission, preliminary finding: TikTok and Meta (Instagram, Facebook) did not adequately assess how infinite scroll, autoplay and personalized recommendations could harm physical and mental wellbeing.” Quellenzeile klein: “European Commission, press releases of Feb 6, 2026 (TikTok) and Jul 10, 2026 (Instagram, Facebook) · Digital Services Act · preliminary, not a final decision, no fine named” |
| 4 | Oben links durchgehend: “AI-generated clip · illustration, not the study setup”. Quellenzeile klein unten, solange der Fakt gesprochen wird: “Milli et al., PNAS Nexus 2025 · test with 806 US Twitter users, February 2023 · engagement-ranked feed compared with a chronological feed · self-reported, Twitter only” |
| 5 | Ab dem ersten Bild oben links klein: “Real screen recording · X · Cloud mode”. Die ersten 1,5 s groß in der Mitte, ohne Stimme: “Now you analyze.” Klein neben der vergrößerten Marke: “Strongest technique · +number of others”. Unten: “Contra · desktop browser extension · moves and deletes nothing” |
| 6 | Oben links: “Real screen recording · Cloud mode”. Unten: “Techniques, not opinions”. Klein neben “What it does to you”, solange der Abschnitt im Bild ist: “A general explanation, not a measurement of you”. Klein daneben, solange Prozentwerte im Bild sind: “Percentages are estimates” |
| 7 | Oben links durchgehend: “AI-generated clip · illustration, not the study setup”. Faktenzeile unten: “Fake headlines seen once before seemed more accurate. Even a week later.” Quellenzeile klein: “Pennycook, Cannon & Rand, Journal of Experimental Psychology: General, 2018 · survey experiments with Facebook-style headlines, US context 2016 · says nothing about Contra” |
| 8 | Oben links: “Real screen recording · X · Cloud mode”. Klein unter der Karte, solange sie lädt: “Cloud mode: the claim goes to an AI service that searches the web.” Unten, mindestens 4 s, zwei Zeilen gleich groß: “In-house test on 48 clean test sentences, not on real posts” / “48 of 48 answered, all with the verdict the test expected · 3.8 s on average”. Darunter klein: “English and German, December 2026. Real posts are messier; expect more errors there. Three real checks in the browser: 3.9 to 4.6 s.” |
| 9 | Oben links durchgehend: “AI-generated clip · illustration, not the study setup”. Faktenzeile unten: “A study concluded in 2023: the AI fakes of the time were almost indistinguishable from real ones.” Quellenzeile klein: “Frank et al., arXiv, December 2023 (per arXiv: IEEE S&P 2024) · study with 3,002 people in the US, Germany and China · tested: images, audio, text, no video” |
| 10 | Oben links: “Real screen recording · X · Cloud mode”. Klein beim Klick auf “Check for AI”: “Cloud mode: the picture or its web address goes to an AI service.” Unten klein, mindestens 4 s: “Small in-house test, not an error rate · 120 pictures from Wikimedia Commons, not from a feed · 50 AI pictures: 3 × Yes, 5 × Probably AI, 42 × Cannot tell from looks · 50 real photos (as rated on Commons): 0 flagged · 20 unusual real photos: 1 flagged” |
| 11 | Oben links: “Real screen recording”. Unten: “Analysis dashboard · counts only what Contra analyzed · stored in your browser”. Darunter klein: “Stored: the result, the account and the first ~160 characters of each analyzed post, up to 500. ‘Reset’ deletes the logged analyses and the list of advertising you were shown.” |
| 12 | Oben links: “Real screen recording”. Unten: “Local (default): Contra checks with word lists in the browser and sends nothing.” / “Cloud: what Contra checks goes to an AI service: the text, pictures from the post (as a web address or a reduced copy), and for videos on X and the other feeds the audio and still frames, not on news sites.” / klein, als Angabe zur Funktion: “Fact-check and picture check only work with Cloud.” |

## 8. Sprechertext

| Szene | Sekunden | Englischer Text, wörtlich |
|---|---|---|
| 1 | 0-4 | They analyze you. Now you analyze your feed. |
| 2 | 4-10 | An FTC report says user data went into algorithms and AI. Users could barely say no. |
| 3 | 10-18 | On TikTok, Instagram and Facebook, the feed never ends. The European Commission's preliminary finding: the companies didn't adequately assess the risks. |
| 4 | 18-27 | On Twitter, the engagement-ranked feed showed more anger than the chronological one. Users wanted to see its political tweets a little less. |
| 5 | 27-34 | Under every analyzed post: what it runs on. Contra marks the words. |
| 6 | 34-41 | One click shows more: techniques, words, how they can affect you. Agree or not? Your call. |
| 7 | 41-46 | Same story in the family chat again. Is it even true? |
| 8 | 46-54 | One click shows what sources say. The links come from a web search. The AI writes the verdict. Read for yourself. |
| 9 | 54-59 | And this photo? Is it made by AI? |
| 10 | 59-67 | Contra says “yes” only with evidence. Mostly, the answer is: cannot tell from looks. It never says “real”. |
| 11 | 67-74 | And you get your own analysis: what Contra found in your feed. Stored in your browser. |
| 12 | 74-82 | Local is the default: Contra checks in your browser and sends nothing. With Cloud, what Contra checks goes to an AI service. |
| 13 | 82-90 | They analyze you. Now you analyze. You see what a post runs on. You decide. Your mind is your own. Contra. |

Die deutsche Fassung steht in `docs/explainer/content/script.de.json`.

Beim Sprechen: Szene 5 beginnt mit 1,5 s Stille. An den dichten Stellen (Szenen 3, 4, 8, 12) nicht schneller sprechen.
Wird es länger als 90 s, in dieser Reihenfolge streichen: in Szene 8 „Read for yourself.“, in Szene 7 „even“, in
Szene 6 „Agree or not? Your call.“ Nie streichen: Quellenzeilen, „preliminary“, „On Twitter“ und „a little“ in
Szene 4, „The AI writes the verdict.“, die Sätze über Local und Cloud.

## 9. Schnittplan

| Sekunden | Art | Was man sieht | Quelle im Bild |
|---|---|---|---|
| 0-4 | Tafel, dann Aufnahme | FTC-Zitat, dann wütender Post, Wörter leuchten auf | FTC, Pressemitteilung 19.09.2024 (nur auf der Tafel) |
| 4-10 | Tafel | Schwarze Tafel, zwei große Zeilen zum FTC-Bericht | FTC, 19.09.2024, Bericht, kein Verfahren |
| 10-18 | KI-Clip | Bus in der Dämmerung, drei Leute scrollen ruhig | EU-Kommission, 06.02. und 10.07.2026, vorläufig |
| 18-27 | KI-Clip | Nachts im Bett, müdes Gesicht, Daumen scrollt | Milli et al., PNAS Nexus 2025 |
| 27-34 | Aufnahme | X-Feed scrollen, Marken mit Technik-Namen erscheinen | keine |
| 34-41 | Aufnahme | Details öffnen, Zitat lesen, Klick auf Technik | keine |
| 41-46 | KI-Clip | Elternteil am Küchentisch zweifelt am Familienchat | Pennycook, Cannon & Rand 2018 |
| 46-54 | Aufnahme | Faktencheck: Countdown, Urteil, Quellen-Links | eigener Test, 48 Test-Sätze |
| 54-59 | KI-Clip | Studentin im Hörsaal zoomt zweifelnd ins Foto | Frank et al., arXiv, Dezember 2023 |
| 59-67 | Aufnahme | X-Bildansicht, „Check for AI“, Antwort, Details | eigener Test, 120 Bilder von Wikimedia Commons |
| 67-74 | Aufnahme | Dashboard „Today“, Klick filtert auf „Anger framing“ | keine |
| 74-82 | Aufnahme | Einstellungen, Maus zeigt auf „Local“, dann „Cloud“ | keine |
| 82-90 | Tafel | Schlusssätze, Name, Link, kleine Erklärzeile | keine |

**Die 15-Sekunden-Fassung** (nur Material aus Szene 1, 8 und 13; die Stimme für 4-15 s neu sprechen):

- 0-4 s: Szene 1 unverändert.
- 4-10 s: aus Szene 8: Klick auf „Fact-check“, Countdown ehrlich gekürzt, Urteil und Quellen. Stimme: “One click shows
  what sources say. The AI writes the verdict.” Klein, eine Zeile: “In-house test on 48 clean test sentences, not real
  posts: 48 of 48 answered · 3.8 s on average · real posts are messier”.
- 10-15 s: Endtafel, gleich groß “You see what a post runs on. You decide.” und “Your mind is your own.” / “Contra” /
  Link / klein: “Browser extension for X on desktop · Local (default): sends nothing · Cloud: text, pictures and, for
  videos on X and other feeds, the audio go to an AI service”. Stimme: “You see what a post runs on. Your mind is your
  own.”
- Hochformat: um Tafel, Post und Karte zuschneiden. Etikett, FTC-Quellenzeile und “Browser extension for X on desktop”
  bleiben sichtbar.

## 10. Vor dem Hochladen prüfen

- [ ] Keine Absicht behauptet, weder von Plattformen noch von Autoren (kein „deliberately“, kein „This post wants to
  make you angry“).
- [ ] „They analyze you.“ steht nur auf der FTC-Tafel und der Schlusstafel, nie über einem Post, Logo oder Firmennamen.
- [ ] Etiketten: jeder KI-Clip durchgehend „AI-generated clip · illustration“ (4, 7, 9 mit „not the study setup“),
  jede Aufnahme ab dem ersten Bild „Real screen recording“, auf X dazu „Cloud mode“.
- [ ] Kontonamen und Profilbilder in allen Aufnahmen auf X unkenntlich (im Hook auch bei öffentlichen Konten, in Szene 5
  bei Privatkonten); im Dashboard zusätzlich @handles, Namen und Posttexte in der Liste.
- [ ] Quellenzeilen lesbar und vollständig, „preliminary“ in Stimme und Schrift. Behördenseiten und Studien am Drehtag
  Wort für Wort mit references.json abgeglichen.
- [ ] Zahlen mit Grenze: „In-house test on 48 clean test sentences, not on real posts“ so groß wie „48 of 48
  answered“; die Bildtest-Zeile beginnt mit „Small in-house test, not an error rate“.
- [ ] Nichts beschleunigt oder nachgebaut; die letzte Countdown-Zahl vor dem Urteil ist im Bild.
- [ ] Keine Vergrößerung auf Prozentwerte oder „How sure the AI is: … (a rough estimate)“; die geprüfte Behauptung
  nicht groß.
- [ ] Nicht im Film: The Sun, Inhaltsfilter, Abdeckungen, die EU-Strafe gegen X, die Meta-Analyse in Nature
  Communications, „Take back the power“. In Szene 4 immer „Twitter“, nie „X“.
- [ ] Echter Link in Szene 13, in der Kurzfassung und in der Beschreibung; kein Store, kein Preis. Untertitel
  eingebrannt. Beschreibung wörtlich aus `script.en.json` (production_notes, „Video description, word for word“) mit
  den Quellen-Links aus references.json.

## 11. Offen

- **Download-Link (blockierend):** Das Repo hat keinen Store-Eintrag, nur eine git-clone-Zeile. Ohne echten Link keine
  Veröffentlichung.
- **Picsart:** Was es genau kann, wissen wir nicht. Möglich, sobald verbunden.
- **Cloud-Zeile (Szene 12, Kurzfassung):** Hat der Dreh-Build Bild-Schlüssel und Spracherkennung? Das bestätigt der
  Entwickler.
- **Lokal sendet nichts:** Ohne Bestätigung ändert das Skript nur die Stimme in Szene 12. Die Einblendung „… and sends
  nothing.“ und „Local (default): sends nothing“ in der Kurzfassung sagen dasselbe; was mit ihnen passiert, sagt das
  Skript nicht. Das entscheidest du.
- **X mit Login:** nie mit Contra getestet. Was die aufgeklappte Zeile zeigt (Szene 6), ob die Pille erscheint (Szene
  5) und ob die Bildansicht „Check for AI“ zeigt (Szene 10), zeigt erst der Probelauf.
- **„Anger framing“ als oberste Technik:** Ob du heute so einen Post findest, ist offen. Einen Ersatz nennt das Skript
  nicht.
- **FTC-Zitat:** am Drehtag bestätigen, sonst gilt die Ersatz-Tafel.
- **Szene 13:** Das Skript sagt „no platform name on this card“, die kleine Zeile nennt aber X. Ich habe die Zeile so
  übernommen; du entscheidest.
- **Kürzerer Film:** Fallen Szenen 7 und 8 oder 9 und 10 weg, wird der Film kürzer als 90 s. Ohne Szene 8 fehlt auch
  Material für die Kurzfassung. Fällt Szene 6 weg, fehlt auch das Bild für Szene 1; einen Ersatz nennt das Skript nicht.
  Fällt Szene 11 weg, sagt das Skript nicht, wer die 7 Sekunden bekommt.
- **Musik, Stimme, Editor, Bildformat:** Woher die Musik kommt, wer spricht, welcher Editor und ob der Hauptfilm quer
  oder hoch ist, steht in keiner Datei. Hochformat nennt das Skript nur für die Kurzfassung.
