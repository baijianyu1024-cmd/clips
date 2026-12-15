// One recipe across the shelf, reading views, record groups and conversations.
import { coverSeed, drawCover } from "./cover-art.js";

const tones = ["none", "hue-rotate(37deg) saturate(.78)", "hue-rotate(-46deg) saturate(.76)", "sepia(.55) contrast(1.08)", "hue-rotate(164deg) saturate(.65)"];
const variants = 27 * tones.length;
const defaults = new Map(), assigned = new Map();
const imageOwners = new Map();

function pickSeed(base, usage, avoidScene = -1, seen = new Set()) {
  let best = 0, cost = Infinity;
  for (let k = 0; k < variants; k++) {
    const slot = (base % 27 + k * 5) % 27 + Math.floor(k / 27) * 27;
    if (slot % 9 === avoidScene) continue;
    const score = (seen.has(slot) ? 100000 : 0) + usage.slots[slot] * 128 +
      usage.pairs[slot % 27] * 8 + usage.themes[slot % 9] * 2 + Number(slot >= 27);
    if (score < cost) { cost = score; best = slot; }
  }
  const size = Math.floor(0x100000000 / variants);
  let seed = Math.floor(base / variants) % size * variants + best;
  while (usage.used.has(seed)) seed = (seed + variants) % (size * variants);
  return seed;
}

function counts() {
  const slots = new Uint32Array(variants), pairs = new Uint32Array(27), themes = new Uint32Array(9), used = new Set();
  return {slots, pairs, themes, used, add(seed) {
    slots[seed % variants]++; pairs[seed % 27]++; themes[seed % 9]++; used.add(seed);
  }};
}

// Iterate the whole library in creation order, never the current filtered page.
// Reserve an illustration even for a photo so a broken image has a stable fallback.
export function prepareDeskCovers(notes) {
  const ordered = [...notes].sort((a,b) => (a.createdAt || "").localeCompare(b.createdAt || "") || a.id.localeCompare(b.id));
  const usage = counts(), actual = counts();
  defaults.clear(); assigned.clear(); imageOwners.clear();
  for (const {id,cover} of ordered) {
    const seed = pickSeed(coverSeed(id),usage);
    defaults.set(id,seed);
    usage.add(seed);
    if (cover?.seed != null) actual.add(cover.seed);
    if (cover?.hash && !imageOwners.has(cover.hash)) imageOwners.set(cover.hash,id);
  }
  // Changing one print should not reshuffle the others. Only reassign a
  // collision (e.g. a newly imported book has a previously selected variant).
  for (const {id,cover} of ordered) {
    let seed = defaults.get(id);
    if (cover?.seed == null) {
      if (actual.used.has(seed) || actual.slots[seed % variants] > Math.min(...actual.slots)) {
        seed = pickSeed(coverSeed(id),actual);
        defaults.set(id,seed);
      }
      actual.add(seed);
    }
    assigned.set(id,cover?.seed ?? seed);
  }
}

export function deskSeed(note) {
  return note.cover?.seed ?? defaults.get(note.id) ?? coverSeed(note.id);
}

export function nextDeskSeed(note, seen = new Set()) {
  const usage = counts();
  for (const seed of assigned.values()) usage.add(seed);
  const current = deskSeed(note);
  seen.add(current % variants);
  const seed = pickSeed(crypto.getRandomValues(new Uint32Array(1))[0],usage,current % 9,seen);
  seen.add(seed % variants);
  return seed;
}

export function rememberDeskCover(note) {
  assigned.set(note.id,deskSeed(note));
}

const queue = new Set(), cache = new Map();
let frame;
function paintNext() {
  frame = undefined;
  const next = queue.values().next().value;
  if (!next) return;
  queue.delete(next);
  next();
  if (queue.size) frame = requestAnimationFrame(paintNext);
}

function illustration(seed,mini) {
  const key = (mini ? "thumb:" : "book:") + seed;
  const ready = cache.get(key);
  if (ready) {
    cache.delete(key);
    cache.set(key, ready);
    return ready;
  }
  const image = document.createElement("canvas");
  image.width = mini ? 168 : 840;
  image.height = mini ? 90 : 450;
  const ctx = image.getContext("2d");
  if (!ctx) return null;
  drawCover(ctx,seed);
  cache.set(key,image);
  let pixels = 0;
  for (const item of cache.values()) pixels += item.width * item.height;
  for (const [oldest,item] of cache) {
    if (pixels <= 2400000 && cache.size <= 64) break;
    pixels -= item.width * item.height;
    cache.delete(oldest);
  }
  return image;
}

export function deskCoverKey({id, cover}) {
  if (cover?.seed != null) return;
  if (cover?.useGenerated) return cover.generated?.key;
  if (cover?.hash && imageOwners.has(cover.hash) && imageOwners.get(cover.hash) !== id) return;
  return cover?.image?.key;
}

export function mountDeskCover(canvas, note, options = {}) {
  if (!note || !canvas || typeof CanvasRenderingContext2D === "undefined") return () => {};
  const {mini = false, lazy = false, resolveMedia} = options;
  const seed = deskSeed(note), photo = deskCoverKey(note);
  let disposed = false, version = 0, observer;
  function paint() {
    const ctx = canvas.getContext("2d");
    if (!ctx || disposed) return;
    const image = illustration(seed,mini);
    if (!image) return;
    canvas.width = image.width;
    canvas.height = image.height;
    ctx.filter = tones[Math.floor(seed / 27) % tones.length];
    ctx.drawImage(image,0,0);
    ctx.filter = "none";
    if (!photo) return;
    const token = ++version;
    Promise.resolve().then(() => resolveMedia ? resolveMedia(photo) : "/api/media?key=" + encodeURIComponent(photo))
      .then(src => {
        if (disposed || token !== version || !src) return;
        const img = new Image();
        img.onload = () => {
          if (disposed || token !== version || !img.naturalWidth || !img.naturalHeight) return;
          const scale = Math.max(canvas.width / img.naturalWidth,canvas.height / img.naturalHeight);
          const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
          ctx.drawImage(img,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
        };
        img.src = src;
      }).catch(() => {}); // A missing or offline photo leaves the print visible.
  }
  if (!lazy || typeof IntersectionObserver === "undefined") paint();
  else {
    const overscan = 160;
    canvas.width = canvas.height = 1;
    observer = new IntersectionObserver(entries => {
      if (disposed) return;
      if (!entries[entries.length - 1].isIntersecting) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        if (rect.bottom < -overscan || rect.top > window.innerHeight + overscan ||
            rect.right < 0 || rect.left > window.innerWidth) {
          queue.delete(paint);
          version++;
          if (canvas.width > 1) canvas.width = canvas.height = 1;
          return;
        }
      }
      if (canvas.width > 1) return;
      queue.add(paint);
      if (frame === undefined) frame = requestAnimationFrame(paintNext);
    },{rootMargin: "160px 0px"});
    observer.observe(canvas);
  }
  return () => { disposed = true; observer?.disconnect(); queue.delete(paint); };
}
