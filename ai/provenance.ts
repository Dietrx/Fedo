/**
 * What a picture FILE says about its own origin, read from its bytes. No network, no `chrome.*`, no `document`, no
 * dependency → runs in the service worker, in Node tests and in Local mode.
 *
 *   Step 1  collect the metadata blocks of the file (JPEG segments, PNG chunks, WebP chunks; other formats: the first
 *           256 KB and the last 64 KB as one block)
 *   Step 2  every block as two strings: latin1 as it is, and the same with NUL bytes removed (EXIF UserComment is UTF-16)
 *   Step 3  look for the markers of the table in `findingsIn`
 *
 * Four limits. The reader of a result must be told all of them:
 *   1. No signature check. A finding is "the file says", never "verified".
 *   2. A C2PA block can hold the manifests of ingredients (pictures the final one was made from). A text search cannot
 *      tell whether an AI code belongs to the final picture or to an ingredient → the wording is "mention AI".
 *   3. That C2PA assertions are stored uncompressed, so that the code is findable as plain bytes, is UNVERIFIED: the
 *      C2PA rows were only tested against hand-built bytes, never against a real credentialed file.
 *   4. Metadata is removable and changeable with any editor, and screenshots and social-media copies carry none.
 *      "No origin data" says nothing in either direction.
 *
 * Also UNVERIFIED: the IPTC codes are matched as text wherever they stand in the metadata (the XMP property name
 * `Iptc4xmpExt:DigitalSourceType` is not checked), the Midjourney "Job ID" marker comes from secondary sources, and
 * the tool list is from general knowledge.
 */
import type { OriginClaim, OriginFinding, OriginReport } from "@contracts";

/** One metadata block of the file. `keyword` only for PNG text chunks. */
interface Block {
  kind: "exif" | "xmp" | "c2pa" | "text" | "raw";
  keyword?: string;
  data: Uint8Array;
}

const HEAD_BYTES = 256 * 1024;
const TAIL_BYTES = 64 * 1024;
const SOURCE_TYPE = "digitalsourcetype/";

/**
 * Names of AI image tools. Matched ONLY in the fields where a program names itself (EXIF `Software`, XMP
 * `xmp:CreatorTool`, PNG `Software`), never in free text: a caption may say "not Midjourney".
 * `DALL·E` is listed with the two bytes its middle dot has in UTF-8, because blocks are read as latin1.
 */
const TOOL_NAMES = ["Midjourney", "DALL·E", "ChatGPT", "Stable Diffusion", "ComfyUI", "Firefly", "Imagen", "Gemini", "Grok", "FLUX", "Ideogram", "Leonardo", "NovelAI", "InvokeAI", "Fooocus", "Draw Things"];
const TOOL = /\b(Midjourney|DALL(?:Â?·|[- ])?E|ChatGPT|Stable Diffusion|ComfyUI|Firefly|Imagen|Gemini|Grok|FLUX|Ideogram|Leonardo|NovelAI|InvokeAI|Fooocus|Draw Things)\b/i;

/** Never throws. Anything that is not a readable picture file → `{ format: "other", hasMetadata: false, findings: [] }`. */
export function readOrigin(bytes: Uint8Array): OriginReport {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length < 4) return nothing();
    const format = formatOf(bytes);
    const blocks = format === "jpeg" ? jpegBlocks(bytes) : format === "png" ? pngBlocks(bytes) : format === "webp" ? webpBlocks(bytes) : rawBlocks(bytes);
    const findings = findingsIn(blocks);
    // A format we cannot walk has no block list → "has metadata" only when a marker was found.
    return { format, hasMetadata: format === "other" ? findings.length > 0 : blocks.length > 0, findings };
  } catch {
    return nothing();
  }
}

const nothing = (): OriginReport => ({ format: "other", hasMetadata: false, findings: [] });

function formatOf(b: Uint8Array): OriginReport["format"] {
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (startsWith(b, "\x89PNG\r\n\x1a\n")) return "png";
  if (startsWith(b, "RIFF") && startsWith(b, "WEBP", 8)) return "webp";
  return "other";
}

// ── Step 1: block walkers (every read is bounds-checked; a damaged or cut file ends the walk) ─────────────────

/** Segments up to the picture data (`FF DA`): APP1 Exif, APP1 XMP and extended XMP, APP11 (C2PA), COM. */
function jpegBlocks(b: Uint8Array): Block[] {
  const out: Block[] = [];
  const app11: Uint8Array[] = [];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // markers without a length
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const length = (b[i + 2]! << 8) | b[i + 3]!;
    if (length < 2) break;
    const seg = b.subarray(i + 4, Math.min(i + 2 + length, b.length));
    if (marker === 0xe1 && startsWith(seg, "Exif\0\0")) out.push({ kind: "exif", data: seg });
    else if (marker === 0xe1 && (startsWith(seg, "http://ns.adobe.com/xap/1.0/\0") || startsWith(seg, "http://ns.adobe.com/xmp/extension/\0"))) out.push({ kind: "xmp", data: seg });
    else if (marker === 0xeb) app11.push(app11Payload(seg));
    else if (marker === 0xfe) out.push({ kind: "text", data: seg });
    i += 2 + length;
  }
  // One content-credentials store is usually cut into several APP11 segments → searched as one piece.
  const joined = join(app11);
  if (joined.length) {
    const text = latin1(joined);
    if (text.includes("jumb") && text.includes("c2pa")) out.push({ kind: "c2pa", data: joined });
  }
  return out;
}

