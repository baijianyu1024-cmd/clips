import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { parseHTML } from "linkedom";
import { capturePageCover } from "../../extension/cover-capture.js";

const page = "https://reader.example.com/chapters/42";
const base64 = "/9j/2Q==";
const result = { base64, type: "image/jpeg", name: "cover.jpg" };

// Re-serialize the injected function, with no Chrome internals or real network.
function fixture(t, html, url = page) {
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  const log = { requests: [], draws: [], qualities: [], injected: 0, closed: 0 };
  const tab = { active: true, url }, location = { href: url };
  const original = globalThis.chrome;
  t.after(() => { globalThis.chrome = original; });
  document.createElement = () => ({
    getContext: () => ({ fillRect() {}, drawImage(...args) { log.draws.push(args.slice(1)); } }),
    toDataURL(type, quality) {
      log.qualities.push(quality);
      return `data:${type};base64,${quality > .8 ? "A".repeat(240000) : base64}`;
    }
  });
  const env = {
    document, location, URL, AbortSignal, Blob,
    fetch: async (src, options) => {
      log.requests.push({ src, options });
      return log.response ? log.response(src) : new Response("fake", { headers: { "Content-Type": "image/png" } });
    },
    createImageBitmap: async () => ({ width: 1600, height: 1200, close() { log.closed++; } })
  };
  globalThis.chrome = {
    tabs: { get: async () => tab },
    scripting: { async executeScript({ func, args, target }) {
      log.injected++;
      log.target = target;
      const result = await runInNewContext(`(${func.toString()})`, env)(...args);
      return [{ result }];
    } }
  };
  return { log, tab, env, capture: () => capturePageCover(7, url) };
}

test("OG precedes Twitter and hero, anonymous bounded JPEG is cropped and recompressed", async t => {
  const { capture, log } = fixture(t, '<meta name="twitter:image" content="/twitter.png"><meta property="og:image" content="/cover.png"><article><img src="/hero.png"></article>');
  assert.deepEqual(await capture(), result);
  assert.deepEqual(log.target, { tabId: 7 });
  assert.equal(log.requests.length, 1);
  const [{ src, options }] = log.requests;
  assert.equal(src, "https://reader.example.com/cover.png");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.redirect, "error");
  assert.equal(options.mode, "cors");
  assert.equal(options.targetAddressSpace, "public");
  assert.ok(options.signal);
  assert.deepEqual(log.draws, [[0, 150, 1600, 900, 0, 0, 800, 450]]);
  assert.deepEqual(log.qualities, [.82, .64]);
  assert.equal(log.closed, 1);
});

test("blocked, oversized and invalid sources fall through to a loaded article image", async t => {
  const { capture, log, env } = fixture(t, `
    <meta property="og:image" content="/blocked.png">
    <meta name="twitter:image" content="/oversize.png">
    <main><nav><img src="menu.png"></nav><img src="logo.png"><img src="/small.png">
    <article><img src="/bad.png"><img id="lead" src="/lead.png"></article></main>`);
  for (const [id, width] of [["lead", 600], ["small", 100]]) {
    const img = env.document.querySelector(id === "lead" ? "#lead" : '[src="/small.png"]');
    Object.assign(img, { complete: true, naturalWidth: width, naturalHeight: 350 });
  }
  log.response = src => {
    if (src.includes("blocked")) throw new Error("CORS");
    if (src.includes("oversize")) return new Response("bad", { headers: { "Content-Type": "image/png", "Content-Length": "5000000" } });
    return new Response("bad", { headers: { "Content-Type": "text/html" } });
  };
  assert.deepEqual(await capture(), result);
  assert.deepEqual(log.requests.map(({ src }) => new URL(src).pathname), ["/blocked.png", "/oversize.png", "/bad.png"]);
  assert.equal(log.draws.length, 1);
  assert.equal(log.closed, 0);
});

test("YouTube uses the current video even when old OG metadata remains", async t => {
  const { capture, log } = fixture(t, '<meta property="og:image" content="https://i.ytimg.com/vi/oldoldold01/thumb.jpg">', "https://www.youtube.com/watch?v=abcdef12345&t=45");
  assert.deepEqual(await capture(), result);
  assert.equal(log.requests[0].src, "https://i.ytimg.com/vi/abcdef12345/maxresdefault.jpg");
});

test("untrusted schemes, user info, private hosts, IPs and tracker paths are skipped", async t => {
  const urls = ["data:image/png;base64,AAAA", "http://public.example.com", "https://name@site.example.com", "https://localhost", "https://server.local", "https://internal", "https://127.0.0.1", "https://[::1]", "https://2130706433", "https://test.example.com:9000", "/pixel.gif", "/avatar.png"];
  const { capture, log } = fixture(t, `<article>${urls.map(src => `<img src="${src}">`).join("")}</article>`);
  assert.equal(await capture(), null);
  assert.equal(log.requests.length, 0);
});

test("inactive, private, pending, navigated and denied tabs safely return null", async t => {
  const { capture, log, env, tab } = fixture(t, '<meta property="og:image" content="/cover.png">');
  for (const [key, value] of [["active", false], ["incognito", true], ["pendingUrl", page + "2"], ["url", page + "3"]]) {
    const previous = tab[key];
    tab[key] = value;
    assert.equal(await capture(), null);
    tab[key] = previous;
  }
  assert.equal(log.injected, 0);
  env.location.href = page + "4";
  assert.equal(await capture(), null);
  assert.equal(log.requests.length, 0);
  env.location.href = page;
  env.createImageBitmap = async () => { tab.active = false; return { width: 800, height: 450, close() {} }; };
  assert.equal(await capture(), null);
  tab.active = true;
  chrome.scripting.executeScript = () => { throw new Error("No grant"); };
  assert.equal(await capture(), null);
});

test("corrupt, tiny or missing images retain the illustration fallback", async t => {
  const { capture, env, log } = fixture(t, '<meta name="twitter:image" content="/tiny.jpg"><article><img src="/broken.jpg"></article>');
  env.createImageBitmap = async () => {
    if (log.requests.length > 1) throw new Error("Decode error");
    return { width: 319, height: 280, close() {} };
  };
  assert.equal(await capture(), null);
  assert.equal(log.requests.length, 2);
  assert.equal(log.draws.length, 0);
});

test("WeChat lazy placeholders prefer data-src and only use secure CDN requests", async t => {
  const { capture, env, log } = fixture(t, '<div id="js_content"><img src="data:image/gif;base64,AAAA" data-src="http://mmbiz.qpic.cn/mmbiz_png/a/0?wx_fmt=png"></div>', "https://mp.weixin.qq.com/s/abc");
  Object.assign(env.document.querySelector("img"), {
    currentSrc: "data:image/gif;base64,AAAA", complete: true, naturalWidth: 1, naturalHeight: 1
  });
  assert.deepEqual(await capture(), result);
  assert.deepEqual(log.requests.map(r => r.src), ["https://mmbiz.qpic.cn/mmbiz_png/a/0?wx_fmt=png"]);
});

test("video shortcuts use their own thumbnail without scanning recommendations", async t => {
  const { capture, log } = fixture(t, '<main><img src="/recommendation.png"></main>', "https://m.youtube.com/shorts/abcdef12345");
  assert.deepEqual(await capture(), result);
  assert.equal(log.requests[0].src, "https://i.ytimg.com/vi/abcdef12345/maxresdefault.jpg");
});
