import { test } from "node:test";
import assert from "node:assert/strict";
import { createDetector, isPublicHttpsUrl, setDetectorEnabled, takePictures } from "../detector";
import { blackHole, hang, installFetch, json } from "./fake-fetch";

const config = { mode: "jev" as const, detectorApiUser: "u", detectorApiSecret: "s" };
const FRAME = "data:image/jpeg;base64,/9j/AAAA";

test("no keys → no detector", () => {
  assert.equal(createDetector({ mode: "jev" }), undefined);
  assert.equal(createDetector({ mode: "jev", detectorApiUser: "u" }), undefined);
});

test("URL check: POST form fields (secret never in the URL), returns type.ai_generated, cached per URL", async () => {
  const f = installFetch(() => json({ status: "success", type: { ai_generated: 0.93 } }));
  try {
    const d = createDetector(config)!;
    assert.equal(await d.checkUrl("https://img.example/a.jpg?x=1"), 0.93);
    assert.equal(await d.checkUrl("https://img.example/a.jpg?x=1"), 0.93);
    assert.equal(f.calls.length, 1, "second call served from cache");
    assert.equal(f.calls[0]!.url, "https://api.sightengine.com/1.0/check.json", "no query string at all");
    assert.equal(f.calls[0]!.init.method, "POST");
    const form = f.calls[0]!.init.body as FormData;
    assert.equal(form.get("models"), "genai");
    assert.equal(form.get("url"), "https://img.example/a.jpg?x=1");
    assert.equal(form.get("api_user"), "u");
    assert.equal(form.get("api_secret"), "s");
  } finally {
    f.restore();
  }
});

test("only public https media URLs are sent: no credentials, localhost, IP literals, private or .local hosts", async () => {
  const f = installFetch(() => json({ status: "success", type: { ai_generated: 0.5 } }));
  try {
    const d = createDetector(config)!;
    const bad = [
      "blob:https://x.com/abc",
      "http://insecure.example/a.jpg",
      "https://user:pass@img.example/a.jpg",
      "https://localhost/a.jpg",
      "https://cdn.localhost/a.jpg",
      "https://127.0.0.1/a.jpg",
      "https://10.0.0.5/a.jpg",
      "https://192.168.1.10/a.jpg",
      "https://169.254.169.254/latest/meta-data",
      "https://0x7f000001/a.jpg",
      "https://2130706433/a.jpg",
      "https://[::1]/a.jpg",
      "https://printer.local/a.jpg",
      "https://intranet/a.jpg",
      "https://svc.internal/a.jpg",
      "not a url",
    ];
    for (const u of bad) {
      assert.equal(isPublicHttpsUrl(u), false, u);
      assert.equal(await d.checkUrl(u), undefined, u);
    }
    assert.equal(f.calls.length, 0);
    assert.equal(isPublicHttpsUrl("https://pbs.twimg.com/media/abc?format=jpg&name=small"), true);
  } finally {
    f.restore();
  }
});

test("frames: POST multipart with field `media`", async () => {
  const f = installFetch(() => json({ status: "success", type: { ai_generated: 0.12 } }));
  try {
    const d = createDetector(config)!;
    assert.equal(await d.checkData(FRAME), 0.12);
    const body = f.calls[0]!.init.body as FormData;
    assert.equal(f.calls[0]!.init.method, "POST");
    assert.ok(body instanceof FormData);
    assert.ok(body.get("media") instanceof Blob);
    assert.equal(body.get("models"), "genai");
    assert.equal(await d.checkData("data:text/plain;base64,aGk="), undefined, "not an image → not sent");
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
  }
});

test("failures never throw: API failure status, HTTP error, network error, odd JSON → undefined, and are not cached", async () => {
  const answers = [
    () => json({ status: "failure", error: { message: "quota" } }),
    () => json({ status: "failure" }, 403),
    () => Promise.reject(new TypeError("fetch failed")),
    () => json({ status: "success", type: {} }),
    () => new Response("<html>"),
  ];
  for (const a of answers) {
    const f = installFetch(a);
    try {
      const d = createDetector(config)!;
      assert.equal(await d.checkUrl("https://img.example/b.jpg"), undefined);
      await d.checkUrl("https://img.example/b.jpg");
      assert.equal(f.calls.length, 2, "a failure is retried next time");
    } finally {
      f.restore();
    }
  }
});

test("timeout: resolves undefined in time, with or without a fetch that honours the signal", async () => {
  for (const handler of [(_: string, init: RequestInit) => hang(init), () => blackHole()]) {
    const f = installFetch(handler);
    try {
      const t0 = Date.now();
      assert.equal(await createDetector(config, { timeoutMs: 100 })!.checkUrl("https://img.example/slow.jpg"), undefined);
      assert.ok(Date.now() - t0 < 500);
    } finally {
      f.restore();
    }
  }
});

