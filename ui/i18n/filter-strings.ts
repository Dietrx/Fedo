/**
 * The content filter's strings: the reader's own filter for their own screen (the dashboard card, the cover on a post, the popup line).
 * Kept in its own file so that the two dictionaries get one line each: en.ts spreads `FILTER_EN`, de.ts spreads `FILTER_DE`;
 * ui/test/i18n.test.ts and ui/test/filter-base.test.ts check key and placeholder parity and the wording rules below.
 * Wording rules: the post is "covered", never "hidden" or "blocked"; a category name says what a text is about or does, never a
 * motive or a camp; a value that mentions scam must say "possible"; German addresses the reader with "du" and says "Post".
 * All five categories keep their strings, also the two that are built but not live yet (contracts/types.ts FILTER_KEYS_LIVE).
 * Imports nothing.
 */
export const FILTER_EN = {
  "filter.title": "Content filter",
  "filter.lead": "Switch on a category below and Contra covers matching posts, only on your screen. A bar names the category; one click shows the post. Nothing is deleted or reported.",
  "filter.where": "Works on X and on the front pages of news sites. An article you open is never covered. The cover is for the eye: a screen reader still reads the post, and with the keyboard its Show button comes last, after everything else on the page.",
  "filter.cat.politics": "Politics",
  "filter.cat.conflict": "War and conflict",
  "filter.cat.links": "Possible scam and phishing links",
  "filter.cat.sexual": "Sexual content",
  "filter.cat.violence": "Calls to violence or dehumanising language",
  "filter.hint.politics": "Posts about parties, governments, elections or laws, from any side. Covered at once when the words are clear; word lists miss some posts. In Cloud mode the AI can lift a wrong cover or cover a missed post, but not one you already see when the answer arrives.",
  "filter.hint.conflict": "Posts about wars, attacks, the military or terror, news reports included. Covered at once when the words are clear; word lists miss some posts. In Cloud mode the AI can lift a wrong cover or cover a missed post, but not one you already see when the answer arrives.",
  "filter.hint.links": "Link patterns such as look-alike addresses, wallet requests or giveaway promises. On X only. This is the same switch as in the popup settings, and it is on unless you switched it off.",
  "filter.hint.sexual": "Text only: the words of the post (in Cloud mode sometimes also words read in its pictures). The picture or video itself is not judged, so a post can slip through. Local mode knows a short list of unambiguous words; Cloud mode also reads the meaning.",
  "filter.hint.violence": "Texts that call for violence against people, describe a group as less than human, or praise an attack. Sharp opinions, anger and news reports are not meant. Local mode only knows dehumanising wording from a word list and also matches a report that quotes it; Cloud mode reads the meaning.",
  "filter.cloud.local": "Analysis is set to Local: “{what}” works from short word lists only for now. For the full check, switch Analysis to Cloud in the popup.",
  "filter.cloud.ahead": "While “{what}” is on, Contra asks the AI service about posts on X before you reach them, so the cover can be there in time. That sends more posts than usual. It works for posts further down the feed: a post you already see when the answer arrives is not covered afterwards, and that includes the first posts after you open a page.",
  // {posts} = dash.post / dash.posts
  "filter.count": "{n} {posts} matched",
  "filter.countNote": "The numbers count matches among the posts Contra analyzed in the chosen time window, whether or not the switch was on.",
  "filter.unmeasured": "New and not yet measured: a post can be covered wrongly or missed. Every cover opens with one click.",
  "filter.switch": "Cover posts: {what}",
  "filter.cover": "Covered by your filter: {what}",
  "filter.also": "Also matches your filter: {what}.",
  "filter.note.rules": "A match from Contra's word lists. It can be wrong.",
  "filter.note.model": "An AI model's reading of the text. It can be wrong.",
  "filter.popup.one": "1 content filter on",
  "filter.popup.many": "{n} content filters on",
  "filter.popup.covered": "· {m} covered on this page",
  "filter.popup.open": "Open the content filter in the dashboard",
};

