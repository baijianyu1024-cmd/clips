import { youtubeId } from "./youtube.js";

// Serialized by executeScript. Keep image discovery and decoding in the isolated
// world of the clipped document. Only the cropped JPEG leaves this function.
async function readCover(expected, videoId, deadline) {
  function publicUrl(raw) {
    if (!raw?.trim() || raw.length > 4096) return null;
    try {
      const url = new URL(raw, document.baseURI || expected);
      const host = url.hostname;
      // Older WeChat cards still advertise their CDN image as http.
      if (host === "mmbiz.qpic.cn" && url.protocol === "http:" && !url.port) url.protocol = "https:";
      if (url.protocol !== "https:" || url.username || url.password || url.port ||
          !/^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(host) ||
          /\.(localhost|lan|local|localdomain|internal|home|intranet|corp|onion|invalid|test|arpa)$/i.test(host) ||
          /(^|\.)(nip\.io|sslip\.io|localtest\.me|lvh\.me)$/i.test(host)) return null;
      url.hash = "";
      return url;
    } catch { return null; }
  }

  const current = () => Date.now() < deadline && location.href === expected && !document.hidden;
  if (!current() || !publicUrl(expected)) return null;
  const suitable = (w, h) => w >= 320 && h >= 150 && w / h >= .75 && w / h <= 3.5;
  const candidates = new Map();
  function add(raw, img) {
    const url = publicUrl(raw);
    if (!url) return;
    const info = [url.hostname, url.pathname, img?.id, img?.className, img?.alt].join(" ");
    if (/(?:^|[\W_])(logo|icon|avatar|qr-?code|pixel|tracking|tracker|analytics|beacon|spacer|emoji|ads|1x1)(?:[\W_]|$)|二维码|头像/i.test(info)) return;
    if (img?.closest("aside,footer,nav,[hidden],[aria-hidden=true]")) return;
    if (img?.complete && img.naturalWidth && !suitable(img.naturalWidth, img.naturalHeight) &&
        publicUrl(img.currentSrc || img.src)?.href === url.href) return;
    if (!candidates.has(url.href) || img?.complete) candidates.set(url.href, img);
  }

  if (videoId) {
    // YouTube may still expose the previous video's meta tags after navigation.
    for (const size of ["maxresdefault", "hqdefault"]) add(`https://i.ytimg.com/vi/${videoId}/${size}.jpg`);
  } else {
    for (const field of ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"]) {
      const meta = document.querySelector(`meta[property="${field}"],meta[name="${field}"]`);
      add(meta?.getAttribute("content"));
    }
    for (const selector of [
      "article header img,article figure img,main header img,main img[itemprop=image],.hero img,img.hero,img.cover",
      "article img,main img,#js_content img,[itemprop=articleBody] img"
    ]) {
      for (const img of Array.from(document.querySelectorAll(selector)).slice(0, 32)) {
        const lazy = img.getAttribute("data-src");
        // A lazy image can be complete even while its current source is a 1px GIF.
        const loaded = img.complete && suitable(img.naturalWidth, img.naturalHeight);
        add((loaded && img.currentSrc) || lazy || img.currentSrc || img.getAttribute("src"), img);
      }
    }
  }

  function jpeg(image, w, h) {
    if (!suitable(w, h)) return null;
    const canvas = document.createElement("canvas");
    const width = Math.min(w, h * 16 / 9), height = width * 9 / 16;
    canvas.width = Math.min(800, Math.round(width));
    canvas.height = Math.round(canvas.width * 9 / 16);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, (w - width) / 2, (h - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
    for (const quality of [.82, .64, .46]) {
      const data = canvas.toDataURL("image/jpeg", quality);
      if (data.startsWith("data:image/jpeg;base64,") && data.length <= 160000 * 4 / 3) return data.split(",")[1];
    }
    return null;
  }

  async function download(url) {
    const limit = 4 * 1024 * 1024;
    const response = await fetch(url, {
      credentials: "omit", mode: "cors", redirect: "error", referrerPolicy: "no-referrer",
      targetAddressSpace: "public", signal: AbortSignal.timeout(Math.max(1, Math.min(850, deadline - Date.now())))
    });
    const type = response.headers.get("content-type")?.split(";")[0].trim();
    if (!response.ok || !/^image\/(jpeg|png|webp|avif|gif)$/i.test(type) || Number(response.headers.get("content-length")) > limit) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body.getReader(), parts = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > limit) { await reader.cancel(); return null; }
      parts.push(value);
    }
    const bitmap = await createImageBitmap(new Blob(parts, { type }));
    try { return current() ? jpeg(bitmap, bitmap.width, bitmap.height) : null; }
    finally { bitmap.close(); }
  }

  let attempts = 0;
  for (const [url, img] of candidates) {
    if (!current()) return null;
    if (img?.complete && img.naturalWidth && publicUrl(img.currentSrc || img.src)?.href === url) {
      try {
        const data = jpeg(img, img.naturalWidth, img.naturalHeight);
        if (data) return data;
      } catch { /* Cross-origin canvas. Retry anonymously under normal CORS rules. */ }
    }
    if (attempts++ >= 4) continue;
    try {
      const data = await download(url);
      if (data) return data;
    } catch { /* Unreadable, blocked, too slow or not a decodable image. */ }
  }
  return null;
}

// Best effort, after an explicit clip. Don't delay the save or request access.
export async function capturePageCover(tabId, expectedUrl) {
  if (!Number.isInteger(tabId) || tabId < 0) return null;
  let timer;
  try {
    const url = new URL(expectedUrl);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const deadline = Date.now() + 4000;
    const videoId = youtubeId(url.href) || (["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname)
      ? url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})(?:\/|$)/)?.[1] : "");
    async function active() {
      const tab = await chrome.tabs.get(tabId);
      return Date.now() < deadline && tab.active && !tab.incognito && !tab.pendingUrl && tab.url === url.href;
    }
    async function run() {
      if (!await active()) return null;
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId }, func: readCover, args: [url.href, videoId || "", deadline]
      });
      const base64 = frame?.result;
      if (!base64 || !await active()) return null;
      return { base64, type: "image/jpeg", name: "cover.jpg" };
    }
    return await Promise.race([run(), new Promise(resolve => { timer = setTimeout(() => resolve(null), 4000); })]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}
