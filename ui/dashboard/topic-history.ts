import { PLATFORM_LABELS, TOPIC_KEYS, type Lang, type Platform, type TopicKey, type TopicMonth } from "@contracts";
import { browserLang, topicLabel } from "../i18n";
import { send } from "@contracts/messages";

const COPY_EN = {
  title: "Your topics",
  window: "Time range",
  months: "months",
  demo: "Demo data",
  loading: "Loading topic history…",
  unavailable: "Topic history could not be loaded.",
  noHistory: "Not enough data for this time range yet.",
  noMonth: "No analyzed posts",
  dismiss: "Dismiss summary",
  platforms: "Platforms",
  aiMedia: "Posts with signs of AI-generated media",
  month: "Explore a month",
  topic: "Topic",
  posts: "Posts",
  share: "Share of analyzed posts",
  techniques: "Of which with strong techniques",
  change: "Change vs. previous month",
  noChange: "Not enough data to compare",
  points: "pp",
  chartNote: "The bars show topic counts. A post can count toward several topics. Other includes posts without a topic and topics beyond the six shown.",
  tableNote: "Strong techniques include posts with a medium or high overall level. The change in share is measured in percentage points. Other counts posts without a topic.",
  unnamed: (month: string) => `No specific topic was identified in the posts analyzed in ${month}.`,
  awareness: (month: string, label: string, share: string, flagged: string) =>
    `In ${month}, ${share} of analyzed posts were about “${label}”, and ${flagged} of those showed medium or high use of persuasion techniques.`,
};

const COPY: Record<Lang, typeof COPY_EN> = {
  en: COPY_EN,
  de: {
    title: "Deine Themen",
    window: "Zeitraum",
    months: "Monate",
    demo: "Beispieldaten",
    loading: "Themenverlauf wird geladen …",
    unavailable: "Der Themenverlauf konnte nicht geladen werden.",
    noHistory: "Für diesen Zeitraum liegen noch zu wenige Daten vor.",
    noMonth: "Keine analysierten Beiträge",
    dismiss: "Zusammenfassung ausblenden",
    platforms: "Plattformen",
    aiMedia: "Beiträge mit Anzeichen für KI-generierte Medien",
    month: "Monat im Detail",
    topic: "Thema",
    posts: "Beiträge",
    share: "Anteil analysierter Beiträge",
    techniques: "Davon mit starken Techniken",
    change: "Veränderung zum Vormonat",
    noChange: "Zu wenige Daten für einen Vergleich",
    points: "Pp.",
    chartNote: "Die Balken zeigen, wie oft Themen vorkamen. Ein Beitrag kann zu mehreren Themen zählen. Sonstiges umfasst Beiträge ohne Thema und Themen außerhalb der sechs angezeigten.",
    tableNote: "Als starke Techniken zählen Beiträge mit mittlerer oder hoher Gesamtstufe. Die Anteilsänderung steht in Prozentpunkten. Sonstiges zählt Beiträge ohne Thema.",
    unnamed: (month: string) => `Für die im ${month} analysierten Beiträge wurde kein Thema erkannt.`,
    awareness: (month: string, label: string, share: string, flagged: string) =>
      `Im ${month} entfielen ${share} der analysierten Beiträge auf „${label}“, und ${flagged} davon zeigten eine mittlere oder starke Nutzung von Überzeugungstechniken.`,
  },
};

const WINDOWS = [3, 6, 12];
const NAMED_TOPICS = TOPIC_KEYS.filter((key) => key !== "other");
const rowCount = (month: TopicMonth, key: TopicKey) => month.byTopic[key]?.items ?? 0;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const monthKey = (offset: number, now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 7);

function demoHistory(now: Date): TopicMonth[] {
  return Array.from({ length: 13 }, (_, i) => {
    const total = 90 + 5 * i;
    const counts = {
      politics: 24 + 3 * i, health: 16 + i, sports: 36 - 2 * i, climate: 12 + i % 4 * 3,
      economy: 8 + i * 2, tech_ai: 18 + i, lifestyle: 15, science: 10, other: 14,
    };
    const byTopic = Object.fromEntries(Object.entries(counts).map(([key, items], rank) =>
      [key, { items, flagged: Math.floor(items / (4 + rank % 4)) }]));
    return {
      month: monthKey(i - 12, now), total, flagged: Math.floor(total / 4), byTopic, bySignal: {},
      byPlatform: { x: total - (25 + i) - 12, tiktok: 25 + i, reddit: 12 }, aiMedia: 2 + i % 5,
    };
  });
}

