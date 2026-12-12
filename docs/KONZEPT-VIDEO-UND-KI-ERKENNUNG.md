# Konzept: Video-Posts und KI-Erkennung

Stand: 10.12.2026. Geschrieben für den Gründer, in einfachen Worten. Alles, was hier als „gemessen“ oder „geprüft“
steht, ist in dieser Sitzung gelaufen; alles andere ist als Plan oder als offen markiert.

## Kurzfassung

1. **Der Hauptfall ist Text plus Video.** Der Text ist meist eine Meinung zum Video. Contra zerlegt so einen Post jetzt
   in drei Teile: was im Text steht, was im Video gesagt wird, was im Videobild eingeblendet ist. Nach dem Video steht
   an der kleinen Marke unter dem Post „Mehr erfahren“. Ein Klick öffnet das Ergebnis. Nichts geht von selbst auf,
   nichts liegt über dem Video.
2. **Neu: die Live-Zusammenfassung „Im Video“.** Während das Video läuft, schreibt ein günstiges Modell in kurzen Zeilen
   mit, was gesagt wird, und zu jeder markierten Stelle einen Satz, was die Worte dort tun. Am Ende steht alles zum
   Nachlesen in den Details. Immer beschriftet als von einer KI geschrieben, kann Fehler enthalten, sagt nichts über
   Wahrheit.
3. **Dabei ist ein echter Fehler aufgefallen und behoben:** Sobald Contra zwei Sätze des Videos gehört hatte,
   verschwand eine Technik, die nur im Text stand. Das traf genau den Hauptfall (aufgeladener Text über ruhigem Video).
4. **KI-Erkennung am Aussehen funktioniert mit dem einen KI-Dienst nicht verlässlich.** Das gilt für Bilder (gemessen)
   und für Videos erst recht. Verlässlich ist nur, was jemand angibt oder was sichtbar dasteht: das Label der
   Plattform, eine Angabe im Post, ein Community-Hinweis, die Marke eines KI-Generators im Bild.
5. **Deshalb bleibt die Wortwahl, wie sie ist:** „Ja: KI-erzeugt“ nur mit Beleg, sonst „Wahrscheinlich KI“ oder „Am
   Aussehen nicht zu erkennen“, nie „echt“. Für Videos gibt es weiter keine KI-Prüfung am Aussehen; der Satz „prüft
   Videos auf KI“ bleibt verboten, bis eine Messung ihn trägt.
6. **Gemessen wird ab jetzt mit einem festen Skript** und einer Regel, ab wann eine Zahl gut genug ist, um Texte im
   Produkt zu ändern. Die Zahlen stehen in Abschnitt C.

---

## A. Video-plus-Text-Posts: der Hauptfall

### Was Contra bei so einem Post analysiert

| Teil | Woher | Was Contra damit macht | Modus |
|---|---|---|---|
| Der Text zum Video | der Post selbst | Techniken, Markierungen im Text, prüfbare Behauptungen, Art des Posts (zum Beispiel „Meinung“) | Lokal und Cloud |
| Was im Video gesagt wird | Ton des laufenden Videos, in Stücken von 4 bis 8 Sekunden, oder die Untertitel der Plattform | Sprache wird zu Text; jeder fertige Satz wird einzeln bewertet und bekommt seine Zeit im Video („00:07 Angst-Framing“) | Cloud |
| Was im Videobild steht | Standbilder: das erste nach 1,5 Sekunden, dann alle 5 Sekunden, höchstens 8 pro Video | Eingeblendeter Text (Schlagzeile, Untertitel im Bild) wird gelesen und wie Text bewertet | Cloud |
| Wie Text und Video zusammenhängen | die drei Listen oben | Ein Vergleich der Wortwahl: Steht die Technik nur im Text, nur im Video, in beiden? | Lokal und Cloud |

Grenzen, die schon gelten und bleiben: höchstens 180 Sekunden pro Video, 60 Minuten Videoton pro Tag, stumme Videos
hört Contra nicht, auf Nachrichtenseiten geht von einem Video nichts von selbst hinaus.

### Der Vergleich „Text und Video“

Contra sagt genau eines von fünf Dingen, und zwar nur aus den drei Listen:

| Fall | Was Contra sagt |
|---|---|
| Technik nur im Text | „Die Techniken stehen im Text zum Video. Im Video selbst hat Contra sie nicht gefunden.“ |
| Technik nur im Video | „Die Techniken kommen aus dem Video. Im Text dazu hat Contra keine gefunden.“ |
| dieselbe Technik in beiden | „Text und Video nutzen dieselbe Technik: …“ |
| verschiedene Techniken | „Text und Video nutzen verschiedene Techniken.“ |
| nichts gefunden | „Weder im Text noch im Video starke Signale.“ |

