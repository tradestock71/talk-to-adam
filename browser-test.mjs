// Browser checks for house-scoped chats. Network to the desk, ntfy, and MQTT is stubbed
// inside the page and aborted if it escapes, so this never creates a live tracker chat.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const playwrightMod = await import(process.env.PLAYWRIGHT_CORE || "playwright-core").catch(() =>
  import("/tmp/pwtest/node_modules/playwright-core/index.js")
);
const chromium = playwrightMod.chromium || (playwrightMod.default && playwrightMod.default.chromium);

const root = path.dirname(fileURLToPath(import.meta.url));
const HOUSE_A = "https://example.com/properties/casa-sol";
const HOUSE_B = "https://example.com/properties/casa-mar";
const OLD_ID = "live.ada-example.k7abc";
const MARKER = "MARKER_OLD_POOL";
const artifacts = process.env.ARTIFACTS || "/opt/cursor/artifacts";

const savedThread = {
  id: OLD_ID,
  name: "Ada Example",
  phone: "600000000",
  email: "ada@example.com",
  teaser: "casa sol",
  meta: "casa sol",
  house: HOUSE_A,
  place: "",
  takenOver: false,
  started: 1700000000000,
  consent: true,
  messages: [
    { who: "them", text: "Ada Example" },
    { who: "me", text: "Hello from the saved chat." },
    { who: "them", text: MARKER },
  ],
};

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".jpg") || file.endsWith(".jpeg")) return "image/jpeg";
  if (file.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root + path.sep) && file !== root || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": contentType(file), "cache-control": "no-store" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function installHarness(context, opts) {
  return context.addInitScript(({ thread, reload }) => {
    window.__posts = [];
    window.__leaks = [];
    const savedId = thread.id;
    const origFetch = window.fetch;
    window.fetch = function (input, init) {
      const href = String(input && input.url ? input.url : input);
      const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
      if (/dealtracker|ntfy|emqx|unpkg|mshots|microlink|googleapis|gstatic|wordpress/i.test(href)) {
        const body = init && init.body ? String(init.body) : "";
        if (method === "POST") window.__posts.push({ url: href, body: body });
        if (/\/api\/desk\/public/.test(href) && method === "POST") {
          let postedId = "";
          try { postedId = JSON.parse(body).thread.id; } catch (e) {}
          if (postedId && postedId !== savedId) {
            return Promise.resolve(new Response(JSON.stringify({
              key: "old-key",
              thread: {
                id: savedId,
                email: "ada@example.com",
                name: "Ada Example",
                messages: [{ who: "them", text: "MARKER_OLD_POOL" }, { who: "me", text: "old reply" }],
              },
            }), { status: 200, headers: { "content-type": "application/json" } }));
          }
        }
        return Promise.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
      }
      return origFetch.apply(this, arguments);
    };
    window.EventSource = function () {
      return { close() {}, addEventListener() {}, removeEventListener() {}, readyState: 2 };
    };
    window.WebSocket = function () {
      return { close() {}, send() {}, addEventListener() {}, removeEventListener() {}, readyState: 3 };
    };
    const append = Element.prototype.appendChild;
    Element.prototype.appendChild = function (node) {
      if (node && node.tagName === "SCRIPT" && /unpkg|mqtt/i.test(node.src || "")) {
        setTimeout(function () { if (node.onerror) node.onerror(new Event("error")); }, 0);
        return node;
      }
      return append.call(this, node);
    };
    if (reload) {
      const orig = performance.getEntriesByType.bind(performance);
      performance.getEntriesByType = function (type) {
        if (type === "navigation") return [{ type: "reload" }];
        return orig(type);
      };
    }
    try {
      if (!localStorage.getItem("ywa.customer.thread.v1")) {
        localStorage.setItem("ywa.customer.thread.v1", JSON.stringify(thread));
        localStorage.setItem("ywa.adam.deskkeys.v1", JSON.stringify({ [thread.id]: "desk-test-key" }));
      }
    } catch (e) {}
  }, { thread: opts.thread, reload: !!opts.reload });
}

