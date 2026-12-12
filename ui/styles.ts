/**
 * Overlay CSS, all values from the design tokens (see theme.ts). Lives inside the Shadow DOM.
 * Hue = category, fill weight = strength (low / mid / high). Red only for LIVE and the pending pulse.
 */
import { GROUPS, themeCss } from "./theme";
import { TAB } from "./layer";

/** The meter track: one quiet mark at the threshold (`--th`, set by the panel) instead of a ruler. */
const TRACK = `linear-gradient(var(--ink-muted),var(--ink-muted)) var(--th, 50%) 0/1px 100% no-repeat, var(--surface-sunken)`;

const groupCss = [...GROUPS, "other" as const].map(
  (g) => `
  .row[data-group="${g}"] .sw, .lab[data-group="${g}"] .k { background: var(--cat-${g}); }
  .lab[data-group="${g}"] .glyph { color: var(--cat-${g}-ink); }
  .row[data-group="${g}"] .fill { background: var(--cat-${g}); }
  .row[data-group="${g}"] .val, .row[data-group="${g}"] .glyph, .log [data-group="${g}"] .glyph { color: var(--cat-${g}-ink); }
  .log [data-group="${g}"] .k   { background: var(--cat-${g}); }
  /* the quote in the panel carries the same tint and underline as its mark in the post (ui/mark.ts), so the two can be matched */
  .row[data-group="${g}"]:not(.weak) .ev q, .row.ws[data-group="${g}"] .ev q { background: var(--cat-${g}-tint); color: var(--ink); text-decoration: underline 2px var(--cat-${g}); text-underline-offset: 2px; }
  .chip.ad.hidden[data-group="${g}"] { background: var(--cat-${g}); color: var(--cat-${g}-on); }
  .block .mk[data-group="${g}"] { background: var(--cat-${g}); }
  :host([data-theme$="-cb"]) .block .mk[data-group="${g}"] { color: var(--cat-${g}-ink); }`,
).join("");

/**
 * v0.3: topics, claims + fact-check card, the buddy (bottom right), the focus panel (right side), the floating card.
 * Appended after the existing rules, so the hud / strip rules above keep their meaning.
 */
