# Was Contra kann und welches Problem es löst

Wer durch einen persönlichen Feed scrollt, entscheidet in Sekunden, was Aufmerksamkeit verdient, glaubwürdig wirkt oder
geteilt wird: Eine Behauptung wirkt plausibel, weil sie oft auftaucht, ein Video echt, weil es persönlich wirkt, und eine
Schlagzeile zieht mit Angst, Eile oder Empörung den Klick. Die gemeinsame Frage dahinter lautet: „Woran erkenne ich beim
Scrollen, wie ein Beitrag meine Wahrnehmung beeinflusst?“ Contra zeigt dir nach wenigen Sekunden und ohne Klick unter
jedem Post die stärkste Überzeugungstechnik, etwa „● Sündenbock +3“, und markiert im Text die Wörter, die sie tragen.

Zuerst gedacht für Leute, die X regelmäßig in Chrome nutzen.

Stand: 10.12.2026, 7:15 Uhr. Contra (früher Fedo Shield) ist eine Erweiterung für Browser wie Comet, Chrome, Edge oder
Brave. Mit dem Stand von heute lief sie nur in einem Test-Browser (Chromium); diese Browser sind nicht einzeln getestet.
Sie zeigt dir beim Scrollen, wie ein Post dich überzeugen will, prüft Behauptungen gegen Quellen aus dem Netz, gibt Kontext
und zählt, was dein Feed dir zeigt. Sie spricht Deutsch oder Englisch, je nach Sprache deines Browsers. Der Leitsatz steht
auch im Produkt: „Techniken, keine Meinungen“.

Contra bleibt ruhig: Es verschiebt keinen Post und löscht nichts. Marken, Karten und Leisten liegen in einer eigenen Ebene
über der Seite. Im Post selbst setzt Contra nur unsichtbare Merker (`data-fedo-*`). Sichtbar sind im Post nur die
Markierungen im Text und ein farbiger Rahmen, der etwa eine Sekunde aufblitzt, wenn du die Details öffnest oder auf eine
Technik klickst. Auf X deckt es von sich aus zwei Arten von Posts mit
einer Leiste ab: Posts mit möglichem Betrugslink und Massenware mit Link-Köder. Dazu kommen Posts, die zu deinem eigenen
Inhaltsfilter passen, aber nur, wenn du ihn einschaltest. Ein Klick auf „Anzeigen“ zeigt den Post. Auf Nachrichtenseiten
erscheint „Prüfe KI“ von selbst auf einem großen Bild, wenn die Maus dort ruht. Namen und Texte von Contra in
Anführungszeichen stehen genau so auf dem Bildschirm, wenn Contra auf Deutsch eingestellt ist. Die Sätze unter „Das
Problem“ und die Frage oben sind dagegen in deinen eigenen Worten geschrieben.

**Was „Stand“ heißt:**
- **gemessen:** an einer festen Stichprobe gezählt. Zahl und Stichprobe stehen jeweils dabei.
- **im Test-Browser geprüft:** Der Entwickler hat es in einem echten Browser (Chromium) laufen sehen, auf Testseiten
  ohne Internet, die X oder eine Nachrichtenseite nachbauen.
- **in automatischen Tests geprüft:** Tests im Code laufen grün. Im Browser hat es mit dem Stand von heute niemand
  angesehen.
- **gebaut, aber aus:** Der Code ist fertig und getestet, aber abgeschaltet.
- **nicht auf dem echten X getestet:** Das gilt für alles in dieser Liste. Das echte X mit Login und die echte Seite von
  The Sun lassen den Test-Browser nicht hinein. Auch Firefox und Safari sind mit dem Stand von heute nicht getestet.

Die automatischen Tests liefen am Vormittag des 10.12. grün: 1.915 bestanden, 5 übersprungen (sie gelten nur, wenn ein
Ausschalter im Code anders steht), dazu 86 von 86 Regressionsfällen.

**Die zwei Modi:** „Lokal“ prüft mit Wortlisten direkt im Browser, nichts geht hinaus. „Cloud“ schickt den Text an einen
KI-Dienst. Faktencheck, Bildprüfung, Kontext und Video gehen nur mit „Cloud“. Standard ist „Lokal“.

---

## Säule 1: Live-Analyse beim Scrollen

### „Unter jedem Post“: Punkt, Name und „Details“

- **Das Problem:** Manche Posts machen mich wütend oder ängstlich, und ich merke erst hinterher, warum.
- **Was Contra tut:** Unter jedem Post steht eine kleine Marke: ein farbiger Punkt, der Name der stärksten
  Überzeugungstechnik und wie viele weitere Contra gefunden hat, zum Beispiel „● Sündenbock +3“. Weitere Techniken sind
  etwa „Angst-Framing“ (macht Angst, um zu überzeugen), „Wir gegen die“ oder „Zeitdruck“. Ruhige Posts bekommen einen
  grauen Punkt ohne Wort. Steht an der Marke ein Hinweis, etwa „Link?“ bei einem verdächtigen Link oder „Werbung“, bleibt
  es bei Punkt, Zahl und diesem Wort. Im Ruhemodus steht nur die Zahl. Zeigst du auf die Marke, klappt eine Zeile auf.
  Drückst du darauf, öffnen sich die „Details“: die Stufe, darunter zum Beispiel „Druck in der Wortwahl · Techniken
  gefunden: 4“, Prozentwerte, das wörtliche Zitat aus dem Post und „Was das mit dir macht“.
