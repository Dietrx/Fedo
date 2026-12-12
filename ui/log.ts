/**
 * The analysis log: one entry per analyzed post, newest first, kept in chrome.storage.local under a UI-owned key.
 * Written by the overlay (content script), read by the dashboard page. No contract change needed.
 * The overlay only knows the item id, the anchor element and the result, so author/text are read
 * best-effort from the anchor for display; a FeedItem passed to render() would make this exact (proposal in UPDATE.md).
 * A second key holds the advertising record: the entries that carry `ad` (at most 300), written in the same call as the log.
 */
import type { AnalysisResult, IntensityLevel, ItemMeta, Platform, PostKind, SignalKey } from "@contracts";
import { validFilterHits, type FilterKey } from "@contracts";
import { isTopic, rankSignals } from "./theme";

export interface LogEntry {
  id: string;
  platform: Platform;
  handle: string;
  displayName?: string;
  url?: string;
  /** first ~160 chars of the post text */
  text: string;
  /** when it was analyzed, ms since epoch */
  ts: number;
  overall?: { level: IntensityLevel; score: number };
  /** topics ≥ 0.5, then the ranked techniques: always the top five (however low, like the card shows them), then anything else ≥ 0.3. At most 6. */
  signals: { key: SignalKey; score: number; evidence?: string }[];
  explanation?: string;
  /** the same explanation per UI language (newer entries only) */
  explanations?: Partial<Record<string, string>>;
  /** the result carries a slop notice (`result.slop`): a pattern of the post's form, never a statement about its author */
  slop: boolean;
  /** only with `slop`: the notice has separate evidence that AI was involved (`result.slop.ai`) */
  slopAi?: boolean;
  /** Contra: a possible scam-link / slop-link pattern was found (from `result.link`; what the page did with it: collapse or hint) */
  link?: { action: "block" | "hint"; kind: "scam" | "slop" };
  /** Contra: advertising seen in the post (from `result.ad.kind`) */
  ad?: "labelled" | "hidden" | "open";
  /** only with `ad`: the notice rests on an AI model's answer alone (`result.ad.provider === "model"`): the dashboard words it as an estimate */
  adModel?: boolean;
  /** only with `ad: "labelled"`: who marked it (from `result.ad.by`). Entries logged before this field existed do not have it. */
  adBy?: "platform" | "author";
  /** only with `ad: "hidden"`: what was found (from `result.ad.pattern`) */
  adPattern?: "personal_recommendation" | "paid_links";
  /** only with `ad`: the label or the commercial tie in the item's own words (from `result.ad.evidence`), trimmed, at most 80 characters. Never translated. */
  adEvidence?: string;
  /** Contra: how the post is written (from `result.postKind.key`) */
  postKind?: PostKind;
  /** Contra: content-filter categories the post matched (from `result.filter`), whether or not the reader's switch was on. Entries logged before this field existed do not have it. */
  filter?: FilterKey[];
}

const KEY = "fedo.ui.log";
const CAP = 500;
/** The advertising record: the entries that carry `ad`, kept apart so that advertising does not fall out of the log after 500 ordinary posts. */
const ADS_KEY = "fedo.ui.ads";
const ADS_CAP = 300;
const EVIDENCE_MAX = 80;
const storage = () => (typeof chrome !== "undefined" && chrome.storage?.local ? chrome.storage.local : null);
const list = (v: unknown): LogEntry[] => (Array.isArray(v) ? (v as LogEntry[]) : []);

export async function loadLog(): Promise<LogEntry[]> {
  const s = storage();
  if (!s) return [];
  const got = await s.get(KEY);
  return (got[KEY] as LogEntry[] | undefined) ?? [];
}

/** The advertising record, newest first. Advertising logged before this store existed is only in the log: see `adRecord`. */
export async function loadAds(): Promise<LogEntry[]> {
  const s = storage();
  if (!s) return [];
  return list((await s.get(ADS_KEY))[ADS_KEY]);
}

/**
 * Both lists after `entry` was analysed (no storage, for the write below and for tests). Each list holds an id once, newest first.
 * An entry whose result no longer has `ad` (the post was analysed again) leaves the advertising record.
 */
export function withEntry(log: readonly LogEntry[], ads: readonly LogEntry[], entry: LogEntry): { log: LogEntry[]; ads: LogEntry[] } {
  const rest = ads.filter((e) => e.id !== entry.id);
  return {
    log: [entry, ...log.filter((e) => e.id !== entry.id)].slice(0, CAP),
    ads: (entry.ad ? [entry, ...rest] : rest).slice(0, ADS_CAP),
  };
}

