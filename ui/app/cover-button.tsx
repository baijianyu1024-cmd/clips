"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Shuffle, X } from "lucide-react";
import { nextDeskSeed, rememberDeskCover } from "@/extension/desk-covers.js";
import NoteCover from "./note-cover";
import type { Note } from "./model";
import "./cover-button.css";

const ChangeCover = createContext<(note: Note) => void>(() => {});
export const useChangeCover = () => useContext(ChangeCover);

export function CoverButton({ note }: {note: Note}) {
  const open = useChangeCover();
  const label = "更换封面 · " + (note.title || "未命名笔记");
  return <button className="change-print" type="button" title={label} aria-label={label} onClick={() => open(note)}>
    <NoteCover note={note} mini/>
  </button>;
}

type Save = (note: Note, cover: NonNullable<Note["cover"]>) => Promise<Note>;
export function CoverProvider({ children, save }: {children: ReactNode; save: Save}) {
  const [note, open] = useState<Note | null>(null);
  return <ChangeCover.Provider value={open}>
    {children}
    {note && <CoverDialog key={note.id} note={note} save={save} close={() => open(null)}/>}
  </ChangeCover.Provider>;
}

function CoverDialog({note, save, close}: {note: Note; save: Save; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const seen = useRef(new Set<number>());
  const [seed, setSeed] = useState(note.cover?.seed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = {...note, cover: {...note.cover, seed}};
  const photo = seed == null && !!note.cover?.image;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  async function apply() {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await save(note, seed == null ? {} : {seed});
      rememberDeskCover(saved);
      close();
    } catch (e) {
      setError((e as Error).message || "保存失败，请重试。");
      setBusy(false);
    }
  }
  return <dialog ref={dialog} className="cover-dialog" aria-label="更换封面"
    onCancel={e => {e.preventDefault(); if (!busy) close();}}>
    <header><strong>更换封面</strong><button type="button" aria-label="关闭" disabled={busy} onClick={close}><X size={18}/></button></header>
    <div className="print-proof"><NoteCover note={preview}/></div>
    <p title={note.title}>{note.title || "未命名笔记"}</p>
    <div className="print-select">
      <button type="button" disabled={busy} onClick={() => setSeed(nextDeskSeed(preview,seen.current))}><Shuffle size={14}/>换一张插画</button>
      {note.cover?.image && <button type="button" disabled={busy || photo} onClick={() => setSeed(undefined)}>{photo ? "已用原图" : "用原图"}</button>}
    </div>
    {error && <div role="alert">{error}</div>}
    <footer><button type="button" disabled={busy} onClick={close}>取消</button>
      <button type="button" className="print-apply" disabled={busy || seed === note.cover?.seed} onClick={apply}>{busy ? "保存中…" : "保存封面"}</button></footer>
  </dialog>;
}
