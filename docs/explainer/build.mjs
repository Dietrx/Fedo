#!/usr/bin/env node
/**
 * Builds docs/contra-explained.html from the content files in docs/explainer/content,
 * the screenshots in docs/explainer/img and the page labels in docs/explainer/page.json.
 *
 *   node docs/explainer/build.mjs        (run from the project root)
 *
 * No dependencies. The page is one offline file: inline CSS and JS, images as data URIs,
 * system fonts, no request to any network. Every text from the content files is escaped.
 * A missing field is skipped and listed under "notes" at the end of the run.
 * A heading that would come out empty in both languages stops the build (exit code 1),
 * and the old page is kept.
 * Never edit the HTML by hand: change a JSON file and run this script again.
 *
 * Content fields that are editorial notes and are never shown on the page:
 *   references.json  note (file), ask and dropped (per theme), use_for and checked (per reference);
 *                    finding is shown only when safe_sentence_en is empty.
 * Images in img/ that no section or page.json names are not embedded; the run lists them under "notes".
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTENT = join(HERE, 'content');
const IMG = join(HERE, 'img');
const OUT = join(HERE, '..', 'contra-explained.html');
const LANGS = ['de', 'en'];
const STORAGE_KEY = 'contra-explained-lang';

/* ───────────────────────── notes (gaps found while building) ───────────────────────── */
const notes = [];
const note = (m) => { if (!notes.includes(m)) notes.push(m); };
/* errors that would ship a broken page (an empty heading); the build stops before writing */
const errors = [];
const fail = (m) => { if (!errors.includes(m)) errors.push(m); };
const needText = (de, en, where) => { if (!has(de) && !has(en)) fail(`${where}: text missing in both languages, the heading would be empty`); };

/* ───────────────────────── reading ───────────────────────── */
function readJson(file, dir = CONTENT) {
  const p = join(dir, file);
  if (!existsSync(p)) { note(`file missing: ${relative(HERE, p)}`); return null; }
  try { return JSON.parse(readFileSync(p, 'utf8')); }
  catch (e) { note(`cannot parse ${relative(HERE, p)}: ${e.message}`); return null; }
}
const PAGE = readJson('page.json', HERE);
if (!PAGE) { console.error('page.json is required (labels of the page).'); process.exit(1); }

/* ───────────────────────── small helpers ───────────────────────── */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const has = (v) => (typeof v === 'string' ? v.trim().length > 0 : v !== null && v !== undefined);
const isArr = (v) => Array.isArray(v) && v.length > 0;
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const fill = (s, vars = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

function U(key) {
  const p = PAGE.ui?.[key];
  if (!p || typeof p !== 'object') { note(`page.json: ui.${key} missing`); return { de: key, en: key }; }
  return p;
}
/** plain label text of a language (not escaped) */
const t = (key, l, vars) => fill(U(key)[l] ?? U(key).en ?? key, vars);
/** label as HTML: the template is escaped, the variables are inserted as given (already HTML) */
const tHtml = (key, l, varsHtml) => fill(esc(U(key)[l] ?? key), varsHtml);
/** both languages of a label, as two spans */
const biUi = (key, vars) => LANGS.map((l) => `<span class="l-${l}" lang="${l}">${esc(t(key, l, vars))}</span>`).join('');
/** both languages of a content text; a missing side falls back to the other, marked with its real language */
function biText(de, en, where) {
  const pair = { de, en };
  return LANGS.map((l) => {
    const other = l === 'de' ? 'en' : 'de';
    if (has(pair[l])) return `<span class="l-${l}" lang="${l}">${esc(pair[l])}</span>`;
    if (has(pair[other])) {
      if (where) note(`${where}: ${l} text missing, the ${l} page shows the ${other} text`);
      return `<span class="l-${l}" lang="${other}">${esc(pair[other])}</span>`;
    }
    if (where) note(`${where}: text missing in both languages`);
    return '';
  }).join('');
}
/** one block per language; fn(l) returns inner HTML or '' */
function perLang(fn, tag = 'div', cls = '') {
  return LANGS.map((l) => {
    const inner = fn(l);
    return inner ? `<${tag} class="l-${l}${cls ? ' ' + cls : ''}" lang="${l}">${inner}</${tag}>` : '';
  }).join('');
}
function miss(file, l, field) { note(`${file}: ${l}.${field} missing, block skipped`); return ''; }

const num = (n, l) => (isNum(n) ? esc(n.toLocaleString(l === 'de' ? 'de-DE' : 'en-GB', { maximumFractionDigits: 2 })) : esc(n));
const parseOf = (s) => { const m = /^\s*(\d+)\s+(?:of|von)\s+(\d+)/i.exec(String(s ?? '')); return m ? [Number(m[1]), Number(m[2])] : null; };
const parseRange = (s) => { const m = /^\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(s ?? '')); return m ? [Number(m[1]), Number(m[2])] : null; };

/* titles and outlets of sources keep their own language; all current sources are English,
   a reference or fact can name another one with a "lang" field ("de", "fr", ...) */
const srcLang = (v) => (/^[a-z]{2}$/.test(String(v ?? '')) ? v : 'en');
const srcSpan = (text, lang) => `<span lang="${srcLang(lang)}">${esc(text)}</span>`;