// ── writing: collected per page, written at most every FLUSH_MS ─────────────────────────────────────────
// Both lists are read and written whole, and every write goes with its old and new value to every open tab. Once per post
// that was about 1.5 MB in and 0.6 MB out on the page's main thread. So the entries of this page wait in `buffer` and go in
// ONE read and ONE write, at most once per FLUSH_MS: the first entry after a quiet spell is written with the next task (all
// entries that arrive together share that write), later ones when FLUSH_MS have passed since the last write. Also written
// when the page is hidden or left (see `leave`), and when `flushLog()` is called.
// Two tabs that write at the very same moment can still drop each other's entries (each writes the lists whole); with one
// write per tab every few seconds that window is small. Only one writer for all tabs (the background) would close it.

/** at most one write per this many ms */
export const FLUSH_MS = 5000;
/** entries of this page that wait for the next write, in arrival order; a later entry for the same id replaces the earlier one */
const buffer = new Map<string, LogEntry>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** when this page last wrote (Date.now()) */
let lastWrite = -Infinity;
let hooked = false;
/** Writes of one page run one after the other: two writes that overlap would read the same lists, and the second would drop the first one's entries. */
let queue: Promise<void> = Promise.resolve();
/** writes of this page that were started and have not finished */
let busy = 0;
/**
 * Both lists as this page last read or wrote them, kept current by storage.onChanged (every write by any page reaches every
 * page that listens, this one included). Unknown until this page's first write. Used only by `leave`.
 */
let stored: { log: LogEntry[]; ads: LogEntry[] } | undefined;

function stopTimer(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

/** All `entries` in ONE read of both keys and ONE write of both keys (the log and the advertising record never disagree about an entry). */
async function writeAll(entries: readonly LogEntry[]): Promise<void> {
  const s = storage();
  if (!s) return;
  const got = await s.get([KEY, ADS_KEY]);
  let log = list(got[KEY]);
  // the first write after this store was introduced: advertising that is still in the log moves over
  let ads = Array.isArray(got[ADS_KEY]) ? (got[ADS_KEY] as LogEntry[]) : log.filter((e) => e.ad);
  for (const entry of entries) ({ log, ads } = withEntry(log, ads, entry));
  stored = { log, ads };
  await s.set({ [KEY]: log, [ADS_KEY]: ads });
}

/**
 * Runs `task` after every write that was started before it. The queue never breaks: a failed write is logged and its entries
 * are dropped. The promise returned is the task's own and rejects when the task fails (`clearLog` hands that on to its caller).
 */
function enqueue(task: () => Promise<void>): Promise<void> {
  busy++;
  const done = queue.then(task).finally(() => { busy--; });
  queue = done.catch((e) => console.debug("[fedo] analysis log not written", String((e as Error)?.message ?? e)));
  return done;
}

/**
 * The page is hidden or left: what waits is written now. A read at this point may never be answered (a closed tab's context goes
 * away first) and the write after it would never be sent. So when this page knows the stored lists (`stored`) and none of its
 * own writes is under way, the waiting entries are merged into that copy and go out in ONE write that is sent within this event.
 * Otherwise they go on the queue as usual; if the page goes away first, those entries and the write under way are lost.
 * A write that another tab made a moment ago and whose change event has not reached this page yet is overwritten (the same small
 * window as two tabs writing at once, see above).
 */
function leave(): void {
  const s = storage();
  if (!s || !buffer.size) return;
  if (!stored || busy) return void flushLog();
  stopTimer();
  let { log, ads } = stored;
  for (const entry of buffer.values()) ({ log, ads } = withEntry(log, ads, entry));
  buffer.clear();
  lastWrite = Date.now();
  stored = { log, ads };
  const sent = s.set({ [KEY]: log, [ADS_KEY]: ads }); // the request leaves now, not after a later answer
  void enqueue(() => sent); // later writes of this page wait for it; a failure is logged by the queue
}

/**
 * `leave` on hide and on pagehide, and the change events that keep `stored` current. A clear in another page (the dashboard
 * writes an empty log) drops what waits here, so posts seen before the clear do not come back a few seconds after it.
 * Registered once, on the first append.
 */
function hook(): void {
  if (hooked) return;
  hooked = true;
  try {
    if (typeof window !== "undefined") window.addEventListener?.("pagehide", leave);
    if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", () => { if (document.hidden) leave(); });
  } catch { /* no page: the timer still writes */ }
  try {
    chrome.storage.onChanged?.addListener((changes, area) => {
      if (area !== "local") return;
      const log = changes[KEY], ads = changes[ADS_KEY];
      if (log && (ads || stored)) stored = { log: list(log.newValue), ads: ads ? list(ads.newValue) : stored!.ads };
      else if (ads && stored) stored = { log: stored.log, ads: list(ads.newValue) };
      if (Array.isArray(log?.newValue) && log.newValue.length === 0) {
        buffer.clear();
        stopTimer();
      }
    });
  } catch { /* no change events: a clear elsewhere is not seen here */ }
}

/**
 * Takes the entry for the next write and returns at once (already resolved). Without an extension context nothing is kept.
 * ONE timer at a time: it fires FLUSH_MS after the last write (at once after a quiet spell), or earlier when the page is
 * hidden or left (see `leave`).
 */
export function appendLog(entry: LogEntry): Promise<void> {
  if (!storage()) return Promise.resolve();
  buffer.delete(entry.id); // the later entry takes the later place
  buffer.set(entry.id, entry);
  hook();
  timer ??= setTimeout(() => {
    timer = undefined;
    void flushLog();
  }, Math.max(0, lastWrite + FLUSH_MS - Date.now()));
  return Promise.resolve();
}

/** Writes every waiting entry now, in one read and one write. Resolves when that write (and every one before it) is done; never rejects. */
export function flushLog(): Promise<void> {
  stopTimer();
  if (!buffer.size) return queue;
  const entries = [...buffer.values()];
  buffer.clear();
  lastWrite = Date.now();
  void enqueue(() => writeAll(entries)); // a failure is logged by the queue
  return queue;
}

/** Empties the log and the advertising record; entries of this page that still wait are dropped first. Rejects when the write fails. */
export function clearLog(): Promise<void> {
  buffer.clear();
  stopTimer();
  return enqueue(async () => {
    await storage()?.set({ [KEY]: [], [ADS_KEY]: [] });
  });
}

function onKeyChange(key: string, cb: (entries: LogEntry[]) => void): () => void {
  const s = storage();
  if (!s || !chrome.storage.onChanged) return () => {};
  const h = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && changes[key]) cb(list(changes[key].newValue));
  };
  chrome.storage.onChanged.addListener(h);
  return () => chrome.storage.onChanged.removeListener(h);
}
export const onLogChange = (cb: (log: LogEntry[]) => void): (() => void) => onKeyChange(KEY, cb);
/** Like `onLogChange`, for the advertising record. Both keys are written together, so both listeners fire for one append. */
export const onAdsChange = (cb: (ads: LogEntry[]) => void): (() => void) => onKeyChange(ADS_KEY, cb);

