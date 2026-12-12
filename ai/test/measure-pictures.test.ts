/**
 * Contra round 2: the picture measurement runner (ai/dev/measure-pictures.ts). Fakes only: the `fetch` handed in through
 * `deps` throws for every address that is not registered, the global `fetch` throws always, and `readEnv` throws in every
 * test but the one that needs keys. Files (the picture list, the answers) live in a temp folder that each test deletes;
 * run with TMPDIR set to the scratchpad.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AnalyzerConfig } from "@contracts";
import { createPictureAnswerer, HAND_DEADLINE_MS, HAND_LOOKS } from "../picture-answer";
import { OPENAI_CONFIRM_MODEL, OPENAI_MODELS } from "../provider";
import { confirmPrompt, handPrompt, inventoryPrompt } from "../vision";
import { installFetch } from "./fake-fetch";

// The global fetch fails loudly for the whole file: everything must go through `deps.fetch`.
const globalFetch = installFetch(() => {
  throw new Error("the global fetch must not be used");
});
// Imported AFTER the guard is in place: importing the module must call nothing.
const runner = await import("../dev/measure-pictures");
const callsAtImport = globalFetch.calls.length;
after(() => globalFetch.restore());

const { decide, decideMarks, estimateUsd, main, parseAnswers, parseRows, plan, ppv, render, run, score, wilson } = runner;
type Row = import("../dev/measure-pictures").Row;
type Answer = import("../dev/measure-pictures").Answer;

const CHAT = "https://openrouter.ai/api/v1/chat/completions";
const OPENAI_CHAT = "https://api.openai.com/v1/chat/completions";
const SECRET = "sk-or-test-SECRET-0123456789";
const KEYS = { OPENROUTER_API_KEY: SECRET };
const noEnv = () => {
  throw new Error("readEnv must not be called");
};

const ROWS: Row[] = [
  { id: "r1", url: "https://upload.example.org/512px-r1.jpg", expected: "real", group: "real", source: "Commons, uploaded 2019", license: "CC BY-SA 4.0" },
  { id: "r2", url: "https://upload.example.org/512px-r2.jpg", expected: "real", group: "real", source: "Commons, uploaded 2018", license: "CC BY 4.0" },
  { id: "h1", url: "https://upload.example.org/512px-h1.png", expected: "real", group: "hard-real", source: "Commons, studio portrait 2017", license: "CC0" },
  { id: "a1", url: "https://upload.example.org/512px-a1.jpg", expected: "ai", group: "ai", source: "Commons category AI-generated images", license: "PD" },
  { id: "a2", url: "https://upload.example.org/512px-a2.jpg", expected: "ai", group: "ai", source: "Commons category AI-generated images", license: "PD" },
  { id: "m1", url: "https://upload.example.org/512px-m1.jpg", expected: "ai", group: "ai-marked", source: "Commons category AI-generated images", license: "PD" },
];

const feed = (synthetic: number, kind = "photo", mark = "") => JSON.stringify({ text: "", description: "a picture", synthetic, synthetic_reason: synthetic >= 0.5 ? "fused fingers" : "", images: [{ synthetic, reason: synthetic >= 0.5 ? "fused fingers" : "", kind, mark }] });
const strict = (verdict: string, kind = "photo", mark = "") => JSON.stringify({ kind, verdict, signs: verdict === "signs" ? [{ where: "left hand", what: "fingers that merge at the tips" }] : [], mark });

/** What the fake picture model answers, per row and instruction. The confirm and the inventory look answer like the strict one unless `confirm` / `inventory` say otherwise. */
const CANNED: Record<string, { feed: string; strict: string; confirm?: string; inventory?: string }> = {
  r1: { feed: feed(0.1), strict: strict("no_signs") },
  r2: { feed: feed(0.8, "photo", "Grok"), strict: strict("signs") }, // a real photo, flagged by both looks, with a generator's name read in it
  h1: { feed: feed(0.7), strict: strict("cannot_tell") },
  a1: { feed: feed(0.9), strict: strict("signs") },
  a2: { feed: feed(0.6), strict: strict("no_signs") },
  m1: { feed: feed(0.2, "photo", "Sora"), strict: strict("signs", "illustration", "Sora") }, // the kind gate turns "signs" into "cannot tell"
  x1: { feed: feed(0.1), strict: strict("no_signs") },
  x2: { feed: feed(0.9), strict: strict("signs") },
};

interface Sent {
  url: string;
  headers: Record<string, string>;
  look?: "feed" | "strict" | "confirm" | "inventory";
  image?: string;
  id?: string;
  model?: string;
  /** the request body of a model request, and the instruction in it */
  body?: Record<string, unknown>;
  text?: string;
}

/** The fake `fetch`: registered picture addresses answer with bytes, the chat endpoint with the canned answer. Anything else throws. */
function fakeNet(rows: Row[], opts: { failChat?: (id: string, look: string) => Response | undefined; usage?: (look: string, model: string) => Record<string, unknown> | undefined } = {}) {
  const sent: Sent[] = [];
  const byUrl = new Map(rows.map((r) => [r.url, r]));
  const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    if (byUrl.has(url)) {
      sent.push({ url, headers });
      return new Response(Buffer.from(`picture-${byUrl.get(url)!.id}`), { status: 200, headers: { "content-type": url.endsWith(".png") ? "image/png" : "image/jpeg" } });
    }
    if (url === CHAT || url === OPENAI_CHAT) {
      const body = JSON.parse(String(init.body)) as { model: string; messages: { content: [{ text: string }, { image_url: { url: string } }] }[] };
      const [text, picture] = body.messages[0]!.content;
      const look = text.text.includes('9. Before you answer "signs"') ? "confirm" : text.text.includes("ONE picture that a reader wants checked") ? "strict" : text.text.includes("ONE picture that a reader doubts") ? "inventory" : "feed";
      const image = picture.image_url.url;
      const id = image.startsWith("data:") ? Buffer.from(image.split(",")[1]!, "base64").toString().replace("picture-", "") : byUrl.get(image)?.id;
      if (!id || !CANNED[id]) throw new Error(`no canned answer for ${image.slice(0, 60)}`);
      sent.push({ url, headers, look, image, id, model: body.model, body: body as unknown as Record<string, unknown>, text: text.text });
      const failed = opts.failChat?.(id, look);
      if (failed) return failed;
      const content = look === "confirm" ? (CANNED[id].confirm ?? CANNED[id].strict) : look === "inventory" ? (CANNED[id].inventory ?? CANNED[id].strict) : CANNED[id][look];
      const usage = opts.usage?.(look, body.model);
      return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content } }], ...(usage ? { usage } : {}) }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`address not registered in the fake: ${url}`);
  }) as typeof fetch;
  const isChat = (s: Sent) => s.url === CHAT || s.url === OPENAI_CHAT;
  return { fetch: fetcher, sent, chats: () => sent.filter(isChat), downloads: () => sent.filter((s) => !isChat(s)) };
}

/** A temp folder with the picture list in it; `append` really writes (main reads the answers back) and keeps a copy. */
function workspace(rows: Row[], second?: Row[]) {
  const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "measure-pictures-"));
  const set = join(dir, "set.jsonl");
  writeFileSync(set, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const secondFile = join(dir, "second.jsonl");
  if (second) writeFileSync(secondFile, second.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const out: string[] = [];
  const appended: { file: string; line: string }[] = [];
  /** the waits main asked for (run V between frames, after a 429): none really happens */
  const waits: number[] = [];
  return {
    dir,
    waits,
    set,
    second: secondFile,
    answers: join(dir, "answers.jsonl"),
    json: join(dir, "report.jsonl"),
    out,
    appended,
    deps: (fetcher: typeof fetch, readEnv: () => Record<string, string> = noEnv) => ({
      fetch: fetcher,
      readEnv,
      sleep: async (ms: number) => void waits.push(ms),
      out: (line: string) => void out.push(line),
      append: (file: string, line: string) => {
        appended.push({ file, line });
        appendFileSync(file, line + "\n");
      },
    }),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test("importing the module calls nothing: no request, and the key reader is only reachable through main", () => {
  assert.equal(callsAtImport, 0);
  const source = readFileSync(new URL("../dev/measure-pictures.ts", import.meta.url), "utf8");
  // `readEnvFile` appears twice: where it is defined, and in the last lines behind the "started as a script" guard.
  assert.equal(source.match(/readEnvFile/g)?.length, 2);
  const guard = source.indexOf("import.meta.url === pathToFileURL(process.argv[1]).href");
  assert.ok(guard > 0 && source.indexOf("readEnv: readEnvFile") > guard);
  // every file read sits inside a function (indented), none at module level
  for (const line of source.split("\n")) if (/readFileSync\(|existsSync\(/.test(line)) assert.match(line, /^\s{2,}/, line);
  assert.equal(source.match(/deps\.readEnv\(\)/g)?.length, 1, "main asks for keys in ONE place");
});

test("wilson: the 95 % intervals of the stop rule", () => {
  const p1 = (f: number) => Math.round(f * 1000) / 10;
  assert.deepEqual([p1(wilson(2, 50).low), p1(wilson(2, 50).high)], [1.1, 13.5]);
  assert.deepEqual([p1(wilson(5, 50).low), p1(wilson(5, 50).high)], [4.3, 21.4]);
  assert.deepEqual([p1(wilson(0, 50).low), p1(wilson(0, 50).high)], [0, 7.1]);
  assert.equal(p1(wilson(2, 200).high), 3.6);
  assert.deepEqual(wilson(0, 0), { low: 0, high: 1 }, "no rows → nothing is known");
  assert.equal(wilson(50, 50).high, 1);
});

test("ppv: how often a badge would be right", () => {
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  assert.equal(r3(ppv(0.3, 0.01, 0.01)), 0.233);
  assert.equal(r3(ppv(0.3, 0.01, 0.05)), 0.612);
  assert.equal(r3(ppv(0.3, 0.01, 0.2)), 0.882);
  assert.equal(ppv(0, 0, 0.05), 0, "nothing caught and nothing flagged → 0, not NaN");
  assert.equal(ppv(0.5, 0, 0.05), 1);
});

test("decide: the stop rule", () => {
  const real = (flagged: number, n = 50) => ({ flagged, n });
  const ai = (caught: number, n = 50) => ({ caught, n });
  assert.equal(decide({ real: real(0), ai: ai(10) }), "off", "10 of 50 AI pictures caught is not worth a badge");
  assert.equal(decide({ real: real(0), ai: ai(14) }), "off");
  assert.equal(decide({ real: real(3), ai: ai(30) }), "off", "3 of 50 real photos flagged: the screen failed");
  assert.equal(decide({ real: real(2), ai: ai(30) }), "second-set", "the screen passed: that switches nothing on");
  assert.equal(decide({ real: real(0), ai: ai(15) }), "second-set");
  assert.equal(decide({ real: real(2), ai: ai(20), second: { flagged: 2, n: 200 } }), "on");
  assert.equal(decide({ real: real(2), ai: ai(20), second: { flagged: 3, n: 200 } }), "experimental");
  assert.equal(decide({ real: real(0), ai: ai(20), second: { flagged: 0, n: 150 } }), "experimental", "a second set under 200 photos cannot switch anything on");
  assert.equal(decide({ real: real(3), ai: ai(20), second: { flagged: 0, n: 200 } }), "off", "a failed screen is not repaired by a second set");
  // fewer rows than the rule was written for never pass
  assert.equal(decide({ real: real(0, 10), ai: ai(20) }), "off");
  assert.equal(decide({ real: real(0), ai: ai(15, 100) }), "off", "15 of 100 is under 30 %");
  assert.equal(decide({ real: real(0), ai: ai(0, 0) }), "off");
});

test("decideMarks: one generator mark read on a real photo keeps the badge behind the switch", () => {
  assert.equal(decideMarks(0), "may-show");
  assert.equal(decideMarks(1), "behind-switch");
  assert.equal(decideMarks(7), "behind-switch");
});

test("plan and estimate: A and B one request per row, G two per X-served row; the first set stays under the ceiling", () => {
  const set: Row[] = [
    ...Array.from({ length: 50 }, (_, i): Row => ({ id: `r${i}`, url: `https://u.example/r${i}.jpg`, expected: "real", group: "real" })),
    ...Array.from({ length: 20 }, (_, i): Row => ({ id: `h${i}`, url: `https://u.example/h${i}.jpg`, expected: "real", group: "hard-real" })),
    ...Array.from({ length: 45 }, (_, i): Row => ({ id: `a${i}`, url: `https://u.example/a${i}.jpg`, expected: "ai", group: "ai" })),
    ...Array.from({ length: 5 }, (_, i): Row => ({ id: `m${i}`, url: `https://u.example/m${i}.jpg`, expected: "ai", group: "ai-marked" })),
    ...Array.from({ length: 50 }, (_, i): Row => ({ id: `x${i}`, url: `https://pbs.example/x${i}?format=jpg&name=small`, expected: "real", group: "x-real" })),
  ];
  const p = plan(set, ["A", "B", "G"]);
  assert.deepEqual([p.filter((q) => q.run === "A").length, p.filter((q) => q.run === "B").length, p.filter((q) => q.run === "G").length], [170, 170, 100]);
  assert.ok(p.filter((q) => q.run === "G").every((q) => q.by === "address" && q.row.group === "x-real"));
  assert.ok(p.filter((q) => q.run !== "G").every((q) => q.by === "bytes"));
  assert.equal(estimateUsd(p), 0.088); // 170 × 0.0002 + 170 × 0.0002 + 100 × 0.0002
  assert.ok(estimateUsd(p) < 0.6);
  assert.equal(estimateUsd(plan(set, ["A"])), 0.034);
  assert.deepEqual(plan(set, []), []);

  // C and T: the confirm instruction, one request per row, by bytes; with them the first set still stays under the ceiling
  const all = plan(set, ["A", "B", "C", "T", "G"]);
  for (const run of ["C", "T"] as const) {
    const q = all.filter((x) => x.run === run);
    assert.equal(q.length, 170, run);
    assert.ok(q.every((x) => x.look === "confirm" && x.by === "bytes"), run);
  }
  assert.deepEqual([...new Set(all.map((x) => x.run))], ["A", "B", "C", "T", "G"], "the runs by bytes come first, G last");
  assert.equal(estimateUsd(plan(set, ["C"])), 0.051); // 170 × 0.0003
  assert.equal(estimateUsd(plan(set, ["T"])), 0.425); // 170 × 0.0025
  assert.equal(estimateUsd(all), 0.564);
  assert.ok(estimateUsd(all) < 0.6);
});

test("parseRows: a row that cannot be used stops the run with its line number", () => {
  assert.equal(parseRows(ROWS.map((r) => JSON.stringify(r)).join("\n") + "\n\n").length, 6);
  const row = (over: Record<string, unknown>) => JSON.stringify({ ...ROWS[0], ...over });
  assert.throws(() => parseRows(row({ url: "http://insecure.example/a.jpg" })), /line 1: url must be an https address/);
  assert.throws(() => parseRows(`${row({})}\n${row({})}`), /line 2: id r1 is used twice/);
  assert.throws(() => parseRows(row({ group: "ai" })), /group ai does not fit expected real/);
  assert.throws(() => parseRows(row({ expected: "maybe" })), /expected must be/);
  assert.throws(() => parseRows("not json"), /line 1: not JSON/);
});

test("main --offline: no request, no key; computes from the stored answers only", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    const stored: Answer[] = ROWS.flatMap((r) => [
      { run: "A", look: "feed", id: r.id, model: "test/model", ms: 900, raw: CANNED[r.id]!.feed } as Answer,
      { run: "B", look: "strict", id: r.id, model: "test/model", ms: 1500, raw: CANNED[r.id]!.strict } as Answer,
    ]);
    writeFileSync(w.answers, stored.map((a) => JSON.stringify(a)).join("\n") + "\n");
    const code = await main(["--set", w.set, "--offline", "--answers", w.answers], w.deps(net.fetch));
    assert.equal(code, 0);
    assert.equal(net.sent.length, 0);
    assert.deepEqual(w.appended, [], "nothing is written in an offline run without --json");
    assert.match(w.out[0]!, /^Offline: no request\. 12 stored answers/);
    assert.ok(w.out.some((l) => l.startsWith("DECISION: off.")));
    // an answers file that does not exist is an empty one
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--offline", "--answers", join(w.dir, "none.jsonl")], w.deps(net.fetch)), 0);
    assert.match(w.out[0]!, /0 stored answers/);
  } finally {
    w.remove();
  }
});

test("main without --yes: prints the plan and the estimated cost, sends nothing, reads no key", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    const code = await main(["--set", w.set, "--answers", w.answers], w.deps(net.fetch));
    assert.equal(code, 0);
    assert.equal(net.sent.length, 0);
    assert.deepEqual(w.appended, []);
    const text = w.out.join("\n");
    assert.match(text, /Plan: 6 rows, runs A, B\./);
    assert.match(text, /run A: 6 requests × 0\.0002 \$ \(estimate\)/);
    assert.match(text, /run B: 6 requests × 0\.0002 \$ \(estimate\)/);
    assert.match(text, /12 requests, about 0\.0024 \$ at list prices \(estimate; ceiling --max-usd 0\.60 \$\)/);
    assert.match(text, /Nothing was sent\. Add --yes to send these requests\./);
  } finally {
    w.remove();
  }
});

test("main: a plan over --max-usd returns 2 before the first request and before any key is read", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--max-usd", "0.002", "--yes"], w.deps(net.fetch)), 2);
    assert.equal(net.sent.length, 0);
    assert.deepEqual(w.appended, []);
    assert.match(w.out.join("\n"), /The plan is over --max-usd\. Nothing was sent\./);
    // bad calls: exit 1, nothing sent, no key read
    assert.equal(await main([], w.deps(net.fetch)), 1);
    assert.equal(await main(["--set", w.set, "--runs", "A,Z"], w.deps(net.fetch)), 1);
    assert.equal(await main(["--set", w.set, "--pipeline", "G"], w.deps(net.fetch)), 1);
    assert.equal(await main(["--set", join(w.dir, "missing.jsonl")], w.deps(net.fetch)), 1);
    assert.equal(net.sent.length, 0);
  } finally {
    w.remove();
  }
});

