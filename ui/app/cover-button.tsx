"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {type CoverModel, coverAction, generatePreview, uploadCover} from "./cover-client";
import { Shuffle, Sparkles, X } from "lucide-react";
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

type Choice = "default" | "illustration" | "generated" | "draft";
type Draft = Awaited<ReturnType<typeof generatePreview>>;

export function CoverDialog({note, save, close}: {note: Note; save: Save; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const seen = useRef(new Set<number>());
  const first = note.cover?.useGenerated ? "generated" : note.cover?.seed != null ? "illustration" : "default";
  const [choice, choose] = useState<Choice>(first);
  const [seed, setSeed] = useState(note.cover?.seed);
  const [draft, setDraft] = useState<Draft>();
  const uploaded = useRef<Awaited<ReturnType<typeof uploadCover>> | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<"checking"|"ready"|"setup"|"offline">("checking");
  const [model, setModel] = useState<CoverModel>("flash");
  const [settingsRevision, refreshSettings] = useState(0);
  const [style, setStyle] = useState("auto");
  const [task, setTask] = useState<"save"|"generate"|null>(null);
  const [error, setError] = useState("");
  const busy = task !== null;
  const preview:Note = {...note, cover:{...note.cover, seed:choice==="illustration" ? seed : undefined,
    useGenerated:choice==="generated" ? true : undefined}};
  const dirty = choice !== first || (choice === "illustration" && seed !== note.cover?.seed);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (!expanded) return;
    let live = true;
    const refresh = () => {
      coverAction("status",note).then(data => {
        if (!live) return;
        const result = data as {ready?:boolean;model?:string};
        if (result?.model !== "flash" && result?.model !== "4.0") {
          // Older plugins hard-code 4.0. Never let them charge for a different model.
          setStatus("offline");
          return;
        }
        setModel(result.model);
        setStatus(result.ready ? "ready" : "setup");
      }).catch(() => { if (live) setStatus("offline"); });
    };
    refresh();
    window.addEventListener("focus",refresh);
    return () => { live = false; window.removeEventListener("focus",refresh); };
  }, [expanded,note,settingsRevision]);
  async function settings() {
    setError("");
    try {
      await coverAction("settings",note);
      refreshSettings(n => n + 1);
    } catch (error) { setError((error as Error).message); }
  }
  async function generate() {
    if (busy || status !== "ready") return;
    setTask("generate");
    setError("");
    try {
      const result = await generatePreview(note,style,model);
      uploaded.current = null;
      setDraft(result);
      choose("draft");
    } catch(e) {
      setError((e as Error).message || "无法生成封面，请先核对火山方舟用量。");
    } finally {
      setTask(null);
    }
  }
  async function apply() {
    if (busy || !dirty) return;
    setTask("save");
    setError("");
    try {
      let cover:NonNullable<Note["cover"]> = {};
      if (choice === "draft" && draft) {
        uploaded.current ??= await uploadCover(draft.data);
        cover = {generated: uploaded.current, useGenerated:true};
      } else if (choice === "generated") cover = {useGenerated:true};
      else if (choice === "illustration") cover = {seed};
      const saved = await save(note, cover);
      rememberDeskCover(saved);
      close();
    } catch (e) {
      setError((e as Error).message || "保存失败，请重试。");
      setTask(null);
    }
  }
  function select(value:Choice) { setError(""); choose(value); }
  return <dialog ref={dialog} className="cover-dialog" aria-label="更换封面"
    onCancel={e => {e.preventDefault(); if (!busy) close();}}>
    <header><strong>更换封面</strong><button type="button" aria-label="关闭" disabled={busy} onClick={close}><X size={18}/></button></header>
    <div className="print-proof" aria-busy={task==="generate"}>
      {choice === "draft" && draft ? <img src={draft.src} alt="豆包生成的封面预览"/> : <NoteCover note={preview}/>}
      {task==="generate" && <span role="status">正在生成封面…</span>}
    </div>
    <p title={note.title}>{note.title || "未命名笔记"}</p>
    <div className="print-select">
      <button type="button" disabled={busy} onClick={() => {setSeed(nextDeskSeed(preview,seen.current)); select("illustration");}}><Shuffle size={14}/>换一张插画</button>
      {note.cover?.image && <button type="button" disabled={busy || choice==="default"} onClick={() => select("default")}>{choice==="default" ? "已用原图" : "用原图"}</button>}
      {note.cover?.generated && choice!=="generated" && <button type="button" disabled={busy} onClick={()=>select("generated")}>上次生成</button>}
      {draft && choice!=="draft" && <button type="button" disabled={busy} onClick={()=>select("draft")}>查看新图</button>}
      <button type="button" disabled={busy} aria-expanded={expanded} aria-controls="cover-options"
        onClick={()=>{setExpanded(!expanded); setError("");}}><Sparkles size={14}/>AI 封面</button>
    </div>
    <div id="cover-options" hidden={!expanded}>
      {status==="checking" && <small role="status">正在检查插件设置…</small>}
      {status==="offline" && <small role="status">请更新并重新加载 Clips 插件，再刷新笔记库。</small>}
      {status==="setup" && <div className="cover-controls">
        <small>选填火山方舟 API Key 后可使用豆包。</small>
        <button type="button" data-cover-action="settings" data-cover-id={note.id}
          onClick={settings}>去阅读设置</button>
      </div>}
      {status==="ready" && <>
        <div className="cover-controls">
          <select value={style} aria-label="插画风格" disabled={busy} onChange={e=>setStyle(e.target.value)}>
            <option value="auto">自动选风格</option>
            <option value="editorial">杂志插画</option>
            <option value="woodcut">木刻版画</option>
            <option value="geometric">几何丝印</option>
          </select>
          <button type="button" className="generate-print" data-cover-action="generate" data-cover-id={note.id}
            data-cover-style={style} data-cover-model={model} disabled={busy} onClick={generate}>{task==="generate" ? "生成中…" : draft ? "再生成一张" : "生成一张"}</button>
        </div>
        <div className="cover-service-row">
          <strong>Seedream {model === "flash" ? "5.0 Flash" : "4.0"}</strong>
          <button type="button" disabled={busy} data-cover-action="settings" data-cover-id={note.id} onClick={settings}>模型设置</button>
        </div>
        <small>可能按张计费。</small>
      </>}
    </div>
    {error && <div role="alert">{error}</div>}
    <footer><button type="button" disabled={busy} onClick={close}>取消</button>
      <button type="button" className="print-apply" disabled={busy || !dirty} onClick={apply}>{task==="save" ? "保存中…" : "保存封面"}</button></footer>
  </dialog>;
}