// ── the advertising record as the dashboard reads it ──────────────────────────────────────

/**
 * How an entry counts in the dashboard's advertising section: marked by the platform (or site), marked in the post by its author,
 * hidden advertising, an open sales pitch. "labelled" = an older entry that did not record who marked it.
 */
export type AdKindKey = "platform" | "author" | "labelled" | "hidden" | "open";
export const AD_KIND_KEYS: readonly AdKindKey[] = ["platform", "author", "labelled", "hidden", "open"];
export const adKindOf = (e: Pick<LogEntry, "ad" | "adBy">): AdKindKey | undefined =>
  e.ad === "hidden" || e.ad === "open" ? e.ad : e.ad === "labelled" ? (e.adBy === "platform" || e.adBy === "author" ? e.adBy : "labelled") : undefined;

/**
 * What the dashboard lists: the advertising record plus advertising that is only in the log (logged before the record existed).
 * Per id the newer entry wins, and one that no longer carries advertising drops out. Newest first.
 */
export function adRecord(ads: readonly LogEntry[], log: readonly LogEntry[]): LogEntry[] {
  const by = new Map<string, LogEntry>();
  for (const e of [...list(ads), ...list(log)]) {
    const cur = by.get(e.id);
    if (!cur || e.ts > cur.ts) by.set(e.id, e);
  }
  return [...by.values()].filter((e) => adKindOf(e) !== undefined).sort((a, b) => b.ts - a.ts);
}

/**
 * What "Export JSON" writes: the log from `from` on (ms since epoch), plus the advertising of the record that has already left
 * the log, so the file holds every advertising post the page lists for that time. Newest first.
 */
export function exportEntries(log: readonly LogEntry[], ads: readonly LogEntry[], from: number): LogEntry[] {
  const inLog = new Set(list(log).map((e) => e.id));
  const gone = adRecord(ads, []).filter((e) => !inLog.has(e.id));
  return [...list(log), ...gone].filter((e) => e.ts >= from).sort((a, b) => b.ts - a.ts);
}