test("main --yes without a key in the environment: says so, sends nothing", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--yes"], w.deps(net.fetch, () => ({}))), 1);
    assert.equal(net.sent.length, 0);
    assert.match(w.out.at(-1)!, /No picture model is set up/);
  } finally {
    w.remove();
  }
});

test("main --yes picks the provider like a build does, and a provider's key only goes to its own address", async () => {
  const OTHER = "sk-openai-test-OTHER-0123456789";
  const cases: { env: Record<string, string>; url: string; key: string }[] = [
    { env: { OPENAI_API_KEY: OTHER }, url: OPENAI_CHAT, key: OTHER }, // only an OpenAI key
    { env: { OPENAI_API_KEY: OTHER, OPENROUTER_API_KEY: SECRET }, url: CHAT, key: SECRET }, // both keys: OpenRouter first
    { env: { OPENAI_API_KEY: OTHER, OPENROUTER_API_KEY: SECRET, FEDO_CLOUD: "OpenAI" }, url: OPENAI_CHAT, key: OTHER }, // both keys, FEDO_CLOUD names OpenAI
    { env: { OPENROUTER_API_KEY: SECRET, FEDO_CLOUD: "openai" }, url: CHAT, key: SECRET }, // FEDO_CLOUD without the OpenAI key changes nothing
  ];
  for (const c of cases) {
    const w = workspace(ROWS);
    try {
      const net = fakeNet(ROWS);
      assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "A", "--yes"], w.deps(net.fetch, () => c.env)), 0);
      assert.equal(net.chats().length, ROWS.length);
      for (const s of net.chats()) {
        assert.equal(s.url, c.url);
        assert.equal(s.headers.authorization, `Bearer ${c.key}`);
      }
      // a picture download never carries a key, and no key reaches the screen or the answers file
      for (const s of net.downloads()) assert.equal(s.headers.authorization, undefined);
      const written = w.out.join("\n") + w.appended.map((a) => a.line).join("\n");
      assert.ok(!written.includes(SECRET) && !written.includes(OTHER));
    } finally {
      w.remove();
    }
  }
});

test("main --yes: six canned rows through runs A and B give the expected counts; marks on real rows are counted and listed; no key leaks", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    let envReads = 0;
    const code = await main(["--set", w.set, "--answers", w.answers, "--json", w.json, "--yes"], w.deps(net.fetch, () => (envReads++, KEYS)));
    assert.equal(code, 0);
    assert.equal(envReads, 1);

    // what left: one download per row with the generic client name and no credentials; twelve model requests with the key in the header only
    assert.equal(net.downloads().length, 6, "each picture is loaded once and reused for the second run");
    for (const d of net.downloads()) assert.deepEqual(d.headers, { "user-agent": "picture-eval/1.0" });
    assert.equal(net.chats().length, 12);
    for (const c of net.chats()) {
      assert.equal(c.headers.authorization, `Bearer ${SECRET}`);
      assert.match(c.image!, /^data:image\/(jpeg|png);base64,/, "runs A and B send the picture's bytes");
    }
    assert.deepEqual(net.chats().map((c) => `${c.look}:${c.id}`), [...ROWS.map((r) => `feed:${r.id}`), ...ROWS.map((r) => `strict:${r.id}`)]);

    // the answers file: one JSON line per request, raw text, nothing else
    const lines = readFileSync(w.answers, "utf8").trim().split("\n");
    assert.equal(lines.length, 12);
    const first = JSON.parse(lines[0]!) as Answer;
    assert.deepEqual(Object.keys(first).sort(), ["id", "look", "model", "ms", "raw", "run"]);
    assert.deepEqual([first.run, first.look, first.id, first.model, first.raw], ["A", "feed", "r1", "google/gemini-3.1-flash-lite", CANNED.r1!.feed]);

    // the report
    const report = JSON.parse(readFileSync(w.json, "utf8")) as import("../dev/measure-pictures").Report;
    const flagged = (name: string) => Object.fromEntries(report.runs.find((r) => r.name === name)!.groups.map((g) => [g.group, `${g.flagged.x}/${g.flagged.n}`]));
    assert.deepEqual(flagged("A feed"), { real: "1/2", "hard-real": "1/1", ai: "2/2", "ai-marked": "0/1" });
    assert.deepEqual(flagged("B strict"), { real: "1/2", "hard-real": "0/1", ai: "1/2", "ai-marked": "0/1" });
    const strictRun = report.runs.find((r) => r.name === "B strict")!;
    assert.deepEqual(strictRun.groups.map((g) => [g.group, g.cannotTell]), [["real", 0], ["hard-real", 1], ["ai", 0], ["ai-marked", 1]], "the kind gate counts as cannot tell");
    // the shipped pipeline: both looks
    assert.deepEqual([report.pipeline.real.x, report.pipeline.real.n], [1, 2]);
    // AI rows of the stop rule: group "ai" only. The row with a visible mark (m1) is not one of them.
    assert.deepEqual([report.pipeline.ai.x, report.pipeline.ai.n], [1, 2]);
    assert.equal(report.pipeline.secondLook, "B", "no answers of run T in the file: the pipeline is the one with the strict look");
    assert.deepEqual(report.comparisons.map((c) => c.secondLook), ["B"]);
    assert.equal(report.looseBar, undefined);
    assert.deepEqual(Object.fromEntries(report.pipeline.groups.map((g) => [g.group, `${g.flagged.x}/${g.flagged.n}`])), { real: "1/2", "hard-real": "0/1", ai: "1/2", "ai-marked": "0/1" });
    // marks
    assert.deepEqual(report.marks.onMarked, { x: 1, n: 1, words: ["Sora"] });
    assert.deepEqual(report.marks.onReal, { x: 1, n: 3, found: [{ id: "r2", mark: "Grok", run: "A feed" }] });
    assert.equal(report.marksDecision, "behind-switch");
    assert.equal(report.decision, "off");
    assert.equal(report.usd, 0.0024);
    assert.deepEqual(report.models, ["google/gemini-3.1-flash-lite"]);
    assert.equal(report.falseRate.of, "all real rows of the first set");
    assert.deepEqual([report.falseRate.flagged, report.falseRate.n], [1, 3]);

    // the printed text says the same, in plain words, and ends with the stop rule
    const text = w.out.join("\n");
    assert.match(text, /12 requests sent, about 0\.0024 \$ at list prices \(estimate\)\./);
    assert.match(text, /Pipeline B \(a badge needs BOTH looks: the feed look flags and the strict look says signs\)/);
    assert.match(text, /Second looks compared[^\n]*\n {2}B: AI rows caught 1 of 2, screen flagged 1 of 2, all real rows flagged 1 of 3\n/, "one line per second look that has answers");
    assert.match(text, /real {7}flagged 1 of 2 \(95 % interval /);
    assert.match(text, /on REAL rows \(each one would be a false "AI · mark"\): 1 of 3\n {4}r2: "Grok" \(run A feed\)/);
    assert.match(text, /With 5 in 100 pictures AI-made, about 1 badge in \d+ would sit on an AI picture\./);
    assert.match(text, /0 of 50 still allows up to about 7 %/);
    assert.match(text, /the same model asked twice/);
    assert.deepEqual(w.out.slice(-3).map((l) => l.split(".")[0]), ["DECISION: off", "News sites: the estimate badge stays off whatever this result is (the ui enforces it)", "MARKS: behind-switch"]);

    // no key value in anything printed or written
    for (const line of w.out) assert.equal(line.includes(SECRET), false, line);
    for (const a of w.appended) assert.equal(a.line.includes(SECRET), false);
    assert.equal(readFileSync(w.answers, "utf8").includes(SECRET), false);

    // offline over the same file: the same report, no request, no key
    const before = net.sent.length;
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--offline", "--answers", w.answers, "--json", w.json], w.deps(net.fetch)), 0);
    const again = readFileSync(w.json, "utf8").trim().split("\n");
    assert.equal(again.length, 2);
    assert.deepEqual(JSON.parse(again[1]!), report);
    assert.equal(net.sent.length, before);

    // a second --yes run asks nothing again: every request has its answer
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--yes"], w.deps(net.fetch, () => KEYS)), 0);
    assert.equal(net.sent.length, before);
    assert.match(w.out.join("\n"), /12 answers are already in .* and are not asked again/);
    assert.match(w.out.join("\n"), /0 requests, about 0\.0000 \$/);
  } finally {
    w.remove();
  }
});

test("run G: X-served rows go by address, both instructions; other rows are not part of G", async () => {
  const rows: Row[] = [ROWS[0]!, { id: "x1", url: "https://pbs.example.com/media/x1?format=jpg&name=small", expected: "real", group: "x-real" }, { id: "x2", url: "https://pbs.example.com/media/x2?format=jpg&name=small", expected: "real", group: "x-real" }];
  const w = workspace(rows);
  try {
    const net = fakeNet(rows);
    const lines: string[] = [];
    const done = await run(rows, { runs: ["G"], answersFile: w.answers, maxUsd: 1 }, { fetch: net.fetch, keys: { url: CHAT, key: SECRET, model: "test/model" }, now: () => 1_000, append: (_file, line) => void lines.push(line) });
    assert.deepEqual([done.code, done.sent, done.usd], [0, 4, 0.0008]);
    assert.equal(net.downloads().length, 0, "the runner does not load X's files itself: the provider does");
    assert.deepEqual(net.chats().map((c) => [c.look, c.image]), [["feed", rows[1]!.url], ["strict", rows[1]!.url], ["feed", rows[2]!.url], ["strict", rows[2]!.url]]);
    assert.deepEqual(lines.map((l) => { const a = JSON.parse(l) as Answer; return [a.run, a.look, a.id, a.ms]; }), [["G", "feed", "x1", 0], ["G", "strict", "x1", 0], ["G", "feed", "x2", 0], ["G", "strict", "x2", 0]]);
    // scored: x2 is flagged by both looks on the production path
    const report = score(done.answers, rows);
    assert.deepEqual(report.runs.map((r) => r.name), ["G feed", "G strict"]);
    assert.deepEqual(report.pipeline.groups, [{ group: "real", flagged: { x: 0, n: 0, low: 0, high: 1 } }, { group: "x-real", flagged: { x: 1, n: 2, ...wilson(1, 2) } }]);
  } finally {
    w.remove();
  }
});

