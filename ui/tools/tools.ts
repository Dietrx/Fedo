/**
 * The tools page (tools.html, opened in a tab from the popup): "Fact-check a link or a sentence" and "Check a picture for AI".
 * It lives in a tab, not in the popup, because a popup closes as soon as a file dialog or a drag takes the focus.
 *
 * What each tool really does:
 *   a sentence → one fact-check against web sources (Cloud mode only), shown in the same card as on a post
 *   a link     → the background OPENS it in a new tab. Where Contra runs by itself it marks the techniques there; this page checks nothing itself
 *   a picture  → a reduced copy goes to the picture check; the original bytes (≤ 10 MB) go along so the file's own origin data can be read
 * Nothing is stored: a new input replaces the old result. Every path ends in a visible sentence.
 */
import { featuresOf, type FactCheckRequest, type FactCheckResult, type PictureCheck, type Settings } from "@contracts";
import { send } from "@contracts/messages";
import { announceText, factCheckCardHtml, runCheck, type FcState } from "../factcheck-card";
import { esc } from "../html";
import { applyI18n, browserLang, resolveLang, t, type Lang, type StrKey } from "../i18n";
import { PICTURE_SECONDS } from "../picture-lines";
import { loadPrefs, onStorageChange, type UiPrefs } from "../prefs";
import { OVERLAY_CSS } from "../styles";
import { resolveTheme, themeCss } from "../theme";
import { bytesToBase64, fitSize, lineText, parseInput, pictureLines } from "./tools-logic";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const LOG = "[fedo:tools]";
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: themeCss(":root") }));

let lang: Lang = browserLang();
let prefs: UiPrefs | undefined;
let settings: Settings | undefined;
const systemDark = () => matchMedia("(prefers-color-scheme: dark)").matches;
const themeId = () => resolveTheme(prefs?.theme ?? "system", prefs?.colorBlind ?? false, systemDark());
const isCloud = () => settings?.mode === "cloud";

// ── the fact-check card ─────────────────────────────────────────────────────────────────
/**
 * The card of ui/factcheck-card.ts on this page. Its sheet (OVERLAY_CSS) is written for shadow roots (`:host { all: initial }`),
 * so the card gets its own shadow root; the countdown, retry and close are wired here (in the feed the overlay does that).
 */
function factCheckPanel(mount: HTMLElement, o: { check: (req: FactCheckRequest) => Promise<FactCheckResult>; onDone: (r: FactCheckResult) => void; onClose: () => void }) {
  const KEY = "tools";
  let host: HTMLElement | undefined, root: ShadowRoot | undefined;
  let claim = "";
  let fc: FcState | undefined;
  /** every start and every close gets a new number: an answer that arrives for an older one is dropped */
  let run = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const stopTimer = () => { if (timer !== undefined) clearInterval(timer); timer = undefined; };
  const tick = () => root?.querySelectorAll<HTMLElement>("[data-fc-deadline]").forEach((el) =>
    (el.textContent = t(lang, "fc.left", { s: Math.max(0, Math.ceil((Number(el.dataset.fcDeadline) - Date.now()) / 1000)) })));

  function render() {
    if (!fc) return;
    if (!host || !root) {
      host = document.createElement("div");
      root = host.attachShadow({ mode: "open" });
      mount.textContent = "";
      mount.appendChild(host);
    }
    const hadFocus = !!root.activeElement;
    host.dataset.theme = themeId();
    root.innerHTML = `<style>${OVERLAY_CSS}</style>${factCheckCardHtml(KEY, claim, fc, lang, { showClaim: true })}`;
    root.querySelector("[data-fc-close]")?.addEventListener("click", close);
    // a check costs money: only a real click of the reader may start it again, never a click made by script
    root.querySelector("[data-fc-retry]")?.addEventListener("click", (ev) => { if (ev.isTrusted) start(claim); });
    if (hadFocus) root.querySelector<HTMLElement>("[data-fc-close]")?.focus();
  }
  function start(text: string) {
    const id = ++run;
    stopTimer();
    claim = text;
    fc = { status: "pending", startedAt: Date.now() };
    render();
    timer = setInterval(tick, 1000);
    // runCheck never rejects: a timeout and an error come back as a result
    void runCheck(o.check, { claim: text, lang }).then((result) => {
      if (id !== run) return;
      stopTimer();
      fc = { status: "done", result };
      render();
      o.onDone(result);
    });
  }
  function close() {
    run++;
    stopTimer();
    fc = undefined;
    host?.remove();
    host = root = undefined;
    o.onClose();
  }
  return {
    start, close, /** theme or language changed */ refresh: render, isOpen: () => !!fc,
    /** the sentence whose check is still running, if any */
    pending: () => (fc?.status === "pending" ? claim : undefined),
  };
}

