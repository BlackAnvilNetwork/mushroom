import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as newsletter from "../assets/js/kit-newsletter.js";

const {
  KIT_NEWSLETTER_CONFIG: config,
  validateEmail,
  buildKitFormData,
  subscribeToKit,
  isNewsletterSubscribed,
  initKitNewsletter,
} = newsletter;

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => [...map.entries()],
  };
}

let storage;
beforeEach(() => {
  storage = memoryStorage();
  globalThis.localStorage = storage;
});

function mockFetch(payload, status = 200) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  fn.calls = calls;
  return fn;
}

const options = (fetch, extra = {}) => ({ fetch, navigator: { onLine: true }, ...extra });

test("Kit configuration contains only the public Newsletter site form details", () => {
  assert.equal(config.formName, "Newsletter site");
  assert.equal(config.formId, "10397489");
  assert.equal(config.uid, "81390f53d5");
  assert.equal(config.endpoint, "https://app.kit.com/forms/10397489/subscriptions");
  assert.equal(config.hostedUrl, "https://mushroom-4.kit.com/81390f53d5");
  assert.ok(Object.isFrozen(config));
  for (const name of ["KIT_NEWSLETTER_CONFIG", "validateEmail", "buildKitFormData", "subscribeToKit", "initKitNewsletter", "openNewsletterModal", "closeNewsletterModal", "isNewsletterSubscribed"]) {
    assert.ok(name in newsletter, name);
  }
  const source = read("assets/js/kit-newsletter.js");
  assert.doesNotMatch(source, /api_key|api_secret|X-Kit-Api-Key|Authorization/i);
  assert.equal(initKitNewsletter(), null, "importing and initializing without a DOM is safe");
});