test("run: stops with code 3 when the running estimate would pass the ceiling, and keeps the answers", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    const lines: string[] = [];
    const said: string[] = [];
    const done = await run(ROWS, { runs: ["A", "B"], answersFile: w.answers, maxUsd: 0.0007, out: (l) => void said.push(l) }, { fetch: net.fetch, keys: { url: CHAT, key: SECRET, model: "test/model" }, now: Date.now, append: (_file, line) => void lines.push(line) });
    assert.deepEqual([done.code, done.sent, done.usd], [3, 3, 0.0006]);
    assert.equal(net.chats().length, 3);
    assert.equal(lines.length, 3, "the three answers are kept");
    assert.match(said.at(-1)!, /^Stopped: the next request would take the running estimate past 0\.00 \$\. 3 requests sent, answers kept\./);
  } finally {
    w.remove();
  }
});

test("run: a failed request is written down without the key and the run goes on; answered requests are skipped", async () => {
  const w = workspace(ROWS);
  try {
    const failing = fakeNet(ROWS, { failChat: (id, look) => (id === "r2" && look === "feed" ? new Response(JSON.stringify({ error: { message: `invalid key ${SECRET}` } }), { status: 401 }) : undefined) });
    const lines: string[] = [];
    const deps = { fetch: failing.fetch, keys: { url: CHAT, key: SECRET, model: "test/model" }, now: Date.now, append: (_file: string, line: string) => void lines.push(line) };
    const done = await run(ROWS.slice(0, 3), { runs: ["A"], answersFile: w.answers, maxUsd: 1 }, deps);
    assert.deepEqual([done.code, done.sent], [0, 3]);
    const answers = lines.map((l) => JSON.parse(l) as Answer);
    assert.deepEqual(answers.map((a) => [a.id, typeof a.raw, Boolean(a.error)]), [["r1", "string", false], ["r2", "undefined", true], ["h1", "string", false]]);
    assert.match(answers[1]!.error!, /^vision 401/);
    assert.equal(lines.join("\n").includes(SECRET), false, "the provider echoed the key; it is cut out before anything is written");
    // a picture that cannot be loaded costs no model request
    const broken: Row = { id: "gone", url: "https://upload.example.org/gone.jpg", expected: "real", group: "real" };
    const none = await run([broken], { runs: ["A"], answersFile: w.answers, maxUsd: 1 }, { ...deps, fetch: (async () => new Response("", { status: 404 })) as typeof fetch });
    assert.deepEqual([none.sent, none.usd, none.answers[0]!.error], [0, 0, "picture 404"]);
    // the report counts a row without a usable pair as not measured and says so
    const report = score(parseAnswers(lines.join("\n")), ROWS.slice(0, 3));
    assert.deepEqual([report.pipeline.real.x, report.pipeline.real.n], [0, 0]);
    assert.match(report.unmeasured ?? "", /0 of 2 screen rows/);
    assert.ok(render(report).some((l) => l.startsWith("NOT COMPLETE:")));
    // the next run asks only what has no answer yet
    const retry = fakeNet(ROWS);
    const skip = new Set(answers.filter((a) => typeof a.raw === "string").map(runner.keyOf));
    const second = await run(ROWS.slice(0, 3), { runs: ["A"], answersFile: w.answers, maxUsd: 1, skip }, { ...deps, fetch: retry.fetch });
    assert.deepEqual(retry.chats().map((c) => c.id), ["r2"]);
    assert.equal(second.sent, 1);
  } finally {
    w.remove();
  }
});

test("score: the full stop rule from stored answers (screen, second set, X-served share), and a real row counts on any path", () => {
  const rowsOf = (prefix: string, n: number, group: Row["group"]): Row[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, url: `https://u.example/${prefix}${i}.jpg`, expected: group.startsWith("ai") ? "ai" : "real", group }));
  const pair = (id: string, flaggedByBoth: boolean, run: "A" | "G" = "A"): Answer[] => [
    { run, look: "feed", id, model: "m", ms: 1, raw: feed(flaggedByBoth ? 0.8 : 0.1) },
    { run: run === "A" ? "B" : "G", look: "strict", id, model: "m", ms: 1, raw: strict(flaggedByBoth ? "signs" : "no_signs") },
  ];
  const first = [...rowsOf("r", 50, "real"), ...rowsOf("a", 50, "ai")];
  const firstAnswers = [...first.slice(0, 50).flatMap((r, i) => pair(r.id, i < 2)), ...first.slice(50).flatMap((r, i) => pair(r.id, i < 20))];

  // the screen alone
  const screen = score(firstAnswers, first);
  assert.deepEqual([screen.pipeline.real.x, screen.pipeline.real.n, screen.pipeline.ai.x, screen.pipeline.ai.n], [2, 50, 20, 50]);
  assert.equal(screen.decision, "second-set");
  // no mark on a real row so far, but "may show" needs the real rows of BOTH sets
  assert.deepEqual([screen.marksDecision, screen.marksNote], ["behind-switch", "the second set was not run yet"]);
  assert.equal(screen.unmeasured, undefined);

  // a second set of 200 with 100 X-served photos, 2 flagged → on
  const second = [...rowsOf("s", 100, "real"), ...rowsOf("x", 100, "x-real")];
  const secondAnswers = second.flatMap((r, i) => pair(r.id, i < 2));
  const on = score([...firstAnswers, ...secondAnswers], first, second);
  assert.deepEqual([on.pipeline.second?.x, on.pipeline.second?.n, on.pipeline.secondXReal], [2, 200, 100]);
  assert.equal(on.decision, "on");
  assert.deepEqual([on.marksDecision, on.marksNote], ["may-show", undefined]);
  // a real row of the second set without any usable answer: the marks stay behind the switch
  const holes = score([...firstAnswers, ...secondAnswers.slice(2)], first, second);
  assert.deepEqual([holes.marksDecision, holes.marksNote], ["behind-switch", "only 249 of 250 real rows have a usable answer"]);
  assert.equal(on.falseRate.of, "the second set");
  assert.ok(render(on).some((l) => l.startsWith("DECISION: on.")));

  // an X-served row that is clean by bytes but flagged by address (run G) counts as flagged: 3 of 200 → experimental
  const byAddress = score([...firstAnswers, ...secondAnswers, ...pair("x50", true, "G")], first, second);
  assert.equal(byAddress.pipeline.second?.x, 3);
  assert.equal(byAddress.decision, "experimental");

  // too few X-served photos in the second set → never "on"
  const fewX = [...rowsOf("s", 150, "real"), ...rowsOf("x", 50, "x-real")];
  const few = score([...firstAnswers, ...fewX.flatMap((r) => pair(r.id, false))], first, fewX);
  assert.equal(few.decision, "experimental");
  assert.match(few.decisionNote ?? "", /50 X-served photos; at least 100 are needed/);

  // a generator mark read on a real row of the second set keeps the mark badge behind the switch
  const marked = score([...firstAnswers, ...secondAnswers, { run: "A", look: "feed", id: "s7", model: "m", ms: 1, raw: feed(0.1, "photo", "made with Sora") }], first, second);
  assert.equal(marked.marksDecision, "behind-switch");
  assert.deepEqual(marked.marks.onReal.found, [{ id: "s7", mark: "made with Sora", run: "A feed" }]);
  // the same words on a screenshot are app text, not a mark
  const screenshot = score([...firstAnswers, ...secondAnswers, { run: "A", look: "feed", id: "r7", model: "m", ms: 1, raw: feed(0.1, "screenshot", "Grok") }], first, second);
  assert.equal(screenshot.marksDecision, "may-show");
});

// ── the confirm look: runs C and T, the pipelines, the tokens the provider counted ───────────────────────────────

test("parseAnswers: runs C and T with the confirm look are read and keep their token counts; an unknown run or look is dropped", () => {
  const lines = [
    { run: "T", look: "confirm", id: "a1", model: OPENAI_CONFIRM_MODEL, ms: 2100, raw: strict("signs"), usage: { prompt: 1200, image: 900, completion: 80, reasoning: 0 } },
    { run: "C", look: "confirm", id: "a1", model: "m", ms: 900, raw: strict("no_signs") },
    { run: "R", look: "confirm", id: "a1", raw: strict("signs") },
    { run: "T", look: "thinking", id: "a1", raw: strict("signs") },
  ];
  const read = parseAnswers(lines.map((l) => JSON.stringify(l)).join("\n"));
  assert.deepEqual(read.map((a) => `${a.run}:${a.look}`), ["T:confirm", "C:confirm"]);
  assert.deepEqual(read[0]!.usage, { prompt: 1200, image: 900, completion: 80, reasoning: 0 });
  assert.equal(read[1]!.usage, undefined);
});

test("score, pipeline T: the feed look flags AND the picture is photo-like AND the confirm look says signs; the kind gate holds on both looks", () => {
  const rows: Row[] = [
    ...["p1", "p2", "p3", "p4", "p5", "p6"].map((id): Row => ({ id, url: `https://u.example/${id}.jpg`, expected: "ai", group: "ai" })),
    { id: "m1", url: "https://u.example/m1.jpg", expected: "ai", group: "ai-marked" },
    { id: "r1", url: "https://u.example/r1.jpg", expected: "real", group: "real" },
  ];
  const a = (id: string, raw: string): Answer => ({ run: "A", look: "feed", id, model: "luna", ms: 1, raw });
  const b = (id: string, raw: string): Answer => ({ run: "B", look: "strict", id, model: "luna", ms: 1, raw });
  const t = (id: string, raw: string): Answer => ({ run: "T", look: "confirm", id, model: "terra", ms: 1, raw });
  const answers: Answer[] = [
    a("p1", feed(0.8)), t("p1", strict("signs")), // a photo, both looks: caught
    a("p2", feed(0.8, "meme")), t("p2", strict("signs")), // the feed look calls it a meme: production never asks the confirm look
    a("p3", feed(0.8, "poster")), t("p3", strict("signs")), // no usable kind counts as photo-like: caught
    a("p4", feed(0.8)), t("p4", strict("no_signs")),
    a("p5", feed(0.4)), t("p5", strict("signs")), // the feed look does not flag it: no badge, whatever the confirm look says
    a("p6", feed(0.8)), t("p6", strict("signs", "illustration")), // the confirm look's own kind gate: "cannot tell"
    a("m1", feed(0.9)), t("m1", strict("signs")),
    a("r1", feed(0.8)), t("r1", strict("no_signs")),
    // the strict look of the earlier pipeline said "signs" for every row; the vision model as confirm look was asked for two rows
    ...rows.map((r) => b(r.id, strict("signs"))),
    { run: "C", look: "confirm", id: "p1", model: "luna", ms: 1, raw: strict("signs") },
    { run: "C", look: "confirm", id: "r1", model: "luna", ms: 1, raw: strict("no_signs") },
  ];

  const report = score(answers, rows);
  assert.equal(report.pipeline.secondLook, "T", "answers of run T exist: the designed pipeline is the default");
  assert.deepEqual([report.pipeline.ai.x, report.pipeline.ai.n], [2, 6], "p1 and p3; the row with a visible mark is not an AI row of the stop rule");
  assert.deepEqual([report.pipeline.real.x, report.pipeline.real.n], [0, 1]);
  assert.deepEqual(Object.fromEntries(report.pipeline.groups.map((g) => [g.group, `${g.flagged.x}/${g.flagged.n}`])), { real: "0/1", ai: "2/6", "ai-marked": "1/1" });
  assert.deepEqual(report.runs.map((r) => r.name), ["A feed", "B strict", "C confirm", "T confirm"]);
  assert.equal(report.runs.find((r) => r.name === "T confirm")!.groups.find((g) => g.group === "ai")!.cannotTell, 1, "p6");
  // one line per second look that has answers, from the same feed look
  assert.deepEqual(
    report.comparisons.map((c) => [c.secondLook, `${c.ai.x}/${c.ai.n}`, `${c.real.x}/${c.real.n}`, `${c.allReal.x}/${c.allReal.n}`]),
    [["B", "5/6", "1/1", "1/1"], ["C", "1/1", "0/1", "0/1"], ["T", "2/6", "0/1", "0/1"]],
  );
  // for information only: with the feed look's bar at 0.3, p5 would be caught too
  assert.deepEqual([report.looseBar?.bar, report.looseBar?.ai.x, report.looseBar?.ai.n, report.looseBar?.allReal.x], [0.3, 3, 6, 0]);
  assert.equal(report.decision, "off");

  const text = render(report).join("\n");
  assert.match(text, /Pipeline T \(a badge needs BOTH looks: the feed look flags and the picture is photo-like and the confirm look on the confirm model says signs\)/);
  assert.match(text, /Second looks compared/);
  assert.match(text, / {2}B: AI rows caught 5 of 6, screen flagged 1 of 1, all real rows flagged 1 of 1\n {2}C: AI rows caught 1 of 1, screen flagged 0 of 1, all real rows flagged 0 of 1\n {2}T: AI rows caught 2 of 6, screen flagged 0 of 1, all real rows flagged 0 of 1/);
  assert.match(text, /bar at 0\.3 instead of 0\.5: AI rows caught 3 of 6/);
  assert.match(text, /The two looks are two models of one provider/);
  assert.match(text, /Commons categories are what uploaders claim/);
  // no line of the report gives a share of certainty for a single picture: counts and intervals only
  assert.doesNotMatch(text, /% (sure|certain|likely)/i);

  // the other pipelines from the same answers
  const earlier = score(answers, rows, [], { second: "B" });
  assert.deepEqual([earlier.pipeline.secondLook, earlier.pipeline.ai.x, earlier.pipeline.real.x, earlier.looseBar], ["B", 5, 1, undefined]);
  assert.match(render(earlier).join("\n"), /The two looks are the same model asked twice/);
  const cheap = score(answers, rows, [], { second: "C" });
  assert.deepEqual([cheap.pipeline.secondLook, cheap.pipeline.ai.x, cheap.pipeline.ai.n], ["C", 1, 1]);
  assert.match(cheap.unmeasured ?? "", /1 of 6 AI rows/);

  // requests of run T that all failed are not "answers of run T": the default stays the pipeline with the strict look
  const failed = score([...answers.filter((x) => x.run !== "T"), { run: "T", look: "confirm", id: "p1", model: "terra", error: "vision 404: no access" }], rows);
  assert.equal(failed.pipeline.secondLook, "B");
});