/** Per kind: how many entries, and how many of those rest on an AI model's answer alone (`adModel`). */
export function adCounts(entries: readonly LogEntry[]): Record<AdKindKey, { n: number; model: number }> {
  const out = Object.fromEntries(AD_KIND_KEYS.map((k) => [k, { n: 0, model: 0 }])) as Record<AdKindKey, { n: number; model: number }>;
  for (const e of entries) {
    const k = adKindOf(e);
    if (!k) continue;
    out[k].n++;
    if (e.adModel === true) out[k].model++;
  }
  return out;
}

/** Advertising of one account, or of one news site (its host name). */
export interface AdGroup {
  /** platform and handle: the same name on two platforms is two accounts */
  key: string;
  platform: Platform;
  handle: string;
  /** of the newest post; never for a news site, where it is the byline of one article */
  displayName?: string;
  n: number;
  /** when the newest of its posts was analysed */
  last: number;
  /** the kinds that occurred, in the order of AD_KIND_KEYS */
  kinds: { kind: AdKindKey; n: number; model: number }[];
  /** topic signals (≥ 0.5) of its posts, most frequent first */
  topics: { key: SignalKey; n: number }[];
  /** newest first */
  posts: LogEntry[];
}

/** What `authorFrom` stores when neither the scraper nor the page named the account. */
export const UNKNOWN_HANDLE = "unknown";

/**
 * Groups advertising entries by who posted them: most frequent first, then the most recent.
 * An entry whose account could not be read is a group of its own: several accounts nobody could name are not one advertiser.
 */
export function groupAds(entries: readonly LogEntry[]): AdGroup[] {
  const by = new Map<string, LogEntry[]>();
  for (const e of entries) {
    if (!adKindOf(e)) continue;
    const key = e.handle === UNKNOWN_HANDLE ? `${e.platform}:${e.handle}:${e.id}` : `${e.platform}:${e.handle}`;
    by.set(key, [...(by.get(key) ?? []), e]);
  }
  return [...by.entries()].map(([key, unsorted]): AdGroup => {
    const posts = [...unsorted].sort((a, b) => b.ts - a.ts);
    const newest = posts[0]!;
    const counts = adCounts(posts);
    const topics = new Map<SignalKey, number>();
    for (const e of posts) for (const s of e.signals ?? []) if (isTopic(s.key) && s.score >= 0.5) topics.set(s.key, (topics.get(s.key) ?? 0) + 1);
    return {
      key, platform: newest.platform, handle: newest.handle,
      displayName: newest.platform === "web" ? undefined : newest.displayName,
      n: posts.length, last: newest.ts,
      kinds: AD_KIND_KEYS.filter((k) => counts[k].n > 0).map((k) => ({ kind: k, ...counts[k] })),
      topics: [...topics.entries()].map(([k, n]) => ({ key: k, n })).sort((a, b) => b.n - a.n),
      posts,
    };
  }).sort((a, b) => b.n - a.n || b.last - a.last || (a.key < b.key ? -1 : 1));
}

/** Only http(s) URLs may reach the dashboard page (an extension page): anything else from the host DOM is dropped. */
export function safeHttpUrl(u: string | undefined | null): string | undefined {
  if (!u) return undefined;
  try { const p = new URL(u); return p.protocol === "https:" || p.protocol === "http:" ? p.href : undefined; } catch { return undefined; }
}

/** "www.example.org" → "example.org". Only for web items; reads `location` and nothing else. */
const pageHost = (): string => {
  try { return (typeof location !== "undefined" ? location.hostname : "").replace(/^www\./, ""); } catch { return ""; }
};

/**
 * Author of a post, read best-effort from its DOM element (X: data-testid="User-Name" = "Name\n@handle"; TikTok: data-e2e).
 * Web items (`itemId` starts with "web:"): the page's host name stands in for the author.
 * For every other id only `anchor.querySelector` is used (the dashboard test passes a three-member fake anchor).
 * `meta` (what the scraper knows, sent by the glue) wins when it carries a handle: logged-out X has no test ids to read.
 */