Drei Regeln halten das ehrlich:

- **Nur gehört ist gehört.** Hast du das Video pausiert, weitergescrollt oder ist es länger als 180 Sekunden, hat
  Contra nur einen Teil gehört. Dann heißt es „Im gehörten Teil des Videos hat Contra sie nicht gefunden“, und in der
  Zeile an der Marke steht „Video bis 00:08 gehört“ statt „Ganzes Video analysiert“. (Das war vorher falsch, siehe
  Abschnitt D.)
- **Jede Technik hat einen Ort, oder Contra sagt, dass es ihn nicht kennt.** Jede Technik an der Marke steht im
  Abschnitt unter einem der drei Teile. Kann Contra eine keinem Teil zuordnen, steht dort „1 weitere ohne Zuordnung:
  Contra kann nicht sagen, ob aus dem Text oder dem Video“.
- **Nur die Wortwahl.** Darunter steht immer: „Contra vergleicht nur die Wortwahl. Ob der Text das Video richtig
  wiedergibt, prüft es nicht.“ Warum jemand etwas schreibt, sagt Contra nie. Das passt zum Leitsatz „Techniken, keine
  Meinungen“.

Bewusst **nicht** gebaut: ein Urteil wie „Der Text verdreht das Video“. Das wäre eine neue Behauptung des Produkts, die
ein KI-Modell schätzen müsste und die niemand gemessen hat. Siehe „Deine Entscheidungen“, Frage 3.

### Die Bedienung: „Mehr erfahren“

- **Während das Video läuft:** wie bisher. An der Marke unter dem Post steht das Ohr mit dem Countdown.
- **Wenn das Video gehört ist und Contra etwas gefunden hat:** An der Marke steht „● 4 Mehr erfahren“: Punkt, Anzahl
  der Techniken, zwei Wörter. Das ist die Marke selbst, kein neues Element. „Mehr erfahren“ ersetzt dort den Namen
  der Technik und das Wort „Meinung“. Wichtigeres bleibt stehen: „Link?“, „Werbung“, ein KI-Hinweis.
- **Ein Klick darauf** öffnet die Details, wie bei jedem Post. Oben steht der neue Abschnitt „Video und Text“: der
  Vergleichssatz, dann „Im Text“, „Im Video gesagt“ (mit Zeit und wörtlichem Zitat), „Im Video eingeblendet“. Darunter
  folgen wie gewohnt die Techniken, die prüfbaren Behauptungen und der Faktencheck auf Klick.
- **UX-Regel eingehalten und im Test-Browser nachgemessen:** Nichts öffnet sich von selbst. Nichts liegt über dem
  Video. Der Post bleibt auf den Pixel an seinem Platz, die Seite scrollt nicht, keine Animation läuft.
- **Kein „Mehr erfahren“,** wenn nichts gefunden wurde (dann bleibt „Video gehört“) oder wenn Contra das Video nicht
  hören konnte (stumm, Lokal-Modus, Tageslimit, geschützter Player). Dort bleibt der kurze Grund, den Contra heute
  schon nennt.
- **Ausschalter:** eine Zeile im Code (`VIDEO_LEARN_MORE`), falls dir die Marke so nicht gefällt.

### Die Live-Zusammenfassung „Im Video“ (neu, 10. bis 12.12.)

- **Was du siehst:** In den Details der Abschnitt „Im Video“. Oben ein Satz, worum es im Video geht, soweit gehört.
  Darunter eine Liste nach Zeit: kurze Zeilen („00:03 Der Sprecher sagt, dass er über etwas Wichtiges sprechen will.“)
  und die markierten Stellen mit Zitat und einem Satz, was die Worte tun („Die Worte drängen dazu, das Video sofort zu
  teilen.“).
- **Live und danach:** Solange das Video läuft, stehen nur die neuesten Einträge da. Ist es zu Ende, steht alles in
  einem Kasten mit eigener Bildlaufleiste. Der Abschnitt ersetzt die alte Zeitleiste, weil er jede Stelle enthält.
- **Wer schreibt:** das günstige Textmodell des einen Dienstes, aus den gehörten Sätzen, dem Text zum Video und dem
  eingeblendeten Text. Nur im Cloud-Modus. Höchstens 30 Anfragen pro Video, jede Zeile höchstens 160 Zeichen.
- **Was es nie tut:** eine Aussage als Tatsache hinstellen, über Wahrheit urteilen, eine Absicht unterstellen. Darunter
  steht immer: „Von einer KI aus dem Gehörten geschrieben. Kann Fehler enthalten und sagt nichts darüber, ob es stimmt.“
- **Ruhe bleibt:** Nichts öffnet sich von selbst. Die Marke unter dem Post, die Leiste oben und der Buddy ändern sich
  nicht. Ausschalter: `VIDEO_SUMMARY` (Analyse) und `VIDEO_SUMMARY_UI` (Anzeige).