test("run T: refuses to start on an endpoint that is not OpenAI; on OpenAI it asks the confirm model, and the counted tokens are stored", async () => {
  const w = workspace(ROWS);
  try {
    // the plan names the run and its price before any key is read
    const planned = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "A,T"], w.deps(planned.fetch)), 0);
    assert.match(w.out.join("\n"), /run T: 6 requests × 0\.0025 \$ \(estimate\)/);
    assert.equal(planned.sent.length, 0);

    // an OpenRouter key: run T would send an OpenAI model's name to another provider
    w.out.length = 0;
    const elsewhere = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "A,T", "--yes"], w.deps(elsewhere.fetch, () => KEYS)), 1);
    assert.equal(elsewhere.sent.length, 0, "not one request, not even of run A, and no picture loaded");
    assert.deepEqual(w.appended, []);
    assert.match(w.out.at(-1)!, /^Run T needs the picture model on api\.openai\.com .* Nothing was sent\./);
    // any other endpoint is refused the same way, also one whose name only looks like OpenAI's
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "T", "--yes"], w.deps(elsewhere.fetch, () => ({ VISION_API_URL: "https://api.openai.com.example.org/v1/chat/completions", VISION_API_KEY: SECRET }))), 1);
    assert.equal(elsewhere.sent.length, 0);

    // OpenAI itself
    w.out.length = 0;
    const openAi = { VISION_API_URL: OPENAI_CHAT, VISION_API_KEY: SECRET };
    const usage = (look: string) => (look === "confirm" ? { prompt_tokens: 1200, completion_tokens: 80, prompt_tokens_details: { image_tokens: 900 }, completion_tokens_details: { reasoning_tokens: 0 } } : { prompt_tokens: 950, completion_tokens: 130 });
    const net = fakeNet(ROWS, { usage });
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--json", w.json, "--runs", "A,T", "--yes"], w.deps(net.fetch, () => openAi)), 0);
    assert.equal(net.downloads().length, 6, "one download per row, reused for run T");
    assert.deepEqual(net.chats().map((c) => `${c.look}:${c.model}`), [...ROWS.map(() => `feed:${OPENAI_MODELS.vision}`), ...ROWS.map(() => `confirm:${OPENAI_CONFIRM_MODEL}`)]);
    // what is measured is what ships: the confirm instruction, thinking off, JSON mode, 900 tokens of room, no `detail`
    const confirm = net.chats().find((c) => c.look === "confirm")!;
    assert.equal(confirm.text, confirmPrompt("en"));
    assert.deepEqual([confirm.body!.reasoning_effort, confirm.body!.response_format, confirm.body!.max_completion_tokens], ["none", { type: "json_object" }, 900]);
    assert.match(confirm.image!, /^data:image\/(jpeg|png);base64,/);
    assert.equal(JSON.stringify(confirm.body).includes('"detail"'), false);

    const lines = readFileSync(w.answers, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Answer);
    assert.equal(lines.length, 12);
    const stored = lines.find((l) => l.run === "T")!;
    assert.deepEqual(Object.keys(stored).sort(), ["id", "look", "model", "ms", "raw", "run", "usage"]);
    assert.deepEqual([stored.look, stored.model, stored.usage], ["confirm", OPENAI_CONFIRM_MODEL, { prompt: 1200, image: 900, completion: 80, reasoning: 0 }]);
    assert.deepEqual(lines.find((l) => l.run === "A")!.usage, { prompt: 950, completion: 130 });

    const report = JSON.parse(readFileSync(w.json, "utf8")) as import("../dev/measure-pictures").Report;
    assert.deepEqual(report.models, [OPENAI_MODELS.vision, OPENAI_CONFIRM_MODEL]);
    assert.equal(report.pipeline.secondLook, "T");
    assert.deepEqual([report.pipeline.real.x, report.pipeline.real.n, report.pipeline.ai.x, report.pipeline.ai.n], [1, 2, 1, 2]);
    assert.deepEqual(report.runs.find((r) => r.name === "T confirm")!.tokens, { n: 6, prompt: 1200, image: 900, completion: 80, reasoning: 0 });
    assert.deepEqual(report.runs.find((r) => r.name === "A feed")!.tokens, { n: 6, prompt: 950, completion: 130 });
    assert.equal(report.usd, 0.0162); // 6 × 0.0002 + 6 × 0.0025
    const text = w.out.join("\n");
    assert.match(text, /Run T confirm, median \d+ ms\n {2}mean tokens the provider counted, over 6 answers: in 1200 \(picture 900\), out 80 \(thinking 0\)/);
    assert.match(text, /Run A feed, median \d+ ms\n {2}mean tokens the provider counted, over 6 answers: in 950, out 130/);
    for (const line of w.out) assert.equal(line.includes(SECRET), false, line);
    assert.equal(readFileSync(w.answers, "utf8").includes(SECRET), false);

    // --pipeline picks the rule the stop rule is applied to, offline, from the same file
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--offline", "--answers", w.answers, "--pipeline", "b"], w.deps(net.fetch)), 0);
    assert.match(w.out.join("\n"), /Pipeline B \(/);

    // --confirm-model names another model for run T
    const other = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", join(w.dir, "other.jsonl"), "--runs", "T", "--confirm-model", "gpt-test-confirm", "--yes"], w.deps(other.fetch, () => openAi)), 0);
    assert.deepEqual([...new Set(other.chats().map((c) => `${c.look}:${c.model}`))], ["confirm:gpt-test-confirm"]);
  } finally {
    w.remove();
  }
});

test("run T again with another --confirm-model on the same answers file: refused, nothing sent, nothing reported as the new model's", async () => {
  const w = workspace(ROWS);
  try {
    const openAi = { VISION_API_URL: OPENAI_CHAT, VISION_API_KEY: SECRET };
    const first = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "A,T", "--yes"], w.deps(first.fetch, () => openAi)), 0);
    assert.equal(first.chats().filter((c) => c.model === OPENAI_CONFIRM_MODEL).length, 6);
    const stored = readFileSync(w.answers, "utf8");

    // the stored T answers are the default confirm model's: with another model they must not count as "already answered"
    for (const yes of [["--yes"], []]) {
      w.out.length = 0;
      const later = fakeNet(ROWS);
      let envReads = 0;
      const code = await main(["--set", w.set, "--answers", w.answers, "--runs", "T", "--confirm-model", "gpt-test-confirm", ...yes], w.deps(later.fetch, () => (envReads++, openAi)));
      assert.equal(code, 1);
      assert.deepEqual([later.sent.length, envReads], [0, 0], "no request, no key read");
      const text = w.out.join("\n");
      assert.ok(text.includes(OPENAI_CONFIRM_MODEL) && text.includes("gpt-test-confirm"), "both models are named");
      assert.match(text, /Nothing was sent\. Use another --answers file/);
      assert.doesNotMatch(text, /Pipeline T/, "the old model's answers are not reported as this run's");
    }
    assert.equal(readFileSync(w.answers, "utf8"), stored, "the file is untouched");

    // the same confirm model again: its answers are skipped as before, and the other runs are not held up
    w.out.length = 0;
    const same = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "T", "--confirm-model", OPENAI_CONFIRM_MODEL, "--yes"], w.deps(same.fetch, () => openAi)), 0);
    assert.equal(same.sent.length, 0);
    assert.match(w.out.join("\n"), /Pipeline T/);
    const runA = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "A", "--confirm-model", "gpt-test-confirm", "--yes"], w.deps(runA.fetch, () => openAi)), 0, "without run T the name is not used");
  } finally {
    w.remove();
  }
});

test("run C: the confirm instruction on the vision model, on any endpoint", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    const lines: string[] = [];
    const done = await run(ROWS.slice(0, 2), { runs: ["C"], answersFile: w.answers, maxUsd: 1 }, { fetch: net.fetch, keys: { url: CHAT, key: SECRET, model: "test/model" }, now: () => 5, append: (_file, line) => void lines.push(line) });
    assert.deepEqual([done.code, done.sent, done.usd], [0, 2, 0.0006]);
    assert.deepEqual(net.chats().map((c) => [c.look, c.model, c.text === confirmPrompt("en")]), [["confirm", "test/model", true], ["confirm", "test/model", true]]);
    assert.deepEqual(lines.map((l) => { const a = JSON.parse(l) as Answer; return [a.run, a.look, a.id, a.model]; }), [["C", "confirm", "r1", "test/model"], ["C", "confirm", "r2", "test/model"]]);
  } finally {
    w.remove();
  }
});

// ── run P: the inventory candidate for the reader-started check ("Check for AI" on a picture) ───────────────────────

const { decideCandidate, handOutcome, readAnswer, DLOOKS_AI, P_LIMIT_MS } = runner;

/** An answer to `inventoryPrompt`: the inventory first, then the same verdict fields as the strict instruction. */
const inventory = (verdict: string, kind = "photo", signs = 1, mark = "") =>
  JSON.stringify({
    kind,
    inventory: [{ region: "left hand", check: "hands", finding: verdict === "signs" ? "flaw" : "ok", note: "the fingers of the left hand" }],
    verdict,
    signs: verdict === "signs" ? [{ where: "left hand", what: "fingers that merge at the tips" }, { where: "shop sign", what: "letters that form no word" }].slice(0, signs) : [],
    mark,
  });
const rowsOf = (prefix: string, n: number, group: Row["group"]): Row[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, url: `https://u.example/${prefix}${i}.jpg`, expected: group.startsWith("ai") ? "ai" : "real", group }));

test("plan and parseAnswers, run P: one inventory request per row, by bytes, at 0.0012 $; a stored line of run P with look inventory is kept", () => {
  const p = plan(ROWS, ["P"]);
  assert.deepEqual(p.map((q) => q.row.id), ROWS.map((r) => r.id));
  assert.ok(p.every((q) => q.run === "P" && q.look === "inventory" && q.by === "bytes" && q.usd === 0.0012));
  const set = [...rowsOf("r", 50, "real"), ...rowsOf("h", 20, "hard-real"), ...rowsOf("a", 50, "ai")];
  assert.equal(estimateUsd(plan(set, ["P"])), 0.144, "the measured set: 120 × 0.0012 $");
  assert.deepEqual([...new Set(plan(set, ["A", "P"]).map((q) => q.run))], ["A", "P"]);

  const lines = [
    { run: "P", look: "inventory", id: "a1", model: OPENAI_MODELS.vision, ms: 4100, raw: inventory("signs"), usage: { prompt: 1250, completion: 900, reasoning: 640 } },
    { run: "P", look: "inventory", id: "a2", model: OPENAI_MODELS.vision, error: "vision 500" },
    { run: "P", look: "thinking", id: "a1", raw: inventory("signs") },
  ];
  const read = parseAnswers(lines.map((l) => JSON.stringify(l)).join("\n"));
  assert.deepEqual(read.map((a) => `${a.run}:${a.look}:${a.id}`), ["P:inventory:a1", "P:inventory:a2"]);
  assert.deepEqual(read[0]!.usage, { prompt: 1250, completion: 900, reasoning: 640 });
});

test("readAnswer, run P: signs on a photo is flagged; signs on a render or drawing is not (onDrawing); one sign on a meme is not; slower than 7,000 ms or failed is late", () => {
  const p = (raw: string, ms = 3_000): Answer => ({ run: "P", look: "inventory", id: "a1", model: "luna", ms, raw });
  assert.equal(P_LIMIT_MS, 7_000);
  const photo = readAnswer(p(inventory("signs")));
  assert.deepEqual([photo.flagged, photo.cannotTell, photo.late, photo.onDrawing], [true, false, undefined, undefined]);
  const render = readAnswer(p(inventory("signs", "render")));
  assert.deepEqual([render.flagged, render.cannotTell, render.onDrawing], [false, true, true], "the kind gate: reported, never flagged");
  assert.deepEqual([readAnswer(p(inventory("signs", "illustration"))).flagged, readAnswer(p(inventory("signs", "illustration"))).onDrawing], [false, true]);
  assert.equal(readAnswer(p(inventory("no_signs", "render"))).onDrawing, undefined, "only a named flaw is reported");
  const meme = readAnswer(p(inventory("signs", "meme")));
  assert.deepEqual([meme.flagged, meme.onDrawing], [false, undefined], "one sign on a meme is not enough");
  assert.equal(readAnswer(p(inventory("signs", "meme", 2))).flagged, true, "two signs in different places are");
  assert.equal(readAnswer(p(inventory("no_signs"))).flagged, false);

  const slow = readAnswer(p(inventory("signs"), 7_500));
  assert.deepEqual([slow.flagged, slow.cannotTell, slow.late], [false, false, true]);
  const border = readAnswer(p(inventory("signs"), 7_000));
  assert.deepEqual([border.flagged, border.late], [true, undefined], "7,000 ms is still in time");
  assert.deepEqual(readAnswer({ run: "P", look: "inventory", id: "a1", model: "luna", error: "vision 500" }), { late: true }, "a failed request is late");
  assert.deepEqual(readAnswer(p("no json here", 8_000)), { ms: 8_000, late: true });
  // the other looks know no time limit
  const confirmLate = readAnswer({ run: "C", look: "confirm", id: "a1", model: "luna", ms: 9_000, raw: strict("signs") });
  assert.deepEqual([confirmLate.flagged, confirmLate.late], [true, undefined]);
  assert.deepEqual(readAnswer({ run: "C", look: "confirm", id: "a1", error: "vision 500" }), {});
});

test("handOutcome: the shipped rule of the reader-started check on stored answers (run A as the describing look, run C as the confirm look)", () => {
  assert.equal(handOutcome(feed(0.1, "photo", "Grok"), strict("no_signs", "photo", "Grok")), "yes", "both looks read the same mark");
  assert.equal(handOutcome(feed(0.1, "photo", "Grok"), strict("no_signs")), "probably", "one look alone read the mark");
  assert.equal(handOutcome(feed(0.1), strict("signs")), "probably", "the confirm look names a located flaw on a photo");
  assert.equal(handOutcome(feed(0.8), strict("no_signs")), "probably", "the describing look names a flaw on a photo");
  assert.equal(handOutcome(feed(0.8, "render"), strict("no_signs", "render")), "cannot_tell", "a flaw named on a render is never counted");
  assert.equal(handOutcome(feed(0.1), strict("no_signs")), "cannot_tell", "nothing named");
  assert.equal(handOutcome(feed(0.1), undefined), "cannot_tell", "one look answered");
  assert.equal(handOutcome(undefined, undefined), "not_checked", "both missing");
});