export function authorFrom(anchor: HTMLElement, itemId?: string, meta?: ItemMeta): { handle: string; displayName?: string } {
  const known = typeof meta?.handle === "string" ? meta.handle.trim().replace(/^@/, "") : "";
  if (known) return { handle: known, displayName: typeof meta?.displayName === "string" && meta.displayName.trim() ? meta.displayName.trim() : undefined };
  if (itemId?.startsWith("web:")) return { handle: pageHost() || UNKNOWN_HANDLE };
  const q = (sel: string) => anchor.querySelector<HTMLElement>(sel)?.innerText?.trim() ?? "";
  const userBlock = q('[data-testid="User-Name"]') || q('[data-e2e="video-author-uniqueid"]') || q('[data-e2e="browse-username"]') || q(".author");
  const handle = (/@([A-Za-z0-9_.]+)/.exec(userBlock)?.[1] ?? userBlock.split("\n")[0] ?? "").trim() || UNKNOWN_HANDLE;
  const displayName = userBlock.includes("\n") ? userBlock.split("\n")[0]?.trim() : undefined;
  return { handle, displayName };
}

/**
 * Link to a post, best effort: X ids map to a status URL, TikTok has a /video/ link inside the post. Only http(s).
 * Web items: a teaser card (`web:c…`) links to its first `a[href]`, everything else is the page itself.
 */
export function postUrl(itemId: string, anchor: HTMLElement): string | undefined {
  const [platform, postId = ""] = itemId.split(":") as [Platform, string?];
  if (platform === "web") {
    const card = itemId.startsWith("web:c") ? safeHttpUrl(anchor.querySelector<HTMLAnchorElement>("a[href]")?.href) : undefined;
    try { return card ?? safeHttpUrl(typeof location !== "undefined" ? location.href : undefined); } catch { return card; }
  }
  return platform === "x" ? (/^\d+$/.test(postId) ? `https://x.com/i/status/${postId}` : undefined) :
    safeHttpUrl(anchor.querySelector<HTMLAnchorElement>('a[href*="/video/"]')?.href);
}

/** Build a log entry from what the overlay has: the id, the post's DOM element and the result. */
export function entryFrom(itemId: string, anchor: HTMLElement, r: AnalysisResult, slop: boolean, meta?: ItemMeta): LogEntry {
  const platform = itemId.split(":")[0] as Platform;
  const q = (sel: string) => anchor.querySelector<HTMLElement>(sel)?.innerText?.trim() ?? "";
  const { handle, displayName } = authorFrom(anchor, itemId, meta);
  const known = typeof meta?.text === "string" ? meta.text.trim() : "";
  const body = known || q('[data-testid="tweetText"]') || q('[data-e2e="video-desc"]') || q('[data-e2e="browse-video-desc"]') || anchor.innerText || anchor.textContent || "";
  const url = safeHttpUrl(typeof meta?.url === "string" ? meta.url : undefined) ?? postUrl(itemId, anchor);
  // the label or commercial tie as it stood in the item; a cut never leaves half a surrogate pair at the end
  const adEvidence = typeof r.ad?.evidence === "string" ? r.ad.evidence.trim().slice(0, EVIDENCE_MAX).replace(/[\uD800-\uDBFF]$/, "").trim() : "";
  const filterKeys = validFilterHits(r.filter).map((h) => h.key);
  return {
    id: itemId, platform, handle, displayName, url,
    text: body.replace(/\s+/g, " ").slice(0, 160),
    ts: Date.now(),
    overall: r.overall,
    signals: [...r.signals.filter((s) => isTopic(s.key) && s.score >= 0.5), ...rankSignals(r.signals).filter((s, i) => i < 5 || s.score >= 0.3)].slice(0, 6).map(({ key, score, evidence }) => ({ key, score, evidence })),
    explanation: r.explanation,
    explanations: r.explanations,
    slop,
    ...(r.slop ? { slopAi: r.slop.ai === true } : {}),
    // the three Contra fields come from the result only, and only when the analyzer sent them
    ...(r.link ? { link: { action: r.link.action, kind: r.link.kind } } : {}),
    ...(r.ad ? { ad: r.ad.kind } : {}),
    ...(r.ad && r.ad.provider === "model" && r.ad.kind !== "open" && r.ad.by !== "platform" ? { adModel: true } : {}),
    ...(r.ad && (r.ad.by === "platform" || r.ad.by === "author") ? { adBy: r.ad.by } : {}),
    ...(r.ad && (r.ad.pattern === "personal_recommendation" || r.ad.pattern === "paid_links") ? { adPattern: r.ad.pattern } : {}),
    ...(r.ad && adEvidence ? { adEvidence } : {}),
    ...(r.postKind ? { postKind: r.postKind.key } : {}),
    ...(filterKeys.length ? { filter: filterKeys } : {}),
  };
}