/**
 * An APP11 segment starts with "JP", a box number (2 bytes) and a packet number (4 bytes); every packet after the
 * first repeats the 8-byte box header. Both are cut off so a text that crosses a segment border stays in one piece.
 */
function app11Payload(seg: Uint8Array): Uint8Array {
  if (!startsWith(seg, "JP") || seg.length < 8) return seg;
  const packet = ((seg[4]! << 24) | (seg[5]! << 16) | (seg[6]! << 8) | seg[7]!) >>> 0;
  return seg.subarray(packet > 1 ? 16 : 8);
}

/** Chunks `tEXt`, uncompressed `iTXt`, `eXIf`, `caBX` (C2PA). `zTXt` and compressed `iTXt` are skipped (would need async inflate). */
function pngBlocks(b: Uint8Array): Block[] {
  const out: Block[] = [];
  let i = 8;
  while (i + 8 <= b.length) {
    const length = u32be(b, i);
    const type = latin1(b.subarray(i + 4, i + 8));
    const data = b.subarray(i + 8, Math.min(i + 8 + length, b.length));
    if (type === "IEND") break;
    if (type === "eXIf") out.push({ kind: "exif", data });
    else if (type === "caBX") out.push({ kind: "c2pa", data });
    else if (type === "tEXt" || type === "iTXt") {
      const end = data.indexOf(0);
      if (end > 0) {
        const keyword = latin1(data.subarray(0, end));
        let value: Uint8Array | undefined = data.subarray(end + 1);
        if (type === "iTXt") {
          // compression flag, compression method, language tag \0, translated keyword \0, text
          const compressed = data[end + 1] !== 0;
          const lang = data.indexOf(0, end + 3);
          const translated = lang < 0 ? -1 : data.indexOf(0, lang + 1);
          value = compressed || translated < 0 ? undefined : data.subarray(translated + 1);
        }
        if (value) out.push({ kind: keyword === "XML:com.adobe.xmp" ? "xmp" : "text", keyword, data: value });
      }
    }
    i += 12 + length; // length + type + data + CRC
  }
  return out;
}

/** RIFF chunks `EXIF`, `XMP ` and `C2PA` (they sit after the picture data). */
function webpBlocks(b: Uint8Array): Block[] {
  const out: Block[] = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = latin1(b.subarray(i, i + 4));
    const length = u32le(b, i + 4);
    const data = b.subarray(i + 8, Math.min(i + 8 + length, b.length));
    if (type === "EXIF") out.push({ kind: "exif", data });
    else if (type === "XMP ") out.push({ kind: "xmp", data });
    else if (type === "C2PA") out.push({ kind: "c2pa", data });
    i += 8 + length + (length % 2); // chunks are padded to an even length
  }
  return out;
}

/** Any other format: the first 256 KB and the last 64 KB, searched as one block. */
function rawBlocks(b: Uint8Array): Block[] {
  const data = b.length <= HEAD_BYTES + TAIL_BYTES ? b : join([b.subarray(0, HEAD_BYTES), b.subarray(b.length - TAIL_BYTES)]);
  return [{ kind: "raw", data }];
}

// ── Step 2 and 3: two strings per block, then the marker table ────────────────────────────────────────────────

function findingsIn(blocks: Block[]): OriginFinding[] {
  const found: OriginFinding[] = [];
  const add = (source: OriginFinding["source"], claim: OriginClaim, tool?: string) => {
    if (!found.some((f) => f.source === source && f.claim === claim && f.tool === tool)) found.push(tool ? { source, claim, tool } : { source, claim });
  };
  const other: string[] = [];

  for (const block of blocks) {
    const text = latin1(block.data);
    const both = [text, text.replace(/\0/g, "")];
    // An unknown format has no chunk names: content credentials are recognised by their box names alone.
    const credentials = block.kind === "c2pa" || (block.kind === "raw" && text.includes("jumb") && text.includes("c2pa"));
    if (credentials) {
      // content credentials: the file carries them; what they say about the source is a second question
      const claims = sourceClaims(both);
      for (const claim of claims.length ? claims : (["present"] as const)) add("c2pa", claim);
      continue;
    }
    other.push(...both);

    if (block.kind === "text" && block.keyword) {
      const keyword = block.keyword.toLowerCase();
      if (keyword === "parameters" && both.some(webUiSettings)) add("generator", "ai_generated", "Stable Diffusion web UI");
      if ((keyword === "workflow" || keyword === "prompt") && both.some(comfyGraph)) add("generator", "ai_generated", "ComfyUI");
      if (keyword === "software") addTool(text, add);
    }
    if (block.kind === "exif" || block.kind === "raw") {
      if (both.some(webUiSettings)) add("generator", "ai_generated", "Stable Diffusion web UI"); // EXIF UserComment
      if (block.kind === "exif") addTool(exifSoftware(block.data), add);
    }
    if (block.kind === "xmp" || block.kind === "raw") {
      for (const m of text.matchAll(/xmp:CreatorTool\s*(?:=\s*["']([^"']{0,200})["']|>([^<]{0,200})<)/g)) addTool(m[1] ?? m[2], add);
    }
    if (both.some((t) => /Job ID: [0-9a-f]{8}-[0-9a-f]{4}-/i.test(t))) add("generator", "ai_generated", "Midjourney");
  }

  // The same source-type codes outside content credentials: IPTC photo metadata (XMP).
  const iptc = sourceClaims(other).map((claim): OriginFinding => ({ source: "iptc", claim }));
  // Order for the reader: content credentials, then metadata, then traces of a tool.
  return [...found.filter((f) => f.source === "c2pa"), ...iptc, ...found.filter((f) => f.source === "generator")];
}