function chartTopics(months: TopicMonth[]): TopicKey[] {
  const counts = NAMED_TOPICS.map((key) => [key, months.reduce((sum, month) => sum + rowCount(month, key), 0)] as const);
  return [...counts.filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key]) => key), "other"];
}

export function initTopicHistory(hasChrome: boolean): { setLang(lang: Lang): void } {
  const section = document.querySelector<HTMLElement>("#topicHistory")!;
  const el = <T extends HTMLElement = HTMLElement>(id: string) => section.querySelector<T>(`#${id}`)!;
  // Follows the dashboard's language (popup choice); setLang() switches everything, including number and month formats.
  let lang: Lang = browserLang();
  let copy = COPY[lang];
  const label = (key: TopicKey) => topicLabel(key, lang);
  let number: Intl.NumberFormat, percent: Intl.NumberFormat, points: Intl.NumberFormat, monthFormat: Intl.DateTimeFormat;
  const formats = () => {
    number = new Intl.NumberFormat(lang);
    percent = new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 1 });
    points = new Intl.NumberFormat(lang, { signDisplay: "exceptZero", maximumFractionDigits: 1 });
    monthFormat = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" });
  };
  formats();
  const name = (key: string) => monthFormat.format(new Date(`${key}-01T00:00:00Z`));
  const stats = el("topicStats");
  const range = el<HTMLSelectElement>("topicRange");
  const detailMonth = el<HTMLSelectElement>("topicDetailMonth");
  const summary = el("topicSummary");
  const status = el("topicStatus");
  const details = el("topicDetails");
  const chartNote = el("topicChartNote");
  const tableNote = el("topicTableNote");
  let summaryDismissed = false;
  let request = 0;
  let history = new Map<string, TopicMonth>();
  let shownKeys: string[] | undefined;

  function staticTexts() {
    section.lang = lang;
    el("topicHeading").textContent = copy.title;
    el("topicRangeLabel").textContent = copy.window;
    el("topicDemo").textContent = copy.demo;
    el("topicDemo").hidden = hasChrome;
    el("topicDetailLabel").textContent = copy.month;
    el("topicDismiss").setAttribute("aria-label", copy.dismiss);
    chartNote.textContent = copy.chartNote;
    tableNote.textContent = copy.tableNote;
    const selected = Number(range.value) || 6;
    range.innerHTML = WINDOWS.map((n) => `<option value="${n}"${n === selected ? " selected" : ""}>${n} ${esc(copy.months)}</option>`).join("");
    el("topicHeaders").innerHTML = [copy.topic, copy.posts, copy.share, copy.techniques, copy.change]
      .map((heading) => `<th scope="col">${esc(heading)}</th>`).join("");
  }
  staticTexts();

  function renderDetails() {
    const month = history.get(detailMonth.value);
    if (!month?.total) return;
    const previousDate = new Date(`${month.month}-01T00:00:00Z`);
    const previous = history.get(monthKey(-1, previousDate));
    el("topicRows").innerHTML = TOPIC_KEYS
      .filter((key) => rowCount(month, key) > 0 || (previous && rowCount(previous, key) > 0))
      .sort((a, b) => rowCount(month, b) - rowCount(month, a))
      .map((key) => {
        const { items, flagged } = month.byTopic[key] ?? { items: 0, flagged: 0 };
        const share = items / month.total;
        const change = previous?.total
          ? `${points.format((share - rowCount(previous, key) / previous.total) * 100)} ${copy.points}` : copy.noChange;
        const strong = items ? `${number.format(flagged)} / ${number.format(items)} (${percent.format(flagged / items)})` : "—";
        return `<tr><th scope="row">${esc(label(key))}</th><td>${number.format(items)}</td><td>${percent.format(share)}</td><td>${strong}</td><td>${esc(change)}</td></tr>`;
      }).join("");
  }

  function renderMonths(keys: string[]) {
    shownKeys = keys;
    const months = keys.flatMap((key) => {
      const month = history.get(key);
      return month?.total ? [month] : [];
    });
    const latest = months.at(-1);
    status.textContent = latest ? "" : copy.noHistory;
    stats.hidden = !latest;
    details.hidden = !latest;
    if (!latest) return;

    const topics = chartTopics(months);
    const top = NAMED_TOPICS.reduce((best, key) => rowCount(latest, key) > rowCount(latest, best) ? key : best);
    summary.hidden = summaryDismissed;
    const topCount = latest.byTopic[top];
    el("topicAwareness").textContent = topCount?.items
      ? copy.awareness(name(latest.month), label(top), percent.format(topCount.items / latest.total), percent.format(topCount.flagged / topCount.items))
      : copy.unnamed(name(latest.month));

    el("topicLegend").innerHTML = topics.map((key, i) =>
      `<li><span class="topic-swatch" data-tone="${key === "other" ? "other" : i}" aria-hidden="true"></span>${esc(label(key))}</li>`).join("");
    const otherTopics = TOPIC_KEYS.filter((key) => key === "other" || !topics.includes(key));
    el("topicMonths").innerHTML = keys.map((key) => {
      const month = history.get(key);
      const monthName = esc(name(key));
      if (!month?.total) {
        return `<li class="topic-month"><time datetime="${key}">${monthName}</time><div class="sub">${esc(copy.noMonth)}</div></li>`;
      }
      const counts = topics.map((topic) => topic === "other"
        ? otherTopics.reduce((sum, k) => sum + rowCount(month, k), 0) : rowCount(month, topic));
      const total = counts.reduce((sum, count) => sum + count, 0);
      const segments = topics.flatMap((topic, i) => {
        const count = counts[i]!;
        return count ? [{ tone: topic === "other" ? "other" : i, share: count / total, name: label(topic), count }] : [];
      });
      const descriptions = segments.map((s) => `${s.name} ${number.format(s.count)} (${percent.format(s.share)})`);
      const bar = segments.map((s, i) =>
        `<span class="topic-swatch" data-tone="${s.tone}" style="width:${s.share * 100}%" title="${esc(descriptions[i]!)}"></span>`).join("");
      const platforms = Object.entries(month.byPlatform).filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([platform, count]) => `${esc(PLATFORM_LABELS[platform as Platform] ?? platform)} ${percent.format(count / month.total)}`).join(" · ");
      return `<li class="topic-month">
        <time datetime="${key}">${monthName}</time>
        <div class="topic-bar" role="img" aria-label="${esc([name(key), ...(descriptions.length ? descriptions : [copy.noHistory])].join(" · "))}">${bar}</div>
        <div class="topic-meta"><span>${esc(copy.platforms)} · ${platforms || "—"}</span><span>${esc(copy.aiMedia)} · ${esc(number.format(month.aiMedia))}</span></div>
      </li>`;
    }).join("");

    const visibleSelection = months.some(({ month }) => month === detailMonth.value) ? detailMonth.value : latest.month;
    detailMonth.innerHTML = months.map(({ month }) =>
      `<option value="${month}"${month === visibleSelection ? " selected" : ""}>${esc(name(month))}</option>`).join("");
    renderDetails();
  }

  async function load() {
    const current = ++request;
    const length = Number(range.value);
    const now = new Date();
    const keys = Array.from({ length }, (_, i) => monthKey(i + 1 - length, now));
    summary.hidden = stats.hidden = details.hidden = true;
    status.textContent = copy.loading;
    try {
      // The background returns recorded months. Fetch one extra for comparison, then apply calendar bounds.
      const months = hasChrome ? await send({ type: "fedo/getTopicHistory", months: length + 1 }) : demoHistory(now);
      if (current !== request) return;
      history = new Map(months.map((month) => [month.month, month]));
      renderMonths(keys);
    } catch {
      if (current === request) status.textContent = copy.unavailable;
    }
  }

  el("topicDismiss").addEventListener("click", () => { summaryDismissed = true; summary.hidden = true; range.focus(); });
  detailMonth.addEventListener("change", renderDetails);
  range.addEventListener("change", () => void load());
  void load();

  return {
    setLang(next: Lang) {
      if (next === lang) return;
      lang = next;
      copy = COPY[lang];
      formats();
      staticTexts();
      if (shownKeys) renderMonths(shownKeys);
    },
  };
}