- **Wo:** X. (Contra läuft auch auf TikTok und Reddit, Facebook und Instagram nur mit Schalter. Das ist hier nicht bewertet.)
- **Modus:** Lokal (Wortlisten, sofort) und Cloud (ein KI-Dienst liest den Text, das dauert ein paar Sekunden).
- **Stand:** im Test-Browser geprüft, heute auch mit dem Namen an der Marke. Nicht auf dem echten X getestet. Vorher
  stand an der Marke nur die Zahl, etwa „● 4“; ein Schalter im Code (`REST_NAMES_TECHNIQUE`) stellt das zurück.
- **Grenze:** Contra beschreibt, wie ein Text überzeugen will, nicht ob er stimmt, und die Prozentwerte sind
  Einschätzungen, die danebenliegen können. Ein langer Name endet mit „…“. Die Marke ist breiter geworden, also hat die
  aufgeklappte Zeile daneben weniger Platz. Wie sich das auf X anfühlt, ist nicht gemessen.

### „Markierungen im Text“

- **Das Problem:** Ich sehe nicht, welche Wörter in einem Post die Stimmung machen.
- **Was Contra tut:** Contra legt einen Textmarker auf aufgeladene Wörter, eine Wellenlinie unter eine Behauptung, die
  sich prüfen lässt, und eine gepunktete Linie unter Werbung oder Köder. Klickst du in den Details auf eine Technik, werden
  ihre Wörter stärker markiert, und der Post bekommt für etwa eine Sekunde einen Rahmen in ihrer Farbe.
- **Wo:** X und Nachrichtenseiten.
- **Modus:** Lokal und Cloud.
- **Stand:** im Test-Browser geprüft (heute). Nicht auf dem echten X getestet.
- **Grenze:** „Markierungen zeigen Formulierungen, nicht ob etwas stimmt.“ (So steht es auch im Produkt.)

### „Contra oben rechts“

- **Das Problem:** Ich will das Ergebnis sehen, ohne unter jeden Post zu zeigen.
- **Was Contra tut:** Oben rechts sitzt eine kleine Pille, zum Beispiel „Contra ● 5 ˅“, die den Post zeigt, der gerade am
  meisten zu sehen ist. Sie zeigt die Zahl, nicht den Namen der Technik. Ein Druck darauf (oder Alt+Umschalt+C) heftet
  darunter eine Karte an, die beim Scrollen von Post zu Post mitgeht; das × schließt sie. Beim ersten Anheften erklärt
  ein kurzer Hinweis die Karte, „Verstanden“ schließt ihn für immer. Die Karte startet zugeklappt mit einer Zeile (Stufe,
  stärkste Techniken). Der Pfeil klappt sie auf, und Contra merkt sich deine Wahl.
- **Wo:** X; auf Nachrichtenartikeln zeigt die Pille „Contra Seite ● n“.
- **Modus:** Lokal und Cloud.
- **Stand:** im Test-Browser geprüft (heute: Pille und angeheftete Karte). Nicht auf dem echten X getestet.
- **Grenze:** Ob die Pille auf X mit Login frei vom Suchfeld steht, ist offen. In sehr schmalen Fenstern, im
  Vollbild und unter offenen Dialogen blendet sie sich aus.

---

## Säule 2: Faktencheck

### „Faktencheck“

- **Das Problem:** Da steht eine Zahl, und ich weiß nicht, ob sie stimmt.
- **Was Contra tut:** Ein Klick sucht im Netz nach Quellen zu einer prüfbaren Behauptung, und die Karte zählt dabei
  „noch 15 s“ herunter. Nach etwa 4 Sekunden steht da ein Urteil („Von Quellen gestützt“, „Von Quellen nicht gestützt“,
  „Umstritten“ oder „Nicht prüfbar“), ein kurzer Grund in deiner Sprache, eine Zeile wie „So sicher ist sich die KI:
  99 % (grobe Schätzung)“ und bis zu drei Quellen. Die Links kommen nur aus den Quellenangaben, die der Suchdienst selbst
  an die Antwort hängt, nie aus Text, den die KI schreibt. Ohne Quelle heißt das Urteil immer „Nicht prüfbar“. Titel der
  Quellen räumt Contra auf: Ein Datum am Anfang fällt weg, ein abgeschnittener letzter Buchstabe wird zu „…“.
- **So kommt die Prüfung ins Netz:** Contra fragt zuerst das gewöhnliche Textmodell des KI-Dienstes und lässt es selbst
  im Netz suchen (`Responses API` mit dem Werkzeug `web_search`). Dieser Weg passt viel öfter in das Limit des Anbieters
  pro Minute. Nur wenn er scheitert, kein Urteil oder keine Quelle liefert, antwortet wie früher das eigene Suchmodell,
  in derselben Frist. Höchstens zwei Prüfungen laufen gleichzeitig, jede endet nach spätestens 14 Sekunden. Lehnt das
  Limit eine Prüfung ab, wartet Contra so lange, wie der Anbieter sagt, und versucht es erneut. Bleibt es dabei, steht da
  „Zu viele Prüfungen in kurzer Zeit.“ Ein Schalter im Code (`OPENAI_RESPONSES_SEARCH`) schaltet den neuen Weg ab.