test("decideCandidate: the decision table at its borders", () => {
  const d = (c: Partial<import("../dev/measure-pictures").CandidateCounts>) => decideCandidate({ pAi: 0, pReal: 0, pHard: 0, pLate: 0, uAi: 0, uFalse: 0, ...c });
  assert.equal(DLOOKS_AI, 7);
  assert.equal(d({ pAi: 20, pLate: 7 }), "keep", "more than 6 of 120 late");
  assert.equal(d({ pAi: 20, pLate: 6 }), "replace-confirm");
  assert.equal(d({ pAi: 20, pReal: 2 }), "keep", "2 of 50 ordinary real photos");
  assert.equal(d({ pAi: 20, pReal: 1, pHard: 2 }), "keep", "3 of 70 real photos");
  assert.equal(d({ pAi: 20, pReal: 1, pHard: 1 }), "replace-confirm");
  assert.equal(d({ pAi: 12, pReal: 0, pHard: 2, pLate: 6 }), "replace-confirm");
  assert.equal(d({ pAi: 11, uAi: 11 }), "keep");
  assert.equal(d({ pAi: 9, uAi: 12, uFalse: 2 }), "add-third");
  assert.equal(d({ pAi: 9, uAi: 12, uFalse: 3 }), "keep");
  assert.equal(d({ uAi: 12, uFalse: 3 }), "keep");
  assert.equal(d({ pAi: 12, pLate: 7, uAi: 20 }), "keep", "rule 1 wins over rules 2 and 3");
  assert.equal(d({}), "keep");
});

test("score, run P: the candidate against the shipped looks; replace-confirm and add-third print the MEASURED literal; late answers and rows without an answer are not counted as flags", () => {
  const set = [...rowsOf("r", 50, "real"), ...rowsOf("h", 20, "hard-real"), ...rowsOf("a", 50, "ai")];
  const ids = (prefix: string, from: number, to: number) => Array.from({ length: to - from }, (_, i) => `${prefix}${from + i}`);
  // the shipped looks: the confirm look names a located flaw on a0 … a6 (DLOOKS_AI = 7) and on one unusual real photo, h0
  const confirmSigns = new Set([...ids("a", 0, 7), "h0"]);
  const shipped: Answer[] = set.flatMap((row): Answer[] => [
    { run: "A", look: "feed", id: row.id, model: "luna", ms: 1_500, raw: feed(0.1) },
    { run: "C", look: "confirm", id: row.id, model: "luna", ms: 1_400, raw: strict(confirmSigns.has(row.id) ? "signs" : "no_signs") },
  ]);
  const runP = (flags: string[], over: Record<string, Partial<Answer>> = {}): Answer[] =>
    set.map((row) => ({ run: "P", look: "inventory", id: row.id, model: "luna", ms: 4_000, raw: inventory(flags.includes(row.id) ? "signs" : "no_signs"), ...over[row.id] }) as Answer);

  // without answers of run P there is no candidate
  const none = score(shipped, set);
  assert.equal(none.candidate, undefined);
  assert.ok(!render(none).some((l) => l.startsWith("CANDIDATE")));

  // P flags 12 of 50 AI pictures and no real photo → replace-confirm
  const replace = score([...shipped, ...runP(ids("a", 0, 12))], set).candidate!;
  assert.deepEqual(replace.counts, { pAi: 12, pReal: 0, pHard: 0, pLate: 0, uAi: 12, uFalse: 1 });
  assert.deepEqual(replace.shippedLooks, { x: 7, n: 50 });
  assert.deepEqual(Object.fromEntries(replace.groups.map((g) => [g.group, [g.n, g.p.flagged, g.p.late, g.shipped.yes, g.shipped.probably, g.shipped.cannotTell]])), { real: [50, 0, 0, 0, 0, 50], "hard-real": [20, 0, 0, 0, 1, 19], ai: [50, 12, 0, 0, 7, 43] });
  assert.equal(replace.decision, "replace-confirm");
  assert.equal(replace.measured?.key, "hand+inventory");
  assert.deepEqual(replace.measured?.test, { ai: 50, aiCannotTell: 38, real: 50, realProbably: 0, hard: 20, hardProbably: 0 }, "h0 was caught by the confirm look, which this rule no longer asks");
  const text = render(score([...shipped, ...runP(ids("a", 0, 12))], set));
  const block = text.slice(text.findIndex((l) => l.startsWith("Candidate run P")), text.findIndex((l) => l.startsWith("CANDIDATE")) + 1);
  assert.ok(text.findIndex((l) => l.startsWith("Second looks compared")) < text.findIndex((l) => l.startsWith("Candidate run P")), "after the block of second looks");
  assert.ok(text.findIndex((l) => l.startsWith("CANDIDATE")) < text.findIndex((l) => l.startsWith("Marks")));
  assert.ok(block.includes("  shipped looks: 7 of 50 AI rows with a flaw that counts (DLOOKS_AI = 7, the number run P is compared with)"));
  assert.ok(block.includes('  MEASURED["hand+inventory"] = { ai: 50, aiCannotTell: 38, real: 50, realProbably: 0, hard: 20, hardProbably: 0 }'));
  assert.match(block.at(-1)!, /^CANDIDATE: replace-confirm\. By hand: HAND_LOOKS = \["hand", "inventory"\] and MEASURED\["hand\+inventory"\] .* ai\/picture-answer\.ts, the pin test's literals .* PICTURE_TEST in contracts\/fixtures\.ts/);

  // P flags 5 AI pictures the shipped looks missed → together 12 of 50, 1 of 70 real → add-third
  const third = score([...shipped, ...runP(ids("a", 7, 12))], set).candidate!;
  assert.deepEqual([third.counts.pAi, third.counts.uAi, third.counts.uFalse, third.decision], [5, 12, 1, "add-third"]);
  assert.deepEqual([third.measured?.key, third.measured?.test], ["hand+confirm+inventory", { ai: 50, aiCannotTell: 38, real: 50, realProbably: 0, hard: 20, hardProbably: 1 }]);
  assert.match(render(score([...shipped, ...runP(ids("a", 7, 12))], set)).find((l) => l.startsWith("CANDIDATE"))!, /^CANDIDATE: add-third\. By hand: HAND_LOOKS = \["hand", "confirm", "inventory"\] \(three requests per check/);

  // a late "signs" is no flag: 11 of 50 in time, 1 late → keep, and the literal is not printed
  const late = score([...shipped, ...runP(ids("a", 0, 12), { a11: { ms: 7_001 } })], set).candidate!;
  assert.deepEqual([late.counts.pAi, late.counts.pLate, late.counts.uAi, late.decision, late.measured], [11, 1, 11, "keep", undefined]);
  assert.match(render(score([...shipped, ...runP(ids("a", 0, 12), { a11: { ms: 7_001 } })], set)).find((l) => l.startsWith("CANDIDATE"))!, /^CANDIDATE: keep\. HAND_LOOKS stays \["hand", "confirm"\]/);
  // too many late answers keep the shipped looks whatever P caught
  const slow = Object.fromEntries(ids("r", 0, 7).map((id) => [id, { ms: 9_000 }]));
  assert.deepEqual([score([...shipped, ...runP(ids("a", 0, 20), slow)], set).candidate!.counts.pLate, score([...shipped, ...runP(ids("a", 0, 20), slow)], set).candidate!.decision], [7, "keep"]);
  // a failed request counts as late; rows run P never answered count as late too, and the report says so
  const failed = score([...shipped, ...runP(ids("a", 0, 12), { a0: { raw: undefined, error: "vision 500", ms: undefined } })], set).candidate!;
  assert.deepEqual([failed.counts.pAi, failed.counts.pLate], [11, 1]);
  const partial = score([...shipped, ...runP(ids("a", 0, 12)).filter((a) => a.id.startsWith("a"))], set);
  assert.deepEqual([partial.candidate!.noAnswer, partial.candidate!.counts.pLate, partial.candidate!.decision], [70, 70, "keep"]);
  assert.ok(render(partial).includes("  70 of 120 rows have no answer of run P; they count as late."));
  // two real photos flagged by P → keep
  assert.equal(score([...shipped, ...runP([...ids("a", 0, 20), "r0", "r1"])], set).candidate!.decision, "keep");
  // a generator's mark P reads on a real photo is named
  const marked = score([...shipped, ...runP(ids("a", 0, 12), { r3: { raw: inventory("no_signs", "photo", 1, "Grok") } })], set);
  assert.equal(marked.candidate!.marksOnReal, 1);
  assert.ok(render(marked).some((l) => l.startsWith("  Run P read a generator's mark on 1 real row(s): marks of the inventory look are not used")));
});

test("DLOOKS_AI is what the stored answers of 2026-12-09 give: the shipped looks (run A as 'hand', run C as 'confirm') name a flaw that counts on 7 of 50 AI pictures", () => {
  const rows = parseRows(readFileSync(new URL("../../eval/pictures/set-2026-12-09.jsonl", import.meta.url), "utf8"));
  const all = parseAnswers(readFileSync(new URL("../../eval/pictures/answers-2026-12-09.jsonl", import.meta.url), "utf8"));
  // Run P was measured on 2026-12-09 (120 answers, appended to the same file): it flagged nothing, 4 answers were late
  // or failed, so the shipped looks stay. These are the numbers eval/pictures/README.md states.
  const measured = score(all, rows).candidate!;
  assert.deepEqual(measured.shippedLooks, { x: DLOOKS_AI, n: 50 });
  assert.deepEqual(measured.counts, { pAi: 0, pReal: 0, pHard: 0, pLate: 4, uAi: 7, uFalse: 1 });
  assert.deepEqual([measured.decision, measured.noAnswer], ["keep", 0]);
  const stored = all.filter((a) => a.run !== "P");
  assert.equal(score(stored, rows).candidate, undefined, "without run P there is no candidate block");
  // run C's answers stand in for run P, so that the candidate block is computed: it must give the pin's numbers for the shipped rule
  const asP = stored.filter((a) => a.run === "C").map((a): Answer => ({ ...a, run: "P", look: "inventory" }));
  const c = score([...stored, ...asP], rows).candidate!;
  assert.deepEqual(c.shippedLooks, { x: DLOOKS_AI, n: 50 });
  assert.deepEqual(Object.fromEntries(c.groups.map((g) => [g.group, g.shipped])), {
    real: { yes: 0, probably: 0, cannotTell: 50, notChecked: 0 },
    "hard-real": { yes: 0, probably: 1, cannotTell: 19, notChecked: 0 },
    ai: { yes: 3, probably: 5, cannotTell: 42, notChecked: 0 },
  });
  assert.deepEqual(c.counts, { pAi: 7, pReal: 0, pHard: 1, pLate: 0, uAi: 7, uFalse: 1 });
  assert.equal(c.decision, "keep");
});

test("run P on the command line: the plan names its price without sending; an endpoint that is not OpenAI is refused before any request; on OpenAI the inventory instruction goes to the vision model with effort low", async () => {
  const w = workspace(ROWS);
  try {
    const planned = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "P"], w.deps(planned.fetch)), 0);
    const plannedText = w.out.join("\n");
    assert.match(plannedText, /run P: 6 requests × 0\.0012 \$ \(estimate\)/);
    assert.match(plannedText, /6 requests, about 0\.0072 \$ at list prices/);
    assert.match(plannedText, /Nothing was sent\. Add --yes to send these requests\./);
    assert.equal(planned.sent.length, 0);

    // an OpenRouter key: the effort field exists only on OpenAI's endpoint
    w.out.length = 0;
    const elsewhere = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "A,P", "--yes"], w.deps(elsewhere.fetch, () => KEYS)), 1);
    assert.equal(elsewhere.sent.length, 0, "not one request, not even of run A, and no picture loaded");
    assert.deepEqual(w.appended, []);
    assert.match(w.out.at(-1)!, /^Run P needs the picture model on api\.openai\.com \(the effort field exists only there\)\. Nothing was sent\. Leave P out of --runs/);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "P", "--yes"], w.deps(elsewhere.fetch, () => ({ VISION_API_URL: "https://api.openai.com.example.org/v1/chat/completions", VISION_API_KEY: SECRET }))), 1);
    assert.equal(elsewhere.sent.length, 0);
    assert.ok(!w.out.join("\n").includes(SECRET));

    // OpenAI itself: what is measured is the inventory look as `rawLook` sends it
    w.out.length = 0;
    const net = fakeNet(ROWS);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--json", w.json, "--runs", "P", "--yes"], w.deps(net.fetch, () => ({ VISION_API_URL: OPENAI_CHAT, VISION_API_KEY: SECRET }))), 0);
    assert.equal(net.chats().length, 6);
    for (const c of net.chats()) {
      assert.deepEqual([c.look, c.model, c.text === inventoryPrompt("en")], ["inventory", OPENAI_MODELS.vision, true]);
      assert.deepEqual([c.body!.reasoning_effort, c.body!.response_format, c.body!.max_completion_tokens], ["low", { type: "json_object" }, 2100]);
      assert.match(c.image!, /^data:image\/(jpeg|png);base64,/);
    }
    const lines = readFileSync(w.answers, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Answer);
    assert.deepEqual(lines.map((a) => `${a.run}:${a.look}:${a.id}:${a.model}`), ROWS.map((r) => `P:inventory:${r.id}:${OPENAI_MODELS.vision}`));
    const report = JSON.parse(readFileSync(w.json, "utf8")) as import("../dev/measure-pictures").Report;
    assert.deepEqual(report.runs.map((r) => r.name), ["P inventory"]);
    assert.equal(report.usd, 0.0072);
    assert.ok(report.candidate);
    assert.ok(w.out.some((l) => l.startsWith("CANDIDATE: ")));
    for (const line of w.out) assert.equal(line.includes(SECRET), false, line);
  } finally {
    w.remove();
  }
});