const ringCss = [...GROUPS, "other" as const].map((g) => `.orb[data-ring="speak"][data-group="${g}"] { --ring: var(--cat-${g}); }`).join("");
const V03_CSS = /* css */ `
  .tags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: var(--space-2); }
  .tags .ab { font: 500 11px/16px var(--font-sans); color: var(--ink-muted); }
  .rline { margin: 0 0 0 24px; font: 400 11px/15px var(--font-sans); color: var(--ink-muted); }

  /* claims + the fact-check card */
  .claims { display: grid; gap: 10px; }
  .claim { display: grid; gap: 6px; padding-top: var(--space-2); border-top: 1px solid var(--hairline); }
  .claim > q { font: 400 13px/18px var(--font-sans); font-style: italic; quotes: "“" "”"; }
  .btn.bb, .btn.fcbtn { height: 28px; padding: 0 12px; font: 600 12px/16px var(--font-sans); letter-spacing: 0; text-transform: none; background: var(--surface-sunken); color: var(--ink); justify-self: start; }
  .btn.bb:hover, .btn.fcbtn:hover { background: var(--action); color: var(--on-action); }
  .btn.bb[aria-expanded="true"] { background: var(--action); color: var(--on-action); }
  .fc { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--hairline); border-radius: var(--radius-md); background: var(--surface); white-space: normal; }
  .fc-hd { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
  .fc-title { font: 600 11px/16px var(--font-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--ink-muted); }
  .fc-x, .bx { all: unset; box-sizing: border-box; display: grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: 50%; color: var(--ink-muted); cursor: pointer; }
  .fc-x svg, .bx svg { width: 12px; height: 12px; }
  .fc-x:hover, .bx:hover { background: var(--surface-sunken); color: var(--ink); }
  .fc-x:focus-visible, .bx:focus-visible, .fc-src a:focus-visible, .fbody:focus-visible, .fcwrap:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .fc-claim { font: 400 13px/18px var(--font-sans); font-style: italic; quotes: "“" "”"; }
  .fc-pending { display: flex; align-items: center; gap: var(--space-2); font: 500 13px/18px var(--font-sans); }
  .fc-pending .t { margin-left: auto; font: 600 11px/16px var(--font-mono); font-variant-numeric: tabular-nums; }
  .fc-spin { width: 12px; height: 12px; flex: none; border-radius: 50%; border: 2px solid var(--hairline); border-top-color: var(--ink); animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .fc-bar { height: 3px; border-radius: var(--radius-pill); background: var(--surface-sunken); overflow: hidden; }
  .fc-bar i { display: block; height: 100%; background: var(--ink-muted); transform-origin: left; animation: drain 15s linear forwards; }
  @keyframes drain { from { transform: scaleX(1); } to { transform: scaleX(0); } }
  .fc-verdict { display: flex; align-items: center; gap: var(--space-2); font: 700 16px/22px var(--font-display); letter-spacing: -.01em; }
  .fc-mark { display: grid; place-items: center; width: 22px; height: 22px; flex: none; border-radius: 50%; background: var(--surface-sunken); color: var(--ink); font: 700 13px/1 var(--font-sans); }
  .fc[data-verdict="supported"] .fc-mark { background: var(--clean-tint); color: var(--clean); }
  .fc[data-verdict="disputed"] .fc-mark { background: var(--cat-credibility-tint); color: var(--cat-credibility-ink); }
  .fc p { margin: 0; }
  .fc-conf { font: 600 11px/16px var(--font-mono); color: var(--ink-muted); }
  .fc-status { font: 400 12px/17px var(--font-sans); color: var(--ink-muted); }
  .fc-sum { font: 400 13px/18px var(--font-sans); color: var(--ink); }
  .fc-sec { font: 600 12px/16px var(--font-sans); color: var(--ink-muted); margin-top: 2px; }
  .fc-src { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; font: 400 13px/18px var(--font-sans); }
  .fc-src a { color: var(--ink); text-decoration: underline; text-underline-offset: 2px; border-radius: 4px; }
  .fc-src .host { margin-left: 6px; font-size: 11px; color: var(--ink-muted); }
  .fc-note { font: 400 11px/15px var(--font-sans); color: var(--ink-muted); }

  /* focus: everything about the post in view, in a full-height panel on the right */
  :host(.focus) { position: fixed; top: 0; right: 0; bottom: 0; z-index: 2147483000; width: 420px; max-width: 100vw; margin: 0; animation: slide .2s ease-out; }
  @keyframes slide { from { opacity: 0; transform: translateX(16px); } }
  .focus { display: flex; flex-direction: column; height: 100%; background: var(--surface); border-left: 1px solid var(--hairline); box-shadow: var(--shadow-card); }
  .focus .prog { border-radius: 0; height: 3px; flex: none; }
  .focus .top { display: flex; align-items: center; gap: var(--space-2); padding: 12px 12px 0 var(--space-4); }
  .focus .eye svg { display: block; width: 24px; height: 24px; color: var(--ink); }
  .focus .brand { margin-right: auto; font: 600 13px/18px var(--font-sans); color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .focus .brand span { color: var(--ink-muted); font-weight: 400; }
  .focus .fold { display: grid; place-items: center; width: 32px; height: 32px; flex: none; padding: 0; border: 0; border-radius: var(--radius-pill); background: var(--surface-sunken); color: var(--ink); cursor: pointer; }
  .focus .fold svg { width: 14px; height: 14px; }
  .focus .fold:hover { background: var(--action); color: var(--on-action); }
  .focus .fold:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .focus .who { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-2); min-height: 24px; padding: var(--space-1) var(--space-4) 0; font: 400 12px/16px var(--font-sans); color: var(--ink-muted); }
  .focus .who .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .focus .who b { color: var(--ink); font-weight: 600; }
  .fbody { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  .focus .idle { padding: 14px var(--space-4); color: var(--ink-muted); font: 400 13px/18px var(--font-sans); }
  .focus .strip { padding: 6px var(--space-4); }
  .focus .panel { margin: 10px 0 0; padding: 14px var(--space-4) var(--space-6); border: 0; border-top: 1px solid var(--hairline); border-radius: 0; animation: none; box-shadow: none; }
  .focus .panel .c { display: none; }
  .focus .log { max-height: none; }
  .media { display: grid; gap: var(--space-2); }
  .mline { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; column-gap: var(--space-2); align-items: baseline; font: 400 13px/18px var(--font-sans); }
  .mline .mk { width: 8px; height: 8px; border-radius: 50%; background: var(--hairline); }
  .mline[data-kind="fact"] .mk { background: var(--cat-synthetic); }
  .mline[data-kind="estimate"] .mk { background: transparent; box-shadow: inset 0 0 0 2px var(--cat-synthetic); }
  /* "said": someone states it. An outlined marker: neither the platform's fact (filled) nor our estimate (ring) */
  .mline[data-kind="said"] .mk { background: var(--surface); box-shadow: inset 0 0 0 1px var(--cat-synthetic); outline: 1px solid var(--cat-synthetic); outline-offset: 1px; }
  :host([data-theme$="-cb"]) .mline .mk { width: auto; height: auto; background: none; box-shadow: none; color: var(--cat-synthetic-ink); font-size: 9px; }
  .mline .ev { grid-column: 2 / -1; margin: 0; }

  /* buddy: a round companion bottom-right; the bubble sits above it */
  :host(.buddy) { position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; margin: 0; }
  .bwrap { display: flex; flex-direction: column; align-items: flex-end; gap: 10px; }
  .orbwrap { display: flex; align-items: center; gap: var(--space-2); }
  .orb { --ring: var(--hairline); position: relative; display: grid; place-items: center; width: 52px; height: 52px; padding: 0; border: 0; border-radius: 50%; cursor: pointer;
         background: var(--surface); color: var(--ink); box-shadow: 0 0 0 3px var(--ring), var(--shadow-card); transition: box-shadow .2s ease; }
  .orb svg { width: 30px; height: 30px; }
  .orb:focus-visible { outline: 2px solid var(--focus); outline-offset: 5px; }
  .orb[data-ring="quiet"] { --ring: var(--clean); }
  .orb[data-ring="speak"] { --ring: var(--ink); }
  ${ringCss}
  .orb[data-ring="busy"]::after { content: ""; position: absolute; inset: -3px; border-radius: 50%; border: 3px solid transparent; border-top-color: var(--ink-muted); animation: spin 1s linear infinite; }
  .orb[data-ring="speak"]::before { content: ""; position: absolute; top: 1px; right: 1px; width: 12px; height: 12px; border-radius: 50%; background: var(--ring); box-shadow: 0 0 0 2px var(--surface); }
  .count { padding: 4px 10px; border-radius: var(--radius-pill); background: var(--surface); border: 1px solid var(--hairline); box-shadow: var(--shadow-card);
           font: 600 12px/16px var(--font-mono); color: var(--ink); white-space: nowrap; opacity: 0; transform: translateX(4px); transition: opacity .15s ease, transform .15s ease; pointer-events: none; }
  .orbwrap:hover .count, .orbwrap:focus-within .count { opacity: 1; transform: none; }
  .bubble { position: relative; width: min(340px, calc(100vw - 32px)); padding: 12px 10px 12px var(--space-4); border-radius: var(--radius-lg); background: var(--surface);
            border: 1px solid var(--hairline); box-shadow: var(--shadow-card); transition: opacity .16s ease, transform .16s ease; }
  .bubble::after { content: ""; position: absolute; right: 20px; bottom: -7px; width: 12px; height: 12px; background: var(--surface); border-right: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); transform: rotate(45deg); }
  .bubble.out { opacity: 0; transform: translateY(4px); }
  .bhd { display: flex; align-items: flex-start; gap: var(--space-2); }
  .say { flex: 1; margin: 4px 0 0; font: 600 14px/20px var(--font-sans); color: var(--ink); }
  .acts { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: 10px; }
  .bview { margin-top: 10px; max-height: min(50vh, 420px); overflow-y: auto; overscroll-behavior: contain; }
  .bview .panel { margin: 0; padding: 12px 0 0; border: 0; border-top: 1px solid var(--hairline); border-radius: 0; animation: none; box-shadow: none; }
  .bview .panel .c { display: none; }

  /* the floating card for marked text: bottom-right, above the buddy when it is there */
  :host(.fcfloat) { position: fixed; right: 16px; bottom: 16px; z-index: 2147483001; width: min(360px, calc(100vw - 32px)); margin: 0; }
  :host(.fcfloat.above) { bottom: 92px; }
  .fcwrap { border-radius: var(--radius-md); }
  .fcwrap:focus { outline: none; }
  .fcwrap .fc { box-shadow: var(--shadow-card); }

  /* ── Contra ───────────────────────────────────────────────────────────────────────── */
  /* what the technique does to the reader: under the quote, always visible · the quiet "not in the text" line */
  .fx { margin: 0 0 0 24px; font: 400 12px/17px var(--font-sans); color: var(--ink); }
  .fx b { font-weight: 600; color: var(--ink-muted); }
  .nit { margin: 0 0 0 24px; font: 400 11px/15px var(--font-sans); color: var(--ink-muted); }
  .ev q { padding: 0 2px; border-radius: 3px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  .cap.wk { margin-top: var(--space-1); }

  /* the bar of a post's tab: the chips, the summary line, the fact-check button (hud / buddy / focus: only chips and button) */
  .bar { display: flex; align-items: center; gap: var(--space-2); min-height: 28px; }
  .bar .strip { flex: 1; min-width: 0; }
  .bar .fcbtn { flex: none; }
  .under { margin-top: 6px; }
  :host([data-only]) .prog { display: none; }
  /* narrow posts (teaser cards under 360 px): still ONE line: the strongest label only, no "+N", no "Details" */
  :host([data-compact]) .labs .lab ~ .lab, :host([data-compact]) .labs .sep, :host([data-compact]) .more, :host([data-compact]) .details { display: none; }

  /* chips: advertising (hidden = filled in the colour of the commercial technique, labelled = quiet outline), kind of post, article estimate */
  .chip { flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: var(--radius-pill); background: var(--surface-sunken); color: var(--ink-muted); font: 500 11px/16px var(--font-sans); white-space: nowrap; }
  .chip.ad { background: transparent; box-shadow: inset 0 0 0 1px var(--hairline); }
  .chip.ad.hidden { box-shadow: none; font-weight: 600; }
  .chip .glyph { margin: 0; line-height: 16px; }
  .chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 var(--space-3); }
  .chips .knote { font: 400 11px/16px var(--font-sans); color: var(--ink-muted); }
  .adbox, .art { display: grid; gap: var(--space-1); margin: 0 0 var(--space-3); padding: var(--space-2) 10px; border-radius: var(--radius-sm); background: var(--surface-sunken); font: 400 12px/17px var(--font-sans); color: var(--ink); }
  .adbox p, .art p { margin: 0; }
  .adbox q { font-style: italic; quotes: "“" "”"; color: var(--ink-muted); }
  .adbox .cap { font-size: 11px; line-height: 15px; }
  .art .arth { font-weight: 600; }
  .art .fx { margin-left: 0; }

  /* the video state is a sentence, not a word: it may shrink in the one-line strip and wrap next to the author in the fixed cards */
  .strip .topic.vid { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .hud .who, .focus .who { flex-wrap: wrap; row-gap: var(--space-1); }
  .who .topic.vid { white-space: normal; }

  /* possible scam link / slop with a link push: the cover over the post (a box in the page layer; the post keeps its size) */
  .block { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; column-gap: var(--space-2); row-gap: 2px; align-items: center; margin: 4px 0; padding: 6px 8px 6px 12px;
           background: var(--surface); border: 1px solid var(--hairline); border-radius: var(--radius-lg); animation: fade .16s ease-out; white-space: normal; }
  .block .mk { width: 8px; height: 8px; border-radius: 50%; }
  :host([data-theme$="-cb"]) .block .mk { width: auto; height: auto; background: none !important; font-size: 9px; line-height: 16px; }
  .block .bt { font: 600 12px/16px var(--font-sans); color: var(--ink); }
  .block .btn { grid-column: 3; grid-row: 1; background: var(--surface-sunken); color: var(--ink); }
  .block .btn:hover { background: var(--action); color: var(--on-action); }
  .block .bp, .block .bn { grid-column: 2 / -1; margin: 0; font: 400 12px/16px var(--font-sans); color: var(--ink-muted); }
  .block .bn { font-size: 11px; line-height: 15px; }

  /* buddy: a ring while Contra listens to the video of the post in view · the video note as a quiet second line */
  .orb[data-ring="live"] { --ring: var(--live); }
  .orb[data-ring="live"]::after { content: ""; position: absolute; inset: -7px; border-radius: 50%; border: 2px solid var(--live); animation: pulse 1s infinite ease-in-out; }
  .vnote { margin: 6px 0 0; font: 400 12px/17px var(--font-sans); color: var(--ink-muted); }

  @media (prefers-reduced-motion: reduce) {
    :host(.focus) { animation: fade .16s ease-out; }
    .block { animation: none; }
    .orb[data-ring="live"]::after { animation: none; }
    .fc-spin, .orb[data-ring="busy"]::after { animation: none; }
    .fc-bar i { animation: none; }
    .count, .bubble, .orb { transition: none; }
    .count { transform: none; }
  }
`;