- **Wo:** Bei einem Post auf X steht in der aufgeklappten Zeile unter dem Post der Knopf „Faktencheck“. Er prüft die
  wichtigste Behauptung. In den Details stehen unter „Prüfbare Behauptungen“ bis zu drei Sätze, jeder mit „Prüfen“. Bei
  einem Artikel mit „Contra Seite“ oben rechts drückst du auf diese Pille, klappst die Karte mit dem Pfeil auf und drückst
  unter „Prüfbare Behauptungen“ auf „Prüfen“. Einen markierten Satz prüfst du auch per Rechtsklick (siehe unten).
- **Modus:** Cloud. Im Lokal-Modus nennt die Karte den genauen Weg: „Contra-Popup öffnen, aufs Zahnrad klicken, Analyse
  auf Cloud stellen.“
- **Stand:** gemessen mit dem echten KI-Dienst an 48 Test-Behauptungen (24 auf Englisch, 24 auf Deutsch): Alle 48 bekamen
  eine Antwort aus dem Netz, und alle 48 Urteile waren die erwarteten (20 gestützt, 20 nicht gestützt, 8 nicht prüfbar).
  Im Schnitt dauerte eine Prüfung 3,8 Sekunden, keine länger als 15. Vorher kamen nur 5 von 12 durch, weil das Limit des
  Suchmodells den Rest ablehnte. Im Test-Browser geprüft: „Prüfen“ zeigt nach etwa 4 Sekunden Urteil, Grund und
  Quellen-Links, auf Deutsch und auf Englisch. Nicht auf dem echten X getestet. Die Meldung „Zu viele Prüfungen in kurzer
  Zeit.“ ist nur in automatischen Tests geprüft. Am 10.12. außerdem gemessen an 10 Posts, die der Entwickler im Feed-Stil
  geschrieben hat (5 auf Englisch, 5 auf Deutsch, mit Emojis, „BREAKING“, Aufrufen und Plauderei um die Behauptung): Bei 8
  bot Contra eine Behauptung an, alle 8 bekamen eine Antwort aus dem Netz, und 6 davon waren die erwarteten. Von den zwei
  anderen war eine „Umstritten“, weil die gefundenen Quellen sich nicht einig sind, und eine einmal „Nicht prüfbar“ ohne
  Quelle; viermal wiederholt kam „Von Quellen gestützt“. Hier dauerte eine Prüfung im Schnitt 6,1 Sekunden, höchstens 9,6.
  Die 48 und die 10 sind gemessen, bevor die KI am 10.12. ihre Antwort umgestellt hat: Jetzt schreibt sie erst ihre Gründe
  mit Quellen und das Urteil zum Schluss. Danach gemessen: Von 12 der 48 Test-Behauptungen (jede vierte) bekamen alle 12
  eine Antwort aus dem Netz und das erwartete Urteil, im Schnitt nach 4,0 Sekunden, und der falsche Satz zum Bodensee kam
  5 von 5 Mal als nicht gestützt zurück (vorher 3 von 5). In echten Cloud-Läufen im Browser kam nach je 3,9 Sekunden das
  Urteil nicht gestützt: auf Deutsch zum Bodensee („Von Quellen nicht gestützt“) und auf Englisch zur Chinesischen Mauer
  („Not supported by sources“).
  Seit dem 10.12. prüft Contra ein deutsches Datum wie in „Am 4. Oktober 1990 wurde Deutschland wiedervereinigt.“ mit dem
  Tag; in einem echten Lauf im Browser kam „Von Quellen nicht gestützt“, weil es der 3. Oktober war.
- **Grenze:** Das Urteil sagt, was die gefundenen Quellen sagen, nicht was wahr ist. Die Test-Behauptungen sind saubere
  Lehrbuchsätze, und die 10 unordentlichen Posts hat der Entwickler selbst geschrieben; an echten Posts aus dem Feed ist der
  Faktencheck nicht gemessen. Die Prozentzahl ist die eigene Schätzung der KI. Eine Behauptung aus einer Grauzone kann bei
  verschiedenen Versuchen verschiedene Urteile bekommen: „honey never spoils, edible honey was found in Egyptian tombs“ kam
  bei acht Antworten fünfmal als nicht gestützt, zweimal als umstritten und einmal als nicht prüfbar zurück. Die Auswahl hat
  bekannte Lücken: „Berlin ist
  die Hauptstadt von Deutschland.“ wird allein nicht angeboten, weil ein einzelner deutscher Name noch nicht als Name zählt.
  Witz-Ton („lol“, 😂) sortiert den ganzen Satz aus. Ein Wertungswort, das nicht in Contras Liste steht („das größte
  Problem“), kann angeboten werden. Für einen Satz ohne Knopf: markieren, Rechtsklick, „Mit Contra prüfen“.

### „Prüfbare Behauptungen“: die konkrete Aussage zuerst

- **Das Problem:** Ich will die Aussage prüfen, um die es geht, nicht den Aufruf drumherum.
- **Was Contra tut:** Aufrufe und vage Vorwürfe wie „WAKE UP: they are hiding it from you!“ oder „Share before it gets
  deleted!“ bietet Contra nicht mehr zum Prüfen an, denn darauf kann die Antwort nur „Nicht prüfbar“ sein. Ein Aufruf am
  Satzanfang wird abgeschnitten, und nur der Rest zählt. Sätze mit einem Namen, einer Zahl oder einem Datum kommen zuerst.
  Ein Vorwurf mit Zahl oder Datum steht ganz hinten. Der Knopf „Faktencheck“ unter dem Post nimmt die erste Behauptung
  der Liste.
