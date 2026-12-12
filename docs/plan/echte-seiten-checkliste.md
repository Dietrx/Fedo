# Checkliste: Contra auf den echten Seiten testen

Ziel: einmal sehen, was Contra (früher Fedo Shield) auf X und The Sun wirklich tut. Das sind die beiden Seiten der Demo.
Danach, wenn du magst, Instagram, TikTok und Facebook. Dauer: etwa 10 Minuten pro Seite.

Du musst nichts reparieren. Du schaust nur, kreuzt an und schickst mir, was du gesehen hast.

Stand 09.12.2026. Von mir im Test-Browser gesehen: X **ohne** Login und The Sun (Startseite und ein Artikel).
Nicht gesehen: X **mit** Login, dein eigenes Comet-Profil, Instagram, TikTok, Facebook.

## Contra in Comet laden

1. In Comet in die Adresszeile `comet://extensions` tippen und Enter drücken (geht das nicht: `chrome://extensions`).
2. Oben rechts den Schalter **Entwicklermodus** einschalten.
3. Ist die Erweiterung schon da: bei ihr auf den runden Pfeil **Neu laden** klicken. Sonst auf **Entpackte Erweiterung
   laden** klicken und den Ordner **Fedo-Shield-Comet** auswählen. Er liegt direkt in deinem Benutzerordner
   (im Finder: `Cmd + Shift + H`). Der Ordner heißt noch wie früher, darin steckt Contra.
4. **Jeden offenen Tab von X und The Sun neu laden.** Das musst du: In einem alten Tab hängen noch Reste der
   alten Version im Post und quetschen ihn weiter zusammen.
5. Oben rechts auf das Puzzle-Symbol klicken und Contra anpinnen.

Der Ordner **Fedo-Shield-Comet** enthält deinen Key. Nicht weitergeben, nicht in eine Cloud legen.

## Bevor du anfängst

Klick auf das Contra-Symbol oben im Browser. Vorn stehen die Aktionen, die Einstellungen liegen hinter dem Zahnrad.

- [ ] Der Schalter oben rechts ist an.
- [ ] Zahnrad → Analyse steht auf **Cloud**. (Nur dann hört Contra Videos mit und schaut Bilder an.)
- [ ] Zahnrad → „Ergebnisse zeigen" steht auf **Unter dem Post**.
- [ ] Zahnrad → „Markierungen im Text" steht auf **Immer**.

Zwei Dinge solltest du vorher wissen:

- Im Cloud-Modus gehen Texte, verkleinerte Bilder und der Ton der Posts, die du ansiehst, an OpenAI. Das gilt auch
  für Privates in deinem angemeldeten Feed. Auf The Sun passiert das **ohne Klick**, sobald die Seite offen ist.
  Wenn du das nicht willst: Zahnrad → „Nachrichtenseiten, automatisch" ausschalten oder mit einem Zweit-Konto testen.
- Es kostet Geld auf deinem Key, bei diesem Test insgesamt wenige Cent.
- Beim Mithören von Videos gibt es eine Grenze: höchstens 60 Minuten Ton am Tag (und 3 Minuten pro Video). Danach
  schickt Contra bis zum nächsten Tag keinen Ton mehr los. Wie viel heute schon verbraucht ist, steht im Popup
  hinter dem Zahnrad.

Das Protokoll öffnen (nur nötig, wenn etwas nicht klappt): `Cmd + Option + J`, ins Feld „Filter" das Wort `fedo`
schreiben und bei den Stufen zusätzlich **Ausführlich / Verbose** anhaken. Das Protokoll heißt intern noch „fedo".

## X (eingeloggt): sechs Dinge ansehen

**1. Der Post sieht aus wie immer.** Das ist der wichtigste Punkt.
Erwartet: Text und Bilder sind so breit wie ohne Contra. Nichts steht neben dem Post. Am unteren Rand des Posts
sitzt eine kleine Marke, zum Beispiel „✓ Keine starken Signale · Details".
Wenn doch etwas verrutscht: Bildschirmfoto machen, das ist dann ein Fehler.

**2. Die Marke.** Klick auf „Details".
Erwartet: Eine Karte klappt über dem nächsten Post auf und erklärt, welche Technik gefunden wurde und was sie mit
dir macht. `Esc` schließt sie. Der Klick öffnet **nicht** den Post.

**3. Markierungen im Text.** Such einen lauten Post (Politik, Empörung, Werbung).
Erwartet: Einzelne Wörter sind wie mit Textmarker hinterlegt (aufgeladene Wortwahl), eine Wellenlinie steht unter
einer Behauptung, die man prüfen kann, eine gepunktete Linie unter Werbesprache. Fährst du mit der Maus darauf,
erscheint ein kurzer Hinweis. Ruhige Posts haben keine Markierung, das ist richtig so.