/**
 * Contra round 2: what lives in the page layer (ui/layer.ts). The tab = the per-post result line as a 20 px pill on the post's bottom
 * edge; the cover of a possible scam link. Both sit over ANY page (a white feed, a dark teaser picture), so the pill, the chips, the
 * boxes under it and the cover carry their OWN opaque background and text colour from the theme tokens; nothing shows through.
 * The layer writes position, size and display inline; these rules never do.
 */
const chipCss = [...GROUPS, "other" as const].map((g) => `
  .chip[data-group="${g}"] .mk { background: var(--cat-${g}); }
  :host([data-theme$="-cb"]) .chip[data-group="${g}"] .mk { color: var(--cat-${g}-ink); }
  .qc[data-group="${g}"] .qd.on { background: var(--cat-${g}); }
  .qc[data-group="${g}"] .glyph { color: var(--cat-${g}-ink); }`).join("");
/**
 * The resting chip of a result line (layout "strip"; size from ui/layer.ts TAB.rest / TAB.restMax). A quiet mark, not a button bar:
 * muted ink on the theme's surface, a hairline, no shadow, slightly see-through. It sits at the left end of the tab's box; the box is
 * as wide as the post and lets clicks through, only the chip takes them. `data-rest` on the host (written by ui/index.ts) says which
 * form shows: with it the chip alone, without it the chip and, to its right, the full line.
 * The chip never moves and never hides while it is in use: the line unfolds NEXT to it. So nothing else slides under a pointer that
 * rests on the chip (the line starts with buttons, one of them starts a paid check), and a focused chip stays visible.
 * It floats; the view is its own formatting context (`container-type`), so the line and what opens under it take the room beside it.
 * Only the one word may shrink (`.qw`); the chip itself clips nothing, so the larger touch target below is not cut off.
 * +30 % (2026-12-09) inside the same 14 px box: dot 8, text 13/14 (the word 16, so no descender is clipped), cap 182 (compact 140),
 * the hairline is an inset outline.
 * `direction: ltr` (`all` never resets it): the layer hangs on <html>, so on a right-to-left page the chip would mirror its order and
 * cut an English or German name at its start ("…ctual claim"); its words are always left-to-right.
 */