- **Wo:** X und Nachrichtenartikel, in den Details unter „Prüfbare Behauptungen“.
- **Modus:** Lokal und Cloud finden die Behauptungen. Prüfen geht nur mit Cloud.
- **Stand:** gebaut und in automatischen Tests geprüft. Nicht gemessen: Die Wortlisten für Englisch und Deutsch sind von
  Hand geschrieben und nicht an echten Feeds ausprobiert. Nicht auf dem echten X getestet.
- **Grenze:** Ein Aufruf in anderen Worten kann durchrutschen, und eine echte Aussage kann zu Unrecht wegfallen.

### „Mit Contra prüfen“ (Rechtsklick) und „Link oder Satz prüfen“ (Popup)

- **Das Problem:** Ich lese irgendwo einen Satz und will ihn prüfen, ohne zehn Tabs zu öffnen.
- **Was Contra tut:** Du markierst einen Satz, machst einen Rechtsklick und wählst „Mit Contra prüfen: „…““, dann
  erscheint auf der Seite eine kleine Karte „Faktencheck“ mit Countdown, Urteil und Quellen. Im Popup führt „Link oder Satz
  prüfen“ zur Seite „Selbst etwas prüfen“, wo du einen Satz oder einen Link einfügst. Beides nimmt denselben Weg ins Netz
  wie der „Faktencheck“.
- **Wo:** jede Webseite (Rechtsklick) und das Popup.
- **Modus:** Cloud für die Prüfung mit Quellen. Ein eingefügter Link öffnet sich in einem neuen Tab; dort findet Contra
  auch im Lokal-Modus Techniken und Behauptungen, aber prüft sie nicht gegen Quellen.
- **Stand:** in automatischen Tests geprüft, im Browser nicht gesehen. Die Prüfung selbst nimmt denselben Weg wie der
  „Faktencheck“, der heute im Test-Browser lief. Nicht auf dem echten X getestet.
- **Grenze:** Ein markierter Text wird als eine einzige Aussage geprüft, höchstens 600 Zeichen.

---

## Säule 3: Kontext

### „Kontext“ (Zeile in den Details)

- **Das Problem:** Ich sehe einem Post nicht sofort an, ob es um eine Wahl, einen Spendenaufruf oder ein Gerichtsverfahren geht.
- **Was Contra tut:** In den Details steht dann eine leise Zeile, zum Beispiel „Kontext  Wahl oder Volksabstimmung · eine
  Schätzung“. Es gibt vier Arten: „Wahl oder Volksabstimmung“, „Spendenaufruf“, „Aufruf zu Petition, Protest oder Boykott“
  und „Gerichtsverfahren oder Ermittlungen“.
- **Wo:** X und Nachrichtenartikel, nur in den Details.
- **Modus:** Cloud.
- **Stand:** gemessen am 09.12. mit dem echten KI-Dienst: 16 von 16 Test-Posts richtig erkannt, 12 von 12 neutrale Posts
  ohne Zeile gelassen. Im Browser hat die Zeile noch niemand angesehen. Nicht auf dem echten X getestet.
- **Grenze:** Die Zeile ist die Schätzung eines KI-Modells, sie kommt nur, wenn eine Art klar vorne liegt, und sie nennt
  nie eine Seite oder eine Absicht.

---

## Säule 4: Transparenz

### „Analyse-Dashboard“ (Popup, „Dashboard öffnen“)

- **Das Problem:** Ich habe keine Ahnung, was mir mein Feed eigentlich jeden Tag zeigt.
- **Was Contra tut:** Das Dashboard zählt, was Contra analysiert hat: wie viele Posts („Analysiert“), welcher Anteil mit
  Signalen („Mit Signalen“, „… des Feeds“), wie oft „Starker Einsatz“ vorkam, welche Techniken und welche Themen über die
  Monate („Deine Themen“) und welche „Werbung, die dir gezeigt wurde“. Ein Klick auf eine Technik unter „Techniken ·
  klicken, um Posts zu filtern“ zeigt nur noch diese Posts. Hier stehen auch die Karten „Inhaltsfilter“ und „Panda-Buddy“
  (beide weiter unten).
- **Wo:** ein eigener Tab, Zeitraum „Heute“, „7 Tage“ oder „Alle“.
- **Modus:** Lokal und Cloud. Die Zahlen bleiben in deinem Browser.
- **Stand:** in automatischen Tests geprüft. Im Test-Browser heute nur den Schalter des Inhaltsfilters gesehen, den Rest
  des Dashboards nicht. Nicht auf dem echten X getestet.
- **Grenze:** Es zählt nur, was Contra in deinem Browser analysiert hat, und „Zurücksetzen“ löscht alle Zahlen. Im Popup
  steht dazu: „Zählt nur, bewertet nie deinen Feed.“

---

## Weitere Funktionen

### „Prüfe KI“ (auf einem Bild)

