/**
 * The popup's words for one run of "Check this page" (`PageStatus.check`). Pure: the time is passed in (ui/test/popup-check.test.ts).
 * The run itself lives in the page (extension/src/page-check.ts); the popup only shows it: a countdown to the hard deadline while it
 * runs (never an estimate), then a small result with keys and counts worded here.
 */
import { SIGNAL_KEYS, type PageCheck, type SignalKey } from "@contracts";
import { levelWord, t, techniqueLabel, type Lang, type StrKey } from "../i18n";
import type { UiPrefs } from "../prefs";

export interface CheckView {
  /** a run is going: the button is off */
  running: boolean;
  /** the ticking line; never announced */
  count: string;
  /** the steady sentence while it runs, then the result (one line per fact) */
  msg: string;
}
const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const KNOWN = new Set<string>(SIGNAL_KEYS);

/** What the tab sent, made safe. undefined = no run (or an answer that carries no times). */
export function checkOf(raw: unknown): PageCheck | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const c = raw as Partial<PageCheck>;
  if (typeof c.startedAt !== "number" || !Number.isFinite(c.startedAt) || typeof c.deadlineAt !== "number" || !Number.isFinite(c.deadlineAt)) return undefined;
  return {
    startedAt: c.startedAt,
    deadlineAt: c.deadlineAt,
    total: num(c.total),
    done: num(c.done),
    finished: c.finished === true,
    ...(c.collecting === true ? { collecting: true } : {}),
    ...(c.summary && typeof c.summary === "object" ? { summary: c.summary } : {}),
  };
}

export function checkView(c: PageCheck, o: {
  now: number; lang: Lang; layout: UiPrefs["layout"]; factCheck: boolean;
  /** Contra at the top right is on (UiPrefs.topPill !== false); undefined = on */
  topPill?: boolean;
}): CheckView {
  const { lang } = o;
  const max = Math.max(1, Math.round((c.deadlineAt - c.startedAt) / 1000));
  if (!c.finished) {
    const s = Math.max(0, Math.ceil((c.deadlineAt - o.now) / 1000));
    const count = c.total === 0 ? t(lang, "popup.run.count.reading", { s }) : t(lang, "popup.run.count", { s, done: Math.min(c.done, c.total), total: c.total });
    return { running: true, count, msg: t(lang, "popup.run.running", { max }) };
  }
  const sum = c.summary;
  if (!sum) return { running: false, count: "", msg: "" };
  if (c.total === 0) return { running: false, count: "", msg: t(lang, "popup.run.none") };
  const name = (k: SignalKey) => techniqueLabel(k, lang);
  const lines: string[] = [];
  const m = sum.main && typeof sum.main === "object" ? sum.main : undefined;
  if (m) {
    const what = t(lang, m.kind === "article" ? "popup.run.what.article" : "popup.run.what.post");
    const list = (Array.isArray(m.techniques) ? m.techniques : []).filter((k) => KNOWN.has(k)).slice(0, 3).map(name).join(", ");
    const level = m.level && m.level !== "none" && ["low", "medium", "high"].includes(m.level) ? levelWord(m.level, lang) : "";
    lines.push(
      !m.finished ? t(lang, m.failed ? "popup.run.main.failed" : "popup.run.main.late", { what })
      : m.insufficient ? t(lang, "popup.run.main.thin", { what })
      : !list ? t(lang, "popup.run.main.clean", { what })
      : level ? t(lang, "popup.run.main.found", { what, level, list })
      : t(lang, "popup.run.main.list", { what, list }),
    );
    // the fact-check itself is never started by the run: it costs per click and can outlast the deadline
    if (m.finished && num(m.claims) > 0 && o.factCheck) lines.push(t(lang, "popup.run.claims", { n: num(m.claims) }));
  }
  if (!(m && c.total === 1)) {
    // the main item alone: its own line says it all
    lines.push(t(lang, "popup.run.counts", { n: num(sum.checked), m: num(sum.withSignals) }));
    const top = (Array.isArray(sum.top) ? sum.top : [])
      .filter((x) => x && KNOWN.has(x.key) && num(x.n) > 0)
      .slice(0, 3)
      .map((x) => `${name(x.key)} (${num(x.n)})`)
      .join(" · ");
    if (top) lines.push(t(lang, "popup.run.top", { list: top }));
  }
  if (num(sum.unfinished) > 0) lines.push(t(lang, "popup.run.unfinished", { n: num(sum.unfinished) }));
  if (num(sum.failed) > 0) lines.push(t(lang, "popup.run.failed", { n: num(sum.failed) }));
  if (num(sum.listening) > 0) lines.push(t(lang, "popup.run.listening"));
  // where the details are: under each post in the strip; an article has no mark under it: the pill at the top carries it (with the pill off, the card)
  const where: StrKey = o.layout !== "strip" ? "popup.run.where.card" : m?.kind !== "article" ? "popup.run.where.strip" : o.topPill === false ? "popup.run.where.card" : "popup.run.where.top";
  if (num(sum.checked) > 0) lines.push(t(lang, where));
  return { running: false, count: "", msg: lines.join("\n") };
}