const REST_CSS = /* css */ `
  .qc { display: none; }
  :host([data-layer="tab"]) .qc {
    all: unset; direction: ltr; box-sizing: border-box; position: relative; float: left; display: flex; align-items: center; gap: 5px; margin: 0 5px 0 0;
    height: ${TAB.rest}px; max-width: ${TAB.restMax}px; padding: 0 7px; border-radius: var(--radius-pill); background: var(--surface); outline: 1px solid var(--hairline); outline-offset: -1px;
    color: var(--ink-muted); font: 500 13px/14px var(--font-sans); white-space: nowrap; cursor: pointer; opacity: .82; pointer-events: auto; }
  :host([data-layer="tab"]) .qc[hidden] { display: none; }
  :host([data-layer="tab"][data-compact]) .qc { max-width: ${TAB.restMaxCompact}px; }
  :host([data-layer="tab"]) .qc:hover, :host([data-layer="tab"]) .qc:focus-visible, :host([data-layer="tab"]:not([data-rest])) .qc { opacity: 1; }
  :host([data-layer="tab"]) .qc:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  :host([data-layer="tab"][data-rest]) .view { display: none; }
  /* with the chip in use the 2 px progress line is not drawn: the chip's dot and the ear say the same, and the line would cross the chip */
  :host([data-layer="tab"][data-chip]) .prog { display: none; }
  /* the full line comes out of the chip (the view is one element for the life of the tab: a re-render does not replay this).
     Only while the chip is in use: with the full line always on, and in the other layouts, the pill has no animation, as before. */
  :host([data-layer="tab"][data-chip]) .view { animation: unfold .12s ease-out; }
  @keyframes unfold { from { opacity: 0; transform: translateX(-6px); } }
  .qd { width: 8px; height: 8px; flex: none; border-radius: 50%; background: var(--ink-muted); }
  .qd.busy { animation: pulse 1s infinite ease-in-out; }
  .qd.none { background: transparent; box-shadow: inset 0 0 0 2px var(--ink-muted); }
  .qc .glyph { flex: none; margin: 0; font-size: 10px; line-height: 14px; }
  .qn { flex: none; font: 600 13px/14px var(--font-mono); font-variant-numeric: tabular-nums; color: var(--ink-muted); }
  .qw { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; line-height: 16px; }
  .qe { flex: none; font-size: 13px; line-height: 14px; }
  /* the video note in front of the summary: it may shrink, the must-read chips before it never do */
  :host([data-layer="tab"]) .bar > .vq { display: inline-flex; align-items: center; gap: 6px; flex: 0 2 auto; min-width: 0; overflow: hidden; }
  .vq .topic.vid { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vq .t { flex: none; }
  /* a finger needs more than the chip's width: the target grows sideways only. Not downwards: the chip ends where the next post's
     top padding is assumed to end (ui/layer.ts TAB), below it a tap must reach that post. Never further onto the post either. */
  @media (pointer: coarse) { :host([data-layer="tab"][data-rest]) .qc::after { content: ""; position: absolute; inset: 0 -8px 0 -8px; } }
  @media (prefers-reduced-motion: reduce) { :host([data-layer="tab"][data-chip]) .view { animation: none; } .qd.busy { animation: none; } }
`;
const LAYER_CSS = /* css */ `
  :host([data-layer="tab"]) { margin: 0; pointer-events: none; animation: none; }
  :host([data-layer="tab"]) .view { container-type: inline-size; }
  :host([data-layer="tab"]) .view > *, :host([data-layer="tab"]) .prog { pointer-events: auto; }
  :host([data-layer="tab"]) .prog { position: absolute; left: 10px; top: 0; width: 60px; height: 2px; }
  :host([data-layer="tab"]) .view > .strip, :host([data-layer="tab"]) .view > .bar {
    display: inline-flex; width: max-content; max-width: 100%; height: 20px; min-height: 20px; padding: 0 8px; gap: 6px;
    background: var(--surface); color: var(--ink); border: 1px solid var(--hairline); border-radius: var(--radius-pill); box-shadow: 0 1px 2px rgba(0,0,0,.18);
    font: 500 11px/18px var(--font-sans); white-space: nowrap; overflow: hidden; }
  :host([data-layer="tab"]) .view > .strip.muted { color: var(--ink-muted); }
  :host([data-layer="tab"]) .bar > .keep { flex: none; }
  :host([data-layer="tab"]) .bar > .strip { height: 18px; min-height: 18px; padding: 0; border: 0; background: none; box-shadow: none; flex: 0 1 auto; min-width: 48px; overflow: hidden; text-overflow: ellipsis; }
  :host([data-layer="tab"]) .bar > .chip { flex: none; }
  :host([data-layer="tab"]) .bar > .btn { height: 18px; padding: 0 8px; font: 600 11px/18px var(--font-sans); letter-spacing: 0; text-transform: none; }
  /* the pill clips (overflow: hidden): a focus ring outside an 18 px control in a 20 px pill would lose its top and bottom */
  :host([data-layer="tab"]) .bar > .strip:focus-visible, :host([data-layer="tab"]) .bar > .btn:focus-visible { outline-offset: -2px; }
  :host([data-layer="tab"]) .low { display: inline-flex; gap: 6px; flex: none; }
  @container (max-width: 420px) { .view .low { display: none; } }
  :host([data-layer="tab"][data-compact]) .low { display: none; }
  :host([data-layer="tab"]) .panel, :host([data-layer="tab"]) .under, :host([data-layer="tab"]) .chipbox {
    margin-top: 6px; max-height: min(70vh, 560px); overflow-y: auto; overscroll-behavior: contain; background: var(--surface); color: var(--ink); box-shadow: var(--shadow-card); }
  :host([data-layer="tab"]) .under { border-radius: var(--radius-md); }

  /* chips that are buttons (the link chip, the slop chip): their own surface and ink, a dot in the colour of their group */
  button.chip { border: 0; margin: 0; cursor: pointer; color: var(--ink); font-weight: 600; }
  button.chip:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  button.chip[aria-expanded="true"] { background: var(--action); color: var(--on-action); }
  .chip .mk { width: 6px; height: 6px; flex: none; border-radius: 50%; }
  :host([data-theme$="-cb"]) .chip .mk { width: auto; height: auto; background: none !important; font-size: 9px; line-height: 16px; }
  ${chipCss}
  .chipbox { display: grid; gap: 6px; max-width: 440px; padding: 10px 12px; border: 1px solid var(--hairline); border-radius: var(--radius-md); font: 400 12px/17px var(--font-sans); white-space: normal; }
  .chipbox p { margin: 0; }
  .chipbox .ch { font: 600 13px/18px var(--font-sans); }
  .chipbox .cn { font-size: 11px; line-height: 15px; color: var(--ink-muted); }
  .chipbox .cq { display: grid; gap: 4px; }
  .chipbox q { font-style: italic; quotes: "“" "”"; color: var(--ink-muted); overflow-wrap: anywhere; }
  .chipbox .cacts { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  .chipbox .btn { background: var(--surface-sunken); color: var(--ink); }
  .chipbox .btn:hover { background: var(--action); color: var(--on-action); }
  .legend { margin: var(--space-2) 0 0 24px; }

  /* the cover: exactly the post's rectangle, opaque, its words at the top. No entrance animation: a covered post must never show through. */
  :host([data-layer="cover"]) { margin: 0; animation: none; overflow: hidden; }
  :host([data-layer="cover"]) .block { height: 100%; min-height: 64px; margin: 0; border-radius: 0; align-content: start; background: var(--surface); color: var(--ink); animation: none; overflow: hidden; }
`;