test("site wiring defers the subscribe entry point to future UI", () => {
  const html = read("index.html");
  const app = read("assets/js/app.js");
  const css = read("assets/css/kit-newsletter.css");
  assert.match(html, /<link rel="stylesheet" href="\.\/assets\/css\/kit-newsletter\.css">/);
  assert.doesNotMatch(html, /data-newsletter-trigger/);
  assert.match(app, /import \{ initKitNewsletter \} from "\.\/kit-newsletter\.js";/);
  assert.match(app, /async function boot\(\) \{\s*bindShell\(\);\s*initKitNewsletter\(\);/);
  assert.match(css, /var\(--panel\)/);
  assert.match(css, /var\(--text\)/);
});

test("validates common email addresses and rejects malformed input", () => {
  for (const email of ["reader@example.com", "  reader+news@example.co.uk  ", "o'brien@example.org", "a@example.xn--p1ai"]) {
    assert.equal(validateEmail(email), true, email);
  }
  for (const email of ["", " ", "reader", "reader@", "@example.com", "a@@example.com", "a b@example.com", "a@example", ".a@example.com", "a..b@example.com", "a.@example.com", "a@-example.com", "a@example-.com", "a@example..com", "<script>@example.com", null, undefined, 42, "a".repeat(65) + "@example.com", "a@" + "b".repeat(250) + ".com"]) {
    assert.equal(validateEmail(email), false, String(email));
  }
});

test("builds Kit FormData with a trimmed email and optional first name", () => {
  const basic = buildKitFormData(" reader@example.com ");
  assert.ok(basic instanceof FormData);
  assert.deepEqual([...basic.entries()], [["email_address", "reader@example.com"]]);
  assert.deepEqual([...buildKitFormData({ email: "reader@example.com", firstName: "  Ada " }).entries()], [
    ["email_address", "reader@example.com"],
    ["fields[first_name]", "Ada"],
  ]);
  assert.equal(buildKitFormData({ email: "reader@example.com", firstName: "   " }).has("fields[first_name]"), false);
  assert.throws(() => buildKitFormData({ email: "invalid" }), TypeError);
});

test("invalid email and honeypot submissions never contact Kit", async () => {
  const fetch = mockFetch({ status: "success" });
  const invalid = await subscribeToKit({ email: "bad" }, options(fetch));
  assert.equal(invalid.status, "invalid");
  const spam = await subscribeToKit({ email: "bot@example.com", honeypot: "spam.example" }, options(fetch));
  assert.equal(spam.status, "spam");
  assert.equal(fetch.calls.length, 0);
  assert.equal(isNewsletterSubscribed(), false);
});

test("successful subscription posts to Kit and stores only a confirmation flag", async () => {
  const fetch = mockFetch({ status: "success" });
  assert.equal(isNewsletterSubscribed(), false);
  const result = await subscribeToKit({ email: " reader@example.com ", firstName: "Ada" }, options(fetch));
  assert.equal(result.ok, true);
  assert.equal(result.status, "success");
  assert.equal(fetch.calls.length, 1);
  const { url, init } = fetch.calls[0];
  assert.equal(url, config.endpoint);
  assert.equal(init.method, "POST");
  assert.equal(init.mode, "cors");
  assert.equal(init.credentials, "omit");
  assert.deepEqual(init.headers, { Accept: "application/json" });
  assert.equal(init.body.get("email_address"), "reader@example.com");
  assert.equal(init.body.get("fields[first_name]"), "Ada");
  assert.equal(isNewsletterSubscribed(), true);
  const stored = JSON.stringify(storage.dump());
  assert.match(stored, /pending_confirmation/);
  assert.doesNotMatch(stored, /reader@example.com|Ada/);
  storage.removeItem(config.storageKey);
  assert.equal(isNewsletterSubscribed(), false);
});

test("Kit validation errors are returned without marking the visitor subscribed", async () => {
  for (const status of [200, 422]) {
    const fetch = mockFetch({ status: "failed", errors: { fields: ["email_address"], messages: ["Email address is invalid"] } }, status);
    const result = await subscribeToKit("reader@example.com", options(fetch));
    assert.equal(result.ok, false);
    assert.equal(result.status, "error");
    assert.equal(result.message, "Email address is invalid");
  }
  const limited = await subscribeToKit("reader@example.com", options(mockFetch({}, 429)));
  assert.match(limited.message, /Too many/);
  assert.equal(isNewsletterSubscribed(), false);
});

test("server errors and unreadable responses do not report success", async () => {
  for (const [payload, status] of [["<html>Bad gateway</html>", 502], ["<html>Unexpected</html>", 200], [{ status: "success" }, 500]]) {
    const result = await subscribeToKit("reader@example.com", options(mockFetch(payload, status)));
    assert.equal(result.ok, false);
    assert.equal(result.status, "unavailable");
    assert.equal(result.fallbackUrl, config.hostedUrl);
  }
  assert.equal(isNewsletterSubscribed(), false);
});

test("CORS or network failures offer the hosted form without resending", async () => {
  let calls = 0;
  const fetch = async () => { calls++; throw new TypeError("Failed to fetch"); };
  const result = await subscribeToKit("reader@example.com", options(fetch));
  assert.equal(result.ok, false);
  assert.equal(result.status, "network_error");
  assert.equal(result.fallbackUrl, config.hostedUrl);
  assert.equal(calls, 1);
  assert.equal(isNewsletterSubscribed(), false);

  const retry = await subscribeToKit("reader@example.com", options(mockFetch({ status: "success" })));
  assert.equal(retry.ok, true);
});

test("offline visitors get a fallback without sending a request", async () => {
  const fetch = mockFetch({ status: "success" });
  const result = await subscribeToKit("reader@example.com", options(fetch, { navigator: { onLine: false } }));
  assert.equal(result.status, "offline");
  assert.equal(result.fallbackUrl, config.hostedUrl);
  assert.equal(fetch.calls.length, 0);
});

test("timed out requests abort and allow a retry", async () => {
  let signal;
  const fetch = (_url, init) => {
    signal = init.signal;
    return new Promise(() => {});
  };
  const result = await subscribeToKit("reader@example.com", options(fetch, { timeoutMs: 10 }));
  assert.equal(result.status, "timeout");
  assert.equal(signal.aborted, true);
  assert.equal(isNewsletterSubscribed(), false);
});

test("duplicate concurrent submissions share one request", async () => {
  let release;
  let calls = 0;
  const fetch = async () => {
    calls++;
    await new Promise((resolve) => { release = resolve; });
    return new Response(JSON.stringify({ status: "success" }), { status: 200 });
  };
  const first = subscribeToKit("reader@example.com", options(fetch));
  const second = subscribeToKit("READER@example.com", options(fetch));
  release();
  const results = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.ok(results.every((result) => result.ok));
});

test("additional Kit verification only links to Kit-owned HTTPS pages", async () => {
  const good = await subscribeToKit("reader@example.com", options(mockFetch({ status: "quarantined", url: "https://app.kit.com/verify" })));
  assert.equal(good.status, "verification_required");
  assert.equal(good.fallbackUrl, "https://app.kit.com/verify");
  const bad = await subscribeToKit("reader@example.com", options(mockFetch({ status: "quarantined", url: "javascript:alert(1)" })));
  assert.equal(bad.fallbackUrl, config.hostedUrl);
  assert.equal(isNewsletterSubscribed(), false);
});

test("persisted localStorage state survives reading and blocked storage does not break signup", async () => {
  storage.setItem(config.storageKey, JSON.stringify({ status: "pending_confirmation" }));
  assert.equal(isNewsletterSubscribed(), true);

  const blocked = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };
  globalThis.localStorage = blocked;
  assert.equal(isNewsletterSubscribed(), false);
  const result = await subscribeToKit("reader@example.com", options(mockFetch({ status: "success" })));
  assert.equal(result.ok, true);
  assert.equal(isNewsletterSubscribed(), true);
});