// ── card 1: a link or a sentence ────────────────────────────────────────────────────────
const linkInput = $<HTMLInputElement>("linkInput"), linkGo = $<HTMLButtonElement>("linkGo"), linkResult = $("linkResult");
/** the sentence under the input, kept as a key so it follows a language change */
let linkMsg: StrKey | undefined;
let linkSpoken = "";
function renderLinkMsg() {
  linkResult.innerHTML = linkMsg ? `<p class="msg">${esc(t(lang, linkMsg))}</p>` : linkSpoken ? `<span class="sr">${esc(linkSpoken)}</span>` : "";
}
const say = (key: StrKey | undefined) => { linkMsg = key; linkSpoken = ""; renderLinkMsg(); };

const panel = factCheckPanel($("linkCard"), {
  check: (req) => send({ type: "fedo/factCheck", req }),
  // the card sits outside the status region (its countdown would be read out every second): the outcome is announced once
  onDone: (r) => { linkSpoken = announceText(r, lang); renderLinkMsg(); },
  onClose: () => { say(undefined); linkInput.focus(); },
});

async function checkClaim(text: string) {
  try {
    settings = await send({ type: "fedo/getSettings" });
  } catch (e) {
    console.error(LOG, e);
    return say("fc.error");
  }
  renderPrivacy();
  if (settings.enabled === false) return say("tools.pic.why.off");
  if (!featuresOf(settings).factCheck) return say("fc.off");
  if (settings.mode !== "cloud") return say("fc.needsCloud"); // Local mode: explained, nothing is sent
  say(undefined);
  panel.start(text);
}

async function openLink(url: string) {
  try {
    // the background opens the tab; it asks the browser for no new permission
    const r = await send({ type: "fedo/checkLink", url });
    if (r.opened) return say(r.started === false ? "tools.link.openedOnly" : "tools.link.opened");
    say(r.reason === "bad-url" ? "tools.link.bad" : r.reason === "off" ? "tools.pic.why.off" : r.reason === "feature-off" ? "tools.link.featureOff" : "fc.error");
  } catch (e) {
    console.error(LOG, e);
    say("fc.error");
  }
}

/** one go() at a time: the button AND the Enter key ask this flag (a disabled button does not stop the Enter key) */
let busy = false;
async function go() {
  if (busy) return;
  const input = parseInput(linkInput.value);
  if (input.kind === "empty") return;
  // a check costs money: the same sentence is not sent again while its answer is still on the way
  if (input.kind === "claim" && panel.pending() === input.text) return;
  if (panel.isOpen()) panel.close();
  // one token that is no link Contra can open ("htps://…", "chrome://…", "3.5"): said here, nothing is sent
  if (input.kind === "bad-url") return say("tools.link.bad");
  busy = true;
  linkGo.disabled = true;
  try {
    if (input.kind === "url") await openLink(input.url);
    else await checkClaim(input.text);
  } finally {
    busy = false;
    linkGo.disabled = false;
  }
}
linkGo.addEventListener("click", () => void go());
// a held-down Enter key repeats: only the first press counts
linkInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); if (!ev.repeat) void go(); } });

// ── card 2: a picture ───────────────────────────────────────────────────────────────────
const PREVIEW_EDGE = 1024;
const ORIGINAL_MAX = 10 * 1024 * 1024;
const picDrop = $<HTMLButtonElement>("picDrop"), picFile = $<HTMLInputElement>("picFile"), picResult = $("picResult");

