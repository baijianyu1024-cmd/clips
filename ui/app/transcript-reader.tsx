"use client";
import {request} from "./client-runtime";
import Markdown from "./markdown";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Download, Search } from "lucide-react";
import type { TranscriptAssist } from "@/lib/transcript-assist-model";
import { transcriptText, overviewClip } from "@/extension/youtube.js";
import type { Note } from "./model";
import type { Transcript } from "@/lib/transcript-model";
import { youtubeUrl } from "@/extension/youtube.js";
import NoteCover from "./note-cover";
import ReadingTypeButton, { useReadingType } from "./reading-type";
import "./source-reader.css";
import "./transcript-reader.css";

const pageSize = 80;
const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export default function TranscriptReader({ note, snapshotId, from, to, onClose, onUpdate }: { note: Note; onUpdate: (note: Note) => void; snapshotId: string; from?: number; to?: number; onClose: () => void }) {
  const noteId = note.id;
  const typeStyle = useReadingType();
  const lines = useRef<HTMLOListElement>(null);
  const languageAnchor = useRef<HTMLElement | null>(null);
  const [adding, setAdding] = useState(false), [saveMessage, setSaveMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [snapshot, setSnapshot] = useState<Transcript | null>(null), [error, setError] = useState("");
  const [query, setQuery] = useState(""), [page, setPage] = useState(Math.floor((from ?? 0) / pageSize));
  const [assist, setAssist] = useState<TranscriptAssist>({ overview: null, translations: {}, quoteTranslations: {} });
  const [tab, setTab] = useState("transcript"), [mode, setMode] = useState("original");
  const [focus, setFocus] = useState<{ from: number; to: number } | null>(from === undefined ? null : { from, to: to ?? from });
  const [retry, setRetry] = useState(0);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    request(`/api/transcripts?note=${noteId}&id=${snapshotId}`, { cache: "no-store", signal: controller.signal }).then(async r => {
      const data = await r.json() as { snapshot: Transcript; assist?: TranscriptAssist; error?: string };
      if (controller.signal.aborted) return;
      if (!r.ok) throw new Error(data.error || "无法打开字幕，请重试。");
      setSnapshot(data.snapshot);
      setAssist(data.assist || { overview: null, translations: {}, quoteTranslations: {} });
      if (from === undefined && data.assist?.overview) setTab("overview");
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [noteId, snapshotId, retry, from]);

  const { overview, translations } = assist;
  const search = query.trim().toLocaleLowerCase();
  const matches = (snapshot?.segments || []).map((s, i) => ({ ...s, i })).filter(s =>
    !search || (mode !== "zh" && s.text.toLocaleLowerCase().includes(search))
      || (mode !== "original" && translations[s.i]?.text.toLocaleLowerCase().includes(search)));
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  const added = note.clips.some(c => c.id === overview?.id);
  useEffect(() => {
    if (!lines.current) return;
    const target = !search && focus && lines.current.querySelector(`[data-segment="${focus.from}"]`);
    if (target) target.scrollIntoView({ block: "center" });
    else lines.current.scrollTop = 0;
  }, [snapshot, focus, search, current, tab]);
  function jump(start: number, end = start) {
    setTab("transcript"); setQuery(""); setPage(Math.floor(start / pageSize));
    setFocus({ from: start, to: end });
  }
  function switchLanguage(value: string) {
    if (mode === value) return;
    // Keep the line being read visible when bilingual rows grow on a narrow screen.
    if (lines.current && !search && lines.current.scrollTop > 0) {
      const rect = lines.current.getBoundingClientRect();
      const middle = rect.top + rect.height / 2;
      languageAnchor.current = Array.from(lines.current.querySelectorAll<HTMLElement>("[data-segment]"))
        .find(line => line.getBoundingClientRect().bottom >= middle) || null;
    }
    setMode(value);
    if (search) setPage(0);
  }
  useLayoutEffect(() => {
    languageAnchor.current?.scrollIntoView({ block: "center" });
    languageAnchor.current = null;
  }, [mode]);
  async function addOverview() {
    if (!snapshot || !assist.overview || adding) return;
    setAdding(true); setSaveMessage("");
    const clip = overviewClip(assist.overview, snapshot);
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await request("/api/notes", { cache: "no-store" });
        const latest = await response.json() as { notes: Note[]; error?: string };
        if (!response.ok) throw new Error(latest.error || "无法读取笔记，请重试。");
        const current = (latest.notes as Note[]).find(n => n.id === noteId);
        if (!current) throw new Error("找不到这篇笔记。");
        const saved = await request("/api/notes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: noteId, revision: current.revision, action: "add_clip", clip }) });
        const data = await saved.json() as { note: Note; error?: string };
        if (saved.status === 409 && attempt < 2) continue;
        if (!saved.ok) throw new Error(data.error || "保存失败，请重试。");
        onUpdate(data.note); setSaveMessage("已添加到随读记录。"); break;
      }
    } catch (e) { setSaveMessage((e as Error).message); }
    finally { setAdding(false); }
  }
  function download() {
    if (!snapshot) return;
    const blob = new Blob([JSON.stringify({ ...snapshot, assist }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = `youtube-${snapshot.videoId}-transcript.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <dialog ref={dialog} className="transcript-reader" style={typeStyle} onCancel={onClose} aria-label="视频字幕上下文">
    <header className="reader-top">
      <button className="text-button reader-back" aria-label="关闭字幕" onClick={onClose}><ArrowLeft size={16}/>回到笔记</button>
      <div className="reader-identity">
        <span className="mini-book"><NoteCover id={note.id} mini/></span>
        <span title={snapshot?.title || note.title}>{snapshot?.title || note.title}</span>
      </div>
      {snapshot && <div className="reader-top-actions">
        <ReadingTypeButton/>
        <button className="text-button" onClick={download} aria-label="导出阅读资料"><Download size={14}/>导出</button>
        <a className="text-button" href={youtubeUrl(snapshot.videoId)} target="_blank" rel="noopener noreferrer">原视频<ArrowUpRight size={14}/></a>
      </div>}
    </header>
    {error ? <div className="transcript-error" role="alert">{error}<button className="secondary" onClick={() => { setError(""); setRetry(v => v + 1); }}>重试打开</button></div>
      : !snapshot ? <p className="transcript-loading" role="status">正在打开字幕副本…</p> : <>
      <div className="reader-view-tabs" role="tablist" aria-label="视频阅读内容">
        <button role="tab" aria-selected={tab === "overview"} onClick={() => setTab("overview")}>概览</button>
        <button role="tab" aria-selected={tab === "transcript"} onClick={() => setTab("transcript")}>字幕</button>
        <small>{snapshot.language} · {snapshot.segmentCount} 段</small>
      </div>
      {tab === "overview" ? <div className="reader-overview" role="tabpanel" aria-label="概览">
        <h2>{snapshot.title || note.title}</h2>
        {overview ? <>
          <div className="reader-overview-heading">
            <small>AI 概览 · {overview.model}</small>
            <button className="text-button" disabled={adding || note.archived || !!note.deletedAt || added}
              onClick={() => void addOverview()} title="把概览保存为可编辑的随读记录">
              {added ? "已添加到笔记" : adding ? "正在保存…" : "＋ 添加到笔记"}
            </button>
          </div>
          {saveMessage && !added && <p className="hint" role="status">{saveMessage}</p>}
          <Markdown className="prose">{overview.summary}</Markdown>
          {!!overview.chapters.length && <h3>章节导航</h3>}
          {overview.chapters.map(c => {
            const segment = snapshot.segments[c.from];
            if (!segment) return null;
            return <div className="reader-chapter" key={c.from}>
              <a target="_blank" rel="noopener noreferrer" title="在视频中播放" href={youtubeUrl(snapshot.videoId, segment.start)}>
                <time>{stamp(segment.start)}</time><ArrowUpRight size={12}/>
              </a>
              <button onClick={() => jump(c.from)} title="定位到章节字幕">
                <strong>{c.title}</strong><span>{c.summary}</span><ArrowRight size={15}/>
              </button>
            </div>;
          })}
          {!!overview.quotes.length && <h3>关键原话</h3>}
          {overview.quotes.map((q, i) => {
            if (!snapshot.segments[q.from] || !snapshot.segments[q.to]) return null;
            const translation = assist.quoteTranslations?.[`${q.from}:${q.to}`]?.text;
            const parts = snapshot.segments.slice(q.from, q.to + 1).map((_, j) => translations[q.from + j]?.text);
            return <div className="reader-key-quote" key={i}>
              <blockquote dir="auto">{transcriptText(snapshot.segments,q.from,q.to)}</blockquote>
              <div className="reader-translation">
                {translation || parts.some(Boolean)
                  ? <><small>中文 · AI 译文</small><p>{translation || parts.map(text => text || "〔待翻译〕").join("\n")}</p></>
                  : <small>可在插件的字幕概览中补全中文译文。</small>}
              </div>
              <button className="text-button" onClick={() => jump(q.from, q.to)}>查看 {stamp(snapshot.segments[q.from].start)} 的字幕<ArrowRight size={14}/></button>
            </div>;
          })}
        </> : <p className="hint">可在 Clips 侧栏的字幕页生成概览。</p>}
      </div> : <>
        <div className="transcript-reader-tools">
          <div className="reader-language-modes" role="group" aria-label="字幕显示方式">
            {[["original", "原文"], ["bilingual", "双语"], ["zh", "中文"]].map(([value,label]) =>
              <button key={value} aria-pressed={mode === value} onClick={() => switchLanguage(value)}>{label}</button>)}
          </div>
          {mode !== "original" && <small>AI 译文 · {Object.keys(translations).length} / {snapshot.segmentCount}</small>}
          <label><Search size={15}/><input type="search" aria-label="搜索字幕内容" placeholder="搜索字幕" value={query}
            onChange={e => { setQuery(e.target.value); setPage(0); }}/></label>
        </div>
        <ol ref={lines} className={`transcript-reader-lines ${mode}`} aria-label="字幕">
          {matches.slice(current * pageSize, (current + 1) * pageSize).map(s =>
            <li key={s.i} data-segment={s.i} className={focus && s.i >= focus.from && s.i <= focus.to ? "quoted" : ""}>
              <a href={youtubeUrl(snapshot.videoId, s.start)} target="_blank" rel="noopener noreferrer"
                title={`在视频中打开 ${stamp(s.start)}`}>{stamp(s.start)}<ArrowUpRight size={12}/></a>
              <div>
                {mode !== "zh" && <p dir="auto">{s.text}</p>}
                {mode !== "original" && (translations[s.i]
                  ? <p className="reader-translation">{translations[s.i].text}</p>
                  : <small>待翻译</small>)}
              </div>
            </li>)}
          {!matches.length && <li className="transcript-no-match">没有找到匹配的字幕。</li>}
        </ol>
        <footer>
          {focus ? <button className="text-button" onClick={() => jump(focus.from, focus.to)}>回到摘录位置</button>
            : <small>{search ? `${matches.length} 段匹配` : `保存于 ${new Date(snapshot.createdAt).toLocaleDateString("zh-CN")}`}</small>}
          <div>
            <button className="text-button" disabled={!current} onClick={() => setPage(current - 1)}>上一页</button>
            <span>{matches.length ? current + 1 : 0} / {pages}</span>
            <button className="text-button" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</button>
          </div>
        </footer>
      </>}
    </>}
  </dialog>;
}