test("logs carry only sanitized codes: never the URL, the secret or provider messages", async () => {
  const logged: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
  const f = installFetch(() => json({ status: "failure", error: { type: "usage_limit", code: 32, message: "limit for https://img.example/secret.jpg api_secret=s" } }, 429));
  try {
    await createDetector({ ...config, detectorApiSecret: "TOPSECRET" })!.checkUrl("https://img.example/secret.jpg");
  } finally {
    f.restore();
    console.warn = warn;
  }
  assert.equal(logged.length, 1);
  assert.match(logged[0]!, /HTTP 429 usage_limit 32/);
  assert.doesNotMatch(logged[0]!, /img\.example|TOPSECRET|api_secret/);
});

test("setDetectorEnabled(false) turns every call into a no-op (URL and frames)", async () => {
  const f = installFetch(() => json({ status: "success", type: { ai_generated: 0.9 } }));
  try {
    const d = createDetector(config)!;
    setDetectorEnabled(false);
    assert.equal(await d.checkUrl("https://img.example/off.jpg"), undefined);
    assert.equal(await d.checkData(FRAME), undefined);
    assert.equal(f.calls.length, 0);
    setDetectorEnabled(true);
    assert.equal(await d.checkUrl("https://img.example/off.jpg"), 0.9);
  } finally {
    setDetectorEnabled(true);
    f.restore();
  }
});

// ── Contra round 2: the picture budget ─────────────────────────────────────────────────────────────────────────

test("round 2, picture budget: a refusal sends nothing and is 'no answer'; a later yes asks the detector", async () => {
  const taken: number[] = [];
  let allow = false;
  const f = installFetch(() => json({ status: "success", type: { ai_generated: 0.8 } }));
  try {
    const d = createDetector({ ...config, pictureBudget: { take: (n) => (taken.push(n), allow) } })!;
    assert.equal(await d.checkUrl("https://img.example/budget.jpg"), undefined);
    assert.equal(await d.checkData(FRAME), undefined);
    assert.equal(await d.checkUrl(FRAME), undefined, "a data: address goes through the same gate, once");
    assert.equal(f.calls.length, 0);
    assert.deepEqual(taken, [1, 1, 1]);
    allow = true; // the refusal was not stored
    assert.equal(await d.checkUrl("https://img.example/budget.jpg"), 0.8);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
  }
});

test("round 2, picture budget: one take per request, after the cache lookup; nothing for a call that is not made", async () => {
  const taken: number[] = [];
  const f = installFetch(() => json({ status: "success", type: { ai_generated: 0.4 } }));
  try {
    const d = createDetector({ ...config, pictureBudget: { take: (n) => (taken.push(n), true) } })!;
    await d.checkUrl("https://img.example/count.jpg");
    await d.checkUrl("https://img.example/count.jpg");
    assert.deepEqual(taken, [1], "the second call is a cache hit");
    await d.checkData(FRAME);
    await d.checkData(FRAME);
    assert.deepEqual(taken, [1, 1, 1], "frames are not cached → one take each");
    // not sent → not counted
    await d.checkUrl("http://insecure.example/a.jpg");
    await d.checkUrl("https://localhost/a.jpg");
    await d.checkData("data:text/plain;base64,AAAA");
    setDetectorEnabled(false);
    try {
      await d.checkUrl("https://img.example/off.jpg");
      await d.checkData(FRAME);
    } finally {
      setDetectorEnabled(true);
    }
    assert.deepEqual(taken, [1, 1, 1]);
    assert.equal(f.calls.length, 3);
  } finally {
    f.restore();
  }
});

test("round 2, picture budget: none in the config → as before; one that throws counts as no", async () => {
  const f = installFetch(() => json({ status: "success", type: { ai_generated: 0.6 } }));
  try {
    assert.equal(await createDetector(config)!.checkUrl("https://img.example/nobudget.jpg"), 0.6);
    assert.equal(takePictures(undefined, 3, "test"), true);
    const broken = createDetector({ ...config, pictureBudget: { take: () => { throw new Error("storage gone"); } } })!;
    assert.equal(await broken.checkUrl("https://img.example/broken.jpg"), undefined);
    assert.equal(f.calls.length, 1);
  } finally {
    f.restore();
  }
});

test("round 2, picture budget: one debug line per refusal kind, at most once a minute, with the path and nothing else", () => {
  const lines: string[] = [];
  const original = console.debug;
  console.debug = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    const no = { take: () => false };
    for (let i = 0; i < 5; i++) takePictures(no, 1, "test-path-a");
    takePictures(no, 2, "test-path-b");
    assert.deepEqual(lines, ["[fedo:ai] picture budget: not sent (test-path-a)", "[fedo:ai] picture budget: not sent (test-path-b)"]);
  } finally {
    console.debug = original;
  }
});