test("main --offline over canned answers of runs A, C and P: the candidate block and its CANDIDATE line, no request, no key", async () => {
  const w = workspace(ROWS);
  try {
    const net = fakeNet(ROWS);
    const stored: Answer[] = ROWS.flatMap((r) => [
      { run: "A", look: "feed", id: r.id, model: "luna", ms: 1_200, raw: CANNED[r.id]!.feed } as Answer,
      { run: "C", look: "confirm", id: r.id, model: "luna", ms: 1_300, raw: CANNED[r.id]!.strict } as Answer,
      { run: "P", look: "inventory", id: r.id, model: "luna", ms: r.id === "h1" ? 7_500 : 4_000, raw: CANNED[r.id]!.strict } as Answer,
    ]);
    writeFileSync(w.answers, stored.map((a) => JSON.stringify(a)).join("\n") + "\n");
    assert.equal(await main(["--set", w.set, "--offline", "--answers", w.answers, "--runs", "A,C,P"], w.deps(net.fetch)), 0);
    assert.equal(net.sent.length, 0);
    assert.deepEqual(w.appended, []);
    const text = w.out.join("\n");
    assert.match(text, /^Offline: no request\. 18 stored answers/);
    assert.match(text, /\nRun P inventory, median 4000 ms\n/);
    assert.match(text, /\nCandidate run P \(the inventory instruction on the vision model, effort low; flagged = "signs" after the confirm look's gate in at most 7,000 ms; late = slower, or failed\)\n/);
    assert.match(text, /\n {2}hard-real {2}P flagged 0 of 1, "cannot tell" 0, late 1, flaws named on drawings or renders 0 \(never counted\)\. Shipped rule: yes 0, probably 1, cannot tell 0\n/);
    assert.match(text, /\n {2}pAi 1, pReal 1, pHard 0, pLate 1 of 6; uAi 2 /);
    assert.match(text, /\nCANDIDATE: keep\. HAND_LOOKS stays \["hand", "confirm"\] in ai\/picture-answer\.ts; nothing to change\.\n/);
    // the old report around it is unchanged: the stop rule still ends it
    assert.ok(w.out.at(-3)!.startsWith("DECISION: "));
  } finally {
    w.remove();
  }
});

// ── 2026-12-10: honest intervals, the wording gate, run H (the check as it ships) and run V (clips by their frames) ──

const { WORDING_GATE, wordingGate, clipV1, clipV2, keyOf, CHECK_TIMEOUT_MS, FRAME_PAUSE_MS, p90 } = runner;
type CheckOutcome = import("../dev/measure-pictures").CheckOutcome;

test("wilson(k, n, z = 1.96): the Wilson score interval, against the roots of its quadratic computed here independently", () => {
  // (p̂ - p)² = z² p (1 - p) / n  ⇔  (1 + z²/n) p² - (2 p̂ + z²/n) p + p̂² = 0: the two roots are the ends of the interval
  const roots = (k: number, n: number, z = 1.96) => {
    const p = k / n;
    const a = 1 + (z * z) / n;
    const b = -(2 * p + (z * z) / n);
    const d = Math.sqrt(b * b - 4 * a * p * p);
    return { low: (-b - d) / (2 * a), high: (-b + d) / (2 * a) };
  };
  const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);
  for (const [k, n] of [[0, 50], [8, 50], [50, 50], [1, 20], [13, 37], [3, 120], [99, 100], [2, 4]] as const) {
    const w = wilson(k, n);
    const r = roots(k, n);
    close(w.low, Math.max(0, r.low), `${k} of ${n} low`);
    close(w.high, Math.min(1, r.high), `${k} of ${n} high`);
  }
  // the values the brief names
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  assert.equal(r3(wilson(0, 50).high), 0.071);
  assert.deepEqual([r3(wilson(8, 50).low), r3(wilson(8, 50).high)], [0.083, 0.285]);
  assert.equal(r3(wilson(50, 50).low), 0.929);
  assert.deepEqual([wilson(0, 50).low, wilson(50, 50).high], [0, 1], "the ends are exact");
  // another z: 99 % is wider than 95 %
  const wide = wilson(8, 50, 2.576);
  close(wide.low, roots(8, 50, 2.576).low, "z 2.576 low");
  assert.ok(wide.low < wilson(8, 50).low && wide.high > wilson(8, 50).high);
  assert.deepEqual(wilson(0, 0), { low: 0, high: 1 }, "no rows: nothing is known");
});

test("WORDING_GATE and wordingGate: 'may-change' only with enough rows and clear intervals; else 'keep' with every reason", () => {
  assert.deepEqual({ ...WORDING_GATE }, { minAi: 100, minReal: 100, minPlatformReal: 30, catchLow: 0.5, falseAlarmHigh: 0.05 });
  const good = { ai: 100, caught: 60, real: 100, falseAlarms: 0, platformReal: 30 };
  // 60 of 100: the interval starts at 50.2 %; 0 of 100: it ends at 3.7 %
  assert.deepEqual(wordingGate(good), { verdict: "may-change", reasons: [] });
  const keep = (over: Partial<typeof good>) => wordingGate({ ...good, ...over });
  assert.deepEqual(keep({ caught: 59 }), { verdict: "keep", reasons: ["the catch rate's 95 % interval starts at 49.2 %, it must start at 50.0 % or higher"] });
  assert.deepEqual(keep({ falseAlarms: 1 }).reasons, ["the false-alarm rate's 95 % interval reaches 5.4 %, it must stay at 5.0 % or lower"], "1 of 100 real rows is too many");
  assert.equal(keep({ falseAlarms: 1, real: 140 }).verdict, "may-change", "1 of 140: the interval ends at 3.9 %");
  assert.deepEqual(keep({ ai: 99, caught: 60 }).reasons, ["only 99 AI rows were measured, at least 100 are needed"]);
  assert.deepEqual(keep({ real: 99 }).reasons, ["only 99 real rows have an answer, at least 100 are needed"]);
  assert.deepEqual(keep({ platformReal: 29 }).reasons, ["only 29 real rows as a platform serves them (group x-real) have an answer, at least 30 are needed"]);
  // nothing measured: every condition fails, in the order of WORDING_GATE
  const none = wordingGate({ ai: 0, caught: 0, real: 0, falseAlarms: 0, platformReal: 0 });
  assert.equal(none.verdict, "keep");
  assert.equal(none.reasons.length, 5);
  assert.match(none.reasons[3]!, /starts at 0\.0 %/);
  assert.match(none.reasons[4]!, /reaches 100\.0 %/);
});

/** A clip row: `frames` instead of `url`. */
const clip = (id: string, group: "ai-video" | "real-video", n = 4): Row => ({ id, frames: Array.from({ length: n }, (_, i) => `https://frames.example/${id}/seek${i}.jpg`), expected: group === "ai-video" ? "ai" : "real", group, source: "Commons, Category:Videos by Sora, uploaded 2024-02-16", license: "Public domain" });

test("parseRows: a clip row carries 2 to 4 https frames instead of a url, in group ai-video or real-video; picture rows are unchanged", () => {
  const rows = parseRows([clip("c1", "ai-video"), clip("c2", "real-video", 2), ROWS[0]!].map((r) => JSON.stringify(r)).join("\n"));
  assert.deepEqual(rows.map((r) => [r.id, r.url, r.frames?.length, r.group]), [["c1", undefined, 4, "ai-video"], ["c2", undefined, 2, "real-video"], ["r1", ROWS[0]!.url, undefined, "real"]]);
  assert.equal("url" in rows[0]!, false, "a clip row without url gets none");
  const row = (over: Record<string, unknown>) => JSON.stringify({ ...clip("c1", "ai-video"), ...over });
  assert.throws(() => parseRows(row({ frames: ["https://f.example/1.jpg"] })), /line 1: frames must list 2 to 4 addresses/);
  assert.throws(() => parseRows(row({ frames: Array.from({ length: 5 }, (_, i) => `https://f.example/${i}.jpg`) })), /frames must list 2 to 4 addresses/);
  assert.throws(() => parseRows(row({ frames: "https://f.example/1.jpg" })), /frames must list/);
  assert.throws(() => parseRows(row({ frames: ["https://f.example/1.jpg", "http://f.example/2.jpg"] })), /every frame must be an https address/);
  assert.throws(() => parseRows(row({ frames: ["https://f.example/1.jpg", "https://f.example/1.jpg"] })), /a frame address is listed twice/);
  assert.throws(() => parseRows(row({ url: "ftp://f.example/clip.webm" })), /url must be an https address/);
  assert.throws(() => parseRows(row({ expected: "real" })), /group ai-video does not fit expected real/);
  assert.throws(() => parseRows(row({ group: "ai" })), /a row with frames needs group ai-video or real-video/);
  assert.throws(() => parseRows(JSON.stringify({ id: "v", url: "https://f.example/v.jpg", expected: "ai", group: "ai-video" })), /group ai-video needs frames/);
});

test("plan, runs H and V: the looks of HAND_LOOKS per picture (H) and per frame (V), with the language; clip rows only in V; keys carry frame and language", () => {
  assert.deepEqual([...HAND_LOOKS], ["hand", "confirm"]);
  const h = plan(ROWS, ["H"]);
  assert.deepEqual(h.map((p) => `${p.look}:${p.row.id}:${p.lang}:${p.usd}`), ROWS.flatMap((r) => [`hand:${r.id}:en:0.0002`, `confirm:${r.id}:en:0.0003`]));
  assert.ok(h.every((p) => p.by === "bytes" && p.image === p.row.url && p.frame === undefined));
  assert.ok(plan(ROWS, ["H"], "de").every((p) => p.lang === "de"));
  const set = [...rowsOf("r", 50, "real"), ...rowsOf("h", 20, "hard-real"), ...rowsOf("a", 50, "ai")];
  assert.equal(estimateUsd(plan(set, ["H"])), 0.06, "the set of 2026-12-09: 120 × (0.0002 + 0.0003) $");

  const mixed = [ROWS[0]!, clip("c1", "ai-video"), clip("c2", "real-video", 2)];
  const v = plan(mixed, ["V"], "de");
  assert.deepEqual(v.map((p) => `${p.row.id}#${p.frame}:${p.look}`), ["c1#0:hand", "c1#0:confirm", "c1#1:hand", "c1#1:confirm", "c1#2:hand", "c1#2:confirm", "c1#3:hand", "c1#3:confirm", "c2#0:hand", "c2#0:confirm", "c2#1:hand", "c2#1:confirm"]);
  assert.ok(v.every((p) => p.image === p.row.frames![p.frame!] && p.lang === "de" && p.by === "bytes"));
  assert.equal(estimateUsd(v), 0.003, "6 frames × 0.0005 $");
  // clip rows are asked by run V only, picture rows never by run V
  assert.deepEqual([...new Set(plan(mixed, ["A", "B", "C", "T", "G", "P", "H"]).map((p) => p.row.id))], ["r1"]);
  assert.equal(plan([ROWS[0]!], ["V"]).length, 0);

  // the key of an answer line: the old lines keep their keys; H and V add the frame and the language
  assert.equal(keyOf({ run: "A", look: "feed", id: "r1" }), "A:feed:r1");
  assert.equal(keyOf({ run: "H", look: "hand", id: "r1", lang: "en" }), "H:hand:r1@en");
  assert.equal(keyOf({ run: "V", look: "confirm", id: "c1", frame: 2, lang: "de" }), "V:confirm:c1#2@de");
  assert.notEqual(keyOf({ run: "H", look: "hand", id: "r1", lang: "en" }), keyOf({ run: "H", look: "hand", id: "r1", lang: "de" }));
  // stored lines of H and V are read with frame and language; a broken frame drops the line
  const read = parseAnswers([
    JSON.stringify({ run: "H", look: "hand", id: "r1", lang: "de", model: "m", ms: 1, raw: "{}" }),
    JSON.stringify({ run: "V", look: "confirm", id: "c1", frame: 3, lang: "en", model: "m", ms: 1, raw: "{}" }),
    JSON.stringify({ run: "V", look: "confirm", id: "c1", frame: -1, lang: "en", raw: "{}" }),
    JSON.stringify({ run: "V", look: "confirm", id: "c1", frame: 1.5, lang: "en", raw: "{}" }),
  ].join("\n"));
  assert.deepEqual(read.map(keyOf), ["H:hand:r1@de", "V:confirm:c1#3@en"]);
});

/** The picture model for runs H and V: answers per id (and frame), per look and language; counts how many requests are open at once. */
function checkNet(rows: Row[], answer: (id: string, look: "hand" | "confirm", frame: number | undefined) => string | Response, opts: { missing?: string[] } = {}) {
  const byAddress = new Map<string, { id: string; frame?: number }>();
  for (const r of rows) {
    if (r.url) byAddress.set(r.url, { id: r.id });
    r.frames?.forEach((f, frame) => byAddress.set(f, { id: r.id, frame }));
  }
  const chats: { look: string; lang: string; id: string; frame?: number; model: string; body: Record<string, unknown>; signal: boolean }[] = [];
  const downloads: { url: string; headers: Record<string, string> }[] = [];
  let open = 0;
  let mostOpen = 0;
  const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    if (byAddress.has(url)) {
      downloads.push({ url, headers });
      if (opts.missing?.includes(url)) return new Response("", { status: 404 });
      return new Response(Buffer.from(`bytes|${url}`), { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    if (url !== CHAT && url !== OPENAI_CHAT) throw new Error(`address not registered in the fake: ${url}`);
    const body = JSON.parse(String(init.body)) as { model: string; messages: { content: [{ text: string }, { image_url: { url: string } }] }[] };
    const [text, picture] = body.messages[0]!.content;
    const prompts: Record<string, [string, string]> = { [handPrompt("en")]: ["hand", "en"], [handPrompt("de")]: ["hand", "de"], [confirmPrompt("en")]: ["confirm", "en"], [confirmPrompt("de")]: ["confirm", "de"] };
    const which = prompts[text.text];
    if (!which) throw new Error("not an instruction of the reader-started check");
    const address = Buffer.from(picture.image_url.url.split(",")[1]!, "base64").toString().replace(/^bytes\|/, "");
    const at = byAddress.get(address);
    if (!at) throw new Error(`unknown picture ${address}`);
    chats.push({ look: which[0], lang: which[1], id: at.id, ...(at.frame !== undefined ? { frame: at.frame } : {}), model: body.model, body: body as unknown as Record<string, unknown>, signal: !!init.signal });
    open++;
    mostOpen = Math.max(mostOpen, open);
    await new Promise((resolve) => setTimeout(resolve, 2));
    open--;
    const got = answer(at.id, which[0] as "hand" | "confirm", at.frame);
    return got instanceof Response ? got : new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: got } }] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const dataUrl = (address: string) => `data:image/jpeg;base64,${Buffer.from(`bytes|${address}`).toString("base64")}`;
  return { fetch: fetcher, chats, downloads, mostOpen: () => mostOpen, dataUrl };
}

/** Canned answers by look: the describing look answers like the feed look, the confirm look like the strict one. */
const looks = (hand: string, confirm: string) => (_id: string, look: "hand" | "confirm") => (look === "hand" ? hand : confirm);

test("run H asks exactly what the engine asks: the same request bodies as createPictureAnswerer, both looks in parallel, in the reader's language; one line per look with the language", async () => {
  assert.equal(CHECK_TIMEOUT_MS, HAND_DEADLINE_MS - 400);
  const row: Row = { id: "p1", url: "https://pics.example/p1.jpg", expected: "ai", group: "ai" };
  for (const lang of ["en", "de"] as const) {
    const net = checkNet([row], looks(feed(0.1), strict("no_signs")));
    const lines: string[] = [];
    const done = await run([row], { runs: ["H"], answersFile: "unused", maxUsd: 1, ...(lang === "de" ? { lang } : {}) }, { fetch: net.fetch, keys: { url: CHAT, key: SECRET, model: "test/model" }, now: () => 1_000, append: (_file, line) => void lines.push(line) });
    assert.deepEqual([done.code, done.sent, done.usd], [0, 2, 0.0005]);
    assert.equal(net.downloads.length, 1, "the picture is loaded once for both looks");
    assert.deepEqual(net.downloads[0]!.headers, { "user-agent": "picture-eval/1.0" });
    assert.equal(net.mostOpen(), 2, "both looks are open at the same time");
    assert.deepEqual(net.chats.map((c) => [c.look, c.lang, c.model, c.signal]).sort(), [["confirm", lang, "test/model", true], ["hand", lang, "test/model", true]]);
    const stored = lines.map((l) => JSON.parse(l) as Answer);
    assert.deepEqual(stored.map((a) => [a.run, a.look, a.id, a.lang, a.frame, a.ms]), [["H", "hand", "p1", lang, undefined, 0], ["H", "confirm", "p1", lang, undefined, 0]]);
    assert.deepEqual(Object.keys(stored[0]!).sort(), ["id", "lang", "look", "model", "ms", "raw", "run"]);

    // the engine, on the same picture and endpoint: the same two request bodies
    const engine = checkNet([row], looks(feed(0.1), strict("no_signs")));
    const config = { mode: "jev" } as AnalyzerConfig;
    const answered = await createPictureAnswerer(config, { api: { url: CHAT, key: SECRET, model: "test/model", fetch: engine.fetch }, now: () => 1_000 }).answer({ preview: net.dataUrl(row.url!), lang, explain: true });
    assert.equal(answered.answer?.outcome, "cannot_tell");
    const bodies = (chats: typeof net.chats) => Object.fromEntries(chats.map((c) => [c.look, c.body]));
    assert.deepEqual(bodies(net.chats), bodies(engine.chats), `the runner's requests are the engine's (${lang})`);
  }
});

test("main --runs H: the dry plan prints requests and cost per look and language; --lang de is asked and stored apart and never mixed into the English report", async () => {
  const w = workspace(ROWS);
  try {
    const net = checkNet(ROWS, looks(feed(0.1), strict("no_signs")));
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "H"], w.deps(net.fetch)), 0);
    let text = w.out.join("\n");
    assert.match(text, /Plan: 6 rows, runs H\./);
    assert.match(text, /\n {2}run H in English: 12 requests for 6 pictures \(6 × 0\.0002 \$ hand, 6 × 0\.0003 \$ confirm\), about 0\.0030 \$ \(estimate\)\n/);
    assert.match(text, /12 requests, about 0\.0030 \$ at list prices/);
    assert.match(text, /Nothing was sent\. Add --yes/);
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "H", "--lang", "de"], w.deps(net.fetch)), 0);
    assert.match(w.out.join("\n"), /run H in German: 12 requests for 6 pictures/);
    // bad calls: an unknown language, or German for a run that is asked in English
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "H", "--lang", "fr"], w.deps(net.fetch)), 1);
    assert.match(w.out.at(-1)!, /unknown language in --lang fr/);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "A,H", "--lang", "de", "--yes"], w.deps(net.fetch, () => KEYS)), 1);
    assert.match(w.out.at(-1)!, /--lang de applies to runs H and V only/);
    assert.deepEqual([net.chats.length, net.downloads.length, w.appended.length], [0, 0, 0]);

    // English, then German: the German looks are not "already answered"
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "H", "--yes"], w.deps(net.fetch, () => KEYS)), 0);
    assert.equal(net.chats.length, 12);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "H", "--lang", "de", "--yes"], w.deps(net.fetch, () => KEYS)), 0);
    assert.equal(net.chats.length, 24);
    assert.deepEqual([...new Set(net.chats.slice(12).map((c) => c.lang))], ["de"]);
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "H", "--yes"], w.deps(net.fetch, () => KEYS)), 0);
    assert.equal(net.chats.length, 24, "every English look has its answer");
    const stored = parseAnswers(readFileSync(w.answers, "utf8"));
    assert.deepEqual([stored.filter((a) => a.lang === "en").length, stored.filter((a) => a.lang === "de").length], [12, 12]);
    for (const a of w.appended) assert.equal(a.line.includes(SECRET), false);

    // offline: the English report names the German lines and does not count them
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--offline"], w.deps(net.fetch)), 0);
    text = w.out.join("\n");
    assert.match(text, /\nRun H: the reader-started check as it ships \(the looks hand \+ confirm on the vision model, in parallel, English; outcome = settle\(\[\], answers\)\)\n/);
    assert.match(text, / {2}In other languages, never mixed in: 12 answer lines in "de" \(report them with --lang de\)\./);
    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--offline", "--lang", "de", "--runs", "H"], w.deps(net.fetch)), 0);
    assert.match(w.out.join("\n"), /in parallel, German;[^\n]*\n[^]* {2}In other languages, never mixed in: 12 answer lines in "en"/);
  } finally {
    w.remove();
  }
});

