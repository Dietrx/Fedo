/**
 * "Fact-check a link" (link-check.ts): which input counts as a link, and the wait for the new tab's page script.
 * No chrome.*, no network, no clock: the wait is a fake.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeLink, untilStarted } from "./link-check";

test("normalizeLink: https and http pass, normalised", () => {
  assert.equal(normalizeLink("https://example.org/a?b=1#c"), "https://example.org/a?b=1#c");
  assert.equal(normalizeLink("http://example.org"), "http://example.org/");
  assert.equal(normalizeLink("HTTPS://Example.ORG/Path"), "https://example.org/Path");
});

test("normalizeLink: spaces around the link are trimmed", () => {
  assert.equal(normalizeLink("  https://example.org/news  \n"), "https://example.org/news");
});

test("normalizeLink: everything that is not a web address is refused", () => {
  for (const raw of ["javascript:alert(1)", "chrome://extensions", "chrome-extension://abc/popup.html", "file:///etc/hosts", "data:text/html,<p>x</p>", "about:blank", "ftp://example.org/x", "mailto:a@example.org"]) {
    assert.equal(normalizeLink(raw), undefined, raw);
  }
});

test("normalizeLink: plain text, an address without a scheme, and nothing", () => {
  assert.equal(normalizeLink("just some words"), undefined);
  assert.equal(normalizeLink("example.org/news"), undefined);
  assert.equal(normalizeLink("https://"), undefined);
  assert.equal(normalizeLink(""), undefined);
  assert.equal(normalizeLink("   "), undefined);
  assert.equal(normalizeLink(undefined as unknown as string), undefined);
});

/** a wait that records instead of sleeping */
function fakeWait() {
  const waited: number[] = [];
  return { waited, wait: async (ms: number) => void waited.push(ms) };
}

test("untilStarted: true on the third try, with two gaps in between", async () => {
  const { waited, wait } = fakeWait();
  let calls = 0;
  const started = await untilStarted(async () => ++calls === 3, { wait });
  assert.equal(started, true);
  assert.equal(calls, 3);
  assert.deepEqual(waited, [500, 500]);
});

test("untilStarted: true at once needs no wait", async () => {
  const { waited, wait } = fakeWait();
  assert.equal(await untilStarted(async () => true, { wait }), true);
  assert.deepEqual(waited, []);
});

test("untilStarted: false after all tries (20 by default, or as many as asked)", async () => {
  const a = fakeWait();
  let calls = 0;
  assert.equal(await untilStarted(async () => (calls++, false), { wait: a.wait }), false);
  assert.equal(calls, 20);
  assert.equal(a.waited.length, 19);

  const b = fakeWait();
  calls = 0;
  assert.equal(await untilStarted(async () => (calls++, false), { tries: 12, gapMs: 250, wait: b.wait }), false);
  assert.equal(calls, 12);
  assert.deepEqual(b.waited, Array(11).fill(250));
});

test("untilStarted: a rejecting tryStart counts as 'not yet' and never throws", async () => {
  const { wait } = fakeWait();
  let calls = 0;
  const flaky = async () => {
    if (++calls < 3) throw new Error("Could not establish connection. Receiving end does not exist.");
    return true;
  };
  assert.equal(await untilStarted(flaky, { wait }), true);
  assert.equal(calls, 3);

  calls = 0;
  const never = () => (calls++, Promise.reject(new Error("no content script")));
  assert.equal(await untilStarted(never, { tries: 4, wait }), false);
  assert.equal(calls, 4);
});
