/**
 * The origin reader against HAND-BUILT bytes only (no third-party file, nothing on disk). That real content
 * credentials store their assertions uncompressed is UNVERIFIED: these tests prove the walkers and the marker table,
 * not that a real credentialed file is read correctly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readOrigin } from "../provenance";

// ── byte helpers ──────────────────────────────────────────────────────────────────────────────────────────────

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const be32 = (n: number) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const le32 = (n: number) => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
const utf16le = (s: string) => Uint8Array.from([...s].flatMap((c) => [c.charCodeAt(0) & 0xff, 0]));

/** One PNG chunk: length, type, data, CRC (the reader does not check the CRC → zeros). */
const pngChunk = (type: string, data: Uint8Array | string) => {
  const d = typeof data === "string" ? bytes(data) : data;
  return cat(be32(d.length), bytes(type), d, be32(0));
};
const png = (...chunks: Uint8Array[]) => cat(bytes("\x89PNG\r\n\x1a\n"), pngChunk("IHDR", new Uint8Array(13)), ...chunks, pngChunk("IDAT", new Uint8Array(4)), pngChunk("IEND", ""));

/** One JPEG marker segment: FF, marker, length (itself included), data. */
const jpegSegment = (marker: number, data: Uint8Array | string) => {
  const d = typeof data === "string" ? bytes(data) : data;
  return cat(Uint8Array.of(0xff, marker, ((d.length + 2) >> 8) & 255, (d.length + 2) & 255), d);
};
const jpeg = (...segments: Uint8Array[]) => cat(Uint8Array.of(0xff, 0xd8), jpegSegment(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0"), ...segments, jpegSegment(0xda, new Uint8Array(6)), Uint8Array.of(1, 2, 3, 0xff, 0xd9));

/** One RIFF chunk: four letters, length (little endian), data, padded to an even length. */
const riffChunk = (type: string, data: Uint8Array | string) => {
  const d = typeof data === "string" ? bytes(data) : data;
  return cat(bytes(type), le32(d.length), d, new Uint8Array(d.length % 2));
};
const webp = (...chunks: Uint8Array[]) => {
  const body = cat(bytes("WEBP"), riffChunk("VP8 ", new Uint8Array(10)), ...chunks);
  return cat(bytes("RIFF"), le32(body.length), body);
};

const URI = "http://cv.iptc.org/newscodes/digitalsourcetype/";
const xmpPacket = (inner: string) => `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description ${inner}/></rdf:RDF></x:xmpmeta>`;
/** A content-credentials store as far as the reader looks at it: box names and, optionally, a source-type code. */
const credentials = (code?: string) => cat(be32(64), bytes("jumb"), be32(32), bytes("jumd"), bytes("c2pa\0"), bytes(`c2pa.actions\0c2pa.created\0${code ? URI + code : "no source type"}\0`));
/** A little-endian TIFF block with ONE entry in its first directory: `Software`. */
const exifSoftware = (name: string) => {
  const value = bytes(name + "\0");
  return cat(bytes("II"), Uint8Array.of(42, 0), le32(8), Uint8Array.of(1, 0), Uint8Array.of(0x31, 0x01, 2, 0), le32(value.length), le32(26), le32(0), value);
};

// ── traces of an AI image tool ────────────────────────────────────────────────────────────────────────────────

test("PNG text 'parameters' with web-UI settings → generator, Stable Diffusion web UI", () => {
  const r = readOrigin(png(pngChunk("tEXt", "parameters\0a castle at dusk\nSteps: 20, Sampler: Euler, CFG scale: 7")));
  assert.deepEqual(r, { format: "png", hasMetadata: true, findings: [{ source: "generator", claim: "ai_generated", tool: "Stable Diffusion web UI" }] });
  // the keyword alone, or the words in another chunk, are not enough
  assert.deepEqual(readOrigin(png(pngChunk("tEXt", "parameters\0none"))).findings, []);
  assert.deepEqual(readOrigin(png(pngChunk("tEXt", "Comment\0Steps: 20, Sampler: Euler"))).findings, []);
});

test("PNG text 'prompt' / 'workflow' with a node graph → generator, ComfyUI (also as uncompressed iTXt)", () => {
  const graph = '{"3":{"class_type":"KSampler","inputs":{"seed":1}}}';
  assert.deepEqual(readOrigin(png(pngChunk("tEXt", `prompt\0${graph}`))).findings, [{ source: "generator", claim: "ai_generated", tool: "ComfyUI" }]);
  assert.deepEqual(readOrigin(png(pngChunk("iTXt", `workflow\0\0\0\0\0{"nodes":[]}`))).findings, [{ source: "generator", claim: "ai_generated", tool: "ComfyUI" }]);
  assert.deepEqual(readOrigin(png(pngChunk("tEXt", "prompt\0a photo of a cat"))).findings, [], "a prompt that is plain words is no node graph");
  // compressed iTXt and zTXt are skipped, not misread
  assert.deepEqual(readOrigin(png(pngChunk("iTXt", `prompt\0\x01\0\0\0${graph}`), pngChunk("zTXt", `prompt\0\0${graph}`))), { format: "png", hasMetadata: false, findings: [] });
});

test("a tool name counts only where a program names itself: XMP CreatorTool, EXIF Software, PNG Software", () => {
  const firefly = readOrigin(jpeg(jpegSegment(0xe1, xmpPacket('xmp:CreatorTool="Adobe Firefly"'))));
  assert.deepEqual(firefly, { format: "jpeg", hasMetadata: true, findings: [{ source: "generator", claim: "ai_generated", tool: "Firefly" }] });
  const element = readOrigin(jpeg(jpegSegment(0xe1, "http://ns.adobe.com/xap/1.0/\0<xmp:CreatorTool>DALL-E 3</xmp:CreatorTool>")));
  assert.deepEqual(element.findings, [{ source: "generator", claim: "ai_generated", tool: "DALL·E" }]);
  const exif = readOrigin(jpeg(jpegSegment(0xe1, cat(bytes("Exif\0\0"), exifSoftware("Midjourney v7")))));
  assert.deepEqual(exif.findings, [{ source: "generator", claim: "ai_generated", tool: "Midjourney" }]);
  assert.deepEqual(readOrigin(png(pngChunk("eXIf", exifSoftware("ComfyUI")))).findings, [{ source: "generator", claim: "ai_generated", tool: "ComfyUI" }]);
  assert.deepEqual(readOrigin(png(pngChunk("tEXt", "Software\0NovelAI"))).findings, [{ source: "generator", claim: "ai_generated", tool: "NovelAI" }]);

  // free text never: a caption may say "not Midjourney"
  const caption = readOrigin(jpeg(jpegSegment(0xfe, "not Midjourney, a real photo taken in Lisbon")));
  assert.deepEqual(caption, { format: "jpeg", hasMetadata: true, findings: [] });
  assert.deepEqual(readOrigin(png(pngChunk("tEXt", "Description\0made without Stable Diffusion or DALL-E"))).findings, []);
  assert.deepEqual(readOrigin(jpeg(jpegSegment(0xe1, xmpPacket('dc:description="not Midjourney"')))).findings, []);
  // an ordinary editor, and a name that only contains a listed word
  assert.deepEqual(readOrigin(jpeg(jpegSegment(0xe1, xmpPacket('xmp:CreatorTool="Adobe Photoshop 26.1 (Macintosh)"')))).findings, []);
  assert.deepEqual(readOrigin(png(pngChunk("tEXt", "Software\0Imagenomic Portraiture"))).findings, []);
  assert.deepEqual(readOrigin(jpeg(jpegSegment(0xe1, cat(bytes("Exif\0\0"), exifSoftware("GIMP 2.10"))))).findings, []);
});

test("settings in an EXIF UserComment (UTF-16) and a Midjourney job id in a description are found", () => {
  const comment = cat(bytes("Exif\0\0"), exifSoftware("x"), bytes("UNICODE\0"), utf16le("a castle\nSteps: 30, Sampler: DPM++, Seed: 42"));
  assert.deepEqual(readOrigin(jpeg(jpegSegment(0xe1, comment))).findings, [{ source: "generator", claim: "ai_generated", tool: "Stable Diffusion web UI" }]);
  const job = readOrigin(png(pngChunk("tEXt", "Description\0a castle --ar 16:9 Job ID: 0a1b2c3d-4e5f-6789-abcd-ef0123456789")));
  assert.deepEqual(job.findings, [{ source: "generator", claim: "ai_generated", tool: "Midjourney" }]);
});

// ── IPTC source type in the metadata ──────────────────────────────────────────────────────────────────────────

test("JPEG with an XMP packet that holds the IPTC code for generative AI → iptc, ai_generated", () => {
  const r = readOrigin(jpeg(jpegSegment(0xe1, xmpPacket(`Iptc4xmpExt:DigitalSourceType="${URI}trainedAlgorithmicMedia"`))));
  assert.deepEqual(r, { format: "jpeg", hasMetadata: true, findings: [{ source: "iptc", claim: "ai_generated" }] });
  const edited = readOrigin(jpeg(jpegSegment(0xe1, xmpPacket(`Iptc4xmpExt:DigitalSourceType="${URI}compositeWithTrainedAlgorithmicMedia"`))));
  assert.deepEqual(edited.findings, [{ source: "iptc", claim: "ai_edited" }]);
  const camera = readOrigin(webp(riffChunk("XMP ", `<x:xmpmeta>${URI}digitalCapture</x:xmpmeta>`)));
  assert.deepEqual(camera, { format: "webp", hasMetadata: true, findings: [{ source: "iptc", claim: "capture" }] });
  const screen = readOrigin(png(pngChunk("iTXt", `XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta>${URI}screenCapture</x:xmpmeta>`)));
  assert.deepEqual(screen.findings, [{ source: "iptc", claim: "screen_capture" }]);
  // "algorithmicMedia" alone is a pure algorithm without training data: not generative AI
  assert.deepEqual(readOrigin(jpeg(jpegSegment(0xe1, xmpPacket(`Iptc4xmpExt:DigitalSourceType="${URI}algorithmicMedia"`)))).findings, []);
});

// ── content credentials (C2PA). Hand-built bytes only, see the note at the top ────────────────────────────────

test("PNG with a caBX chunk: with the AI code → c2pa, ai_generated; without any code → c2pa, present", () => {
  const ai = readOrigin(png(pngChunk("caBX", credentials("trainedAlgorithmicMedia"))));
  assert.deepEqual(ai, { format: "png", hasMetadata: true, findings: [{ source: "c2pa", claim: "ai_generated" }] });
  const plain = readOrigin(png(pngChunk("caBX", credentials())));
  assert.deepEqual(plain, { format: "png", hasMetadata: true, findings: [{ source: "c2pa", claim: "present" }] });
  assert.deepEqual(readOrigin(png(pngChunk("caBX", credentials("compositeSynthetic")))).findings, [{ source: "c2pa", claim: "ai_edited" }]);
  assert.deepEqual(readOrigin(png(pngChunk("caBX", credentials("digitalCapture")))).findings, [{ source: "c2pa", claim: "capture" }]);
});

test("inside one credentials block an AI code wins over a capture code; findings are listed once", () => {
  const both = cat(credentials("digitalCapture"), credentials("trainedAlgorithmicMedia"), credentials("trainedAlgorithmicMedia"));
  assert.deepEqual(readOrigin(png(pngChunk("caBX", both))).findings, [{ source: "c2pa", claim: "ai_generated" }]);
  // the same statement in the credentials AND in the XMP metadata: one finding per source
  const xmp = pngChunk("iTXt", `XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta>${URI}trainedAlgorithmicMedia ${URI}trainedAlgorithmicMedia</x:xmpmeta>`);
  const twice = readOrigin(png(pngChunk("caBX", credentials("trainedAlgorithmicMedia")), xmp, pngChunk("tEXt", "Software\0Firefly"), pngChunk("tEXt", "Software\0Adobe Firefly")));
  assert.deepEqual(twice.findings, [{ source: "c2pa", claim: "ai_generated" }, { source: "iptc", claim: "ai_generated" }, { source: "generator", claim: "ai_generated", tool: "Firefly" }]);
});

test("WebP with a C2PA chunk and JPEG with APP11 segments (also when the code crosses a segment border)", () => {
  assert.deepEqual(readOrigin(webp(riffChunk("C2PA", credentials("trainedAlgorithmicMedia")))), { format: "webp", hasMetadata: true, findings: [{ source: "c2pa", claim: "ai_generated" }] });
  assert.deepEqual(readOrigin(webp(riffChunk("EXIF", exifSoftware("x")), riffChunk("C2PA", credentials()))).findings, [{ source: "c2pa", claim: "present" }]);

  const store = credentials("trainedAlgorithmicMedia");
  const head = (packet: number) => cat(bytes("JP"), Uint8Array.of(0, 1), be32(packet));
  const one = readOrigin(jpeg(jpegSegment(0xeb, cat(head(1), store))));
  assert.deepEqual(one, { format: "jpeg", hasMetadata: true, findings: [{ source: "c2pa", claim: "ai_generated" }] });
  // cut in the middle of the code: the second packet repeats the 8-byte box header, which must not split the text
  const cutAt = store.length - 12;
  const two = readOrigin(jpeg(jpegSegment(0xeb, cat(head(1), store.subarray(0, cutAt))), jpegSegment(0xeb, cat(head(2), store.subarray(0, 8), store.subarray(cutAt)))));
  assert.deepEqual(two.findings, [{ source: "c2pa", claim: "ai_generated" }]);
  // an APP11 segment that is not a credentials store is nothing
  assert.deepEqual(readOrigin(jpeg(jpegSegment(0xeb, cat(head(1), bytes("some other box"))))), { format: "jpeg", hasMetadata: false, findings: [] });
});

// ── nothing to read, and broken input ─────────────────────────────────────────────────────────────────────────

test("a file without any metadata block says so (typical for screenshots and social-media copies)", () => {
  assert.deepEqual(readOrigin(png()), { format: "png", hasMetadata: false, findings: [] });
  assert.deepEqual(readOrigin(jpeg()), { format: "jpeg", hasMetadata: false, findings: [] });
  assert.deepEqual(readOrigin(webp()), { format: "webp", hasMetadata: false, findings: [] });
});

test("another format is searched at its start and end; markers there are found, nothing else is claimed", () => {
  const gif = cat(bytes("GIF89a"), new Uint8Array(300 * 1024), bytes(`<x:xmpmeta>${URI}trainedAlgorithmicMedia</x:xmpmeta>`), new Uint8Array(100));
  assert.deepEqual(readOrigin(gif), { format: "other", hasMetadata: true, findings: [{ source: "iptc", claim: "ai_generated" }] });
  const middle = cat(bytes("GIF89a"), new Uint8Array(300 * 1024), bytes(`${URI}trainedAlgorithmicMedia`), new Uint8Array(100 * 1024));
  assert.deepEqual(readOrigin(middle), { format: "other", hasMetadata: false, findings: [] }, "outside the first 256 KB and the last 64 KB");
  assert.deepEqual(readOrigin(cat(bytes("II*\0"), credentials("trainedAlgorithmicMedia"))).findings, [{ source: "c2pa", claim: "ai_generated" }]);
});

test("never throws: cut files, random bytes, wrong lengths, not bytes at all", () => {
  const nothing = { format: "other", hasMetadata: false, findings: [] };
  assert.deepEqual(readOrigin(Uint8Array.of(7, 201, 33, 250, 4)), nothing);
  assert.deepEqual(readOrigin(new Uint8Array(0)), nothing);
  for (const bad of [undefined, null, "a string", 42, {}, [1, 2, 3]]) assert.deepEqual(readOrigin(bad as unknown as Uint8Array), nothing);

  const files = [
    png(pngChunk("tEXt", "parameters\0Steps: 20, Sampler: Euler"), pngChunk("caBX", credentials("trainedAlgorithmicMedia")), pngChunk("eXIf", exifSoftware("Midjourney"))),
    jpeg(jpegSegment(0xe1, cat(bytes("Exif\0\0"), exifSoftware("Midjourney"))), jpegSegment(0xe1, xmpPacket('xmp:CreatorTool="Firefly"')), jpegSegment(0xeb, cat(bytes("JP"), Uint8Array.of(0, 1), be32(1), credentials()))),
    webp(riffChunk("EXIF", exifSoftware("Midjourney")), riffChunk("C2PA", credentials("trainedAlgorithmicMedia"))),
  ];
  for (const file of files) {
    // every possible cut
    for (let n = 0; n < file.length; n++) assert.doesNotThrow(() => readOrigin(file.subarray(0, n)));
    // every byte once set to 0xFF and once to 0 (lengths, offsets and counts become nonsense)
    for (let n = 0; n < file.length; n++) {
      for (const value of [0xff, 0]) {
        const damaged = file.slice();
        damaged[n] = value;
        const r = readOrigin(damaged);
        assert.ok(Array.isArray(r.findings) && typeof r.hasMetadata === "boolean");
      }
    }
  }
  // a chunk that claims to be far longer than the file
  const lying = cat(bytes("\x89PNG\r\n\x1a\n"), be32(0xffffffff), bytes("tEXt"), bytes("parameters\0Steps: 20, Sampler: Euler"));
  assert.deepEqual(readOrigin(lying).findings, [{ source: "generator", claim: "ai_generated", tool: "Stable Diffusion web UI" }]);
});