test("score, run H: outcomes per group with intervals, caught and false alarm, latency per look, the stand-in next to it, rows not asked or not loaded left out; the block ends with WORDING", () => {
  const rows: Row[] = [
    ...["a1", "a2", "a3", "a4"].map((id): Row => ({ id, url: `https://u.example/${id}.jpg`, expected: "ai", group: "ai" })),
    { id: "m1", url: "https://u.example/m1.jpg", expected: "ai", group: "ai-marked" },
    ...["r1", "r2", "r3"].map((id): Row => ({ id, url: `https://u.example/${id}.jpg`, expected: "real", group: "real" })),
    { id: "h1", url: "https://u.example/h1.jpg", expected: "real", group: "hard-real" },
    { id: "x1", url: "https://u.example/x1.jpg", expected: "real", group: "x-real" },
  ];
  const H = (look: "hand" | "confirm", id: string, raw: string | undefined, ms: number, lang = "en"): Answer => (raw === undefined ? { run: "H", look, id, lang, model: "m", error: ms < 0 ? "picture 404" : "vision 500" } : { run: "H", look, id, lang, model: "m", ms, raw, usage: { prompt: look === "hand" ? 800 : 1000, completion: 50 } });
  const answers: Answer[] = [
    H("hand", "a1", feed(0.1, "photo", "Grok"), 1_000), H("confirm", "a1", strict("no_signs", "photo", "Grok"), 900), // a mark both looks read: yes
    H("hand", "a2", feed(0.8), 1_200), H("confirm", "a2", strict("no_signs"), 900), // a flaw on a photo: probably
    H("hand", "a3", feed(0.1), 1_400), H("confirm", "a3", undefined, 0), // one look answered, nothing named: cannot tell
    H("hand", "m1", undefined, 0), H("confirm", "m1", undefined, 0), // no look answered: no answer (not caught)
    H("hand", "r1", feed(0.1), 1_600), H("confirm", "r1", strict("no_signs"), 900),
    H("hand", "r2", feed(0.1), 1_800), H("confirm", "r2", strict("signs"), 900), // a false alarm
    H("hand", "r3", undefined, -1), H("confirm", "r3", undefined, -1), // the picture could not be loaded: not counted
    H("hand", "h1", undefined, 0), H("confirm", "h1", undefined, 0), // no answer: not a false alarm, and not counted as a clean row either
    H("hand", "x1", feed(0.1), 2_000), H("confirm", "x1", strict("no_signs"), 3_000),
    // a4 was never asked; the stand-in of 2026-12-09 for two rows
    { run: "A", look: "feed", id: "a1", model: "m", ms: 1, raw: feed(0.1) }, { run: "C", look: "confirm", id: "a1", model: "m", ms: 1, raw: strict("signs") },
    { run: "A", look: "feed", id: "r1", model: "m", ms: 1, raw: feed(0.1) },
  ];
  const report = score(answers, rows);
  const h = report.hand!;
  const t = (group: string) => {
    const g = h.groups.find((x) => x.group === group)!.tally;
    return [g.n, g.yes.x, g.probably.x, g.cannotTell.x, g.noAnswer.x];
  };
  assert.deepEqual(h.groups.map((g) => g.group), ["ai", "ai-marked", "real", "hard-real", "x-real"], "AI groups first");
  assert.deepEqual([t("ai"), t("ai-marked"), t("real"), t("hard-real"), t("x-real")], [[3, 1, 1, 1, 0], [1, 0, 0, 0, 1], [2, 0, 1, 1, 0], [1, 0, 0, 0, 1], [1, 0, 0, 1, 0]]);
  assert.deepEqual(h.groups.find((g) => g.group === "ai")!.tally.yes, { x: 1, n: 3, ...wilson(1, 3) });
  assert.deepEqual([h.caught.x, h.caught.n], [2, 4], "a1 and a2 of a1, a2, a3, m1");
  assert.deepEqual(h.caughtBy.map((c) => [c.group, c.count.x, c.count.n]), [["ai", 2, 3], ["ai-marked", 0, 1]]);
  assert.deepEqual([h.falseAlarm.x, h.falseAlarm.n], [1, 3], "r2 of r1, r2, x1: h1 got no answer");
  assert.deepEqual(h.falseAlarmBy.map((c) => [c.group, c.count.x, c.count.n]), [["real", 1, 2], ["hard-real", 0, 0], ["x-real", 0, 1]]);
  assert.deepEqual([h.notAsked, h.notLoaded], [1, 1]);
  assert.deepEqual(h.groups.find((g) => g.group === "ai")!.standIn, { n: 1, yes: 0, probably: 1, cannotTell: 0, notChecked: 0 });
  assert.deepEqual(h.groups.find((g) => g.group === "real")!.standIn, { n: 1, yes: 0, probably: 0, cannotTell: 1, notChecked: 0 });
  assert.equal(h.groups.find((g) => g.group === "x-real")!.standIn, undefined);
  // latency per look: median and p90 (nearest rank) of the answered requests; failures counted
  assert.deepEqual(h.looks.map((l) => [l.look, l.answered, l.failed, l.medianMs, l.p90Ms]), [["hand", 6, 3, 1_500, 2_000], ["confirm", 5, 4, 900, 3_000]]);
  assert.deepEqual(h.looks[0]!.tokens, { n: 6, prompt: 800, completion: 50 });
  assert.equal(h.usd, 0.0027, "6 × 0.0002 + 5 × 0.0003");
  assert.deepEqual(h.gate.counts, { ai: 4, caught: 2, real: 3, falseAlarms: 1, platformReal: 1 });
  assert.equal(h.gate.verdict, "keep");
  assert.equal(h.gate.reasons.length, 5);

  const text = render(report);
  const start = text.findIndex((l) => l.startsWith("Run H: "));
  const end = text.findIndex((l) => l.startsWith("WORDING: "));
  assert.ok(start > 0 && end > start && end < text.findIndex((l) => l.startsWith("Marks")), "the block sits before the marks");
  const block = text.slice(start, end + 1).join("\n");
  assert.match(block, /\n {2}describing look \(hand\): 6 answered, 3 without an answer; median 1500 ms, p90 2000 ms\n {4}mean tokens the provider counted, over 6 answers: in 800, out 50\n/);
  assert.match(block, /\n {2}ai \(3 pictures\)\n {4}yes {10}1 of 3 \(95 % interval 6\.1 % to 79\.2 %\)\n {4}probably {5}1 of 3 \(95 % interval /);
  assert.match(block, /\n {4}stand-in, run A as the describing look and run C as the confirm look \(English\): yes 0, probably 1, cannot tell 0 of 1\n/);
  assert.match(block, /\n {2}caught \(yes or probably on AI rows; a row without an answer counts as not caught\): 2 of 4 \(95 % interval 15\.0 % to 85\.0 %\); ai 2 of 3 \(95 % interval [^)]+\), ai-marked 0 of 1 \(95 % interval 0\.0 % to 79\.3 %\)\n/);
  assert.match(block, /\n {2}false alarm \(yes or probably on real rows that got an answer\): 1 of 3 \(95 % interval [^)]+\); real 1 of 2 \([^)]+\), hard-real 0 of 0, x-real 0 of 1 \([^)]+\)\n/);
  assert.match(block, /\n {2}Not counted: 1 pictures not asked in English yet, 1 pictures that could not be loaded\.\n/);
  assert.match(block, /\nWORDING: keep \(only 4 AI rows were measured, at least 100 are needed; only 3 real rows have an answer, at least 100 are needed; only 1 real rows as a platform serves them \(group x-real\) have an answer, at least 30 are needed; the catch rate's 95 % interval starts at 15\.0 %, it must start at 50\.0 % or higher; the false-alarm rate's 95 % interval reaches 79\.2 %, it must stay at 5\.0 % or lower\)$/);
  // every "k of n" in the outcome lines carries its interval (an empty group has none to carry)
  for (const line of block.split("\n").filter((l) => / of \d+/.test(l) && !l.includes("stand-in") && !l.startsWith("WORDING"))) for (const m of line.matchAll(/(\d+) of (\d+)( \(95 % interval)?/g)) assert.ok(m[3] || m[2] === "0", `${m[0]} in: ${line}`);
  // the picture report around it is unchanged: the stop rule still ends it
  assert.deepEqual(text.slice(-3).map((l) => l.split(".")[0]), ["DECISION: off", "News sites: the estimate badge stays off whatever this result is (the ui enforces it)", "MARKS: behind-switch"]);

  // German lines with other outcomes are never mixed into the English block, and the other way round
  const german = [...answers, H("hand", "a3", feed(0.8), 1_000, "de"), H("confirm", "a3", strict("signs"), 1_000, "de")];
  assert.deepEqual(score(german, rows).hand!.groups.find((g) => g.group === "ai")!.tally.probably.x, 1);
  const de = score(german, rows, [], { lang: "de" }).hand!;
  assert.deepEqual([de.lang, de.groups.find((g) => g.group === "ai")!.tally.n, de.groups.find((g) => g.group === "ai")!.tally.probably.x, de.notAsked], ["de", 1, 1, 9]);
  assert.deepEqual(de.otherLangs, [{ lang: "en", answers: 18 }]);
  assert.deepEqual(score(german, rows).hand!.otherLangs, [{ lang: "de", answers: 2 }]);
  // no line of run H in the file: no block
  assert.equal(score(answers.filter((a) => a.run !== "H"), rows).hand, undefined);
});