- **Das Problem:** Ich will wissen, ob ein Bild als KI-erzeugt gekennzeichnet oder angegeben ist.
- **Was Contra tut:** Auf einem geöffneten Bild sitzt ein kleiner Knopf „Prüfe KI“, ein Klick zählt „Prüfe … 10“,
  „9“, „8“ herunter. Dann kommt eine von drei Antworten: „Ja: KI-erzeugt“ nur mit Beleg (Label der Plattform, Angabe im
  Post, Community-Hinweis, Bildunterschrift oder ein Wasserzeichen wie „Grok“, das beide Blicke des Modells lesen),
  „Wahrscheinlich KI“ oder „Am Aussehen nicht zu erkennen“, nie „echt“; „Details“ zeigt den Beleg, was das Bild zeigt
  und den Text im Bild.
- **Wo:** X (Bild anklicken, dann in der Bildansicht von X), Nachrichtenseiten (Maus auf einem großen Bild ruhen lassen),
  überall per Rechtsklick „Mit Contra prüfen: Ist dieses Bild KI?“ und im Popup „Bild auf KI prüfen“ (Bild hineinziehen).
- **Modus:** Cloud. Im Lokal-Modus kommt nur ein „Ja“, wenn der Post es selbst sagt, sonst „Bildprüfung braucht den Cloud-Modus“.
- **Stand:** gemessen an 120 Bildern aus Wikimedia Commons: Von 50 KI-Bildern bekamen 3 „Ja: KI-erzeugt“, 5
  „Wahrscheinlich KI“ und 42 „Am Aussehen nicht zu erkennen“. Von 50 gewöhnlichen echten Fotos wurde keines markiert,
  von 20 ungewöhnlichen echten Fotos eines („Wahrscheinlich KI“). Im Test-Browser geprüft (heute). Nicht auf dem echten
  X getestet, auch nicht in seiner Bildansicht.
- **Grenze:** Am Aussehen erkennt Contra die meisten KI-Bilder nicht. „Am Aussehen nicht zu erkennen“ heißt deshalb
  nicht, dass ein Bild echt ist.

### „Nachrichtenseiten, automatisch“

- **Das Problem:** Auch Nachrichtenartikel wollen überzeugen, nicht nur Posts.
- **Was Contra tut:** Auf der Startseite steht unter den Artikel-Kacheln dieselbe kleine Marke wie auf X. Auf einer
  Artikelseite liest Contra den ganzen Artikel, die Pille oben rechts zeigt „Contra Seite ● n“, und ein Druck zeigt die
  Karte mit dem Ergebnis.
- **Wo:** www.thesun.co.uk läuft von selbst. Andere Seiten nur über „Diese Seite prüfen“.
- **Modus:** Lokal und Cloud. Im Cloud-Modus geht der Text des Artikels ohne Klick an den KI-Dienst.
- **Stand:** im Test-Browser geprüft (an einem früheren Tag, ohne Login und vor der Cookie-Zustimmung). Heute lässt die
  echte Seite den Test-Browser nicht hinein. Die Marke mit dem Namen der Technik ist auf den schmalen Kacheln der
  Startseite nicht getestet.
- **Grenze:** The Sun nach der Cookie-Zustimmung und Artikel nur für Mitglieder hat niemand geprüft.

### „Hört dem Video zu“ (Video-Posts)

- **Das Problem:** In Videos wird geredet, und das liest niemand mit.
- **Was Contra tut:** Läuft ein Video mit Ton, hört Contra mit, macht aus der Sprache Text und prüft ihn wie einen Post.
  An der Marke steht dabei ein Ohr mit einem Countdown, zum Beispiel „6 s“. In der aufgeklappten Zeile steht
  „nächstes Ergebnis in 6 s“.
- **Wo:** Videos im Feed von X.
- **Modus:** Cloud.
- **Nach dem Video (neu am 10.12.):** Hat Contra etwas gefunden, steht an der Marke „Mehr erfahren“. Ein Klick öffnet
  die Details mit dem Abschnitt „Video und Text“: welche Technik im Text zum Video steht, welche im Video gesagt und
  welche im Videobild eingeblendet wird. Contra vergleicht dabei nur die Wortwahl; ob der Text das Video richtig
  wiedergibt, prüft es nicht. Nichts öffnet sich von selbst, nichts liegt über dem Video.
- **„Im Video“ (neu am 12.12.):** In den Details schreibt ein günstiges KI-Modell beim Zuhören kurze Zeilen mit, worum es
  im Video geht, und zu jeder markierten Stelle einen Satz, was die Worte tun. Am Ende steht alles zum Nachlesen da.
  Darunter immer: „Von einer KI aus dem Gehörten geschrieben. Kann Fehler enthalten und sagt nichts darüber, ob es
  stimmt.“ Am 12.12. im Test-Browser mit dem echten KI-Dienst gesehen.
- **Stand:** in automatischen Tests geprüft und am 10.12. abends im Test-Browser auf einer nachgebauten Seite mit dem
  echten KI-Dienst gesehen (alle Sätze gehört, „Mehr erfahren“ und der Abschnitt erscheinen, der Post bewegt sich
  nicht). Nicht auf dem echten X getestet.