export const FILTER_DE: Record<keyof typeof FILTER_EN, string> = {
  "filter.title": "Inhaltsfilter",
  "filter.lead": "Schalte unten eine Kategorie ein, dann deckt Contra passende Posts ab, nur auf deinem Bildschirm. Eine Leiste nennt die Kategorie, ein Klick zeigt den Post. Nichts wird gelöscht oder gemeldet.",
  "filter.where": "Wirkt auf X und auf den Startseiten von Nachrichtenseiten. Ein Artikel, den du öffnest, wird nie abgedeckt. Die Abdeckung ist für das Auge: Ein Screenreader liest den Post weiterhin vor, und mit der Tastatur kommt ihr Knopf „Anzeigen“ erst ganz am Ende, nach allem anderen auf der Seite.",
  "filter.cat.politics": "Politik",
  "filter.cat.conflict": "Krieg und Konflikte",
  "filter.cat.links": "Mögliche Betrugs- und Phishing-Links",
  "filter.cat.sexual": "Sexuelle Inhalte",
  "filter.cat.violence": "Gewaltaufrufe oder entmenschlichende Sprache",
  "filter.hint.politics": "Posts über Parteien, Regierungen, Wahlen oder Gesetze, egal von welcher Seite. Sofort abgedeckt, wenn die Wörter eindeutig sind; Wortlisten übersehen manche Posts. Im Cloud-Modus kann die KI eine falsche Abdeckung aufheben oder einen übersehenen Post abdecken, aber keinen, den du schon siehst, wenn die Antwort kommt.",
  "filter.hint.conflict": "Posts über Kriege, Angriffe, Militär oder Terror, auch Nachrichten darüber. Sofort abgedeckt, wenn die Wörter eindeutig sind; Wortlisten übersehen manche Posts. Im Cloud-Modus kann die KI eine falsche Abdeckung aufheben oder einen übersehenen Post abdecken, aber keinen, den du schon siehst, wenn die Antwort kommt.",
  "filter.hint.links": "Link-Muster wie nachgemachte Adressen, Wallet-Aufforderungen oder Gewinnversprechen. Nur auf X. Das ist derselbe Schalter wie in den Einstellungen im Popup, und er ist an, solange du ihn nicht ausgeschaltet hast.",
  "filter.hint.sexual": "Nur Text: die Wörter des Posts (im Cloud-Modus manchmal auch Wörter, die in seinen Bildern gelesen wurden). Das Bild oder Video selbst wird nicht beurteilt, ein Post kann also durchrutschen. Der lokale Modus kennt eine kurze Liste eindeutiger Wörter; der Cloud-Modus liest zusätzlich den Sinn.",
  "filter.hint.violence": "Texte, die zu Gewalt gegen Menschen aufrufen, eine Gruppe als weniger als menschlich beschreiben oder einen Angriff feiern. Scharfe Meinungen, Wut und Nachrichten sind nicht gemeint. Der lokale Modus kennt nur entmenschlichende Wörter aus einer Wortliste und trifft auch einen Bericht, der sie zitiert; der Cloud-Modus liest den Sinn.",
  "filter.cloud.local": "Die Analyse steht auf Lokal: „{what}“ arbeitet vorerst nur mit kurzen Wortlisten. Für die volle Prüfung stell die Analyse im Popup auf Cloud.",
  "filter.cloud.ahead": "Solange „{what}“ an ist, fragt Contra den KI-Dienst zu Posts auf X, bevor du sie erreichst, damit die Abdeckung rechtzeitig da sein kann. Dadurch werden mehr Posts gesendet als sonst. Das wirkt für Posts weiter unten im Feed: Ein Post, den du schon siehst, wenn die Antwort kommt, wird nicht nachträglich abgedeckt, auch nicht die ersten Posts nach dem Öffnen einer Seite.",
  "filter.count": "{n} {posts} erkannt",
  "filter.countNote": "Die Zahlen zählen Treffer unter den Posts, die Contra im gewählten Zeitraum analysiert hat, egal ob der Schalter an war.",
  "filter.unmeasured": "Neu und noch nicht gemessen: Ein Post kann zu Unrecht abgedeckt oder übersehen werden. Jede Abdeckung öffnet sich mit einem Klick.",
  "filter.switch": "Posts abdecken: {what}",
  "filter.cover": "Von deinem Filter abgedeckt: {what}",
  "filter.also": "Passt auch zu deinem Filter: {what}.",
  "filter.note.rules": "Ein Treffer aus Contras Wortlisten. Kann falsch sein.",
  "filter.note.model": "So liest ein KI-Modell den Text. Kann falsch sein.",
  "filter.popup.one": "1 Inhaltsfilter an",
  "filter.popup.many": "{n} Inhaltsfilter an",
  "filter.popup.covered": "· {m} auf dieser Seite abgedeckt",
  "filter.popup.open": "Inhaltsfilter im Dashboard öffnen",
};