/** What the picture card shows right now. Kept as data so a language change re-words it without a second check. */
interface PicView {
  preview?: string; sending?: boolean;
  /** with `sending` in Cloud mode: the end of the check's countdown (the same 10 s as the pill on a page), sent along as `deadlineAt` */
  deadlineAt?: number;
  failed?: StrKey; check?: PictureCheck;
  /** the original bytes were not sent: the file is over the limit ("size"), or the message with them was rejected ("rejected") */
  tooLarge?: "size" | "rejected";
}
let pic: PicView | undefined;
let picRun = 0;
/** the countdown under "An AI model is looking…": one text node per second, stopped by the next view */
let picTimer: ReturnType<typeof setInterval> | undefined;
const secondsTo = (at: number) => Math.max(0, Math.ceil((at - Date.now()) / 1000));
const leftText = (at: number) => t(lang, "fc.left", { s: secondsTo(at) });
/** the keys of the three outcomes of a reader-started check (`PictureCheck.answer`): that line is the headline */
const HEADLINES = new Set<StrKey>(["pc.yes", "pc.probably", "pc.cannot"]);

function renderPicture() {
  if (!pic) { picResult.innerHTML = ""; return; }
  const p = (cls: string, s: string) => `<p class="${cls}">${esc(s)}</p>`;
  const parts: string[] = [];
  if (pic.preview) parts.push(`<img class="prev" src="${esc(pic.preview)}" alt="" />`);
  if (pic.sending) parts.push(`<p class="pl none">${esc(t(lang, "tools.pic.sending"))}${pic.deadlineAt ? ` <span data-pic-left>${esc(leftText(pic.deadlineAt))}</span>` : ""}</p>`);
  if (pic.failed) parts.push(p("pl none", t(lang, pic.failed)));
  if (pic.check) {
    let headline = false;
    for (const line of pictureLines(pic.check, lang)) {
      // `where`, `what`, `mark`, `tool`, `quote`, `description` and `text` come from the model, the post or the file: text only, escaped
      const { text, note } = lineText(line, lang);
      // the headline of a reader-started check (one of three outcomes) stands out
      if (!headline && HEADLINES.has(line.key)) {
        headline = true;
        parts.push(`<p class="pl ${line.tone}"><strong>${esc(text)}</strong></p>`);
      } else parts.push(p(`pl ${line.tone}`, text));
      if (note) parts.push(p("note", note));
    }
  }
  // The original bytes were not read, so there is no origin row: say so, also when no model looked (Local mode would otherwise
  // claim "Contra reads what the file itself says"). "…the picture itself was still checked" is only true when a model looked.
  if (pic.tooLarge && pic.check && !pic.check.origin) {
    const answer = pic.check.answer;
    const looked = answer ? (Array.isArray(answer.looks) ? answer.looks : []).some((l) => l?.result !== "no_answer") : pic.check.estimate !== "not_checked";
    if (pic.tooLarge === "size") parts.push(p("pl none", `${t(lang, "tools.pic.tooLargeOrigin")}${looked ? ` ${t(lang, "tools.pic.stillChecked")}` : ""}`));
    else parts.push(p("pl none", t(lang, looked ? "tools.pic.tooLarge" : "tools.pic.tooLargePlain")));
  }
  picResult.innerHTML = parts.join("");
}
function showPicture(view: PicView) {
  pic = view;
  if (picTimer !== undefined) clearInterval(picTimer);
  picTimer = undefined;
  renderPicture();
  const end = view.sending ? view.deadlineAt : undefined;
  if (end === undefined) return;
  picTimer = setInterval(() => {
    const el = picResult.querySelector("[data-pic-left]");
    if (el) el.textContent = leftText(end);
    if (secondsTo(end) === 0 && picTimer !== undefined) { clearInterval(picTimer); picTimer = undefined; }
  }, 1000);
}
function renderPrivacy() { $("picPrivacy").hidden = !isCloud(); }

