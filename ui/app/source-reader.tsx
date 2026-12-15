"use client";
import {request, draftStorage, isLocalLibrary, MediaImage} from "./client-runtime";
import Markdown, { MarkdownHelp, MarkdownTextarea } from "./markdown";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronUp, ImageOff, Link2, Loader2, MessageSquarePlus, PanelRightOpen, RefreshCw, Upload, X } from "lucide-react";
import NoteCover from "./note-cover";
import type { Note } from "./model";
import { canonicalSource, snapshotText, type Article, type Block, type Snapshot } from "@/lib/reader/model";
import { isFeishuDocument } from "@/lib/reader/source";
import { importOriginalFile } from "@/lib/reader/import";
import ReadingTimeline from "./reading-timeline";
import ReadingTypeButton, { useReadingType } from "./reading-type";
import { indexAnnotations, type MarginNote, type ReaderClip } from "./source-annotations";
import "./source-reader.css";

type Saved = Pick<Snapshot, "id" | "noteId" | "sourceUrl" | "title" | "createdAt" | "method"> & { blockCount: number };
type Quote = { blockId: string; start: number; end: number; text: string };
type Props = {
  note: Note;
  initialUrl?: string;
  initialSnapshotId?: string;
  initialBlockId?: string;
  initialClipId?: string;
  hasTimelineDraft?: boolean;
  onFocusClip?: (id: string) => void;
  onClose: () => void;
  onUpdate: (note: Note) => void;
};
async function api<T>(path: string, payload?: object) {
  const response = await request(path, { method: payload ? "POST" : "GET", cache: "no-store", headers: payload ? { "Content-Type": "application/json" } : undefined, body: payload ? JSON.stringify(payload) : undefined });
  let data; try { data = await response.json(); } catch { throw new Error("暂时无法连接原文模块，请稍后重试。笔记仍可正常使用。"); }
  if (!response.ok) throw new Error((data as { error?: string })?.error || "操作没有完成，请重试。");
  return data as T;
}
const formatDate = (date: string) => new Date(date).toLocaleString("zh-CN", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
const host = (url: string) => { try { return new URL(url).hostname; } catch { return url; } };

export default function SourceReader({ note, initialUrl, initialSnapshotId, initialBlockId, initialClipId, hasTimelineDraft, onFocusClip, onClose, onUpdate }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), articleRef = useRef<HTMLElement>(null);
  const typeStyle = useReadingType();
  const local = isLocalLibrary();
  const [quiet, setQuiet] = useState(false);
  const readingPoint = useRef<{ block: HTMLElement; offset: number } | null>(null);
  const [managing, setManaging] = useState(false);
  const [focusChoice, setFocused] = useState("");
  const [editing, setEditing] = useState("");
  const [image, setImage] = useState("");
  const editorDialog = useRef<HTMLDialogElement>(null);
  const imageDialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [entry] = useState(() => {
    const clip = note.clips.find(c => c.id === initialClipId);
    const source = initialUrl || clip?.sourceUrl || note.sources[0]?.url;
    return { source: source ? canonicalSource(source) : "", snapshotId: initialSnapshotId || clip?.anchor?.snapshotId };
  });
  const [url, setUrl] = useState(entry.source);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [preview, setPreview] = useState<Article | null>(null);
  const [busy, setBusy] = useState("正在找回原文副本…");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  const [manualText, setManualText] = useState("");
  const [manualTitle, setManualTitle] = useState(note.title);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [thought, setThought] = useState("");
  const [highlight, setHighlight] = useState("");
  const [clipId, setClipId] = useState(() => crypto.randomUUID());
  const saveId = useRef(crypto.randomUUID());
  const content = preview || snapshot;
  const dirtyPreview = !!preview;
  const draftKey = snapshot ? `shiye-reader-draft:${note.id}:${snapshot.id}` : "";
  const feishu = isFeishuDocument(url);
  const readOnly = !!(note.deletedAt || note.archived || note.status === "inbox");
  const { placed, byBlock, unplaced } = useMemo(() => indexAnnotations(preview ? null : snapshot, note.clips), [snapshot, preview, note.clips]);
  const requested = !entry.snapshotId || entry.snapshotId === snapshot?.id;
  const startClip = requested && initialClipId;
  const startBlock = requested && initialBlockId;
  const focused = focusChoice || startClip || (startBlock ? byBlock.get(startBlock)?.[0]?.clip.id : placed[0]?.clip.id);
  const focusIndex = placed.findIndex(entry => entry.clip.id === focused);
  const hasMargin = !!(placed.length || (quote && !readOnly));
  const singleColumn = !!preview || !hasMargin || quiet;
  function toggleQuiet() {
    const paper = articleRef.current;
    const scroll = paper?.parentElement;
    // Keep the paragraph on the top reading line in view as the text reflows.
    if (paper && scroll && scroll.scrollTop > 0) {
      const top = scroll.getBoundingClientRect().top;
      const block = Array.from(paper.querySelectorAll<HTMLElement>("[data-block]")).find(el => el.getBoundingClientRect().bottom > top);
      if (block) readingPoint.current = { block, offset: Math.min(32, block.getBoundingClientRect().top - top) };
    }
    setQuiet(!quiet);
  }
  useLayoutEffect(() => {
    const point = readingPoint.current, scroll = articleRef.current?.parentElement;
    readingPoint.current = null;
    if (!point || !scroll || !point.block.isConnected) return;
    const rect = point.block.getBoundingClientRect();
    scroll.scrollTop += rect.top - scroll.getBoundingClientRect().top - Math.max(point.offset, 24 - rect.height);
  }, [quiet]);
  useEffect(() => { if (editing) editorDialog.current?.showModal(); }, [editing]);
  useEffect(() => { if (image) imageDialog.current?.showModal(); }, [image]);

  const openSnapshot = useCallback((next: Snapshot) => {
    setSnapshot(next); setPreview(null); setManual(false); setUrl(canonicalSource(next.sourceUrl)); setFocused(""); setHighlight(""); setQuiet(false);
    const key = `shiye-reader-draft:${next.noteId}:${next.id}`;
    try {
      const stored = JSON.parse(draftStorage.getItem(key) || "null");
      const q: Quote | undefined = stored?.quote;
      const block = q && next.blocks.find(b => b.id === q.blockId && b.type !== "image");
      if (q && block && Number.isInteger(q.start) && Number.isInteger(q.end) && q.start >= 0 && q.end <= block.text.length &&
          q.text && block.text.slice(q.start, q.end) === q.text && typeof stored.thought === "string") {
        setQuote(q); setThought(stored.thought); setClipId(stored.clipId || crypto.randomUUID()); return;
      }
    } catch { setError("暂存内容读取失败。"); }
    setQuote(null); setThought(""); setClipId(crypto.randomUUID());
  }, []);
  const load = useCallback(async (id: string, signal?: AbortSignal) => {
    const data = await api<{ snapshot: Snapshot }>(`/api/reader?id=${encodeURIComponent(id)}${local ? "&noteId=" + encodeURIComponent(note.id) : ""}`);
    if (signal?.aborted) return;
    if (data.snapshot.noteId !== note.id) throw new Error("这份副本与当前笔记不匹配。");
    openSnapshot(data.snapshot);
  }, [local, note.id, openSnapshot]);
  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController(), { signal } = controller;
    api<{ snapshots: Saved[] }>(`/api/reader?noteId=${note.id}`).then(async data => {
      if (signal.aborted) return;
      setSaved(data.snapshots);
      const chosen = entry.snapshotId || (entry.source
        ? data.snapshots.find(s => canonicalSource(s.sourceUrl) === entry.source)?.id
        : data.snapshots[0]?.id);
      if (chosen) await load(chosen, signal);
    }).catch(e => { if (!signal.aborted) setError(e.message); }).finally(() => { if (!signal.aborted) setBusy(""); });
    return () => controller.abort();
  }, [note.id, entry, load]);
  useEffect(() => {
    if (!snapshot || dirtyPreview) return;
    const frame = requestAnimationFrame(() => {
      // Only seek when opening a snapshot. Saving or editing shouldn't move the reader.
      const article = articleRef.current;
      const mark = startClip && article?.querySelector(`[data-reader-mark~="${CSS.escape(startClip)}"]`);
      const block = startBlock && article?.querySelector(`[data-block="${CSS.escape(startBlock)}"]`);
      const margin = startClip && article?.querySelector(`[data-reader-clip="${CSS.escape(startClip)}"]`);
      const target = mark || block || margin;
      const pending = target && target.closest("details");
      if (pending) pending.open = true;
      if (target) target.scrollIntoView({ block: "center" });
      else if (article?.parentElement) article.parentElement.scrollTop = 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [snapshot, dirtyPreview, startClip, startBlock]);
  function writeDraft(nextQuote: Quote | null, nextThought: string, nextId = clipId) {
    if (!draftKey) return;
    try { draftStorage.setItem(draftKey, JSON.stringify({ quote: nextQuote, thought: nextThought, clipId: nextId })); }
    catch { setError("草稿暂时无法保存在本机，请先复制你的想法。"); }
  }
  function close() {
    if (busy) return;
    if ((dirtyPreview || manualText.trim()) && !window.confirm("这份正文还没有保存，关闭后需要重新解析或粘贴。关闭吗？")) return;
    onClose();
  }
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return; setBusy(label); setError(""); setMessage("");
    try { await action(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(""); }
  }
  async function parse() {
    if (local || feishu) { setManual(true); setError(""); return; }
    if (preview && !window.confirm("重新解析会替换尚未保存的预览，继续吗？")) return;
    await run("正在读取文章…", async () => {
      const data = await api<{ article: Article }>("/api/reader", { action: "preview", noteId: note.id, url });
      setPreview(data.article); setManual(false); saveId.current = crypto.randomUUID(); setMessage("先检查正文是否完整，再保存这份副本。");
    });
  }
  async function importFile(file: File) {
    if ((preview || manualText.trim()) && !window.confirm("导入文件会替换尚未保存的正文，继续吗？")) return;
    await run("正在读取正文文件…", async () => {
      if (file.size > 1000000) throw new Error("正文文件过大，请控制在 1 MB 以内。");
      const article = importOriginalFile(await file.text(), file.name, url, note.title);
      setPreview(article); setManual(false); setManualText(""); saveId.current = crypto.randomUUID();
      setMessage("文件已读入预览，尚未保存。请检查正文和来源后确认。");
    });
  }
  async function saveCopy() {
    if (!preview) return;
    await run(local ? "正在保存正文…" : "正在保存正文和配图…", async () => {
      const result = await api<{ snapshot: Snapshot }>("/api/reader", { action: "save", id: saveId.current, noteId: note.id, article: preview });
      openSnapshot(result.snapshot); setManaging(false); setManualText("");
      const list = await api<{ snapshots: Saved[] }>(`/api/reader?noteId=${note.id}`); setSaved(list.snapshots);
      setMessage("原文副本已保存。");
    });
  }
  function focusEntry(entry: MarginNote, target: "mark" | "note" = "mark") {
    setFocused(entry.clip.id); setHighlight(""); onFocusClip?.(entry.clip.id);
    const id = CSS.escape(entry.clip.id);
    const selector = target === "mark" ? `[data-reader-mark~="${id}"]` : `[data-reader-clip="${id}"]`;
    articleRef.current?.querySelector(selector)?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: target === "note" ? "nearest" : "center",
    });
  }
  function chooseQuote(q: Quote) {
    if (!snapshot || preview || readOnly || busy) return;
    setQuiet(false);
    if (q.text.length > 20000) { setError("一次最多摘录 20,000 字，请缩小选择范围。"); return; }
    if (quote && thought.trim() && (quote.blockId !== q.blockId || quote.start !== q.start || quote.end !== q.end)) {
      setError("先保存当前摘录下的想法，或点击「清空摘录」，再选择另一段。"); return;
    }
    const id = crypto.randomUUID(); setClipId(id); setQuote(q); setHighlight(q.blockId); writeDraft(q, thought, id); setError("");
    requestAnimationFrame(() => dialog.current?.querySelector(".reader-composer")?.scrollIntoView({ block: "nearest" }));
  }
  function captureSelection() {
    if (!snapshot || preview) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0), container = range.startContainer.nodeType === 1 ? range.startContainer as Element : range.startContainer.parentElement;
    const blockElement = container?.closest("[data-text-block]");
    if (!blockElement || !articleRef.current?.contains(blockElement) || !blockElement.contains(range.endContainer)) return;
    const block = snapshot.blocks.find(b => b.id === blockElement.getAttribute("data-text-block")); if (!block) return;
    const before = range.cloneRange(); before.selectNodeContents(blockElement); before.setEnd(range.startContainer, range.startOffset);
    let start = before.toString().length, end = start + range.toString().length;
    while (start < end && /\s/.test(block.text[start])) start++;
    while (end > start && /\s/.test(block.text[end - 1])) end--;
    if (end > start) chooseQuote({ blockId: block.id, start, end, text: block.text.slice(start, end) });
  }
  async function saveThought() {
    if (!snapshot || !quote) return;
    const target = snapshot, captured = quote, text = thought.trim(), id = clipId;
    await run("正在保存这条想法…", async () => {
      const clip = { id, text: captured.text, thought: text, sourceUrl: target.sourceUrl, sourceTitle: target.title.slice(0, 200), createdAt: new Date().toISOString(), videoTime: null, anchor: { snapshotId: target.id, blockId: captured.blockId, start: captured.start, end: captured.end } };
      let result: Note | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        const { notes } = await api<{ notes: Note[] }>("/api/notes");
        const current = notes.find(n => n.id === note.id); if (!current) throw new Error("找不到这篇笔记。");
        const response = await request("/api/notes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: note.id, revision: current.revision, action: "add_clip", clip }) });
        const data = await response.json() as { note: Note; error: string };
        if (response.ok) { result = data.note; break; }
        if (response.status !== 409 || attempt === 2) throw new Error(data.error || "保存没有完成，草稿已保留。");
      }
      if (!result) throw new Error("保存没有完成，草稿已保留。");
      onUpdate(result);
      if (result.clips.find(c => c.id === id)?.thought !== text) {
        const nextId = crypto.randomUUID(); setClipId(nextId); writeDraft(captured, text, nextId);
        throw new Error("上次保存已成功。你之后的修改仍在草稿中，再点保存会新增一条。");
      }
      setQuote(null); setThought(""); setHighlight(""); setClipId(crypto.randomUUID()); setFocused(id); onFocusClip?.(id);
      try { draftStorage.removeItem(draftKey); } catch { setError("已保存，但暂存内容未能清除。"); }
    });
  }
  function highlightedText(block: Block, marks: MarginNote[]) {
    if (quiet) return block.text;
    const pending = !preview && quote?.blockId === block.id ? quote : null;
    if (!marks.length && !pending) return block.text;
    // Split at every boundary so overlapping quotes never duplicate source text.
    const ranges = pending ? [...marks, pending] : marks;
    const bounds = [...new Set([0, block.text.length, ...ranges.flatMap(range => [range.start, range.end])])].sort((a,b) => a - b);
    return bounds.slice(0, -1).map((start, i) => {
      const end = bounds[i + 1], text = block.text.slice(start, end);
      const hits = marks.filter(m => m.start <= start && m.end >= end);
      const selected = hits.find(m => m.clip.id === focused);
      const entry = selected || hits[0];
      const drafting = pending && pending.start <= start && pending.end >= end;
      if (!entry) return drafting ? <mark key={start} className="reader-draft-mark">{text}</mark> : text;
      function activate() {
        const next = hits[(hits.indexOf(entry) + 1) % hits.length];
        focusEntry(selected ? next : entry, "note");
      }
      return <mark key={start} role="button" tabIndex={0} aria-pressed={!!selected}
        data-reader-mark={hits.map(m => m.clip.id).join(" ")} data-tone={entry.color}
        className={drafting ? "reader-draft-mark" : ""} title="查看页边笔记"
        onClick={() => { if (window.getSelection()?.isCollapsed !== false) activate(); }}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }}>{text}</mark>;
    });
  }

  function marginNote(clip: ReaderClip, entry?: MarginNote) {
    const selected = focused === clip.id;
    const title = clip.thought || clip.images?.length ? "我的想法" : "原文摘录";
    return <div className={`reader-linked-note${selected ? " active" : ""}`} data-reader-clip={clip.id}
      data-tone={entry?.color} key={clip.id} onClick={e => {
        if (entry && !(e.target as Element).closest("button,a,input,summary") && window.getSelection()?.isCollapsed !== false) focusEntry(entry);
      }}>
      <div className="reader-linked-head">
        {entry ? <button type="button" aria-pressed={selected} title="定位到对应原文" onClick={() => focusEntry(entry)}>{title}</button> : <span>{title}</span>}
        {!clip.undated && <time dateTime={clip.createdAt}>{formatDate(clip.createdAt)}</time>}
        {!readOnly && <button type="button" className="text-button reader-edit" disabled={!!busy} onClick={() => {
          if (hasTimelineDraft) { setError("请回到笔记，先保存或放弃正在编辑的记录。"); return; }
          try {
            const draft = JSON.parse(draftStorage.getItem(`shiye-reading-draft:${note.id}`) || "null");
            if (draft?.target && draft.target !== clip.id) {
              setError("这篇笔记还有其他暂存内容，请先回到笔记处理。"); return;
            }
          } catch { setError("无法读取暂存内容，请回到笔记编辑。"); return; }
          if (entry) { setFocused(clip.id); onFocusClip?.(clip.id); }
          setEditing(clip.id);
        }}>{clip.thought || clip.images?.length ? "修改" : "添加想法"}</button>}
      </div>
      {!entry && clip.text && <blockquote><Markdown>{clip.text}</Markdown></blockquote>}
      {clip.translation?.text && <blockquote><Markdown>{clip.translation.text}</Markdown></blockquote>}
      {clip.thought && <Markdown>{clip.thought}</Markdown>}
      {!!clip.images?.length && <div className="reader-thumbs">{clip.images.map(img =>
        <button key={img.key} aria-label={`放大图片：${img.name}`} onClick={() => setImage(img.key)}>
          <MediaImage loading="lazy" src={`/api/media?key=${encodeURIComponent(img.key)}`} alt={img.name}/>
        </button>)}</div>}
    </div>;
  }

  function composer(q: Quote) {
    return <form className="reader-composer" onSubmit={e => { e.preventDefault(); void saveThought(); }}>
      <div className="reader-composer-top">我的想法<button type="button" className="text-button" disabled={!!busy} onClick={() => {
        if (thought.trim() && !window.confirm("清空这段尚未保存的想法吗？")) return;
        setQuote(null); setThought(""); setHighlight(""); setError(""); writeDraft(null, "");
      }}>清空摘录</button></div>
      <blockquote>{q.text}</blockquote>
      <MarkdownTextarea aria-label="关于这段原文的想法" rows={4} maxLength={20000} value={thought} disabled={!!busy}
        onChange={e => { setThought(e.target.value); writeDraft(q, e.target.value); }} placeholder="这段话让我想到…"/>
      <MarkdownHelp/>
      <div className="reader-composer-actions"><small>{!error && "已自动暂存"}</small>
        <button className="primary compact" disabled={!!busy}><Check size={14}/>{thought.trim() ? "保存想法" : "保存摘录"}</button>
      </div>
    </form>;
  }

  function navigate(offset: number) {
    const i = focusIndex < 0 ? 0 : (focusIndex + offset + placed.length) % placed.length;
    if (placed[i]) focusEntry(placed[i]);
  }
  const versions = saved.filter(s => canonicalSource(s.sourceUrl) === url);
  function switchSource(next: string, version?: string) {
    if ((preview || manualText.trim()) && !window.confirm("切换来源会放弃未保存的正文，继续吗？")) return;
    setManualText(""); setError(""); setMessage("");
    const id = version || saved.find(s => canonicalSource(s.sourceUrl) === next)?.id;
    if (id) void run("正在打开副本…", () => load(id));
    else { setUrl(next); setPreview(null); setSnapshot(null); setManual(false); }
  }


  function passage(block: Block, marks: MarginNote[]) {
    const isTarget = !quiet && (highlight === block.id || (!focusChoice && startBlock === block.id && !marks.length));
    const Tag = block.type === "heading" ? "h2" : block.type === "code" ? "pre" : "p";
    return <div key={block.id} data-block={block.id} className={`reader-block block-${block.type} ${isTarget ? "focused" : ""}`}>
      {block.type === "image" ? <figure>
        {!preview && block.imageKey
          ? <MediaImage src={local ? `/api/media?key=${encodeURIComponent(block.imageKey)}` : `/api/reader/image?id=${snapshot!.id}&block=${block.id}`} alt={block.text || "原文配图"} loading="lazy"/>
          : <div className="reader-image-placeholder">
            <ImageOff size={20}/>
            <span>{local || !block.imageUrl ? "文字副本未包含这张配图，请到原网站查看" : preview ? "保存时将尝试一并保留配图" : "这张配图未能保存"}</span>
            {block.text && <small>{block.text}</small>}
          </div>}
        {block.imageUrl && <figcaption>{block.text || "原文配图"}</figcaption>}
      </figure> : <>
        <Tag data-text-block={block.id}>{highlightedText(block, marks)}</Tag>
        {!preview && !readOnly && <button className="reader-margin-note" disabled={!!busy} title="记下这段"
          aria-label={`记下第 ${Number(block.id.slice(2)) + 1} 段`}
          onClick={() => chooseQuote({ blockId: block.id, start: 0, end: block.text.length, text: block.text })}>
          <MessageSquarePlus size={15}/>
        </button>}
      </>}
    </div>;
  }
  const toolsOpen = !snapshot || !!preview || managing;
  // Continue the left column through adjacent unmarked paragraphs when a margin
  // contains several thoughts. The next highlighted paragraph starts a new row.
  const rows: Block[][] = [];
  for (const block of content?.blocks || []) {
    if (!rows.length || block.type === "heading" || byBlock.has(block.id) || block.id === quote?.blockId) rows.push([block]);
    else rows[rows.length - 1].push(block);
  }
  return <dialog ref={dialog} className="source-reader" style={typeStyle} aria-label="原文阅读" onCancel={e => {
    if (e.target === e.currentTarget) { e.preventDefault(); close(); }
  }}>
    <header className="reader-top">
      <button className="text-button reader-back" aria-label="关闭原文阅读" onClick={close} disabled={!!busy}><ArrowLeft size={16}/>回到笔记</button>
      <div className="reader-identity">
        <span className="mini-book"><NoteCover id={note.id} mini/></span>
        <span title={content?.title || note.title}>{content?.title || note.title}</span>
      </div>
      <div className="reader-top-actions">
        {!!placed.length && !quiet && <div className="reader-navigation" aria-label="页边笔记导航">
          <button className="icon-button" onClick={() => navigate(-1)} aria-label="上一条页边笔记"><ChevronUp size={15}/></button>
          <span>{focusIndex >= 0 ? `${focusIndex+1} / ${placed.length}` : `${placed.length} 条`}</span>
          <button className="icon-button" onClick={() => navigate(1)} aria-label="下一条页边笔记"><ChevronDown size={15}/></button>
        </div>}
        {content && <ReadingTypeButton/>}
        {snapshot && !preview && <button className="text-button" aria-expanded={managing} disabled={!!busy} onClick={() => setManaging(!managing)}>副本管理<ChevronDown size={13}/></button>}
        {snapshot && !preview && hasMargin && <button type="button" className="reader-quiet"
          title={quiet ? "显示页边笔记" : "专注阅读"} aria-label={quiet ? "显示页边笔记" : "专注阅读"}
          onClick={toggleQuiet}>
          {quiet ? <PanelRightOpen size={15}/> : <BookOpen size={15}/>}<span>{quiet ? "显示页边笔记" : "专注阅读"}</span>
        </button>}
      </div>
    </header>
    {(error || message || busy) && <div className={`reader-notice ${error ? "is-error" : ""}`} role={error ? "alert" : "status"}>
      {busy ? <><Loader2 size={14} className="spin"/>{busy}</> : error || message}
      {!busy && <button className="icon-button" aria-label="关闭提示" onClick={() => { setMessage(""); setError(""); }}><X size={14}/></button>}
    </div>}
    {toolsOpen && <div className={content ? "reader-management" : "reader-management is-empty"}>
      {!content && !busy && !manual && <div className="reader-empty">
        <span className="mini-book"><NoteCover id={note.id}/></span>
        <h2>{note.title || "原文副本"}</h2>
        <p>{local || feishu ? "粘贴正文或导入文件，开始阅读。" : "解析链接、粘贴正文或导入文件，开始阅读。"}</p>
      </div>}
      <div className="reader-controls">
        <label><Link2 size={14}/>
          <select aria-label="选择原文来源" value={url} disabled={!!busy} onChange={e => switchSource(e.target.value)}>
            {[...new Map([
              ...note.sources.map(s => [canonicalSource(s.url), s.label || s.url] as const),
              ...saved.map(s => [canonicalSource(s.sourceUrl), s.title] as const),
            ])].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {url && <a href={url} target="_blank" rel="noopener noreferrer">{feishu ? "飞书文档" : "原网站"}<ArrowUpRight size={13}/></a>}
        {versions.length > 1 && <select aria-label="副本版本" value={preview ? "" : snapshot?.id || ""} disabled={!!busy}
          onChange={e => switchSource(url, e.target.value)}>
          {preview && <option value="" disabled>正在预览</option>}
          {versions.map(s => <option key={s.id} value={s.id}>{formatDate(s.createdAt)}</option>)}
        </select>}
        {!local && !feishu && <button className="secondary compact" disabled={!!busy || !url} onClick={parse}>
          <RefreshCw size={13}/>{snapshot ? "重新解析" : "解析链接"}</button>}
        <button className="secondary compact" disabled={!!busy || !url} onClick={() => fileInput.current?.click()}>
          <Upload size={13}/>导入正文文件</button>
        <button className="text-button" disabled={!!busy} onClick={() => { setManual(!manual); setError(""); }}>
          {feishu ? "粘贴飞书正文" : "粘贴正文"}</button>
      </div>
      <input ref={fileInput} type="file" hidden accept=".txt,.md,.json" aria-label="选择正文文件" onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ""; if (file) void importFile(file);
      }}/>
      {manual && <form className="reader-manual" onSubmit={e => {
        e.preventDefault();
        void run("正在整理正文…", async () => {
          const result = await api<{ article: Article }>("/api/reader", { action: "manual", noteId: note.id, url, title: manualTitle, text: manualText });
          setPreview(result.article); setManual(false); saveId.current = crypto.randomUUID();
        });
      }}>
        {feishu && <p className="reader-import-help">先在飞书中复制正文，再粘贴到下方。若文档禁止复制，请联系文档所有者。</p>}
        <label>文章标题<input aria-label="原文标题" maxLength={300} value={manualTitle} onChange={e => setManualTitle(e.target.value)}/></label>
        <label>粘贴正文<textarea aria-label="粘贴原文内容" rows={5} maxLength={180000} value={manualText}
          onChange={e => setManualText(e.target.value)} placeholder="从你已打开的文章复制正文。空行会保留为段落。"/></label>
        <div><button className="primary compact" disabled={!!busy || !manualText.trim()}>预览正文</button></div>
      </form>}
    </div>}
    <div className="reader-scroll">
    {content && <>
      {preview && <div className="reader-preview-bar"><div><strong>原文预览</strong></div><button className="primary compact" disabled={!!busy} onClick={saveCopy}><Check size={15}/>保存原文副本</button>{snapshot && <button className="quiet-reader" disabled={!!busy} onClick={() => { setPreview(null); setMessage(""); }}>返回已保存副本</button>}</div>}
      <article ref={articleRef} className={`reader-paper${singleColumn ? " single-column" : ""}`} onMouseUp={captureSelection} onKeyUp={captureSelection}>
        <header className="reader-row reader-lead">
          <div className="reader-meta">
            <div className="reader-origin">
              <a href={content.sourceUrl} target="_blank" rel="noopener noreferrer">{host(content.sourceUrl)}<ArrowUpRight size={13}/></a>
              {content.byline && <span>{content.byline}</span>}
              {content.published && <span>{content.published}</span>}
              {local && "coverage" in content && content.coverage === "partial" && <span title={content.warnings.join("\n")}>正文可能不完整</span>}
            </div>
            <h1>{content.title}</h1>
          </div>
          {!singleColumn && <div className="reader-rail-title">
            <h2>页边笔记</h2><span>{placed.length} 条</span>
            {quote && !readOnly && <button className="text-button" onClick={() => articleRef.current?.querySelector(".reader-composer")?.scrollIntoView({block:"center"})}>继续写</button>}
          </div>}
        </header>
        {rows.map(([block, ...rest]) => {
          const marks = byBlock.get(block.id) || [];
          const pending = !readOnly && !preview && quote?.blockId === block.id ? quote : null;
          return <section key={block.id} className="reader-row">
            {passage(block, marks)}
            {(marks.length > 0 || pending) && <aside className="reader-thoughts" aria-label="这段原文的页边笔记">
              {pending && composer(pending)}
              {marks.map(entry => marginNote(entry.clip, entry))}
            </aside>}
            {rest.length > 0 && <div className="reader-following">{rest.map(b => passage(b, []))}</div>}
          </section>;
        })}
        <footer className="reader-end">
          {!preview && unplaced.length > 0 && <details className="reader-unplaced">
            <summary>未定位到正文的记录 · {unplaced.length} 条</summary>
            {unplaced.map(clip => marginNote(clip))}
          </details>}
          {!preview && (note.summary || note.thought) && <details>
            <summary>原来的要点与想法</summary><Markdown>{note.summary}</Markdown><Markdown>{note.thought}</Markdown>
          </details>}
          <details>
            <summary>{content.method === "manual" ? "手动粘贴的正文副本" : content.method === "import" ? "从文件导入的正文副本" : "提取后的正文副本"}{!preview && snapshot && ` · ${formatDate(snapshot.createdAt)}`}</summary>
            {content.warnings.map((w,i) => <p key={i}>{w}</p>)}
            {!preview && <button className="text-button" onClick={() => { const blob = new Blob([snapshotText(snapshot!)], { type: "text/markdown;charset=utf-8" }), href = URL.createObjectURL(blob), a = document.createElement("a"); a.href = href; a.download = `${content.title.slice(0, 60).replace(/[\\/:*?"<>|]/g, "-")}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(href), 10000); }}><ArrowDownToLine size={14}/>导出这份正文</button>}
          </details>
        </footer>
      </article>
    </>}
    </div>
    {editing && <dialog className="reader-editor modal" ref={editorDialog} aria-label="编辑页边笔记" onCancel={e => {
      e.preventDefault();
      if (!editorDialog.current?.querySelector(".reading-editor-actions button[type=button]:disabled")) setEditing("");
    }}>
      <ReadingTimeline key={editing} note={note} editTarget={editing} onUpdate={onUpdate} onPreview={setImage}
        onAnchor={clip => { const entry = placed.find(m => m.clip.id === clip.id); if (entry) { setEditing(""); focusEntry(entry); } }}
        onClose={() => setEditing("")}/>
    </dialog>}
    {image && <dialog className="reader-lightbox" ref={imageDialog} aria-label="查看图片" onCancel={e => { e.preventDefault(); setImage(""); }}>
      <button className="icon-button" aria-label="关闭图片" onClick={() => setImage("")}><X size={20}/></button>
      <MediaImage src={`/api/media?key=${encodeURIComponent(image)}`} alt="笔记配图"/>
    </dialog>}
  </dialog>;
}