export const OVERLAY_CSS = /* css */ `
  ${themeCss(":host")}
  :host { all: initial; display: block; margin: var(--space-2) 0 var(--space-1); font: 13px/18px var(--font-sans); color: var(--ink);
          animation: rise .16s ease-out; }
  @keyframes rise { from { opacity: 0; transform: translateY(4px); } }
  @keyframes pulse { 50% { opacity: .25; } }
  @media (prefers-reduced-motion: reduce) { :host { animation: fade .16s ease-out; } .dot { animation: none !important; } .fill { transition: none !important; } }
  @keyframes fade { from { opacity: 0; } }
  * { box-sizing: border-box; }

  /* progress: a 2px line at the top of the overlay. Fills while the AI works, completes, fades to the hairline */
  .prog { position: relative; height: 2px; border-radius: 1px; background: var(--hairline); overflow: hidden; }
  .prog i { position: absolute; inset: 0 auto 0 0; width: 0; background: var(--ink); border-radius: 1px; transition: width .2s ease-out, opacity .4s ease .6s; }
  .prog.loading i { animation: fill 1.6s cubic-bezier(.2,.7,.3,1) forwards, creep 25s linear 1.6s forwards; }
  @keyframes fill { to { width: 90%; } }
  @keyframes creep { from { width: 90%; } to { width: 97%; } }
  .prog.done i { width: 100%; opacity: 0; }
  .prog.live i { width: 100%; background: var(--live); opacity: 1; }
  .prog.err i { width: 100%; background: var(--ink-muted); }
  .prog.video i { animation: none; transition: width .6s ease-out; background: var(--live); opacity: 1; }
  .prog.video.muted i { background: var(--ink-muted); }
  .btn.small { height: 24px; padding: 0 8px; font: 600 11px/16px var(--font-mono); letter-spacing: .08em; text-transform: uppercase; flex: none; }

  /* the strip: one quiet 28px line inside the post, no box, colour only on the dots */
  .strip { display: flex; align-items: center; gap: var(--space-2); min-height: 28px; padding: 0 2px; font: 500 12px/16px var(--font-sans);
           white-space: nowrap; overflow: hidden; cursor: pointer; border-radius: 6px; }
  .strip:hover .details, .strip:focus-visible .details { color: var(--ink); }
  .strip:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .strip.muted { color: var(--ink-muted); }
  .strip svg { width: 12px; height: 12px; color: var(--clean); flex: none; }
  .muted { color: var(--ink-muted); }
  /* loading: skeleton pills + animated ellipsis */
  .skel { display: inline-block; height: 14px; border-radius: var(--radius-pill); background: linear-gradient(90deg, var(--surface-sunken) 25%, var(--hairline) 50%, var(--surface-sunken) 75%) 200% 0 / 200% 100%; animation: shimmer 1.4s linear infinite; }
  .skel.w1 { width: 96px; } .skel.w2 { width: 64px; }
  @keyframes shimmer { to { background-position: 0 0; } }
  .pending [data-elapsed]::after { content: "…"; display: inline-block; width: 0; overflow: hidden; vertical-align: bottom; animation: ell 1.5s steps(4, end) infinite; }
  @keyframes ell { to { width: 1.1em; } }
  @media (prefers-reduced-motion: reduce) { .skel { animation: none; } .pending [data-elapsed]::after { width: 1.1em; animation: none; } .prog.loading i { animation: fill .2s forwards; } }
  .topic { flex: none; margin-left: 0; padding: 1px 8px; border-radius: var(--radius-pill); background: var(--surface-sunken); color: var(--ink-muted); font: 500 11px/16px var(--font-sans); }
  .tags.sit .topic { flex: 0 1 auto; min-width: 0; white-space: normal; }
  .sec .topic { margin-left: 8px; }
  .swap { animation: fade .18s ease-out; }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--live); animation: pulse 1s infinite ease-in-out; flex: none; }
  .labs { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lab { color: var(--ink); }
  .lab .k { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 5px; vertical-align: 1px; }
  .sep { margin: 0 6px; }
  .more { margin-left: 6px; }
  .lab b, .more, .val, .t { font: 600 11px/16px var(--font-mono); color: var(--ink-muted); }
  .glyph { font-size: 9px; line-height: 16px; margin-right: 4px; }
  .sep { color: var(--hairline); }
  .more { flex: none; }
  .live { display: inline-flex; align-items: center; gap: 4px; color: var(--live); font: 600 10px/16px var(--font-mono); letter-spacing: .08em; flex: none; }
  .live i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; animation: pulse 1s infinite ease-in-out; }
  .details { margin-left: auto; flex: none; padding-left: 8px; color: var(--ink-muted);
             font: 600 11px/16px var(--font-mono); letter-spacing: .08em; text-transform: uppercase; display: inline-flex; align-items: center; gap: 2px; }
  .chev { font-family: var(--font-sans); font-size: 14px; }
  .lvl { font: 600 11px/16px var(--font-mono); letter-spacing: .08em; text-transform: uppercase; color: var(--ink-muted); }

  .btn { height: 32px; padding: 0 14px; border-radius: var(--radius-pill); border: 0; cursor: pointer; font: 600 14px/20px var(--font-sans); transition: box-shadow .15s ease; }
  .btn.primary { background: var(--action); color: var(--on-action); margin-left: auto; }
  .btn.primary:hover { box-shadow: var(--glow-action); }
  .btn.ghost { background: transparent; color: var(--ink-muted); }
  .btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

  /* the panel: level as the title → one bar → one sentence → the ranking. Sans for words, mono only for numbers. */
  .panel { position: relative; margin-top: 6px; padding: var(--space-4); border-radius: var(--radius-md); background: var(--surface); border: 1px solid var(--hairline); animation: rise .16s ease-out; }
  .status { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-2); }
  .sum { margin-bottom: var(--space-3); }
  .lv { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); }
  .level { margin: 0; font: 700 22px/26px var(--font-display); letter-spacing: -.02em; text-transform: capitalize; }
  .level.calm { display: flex; align-items: center; gap: 6px; font-size: 17px; line-height: 22px; letter-spacing: -.01em; text-transform: none; }
  .level svg { width: 16px; height: 16px; color: var(--clean); flex: none; }
  .score { font: 600 15px/20px var(--font-mono); font-variant-numeric: tabular-nums; }
  .cap { margin: 0; font: 400 12px/16px var(--font-sans); color: var(--ink-muted); }
  /* no overall bar (the level rests on the picture estimate alone): keep the caption off the title */
  .lv + .cap { margin-top: 6px; }
  .explain { margin: 0 0 var(--space-3); font: 400 13px/19px var(--font-sans); }
  .sec { font: 600 12px/16px var(--font-sans); color: var(--ink-muted); margin: var(--space-2) 0 var(--space-1); }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); margin-top: var(--space-3); font: 400 11px/14px var(--font-sans); color: var(--ink-muted); }
  .foot .meta { margin-left: auto; font-family: var(--font-mono); }
  .row { display: grid; row-gap: 6px; padding: var(--space-2) 0; border-top: 1px solid var(--hairline); }
  .rbtn { all: unset; box-sizing: border-box; display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; align-items: center; column-gap: var(--space-2); width: 100%; min-height: 24px; border-radius: 6px; cursor: pointer; }
  .rbtn:focus-visible, .all:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .rank { font: 600 11px/16px var(--font-mono); color: var(--ink-muted); text-align: center; }
  .lbl { display: flex; align-items: center; gap: var(--space-2); min-width: 0; font: 500 13px/18px var(--font-sans); color: var(--ink); }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sw { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .val { text-align: right; font-variant-numeric: tabular-nums; }
  .meter { height: 6px; margin-left: 24px; border-radius: var(--radius-pill); overflow: hidden; background: ${TRACK}; }
  .meter.ov { height: 6px; margin: var(--space-2) 0 6px; background: var(--surface-sunken); }
  .meter.ov .fill { background: var(--ink); }
  .fill { display: block; height: 100%; border-radius: var(--radius-pill); transition: width .4s ease-out; }
  .row .fill { min-width: 3px; }
  .ev { margin-left: 24px; font: 400 12px/17px var(--font-sans); color: var(--ink-muted); }
  .ev q { font-style: italic; quotes: "“" "”"; }
  .whybox { margin-left: 24px; padding: var(--space-2) 10px; border-radius: var(--radius-sm); background: var(--surface-sunken); font: 400 12px/17px var(--font-sans); color: var(--ink); }
  .whybox p { margin: 0; } .whybox .ev { margin: var(--space-1) 0 0; }
  .whybox .src { margin-top: 6px; font-size: 11px; line-height: 15px; color: var(--ink-muted); }
  .all { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 2px; min-height: 28px; margin-left: 24px; padding-top: var(--space-1); border-radius: 6px; cursor: pointer; font: 600 12px/16px var(--font-sans); color: var(--ink); }
  .note { margin: 0; }
  .panel.skeleton { display: grid; gap: 10px; }
  .panel.skeleton .skel { display: block; height: 10px; }
  .panel.skeleton .skel.title { width: 40%; height: 22px; } .panel.skeleton .skel.bar { width: 100%; height: 6px; margin-bottom: var(--space-2); }

  /* live tracker mode */
  .panel.tracker { box-shadow: var(--shadow-card); }
  .panel .live { padding: 3px 8px; border-radius: var(--radius-pill); background: var(--live); color: var(--on-live); box-shadow: var(--glow-live); font-size: 11px; }
  .panel .live i { animation: none; }
  .panel .val { color: inherit; font-size: 12px; }
  .c { position: absolute; width: 12px; height: 12px; border: 1.5px solid var(--ink); }
  .c.tl { top: 6px; left: 6px; border-right: 0; border-bottom: 0; border-top-left-radius: 4px; }
  .c.tr { top: 6px; right: 6px; border-left: 0; border-bottom: 0; border-top-right-radius: 4px; }
  .c.bl { bottom: 6px; left: 6px; border-right: 0; border-top: 0; border-bottom-left-radius: 4px; }
  .c.br { bottom: 6px; right: 6px; border-left: 0; border-top: 0; border-bottom-right-radius: 4px; }
  .t { color: var(--ink-muted); letter-spacing: .08em; }
  .log { display: grid; gap: 6px; max-height: 140px; overflow-y: auto; padding: var(--space-1) 0; }
  .log > div { display: flex; gap: var(--space-2); align-items: baseline; }
  .log .t { min-width: 40px; }
  .log .k { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; vertical-align: middle; }
  .log q { color: var(--ink-muted); font-style: italic; quotes: "“" "”"; }
  /* Details: "Video and text" (ui/index.ts videoPostSection): the look of .sec / .log / .cap, at most three lines per group, so no scroll box; no animation */
  .vp { margin-bottom: var(--space-3); }
  .vpr { margin: 0 0 var(--space-1); font: 400 13px/19px var(--font-sans); }
  .vph { margin: var(--space-1) 0 0; font: 600 11px/15px var(--font-sans); color: var(--ink-muted); }
  .log.vpl { max-height: none; overflow: visible; }
  .vp > .cap { margin-top: var(--space-1); }
  /* Details: "In the video" (ui/index.ts videoSummarySection): the look of .vp / .log / .cap. Live: at most six entries, no scroll box.
     Final: every entry in a box with its own scrolling that never hands the wheel on to the page. No animation, tokens only */
  .vs { margin-bottom: var(--space-3); }
  .vsa { margin: 0 0 var(--space-1); font: 400 13px/19px var(--font-sans); overflow-wrap: anywhere; }
  .log.vsl { max-height: none; overflow: visible; }
  .vs .log.vsall { max-height: 240px; overflow-y: auto; overscroll-behavior: contain; }
  .vst, .vsb { min-width: 0; overflow-wrap: anywhere; }
  .vsw { display: block; margin-top: 2px; font: 400 12px/16px var(--font-sans); color: var(--ink-muted); }
  .vs > .cap { margin-top: var(--space-1); }
  /* HUD: one fixed panel top-right that follows the post in view */
  :host(.hud) { position: fixed; top: 12px; right: 12px; z-index: 2147483000; width: 340px; max-width: calc(100vw - 24px); margin: 0; }
  .hud { background: var(--surface); border: 1px solid var(--hairline); border-radius: var(--radius-xl); box-shadow: var(--shadow-card); overflow: hidden; }
  .hud .prog { border-radius: 0; height: 3px; }
  .hud .top { display: flex; align-items: center; gap: var(--space-2); padding: 10px 10px 0 var(--space-4); }
  .hud .brand { margin-right: auto; font: 600 13px/18px var(--font-sans); letter-spacing: -.01em; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hud .brand span { color: var(--ink-muted); font-weight: 400; }
  .hud .dash, .hud .fold { flex: none; height: 28px; border: 0; border-radius: var(--radius-pill); background: var(--surface-sunken); color: var(--ink); cursor: pointer; transition: background .15s ease, color .15s ease; }
  .hud .dash { padding: 0 var(--space-3); font: 600 12px/16px var(--font-sans); white-space: nowrap; }
  .hud .fold { display: grid; place-items: center; width: 28px; padding: 0; }
  .hud .fold svg { width: 12px; height: 12px; transition: transform .2s ease; }
  .hud .fold[aria-expanded="false"] svg { transform: rotate(180deg); }
  .hud .dash:hover, .hud .fold:hover { background: var(--action); color: var(--on-action); }
  .hud .dash:focus-visible, .hud .fold:focus-visible, .hud .strip:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .hud .who { display: flex; align-items: center; gap: var(--space-2); min-height: 24px; padding: var(--space-1) var(--space-4) 0; font: 400 12px/16px var(--font-sans); color: var(--ink-muted); white-space: nowrap; }
  .hud .who .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .hud .who b { color: var(--ink); font-weight: 600; }
  .hud .strip { padding: 2px var(--space-4) 10px; min-height: 30px; border-radius: 0; }
  .hud .idle { padding: 10px var(--space-4) 14px; color: var(--ink-muted); font: 400 12px/16px var(--font-sans); }
  .hud .body { max-height: min(70vh, 640px); overflow-y: auto; overscroll-behavior: contain; }
  .hud .panel { margin: 10px 0 0; padding: 14px var(--space-4) var(--space-3); border: 0; border-top: 1px solid var(--hairline); border-radius: 0; animation: none; }
  .hud .strip + .panel { margin-top: 0; }
  .hud .panel .c { display: none; }
  @media (prefers-reduced-motion: reduce) { .hud .fold svg, .hud .dash, .hud .fold { transition: none; } }

  /* below the threshold: measured, shown quietly, counted nowhere */
  .row.weak { row-gap: var(--space-1); padding: 6px 0; }
  .row.weak .lbl { font-weight: 400; color: var(--ink-muted); }
  .row.weak .meter { height: 4px; }
  .row.weak[data-group] .sw { background: transparent; box-shadow: inset 0 0 0 1.5px var(--ink-muted); }
  .row.weak[data-group] .fill { background: var(--ink-muted); }
  .row.weak[data-group] .val, .row.weak[data-group] .glyph { color: var(--ink-muted); }

  .btn.secondary { background: var(--surface); color: var(--ink); border: 1px solid var(--ink); height: 36px; padding: 0 16px; }
  ${groupCss}
  ${V03_CSS}
  ${LAYER_CSS}
  ${REST_CSS}
`;