/** The reduced JPEG copy the model looks at. Rejects when the browser cannot decode the file. */
async function previewOf(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const { w, h } = fitSize(bitmap.width, bitmap.height, PREVIEW_EDGE);
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d canvas");
  ctx.fillStyle = "#fff"; // JPEG has no transparency: without this, see-through areas turn black
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

async function checkPictureFile(file: File) {
  const id = ++picRun;
  const stale = () => id !== picRun;
  if (file.type && !file.type.startsWith("image/")) return showPicture({ failed: "tools.pic.why.bad-file" });
  let preview: string;
  try {
    preview = await previewOf(file);
  } catch (e) {
    console.debug(LOG, "picture not decoded", e);
    if (!stale()) showPicture({ failed: "tools.pic.why.bad-file" });
    return;
  }
  if (stale()) return;
  // "An AI model is looking…" is only true in Cloud mode; in Local mode the answer (origin data only) is there at once.
  // Cloud mode counts down the check's deadline, as the pill on a page does; the answerer gets the same end (`deadlineAt`).
  const deadlineAt = isCloud() ? Date.now() + PICTURE_SECONDS * 1000 : undefined;
  showPicture({ preview, sending: isCloud(), deadlineAt });
  const ends = deadlineAt !== undefined ? { deadlineAt } : {};

  let original: string | undefined;
  let tooLarge: PicView["tooLarge"] = file.size > ORIGINAL_MAX ? "size" : undefined;
  if (!tooLarge) {
    try { original = bytesToBase64(new Uint8Array(await file.arrayBuffer())); } catch (e) { console.debug(LOG, "original bytes not read: no origin row", e); }
  }
  let check: PictureCheck | undefined;
  try {
    // `explain`: the reader started this check; the answer carries the three outcomes and the lines of the Details card
    check = await send({ type: "fedo/checkPicture", picture: { preview, original, lang, explain: true, ...ends } });
    console.debug(LOG, "picture check:", original ? "sent with the original bytes" : "sent as the reduced copy only");
  } catch (e) {
    // UNVERIFIED: how large one extension message may be. A rejected call with the original bytes is tried once more without them.
    console.debug(LOG, "picture check: rejected", original ? "with the original bytes, trying the reduced copy only" : "(reduced copy only)", e);
    if (original) {
      tooLarge = "rejected";
      try { check = await send({ type: "fedo/checkPicture", picture: { preview, lang, explain: true, ...ends } }); } catch (e2) { console.error(LOG, e2); }
    }
  }
  if (stale()) return;
  if (!check || typeof check !== "object") return showPicture({ preview, failed: "tools.pic.why.no-answer" });
  showPicture({ preview, check, tooLarge });
}

const firstFile = (list: FileList | null | undefined): File | undefined => (list && list.length ? list[0] ?? undefined : undefined);
picDrop.addEventListener("click", () => picFile.click());
picFile.addEventListener("change", () => {
  const f = firstFile(picFile.files);
  picFile.value = ""; // the same file can be chosen again
  if (f) void checkPictureFile(f);
});
// A file dropped anywhere on the page is taken (and the tab must not navigate to it). UNVERIFIED: drag and paste in Comet.
const carriesFiles = (ev: DragEvent) => !!ev.dataTransfer && [...ev.dataTransfer.types].includes("Files"); // dragged text still goes into the input
document.addEventListener("dragover", (ev) => { if (!carriesFiles(ev)) return; ev.preventDefault(); picDrop.classList.add("over"); });
document.addEventListener("dragleave", () => picDrop.classList.remove("over"));
document.addEventListener("drop", (ev) => {
  if (!carriesFiles(ev)) return;
  ev.preventDefault();
  picDrop.classList.remove("over");
  const f = firstFile(ev.dataTransfer?.files);
  if (f) void checkPictureFile(f);
});
document.addEventListener("paste", (ev) => {
  const f = firstFile(ev.clipboardData?.files);
  if (!f) return; // pasted text goes into the input as usual
  ev.preventDefault();
  void checkPictureFile(f);
});

// ── language, theme, settings, the hash ─────────────────────────────────────────────────
function applyPrefs(p: UiPrefs) {
  prefs = p;
  lang = resolveLang(p.lang, navigator.language);
  document.documentElement.lang = lang;
  document.documentElement.dataset.theme = themeId();
  applyI18n(document, lang);
  renderLinkMsg();
  renderPicture();
  panel.refresh();
}

/** "#link" / "#picture" from the popup: bring that card into view and put the focus on its control. */
function followHash() {
  const id = typeof location !== "undefined" ? location.hash.slice(1) : "";
  if (id !== "link" && id !== "picture") return;
  $(id).scrollIntoView?.({ block: "start" });
  (id === "link" ? linkInput : picDrop).focus();
}

async function init() {
  applyPrefs(await loadPrefs());
  followHash();
  try {
    settings = await send({ type: "fedo/getSettings" }); // needs the extension context
  } catch (e) {
    console.error(LOG, e);
  }
  renderPrivacy();
}
onStorageChange((c) => {
  if (c.prefs) applyPrefs(c.prefs);
  if (c.settings) { settings = { ...settings, ...c.settings } as Settings; renderPrivacy(); }
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (prefs) applyPrefs(prefs); });
window.addEventListener("hashchange", followHash);
init().catch((e) => console.error(LOG, e));