- **Grenze:** Stumme Videos hört Contra nicht („Ton einschalten, damit Contra die Sprache analysieren kann“), und es hört
  höchstens 180 Sekunden pro Video und 60 Minuten am Tag. Hat Contra nur einen Teil gehört (Pause, weitergescrollt), steht
  dort „Video bis 00:04 gehört“ statt „Ganzes Video analysiert“. Ob ein Video KI-erzeugt ist, prüft Contra nicht; es zeigt
  nur ein Label der Plattform oder eine Angabe im Post. Einzelheiten: `docs/KONZEPT-VIDEO-UND-KI-ERKENNUNG.md`.

### „Diese Seite prüfen“ (Popup)

- **Das Problem:** Auf einer Seite, auf der Contra nicht von selbst läuft, will ich trotzdem wissen, was los ist.
- **Was Contra tut:** Ein Druck im Popup startet einen Countdown, zum Beispiel „Noch 15 s · 1 von 8 geprüft“. Danach steht
  das Ergebnis im Popup: wie viele Posts geprüft wurden, wie viele mit Signalen und welche Techniken am häufigsten vorkamen.
- **Wo:** jede gewöhnliche Webseite.
- **Modus:** Lokal und Cloud.
- **Stand:** in automatischen Tests geprüft, im Browser nicht gesehen.
- **Grenze:** Geprüft wird, was auf dem Bildschirm und knapp darunter steht, nicht die ganze Seite, und ein Faktencheck
  startet erst mit deinem Klick.

### Das Popup (Contra-Symbol in der Leiste)

- **Das Problem:** Ich will schnell wissen, was Contra auf dieser Seite gefunden hat, und alles an einem Ort einstellen.
- **Was Contra tut:** Oben steht „Diese Seite: n analysiert · m mit Signalen“, darunter die Knöpfe „Diese Seite prüfen“,
  „Link oder Satz prüfen“, „Bild auf KI prüfen“ und „Dashboard öffnen“ und die kurze Anleitung „So nutzt du Contra“. Ist
  ein Inhaltsfilter an, steht unter der ersten Zeile zum Beispiel „1 Inhaltsfilter an · 3 auf dieser Seite abgedeckt“;
  ein Klick darauf öffnet den Filter im Dashboard. Oben sitzen die Sprache, das Zahnrad für die „Einstellungen“ und ganz
  rechts der Schalter, der Contra an- und ausschaltet. Er hat keine Beschriftung, beim Daraufzeigen erscheint
  „Eingeschaltet“.
- **Wo:** auf jeder Seite.
- **Modus:** gilt für beide.
- **Stand:** in automatischen Tests geprüft, im Browser mit dem Stand von heute nicht gesehen.
- **Grenze:** Auf Browser-Seiten und in Stores kann Contra nicht starten.

### „Analyse“: „Lokal“ oder „Cloud“

- **Das Problem:** Ich will nicht, dass eine Erweiterung alles, was ich lese, irgendwohin schickt.
- **Was Contra tut:** „Lokal“ ist Standard: Contra prüft mit Wortlisten direkt im Browser, und nichts geht hinaus. Mit
  „Cloud“ liest ein KI-Dienst den Text, und erst damit gehen Faktencheck, Bildprüfung, Kontext und Video.
- **Wo:** Popup, Zahnrad, Zeile „Analyse (Cloud = KI-Dienst im Internet)“.
- **Modus:** Hier stellst du ihn ein.
- **Stand:** in automatischen Tests geprüft, im Browser nicht eigens angesehen.
- **Grenze:** Im Cloud-Modus geht der Text an den KI-Dienst. Bei Posts auf X geht die Web-Adresse von bis zu zwei Bildern
  mit, der Anbieter lädt sie selbst. Auf Nachrichtenseiten geht beim Scrollen nur Text mit, auch bei einem Video dort:
  weder Standbilder noch Ton. Bei „Prüfe KI“ geht eine verkleinerte Kopie des Bildes, manchmal nur seine Web-Adresse. Bei
  Videos auf X und den anderen Plattformen geht der Ton, und Standbilder gehen mit, damit Contra Text im Videobild lesen
  kann. Ein Faktencheck schickt die Adresse der Seite ohne den Teil nach „?“ oder „#“, denn dort kann etwa ein Einladungs-
  oder Zugangscode stehen.

### „Inhaltsfilter“ (Dashboard)

- **Das Problem:** Bestimmte Themen will ich gerade nicht sehen, ohne dass etwas gelöscht oder gemeldet wird.
- **Was Contra tut:** Im Dashboard steht die Karte „Inhaltsfilter“ mit drei Schaltern: „Politik“, „Krieg und Konflikte“
  und „Mögliche Betrugs- und Phishing-Links“. Politik und Krieg sind aus, bis du sie einschaltest. Der dritte ist
  derselbe Schalter wie im Popup und von Anfang an an. Über einen passenden Post legt Contra in seiner eigenen Ebene eine
  ruhige Leiste, zum Beispiel „Von deinem Filter abgedeckt: Politik“, mit dem Knopf „Anzeigen“. Ein Klick zeigt den Post.
  Nichts wird gelöscht oder gemeldet, und der Post darunter behält Größe und Platz. Solange ein Post abgedeckt ist, sagen
  Contras Karte und die Pille oben rechts nur diese eine Zeile, nichts über Autor, Wörter oder Techniken. Die Karte im
  Dashboard zählt außerdem, wie viele analysierte Posts im gewählten Zeitraum zu jeder Kategorie passten.