- **Geprüft im Test-Browser mit dem echten Dienst:** Video mit aufgeladener Sprache, Details offen. Die erste Zeile kam
  nach etwa 8 Sekunden, am Ende standen 5 Zeilen und 5 Begründungen. Der Post blieb an seinem Platz, nichts lag über dem
  Video. 34 Anfragen für den ganzen Lauf, davon 11 an das Chat-Modell (Zusammenfassung und das Lesen von Text im
  Videobild zusammen; ohne Zusammenfassung waren es in einem ähnlichen Lauf 3). Eine dieser Anfragen endete ohne
  Antwort, vermutlich an der Zeitgrenze von 4 Sekunden (nicht bestätigt).
- **Grenze:** Hört die Spracherkennung falsch, schreibt die Zusammenfassung das Falsche weiter. Im Test wurde aus „Hi
  everyone“ der Name „Eva Jone“.

### Der Weg eines Video-Posts durch Contra (ein Beispiel)

Drei Teile mit je einer Aufgabe: der **Seitenleser** (holt Text, Ton und Standbilder), die **Analyse** (bewertet),
die **Anzeige** (Marke, Details).

Beispiel: Ein Post auf X mit dem Text „Unfassbar, was hier passiert. Teilt das, bevor es gelöscht wird!“ und einem
Video, in dem jemand ruhig eine Baustelle erklärt.

1. Der Seitenleser meldet den Post. Die Analyse bewertet den Text: „Zeitdruck“. Die Marke zeigt es.
2. Das Video läuft mit Ton. Der Seitenleser schickt Tonstücke, die Analyse macht Sätze daraus und bewertet jeden.
3. Das Video ist zu Ende. Die Analyse stellt die drei Listen zusammen: im Text „Zeitdruck“, im Video nichts.
4. An der Marke steht „Mehr erfahren“. Ein Klick zeigt: „Die Techniken stehen im Text zum Video. Im Video selbst hat
   Contra sie nicht gefunden.“

Vor der Korrektur verschwand in Schritt 3 der „Zeitdruck“ aus dem Ergebnis, weil er in keinem gesprochenen Satz
vorkam. Jetzt zählen die Sätze des Textes mit.

---

## B. KI-Erkennung bei Bildern und Videos mit nur einem KI-Dienst

Wir haben einen Schlüssel für einen Dienst. Damit kann Contra vier Dinge: Text bewerten, ein Bild ansehen und
beschreiben lassen, Sprache in Text verwandeln, im Netz suchen. Ein Werkzeug, das eigens dafür gebaut und gemessen
ist, KI-Bilder oder KI-Videos zu erkennen, ist nicht dabei.

### Was ehrlich möglich ist