/** IPTC digital source type codes (also used inside C2PA actions). An AI code wins over a capture code. */
function sourceClaims(texts: string[]): OriginClaim[] {
  const has = (code: string) => texts.some((t) => t.includes(SOURCE_TYPE + code));
  const claims: OriginClaim[] = [];
  if (has("trainedAlgorithmicMedia")) claims.push("ai_generated");
  if (has("compositeWithTrainedAlgorithmicMedia") || has("compositeSynthetic")) claims.push("ai_edited");
  if (claims.length) return claims;
  if (has("digitalCapture") || has("computationalCapture")) claims.push("capture");
  if (has("screenCapture")) claims.push("screen_capture");
  return claims;
}

/** The settings line the Stable Diffusion web UI writes ("Steps: 20, Sampler: Euler a, CFG scale: 7, Seed: …"). */
const webUiSettings = (t: string) => /Steps: \d+/.test(t) && /(Sampler|CFG scale|Seed): /.test(t);

/** The node graph ComfyUI stores under `prompt` / `workflow`. */
const comfyGraph = (t: string) => t.trimStart().startsWith("{") && (t.includes('"class_type"') || t.includes('"nodes"'));

function addTool(field: string | undefined, add: (source: OriginFinding["source"], claim: OriginClaim, tool?: string) => void): void {
  const hit = field?.match(TOOL)?.[1];
  if (!hit) return;
  const plain = hit.toLowerCase();
  add("generator", "ai_generated", TOOL_NAMES.find((n) => n.toLowerCase() === plain) ?? (plain.startsWith("dall") ? "DALL·E" : hit));
}

/** EXIF tag 0x0131 `Software` from the first image directory of a TIFF block (with or without the "Exif\0\0" lead). */
function exifSoftware(d: Uint8Array): string | undefined {
  const o = startsWith(d, "Exif\0\0") ? 6 : 0;
  const little = d[o] === 0x49 && d[o + 1] === 0x49;
  if (!little && !(d[o] === 0x4d && d[o + 1] === 0x4d)) return undefined;
  const u16 = (p: number) => (p < 0 || p + 2 > d.length ? -1 : little ? d[p]! | (d[p + 1]! << 8) : (d[p]! << 8) | d[p + 1]!);
  const u32 = (p: number) => (p < 0 || p + 4 > d.length ? -1 : little ? u32le(d, p) : u32be(d, p));
  if (u16(o + 2) !== 42) return undefined;
  const first = u32(o + 4);
  if (first < 0) return undefined;
  const dir = o + first;
  const entries = Math.min(u16(dir), 512);
  for (let k = 0; k < entries; k++) {
    const entry = dir + 2 + k * 12;
    if (u16(entry) !== 0x0131) continue;
    const count = u32(entry + 4);
    if (u16(entry + 2) !== 2 || count < 1 || count > 512) return undefined; // 2 = ASCII
    const at = count <= 4 ? entry + 8 : o + u32(entry + 8);
    if (at < o || at + count > d.length) return undefined;
    return latin1(d.subarray(at, at + count)).replace(/\0.*$/s, "");
  }
  return undefined;
}

// ── bytes ─────────────────────────────────────────────────────────────────────────────────────────────────────

function startsWith(b: Uint8Array, ascii: string, at = 0): boolean {
  if (at + ascii.length > b.length) return false;
  for (let i = 0; i < ascii.length; i++) if (b[at + i] !== ascii.charCodeAt(i)) return false;
  return true;
}

/** Callers checked that four bytes are there; a missing byte reads as 0. */
const u32be = (b: Uint8Array, p: number) => (((b[p] ?? 0) << 24) | ((b[p + 1] ?? 0) << 16) | ((b[p + 2] ?? 0) << 8) | (b[p + 3] ?? 0)) >>> 0;
const u32le = (b: Uint8Array, p: number) => ((b[p] ?? 0) | ((b[p + 1] ?? 0) << 8) | ((b[p + 2] ?? 0) << 16) | ((b[p + 3] ?? 0) << 24)) >>> 0;

function latin1(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