test("score, run H: 100 AI rows with 60 caught and 100 real rows (30 of them x-real) without a false alarm pass the gate: WORDING: may change", () => {
  const rows = [...rowsOf("a", 100, "ai"), ...rowsOf("r", 70, "real"), ...rowsOf("x", 30, "x-real")];
  const answers = rows.flatMap((r, i): Answer[] => {
    const caught = r.expected === "ai" && i < 60;
    return [
      { run: "H", look: "hand", id: r.id, lang: "en", model: "m", ms: 1_000, raw: feed(caught ? 0.8 : 0.1) },
      { run: "H", look: "confirm", id: r.id, lang: "en", model: "m", ms: 1_000, raw: strict("no_signs") },
    ];
  });
  const h = score(answers, rows).hand!;
  assert.deepEqual(h.gate, { verdict: "may-change", reasons: [], counts: { ai: 100, caught: 60, real: 100, falseAlarms: 0, platformReal: 30 } });
  assert.ok(render(score(answers, rows)).includes("WORDING: may change (the owner decides)"));
  // one more false alarm and the gate keeps the words
  const one = [...answers.filter((a) => !(a.id === "x0" && a.look === "confirm")), { run: "H", look: "confirm", id: "x0", lang: "en", model: "m", ms: 1_000, raw: strict("signs") } as Answer];
  assert.equal(score(one, rows).hand!.gate.verdict, "keep");
  assert.deepEqual([p90([5, 1, 4, 2, 3, 6, 7, 8, 9, 10]), p90([]), p90([3])], [9, undefined, 3]);
});

test("clipV1 and clipV2: the strongest frame against two frames for probably and a mark both looks read for yes", () => {
  const f = (outcome: CheckOutcome, agreedMark = false) => ({ outcome, agreedMark });
  const both = (frames: ReturnType<typeof f>[]) => [clipV1(frames), clipV2(frames)];
  assert.deepEqual(both([f("probably"), f("cannot_tell"), f("cannot_tell"), f("cannot_tell")]), ["probably", "cannot_tell"], "one frame is not enough for V2");
  assert.deepEqual(both([f("probably"), f("cannot_tell"), f("probably"), f("no_answer")]), ["probably", "probably"]);
  assert.deepEqual(both([f("cannot_tell"), f("yes", true), f("cannot_tell"), f("cannot_tell")]), ["yes", "yes"], "a mark both looks read");
  assert.deepEqual(both([f("probably"), f("cannot_tell")]), ["probably", "cannot_tell"], "a mark ONE look read is only probably, in one frame");
  assert.deepEqual(both([f("no_answer"), f("cannot_tell")]), ["cannot_tell", "cannot_tell"]);
  assert.deepEqual(both([f("no_answer"), f("no_answer")]), ["no_answer", "no_answer"]);
  assert.deepEqual(both([]), ["no_answer", "no_answer"]);
});

test("score, run V: per clip V1 and V2 side by side with intervals, caught and false alarm; frames that could not be loaded are counted; clips not asked are left out", () => {
  const clips = [clip("v1", "ai-video"), clip("v2", "ai-video"), clip("v3", "ai-video"), clip("v4", "real-video"), clip("v5", "real-video"), clip("v6", "ai-video")];
  const V = (id: string, frame: number, hand?: string, confirm?: string, error = "vision 500"): Answer[] => [
    hand === undefined ? { run: "V", look: "hand", id, frame, lang: "en", model: "m", error } : { run: "V", look: "hand", id, frame, lang: "en", model: "m", ms: 1_000 + frame, raw: hand },
    confirm === undefined ? { run: "V", look: "confirm", id, frame, lang: "en", model: "m", error } : { run: "V", look: "confirm", id, frame, lang: "en", model: "m", ms: 2_000 + frame, raw: confirm },
  ];
  const nothing = [feed(0.1), strict("no_signs")] as const;
  const flaw = [feed(0.8), strict("no_signs")] as const; // probably
  const mark = [feed(0.1, "photo", "Sora"), strict("no_signs", "photo", "Sora")] as const; // yes: both looks read the mark
  const answers: Answer[] = [
    ...V("v1", 0, ...flaw), ...V("v1", 1, ...nothing), ...V("v1", 2, ...nothing), ...V("v1", 3, undefined, undefined, "picture 404"),
    ...V("v2", 0, ...flaw), ...V("v2", 1, ...nothing), ...V("v2", 2, ...flaw), ...V("v2", 3, ...nothing),
    ...V("v3", 0, ...nothing), ...V("v3", 1, ...mark), ...V("v3", 2, ...nothing), ...V("v3", 3, ...nothing),
    ...V("v4", 0, ...flaw), ...V("v4", 1, ...nothing), ...V("v4", 2, ...nothing), ...V("v4", 3), // the last frame: no look answered
    ...[0, 1, 2, 3].flatMap((i) => V("v5", i, undefined, undefined, "picture not loaded: fetch failed")),
  ];
  const report = score(answers, clips);
  const c = report.clips!;
  assert.equal(report.pictureRows, 0);
  assert.equal(report.hand, undefined);
  assert.deepEqual(c.frames, { total: 20, asked: 20, notLoaded: 5, noAnswer: 1 });
  assert.deepEqual([c.notAsked, c.notLoaded], [1, 1]);
  const rule = (name: "V1" | "V2") => {
    const r = c.rules.find((x) => x.rule === name)!;
    return { ...Object.fromEntries(r.groups.map((g) => [g.group, [g.tally.n, g.tally.yes.x, g.tally.probably.x, g.tally.cannotTell.x, g.tally.noAnswer.x]])), caught: `${r.caught.x}/${r.caught.n}`, falseAlarm: `${r.falseAlarm.x}/${r.falseAlarm.n}` };
  };
  assert.deepEqual(rule("V1"), { "ai-video": [3, 1, 2, 0, 0], "real-video": [1, 0, 1, 0, 0], caught: "3/3", falseAlarm: "1/1" });
  assert.deepEqual(rule("V2"), { "ai-video": [3, 1, 1, 1, 0], "real-video": [1, 0, 0, 1, 0], caught: "2/3", falseAlarm: "0/1" });
  assert.deepEqual(c.looks.map((l) => [l.look, l.answered, l.failed]), [["hand", 14, 6], ["confirm", 14, 6]]);

  // the report of a set of clips: the run V block only, no picture blocks, no stop rule
  const text = render(report);
  assert.equal(text.some((l) => /^(DECISION|MARKS|Pipeline|Run A)/.test(l)), false);
  const all = text.join("\n");
  assert.match(all, /\nRun V: video clips by their still frames \(on every frame the looks hand \+ confirm as in run H, English\)\n {2}frames of the clips asked: 20 of 20 asked, 5 could not be loaded, 1 got no answer from any look\n/);
  assert.match(all, /\n {2}Rule V1 \(a clip takes its strongest frame: yes > probably > cannot tell\)\n {4}ai-video \(3 clips\)\n {6}yes {10}1 of 3 \(95 % interval 6\.1 % to 79\.2 %\)\n/);
  assert.match(all, /\n {2}Rule V2 \(probably needs two frames with yes or probably; yes needs a generator's mark both looks read in one frame\)\n/);
  assert.match(all, /\n {4}caught \(yes or probably on AI clips; a clip without an answer counts as not caught\): 2 of 3 \(95 % interval 20\.8 % to 93\.9 %\)\n {4}false alarm \(yes or probably on real clips that got an answer\): 0 of 1 \(95 % interval 0\.0 % to 79\.3 %\)\n/);
  assert.match(all, /\n {2}Not counted: 1 clips not asked in English yet, 1 clips of which no frame could be loaded\.\n/);
  assert.match(all, /Commons thumbnails at fixed seconds are not frames grabbed from a playing video/);
});

test("main --runs V: the dry plan counts frames and clips; --yes loads every frame once, sends both looks per frame in parallel, stores the frame's index; a frame that cannot be loaded costs no request", async () => {
  const clips = [clip("c1", "ai-video"), clip("c2", "real-video", 3)];
  const w = workspace(clips);
  try {
    const missing = clips[1]!.frames![0]!;
    const net = checkNet(clips, (id, look, frame) => (id === "c1" && frame === 0 && look === "hand" ? feed(0.8) : look === "hand" ? feed(0.1) : strict("no_signs")), { missing: [missing] });
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "V"], w.deps(net.fetch)), 0);
    const plan = w.out.join("\n");
    assert.match(plan, /Plan: 2 rows \(2 of them clips with 7 frames, asked by run V only\), runs V\./);
    assert.match(plan, /\n {2}run V in English: 14 requests for 7 frames of 2 clips \(7 × 0\.0002 \$ hand, 7 × 0\.0003 \$ confirm\), about 0\.0035 \$ \(estimate\)\n/);
    assert.deepEqual([net.chats.length, net.downloads.length], [0, 0]);

    w.out.length = 0;
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "V", "--lang", "de", "--yes"], w.deps(net.fetch, () => KEYS)), 0);
    assert.equal(net.downloads.length, 7, "each frame once");
    assert.equal(w.waits.length, 6, "a pause before every new frame but the first");
    assert.ok(w.waits.every((ms) => ms > 0 && ms <= FRAME_PAUSE_MS));
    assert.equal(net.chats.length, 12, "the frame that could not be loaded costs no request");
    assert.equal(net.mostOpen(), 2);
    assert.deepEqual([...new Set(net.chats.map((c) => c.lang))], ["de"]);
    const stored = parseAnswers(readFileSync(w.answers, "utf8"));
    assert.equal(stored.length, 14);
    assert.deepEqual(stored.filter((a) => a.id === "c2" && a.frame === 0).map((a) => [a.look, a.error]), [["hand", "picture 404"], ["confirm", "picture 404"]]);
    assert.deepEqual(stored.filter((a) => a.id === "c1").map((a) => `${a.frame}:${a.look}:${a.lang}`), ["0:hand:de", "0:confirm:de", "1:hand:de", "1:confirm:de", "2:hand:de", "2:confirm:de", "3:hand:de", "3:confirm:de"]);
    const text = w.out.join("\n");
    assert.match(text, /12 requests sent, about 0\.0030 \$/);
    assert.match(text, /frames of the clips asked: 7 of 7 asked, 1 could not be loaded, 0 got no answer from any look/);
    assert.equal(w.out.some((l) => l.startsWith("DECISION")), false);
    // asked again: only the frame that could not be loaded
    const again = checkNet(clips, () => strict("no_signs"), { missing: [missing] });
    assert.equal(await main(["--set", w.set, "--answers", w.answers, "--runs", "V", "--lang", "de", "--yes"], w.deps(again.fetch, () => KEYS)), 0);
    assert.deepEqual([again.downloads.map((d) => d.url), again.chats.length], [[missing], 0]);
  } finally {
    w.remove();
  }
});

test("the offline report over the stored answers of 2026-12-09 is unchanged: the same lines as report-2026-12-09-with-P.txt, and no block of run H or V", () => {
  const rows = parseRows(readFileSync(new URL("../../eval/pictures/set-2026-12-09.jsonl", import.meta.url), "utf8"));
  // The paid run H appends its lines to the same file (next to the stand-in, runs A and C): the old blocks are pinned without them.
  const all = parseAnswers(readFileSync(new URL("../../eval/pictures/answers-2026-12-09.jsonl", import.meta.url), "utf8")).filter((a) => a.run !== "H" && a.run !== "V");
  const report = score(all, rows);
  assert.deepEqual([report.hand, report.clips, report.pictureRows], [undefined, undefined, 120]);
  const stored = readFileSync(new URL("../../eval/pictures/report-2026-12-09-with-P.txt", import.meta.url), "utf8").trimEnd().split("\n");
  // the file starts after the "Model:" line and the blank line that follows it
  assert.deepEqual(render(report).slice(2), stored);
});

test("run V: a 429 of the picture host is asked again after the wait it names (measured on upload.wikimedia.org: retry-after 10); after four waits the frame counts as not loaded", async () => {
  const clips = [clip("c1", "ai-video", 2)];
  const inner = checkNet(clips, looks(feed(0.1), strict("no_signs")));
  const [busyOnce, busyAlways] = clips[0]!.frames!;
  const asked: string[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === busyOnce || url === busyAlways) {
      asked.push(url);
      if (url === busyAlways || asked.filter((u) => u === url).length === 1) return new Response("Too many requests", { status: 429, headers: { "retry-after": url === busyAlways ? "300" : "10" } });
    }
    return inner.fetch(input, init);
  }) as typeof fetch;
  const waits: number[] = [];
  const lines: string[] = [];
  const done = await run(clips, { runs: ["V"], answersFile: "unused", maxUsd: 1 }, { fetch: fetcher, keys: { url: CHAT, key: SECRET, model: "test/model" }, now: () => 0, append: (_f, l) => void lines.push(l), sleep: async (ms) => void waits.push(ms) });
  assert.deepEqual(waits, [11_000, FRAME_PAUSE_MS, 61_000, 61_000, 61_000, 61_000], "the named wait and one second; 4 s before the next new frame; a wait over 60 s is cut to 60 s");
  assert.deepEqual([asked.filter((u) => u === busyOnce).length, asked.filter((u) => u === busyAlways).length], [2, 5]);
  assert.equal(done.sent, 2, "only the frame that came through was asked");
  const stored = lines.map((l) => JSON.parse(l) as Answer);
  assert.deepEqual(stored.map((a) => [a.frame, a.look, typeof a.raw, a.error]), [[0, "hand", "string", undefined], [0, "confirm", "string", undefined], [1, "hand", "undefined", "picture 429"], [1, "confirm", "undefined", "picture 429"]]);
});