| Signal | Bild | Video | Wie sicher | Stand |
|---|---|---|---|---|
| Label der Plattform („KI-Info“, „Made with AI“) | ja | ja | Tatsache über den Post | gebaut |
| Angabe im Post (Text, Hashtag wie #KI, Alt-Text) | ja | ja | jemand sagt es, mit Zitat | gebaut |
| Community-Hinweis | ja | ja | jemand sagt es, mit Zitat | gebaut |
| Marke eines KI-Generators im Bild („Grok“, „Sora“) | ja, wenn zwei Blicke dieselbe Marke lesen | möglich, wenn sie in mehreren Standbildern steht | sichtbar, aber vom Modell gelesen | Bild: gebaut. Video: Plan, Stufe 1 |
| Herkunftsdaten in der Datei (Content Credentials, C2PA) | nur bei der Originaldatei, also im Popup „Bild auf KI prüfen“ | nein: Contra bekommt vom Feed nur den Stream, nicht die Datei | die Datei sagt es, nicht geprüft | Bild: gebaut |
| Satz im Video („dieses Video ist mit KI gemacht“) | – | möglich: der gesprochene Text liegt schon vor | jemand sagt es, mit Zitat | Plan, Stufe 1 |
| Sichtbare Fehler im Bild (Hände, Schrift, Schatten) | ja, auf Klick | Standbilder ansehen wäre möglich | eine Schätzung, übersieht das meiste | Bild: gebaut und gemessen. Video: nur gemessen, nicht gebaut |
| Gleiches über mehrere Standbilder | – | macht eine Schätzung vorsichtiger: ein Fehler zählt erst, wenn er in zwei Standbildern steht | senkt Fehlalarme, findet nicht mehr | Regel im Messskript |

Zur Marke im Video: OpenAI schrieb zum Start von Sora am 30.09.2025, alle Ausgaben trügen ein sichtbares
Wasserzeichen und alle Sora-Videos C2PA-Daten (Quelle: openai.com/index/launching-sora-responsibly, in dieser Sitzung
gelesen; dieselbe Seite sagt, Sora sei seit dem 26.04.2026 nicht mehr verfügbar). Das zeigt den Weg, nicht mehr: Ein
Wasserzeichen kann abgeschnitten sein, und die C2PA-Daten erreichen Contra im Feed nicht.

### Was nicht geht, und das sagen wir auch

- **Ein verlässliches Urteil am Aussehen.** Bei Bildern übersieht der Blick des Modells die meisten KI-Bilder (Zahlen
  in Abschnitt C). Für Videos gibt es keinen Grund, Besseres zu erwarten: Die Standbilder sind kleiner und stärker
  komprimiert.
- **„Echt“.** Kein Signal oben kann zeigen, dass etwas nicht KI ist. Fehlt ein Label, heißt das nur: Es fehlt ein Label.
- **Die Stimme.** Die Sprach-Erkennung liefert nur den Text. Ob eine Stimme künstlich ist, kann Contra damit nicht sagen.
- **Bewegung.** Contra sieht einzelne Standbilder, keinen Film. Fehler, die erst in der Bewegung auffallen, sieht es nicht.
- **Herkunftsdaten im Feed.** Plattformen liefern Bilder und Videos als eigene Kopien aus. Ob darin noch Herkunftsdaten
  stecken, hat hier niemand geprüft; bei Videos kommt Contra an die Datei gar nicht heran.

### Welche Worte das Produkt benutzen darf

| Lage | Wort im Produkt |
|---|---|
| Plattform-Label, Angabe im Post, Community-Hinweis, Marke von zwei Blicken gelesen | „Ja: KI-erzeugt“, immer mit dem Beleg und wer es sagt |
| ein Blick nennt einen Fehler, oder nur ein Blick liest eine Marke | „Wahrscheinlich KI“, mit dem Hinweis „eine Schätzung“ |
| ein Modell hat geschaut, nichts zählt | „Am Aussehen nicht zu erkennen“ und der Satz, dass das nicht „echt“ heißt |
| niemand hat geschaut | „Nicht geprüft“ mit dem Grund |
| Video, ohne Beleg | heute: nichts. In „Mehr erfahren“ steht ein Satz: Contra hat das Video nicht auf KI geprüft |

Verboten bleiben: „erkennt KI-Bilder“, „erkennt Deepfakes“, „prüft Videos auf KI“, „echt“, jede Prozentzahl als
Trefferquote.

### Der Plan in Stufen

- **Stufe 0, heute:** Bilder auf Klick. Videos: nur Label und Angaben, die schon am Post stehen.
- **Stufe 1, ohne neues Risiko, nach einer kleinen Messung:** Belege aus dem Video selbst lesen. Der eingeblendete Text
  wird schon gelesen; steht dort in mindestens zwei Standbildern die Marke eines KI-Generators oder „KI-generiert“,
  ist das eine Angabe mit Zitat. Dasselbe für einen gesprochenen Satz. Kostet keine zusätzliche Anfrage. Vorher messen,
  wie oft das Modell eine Marke falsch liest (Abschnitt C, Lauf V).
- **Stufe 2, nur wenn die Messung es trägt:** „Prüfe KI“ auf einem Video, auf Klick, mit vier Standbildern. Antwort
  höchstens „Wahrscheinlich KI“ und nur, wenn zwei Standbilder es stützen.
- **Stufe 3, deine Entscheidung:** ein zweiter Dienst, der für KI-Erkennung gebaut ist. Mit dem einen Dienst kommen wir
  am Aussehen nicht weiter; „genauer hinsehen“ hat in der Messung weniger gefunden, nicht mehr.

---

## C. Wie wir das genau testen

### Die Testsätze

- **Herkunft entscheidet, nie das Aussehen.** Ein Bild oder Clip gilt als „KI“ oder „echt“, weil wir wissen, woher es
  kommt, nicht weil es so aussieht oder ein Modell es sagt.
- **Nur mit Lizenz.** Quelle bisher: Wikimedia Commons, jede Zeile mit Quelle und Lizenz. Keine privaten Inhalte, nichts
  aus Feeds abgegriffen. Gespeichert werden nur Adressen und Antworten, keine Bilder.
- **Bilder (vorhanden):** 120 Bilder: 50 KI (aus Commons-Kategorien für je einen Generator), 50 gewöhnliche echte Fotos
  (vor 2022 aufgenommen und hochgeladen), 20 ungewöhnliche echte Fotos (HDR, Bewegungsunschärfe, Nacht).
- **Video-Clips (neu):** Clips von Commons, je vier Standbilder bei etwa 1, 3, 5 und 8 Sekunden, so wie Contra ein
  laufendes Video abtastet. KI = Kategorien für einen benannten Video-Generator, echt = Clips von vor 2022.
- **Was fehlt und der nächste Schritt ist:** Bilder und Clips, wie die Plattform sie ausliefert (kleiner, komprimiert,
  beschnitten), und Clips mit sichtbarer Marke. Sauberste Quelle: eigene Clips. Du hast KI-Clips aus Runway und
  ChatGPT selbst erzeugt und kannst echte mit dem Handy drehen. Herkunft und Rechte sind dann eindeutig. 30 und 30
  reichen für den Anfang.

### Die Kennzahlen

- **Übersehen:** Von den KI-Bildern, wie viele bekamen „Am Aussehen nicht zu erkennen“?
- **Fehlalarm:** Von den echten Bildern, wie viele bekamen „Ja“ oder „Wahrscheinlich“?
- **Immer mit Spanne.** Eine kleine Stichprobe lässt viel offen. Deshalb steht hinter jeder Zahl die Spanne, in der der
  wahre Wert mit 95 % Sicherheit liegt (Wilson-Intervall). Beispiel: 0 von 50 Fehlalarmen heißt „zwischen 0 und etwa
  7 %“, nicht „keine Fehlalarme“.
- **Dazu:** wie lange eine Prüfung dauert und was sie kostet.

### Das Skript

`ai/dev/measure-pictures.ts`, wiederholbar, mit gespeicherten Antworten (ein zweiter Bericht kostet nichts):

| Lauf | Was er misst |
|---|---|
| H | „Prüfe KI“ genau so, wie es ausgeliefert wird: beide Blicke, dieselbe Regel, auf Englisch oder Deutsch |
| V | dasselbe auf den vier Standbildern eines Clips, mit zwei Regeln nebeneinander: „ein Standbild reicht“ und „zwei Standbilder müssen es stützen“ |
| A, B, C, T, P | die älteren Läufe vom 09.12. (einzelne Blicke und Varianten) |

Ohne `--yes` druckt das Skript nur den Plan und die geschätzten Kosten. Mit `--offline` rechnet es aus den
gespeicherten Antworten. Befehle und Dateien: `eval/pictures/README.md`.

### Die Regel: Wann darf sich die Wortwahl ändern?

Der Bericht endet mit einer Zeile: `WORDING: keep` oder `WORDING: may change`. „May change“ gibt es nur, wenn alles
zugleich gilt:

1. mindestens 100 KI-Bilder und 100 echte Bilder im Satz,
2. davon mindestens 30 echte Bilder so, wie die Plattform sie ausliefert,
3. das **untere** Ende der Spanne für „erkannt“ liegt bei 50 % oder höher,
4. das **obere** Ende der Spanne für „Fehlalarm“ liegt bei 5 % oder niedriger.

Auch dann ändert sich nichts von selbst: Du entscheidest, und die Liste der verbotenen Sätze
(`docs/explainer/content/script.en.json`, `must_not_claim`) wird erst danach angepasst. Für Videos gilt dieselbe Regel
auf dem Clip-Satz. Die Schwellen sind mein Vorschlag (siehe „Deine Entscheidungen“, Frage 4).

### Gemessene Ausgangslage

**Bilder: „Prüfe KI“ genau so, wie es ausgeliefert wird (Lauf H, 10.12.2026, 120 Bilder von Wikimedia Commons)**

| | Englisch | Deutsch |
|---|---|---|
| KI-Bilder erkannt („Ja“ oder „Wahrscheinlich“) | 6 von 49 (Spanne 6 % bis 24 %) | 5 von 50 (Spanne 4 % bis 21 %) |
| davon „Ja“ / „Wahrscheinlich“ | 3 / 3 | 2 / 3 |
| KI-Bilder übersehen („Am Aussehen nicht zu erkennen“) | 43 von 49 | 45 von 50 |
| Fehlalarm bei echten Fotos, alle zusammen | 1 von 70 (Spanne 0,3 % bis 8 %) | 3 von 70 (Spanne 1,5 % bis 12 %) |
| davon gewöhnliche Fotos | 0 von 50 (bis 7 %) | 1 von 50 (bis 10,5 %) |
| davon ungewöhnliche Fotos (HDR, Nacht, Unschärfe) | 1 von 20 (bis 24 %) | 2 von 20 (bis 30 %) |
| Dauer je Blick: die Hälfte unter / neun von zehn unter | 1,6 s / 2,9 s | 1,6 s / 2,6 s |
| Aufwand | 238 Anfragen, etwa 0,06 $ | 240 Anfragen, etwa 0,06 $ |

Was das heißt:

- **Contra übersieht rund neun von zehn KI-Bildern am Aussehen.** Das bestätigt die ältere Messung vom 09.12. (dort mit
  Ersatz-Läufen: 8 von 50) nun für die ausgelieferte Prüfung selbst.
- **Fehlalarme sind selten, aber nicht ausgeschlossen.** Bei so wenigen Bildern kann die wahre Rate bis etwa 8 %
  (Englisch) oder 12 % (Deutsch) reichen.
- **Deutsch und Englisch unterscheiden sich nicht messbar.** Die Unterschiede (6 gegen 5, 1 gegen 3) liegen innerhalb
  der Spannen.
- **Die Regel sagt: `WORDING: keep`.** Vier Gründe: zu wenige Bilder (50 KI und 70 echte statt je 100), kein einziges
  Bild so, wie eine Plattform es ausliefert, „erkannt“ liegt weit unter 50 %, und die Fehlalarm-Spanne reicht über 5 %.

**Videos: vier Standbilder pro Clip, dieselbe Prüfung (Lauf V, 10.12.2026, 39 Clips von Wikimedia Commons)**

| | Regel V1: das stärkste Standbild zählt | Regel V2: „Wahrscheinlich“ braucht zwei Standbilder |
|---|---|---|
| KI-Clips erkannt | 6 von 20 (Spanne 15 % bis 52 %) | 2 von 20 (Spanne 3 % bis 30 %) |
| davon „Ja“ (Marke eines Generators) | 1 | 1 |
| Fehlalarm bei echten Clips | 0 von 19 (bis 17 %) | 0 von 19 (bis 17 %) |
| Aufwand | 312 Anfragen in zwei Durchgängen (Wikimedia lieferte beim ersten 25 Standbilder nicht), etwa 0,08 $ | |

Was das heißt:

- **Auch bei Videos übersieht Contra die meisten KI-Clips am Aussehen.** Mit der vorsichtigen Regel V2 sind es 18 von 20.
- **Eine sichtbare Marke ist der einzige harte Beleg, und sie ist selten.** In einem der 20 KI-Clips lasen beide Blicke
  „Veo“ in einem Standbild; in einem zweiten las ein Blick „Sora 2“.
- **Vorsicht bei Logos:** In zwei echten Clips lasen die Modelle Sender-Logos („VOA“, „ITU“) als Marke. Die heutige
  Regel zählt nur Namen von KI-Generatoren, deshalb wurde daraus kein Fehlalarm. Stufe 1 muss bei dieser festen Liste
  bleiben.
- **Ein „Prüfe KI“ für Videos (Stufe 2) trägt die Messung nicht.** 20 Clips pro Gruppe sind zu wenig, und was gefunden
  wird, ist zu wenig.

Grenzen aller Zahlen: Die Bilder und Clips kommen von Wikimedia Commons, nicht von X. Ob etwas „KI“ oder „echt“ ist,
steht dort als Angabe der Hochlader. Bekannte Bilder kann das Modell aus seinem Training kennen. Die Kosten sind aus
Listenpreisen geschätzt, eine Rechnung habe ich nicht gesehen. Befehle und Rohdaten: `eval/pictures/README.md`.

---

## D. Letzte Korrekturen und Verbesserungen an der Analyse

Geordnet danach, was du als Nutzer am ehesten merkst.

### Behoben und in dieser Sitzung geprüft

| Nr. | Was du gemerkt hättest | Was jetzt gilt | Wie geprüft |
|---|---|---|---|
| 1 | Bei einem Post mit aufgeladenem Text und ruhigem Video verschwand die Technik aus dem Text, sobald das Video gehört war. Die Marke zeigte am Ende nur noch eine Nebensache. | Die Sätze des Textes zählen mit, auch nachdem das Video gehört ist. | Test-Browser, echter KI-Dienst, derselbe Post vorher und nachher: „Zeitdruck“ 35 % und gesamt „Niedrig 26 %“ → „Zeitdruck“ 96 % und gesamt „Mittel 70 %“. |
| 2 | „Ganzes Video analysiert“ stand auch da, wenn du das Video nach ein paar Sekunden pausiert hattest. | Dann steht in der Zeile an der Marke „Video bis 00:04 gehört“, oben in der Contra-Leiste „Teil gehört“, und der Vergleichssatz spricht vom „gehörten Teil“. | Test-Browser: Video nach 5 Sekunden pausiert. |
| 3 | Nach einem Video gab es keinen ruhigen Weg zum Ergebnis für Text und Video zusammen. | „● 4 Mehr erfahren“ an der Marke, ein Klick öffnet den Abschnitt „Video und Text“. | Test-Browser: Der Post bleibt auf den Pixel an seinem Platz, nichts liegt über dem Video, die Seite scrollt nicht, keine Animation. |
| 4 | „Prüfe KI“ im Lokal-Modus sagte nur, dass es nicht geht. | Der Satz nennt den Weg: „Bildprüfung braucht den Cloud-Modus. Contra-Popup öffnen, aufs Zahnrad klicken, Analyse auf Cloud stellen.“ | Test-Browser im Lokal-Modus, keine einzige Anfrage ging hinaus. |
| 5 | Hast du mitten in einer Analyse den Modus gewechselt, blieb das Ergebnis des alten Modus stehen. | Der Post wird im neuen Modus neu gefragt, sobald du bei ihm stehen bleibst. | Nur automatische Tests, nicht im Browser gezeigt. |
| 6 | Zwei Behauptungen, die sich nur in Groß- und Kleinschreibung unterscheiden, teilten sich eine gespeicherte Faktencheck-Antwort. | Jede Schreibweise hat ihre eigene Antwort. | Nur automatische Tests. |
| 7 | (Unsichtbar.) Von jedem laufenden Video wurden Standbilder für eine KI-Schätzung gezogen, die abgeschaltet ist. | Das passiert nicht mehr; weniger Rechenarbeit auf deinem Laptop. | Nur automatische Tests. |

Gesamtprüfung nach allen Änderungen, von mir gelaufen: Analyse 625 Tests (621 bestanden, 4 übersprungen), Anzeige 682
(681 bestanden, 1 übersprungen), Verbindungsteil 400 (alle bestanden), dazu `npm run check` grün (Typprüfung,
Ordnergrenzen, 87 Beispielfälle, Build).

### Offen

- **„KI-Analyse geht nicht“: nicht nachgestellt.** Im Test-Browser antwortet „Prüfe KI“ im Cloud-Modus nach rund 4
  Sekunden mit „Am Aussehen nicht zu erkennen“. Drei mögliche Ursachen bleiben: Das Popup stand auf Lokal (dafür gibt
  es jetzt den klaren Satz, Nr. 4). Oder es liegt am echten Bild-Betrachter von X. Oder du hast eine Prüfung auf einem
  **Video** erwartet; die gibt es nicht. Dafür brauche ich deine drei Antworten aus der Testliste unten.
- **Sprache aus Videos auf X: nur im Test-Browser bestätigt.** Auf einer nachgebauten Seite hört Contra alle Sätze, ohne
  Fehler. Auf dem echten, eingeloggten X kann nur du testen.
- **Grenzen des neuen Abschnitts, die ich bewusst gelassen habe:**
  - Die Liste „Im Text“ kann mehr Techniken zeigen als die Zahl an der Marke (im Pausen-Test: Marke 2, Liste 4). Die
    Liste zählt jeden einzelnen klaren Satz, die Marke das vorsichtigere Gesamtergebnis. Dieselbe Eigenheit hat die
    Zeitleiste für gesprochene Sätze schon länger.
  - Hat der Text mehr als sechs Sätze, werden nur die sechs wichtigsten einzeln bewertet.
  - Steht derselbe Satz im Text und im Video, wird er zweimal bezahlt (Bruchteile eines Cents).
  - Die Breite der Marke mit „Mehr erfahren“ ist nur mit Mac-Schrift gemessen (122 von 126 Pixeln), nicht unter
    Windows oder Linux.
- **Aus der Codex-Prüfung vom Vormittag** waren sieben Punkte offen. Zwei sind jetzt behoben (Nr. 5 und 6). Die
  übrigen fünf stehen in `private/nacht/MORGEN.md`; keiner betrifft Video-Posts.
- **Nicht getestet mit diesem Stand:** Firefox, Safari, TikTok, Instagram, Facebook.

---

## Deine Entscheidungen (je Ja oder Nein, mit meiner Empfehlung)

| Nr. | Frage | Meine Empfehlung | Was die andere Antwort kostet |
|---|---|---|---|
| 1 | Darf „Mehr erfahren“ an der Marke den Namen der Technik und das Wort „Meinung“ ersetzen, sobald ein Video gehört ist? | **Ja.** Es ist ein Hinweis mehr an derselben Stelle, kein neues Element. | Bei Nein stelle ich eine Zeile im Code um; der Abschnitt „Video und Text“ bleibt in den Details, nur ohne Hinweis an der Marke. |
| 2 | Soll dieser Stand ins Repo (Commit), nachdem du auf dem echten X getestet hast? | **Ja, nach deinem Test.** Bis dahin liegt alles nur lokal, gesichert als Archiv. | Ohne Commit sehen die anderen den Stand nicht, und ein Fehlgriff auf dem Laptop träfe mehr Arbeit. |
| 3 | Soll Contra beurteilen, ob der Text das Video „richtig wiedergibt“? | **Nein, jetzt nicht.** Das wäre eine neue Behauptung des Produkts, die niemand gemessen hat. Erst einen Testsatz bauen und messen. | Bei Ja riskierst du falsche Vorwürfe gegen einzelne Posts, genau das, was „Techniken, keine Meinungen“ vermeiden soll. |
| 4 | Gilt die Regel für eine neue Wortwahl so: mindestens 100 KI- und 100 echte Bilder, davon 30 echte von der Plattform, „erkannt“ sicher über 50 %, „Fehlalarm“ sicher unter 5 %? | **Ja.** Streng genug, dass eine Zufallszahl nie einen Satz im Produkt ändert. | Lockerere Schwellen erlauben früher ein stärkeres Wort, aber auf dünner Grundlage. |
| 5 | Soll Contra Belege aus dem Video selbst lesen (eingeblendete Marke eines KI-Generators in zwei Standbildern, oder ein gesprochener Satz wie „mit KI gemacht“) und dann „Ja: KI-erzeugt, laut Einblendung“ sagen? | **Ja, aber eng.** Die Messung zeigt: selten (1 von 20 KI-Clips mit einer Marke, die beide Blicke lasen), aber ein harter Beleg mit Zitat. Nur feste Generator-Namen zählen, nie Sender-Logos (die Modelle lasen „VOA“ als Marke). | Bei Nein bleibt bei Videos nur das Label der Plattform und die Angabe im Post. |
| 6 | Soll ich einen zweiten Dienst, der für KI-Erkennung gebaut ist, **als reine Messung** gegen dieselben Testsätze laufen lassen (kein Einbau)? | **Ja, solltest du.** Die Zahlen zeigen: Mit dem einen Dienst kommen wir am Aussehen nicht weiter. Ohne Vergleich wissen wir nicht, ob es überhaupt besser geht. | Kostet einen weiteren Schlüssel und etwas Geld. Bei Nein bleibt die KI-Prüfung am Aussehen dauerhaft schwach. |
| 7 | Lieferst du eigene Test-Clips: 30 KI-Clips (Runway, ChatGPT) und 30 echte vom Handy? | **Ja, kannst du, musst du aber nicht sofort.** Eindeutige Herkunft, eindeutige Rechte, und sie sehen aus wie echte Feed-Videos. | Ohne sie messen wir weiter nur an Commons-Clips, die anders aussehen als das, was Nutzer sehen. |
| 8 | Darf ich dem Team die zwei neuen, freiwilligen Felder im gemeinsamen Vertrag melden (`videoPost` am Ergebnis)? | **Ja.** Nichts Bestehendes ändert sich, alte Ergebnisse funktionieren weiter. | Die Team-Regel verlangt, dass Vertragsänderungen abgesprochen sind; ungemeldet wäre es ein Regelbruch. |

---

## Dein Test auf dem echten X (nur du kannst das, etwa 10 Minuten)

Vorher: `comet://extensions` öffnen und bei Contra auf „Neu laden“ klicken. Im Contra-Popup aufs Zahnrad, Analyse
auf **Cloud**.

1. **Video-Post mit Ton bis zum Ende ansehen** (ein Post mit Text und einem Video von höchstens einer Minute).
   Erwartet: Während des Videos steht an der Marke unter dem Post das Ohr mit einem Countdown. Danach, wenn Contra
   etwas gefunden hat: „● Zahl Mehr erfahren“. Sonst „Video gehört“.
2. **Auf „Mehr erfahren“ klicken.** Erwartet: Die Details öffnen sich, oben der Abschnitt „Video und Text“ mit einem
   Vergleichssatz und den Gruppen „Im Text“ / „Im Video gesagt“. Der Post springt nicht, nichts liegt über dem Video.
3. **Ein anderes Video nach etwa 5 Sekunden pausieren.** Erwartet: „Video bis 00:0x gehört“, nicht „Ganzes Video
   analysiert“.
4. **Einen Foto-Post öffnen und „Prüfe KI“ klicken.** Erwartet: innerhalb von 10 Sekunden eine Antwort („Am Aussehen
   nicht zu erkennen“, „Wahrscheinlich KI“ oder „Ja: KI-erzeugt“ mit Beleg).
5. **Im Popup auf Lokal stellen und „Prüfe KI“ noch einmal klicken.** Erwartet: der Satz „Bildprüfung braucht den
   Cloud-Modus. Contra-Popup öffnen, aufs Zahnrad klicken, Analyse auf Cloud stellen.“ Danach wieder auf Cloud stellen.

Wenn etwas anders ist: Schreib mir die Nummer des Schritts und was auf dem Bildschirm stand, am besten mit
Bildschirmfoto.

Zu deiner Meldung „KI-Analyse geht nicht“ brauche ich drei Antworten:

- Stand das Popup auf Lokal oder Cloud?
- War es ein Bild oder ein Video?
- Welcher Text stand da, oder kam gar nichts?
