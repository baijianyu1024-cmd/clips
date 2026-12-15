"use client";

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { Minus, Plus, Type } from "lucide-react";
import { draftStorage } from "./client-runtime";
import "./reading-type.css";

const key = "clips-passage-style";
const change = "clips:passage-style";
const defaults = "song-17";
let preference: string | undefined;
function current() {
  if (!preference) {
    try { preference = draftStorage.getItem(key) || defaults; } catch { return defaults; }
  }
  return preference;
}
function subscribe(notify: () => void) {
  const reload = (event: StorageEvent) => {
    if (event.key === key) { preference = undefined; notify(); }
  };
  window.addEventListener("storage", reload);
  window.addEventListener(change, notify);
  return () => { window.removeEventListener("storage", reload); window.removeEventListener(change, notify); };
}
function usePreference() {
  const value = useSyncExternalStore(subscribe, current, () => defaults);
  const [face, px] = (/^(song|sans)-(1[4-9]|2[01])$/.test(value) ? value : defaults).split("-");
  return { face, size: Number(px) };
}
function update(face: string, size: number) {
  preference = face + "-" + size;
  try { draftStorage.setItem(key, preference); } catch { /* Available for this session. */ }
  window.dispatchEvent(new Event(change));
}
export function useReadingType(): CSSProperties {
  const { face, size } = usePreference();
  return {
    "--passage-font": face === "song" ? 'Georgia, "Songti SC", "Noto Serif CJK SC", SimSun, serif' : 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
    "--passage-size": size + "px",
  } as CSSProperties;
}
export default function ReadingTypeButton() {
  const { face, size } = usePreference();
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current?.open && e.target instanceof Node && !ref.current.contains(e.target)) ref.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("focusin", close); };
  }, []);
  return <details ref={ref} className="reading-type" onKeyDown={e => {
    if (e.key === "Escape" && ref.current?.open) {
      e.preventDefault(); e.stopPropagation(); ref.current.open = false; ref.current.querySelector("summary")?.focus();
    }
  }}>
    <summary className="icon-button" aria-label="原文字体与字号" title="原文字体与字号"><Type size={16}/></summary>
    <div role="group" aria-label="原文排版">
      <div><button type="button" aria-pressed={face === "song"} onClick={() => update("song", size)}>宋体</button>
        <button type="button" aria-pressed={face === "sans"} onClick={() => update("sans", size)}>黑体</button></div>
      <div><button type="button" aria-label="缩小字号" disabled={size <= 14} onClick={() => update(face, size - 1)}><Minus size={14}/></button>
        <output>{size} px</output>
        <button type="button" aria-label="放大字号" disabled={size >= 21} onClick={() => update(face, size + 1)}><Plus size={14}/></button></div>
    </div>
  </details>;
}