/* external link: only http(s); opens in a new tab without referrer */
function extLink(url, innerHtml, newTabHtml) {
  if (!/^https?:\/\/[^\s"<>]+$/i.test(String(url ?? ''))) { note(`link skipped, not an http(s) address: ${String(url).slice(0, 80)}`); return innerHtml; }
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${innerHtml}<span class="sr-only"> ${newTabHtml}</span></a>`;
}

/* German versions of English-only texts (page.json de_for_en), matched by the exact English wording */
const DE_FOR_EN = new Map((PAGE.de_for_en ?? []).filter((e) => has(e?.en) && has(e?.de)).map((e) => [norm(e.en), e.de]));
const usedTr = new Set();
function trPair(en, where) {
  if (!has(en)) return null;
  const k = norm(en);
  const de = DE_FOR_EN.get(k);
  if (de) { usedTr.add(k); return { de, en, fallback: false }; }
  note(`German text missing for ${where} (add it to page.json de_for_en); the German page shows the English text`);
  return { de: en, en, fallback: true };
}
function trHtml(pair, l) {
  if (!pair) return '';
  if (l === 'de' && pair.fallback) return `<span lang="en">${esc(pair.en)}</span> <span class="fb">${esc(t('english_only', 'de'))}</span>`;
  return esc(pair[l]);
}
const biTr = (pair) => (pair ? LANGS.map((l) => `<span class="l-${l}" lang="${l}">${trHtml(pair, l)}</span>`).join('') : '');

/* ───────────────────────── images ───────────────────────── */
const imgCache = new Map();
function dimsOf(buf, ext) {
  if (ext === 'png' && buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (ext === 'jpg' || ext === 'jpeg') {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const mk = buf[i + 1];
      if (mk === 0xd8 || mk === 0x01 || (mk >= 0xd0 && mk <= 0xd7)) { i += 2; continue; }
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}
function image(name) {
  if (!has(name)) return null;
  if (imgCache.has(name)) return imgCache.get(name);
  let res = null;
  const m = /^[\w.-]+\.(png|jpe?g|webp|gif)$/i.exec(name);
  if (!m) note(`image name not allowed: ${name}`);
  else {
    const p = join(IMG, name);
    if (!existsSync(p)) note(`image missing: img/${name}`);
    else {
      const buf = readFileSync(p);
      const ext = m[1].toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
      const d = dimsOf(buf, ext) ?? [1280, 800];
      res = { name, uri: `data:${mime};base64,${buf.toString('base64')}`, w: d[0], h: d[1], bytes: buf.length };
    }
  }
  imgCache.set(name, res);
  return res;
}
const usedImages = new Map(); // name -> times embedded

/* captions: first from a section that shows the picture, then from page.json */
let SECTIONS = {};
function captionFor(name) {
  for (const key of Object.keys(SECTIONS)) {
    const s = SECTIONS[key];
    if (s?.image === name && (has(s.de?.image_caption) || has(s.en?.image_caption))) return { de: s.de?.image_caption, en: s.en?.image_caption };
  }
  const meta = PAGE.images?.[name];
  if (meta && (has(meta.de) || has(meta.en))) return { de: meta.de, en: meta.en };
  note(`no caption for img/${name}`);
  return { de: '', en: '' };
}
/* Each picture is embedded once, as an SVG <image> in one hidden <defs> block at the top of the body.
   Every figure shows it with <use>, so a screenshot that appears three times costs its bytes once.
   The short alt text comes from page.json images.<name>.alt; the longer caption is the <figcaption>,
   so a screen reader does not hear the same sentence twice. */
const imgDefs = new Map(); // name -> { id, im }
function imgId(im) {
  if (!imgDefs.has(im.name)) imgDefs.set(im.name, { id: `img-${slug(im.name)}`, im });
  return imgDefs.get(im.name).id;
}
function altFor(name) {
  const a = PAGE.images?.[name]?.alt;
  if (a && (has(a.de) || has(a.en))) return { de: has(a.de) ? a.de : a.en, en: has(a.en) ? a.en : a.de };
  note(`page.json: images.${name}.alt missing, the picture is announced as "${t('img_alt', 'en')}" only`);
  return { de: t('img_alt', 'de'), en: t('img_alt', 'en') };
}
function figure(name, cap, cls = '') {
  const im = image(name);
  if (!im) return '';
  usedImages.set(name, (usedImages.get(name) ?? 0) + 1);
  const c = cap ?? captionFor(name);
  const alt = altFor(name);
  const meta = PAGE.images?.[name] ?? {};
  const cropH = isNum(meta.crop_height) && meta.crop_height < im.h ? meta.crop_height : null;
  const h = cropH ?? im.h;
  const tall = im.h > im.w * 1.2;
  const pic = `<svg class="pic" viewBox="0 0 ${im.w} ${h}" style="aspect-ratio:${im.w}/${h}" role="img" aria-label="${esc(alt.de)}" data-aria-de="${esc(alt.de)}" data-aria-en="${esc(alt.en)}" focusable="false"><use href="#${imgId(im)}"/></svg>`;
  const capHtml = has(c.de) || has(c.en) ? `<figcaption>${biText(c.de, c.en, `caption of img/${name}`)}</figcaption>` : '';
  return `<figure class="shot${tall ? ' tall' : ''}${cls ? ' ' + cls : ''}"><div class="frame">${pic}</div>${capHtml}</figure>`;
}
function imageDefs() {
  if (!imgDefs.size) return '';
  const items = [...imgDefs.values()].map(({ id, im }) => `<image id="${id}" href="${im.uri}" width="${im.w}" height="${im.h}" preserveAspectRatio="none"/>`).join('');
  return `<svg class="defs" aria-hidden="true" focusable="false" width="0" height="0"><defs>${items}</defs></svg>`;
}

/* ───────────────────────── load content ───────────────────────── */
const PROBLEM = readJson('section-problem.json');
const TOPICS = isArr(PAGE.topics) ? PAGE.topics : ['decisions-and-framing', 'fact-check', 'picture-check', 'speed', 'clean-design'];
for (const key of TOPICS) {
  const s = readJson(`section-${key}.json`);
  if (s) SECTIONS[key] = s;
}
const MEASURED = readJson('measured.json');
/* optional: a second walkthrough written by another model family (Codex); the page is complete without it */
const CODEX = existsSync(join(CONTENT, 'codex-walkthrough.json')) ? readJson('codex-walkthrough.json') : null;
const REFS = readJson('references.json');
const SCRIPTS = { de: readJson('script.de.json'), en: readJson('script.en.json') };

/* reference index (ids are needed by the script's source lines) */
const REF_LIST = [];
if (REFS && isArr(REFS.themes)) {
  for (const th of REFS.themes) {
    (th.references ?? []).forEach((r, i) => REF_LIST.push({ id: `ref-${slug(th.key)}-${i + 1}`, theme: th.key, ref: r }));
  }
}
function findRef(part) {
  const p = norm(part);
  return REF_LIST.find((x) => norm(x.ref.title) === p)
    ?? REF_LIST.find((x) => has(x.ref.title) && (p.startsWith(norm(x.ref.title)) || norm(x.ref.title).startsWith(p)));
}

const rendered = new Set(); // section ids that made it onto the page

/* ───────────────────────── 1. hero ───────────────────────── */
function hero() {
  const P = PROBLEM ?? {};
  needText(P.de?.hero_line, P.en?.hero_line, 'section-problem.json hero_line (the page title <h1>)');
  const marks = PAGE.pipeline_marks ?? {};
  const pipe = perLang((l) => {
    const arr = P[l]?.pipeline;
    if (!isArr(arr)) return miss('section-problem.json', l, 'pipeline');
    const items = arr.map((s, i) => {
      const n = i + 1;
      const cls = [n === marks.result ? 'is-result' : '', n === marks.optional ? 'is-optional' : '', n === marks.optional - 1 ? 'pre-optional' : ''].filter(Boolean).join(' ');
      return `<li class="stage${cls ? ' ' + cls : ''}"><span class="node" aria-hidden="true">${n}</span><span class="stage-label">${esc(s?.label)}</span><span class="stage-text">${esc(s?.text)}</span></li>`;
    }).join('');
    return `<ol class="pipe" role="list">${items}</ol>`;
  });
  rendered.add('top');
  return `<section class="hero" id="top" aria-labelledby="h1">
<h1 id="h1">${biText(P.de?.hero_line, P.en?.hero_line, 'section-problem.json hero_line')}</h1>
${has(P.de?.hero_sub) || has(P.en?.hero_sub) ? `<p class="hero-sub">${biText(P.de?.hero_sub, P.en?.hero_sub, 'section-problem.json hero_sub')}</p>` : ''}
${pipe ? `<div class="pipeline"><h2 class="pipe-h" id="pipe-h">${biUi('pipeline_heading')}</h2>${pipe}</div>` : ''}
</section>`;
}

/* ───────────────────────── 2. the problem ───────────────────────── */
function problemSection() {
  const P = PROBLEM;
  if (!P) return '';
  needText(P.de?.title, P.en?.title, 'section-problem.json title (<h2>)');
  const text = perLang((l) => (isArr(P[l]?.problem) ? `<div class="prose problem-text">${P[l].problem.map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : miss('section-problem.json', l, 'problem')));
  const facts = perLang((l) => {
    const arr = P[l]?.facts;
    if (!isArr(arr)) return miss('section-problem.json', l, 'facts');
    return `<ul class="facts" role="list">${arr.map((f) => {
      const st = has(f?.source_title) ? srcSpan(f.source_title, f.lang) : '';
      const src = st ? `<p class="src">${esc(t('source', l))}: ${has(f.url) ? extLink(f.url, st, esc(t('new_tab', l))) : st}</p>` : '';
      return `<li class="fact">${has(f?.year) ? `<p class="year">${esc(f.year)}</p>` : ''}<p class="sentence">${esc(f?.sentence)}</p>${src}</li>`;
    }).join('')}</ul>`;
  });
  rendered.add('problem');
  return `<section class="sec" id="problem" aria-labelledby="h-problem">
<h2 id="h-problem">${biText(P.de?.title, P.en?.title, 'section-problem.json title')}</h2>
${text}
${facts ? `<h3 class="h3" id="h-facts">${biUi('facts_heading')}</h3>${facts}` : ''}
</section>`;
}

/* ───────────────────────── 3. what Contra does ───────────────────────── */
function whatSection() {
  const P = PROBLEM;
  if (!P) return '';
  const de = P.de?.what_contra_does ?? [];
  const en = P.en?.what_contra_does ?? [];
  const n = Math.max(de.length, en.length);
  if (!n) note('section-problem.json: what_contra_does missing in both languages');
  const pillars = [];
  for (let i = 0; i < n; i++) {
    const a = de[i] ?? {};
    const b = en[i] ?? {};
    const img = a.image ?? b.image;
    needText(a.title, b.title, `section-problem.json what_contra_does[${i}].title (<h3>)`);
    if (has(a.image) && has(b.image) && a.image !== b.image) note(`section-problem.json: what_contra_does[${i}] has different images per language; the German one is shown`);
    const im = image(img);
    const tall = im && im.h > im.w * 1.2;
    pillars.push(`<article class="pillar${i === 0 ? ' lead-pillar' : ''}${tall ? ' tall' : ''}" aria-labelledby="pil-${i}">
<div class="pillar-text"><h3 id="pil-${i}">${biText(a.title, b.title, `section-problem.json what_contra_does[${i}].title`)}</h3><p>${biText(a.text, b.text, `section-problem.json what_contra_does[${i}].text`)}</p></div>
${img ? figure(img) : ''}
</article>`);
  }
  const table = perLang((l) => {
    const rows = P[l]?.problem_to_feature;
    if (!isArr(rows)) return miss('section-problem.json', l, 'problem_to_feature');
    const pl = esc(t('p2f_problem', l));
    const fl = esc(t('p2f_feature', l));
    return `<table class="p2f"><thead><tr><th scope="col">${pl}</th><th scope="col">${fl}</th></tr></thead><tbody>${rows.map((r) => `<tr><td data-label="${pl}">${esc(r?.problem)}</td><td data-label="${fl}">${esc(r?.feature)}</td></tr>`).join('')}</tbody></table>`;
  });
  rendered.add('what');
  return `<section class="sec" id="what" aria-labelledby="h-what">
<h2 id="h-what">${biUi('what_heading')}</h2>
<div class="pillars">${pillars.join('\n')}</div>
${table ? `<h3 class="h3" id="h-p2f">${biUi('p2f_heading')}</h3>${table}` : ''}
</section>`;
}

/* ───────────────────────── 4. how it works ───────────────────────── */
/* "code comment": a figure that only a comment in the code states (not re-measured); kept apart from "measured" */
const KIND_ORDER = ['measured', 'quoted', 'code', 'target'];
const KIND_OF = { measured: 'measured', 'code comment': 'quoted', 'in the code': 'code', 'design target': 'target' };
function kindBadge(raw, l, where) {
  const k = KIND_OF[norm(raw).toLowerCase()];
  if (!k) { note(`${where}: unknown number kind "${raw}"`); return `<span class="kind kind-unknown">${esc(raw)}</span>`; }
  return `<span class="kind kind-${k}"><i aria-hidden="true"></i>${esc(t('kind_' + k, l))}</span>`;
}
/* the leading number of a value is set large when it reads as the answer ("350 ms", "48 of 48", "15 (of 16 …)") */
const UNIT = '(?:%|ms|px|Pixel|pixels?|seconds?|Sekunden|s|hours?|Stunden|minutes?|Minuten|characters|Zeichen)';
const LEAD = new RegExp(`^(\\d+(?:[.,]\\d+)*(?:\\s?${UNIT})?(?:\\s(?:of|von)\\s\\d+(?:[.,]\\d+)*)?)(?![\\w])`);
function splitValue(v) {
  const m = LEAD.exec(v);
  if (!m) return null;
  const rest = v.slice(m[1].length);
  if (rest === '' || /^\s*[(:;]/.test(rest) || /^,\s*[^\d\s]/.test(rest) || /^\s+[A-Za-zÄÖÜäöüß]/.test(rest)) return [m[1], rest];
  return null;
}
function numbersTable(rows, l, where) {
  const head = `<thead><tr><th scope="col">${esc(t('col_what', l))}</th><th scope="col">${esc(t('col_value', l))}</th><th scope="col">${esc(t('col_kind', l))}</th></tr></thead>`;
  const body = rows.map((r) => {
    const v = String(r?.value ?? '');
    const sp = splitValue(v);
    const val = sp ? `<span class="big">${esc(sp[0])}</span>${esc(sp[1])}` : esc(v);
    const k = KIND_OF[norm(r?.kind).toLowerCase()] ?? 'unknown';
    return `<tr class="k-${k}"><th scope="row">${esc(r?.name)}</th><td class="v">${val}</td><td class="k">${kindBadge(r?.kind, l, where)}</td></tr>`;
  }).join('');
  return `<div class="tablewrap"><table class="nums">${head}<tbody>${body}</tbody></table></div>`;
}
function groupLegend(l) {
  const g = PAGE.group_legend;
  if (!isArr(g?.groups)) return '';
  const known = new Set(['political', 'rhetoric', 'credibility', 'synthetic']);
  const items = g.groups.map((x) => `<li class="g g-${known.has(x.key) ? x.key : 'other'}"><span class="g-dot" aria-hidden="true"></span><span class="g-glyph" aria-hidden="true">${esc(x.glyph)}</span>${esc(x[l])}</li>`).join('');
  return `<figure class="groups" aria-labelledby="gl-${l}"><p class="field-label" id="gl-${l}">${esc(g.heading?.[l] ?? '')}</p><ul role="list">${items}</ul>${has(g.caption?.[l]) ? `<figcaption>${esc(g.caption[l])}</figcaption>` : ''}</figure>`;
}
function topic(key) {
  const s = SECTIONS[key];
  if (!s) return '';
  const file = `section-${key}.json`;
  needText(s.de?.question, s.en?.question, `${file} question (the topic <h3>)`);
  const main = perLang((l) => {
    const x = s[l];
    if (!x) return miss(file, l, '(language block)');
    let h = '';
    h += has(x.one_liner) ? `<p class="lead">${esc(x.one_liner)}</p>` : miss(file, l, 'one_liner');
    h += isArr(x.story) ? `<div class="story"><h4 class="h4">${esc(t('example_heading', l))}</h4>${x.story.map((p) => `<p>${esc(p)}</p>`).join('')}</div>` : miss(file, l, 'story');
    if (isArr(x.steps)) {
      h += `<h4 class="h4">${esc(t('steps_heading', l))}</h4><ol class="steps" role="list">${x.steps.map((st) => `<li>${has(st?.title) ? `<p class="step-title">${esc(st.title)}</p>` : ''}${has(st?.text) ? `<p class="step-text">${esc(st.text)}</p>` : ''}${has(st?.why) ? `<p class="step-why"><span class="why-l">${esc(t('why', l))}:</span> ${esc(st.why)}</p>` : ''}</li>`).join('')}</ol>`;
    } else h += miss(file, l, 'steps');
    if (PAGE.group_legend?.section === key) h += groupLegend(l);
    h += isArr(x.numbers) ? `<h4 class="h4">${esc(t('numbers_heading', l))}</h4>${numbersTable(x.numbers, l, file)}` : miss(file, l, 'numbers');
    h += isArr(x.limits) ? `<div class="limits"><h4 class="h4" id="lim-${key}-${l}">${esc(t('limits_heading', l))}</h4><ul>${x.limits.map((li) => `<li>${esc(li)}</li>`).join('')}</ul></div>` : miss(file, l, 'limits');
    return h;
  });
  let figs = '';
  if (has(s.image)) figs += figure(s.image, { de: s.de?.image_caption, en: s.en?.image_caption });
  else note(`${file}: image missing`);
  for (const extra of PAGE.extra_figures?.[key] ?? []) figs += figure(extra);
  const code = perLang((l) => {
    const cps = s[l]?.code_pointers;
    if (!isArr(cps)) return miss(file, l, 'code_pointers');
    return `<details class="code"><summary>${esc(t('code_summary', l))}</summary><dl>${cps.map((c) => `<div class="cp"><dt>${esc(c?.what)}</dt><dd><code>${esc(c?.where)}</code></dd></div>`).join('')}</dl></details>`;
  });
  rendered.add(`how-${key}`);
  return `<section class="topic" id="how-${key}" aria-labelledby="q-${key}">
<hgroup class="topic-head"><p class="kicker">${biText(s.de?.title, s.en?.title, `${file} title`)}</p><h3 id="q-${key}">${biText(s.de?.question, s.en?.question, `${file} question`)}</h3></hgroup>
${main}
${figs ? `<div class="figs">${figs}</div>` : ''}
${code}
</section>`;
}
function howSection() {
  const topics = TOPICS.map(topic).filter(Boolean);
  if (!topics.length) return '';
  const kinds = KIND_ORDER.map((k) => `<li><span class="kind kind-${k}"><i aria-hidden="true"></i>${biUi('kind_' + k)}</span><span class="kind-text">${biUi(`kind_${k}_text`)}</span></li>`).join('');
  rendered.add('how');
  return `<section class="sec" id="how" aria-labelledby="h-how">
<h2 id="h-how">${biUi('how_heading')}</h2>
<p class="prose intro">${biUi('how_intro')}</p>
<h3 class="h3 h3-kinds" id="h-kinds">${biUi('kinds_heading')}</h3>
<ul class="kinds" role="list">${kinds}</ul>
${topics.join('\n')}
</section>`;
}

/* ───────────────────────── 5. measured results ───────────────────────── */
function measuredSection() {
  const M = MEASURED;
  if (!M) return '';
  const fc = M.fact_check ?? {};
  const g = fc.gold_run ?? {};
  const pc = M.picture_check ?? {};
  /* several real checks inside the browser (browser_runs) replace the single older run (browser_run) on the page */
  const br = fc.browser_runs ?? {};
  const runSecs = (isArr(br.runs) ? br.runs : []).map((r) => r?.seconds).filter(isNum);
  const useRuns = runSecs.length > 0 && has(br.summary);
  if (fc.browser_runs && !useRuns) note('measured.json: fact_check.browser_runs needs runs with seconds and a summary; the single browser_run is shown instead');
  const tr = {
    note: trPair(M.note, 'measured.json note'),
    mix: trPair(g.mix, 'measured.json fact_check.gold_run.mix'),
    browserRuns: useRuns ? trPair(br.summary, 'measured.json fact_check.browser_runs.summary') : null,
    browser: useRuns ? null : trPair(fc.browser_run, 'measured.json fact_check.browser_run'),
    before: trPair(fc.before_the_fix, 'measured.json fact_check.before_the_fix'),
    fcCaveat: trPair(fc.caveat, 'measured.json fact_check.caveat'),
    pcCaveat: trPair(pc.caveat, 'measured.json picture_check.caveat'),
    tests: trPair(M.tests, 'measured.json tests'),
    checks: trPair(M.browser_checks, 'measured.json browser_checks'),
  };
  const body = perLang((l) => {
    const of = (a, b) => `${num(a, l)}<small> ${esc(t('of', l))} ${num(b, l)}</small>`;
    const fig = (big, label, detail, cls = '') => `<p class="fig${cls ? ' ' + cls : ''}"><span class="big">${big}</span><span class="lab">${label}</span>${detail ? `<span class="detail">${detail}</span>` : ''}</p>`;
    let h = tr.note ? `<p class="lead prose">${trHtml(tr.note, l)}</p>` : '';

    /* fact check */
    const figs = [];
    if (isNum(g.verdict_as_expected) && isNum(g.claims)) figs.push(fig(of(g.verdict_as_expected, g.claims), esc(t('sb_fc_expected', l))));
    else note('measured.json: fact_check.gold_run.verdict_as_expected or claims missing');
    if (isNum(g.answered_from_web) && isNum(g.claims)) figs.push(fig(of(g.answered_from_web, g.claims), esc(t('sb_fc_web', l))));
    if (isNum(g.mean_seconds)) figs.push(fig(`${num(g.mean_seconds, l)}<small> s</small>`, esc(t('sb_fc_mean', l))));
    const w = parseOf(g.within_15_s);
    if (w) figs.push(fig(of(w[0], w[1]), esc(t('sb_fc_within', l))));
    else if (has(g.within_15_s)) figs.push(fig(esc(g.within_15_s), esc(t('sb_fc_within', l))));
    const minor = [];
    /* when the measured text starts with the label itself ("one real check inside the browser: …"), show only the rest under the label */
    const after = (pair, label) => {
      if (!pair || pair.fallback && l === 'de') return trHtml(pair, l);
      const text = String(pair[l]);
      const i = text.indexOf(': ');
      if (i > 0 && norm(text.slice(0, i)).toLowerCase() === norm(label).toLowerCase()) { const rest = text.slice(i + 2); return esc(rest.charAt(0).toUpperCase() + rest.slice(1)); }
      return esc(text);
    };
    if (tr.browserRuns) {
      const lo = Math.min(...runSecs);
      const hi = Math.max(...runSecs);
      const big = lo === hi ? `${num(lo, l)}<small> s</small>` : `${num(lo, l)}<small> ${esc(t('to', l))} </small>${num(hi, l)}<small> s</small>`;
      minor.push(fig(big, esc(t('sb_fc_browser_runs', l, { n: runSecs.length })), trHtml(tr.browserRuns, l), 'minor'));
    } else if (tr.browser) {
      const sec = /(\d+(?:\.\d+)?)\s*s\b/.exec(fc.browser_run);
      minor.push(fig(sec ? `${num(Number(sec[1]), l)}<small> s</small>` : '', esc(t('sb_fc_browser', l)), after(tr.browser, t('sb_fc_browser', l)), 'minor'));
    }
    if (tr.before) {
      const b = parseOf(fc.before_the_fix);
      minor.push(fig(b ? of(b[0], b[1]) : '', esc(t('sb_fc_before', l)), trHtml(tr.before, l), 'minor'));
    }
    if (figs.length || minor.length || tr.fcCaveat) {
      const run = isNum(g.claims) ? `<p class="run">${esc(t('sb_fc_run', l, { n: g.claims }))}${tr.mix ? `: ${trHtml(tr.mix, l)}` : ''}</p>` : '';
      h += `<article class="bblock" aria-labelledby="sb-fc-${l}"><h3 id="sb-fc-${l}">${esc(t('sb_fc', l))}</h3>${run}<div class="bgrid"><div class="figs-row">${figs.join('')}${minor.length ? `<div class="divider" aria-hidden="true"></div>${minor.join('')}` : ''}</div>${tr.fcCaveat ? `<div class="caveat"><h4 id="cv-fc-${l}">${esc(t('sb_caveat', l))}</h4><p>${trHtml(tr.fcCaveat, l)}</p></div>` : ''}</div></article>`;
    }

    /* picture check */
    const ai = pc.ai_pictures;
    const pfigs = [];
    let bar = '';
    if (ai && isNum(ai.n) && ai.n > 0) {
      const parts = [['yes', ai.yes, 's-yes', 'sb_pc_yes'], ['probably', ai.probably, 's-prob', 'sb_pc_probably'], ['cannot_tell', ai.cannot_tell, 's-cant', 'sb_pc_cannot']].filter((p) => isNum(p[1]));
      bar = `<p class="field-label">${esc(t('sb_pc_ai', l))}: ${num(ai.n, l)}</p><div class="stack" aria-hidden="true">${parts.map((p) => `<span class="${p[2]}" style="width:${((p[1] / ai.n) * 100).toFixed(2)}%"></span>`).join('')}</div><ul class="legend" role="list">${parts.map((p) => `<li><span class="sw ${p[2]}" aria-hidden="true"></span><b>${num(p[1], l)}</b><span>${esc(t(p[3], l))}</span></li>`).join('')}</ul>`;
    } else note('measured.json: picture_check.ai_pictures missing');
    const rp = pc.real_pictures;
    if (rp && isNum(rp.flagged) && isNum(rp.n)) pfigs.push(fig(of(rp.flagged, rp.n), esc(t('sb_pc_real', l))));
    const up = pc.unusual_real_pictures;
    if (up && isNum(up.flagged) && isNum(up.n)) pfigs.push(fig(of(up.flagged, up.n), esc(t('sb_pc_unusual', l))));
    if (bar || pfigs.length || tr.pcCaveat) {
      h += `<article class="bblock" aria-labelledby="sb-pc-${l}"><h3 id="sb-pc-${l}">${esc(t('sb_pc', l))}</h3><div class="bgrid"><div class="pc-main">${bar}${pfigs.length ? `<div class="figs-row pc-figs">${pfigs.join('')}</div>` : ''}</div>${tr.pcCaveat ? `<div class="caveat"><h4 id="cv-pc-${l}">${esc(t('sb_caveat', l))}</h4><p>${trHtml(tr.pcCaveat, l)}</p></div>` : ''}</div></article>`;
    }

    /* tests and browser checks */
    const blocks = [];
    if (tr.tests) blocks.push(`<article class="tblock" aria-labelledby="sb-t-${l}"><h3 id="sb-t-${l}">${esc(t('sb_tests', l))}</h3><p>${trHtml(tr.tests, l)}</p></article>`);
    if (tr.checks) blocks.push(`<article class="tblock" aria-labelledby="sb-b-${l}"><h3 id="sb-b-${l}">${esc(t('sb_browser', l))}</h3><p>${trHtml(tr.checks, l)}</p></article>`);
    if (blocks.length) h += `<div class="ttwo">${blocks.join('')}</div>`;
    return `<div class="board">${h}</div>`;
  });
  rendered.add('measured');
  return `<section class="sec" id="measured" aria-labelledby="h-measured">
<h2 id="h-measured">${biUi('measured_heading')}</h2>
${body}
</section>`;
}

/* ───────────────────────── 6. video script ───────────────────────── */
const SCENE_KINDS = ['runway-clip', 'screen-recording', 'text-card'];
function sceneKindLabel(kind, l, where) {
  if (SCENE_KINDS.includes(kind)) return t('kind_' + kind, l);
  note(`${where}: unknown scene kind "${kind}"`);
  return String(kind ?? '');
}
function sourceLine(key, l, where) {
  if (!has(key)) return '';
  const parts = String(key).split(/\s+\|\s+/).map((s) => s.trim()).filter(Boolean);
  const links = parts.map((p) => {
    const r = findRef(p);
    if (!r) { note(`${where}: source "${p.slice(0, 70)}" not found in references.json, shown without a link`); return esc(p); }
    return `<a href="#${r.id}">${srcSpan(r.ref.title, r.ref.lang)}</a>${has(r.ref.year) ? ` (${esc(r.ref.year)})` : ''}`;
  });
  return `<p class="src"><span class="src-l">${esc(t('source', l))}:</span> ${links.join('; ')}</p>`;
}
function scriptBlock(s, l) {
  const file = `script.${l}.json`;
  const scenes = isArr(s.scenes) ? s.scenes : [];
  const L = isNum(s.length_seconds) ? s.length_seconds : null;
  /* the Runway prompts are written in the language prompt_lang names (English in both scripts) */
  const promptLang = /^[a-z]{2}$/.test(String(s.prompt_lang ?? '')) ? s.prompt_lang : l;
  if (!has(s.prompt_lang) && scenes.some((sc) => has(sc?.runway_prompt))) note(`${file}: prompt_lang missing, the prompts are marked as ${l}`);
  let h = '';
  h += has(s.title) ? `<h3 class="script-title">${esc(s.title)}</h3>` : miss(file, l, 'title');
  if (L) h += `<p class="script-len">${esc(t('script_length', l))}: <b>${num(L, l)} ${esc(t('seconds', l))}</b></p>`;
  else note(`${file}: length_seconds missing`);
  h += has(s.hook) ? `<div class="hook"><p class="field-label">${esc(t('hook', l))}</p><p>${esc(s.hook)}</p></div>` : miss(file, l, 'hook');
  if (!scenes.length) return h + miss(file, l, 'scenes');

  h += `<h4 class="h4">${esc(t('scenes_heading', l))}</h4>`;
  /* timeline */
  const segs = scenes.map((sc, i) => ({ sc, n: sc?.n ?? i + 1, r: parseRange(sc?.seconds) }));
  if (segs.every((x) => x.r)) {
    const total = L ?? Math.max(...segs.map((x) => x.r[1]));
    const legend = SCENE_KINDS.filter((k) => scenes.some((sc) => sc?.kind === k)).map((k) => `<li><span class="sw kf-${k}" aria-hidden="true"></span>${esc(t('kind_' + k, l))}</li>`).join('');
    h += `<div class="tl"><p class="field-label" id="tl-${l}">${esc(t('timeline_label', l))}</p><ol class="tl-bar" role="list" aria-labelledby="tl-${l}">${segs.map(({ sc, n, r }) => {
      const kind = SCENE_KINDS.includes(sc?.kind) ? sc.kind : 'other';
      const time = t('time_range', l, { a: num(r[0], l), b: num(r[1], l) });
      return `<li style="flex-grow:${Math.max(r[1] - r[0], 0.5)}"><a class="kf-${kind}" href="#scene-${l}-${slug(String(n))}"><span class="sr-only">${esc(t('scene', l))} ${esc(n)}, ${esc(time)}, ${esc(sceneKindLabel(sc?.kind, l, file))}</span><span class="tl-n" aria-hidden="true">${esc(n)}</span></a></li>`;
    }).join('')}</ol><div class="tl-axis" aria-hidden="true"><span>0 s</span><span>${num(total, l)} s</span></div><ul class="tl-legend" role="list">${legend}</ul></div>`;
  } else note(`${file}: a scene has no readable "seconds" range, timeline skipped`);

  const prompts = scenes.filter((sc) => has(sc?.runway_prompt));
  if (prompts.length) h += `<p class="copy-all-row"><button type="button" class="btn copy-all" data-copy-all="${l}" data-done="${esc(t('copied', l))}" data-fail="${esc(t('copy_failed', l))}">${esc(t('copy_all', l))}</button></p>`;

  h += `<ol class="scenes" role="list">${segs.map(({ sc, n, r }) => {
    const id = `scene-${l}-${slug(String(n))}`;
    const time = r ? t('time_range', l, { a: num(r[0], l), b: num(r[1], l) }) : String(sc?.seconds ?? '');
    const kind = SCENE_KINDS.includes(sc?.kind) ? sc.kind : 'other';
    let c = `<h5 class="scene-head"><span class="sn">${esc(t('scene', l))} ${esc(n)}</span><span class="st">${esc(time)}</span><span class="kb"><i class="kf-${kind}" aria-hidden="true"></i>${esc(sceneKindLabel(sc?.kind, l, file))}</span></h5>`;
    if (has(sc?.picture)) c += `<p class="field-label">${esc(t('picture', l))}</p><p>${esc(sc.picture)}</p>`;
    if (has(sc?.voice)) c += `<p class="field-label">${esc(t('voice', l))}</p><blockquote class="voice"><p>${esc(sc.voice)}</p></blockquote>`;
    if (has(sc?.on_screen_text)) c += `<p class="field-label">${esc(t('on_screen', l))}</p><p>${esc(sc.on_screen_text)}</p>`;
    if (has(sc?.note)) c += `<p class="scene-note"><span class="why-l">${esc(t('scene_note', l))}:</span> ${esc(sc.note)}</p>`;
    if (has(sc?.runway_prompt)) {
      c += `<div class="prompt-box"><div class="prompt-head"><p class="field-label" id="pl-${id}">${esc(t('prompt', l))}</p><button type="button" class="btn copy" data-copy="pr-${id}" aria-label="${esc(t('copy_prompt_of', l, { n }))}" data-done="${esc(t('copied', l))}" data-fail="${esc(t('copy_failed', l))}">${esc(t('copy', l))}</button></div><pre class="prompt" id="pr-${id}" lang="${promptLang}" tabindex="0" aria-labelledby="pl-${id}" data-prompt-lang="${l}" data-scene="${esc(`${t('scene', l)} ${n} (${time})`)}">${esc(sc.runway_prompt)}</pre></div>`;
    } else if (sc?.kind === 'runway-clip') note(`${file}: scene ${n} is a Runway clip without runway_prompt`);
    if (has(sc?.recording_steps)) c += `<p class="field-label">${esc(t('recording', l))}</p><p>${esc(sc.recording_steps)}</p>`;
    else if (sc?.kind === 'screen-recording') note(`${file}: scene ${n} is a screen recording without recording_steps`);
    c += sourceLine(sc?.source_key, l, `${file} scene ${n}`);
    if (has(sc?.product_evidence)) c += `<details class="evidence"><summary>${esc(t('evidence', l))}</summary><p>${esc(sc.product_evidence)}</p></details>`;
    return `<li class="scene" id="${id}">${c}</li>`;
  }).join('')}</ol>`;

  h += isArr(s.short_cut_15s) ? `<h4 class="h4">${esc(t('short_cut', l))}</h4><ol class="plain-list">${s.short_cut_15s.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : miss(file, l, 'short_cut_15s');
  h += isArr(s.must_not_claim) ? `<h4 class="h4">${esc(t('must_not', l))}</h4><ul class="plain-list mustnot">${s.must_not_claim.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : miss(file, l, 'must_not_claim');
  h += isArr(s.production_notes) ? `<h4 class="h4">${esc(t('prod_notes', l))}</h4><ul class="plain-list notes">${s.production_notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : miss(file, l, 'production_notes');
  return h;
}
function scriptSection() {
  const body = perLang((l) => (SCRIPTS[l] ? scriptBlock(SCRIPTS[l], l) : ''));
  if (!body) return '';
  rendered.add('script');
  return `<section class="sec" id="script" aria-labelledby="h-script">
<h2 id="h-script">${biUi('script_heading')}</h2>
${body}
</section>`;
}

/* ───────────────────────── 7. references ───────────────────────── */
function refsSection() {
  const R = REFS;
  if (!R || !isArr(R.themes)) { note('references.json: themes missing'); return ''; }
  const top = new Map((R.top_for_video ?? []).map((x) => [norm(x.title), x]));
  const usedTop = new Set();
  const newTab = biUi('new_tab');
  const themes = R.themes.map((th) => {
    const label = PAGE.themes?.[th.key];
    if (!label) note(`page.json: themes.${th.key} missing, the key is shown as heading`);
    const refs = (th.references ?? []).map((r) => {
      const entry = REF_LIST.find((x) => x.ref === r);
      const where = `references.json "${String(r.title ?? '').slice(0, 50)}"`;
      const kindL = PAGE.ref_kinds?.[r.kind];
      if (has(r.kind) && !kindL) note(`page.json: ref_kinds.${r.kind} missing`);
      const tv = top.get(norm(r.title));
      if (tv) usedTop.add(norm(r.title));
      const lim = trPair(r.limits, `${where} limits`);
      const why = tv ? trPair(tv.why_this_one, `${where} why_this_one`) : null;
      const finding = biText(has(r.safe_sentence_de) ? r.safe_sentence_de : null, has(r.safe_sentence_en) ? r.safe_sentence_en : r.finding, `${where} safe_sentence`);
      const title = has(r.title) ? (has(r.url) ? extLink(r.url, srcSpan(r.title, r.lang), newTab) : srcSpan(r.title, r.lang)) : '';
      return `<li class="ref" id="${entry?.id ?? `ref-${slug(th.key)}-${slug(r.title)}`}">
<p class="yr">${esc(r.year)}</p>
<div class="rb"><p class="rt">${title}</p>
<p class="rm">${has(r.authors_or_outlet) ? srcSpan(r.authors_or_outlet, r.lang) : ''}${kindL ? `<span class="badge">${biText(kindL.de, kindL.en)}</span>` : has(r.kind) ? `<span class="badge">${esc(r.kind)}</span>` : ''}</p>
<p class="rf">${finding}</p>
${lim ? `<p class="rl"><b>${biUi('ref_limits')}:</b> ${biTr(lim)}</p>` : ''}
${tv ? `<p class="rv"><span class="badge vid">${biUi('ref_video')}</span>${biTr(why)}</p>` : ''}
</div></li>`;
    }).join('');
    return `<section class="theme" id="theme-${slug(th.key)}" aria-labelledby="th-${slug(th.key)}">
<h3 class="theme-h" id="th-${slug(th.key)}">${label ? biText(label.de, label.en) : esc(th.key)}</h3>
<p class="theme-n">${biUi('refs_count', { n: (th.references ?? []).length })}</p>
<ol class="refs" role="list">${refs}</ol>
</section>`;
  }).join('\n');
  for (const k of top.keys()) if (!usedTop.has(k)) note(`references.json: top_for_video entry "${k.slice(0, 60)}" matches no reference`);
  rendered.add('references');
  return `<section class="sec" id="references" aria-labelledby="h-refs">
<h2 id="h-refs">${biUi('refs_heading')}</h2>
<p class="prose refs-intro">${biUi('refs_intro')}</p>
${themes}
</section>`;
}

/* ───────────────────────── 8. fit test ───────────────────────── */
function fitSection() {
  const P = PROBLEM;
  if (!P) return '';
  const body = perLang((l) => {
    const f = P[l]?.fit_test;
    if (!f) return miss('section-problem.json', l, 'fit_test');
    let h = has(f.intro) ? `<p class="prose lead">${esc(f.intro)}</p>` : '';
    if (isArr(f.questions)) {
      const labels = f.questions.length === 2 ? [t('fit_before', l), t('fit_after', l)] : [];
      h += `<ol class="fitq" role="list">${f.questions.map((q, i) => `<li>${labels[i] ? `<p class="field-label">${esc(labels[i])}</p>` : ''}<p class="q">${esc(q)}</p></li>`).join('')}</ol>`;
    } else h += miss('section-problem.json', l, 'fit_test.questions');
    h += isArr(f.how) ? `<h3 class="h3s">${esc(t('fit_how', l))}</h3><ol class="howlist">${f.how.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : miss('section-problem.json', l, 'fit_test.how');
    return h;
  });
  if (!body) return '';
  rendered.add('fit');
  return `<section class="sec" id="fit" aria-labelledby="h-fit">
<h2 id="h-fit">${biUi('fit_heading')}</h2>
${body}
</section>`;
}

/* ───────────────────────── 4b. second look: the walkthrough written by Codex (optional file) ───────────────────────── */
function codexSection() {
  const C = CODEX;
  if (!C) return '';
  const seen = new Set();
  const body = perLang((l) => {
    const d = C[l];
    if (!d || !isArr(d.parts)) return miss('codex-walkthrough.json', l, 'parts');
    let h = `<p class="cx-by">${esc(t('codex_by', l))}</p>`;
    if (has(d.intro)) h += `<p class="prose lead">${esc(d.intro)}</p>`;
    h += d.parts.map((p, i) => {
      if (!has(p?.question)) { note(`codex-walkthrough.json: ${l}.parts[${i}] has no question, skipped`); return ''; }
      const id = `codex-${slug(p.id ?? i + 1)}`;
      const idAttr = seen.has(id) ? '' : ` id="${id}"`; // each part exists once per language; the anchor goes to the first
      seen.add(id);
      let x = `<article class="cx-part"${idAttr}><h3 class="h3s">${esc(p.question)}</h3>`;
      if (has(p.short)) x += `<p class="prose cx-short">${esc(p.short)}</p>`;
      if (isArr(p.steps)) x += `<p class="field-label">${esc(t('codex_steps', l))}</p><ol class="howlist">${p.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`;
      if (isArr(p.files)) x += `<p class="field-label">${esc(t('codex_files', l))}</p><ul class="cx-files" role="list">${p.files.filter((f) => has(f?.path)).map((f) => `<li><code>${esc(f.path)}</code>${has(f.what) ? `<span>${esc(f.what)}</span>` : ''}</li>`).join('')}</ul>`;
      if (isArr(p.limits)) x += `<p class="field-label">${esc(t('codex_limits', l))}</p><ul class="cx-limits">${p.limits.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`;
      return x + '</article>';
    }).join('');
    return h;
  });
  if (!body) return '';
  rendered.add('codex');
  return `<section class="sec" id="codex" aria-labelledby="h-codex">
<h2 id="h-codex">${biUi('codex_heading')}</h2>
${body}
</section>`;
}

/* ───────────────────────── 9. honest limits ───────────────────────── */
function limitsSection() {
  const P = PROBLEM;
  if (!P) return '';
  const body = perLang((l) => (isArr(P[l]?.honest_limits) ? `<ul class="biglimits" role="list">${P[l].honest_limits.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : miss('section-problem.json', l, 'honest_limits')));
  if (!body) return '';
  rendered.add('limits');
  return `<section class="sec" id="limits" aria-labelledby="h-limits">
<h2 id="h-limits">${biUi('limits_page_heading')}</h2>
${body}
</section>`;
}

/* ───────────────────────── footer ───────────────────────── */
const BUILT = new Date();
function fmtDate(d, l, withTime, utc) {
  const o = { day: 'numeric', month: 'long', year: 'numeric' };
  if (withTime) Object.assign(o, { hour: '2-digit', minute: '2-digit' });
  if (utc) o.timeZone = 'UTC';
  return new Intl.DateTimeFormat(l === 'de' ? 'de-DE' : 'en-GB', o).format(d);
}
function footer() {
  const n = REF_LIST.length;
  const gen = /^\d{4}-\d{2}-\d{2}$/.test(REFS?.generated ?? '') ? REFS.generated : null;
  if (!gen) note('references.json: generated date missing, the footer line about the check has no date');
  const genDate = gen ? new Date(`${gen}T12:00:00Z`) : null;
  const inner = perLang((l) => {
    const refsLine = gen ? `<p class="refs-line">${tHtml('footer_refs', l, { n: num(n, l), date: `<time datetime="${gen}">${esc(fmtDate(genDate, l, false, true))}</time>` })}</p>` : '';
    return `${refsLine}<p>${tHtml('footer_built', l, { date: `<time datetime="${BUILT.toISOString()}">${esc(fmtDate(BUILT, l, true))}</time>` })}</p><p>${esc(t('footer_name', l))}</p><p>${esc(t('footer_source', l))}</p>`;
  });
  return `<footer class="foot"><div class="foot-in">${inner}</div></footer>`;
}

/* ───────────────────────── table of contents ───────────────────────── */
function tocList() {
  const items = [
    ['top', 'toc_overview'], ['problem', 'toc_problem'], ['what', 'toc_what'], ['how', 'toc_how', true], ['codex', 'toc_codex'],
    ['measured', 'toc_measured'], ['script', 'toc_script'], ['references', 'toc_refs'], ['fit', 'toc_fit'], ['limits', 'toc_limits'],
  ].filter(([id]) => rendered.has(id));
  return `<ol class="toc-list" role="list">${items.map(([id, key, sub]) => {
    let subHtml = '';
    if (sub) {
      const subs = TOPICS.filter((k) => rendered.has(`how-${k}`)).map((k) => {
        const lab = PAGE.toc_topics?.[k] ?? { de: SECTIONS[k]?.de?.title, en: SECTIONS[k]?.en?.title };
        return `<li><a href="#how-${k}">${biText(lab.de, lab.en, `toc label ${k}`)}</a></li>`;
      }).join('');
      if (subs) subHtml = `<ol role="list">${subs}</ol>`;
    }
    return `<li><a href="#${id}">${biUi(key)}</a>${subHtml}</li>`;
  }).join('')}</ol>`;
}

/* ───────────────────────── CSS ───────────────────────── */
const CSS = `
:root{
  --ground:#000000;--surface:#141416;--sunken:#1c1c1f;--ink:#f5f5f7;--muted:#9a9aa0;--hairline:#2a2a2e;--focus:#f5f5f7;--on-ink:#0b0b0f;
  --political:#9b8afb;--political-ink:#bdb0ff;
  --rhetoric:#ff8a4c;--rhetoric-ink:#ffa471;
  --credibility:#ffc940;--credibility-tint:#3a2e0e;--credibility-ink:#ffd262;
  --synthetic:#2fd3cc;--synthetic-tint:#0f3331;--synthetic-ink:#5ee3dc;
  --shadow:0 1px 2px rgba(0,0,0,.7),0 8px 24px rgba(0,0,0,.5);
  --font-sans:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;
  --font-display:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",system-ui,sans-serif;
  --font-mono:ui-monospace,"SF Mono",Menlo,"Cascadia Mono",monospace;
  --r-sm:8px;--r-md:12px;--r-lg:16px;--r-xl:20px;--bar:60px;
  color-scheme:dark;
}
@media (prefers-color-scheme:light){:root{
  --ground:#f5f5f7;--surface:#ffffff;--sunken:#ebebf0;--ink:#0b0b0f;--muted:#5e5e63;--hairline:#dcdce2;--focus:#0b0b0f;--on-ink:#ffffff;
  --political:#6e56cf;--political-ink:#5240b8;--rhetoric:#ea5f22;--rhetoric-ink:#b03f0f;
  --credibility:#bf8700;--credibility-tint:#fdf3cf;--credibility-ink:#7a5600;
  --synthetic:#0d9490;--synthetic-tint:#dcf5f3;--synthetic-ink:#0b6f6b;
  --shadow:0 1px 2px rgba(0,0,0,.06),0 8px 24px rgba(0,0,0,.08);
  color-scheme:light;
}}
*,*::before,*::after{box-sizing:border-box}
html{background:var(--ground);-webkit-text-size-adjust:100%;text-size-adjust:100%}
@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
body{margin:0;background:var(--ground);color:var(--ink);font:400 17px/1.6 var(--font-sans);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;overflow-wrap:break-word}
/* language: with JS the html element carries data-lang; without JS two radio buttons at the top of the body switch it */
html.js[data-lang="de"] .l-en,html.js[data-lang="en"] .l-de{display:none!important}
.nojs #lg-de:checked~* .l-en,.nojs #lg-en:checked~* .l-de{display:none!important}
.js .lg,.js .lang-nojs,.nojs .lang-js,.nojs .btn{display:none!important}
.defs{position:absolute;width:0;height:0;overflow:hidden}
[id]{scroll-margin-top:calc(var(--bar) + 24px)}
h1,h2,h3,h4,h5{color:var(--ink);font-family:var(--font-display)}
p{margin:0 0 1em}
@media (max-width:640px){main,.foot{-webkit-hyphens:auto;hyphens:auto}code,pre,.prompt{-webkit-hyphens:none;hyphens:none}}
a{color:inherit;text-decoration-line:underline;text-decoration-thickness:1px;text-underline-offset:.22em;text-decoration-color:var(--muted)}
a:hover{text-decoration-color:var(--ink)}
:focus-visible{outline:2px solid var(--focus);outline-offset:3px;border-radius:4px}
main:focus{outline:none}
.sr-only{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.skip{position:absolute;left:12px;top:-200px;z-index:100;padding:10px 16px;border-radius:999px;background:var(--ink);color:var(--on-ink);font-weight:600;text-decoration:none}
.skip:focus{top:10px}
.fb{color:var(--muted);font-size:.85em}

/* top bar */
.top{position:sticky;top:0;z-index:40;background:var(--ground);border-bottom:1px solid var(--hairline)}
.top-in{max-width:1320px;height:var(--bar);margin:0 auto;padding:0 14px;display:flex;align-items:center;gap:10px}
@media (min-width:700px){.top-in{padding:0 24px;gap:14px}}
@media (min-width:1100px){.top-in{padding:0 40px}}
.brand{display:inline-flex;align-items:center;gap:10px;margin-right:auto;min-width:0;text-decoration:none}
.pill{display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 13px;border:1px solid var(--ink);border-radius:999px;font:600 15px/1 var(--font-display);letter-spacing:-.005em;white-space:nowrap}
.pill i{width:8px;height:8px;border-radius:50%;background:var(--rhetoric)}
.brand-sub{color:var(--muted);font-size:15px;white-space:nowrap}
@media (max-width:519px){.brand-sub{display:none}}
.lang{display:inline-flex;flex:none;padding:3px;border-radius:999px;background:var(--sunken)}
.lang button,.lang label{-webkit-appearance:none;appearance:none;display:inline-flex;align-items:center;margin:0;border:0;height:34px;padding:0 13px;border-radius:999px;background:transparent;color:var(--muted);font:600 14px/1 var(--font-sans);cursor:pointer}
.lang button:hover,.lang label:hover{color:var(--ink)}
.lang button[aria-pressed="true"],#lg-de:checked~.top label[for="lg-de"],#lg-en:checked~.top label[for="lg-en"]{background:var(--ink);color:var(--on-ink)}
#lg-de:focus-visible~.top label[for="lg-de"],#lg-en:focus-visible~.top label[for="lg-en"]{outline:2px solid var(--focus);outline-offset:2px}
@media (max-width:519px){.lang button,.lang label{padding:0 10px}}
.toc-m{flex:none}
.toc-m>summary{list-style:none;display:inline-flex;align-items:center;justify-content:center;gap:9px;height:36px;min-width:40px;padding:0 13px;border:1px solid var(--hairline);border-radius:999px;cursor:pointer;font:600 14px/1 var(--font-sans);color:var(--ink)}
.toc-m>summary::-webkit-details-marker{display:none}
.toc-m>summary::marker{content:""}
.toc-m .bars{display:inline-grid;gap:3px}
.toc-m .bars i{display:block;width:14px;height:1.5px;border-radius:1px;background:currentColor}
@media (max-width:519px){.toc-m>summary{padding:0}.toc-m .sum-text{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}}
.toc-m>nav{position:absolute;right:12px;top:calc(100% + 8px);width:min(340px,calc(100vw - 24px));max-height:calc(100vh - var(--bar) - 24px);overflow:auto;padding:10px;background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-lg);box-shadow:var(--shadow)}
@media (min-width:1100px){.toc-m{display:none}}
/* smallest phones (320 px): logo, menu and both language buttons must fit in about 300 px */
@media (max-width:359px){
  .top-in{gap:6px;padding:0 10px}
  .pill{gap:6px;padding:0 10px}
  .toc-m>summary{min-width:36px}
  .lang button,.lang label{padding:0 7px;font-size:13px}
}
.toc-list,.toc-list ol{list-style:none;margin:0;padding:0}
.toc-list a{display:block;padding:8px 12px;border-radius:8px;color:var(--muted);text-decoration:none;font-size:14.5px;line-height:1.35}
.toc-list a:hover{color:var(--ink);background:var(--sunken)}
.toc-list a[aria-current]{color:var(--ink);background:var(--sunken)}
.toc-list ol a{padding-left:26px;font-size:14px}

/* page frame */
.shell{max-width:1320px;margin:0 auto;padding:0 16px}
@media (min-width:700px){.shell{padding:0 24px}}
.toc{display:none}
@media (min-width:1100px){
  .shell{display:grid;grid-template-columns:200px minmax(0,1fr);gap:64px;padding:0 40px}
  .toc{display:block;position:sticky;top:var(--bar);align-self:start;max-height:calc(100vh - var(--bar));overflow:auto;margin-left:-6px;padding:52px 6px 40px 6px}
  .toc-title{margin:0 0 12px;font:600 13px/1.3 var(--font-sans);color:var(--muted)}
  .toc .toc-list a{padding:6px 0 6px 14px;border-radius:0;border-left:1px solid var(--hairline);background:none}
  .toc .toc-list ol a{padding-left:26px}
  .toc .toc-list a:hover{background:none}
  .toc .toc-list a[aria-current]{border-left-color:var(--ink);background:none;color:var(--ink)}
}
main{min-width:0;padding-bottom:24px}
.prose{max-width:68ch}

/* sections */
.sec{margin-top:120px;padding-top:56px;border-top:1px solid var(--hairline)}
@media (max-width:699px){.sec{margin-top:80px;padding-top:40px}}
.sec>h2{margin:0 0 32px;max-width:20em;font:700 clamp(2rem,1.45rem + 2.2vw,3.05rem)/1.06 var(--font-display);letter-spacing:-.028em;text-wrap:balance}
.h3{margin:72px 0 24px;font:700 clamp(1.4rem,1.2rem + .8vw,1.8rem)/1.2 var(--font-display);letter-spacing:-.016em;text-wrap:balance}
.h3s{margin:48px 0 14px;font:700 1.25rem/1.3 var(--font-display);letter-spacing:-.01em}
.h4{margin:56px 0 14px;font:700 1.15rem/1.3 var(--font-display);letter-spacing:-.01em}
.field-label{display:block;margin:20px 0 6px;font:600 .8rem/1.3 var(--font-sans);color:var(--muted)}
.lead{margin:24px 0 0;max-width:58ch;font-size:clamp(1.12rem,1.02rem + .45vw,1.32rem);line-height:1.55}

/* 1 hero */
.hero{padding:60px 0 0}
@media (min-width:700px){.hero{padding-top:96px}}
.hero h1{margin:0;max-width:18em;font:700 clamp(2.1rem,1.3rem + 3vw,3.7rem)/1.04 var(--font-display);letter-spacing:-.032em;text-wrap:balance}
.hero-sub{margin:30px 0 0;max-width:62ch;color:var(--muted);font-size:clamp(1.06rem,1rem + .3vw,1.22rem);line-height:1.6}
.pipeline{margin-top:72px}
.pipe-h{margin:0 0 26px;font:600 1rem/1.4 var(--font-sans);color:var(--muted);letter-spacing:0}
.pipe{list-style:none;margin:0;padding:0;display:grid}
.stage{position:relative;min-height:30px;padding:0 0 30px 48px}
.stage::before{content:"";position:absolute;left:14px;top:31px;bottom:1px;width:1px;background:var(--hairline)}
.stage:last-child::before{display:none}
.stage.pre-optional::before{background:repeating-linear-gradient(180deg,var(--muted) 0 3px,transparent 3px 7px)}
.node{position:absolute;left:0;top:0;display:grid;place-items:center;width:29px;height:29px;border-radius:50%;border:1.5px solid var(--muted);background:var(--ground);color:var(--ink);font:600 13px/1 var(--font-sans);font-variant-numeric:tabular-nums}
.stage.is-result .node{background:var(--rhetoric);border-color:var(--rhetoric);color:#0b0b0f}
.stage.is-optional .node{border-style:dashed}
.stage-label{display:block;margin:3px 0 6px;font:650 1.06rem/1.3 var(--font-display);letter-spacing:-.005em}
.stage-text{display:block;max-width:44ch;color:var(--muted);font-size:.94rem;line-height:1.55}
@media (min-width:760px){
  .pipe{grid-template-columns:repeat(3,minmax(0,1fr));row-gap:44px}
  .stage{padding:46px 28px 0 0}
  .stage::before{left:37px;right:8px;top:14px;bottom:auto;width:auto;height:1px}
  .stage:nth-child(3n)::before{display:none}
  .stage.pre-optional::before{background:repeating-linear-gradient(90deg,var(--muted) 0 3px,transparent 3px 7px)}
}

/* 2 problem */
.problem-text p{font-size:1.1rem;line-height:1.65}
.problem-text p:last-child{margin-top:1.4em;max-width:30em;font:600 clamp(1.3rem,1.1rem + .8vw,1.6rem)/1.35 var(--font-display);letter-spacing:-.012em}
.facts{list-style:none;margin:0;padding:0;display:grid;gap:14px}
@media (min-width:760px){.facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.fact{display:flex;flex-direction:column;padding:22px 24px 20px;background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-lg)}
.fact .year{margin:0 0 12px;color:var(--muted);font:700 1.75rem/1 var(--font-display);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.fact .sentence{margin:0 0 18px;line-height:1.6}
.fact .src{margin:auto 0 0;padding-top:14px;border-top:1px solid var(--hairline);color:var(--muted);font-size:.875rem;line-height:1.5}
.fact .src a{color:var(--ink)}

/* 3 what Contra does */
.pillars{display:grid;gap:80px}
.pillar{display:grid;gap:22px;align-items:start}
.pillar h3{margin:0 0 14px;font:700 clamp(1.4rem,1.2rem + .8vw,1.85rem)/1.15 var(--font-display);letter-spacing:-.018em}
.pillar-text p{margin:0;max-width:60ch}
@media (min-width:960px){
  .pillar{grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:44px}
  .pillar.tall{grid-template-columns:minmax(0,7fr) minmax(0,5fr)}
  .pillar.lead-pillar{grid-template-columns:minmax(0,1fr);gap:28px}
  .pillar.lead-pillar .pillar-text{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:44px}
}
.shot{margin:0}
.shot .frame{overflow:hidden;background:#000;border:1px solid var(--hairline);border-radius:var(--r-md)}
.shot .pic{display:block;width:100%;height:auto;overflow:hidden}
.shot figcaption{margin-top:12px;max-width:72ch;color:var(--muted);font-size:.875rem;line-height:1.55}
.shot.tall .frame{max-width:320px}
.p2f{width:100%;border-collapse:collapse;line-height:1.5}
.p2f th,.p2f td{padding:16px 24px 16px 0;text-align:left;vertical-align:top;border-top:1px solid var(--hairline)}
.p2f thead th{padding-top:0;border-top:0;color:var(--muted);font:600 .875rem/1.4 var(--font-sans)}
.p2f td:first-child{width:46%;color:var(--muted)}
.p2f td:last-child{font-weight:600}
@media (max-width:699px){
  .p2f thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
  .p2f,.p2f tbody,.p2f tr,.p2f td{display:block;width:auto}
  .p2f tr{padding:16px 0;border-top:1px solid var(--hairline)}
  .p2f td,.p2f td:first-child{width:auto;padding:0;border:0}
  .p2f td:first-child{margin-bottom:8px}
  .p2f td::before{content:attr(data-label);display:block;margin-bottom:2px;color:var(--muted);font-size:.78rem;font-weight:600}
}

/* 4 how it works */
.intro{font-size:1.1rem}
.h3-kinds{margin-top:40px;font-size:1.2rem}
.kinds{list-style:none;margin:0;padding:0;display:grid;gap:12px}
@media (min-width:760px){.kinds{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-width:1240px){.kinds{grid-template-columns:repeat(4,minmax(0,1fr))}}
.kinds li{padding:16px 18px;border:1px solid var(--hairline);border-radius:var(--r-md)}
.kind-text{display:block;margin-top:10px;color:var(--muted);font-size:.92rem;line-height:1.5}
.kind{display:inline-flex;align-items:center;gap:7px;height:24px;padding:0 10px;border-radius:999px;font:600 .78rem/1 var(--font-sans);white-space:nowrap;vertical-align:middle}
.kind i{flex:none;width:8px;height:8px;border-radius:50%}
.kind-measured{background:var(--ink);color:var(--on-ink)}
.kind-measured i{background:var(--on-ink)}
.kind-code{background:var(--sunken);color:var(--ink)}
.kind-code i{box-shadow:inset 0 0 0 1.5px var(--ink)}
.kind-target{padding:0 9px;border:1px dashed var(--muted);color:var(--muted)}
.kind-target i{border:1.5px dashed var(--muted)}
.kind-quoted{padding:0 9px;border:1px solid var(--muted);color:var(--ink)}
.kind-quoted i{background:linear-gradient(90deg,var(--ink) 50%,transparent 50%);box-shadow:inset 0 0 0 1.5px var(--ink)}
.kind-unknown{background:var(--sunken);color:var(--muted)}
.topic{margin-top:112px;padding-top:56px;border-top:1px solid var(--hairline)}
@media (max-width:699px){.topic{margin-top:72px;padding-top:40px}}
.topic-head{margin:0}
.kicker{margin:0 0 12px;color:var(--muted);font:600 .95rem/1.4 var(--font-sans)}
.topic h3{margin:0;max-width:21em;font:700 clamp(1.75rem,1.3rem + 1.8vw,2.6rem)/1.08 var(--font-display);letter-spacing:-.026em;text-wrap:balance}
.story{max-width:76ch;margin-top:44px;padding:26px 28px 12px;background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-lg)}
@media (max-width:699px){.story{padding:22px 18px 8px}}
.story .h4{margin-top:0}
.story p{line-height:1.65}
.steps{list-style:none;max-width:76ch;margin:0;padding:0;counter-reset:step}
.steps>li{position:relative;padding:20px 0 22px 52px;border-top:1px solid var(--hairline);counter-increment:step}
.steps>li::before{content:counter(step);position:absolute;left:0;top:19px;color:var(--muted);font:700 1.4rem/1 var(--font-display);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.step-title{margin:0 0 6px;font:650 1.08rem/1.35 var(--font-display)}
.step-text{margin:0}
.step-why{margin:12px 0 0;color:var(--muted);font-size:.92rem;line-height:1.55}
.why-l{color:var(--ink);font-weight:600}
.groups{max-width:76ch;margin:36px 0 0;padding:4px 22px 20px;border:1px solid var(--hairline);border-radius:var(--r-lg)}
.groups ul{list-style:none;margin:0 0 14px;padding:0;display:flex;flex-wrap:wrap;gap:10px}
.g{display:inline-flex;align-items:center;gap:8px;height:30px;padding:0 12px;border-radius:999px;background:var(--sunken);font:600 .875rem/1 var(--font-sans)}
.g-dot{width:9px;height:9px;border-radius:50%;background:var(--muted)}
.g-glyph{font-size:.75rem;color:var(--muted)}
.g-political .g-dot{background:var(--political)}.g-political .g-glyph{color:var(--political-ink)}
.g-rhetoric .g-dot{background:var(--rhetoric)}.g-rhetoric .g-glyph{color:var(--rhetoric-ink)}
.g-credibility .g-dot{background:var(--credibility)}.g-credibility .g-glyph{color:var(--credibility-ink)}
.g-synthetic .g-dot{background:var(--synthetic)}.g-synthetic .g-glyph{color:var(--synthetic-ink)}
.groups figcaption{color:var(--muted);font-size:.9rem;line-height:1.55}
.tablewrap{max-width:100%}
.nums{width:100%;border-collapse:collapse;font-size:.95rem;line-height:1.5}
.nums thead th{padding:0 16px 10px 0;text-align:left;color:var(--muted);font:600 .8rem/1.3 var(--font-sans)}
.nums tbody th,.nums td{padding:14px 16px 14px 0;text-align:left;vertical-align:top;border-top:1px solid var(--hairline)}
.nums tbody th{width:30%;font-weight:600}
.nums td.k{width:1%;padding-right:0;white-space:nowrap}
.big{font:700 1.42em/1 var(--font-display);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
@media (max-width:699px){
  .nums thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
  .nums,.nums tbody,.nums tr,.nums tbody th,.nums td{display:block;width:auto}
  .nums tr{padding:14px 0;border-top:1px solid var(--hairline)}
  .nums tbody th,.nums td,.nums td.k{width:auto;padding:0;border:0}
  .nums td.v{margin:6px 0 10px}
}
.limits{max-width:76ch;margin-top:48px;padding:22px 26px 12px;background:var(--credibility-tint);border-radius:var(--r-lg)}
@media (max-width:699px){.limits{padding:20px 18px 8px}}
.limits .h4{display:flex;align-items:center;gap:10px;margin:0 0 12px;color:var(--credibility-ink)}
.limits .h4::before{content:"";flex:none;width:10px;height:10px;border-radius:50%;box-shadow:inset 0 0 0 2px currentColor}
.limits ul{margin:0;padding:0 0 0 1.1em}
.limits li{margin:0 0 10px;line-height:1.55}
.limits li::marker{color:var(--credibility-ink)}
.figs{display:grid;gap:40px;margin-top:56px}
.code{margin-top:32px;background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-md)}
.code>summary{display:flex;align-items:center;gap:12px;padding:14px 18px;cursor:pointer;list-style:none;font:600 .95rem/1.4 var(--font-sans);border-radius:var(--r-md)}
.code>summary::-webkit-details-marker{display:none}
.code>summary::before{content:"";flex:none;width:7px;height:7px;margin:0 2px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg)}
.code[open]>summary::before{transform:rotate(45deg)}
.code dl{display:grid;gap:14px;margin:0;padding:2px 18px 18px}
.cp{padding-top:14px;border-top:1px solid var(--hairline)}
.cp dt{font-size:.95rem;line-height:1.45}
.cp dd{margin:6px 0 0}
.cp code{color:var(--muted);font:.82rem/1.6 var(--font-mono);overflow-wrap:anywhere}

/* 5 measured */
.board{display:grid;gap:20px}
.board>.lead{margin:0 0 12px}
.bblock{padding:28px;background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-xl)}
@media (max-width:699px){.bblock{padding:22px 18px}}
.bblock>h3{margin:0 0 8px;font:700 1.5rem/1.2 var(--font-display);letter-spacing:-.015em}
.run{max-width:70ch;margin:0 0 24px;color:var(--muted);font-size:.95rem}
.bgrid{display:grid;gap:24px}
@media (min-width:900px){.bgrid{grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:32px}}
.figs-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:26px 22px;align-content:start}
.fig{margin:0}
.fig .big{display:block;font-size:clamp(2.3rem,1.9rem + 1.5vw,3.25rem);line-height:1;letter-spacing:-.035em;white-space:nowrap}
.fig .big small{color:var(--muted);font-size:.42em;font-weight:600;letter-spacing:0}
.fig .lab{display:block;margin-top:10px;color:var(--muted);font-size:.875rem;line-height:1.45}
.fig.minor .big{font-size:clamp(1.6rem,1.4rem + .8vw,2.1rem)}
.fig.minor .lab{color:var(--ink);font-weight:600}
.fig .detail{display:block;margin-top:6px;color:var(--muted);font-size:.84rem;line-height:1.45}
.divider{grid-column:1/-1;height:1px;background:var(--hairline)}
.caveat{align-self:start;padding:20px 22px;background:var(--credibility-tint);border-radius:var(--r-lg)}
.caveat h4{margin:0 0 8px;color:var(--credibility-ink);font:700 1rem/1.3 var(--font-display)}
.caveat p{margin:0;font-size:.95rem;line-height:1.55}
.pc-main .field-label{margin-top:0}
.stack{display:flex;height:16px;margin:12px 0 14px;overflow:hidden;background:var(--sunken);border-radius:999px}
.stack span{height:100%}
.s-yes{background:var(--synthetic)}
.s-prob{background:repeating-linear-gradient(135deg,var(--synthetic) 0 2px,var(--synthetic-tint) 2px 6px)}
.s-cant{background:var(--hairline)}
.legend{list-style:none;margin:0;padding:0;display:grid;gap:8px;font-size:.92rem}
.legend li{display:flex;align-items:baseline;gap:10px}
.legend .sw{flex:none;width:12px;height:12px;border-radius:3px;transform:translateY(1px)}
.legend b{min-width:2.2ch;text-align:right;font:700 1.1rem/1 var(--font-display);font-variant-numeric:tabular-nums}
.pc-figs{margin-top:28px}
.ttwo{display:grid;gap:20px}
@media (min-width:900px){.ttwo{grid-template-columns:1fr 1fr}}
.tblock{padding:24px;border:1px solid var(--hairline);border-radius:var(--r-xl)}
.tblock h3{margin:0 0 10px;font:700 1.2rem/1.3 var(--font-display)}
.tblock p{margin:0;font-size:.95rem;line-height:1.6}

/* 6 script */
.script-title{margin:0;max-width:22em;font:700 clamp(1.6rem,1.3rem + 1.4vw,2.35rem)/1.12 var(--font-display);letter-spacing:-.022em;text-wrap:balance}
.script-len{margin:14px 0 0;color:var(--muted)}
.script-len b{color:var(--ink);font-variant-numeric:tabular-nums}
.hook{max-width:72ch;margin-top:24px}
.hook p:last-child{font-size:1.05rem}
.tl-bar{list-style:none;display:flex;gap:3px;height:40px;margin:0;padding:0}
.tl-bar li{display:flex;min-width:0;flex-basis:0;position:relative}
.tl-bar a{flex:1;display:grid;place-items:center;min-width:0;overflow:hidden;border-radius:6px;text-decoration:none;font:600 .78rem/1 var(--font-sans);font-variant-numeric:tabular-nums}
.kf-screen-recording{background:var(--ink);color:var(--on-ink)}
.kf-runway-clip{background:repeating-linear-gradient(135deg,var(--sunken) 0 5px,var(--hairline) 5px 8px);color:var(--ink);box-shadow:inset 0 0 0 1px var(--muted)}
.kf-text-card{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1px var(--muted)}
.kf-other{background:var(--sunken);color:var(--ink)}
.tl-axis{display:flex;justify-content:space-between;margin-top:6px;color:var(--muted);font-size:.78rem;font-variant-numeric:tabular-nums}
.tl-legend{list-style:none;display:flex;flex-wrap:wrap;gap:8px 18px;margin:12px 0 0;padding:0;color:var(--muted);font-size:.85rem}
.tl-legend li{display:flex;align-items:center;gap:8px}
.tl-legend .sw{width:22px;height:12px;border-radius:3px}
/* phones: every scene keeps a tap target of at least 36 x 40 px; the bar scrolls sideways instead of shrinking */
@media (max-width:519px){
  .tl{min-width:0;max-width:100%}
  .tl-bar{height:auto;overflow-x:auto;overscroll-behavior-x:contain;padding-bottom:6px;max-width:calc(100vw - 48px)}
  .tl-bar li{min-width:36px;height:40px}
  .tl-axis{display:none}
}
.btn{-webkit-appearance:none;appearance:none;display:inline-flex;align-items:center;gap:8px;height:34px;margin:0;padding:0 14px;border:1px solid var(--hairline);border-radius:999px;background:var(--sunken);color:var(--ink);font:600 .85rem/1 var(--font-sans);cursor:pointer;white-space:nowrap}
.btn:hover{background:var(--ink);color:var(--on-ink);border-color:var(--ink)}
.copy-all-row{margin:24px 0 0}
.btn.copy-all{height:40px;padding:0 18px;background:var(--ink);color:var(--on-ink);border-color:var(--ink);font-size:.92rem}
.btn.copy-all:hover{background:transparent;color:var(--ink)}
.scenes{list-style:none;display:grid;gap:18px;margin:28px 0 0;padding:0}
.scene{padding:24px 26px 20px;background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-xl)}
@media (max-width:699px){.scene{padding:20px 18px 16px}}
.scene p{max-width:72ch}
.scene-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:0 0 4px;font:600 1rem/1.3 var(--font-sans)}
.scene-head .sn{font:700 1.3rem/1 var(--font-display);letter-spacing:-.015em}
.scene-head .st{color:var(--muted);font-variant-numeric:tabular-nums}
.kb{display:inline-flex;align-items:center;gap:8px;height:26px;padding:0 11px;border-radius:999px;background:var(--sunken);color:var(--ink);font:600 .8rem/1 var(--font-sans)}
.kb i{width:16px;height:10px;border-radius:2px}
.voice{max-width:34em;margin:0 0 4px;padding:0;font:600 clamp(1.25rem,1.1rem + .7vw,1.6rem)/1.32 var(--font-display);letter-spacing:-.012em}
.voice p{margin:0}
.scene-note{max-width:72ch;margin:16px 0 0;padding:10px 14px;border-left:3px solid var(--credibility);background:var(--credibility-tint);border-radius:0 var(--r-sm) var(--r-sm) 0;font-size:.95rem;line-height:1.55}
.prompt-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:20px 0 8px}
.prompt-head .field-label{margin:0}
.prompt{margin:0;padding:14px 16px;background:var(--ground);border:1px solid var(--hairline);border-radius:var(--r-md);color:var(--ink);font:.84rem/1.6 var(--font-mono);white-space:pre-wrap;overflow-wrap:anywhere}
.scene .src{margin:18px 0 0;color:var(--muted);font-size:.9rem}
.src-l{font-weight:600}
.scene .src a{color:var(--ink)}
.evidence{margin-top:14px}
.evidence>summary{cursor:pointer;color:var(--muted);font:600 .85rem/1.4 var(--font-sans)}
.evidence p{margin:10px 0 0;color:var(--muted);font-size:.9rem;line-height:1.6}
.plain-list{max-width:76ch;margin:0;padding:0 0 0 1.2em}
.plain-list li{margin:0 0 10px;padding-left:4px;line-height:1.6}
.mustnot li::marker{color:var(--credibility-ink)}
.notes{font-size:.95rem}

/* 7 references */
.refs-intro{color:var(--muted)}
.theme{margin-top:56px}
.theme-h{margin:0;font:700 clamp(1.35rem,1.2rem + .6vw,1.7rem)/1.2 var(--font-display);letter-spacing:-.015em}
.theme-n{margin:6px 0 14px;color:var(--muted);font-size:.9rem}
.refs{list-style:none;margin:0;padding:0}
.ref{display:grid;grid-template-columns:3.6rem minmax(0,1fr);gap:0 18px;padding:22px 0;border-top:1px solid var(--hairline)}
@media (max-width:519px){.ref{grid-template-columns:minmax(0,1fr)}}
.ref:target{background:var(--surface);box-shadow:0 0 0 12px var(--surface);border-radius:2px}
.yr{margin:2px 0 6px;color:var(--muted);font:700 1.15rem/1.2 var(--font-display);font-variant-numeric:tabular-nums}
.rt{margin:0;font:650 1.06rem/1.4 var(--font-display)}
.rm{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:6px 0 0;color:var(--muted);font-size:.875rem}
.badge{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:999px;background:var(--sunken);color:var(--ink);font:600 .75rem/1 var(--font-sans);white-space:nowrap}
.badge.vid{background:transparent;box-shadow:inset 0 0 0 1px var(--ink)}
.rf{max-width:70ch;margin:12px 0 0;line-height:1.6}
.rl,.rv{max-width:70ch;margin:8px 0 0;color:var(--muted);font-size:.9rem;line-height:1.55}
.rl b{color:var(--ink);font-weight:600}
.rv .badge{margin-right:8px}

/* 8 fit test */
.fitq{list-style:none;display:grid;gap:16px;margin:32px 0 0;padding:0}
@media (min-width:860px){.fitq{grid-template-columns:1fr 1fr}}
.fitq li{padding:24px 26px;background:var(--surface);border:1px solid var(--hairline);border-radius:var(--r-xl)}
.fitq .field-label{margin-top:0}
.fitq .q{margin:0;font:600 clamp(1.15rem,1.05rem + .4vw,1.35rem)/1.4 var(--font-display);letter-spacing:-.008em}
.howlist{max-width:70ch;margin:0;padding:0 0 0 1.3em}
.howlist li{margin:0 0 12px;padding-left:4px;line-height:1.6}
.cx-by{max-width:76ch;margin:0 0 20px;padding:12px 16px;border:1px solid var(--hairline);border-radius:var(--r-md);background:var(--surface);color:var(--muted);font-size:.95rem;line-height:1.5}
.cx-part{max-width:76ch}
.cx-short{font-size:1.1rem;line-height:1.6}
.cx-files,.cx-limits{max-width:76ch;margin:0;padding:0;list-style:none}
.cx-files li{display:flex;flex-wrap:wrap;gap:4px 12px;padding:10px 0;border-top:1px solid var(--hairline);line-height:1.5}
.cx-files code{font:500 .85rem/1.5 var(--font-mono);overflow-wrap:anywhere}
.cx-files span{color:var(--muted);flex:1 1 260px}
.cx-limits li{position:relative;padding:8px 0 8px 22px;line-height:1.6}
.cx-limits li::before{content:"";position:absolute;left:2px;top:17px;width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--credibility)}

/* 9 honest limits */
.biglimits{list-style:none;max-width:76ch;margin:0;padding:0}
.biglimits li{position:relative;padding:18px 0 18px 30px;border-top:1px solid var(--hairline);line-height:1.6}
.biglimits li::before{content:"";position:absolute;left:2px;top:27px;width:10px;height:10px;border-radius:50%;box-shadow:inset 0 0 0 2px var(--credibility)}

/* footer */
.foot{margin-top:120px;border-top:1px solid var(--hairline)}
.foot-in{max-width:1320px;margin:0 auto;padding:36px 16px 56px;color:var(--muted);font-size:.875rem;line-height:1.6}
@media (min-width:700px){.foot-in{padding:40px 24px 64px}}
@media (min-width:1100px){.foot-in{padding:40px 40px 64px 304px}}
.foot p{max-width:80ch;margin:0 0 6px}
.foot .refs-line{color:var(--ink);font-weight:600}

@media (prefers-reduced-motion:no-preference){
  .btn,.lang button,.toc-list a{transition:background-color .15s ease,color .15s ease,border-color .15s ease}
}

/* print: the visible language only, light, no controls.
   An A4 page is about 690 CSS px wide, so the narrow (phone) layout applies on purpose: one column for the
   pipeline, pillars and fit test. Only the tables go back to real tables, and nothing that carries meaning
   depends on background colours, because a reader can switch "background graphics" off. */
@media print{
  :root{--ground:#fff;--surface:#fff;--sunken:#f0f0f3;--ink:#000;--muted:#3c3c43;--hairline:#c8c8cc;--on-ink:#fff;--focus:#000;
    --political:#6e56cf;--political-ink:#5240b8;--rhetoric:#ea5f22;--rhetoric-ink:#b03f0f;--credibility:#bf8700;--credibility-tint:#fdf3cf;--credibility-ink:#5c4100;
    --synthetic:#0d9490;--synthetic-tint:#dcf5f3;--synthetic-ink:#0b6f6b;color-scheme:light}
  @page{margin:16mm 14mm}
  body{font-size:10.5pt;line-height:1.5}
  .top,.toc,.toc-m,.skip,.btn,.copy-all-row,#live{display:none!important}
  .shell{display:block;max-width:none;padding:0}
  .hero{padding-top:0}
  .sec,.topic{margin-top:26pt;padding-top:14pt}
  h1,h2,h3,h4,h5,.kicker,.field-label{break-after:avoid}
  .fact,.pillar,.scene,.ref,.bblock,.tblock,.limits,.caveat,.story,.steps>li,.nums tr,.shot,.fitq li,.cp,.groups{break-inside:avoid}
  .shot .frame{max-width:15cm;background:none}
  .shot.tall .frame{max-width:6cm}
  a{text-decoration:none}
  .refs a[target="_blank"]::after,.facts a[target="_blank"]::after{content:" <" attr(href) ">";color:#3c3c43;font-size:8pt;font-weight:400;overflow-wrap:anywhere}
  /* tables: back from stacked cards to rows and columns */
  .nums,.p2f{display:table;width:100%}
  .nums thead,.p2f thead{display:table-header-group;position:static;width:auto;height:auto;overflow:visible;clip:auto}
  .nums tbody,.p2f tbody{display:table-row-group}
  .nums tr,.p2f tr{display:table-row;padding:0;border:0}
  .nums thead th,.p2f thead th{display:table-cell;padding:0 10pt 4pt 0}
  .nums tbody th,.nums td,.nums td.k,.p2f td,.p2f td:first-child{display:table-cell;margin:0;padding:6pt 10pt 6pt 0;border-top:1px solid var(--hairline)}
  .nums tbody th{width:30%}
  .nums td.k{width:1%;padding-right:0;white-space:nowrap}
  .p2f td:first-child{width:46%}
  .p2f td::before{content:none;display:none}
  /* chips and timeline: outlines instead of fills, so they survive without background graphics */
  .kind,.kind-measured,.kind-code,.kind-target,.kind-quoted,.kind-unknown{background:none;color:#000;border:1px solid #000;box-shadow:none}
  .kind-target{border-style:dashed}
  .kind-measured{border-width:2px}
  .kind i,.kind-code i,.kind-quoted i,.kind-target i{background:none;box-shadow:none;border:1.5px solid #000}
  .kind-measured i{border-width:4px}
  .kind-target i{border-style:dashed}
  .kf-screen-recording,.kf-runway-clip,.kf-text-card,.kf-other{background:none;color:#000;box-shadow:none;border:1px solid #000}
  .kf-screen-recording{border-width:2.5px}
  .kf-runway-clip{border-style:dashed;border-width:1.5px}
  .stack,.stack span,.legend .sw,.node,.g-dot,.pill i,.limits,.caveat,.scene-note{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .foot{margin-top:24pt}
  .foot-in{padding:12pt 0 0}
}
`;

/* ───────────────────────── client JS ───────────────────────── */
const HEAD_JS = `(function(){var r=document.documentElement;r.className=r.className.replace(/\\bnojs\\b/,'js');var l=null;try{l=localStorage.getItem(${JSON.stringify(STORAGE_KEY)})}catch(e){}if(l!=='de'&&l!=='en'){var n='';try{n=(navigator.languages&&navigator.languages[0])||navigator.language||''}catch(e){}l=/^de\\b/i.test(n)?'de':'en'}r.setAttribute('data-lang',l);r.setAttribute('lang',l)})();`;

const BODY_JS = `(function(){
var root=document.documentElement,KEY=${JSON.stringify(STORAGE_KEY)},TITLES=__TITLES__;
function cur(){return root.getAttribute('data-lang')==='en'?'en':'de'}
function each(sel,fn){var n=document.querySelectorAll(sel);for(var i=0;i<n.length;i++)fn(n[i])}
function sync(){var l=cur();if(TITLES[l])document.title=TITLES[l];
each('[data-lang-set]',function(b){b.setAttribute('aria-pressed',String(b.getAttribute('data-lang-set')===l))});
each('img[data-alt-'+l+']',function(im){im.setAttribute('alt',im.getAttribute('data-alt-'+l))});
each('[data-aria-'+l+']',function(el){el.setAttribute('aria-label',el.getAttribute('data-aria-'+l))})}
function setLang(l){if(l!=='de'&&l!=='en')return;root.setAttribute('data-lang',l);root.setAttribute('lang',l);try{localStorage.setItem(KEY,l)}catch(e){}sync()}
function announce(msg){var live=document.getElementById('live');if(!live||!msg)return;live.textContent='';setTimeout(function(){live.textContent=msg},40)}
function copyText(text){return new Promise(function(resolve,reject){
function fallback(){var act=document.activeElement,sel=window.getSelection&&window.getSelection(),old=sel&&sel.rangeCount?sel.getRangeAt(0):null,ta=null,ok=false;
try{ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.position='fixed';ta.style.top='0';ta.style.left='0';ta.style.opacity='0';ta.style.fontSize='16px';document.body.appendChild(ta);ta.focus();ta.select();ta.setSelectionRange(0,text.length);ok=document.execCommand('copy')}catch(e){ok=false}
if(ta&&ta.parentNode)ta.parentNode.removeChild(ta);
try{if(act&&act.focus)act.focus();if(sel&&old){sel.removeAllRanges();sel.addRange(old)}}catch(e){}
ok?resolve():reject(new Error('copy'))}
if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(resolve,fallback)}else{fallback()}})}
function report(btn,ok){var msg=btn.getAttribute(ok?'data-done':'data-fail');if(ok){if(!btn.hasAttribute('data-label'))btn.setAttribute('data-label',btn.textContent);btn.textContent=msg;clearTimeout(btn._t);btn._t=setTimeout(function(){btn.textContent=btn.getAttribute('data-label')},2000)}announce(msg)}
document.addEventListener('click',function(e){var t=e.target;if(!t||!t.closest)return;
var om=document.querySelector('.toc-m[open]');if(om&&!om.contains(t))om.removeAttribute('open');
var b=t.closest('[data-lang-set]');if(b){setLang(b.getAttribute('data-lang-set'));return}
var c=t.closest('[data-copy]');if(c){var pre=document.getElementById(c.getAttribute('data-copy'));if(pre)copyText(pre.textContent).then(function(){report(c,true)},function(){report(c,false)});return}
var a=t.closest('[data-copy-all]');if(a){var lg=a.getAttribute('data-copy-all'),out=[];each('pre[data-prompt-lang="'+lg+'"]',function(p){out.push(p.getAttribute('data-scene')+'\\n'+p.textContent)});copyText(out.join('\\n\\n')).then(function(){report(a,true)},function(){report(a,false)});return}
var k=t.closest('.toc-m a');if(k){var d=k.closest('details');if(d)d.removeAttribute('open')}});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){var d=document.querySelector('.toc-m[open]');if(d){d.removeAttribute('open');var s=d.querySelector('summary');if(s)s.focus()}}});
sync();
if('IntersectionObserver' in window){var map={};each('.toc-list a[href^="#"]',function(a){var id=a.getAttribute('href').slice(1);(map[id]=map[id]||[]).push(a)});var curId=null;
function mark(id){if(curId===id)return;curId=id;for(var k in map){for(var i=0;i<map[k].length;i++){if(k===id)map[k][i].setAttribute('aria-current','location');else map[k][i].removeAttribute('aria-current')}}}
var io=new IntersectionObserver(function(en){for(var i=0;i<en.length;i++){if(en[i].isIntersecting)mark(en[i].target.id)}},{rootMargin:'-30% 0px -65% 0px'});
for(var id in map){var el=document.getElementById(id);if(el)io.observe(el)}}
var opened=[];window.addEventListener('beforeprint',function(){each('main details:not([open])',function(d){d.setAttribute('open','');opened.push(d)})});
window.addEventListener('afterprint',function(){for(var i=0;i<opened.length;i++)opened[i].removeAttribute('open');opened=[]});
})();`;

/* ───────────────────────── assemble ───────────────────────── */
const sections = [hero(), problemSection(), whatSection(), howSection(), codexSection(), measuredSection(), scriptSection(), refsSection(), fitSection(), limitsSection()].filter(Boolean);
const titles = { de: t('doc_title', 'de'), en: t('doc_title', 'en') };
const safeJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const toc = tocList();
const defs = imageDefs(); // after all sections: figure() has registered every picture by now

const html = `<!doctype html>
<html lang="de" data-lang="de" class="nojs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark light">
<meta name="generator" content="docs/explainer/build.mjs">
<title>${esc(titles.de)}</title>
<link rel="icon" href="data:,">
<style>${CSS}</style>
<script>${HEAD_JS}</script>
</head>
<body>
<input type="radio" name="lg" id="lg-de" class="lg sr-only" lang="de" aria-label="Deutsch" checked><input type="radio" name="lg" id="lg-en" class="lg sr-only" lang="en" aria-label="English">
${defs}
<a class="skip" href="#main">${biUi('skip')}</a>
<header class="top">
<div class="top-in">
<a class="brand" href="#top"><span class="pill">Contra<i aria-hidden="true"></i></span><span class="brand-sub">${biUi('brand_sub')}</span></a>
<details class="toc-m"><summary><span class="bars" aria-hidden="true"><i></i><i></i><i></i></span><span class="sum-text">${biUi('toc_label')}</span></summary><nav aria-label="${esc(t('toc_label', 'de'))}" data-aria-de="${esc(t('toc_label', 'de'))}" data-aria-en="${esc(t('toc_label', 'en'))}">${toc}</nav></details>
<div class="lang lang-js" role="group" aria-label="${esc(t('lang_group', 'de'))}" data-aria-de="${esc(t('lang_group', 'de'))}" data-aria-en="${esc(t('lang_group', 'en'))}"><button type="button" data-lang-set="de" aria-pressed="true" lang="de">Deutsch</button><button type="button" data-lang-set="en" aria-pressed="false" lang="en">English</button></div>
<div class="lang lang-nojs" aria-hidden="true"><label for="lg-de" lang="de">Deutsch</label><label for="lg-en" lang="en">English</label></div>
</div>
</header>
<div class="shell">
<nav class="toc" aria-label="${esc(t('toc_label', 'de'))}" data-aria-de="${esc(t('toc_label', 'de'))}" data-aria-en="${esc(t('toc_label', 'en'))}"><p class="toc-title">${biUi('toc_label')}</p>${toc}</nav>
<main id="main" tabindex="-1">
${sections.join('\n')}
</main>
</div>
${footer()}
<p id="live" class="sr-only" aria-live="polite"></p>
<script>${BODY_JS.replace('__TITLES__', safeJson(titles))}</script>
</body>
</html>
`;

/* safety net: no heading may come out empty (an empty <h1> or <h3> is worse than a missing section) */
for (const m of html.matchAll(/<(h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
  if (m[3].replace(/<[^>]*>/g, '').trim()) continue;
  const id = /\sid="([^"]+)"/.exec(m[2]);
  fail(`empty <${m[1]}${id ? ` id="${id[1]}"` : ''}> in the page`);
}
if (errors.length) {
  console.error(JSON.stringify({ written: false, out: relative(process.cwd(), OUT) || OUT, errors, notes }, null, 2));
  console.error('Build stopped: the page was not written, the old page is unchanged.');
  process.exit(1);
}
writeFileSync(OUT, html, 'utf8');

/* ───────────────────────── self-check of the written page ───────────────────────── */
for (const e of PAGE.de_for_en ?? []) if (has(e?.en) && !usedTr.has(norm(e.en))) note(`page.json de_for_en: German text not used (its English source may have changed): "${norm(e.en).slice(0, 70)}"`);

function selfCheck(doc) {
  const s = doc.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, 'data:IMAGE');
  const r = {};
  r.bytes = Buffer.byteLength(doc, 'utf8');
  r.h1 = (s.match(/<h1[\s>]/gi) ?? []).length;
  const ids = [...s.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  r.duplicate_ids = [...new Set(ids.filter((x, i) => ids.indexOf(x) !== i))];
  const idSet = new Set(ids);
  r.broken_anchors = [...new Set([...s.matchAll(/href="#([^"]*)"/g)].map((m) => m[1]).filter((x) => x && !idSet.has(x)))];
  const imgs = [...s.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const pics = [...s.matchAll(/<svg class="pic"[^>]*>/gi)].map((m) => m[0]);
  r.images = imgs.length + pics.length;
  r.image_files_embedded_once = (s.match(/<image\s[^>]*href="data:IMAGE"/gi) ?? []).length;
  r.images_without_alt = imgs.filter((x) => !/\salt="[^"]+"/.test(x)).length + pics.filter((x) => !/\saria-label="[^"]+"/.test(x) || !/\srole="img"/.test(x)).length;
  r.pre_without_lang = (s.match(/<pre\b(?![^>]*\slang=")[^>]*>/gi) ?? []).length;
  const http = [...s.matchAll(/https?:\/\//gi)];
  r.http_total = http.length;
  r.http_in_a_href = 0;
  r.http_elsewhere = [];
  for (const m of http) {
    const before = s.slice(Math.max(0, m.index - 300), m.index);
    if (/<a\s[^<>]*href="$/.test(before)) r.http_in_a_href++;
    else r.http_elsewhere.push(s.slice(Math.max(0, m.index - 50), m.index + 50).replace(/\s+/g, ' '));
  }
  r.network_loaders = (s.match(/<(?:script|img|image|use|link|iframe|source|video|audio|embed|object)\b[^>]*\s(?:src|href|xlink:href|data)="(?!data:|#)[^"]*"/gi) ?? []).length
    + (s.match(/url\(\s*['"]?(?!data:)[a-z]+:/gi) ?? []).length + (s.match(/@import/gi) ?? []).length;
  /* heading order per language view (headings of the other language are hidden) */
  const levelsOf = (lang) => {
    const other = lang === 'de' ? 'en' : 'de';
    let depth = 0;
    const out = [];
    const re = /<(\/?)(div|section|article|aside|ol|ul|li|figure|details|span|p|h[1-6]|hgroup|header|footer|nav|main|table|tbody|thead|tr|td|th|blockquote|dl|dt|dd|summary|pre|code|a|b|i|small|time|button|label)(\s[^>]*)?>/gi;
    const stack = [];
    let hidden = 0;
    let m;
    while ((m = re.exec(s))) {
      const [, close, tag, attrs = ''] = m;
      if (close) { const top = stack.pop(); if (top) hidden--; continue; }
      const isHidden = new RegExp(`class="[^"]*\\bl-${other}\\b`).test(attrs);
      stack.push(isHidden);
      if (isHidden) hidden++;
      if (/^h[1-6]$/i.test(tag) && hidden === 0) out.push(Number(tag[1]));
      depth++;
    }
    return out;
  };
  r.heading_jumps = {};
  for (const lang of LANGS) {
    const lv = levelsOf(lang);
    const jumps = [];
    for (let i = 1; i < lv.length; i++) if (lv[i] > lv[i - 1] + 1) jumps.push(`h${lv[i - 1]}->h${lv[i]} at #${i}`);
    r.heading_jumps[lang] = { headings: lv.length, h1: lv.filter((x) => x === 1).length, jumps };
  }
  return r;
}
const report = selfCheck(html);
/* the inline scripts are compiled (not run) so a syntax error shows up here, not in the reader's browser */
report.inline_js_compiles = true;
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  try { new Function(m[1]); } catch (e) { report.inline_js_compiles = false; note(`inline script does not compile: ${e.message}`); }
}
report.out = relative(process.cwd(), OUT) || OUT;
report.sections = [...rendered];
report.images_embedded = Object.fromEntries(usedImages);
const unusedImgs = [];
try {
  const { readdirSync } = await import('node:fs');
  for (const f of readdirSync(IMG)) if (/\.(png|jpe?g|webp|gif)$/i.test(f) && !usedImages.has(f)) unusedImgs.push(f);
} catch { /* no img folder */ }
if (unusedImgs.length) note(`images in img/ not used on the page: ${unusedImgs.join(', ')}`);
report.notes = notes;
console.log(JSON.stringify(report, null, 2));