async function guard(page, baseHost) {
  const leaks = [];
  page.on("request", (req) => {
    if (/dealtracker|ntfy\.sh|ntfy\.envs|emqx|unpkg\.com\/mqtt/i.test(req.url())) leaks.push(req.url());
  });
  await page.route("**/*", (route) => {
    let host = "";
    try { host = new URL(route.request().url()).host; } catch (e) {}
    if (host === baseHost) return route.continue();
    return route.abort();
  });
  page.__leaks = leaks;
}

function threadFrom(post) {
  try {
    const body = JSON.parse(post.body);
    return body.thread || null;
  } catch (e) {
    return null;
  }
}

async function posts(page) {
  return page.evaluate(() => window.__posts || []);
}

async function open(browser, base, baseHost, opts) {
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  await installHarness(context, opts);
  const page = await context.newPage();
  await guard(page, baseHost);
  return { context, page };
}

async function shot(page, name) {
  fs.mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, name), fullPage: false });
}

async function main() {
  fs.mkdirSync(artifacts, { recursive: true });
  const external = (process.env.CHAT_BASE || "").replace(/\/$/, "");
  const server = external ? null : await startServer();
  const base = external || ("http://127.0.0.1:" + server.address().port);
  const baseHost = new URL(base).host;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/local/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const url = (query) => base + "/" + query;
  try {
    // 1. Saved house A, open house B: fresh choice, no old messages, no desk post.
    {
      const { context, page } = await open(browser, base, baseHost, { thread: savedThread });
      await page.goto(url("?house=" + encodeURIComponent(HOUSE_B)), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "choice");
      await page.waitForTimeout(400);
      const view = await page.evaluate((marker) => ({
        formHidden: document.getElementById("form").classList.contains("hidden"),
        chatHidden: document.getElementById("chat").classList.contains("hidden"),
        log: document.getElementById("log").textContent,
        start: document.getElementById("start").textContent,
        cont: document.getElementById("continue-chat").textContent,
        contHidden: document.getElementById("continue-chat").classList.contains("hidden"),
        body: document.body.innerText,
        stored: JSON.parse(localStorage.getItem("ywa.customer.thread.v1")),
        posts: window.__posts || [],
        marker: marker,
      }), MARKER);
      assert(!view.formHidden, "house B should show the form");
      assert(view.chatHidden, "house B should not open the old chat");
      assert(!view.log.includes(MARKER), "old messages should not be in the log");
      assert(!view.body.includes(MARKER), "old messages should not be visible");
      assert.equal(view.start, "Start a new chat about casa mar");
      assert.equal(view.cont, "Continue your previous chat about casa sol");
      assert(!view.contHidden, "continue choice should be visible");
      assert.equal(view.posts.length, 0, "opening a different house must not post the old thread");
      assert.equal(view.stored.id, OLD_ID);
      assert.equal(view.stored.house, HOUSE_A);
      assert(page.__leaks.length === 0, "live network leak: " + page.__leaks.join(" "));
      await shot(page, "01-house-b-choice.png");

      // Continue keeps the old conversation and does not retag it with house B.
      await page.click("#continue-chat");
      await page.waitForFunction(() => document.body.dataset.entry === "resume");
      await page.waitForFunction(() => (window.__posts || []).some((p) => p.url.includes("/api/desk/public")));
      const continued = await page.evaluate((marker) => ({
        log: document.getElementById("log").innerText,
        id: document.body.dataset.threadId,
        posts: window.__posts || [],
        marker: marker,
      }), MARKER);
      assert(continued.log.includes(MARKER), "continue should show the previous chat");
      assert.equal(continued.id, OLD_ID);
      const desk = continued.posts.map(threadFrom).filter(Boolean);
      assert(desk.some((t) => t.id === OLD_ID && t.house === HOUSE_A && JSON.stringify(t.messages).includes(MARKER)), "continue should sync the original house");
      assert(!desk.some((t) => t.house === HOUSE_B), "continue must not post house B onto the old thread");
      assert(page.__leaks.length === 0, "live network leak after continue");
      await shot(page, "07-continue-old-chat.png");
      await context.close();
    }

    // 2. Same house resumes, reload resumes, Start new chat mints a new id and drops the old desk key.
    {
      const { context, page } = await open(browser, base, baseHost, { thread: savedThread });
      await page.goto(url("?house=" + encodeURIComponent(HOUSE_A)), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "resume");
      await page.waitForFunction(() => (document.getElementById("log").innerText || "").includes("MARKER_OLD_POOL"));
      const resumed = await page.evaluate(() => ({
        id: document.body.dataset.threadId,
        newChat: document.getElementById("new-chat").textContent,
        posts: (window.__posts || []).map((p) => p.body),
      }));
      assert.equal(resumed.id, OLD_ID, "resume must keep the saved id");
      assert.equal(resumed.newChat, "Start new chat");
      assert(resumed.posts.every((body) => !body.includes(HOUSE_B)), "resume must not mention house B");
      assert(page.__leaks.length === 0, "live network leak on resume");
      await shot(page, "02-house-a-resume.png");

      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "resume");
      const reloaded = await page.locator("#log").innerText();
      assert(reloaded.includes(MARKER), "reloading the same house should resume the chat");
      assert.equal(await page.evaluate(() => document.body.dataset.threadId), OLD_ID);

      const freshVisible = await page.locator("#new-chat").isVisible();
      assert(freshVisible, "Start new chat should be visible on the chat screen");
      await page.click("#new-chat");
      await page.waitForFunction(() => document.body.dataset.entry === "choice" || document.body.dataset.entry === "form");
      const left = await page.evaluate((marker) => ({
        chatHidden: document.getElementById("chat").classList.contains("hidden"),
        formHidden: document.getElementById("form").classList.contains("hidden"),
        log: document.getElementById("log").textContent,
        body: document.body.innerText,
        marker: marker,
      }), MARKER);
      assert(left.chatHidden && !left.formHidden, "Start new chat should return to the form");
      assert(!left.log.includes(MARKER) && !left.body.includes(MARKER), "the old transcript should leave the screen");
      await shot(page, "03-start-new-chat.png");

      const before = await page.evaluate(() => (window.__posts || []).length);
      await page.fill("#n", "Ada Example");
      await page.fill("#t", "600000000");
      await page.fill("#m", "ada@example.com");
      await page.check("#ok");
      await page.click("#start");
      await page.waitForFunction((n) => (window.__posts || []).slice(n).some((p) => p.url.includes("/api/desk/public")), before);
      await page.waitForTimeout(250);
      const started = await page.evaluate((n) => {
        const posts = (window.__posts || []).slice(n);
        const keys = JSON.parse(localStorage.getItem("ywa.adam.deskkeys.v1") || "{}");
        const stored = JSON.parse(localStorage.getItem("ywa.customer.thread.v1"));
        return {
          log: document.getElementById("log").innerText,
          entry: document.body.dataset.entry,
          id: document.body.dataset.threadId,
          posts: posts,
          keys: keys,
          stored: stored,
        };
      }, before);
      assert.equal(started.entry, "chat");
      assert(started.id && started.id !== OLD_ID, "a new chat needs a new id");
      assert(/^live\.ada-example-com\.[0-9a-z]+$/.test(started.id), "id should be makeId plus a base-36 stamp: " + started.id);
      assert(!started.log.includes(MARKER), "new chat must not show the old transcript");
      assert(started.log.includes("Ada Example"), "new chat should greet the visitor");
      assert.equal(started.stored.id, started.id);
      assert.equal(started.stored.house, HOUSE_A);
      assert(!JSON.stringify(started.stored.messages).includes(MARKER));
      assert.equal(started.keys[OLD_ID], "desk-test-key", "the old desk key stays with the old conversation");
      assert.ok(!started.keys[started.id], "the new thread must not keep the old desk key");
      const bodies = started.posts.map(threadFrom).filter(Boolean);
      assert(bodies.length > 0, "starting a chat should post the new thread");
      bodies.forEach((t) => {
        assert.equal(t.id, started.id);
        assert.equal(t.house, HOUSE_A);
        assert(!JSON.stringify(t.messages).includes(MARKER), "the post must not include old tracker messages");
      });
      const deskPosts = started.posts.filter((p) => p.url.includes("/api/desk/public"));
      assert(deskPosts.length > 0, "the new thread should be posted to the desk");
      deskPosts.forEach((p) => {
        const body = JSON.parse(p.body);
        assert.ok(!body.key, "a new thread must not send the old desk key");
      });
      assert(page.__leaks.length === 0, "live network leak after start");
      await shot(page, "04-new-chat-started.png");
      await context.close();
    }

    // 3. ?new=1 on a different property is honoured even when the navigation looks like a reload.
    {
      const { context, page } = await open(browser, base, baseHost, { thread: savedThread, reload: true });
      await page.goto(url("?house=" + encodeURIComponent(HOUSE_B) + "&new=1"), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "choice");
      const view = await page.evaluate((marker) => ({
        chatHidden: document.getElementById("chat").classList.contains("hidden"),
        body: document.body.innerText,
        posts: (window.__posts || []).length,
        marker: marker,
      }), MARKER);
      assert(view.chatHidden, "?new=1 on another house must not reopen the old chat");
      assert(!view.body.includes(MARKER));
      assert.equal(view.posts, 0);
      assert(page.__leaks.length === 0, "live network leak on new=1");
      await context.close();
    }

    // 4. ?new=1 on the same property opens a fresh form, and a real reload of that URL resumes.
    {
      const { context, page } = await open(browser, base, baseHost, { thread: savedThread });
      await page.goto(url("?house=" + encodeURIComponent(HOUSE_A) + "&new=1"), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "form");
      const first = await page.evaluate((marker) => ({
        chatHidden: document.getElementById("chat").classList.contains("hidden"),
        body: document.body.innerText,
        storedId: JSON.parse(localStorage.getItem("ywa.customer.thread.v1")).id,
        posts: (window.__posts || []).length,
        marker: marker,
      }), MARKER);
      assert(first.chatHidden, "?new=1 should not auto-open the chat");
      assert(!first.body.includes(MARKER));
      assert.equal(first.posts, 0);
      assert.equal(first.storedId, OLD_ID, "?new=1 should leave the saved thread in place for a later reload");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "resume");
      const again = await page.locator("#log").innerText();
      assert(again.includes(MARKER), "a reload of the same property should ignore ?new=1 and resume");
      assert(page.__leaks.length === 0, "live network leak on new=1 reload");
      await context.close();
    }

    // 5. A reused tab (pageshow / visibility) with a new query re-evaluates and does not retag.
    {
      const { context, page } = await open(browser, base, baseHost, { thread: savedThread });
      await page.goto(url("?house=" + encodeURIComponent(HOUSE_A)), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "resume");
      await page.waitForFunction(() => (window.__posts || []).length > 0);
      const before = await page.evaluate(() => (window.__posts || []).length);
      await page.evaluate((houseB) => {
        history.pushState({}, "", "/?house=" + encodeURIComponent(houseB));
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      }, HOUSE_B);
      await page.waitForFunction(() => document.body.dataset.entry === "choice");
      const switched = await page.evaluate((n) => ({
        chatHidden: document.getElementById("chat").classList.contains("hidden"),
        log: document.getElementById("log").textContent,
        late: (window.__posts || []).slice(n),
        start: document.getElementById("start").textContent,
      }), before);
      assert(switched.chatHidden, "a reused tab with a new house should leave the old chat");
      assert(!switched.log.includes(MARKER));
      assert.equal(switched.start, "Start a new chat about casa mar");
      assert(!switched.late.some((p) => p.body.includes(HOUSE_B)), "a reused tab must not post the new house onto the old thread");
      await page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForTimeout(200);
      const afterVis = await page.evaluate((n) => (window.__posts || []).slice(n), before);
      assert(!afterVis.some((p) => p.body.includes(HOUSE_B)), "visibilitychange must not retag the old thread");
      assert(page.__leaks.length === 0, "live network leak on pageshow");
      await context.close();
    }

    // Desktop viewport: the choice and the new-chat control are on screen.
    {
      const { context, page } = await open(browser, base, baseHost, {
        thread: savedThread,
        viewport: { width: 1280, height: 800 },
      });
      await page.goto(url("?house=" + encodeURIComponent(HOUSE_B)), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "choice");
      assert(await page.locator("#start").isVisible());
      assert(await page.locator("#continue-chat").isVisible());
      await shot(page, "05-desktop-house-b.png");
      await page.goto(url("?house=" + encodeURIComponent(HOUSE_A)), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.body.dataset.entry === "resume");
      assert(await page.locator("#new-chat").isVisible());
      await shot(page, "06-desktop-house-a.png");
      assert(page.__leaks.length === 0, "live network leak on desktop");
      await context.close();
    }

    console.log("browser test passed");
  } finally {
    await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
