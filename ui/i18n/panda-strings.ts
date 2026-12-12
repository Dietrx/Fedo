/**
 * The Panda-Buddy's strings (ui/panda.ts, the dashboard card ui/dashboard/panda-card.ts). Kept in their own file so that the two
 * dictionaries get one line each: en.ts spreads `PANDA_EN`, de.ts spreads `PANDA_DE`; ui/test/i18n.test.ts checks key and
 * placeholder parity. Wording: "the post in view" (Contra knows which post is most in view, not what the reader reads); German
 * says "du" and "Post". The needs line names the popup's own words ("Under each post", "Contra at the top right", Settings).
 * Imports nothing.
 */
export const PANDA_EN = {
  "panda.title": "Panda-Buddy",
  "panda.note": "A little panda peeks over the Contra card at the top right and reacts to the post in view. Press Contra at the top right to open the card. It never takes a click.",
  "panda.needs": "It shows only with “Under each post” and “Contra at the top right” switched on (popup, Settings).",
};
export const PANDA_DE: Record<keyof typeof PANDA_EN, string> = {
  "panda.title": "Panda-Buddy",
  "panda.note": "Ein kleiner Panda schaut über die Contra-Karte oben rechts und reagiert auf den Post, der gerade zu sehen ist. Drück oben rechts auf Contra, um die Karte zu öffnen. Er nimmt dir nie einen Klick weg.",
  "panda.needs": "Er erscheint nur mit „Unter jedem Post“ und eingeschaltetem „Contra oben rechts“ (Popup, Einstellungen).",
};