- **Gebaut, aber aus:** Zwei weitere Kategorien, „Sexuelle Inhalte“ und „Gewaltaufrufe oder entmenschlichende Sprache“,
  sind fertig, aber abgeschaltet und im Dashboard nicht zu sehen, weil sie am echten KI-Modell nicht gemessen sind
  (`ASK_FILTER = false`). Den ganzen Filter schaltet ein Schalter im Code ab (`CONTENT_FILTER`).
- **Wo:** X und die Startseiten von Nachrichtenseiten. Ein Artikel, den du öffnest, wird nie abgedeckt. Betrugslinks
  deckt Contra nur auf X ab.
- **Modus:** Lokal (kurze Wortlisten, sofort) und Cloud (dazu liest ein KI-Modell den Text; es kann eine falsche
  Abdeckung aufheben oder einen übersehenen Post abdecken).
- **Stand:** im Test-Browser geprüft (heute: Abdeckung, „Anzeigen“ und der Schalter im Dashboard). Nicht gemessen. Nicht
  auf dem echten X getestet.
- **Grenze:** Wortlisten können danebenliegen: Ein Post kann zu Unrecht abgedeckt oder übersehen werden. Findet im
  Cloud-Modus nur das KI-Modell einen Treffer, bleibt ein Post meist offen, wenn du ihn schon siehst; eine Leiste soll nie
  auf einen Post fallen, den du gerade liest. Die Abdeckung ist nur für das Auge: Ein Screenreader liest den Post weiter
  vor, und mit der Tastatur kommt „Anzeigen“ erst ganz am Ende der Seite.

### „Panda-Buddy“ (Prototyp, Dashboard)

- **Das Problem:** Ich will auf einen Blick spüren, wie aufgeladen der Post gerade ist, ohne Zahlen zu lesen.
- **Was Contra tut:** Ein kleiner Panda schaut mit zwei Pfoten über Contras angeheftete Karte oben rechts. Bei ruhigen
  Posts bleibt er gelassen. Während Contra noch liest und bei mittlerer Stufe wird er aufmerksam, bei hoher Stufe macht
  er große Augen. Bei einem neuen Post nickt er einmal. Jede Bewegung läuft einmal und hört dann auf; stellst du im System
  „Bewegung reduzieren“ ein, steht er still. Er nimmt dir nie einen Klick weg, und bei einem abgedeckten Post bleibt er
  ruhig.
- **Wo:** nur auf der angehefteten Karte (oben rechts auf „Contra“ drücken), mit „Unter jedem Post“ und eingeschaltetem
  „Contra oben rechts“.
- **Modus:** gilt für beide.
- **Stand:** Prototyp, standardmäßig aus: Du schaltest ihn im Dashboard auf der Karte „Panda-Buddy“ ein. Im
  Test-Browser geprüft (heute). Nicht auf dem echten X getestet. Ein Schalter im Code (`PANDA_ON`) nimmt ihn ganz heraus.
- **Grenze:** Er zeigt nur die Stufe, die auch die Karte zeigt, nichts Neues. Ist über der Karte kein Platz, bleibt er
  dahinter.

### „Sprache“: Deutsch und Englisch

- **Das Problem:** Ich will Contra in meiner Sprache, und mein Feed ist halb Englisch, halb Deutsch.
- **Was Contra tut:** Contra spricht Deutsch oder Englisch. Standard ist „Automatisch“: die Sprache des Browsers, wenn
  sie Deutsch oder Englisch ist, sonst Englisch. Oben im Popup stellst du sie um. Sie gilt für Popup, Ergebnisse auf der
  Seite, Dashboard, die Seite „Selbst etwas prüfen“, das Rechtsklick-Menü und die Texte, die die KI schreibt (etwa den
  Grund im Faktencheck). Posts und Zitate bleiben in ihrer Sprache. Die Wortlisten kennen Englisch und Deutsch.
- **Wo:** überall.
- **Modus:** gilt für beide.
- **Stand:** im Test-Browser heute in beiden Sprachen beim Faktencheck gesehen. Dass jede Sprache jeden Text hat, prüfen
  automatische Tests. Der Faktencheck ist auf Englisch und Deutsch gemessen (je 24 Behauptungen, siehe oben). Nicht auf
  dem echten X getestet.
- **Grenze:** Andere Sprachen gibt es nicht, und die Wortlisten im Lokal-Modus kennen nur Englisch und Deutsch.

### Für den ersten Blick vereinfacht

- **Das Problem:** Beim ersten Mal verstehe ich nicht sofort, was Punkt, Zahl und Karte bedeuten.
- **Was Contra tut:** Nach vier Probe-Rundgängen als Erstnutzer, auf Deutsch und Englisch, kamen zehn kleine Änderungen.
  Unter anderem: Der einmalige Hinweis beim ersten Anheften ist kürzer, und sein Knopf „Verstanden“ sieht wie ein Knopf
  aus. Unter der Stufe in den Details steht, was die Zahl zählt („Druck in der Wortwahl · Techniken gefunden: 4“). Der
  Faktencheck sagt „So sicher ist sich die KI: 99 % (grobe Schätzung)“. Im Lokal-Modus nennt er den genauen Weg zur
  Cloud. Die Erklärzeile der Markierungen bricht um, statt abgeschnitten zu werden. Die Karte „Inhaltsfilter“ beginnt
  kürzer, und der Hinweis für Screenreader steht jetzt unter den Schaltern. Auf Englisch heißt es „Click“ statt „Press“,
  etwa im Hinweis zur Karte.
