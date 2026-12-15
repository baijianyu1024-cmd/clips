"use client";

import { useEffect, useRef } from "react";
import { coverSeed, drawCover } from "./cover-art";

type CoverProps = { id: string; mini?: boolean };

// A long shelf can enter the viewport all at once. Limit painting to one
// illustration per frame and release offscreen bitmaps as the reader scrolls.
const queue = new Set<() => void>();
const cache = new Map<string, HTMLCanvasElement>();
let frame: number | undefined;

function paintNext() {
  frame = undefined;
  const next = queue.values().next().value;
  if (!next) return;
  queue.delete(next);
  next();
  if (queue.size) frame = requestAnimationFrame(paintNext);
}

function illustration(id: string, mini: boolean) {
  const key = (mini ? "thumb:" : "book:") + id;
  const ready = cache.get(key);
  if (ready) {
    cache.delete(key);
    cache.set(key, ready);
    return ready;
  }

  const image = document.createElement("canvas");
  image.width = mini ? 112 : 840;
  image.height = mini ? 60 : 450;
  const context = image.getContext("2d");
  if (!context) return null;
  drawCover(context, coverSeed(id));
  cache.set(key, image);
  // Bound memory even when the library contains hundreds of full-size covers.
  let pixels = 0;
  for (const item of cache.values()) pixels += item.width * item.height;
  for (const [oldest, item] of cache) {
    if (pixels <= 2_400_000 && cache.size <= 64) break;
    pixels -= item.width * item.height;
    cache.delete(oldest);
  }
  return image;
}

export default function NoteCover({ id, mini = false }: CoverProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof CanvasRenderingContext2D === "undefined") return;

    function paint() {
      if (!canvas) return;
      const image = illustration(id, mini);
      if (!image) return;
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
    }

    function release() {
      queue.delete(paint);
      if (canvas) canvas.width = canvas.height = 1;
    }

    if (typeof IntersectionObserver === "undefined") {
      paint();
      return release;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        release();
        return;
      }
      queue.add(paint);
      if (frame === undefined) frame = requestAnimationFrame(paintNext);
    }, { rootMargin: "160px 0px" });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      release();
    };
  }, [id, mini]);

  return <canvas ref={ref} width={1} height={1} aria-hidden="true"
    style={{ display: "block", width: "100%", height: "100%", objectFit: "cover", background: "linear-gradient(150deg, #e8eadc, #afcaba)" }} />;
}