**4. Faktencheck.** Bei einem Post mit einer Behauptung steht in der Marke „Faktencheck".
Erwartet: Ein Klick startet die Suche, nach einigen Sekunden steht ein Ergebnis mit Quellen da.

**5. Ein Video, in dem jemand spricht.** Erst stumm ansehen, dann den Ton einschalten.
Erwartet: Solange es stumm ist, sagt Contra, dass es den Ton braucht. Mit Ton hört es mit und bewertet danach
das Gesagte. Das war in deinem letzten Test kaputt und ist seitdem nur in Tests geprüft, nicht auf dem echten X.

**6. Massenware, Betrugslinks, KI-Bilder.** Das siehst du nur, wenn so ein Post vorbeikommt.
Erwartet: Ein Post nach Schema F bekommt das Etikett „Massenware-Muster". Ein Post mit möglichem Betrugslink ist
verdeckt, mit „Anzeigen" zum Aufdecken. Ein Bild, das die Plattform oder der Post selbst als KI ausweist, trägt
eine kleine Plakette. Eine Prozentzahl darf bei KI-Bildern nie stehen.
Wenn Contra einen ganz normalen Post verdeckt: Bildschirmfoto, das will ich wissen.

## The Sun: drei Dinge ansehen

Erst den Cookie-Dialog der Seite beantworten, wie du es sonst tust. Solange er offen ist, zeigt Contra nichts an.

**1. Startseite `thesun.co.uk`.** Scroll durch die Kacheln.
Erwartet: Die Kacheln sind so groß wie ohne Contra. An Kacheln mit Signal sitzt unten eine Marke.

**2. Ein Artikel.**
Erwartet: Oben am Artikel sitzt eine Marke, im Text sind einzelne Stellen markiert. Bei längeren Artikeln kann
die Zeile „Einseitige Darstellung · eine Schätzung" stehen.

**3. Etwas selbst prüfen.** Contra-Symbol → „Link oder Satz prüfen" und „Bild auf KI prüfen".
Erwartet: Es öffnet sich eine eigene Seite. Dort kannst du einen Satz oder Link eingeben oder ein Bild hineinziehen.

## Ergebnis eintragen

Schreib „ja", „nein" oder „nicht probiert", und bei „nein" kurz, was stattdessen passiert ist.

| | X | The Sun |
|---|---|---|
| Seite sieht aus wie ohne Contra | | |
| Marke am Post / an der Kachel sichtbar | | |
| „Details" erklärt, was gefunden wurde | | |
| Markierungen im Text sitzen auf den richtigen Wörtern | | |
| Faktencheck liefert ein Ergebnis | | |
| Video mit Ton wird mitgehört | | (nicht nötig) |
| Kein normaler Post verdeckt | | |
| Popup: Aktionen vorn, Einstellungen hinter dem Zahnrad | | |

## Was du mir schickst

- Die ausgefüllte Tabelle.
- Ein Bildschirmfoto von allem, was verrutscht, falsch markiert oder zu Unrecht verdeckt ist.
- Wenn etwas gar nicht geht: die Zeilen aus dem Protokoll, in denen `fedo` steht.

Was du mir **nicht** schicken darfst: den Ordner `dist`, den Ordner `Fedo-Shield-Comet`, die Datei `.env` oder
deinen Key. Auf Bildschirmfotos aus deinem Feed kannst du Namen und Privates vorher abschneiden.

## Was noch nicht verlässlich ist

- **KI-Bilder auf Schätzbasis:** Die Plakette „KI?" ist ausgeschaltet, bis gemessen ist, wie oft sie echte Fotos
  trifft. Du kannst sie unter Zahnrad → „KI?-Plakette auf Bildern (experimentell)" selbst einschalten.
- **Verdeckte Posts:** Wie oft Contra einen harmlosen Post verdeckt, ist noch nicht gemessen.
- **Andere Seiten:** Auf Instagram, TikTok und Facebook wird im Moment nichts verdeckt, nur gekennzeichnet.

## Wenn etwas ganz anders aussieht

- Contra zeigt gar nichts: Seite neu laden. Hilft das nicht, im Popup prüfen, ob der Schalter an ist.
- Beim Video passiert nichts: Ist der Ton am Video an? Stumme Videos hört Contra nicht mit.
- Am Video steht „Tageslimit für Sprache in Videos erreicht": Die 60 Minuten für heute sind verbraucht. Ab morgen
  hört Contra wieder mit. Was vorher gehört wurde, bleibt stehen. War der Tab über Nacht offen: Seite neu laden,
  sonst hört Contra ein Video, das gestern bis zum Ende lief, nicht noch einmal mit.
- Auf der Seite steht ein Hinweis wie „Anmelden" oder ein Rätsel zum Lösen: dort abbrechen und es mir sagen.