- **Wo:** Details, Karte oben rechts, Faktencheck, Dashboard.
- **Modus:** gilt für beide.
- **Stand:** gebaut und in automatischen Tests geprüft. Nicht gemessen, ob Neue sich damit schneller zurechtfinden.
  Nicht auf dem echten X getestet.
- **Grenze:** Das ist Feinschliff, keine neue Funktion. Einzelne englische Texte sagen noch „Press“, etwa die Anleitung
  im Popup. Dieselbe Anleitung beschreibt die Marke noch als Zahl, nicht mit dem Namen der Technik.

---

## Problem → Funktion

| Problem | Funktion |
|---|---|
| Ein Post macht mich wütend oder ängstlich, und ich merke nicht, wie. | „Unter jedem Post“ mit „Details“ und „Was das mit dir macht“ |
| Ich will auf einen Blick sehen, welche Technik ein Post benutzt. | die Marke mit Namen, etwa „● Sündenbock +3“ |
| Ich sehe nicht, welche Wörter die Stimmung machen. | „Markierungen im Text“ |
| Ich will das Ergebnis sehen, ohne unter jeden Post zu zeigen. | „Contra oben rechts“ |
| Da steht eine Zahl, und ich weiß nicht, ob sie stimmt. | „Faktencheck“ (48 von 48 Test-Behauptungen mit dem erwarteten Urteil; saubere Testsätze, nicht an echten Posts gemessen; im Schnitt 3,8 s) |
| Ich will die Aussage prüfen, nicht den Aufruf drumherum. | „Prüfbare Behauptungen“, die konkrete zuerst |
| Ich will einen Satz irgendwo im Netz prüfen. | „Mit Contra prüfen“, „Link oder Satz prüfen“ |
| Ich sehe nicht sofort, worum es in einem Post geht. | „Kontext“ |
| Ich weiß nicht, was mein Feed mir jeden Tag zeigt. | „Analyse-Dashboard“ |
| Ich will wissen, ob ein Bild als KI-erzeugt gekennzeichnet oder angegeben ist. | „Prüfe KI“ (sagt Ja nur mit Beleg; die meisten KI-Bilder erkennt es am Aussehen nicht) |
| Auch Nachrichtenartikel wollen überzeugen. | „Nachrichtenseiten, automatisch“, „Diese Seite prüfen“ |
| In Videos wird geredet, das liest niemand mit. | „Hört dem Video zu“ |
| Ich will nicht, dass alles, was ich lese, irgendwohin geht. | „Analyse“: „Lokal“ |
| Bestimmte Themen will ich gerade nicht sehen. | „Inhaltsfilter“: „Politik“, „Krieg und Konflikte“, „Mögliche Betrugs- und Phishing-Links“ |
| Ich will die Stimmung eines Posts spüren, ohne Zahlen zu lesen. | „Panda-Buddy“ (Prototyp, standardmäßig aus) |
| Ich will Contra auf Deutsch oder Englisch. | „Sprache“ |
| Beim ersten Mal verstehe ich die Zeichen nicht sofort. | Für den ersten Blick vereinfacht (Feinschliff) |

---

## Was Contra nicht tut

- **Es sagt nicht, ob ein Post wahr ist.** Die Marke beschreibt, wie ein Text überzeugen will. Der Faktencheck sagt, was
  gefundene Quellen sagen, und ist nur an sauberen Test-Behauptungen gemessen, nicht an echten Posts.
- **Es urteilt nicht über Menschen, Meinungen oder Absichten.** Es nennt Techniken, keine Lager und keine Motive.
- **Es löscht, meldet oder verschiebt keinen Post.** Jede Abdeckung liegt in Contras eigener Ebene und geht mit einem
  Klick weg. Im Post selbst setzt es nur unsichtbare Merker; sichtbar sind dort nur die Markierungen im Text und der
  kurze Rahmen nach einem Klick.
- **Es erkennt die meisten KI-Bilder nicht am Aussehen,** und es sagt nie „echt“.
- **Es führt kein Protokoll außerhalb deines Browsers.** Welche Posts es analysiert hat (Autor, Link und Textanfang),
  merkt es sich nur in deinem Browser; du siehst das im Dashboard. Im Cloud-Modus geht aber der Text dieser Posts an den
  KI-Dienst.
- **Der Inhaltsfilter beurteilt kein Bild und kein Video,** nur Text. Sexuelle Inhalte und Gewaltaufrufe filtert er
  noch nicht.
- **Ohne „Cloud“ gibt es keinen Faktencheck, keine Bildprüfung, keinen Kontext und kein Video.** Stumme Videos hört
  Contra nie.
- **Es ist nicht auf dem echten X getestet.** Das echte X mit Login und die echte Seite von The Sun lassen den
  Test-Browser nicht hinein. Firefox, Safari und die neue Marke auf schmalen Kacheln sind mit dem Stand von heute nicht
  getestet.
- **Es ist nicht zum Weitergeben fertig.** Der Schlüssel für den KI-Dienst steckt in jeder gebauten Fassung. Gib die
  gebauten Ordner (`dist`, `dist-firefox`, `dist-safari`) und den Ordner Fedo-Shield-Comet in deinem Benutzerordner nie
  weiter.
