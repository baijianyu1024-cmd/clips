"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, MessageSquareText, MoreHorizontal, Star } from "lucide-react";
import { draftStorage } from "./client-runtime";
import { kinds, type Note } from "./model";
import type { LibraryRecord } from "./library-records";
import { formatPublicationMonth } from "./publication-month";
import NoteCover from "./note-cover";
import { useChangeCover } from "./cover-button";
import { lastPassage } from "./reading-bookmark";
import "./library-desk-shelf.css";

type ShelfProps = {
  notes: Note[];
  records: LibraryRecord[];
  limit: number;
  section: "reading" | "read";
  reversed?: boolean;
  busy: boolean;
  onStar: (note: Note) => void;
  onOpen: (note: Note, clipId?: string, sequence?: string[]) => void;
  onEdit: (note: Note) => void;
  onDelete: (note: Note) => void;
};

function shelfTitle(note: Note) {
  if (note.title.trim()) return note.title;
  const source = note.sources[0];
  if (source?.label) return source.label;
  if (source?.url) {
    try { return new URL(source.url).hostname; } catch {}
  }
  return "未命名笔记";
}

function activityLabel(date: string) {
  const at = new Date(date);
  const now = new Date();
  if (Number.isNaN(at.getTime())) return "";
  if (at.toDateString() === now.toDateString()) {
    return "今天 " + at.toLocaleTimeString("zh-CN", {hour: "2-digit", minute: "2-digit", hour12: false});
  }
  return at.toLocaleDateString("zh-CN", {year: at.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "short", day: "numeric"});
}

function ShelfCard({ note, onOpen, status, stamp, stampLabel, lastRead = false }: {
  note: Note; onOpen: (note: Note) => void; status: string; stamp: string; stampLabel: string; lastRead?: boolean;
}) {
  const title = shelfTitle(note);
  const tags = note.tags.join(" / ");
  const published = formatPublicationMonth(note.published);
  const date = activityLabel(stamp);
  return <button type="button" className="shelf-card" aria-label={`打开《${title}》`} onClick={() => onOpen(note)}>
    <span className="shelf-card-top"><span>{kinds[note.kind]}</span>{published && <span className="shelf-published" title={`发布于 ${published}`}><span className="shelf-publication-prefix">发布于 </span>{published}</span>}</span>
    <strong className="shelf-title" title={title}>{title}</strong>
    <span className="shelf-footer">{tags && <span className="shelf-tags" title={tags}>{tags}</span>}
      <span className="shelf-status" data-last-read={lastRead}>{status}</span>
      {date && <time dateTime={stamp} title={stamp} className="shelf-stamp">{stampLabel} {date}</time>}
    </span>
  </button>;
}

export function StoredShelf({ notes, deleted, onOpen, onRestore, busy }: {
  notes: Note[]; deleted: boolean; onOpen: (note: Note) => void; onRestore: (note: Note) => void; busy: boolean;
}) {
  return <section className="library-shelf" aria-label={deleted ? "已删除笔记" : "已归档笔记"}>
    <div className="shelf-grid">{notes.map(note => <article className="shelf-item" key={note.id}>
      <ShelfCard note={note} onOpen={onOpen} status={deleted ? "已删除" : "已归档"}
        stamp={deleted ? note.deletedAt || note.updatedAt : note.updatedAt} stampLabel={deleted ? "删除" : "更新"}/>
      <button className="shelf-more shelf-restore" type="button" disabled={busy} onClick={() => onRestore(note)}
        aria-label={`${deleted ? "恢复" : "取消归档"}《${shelfTitle(note)}》`}>{deleted ? "恢复" : "取消归档"}</button>
    </article>)}</div>
  </section>;
}

function ReadingBook({ note, last, count, stamp, onOpen }: {
  note: Note; last: boolean; count: number; stamp: string; onOpen: ShelfProps["onOpen"];
}) {
  const title = shelfTitle(note);
  const month = formatPublicationMonth(note.published);
  const clip = lastPassage(note);
  const position = note.readingPosition;
  const video = position?.videoTime ?? (note.kind === "video" ? clip?.videoTime : null);
  const percent = position && video == null && note.kind !== "video" ? Math.round(position.ratio * 100) : null;
  const excerpt = clip?.text.trim();
  const videoLabel = video != null && Math.floor(video / 60) + ":" + String(Math.floor(video % 60)).padStart(2, "0");
  return <button type="button" className="reading-book" aria-label={`继续阅读《${title}》`} onClick={() => onOpen(note, clip?.id)}>
    <span className="book-art"><NoteCover note={note}/>
      <span className="book-ribbon"/>
      {excerpt && <span className="book-peek"><span>{excerpt.slice(0, 220)}</span></span>}
    </span>
    <span className="book-name" title={[title, month && `发布于 ${month}`, ...note.tags].filter(Boolean).join(" · ")}>{title}</span>
    <span className="book-meta">
      {percent !== null ? <><span className="book-progress"><i style={{width: percent + "%"}}/></span>{percent}%</>
        : videoLabel ? <span>上次播放 {videoLabel}</span> : <span>{count ? count + " 条记录" : kinds[note.kind]}</span>}
      <time data-last-read={last} dateTime={stamp}>{last ? "上次阅读" : activityLabel(stamp)}</time>
    </span>
  </button>;
}

export default function LibraryShelf({ notes, records, section, limit, onOpen, onEdit, onDelete, busy, onStar, reversed }: ShelfProps) {
  const stats = useMemo(() => {
    const byNote = new Map<string, { count: number; latest?: string }>();
    for (const row of records) {
      const entry = byNote.get(row.note.id) || { count: 0, latest: row.at };
      entry.count++;
      byNote.set(row.note.id, entry);
    }
    return byNote;
  }, [records]);
  const [lastId, setLastId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    if (section !== "reading") return;
    function readLastOpened() {
      try { setLastId(draftStorage.getItem("clips-library-last-reading")); } catch {}
    }
    readLastOpened();
    window.addEventListener("storage", readLastOpened);
    return () => window.removeEventListener("storage", readLastOpened);
  }, [section]);
  const changeCover = useChangeCover();
  const [menuId, setMenuId] = useState<string | null>(null);
  const activeCard = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!menuId) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !activeCard.current?.contains(event.target)) setMenuId(null);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [menuId]);
  function closeActions() {
    activeCard.current?.querySelector<HTMLButtonElement>(".shelf-more")?.focus();
    setMenuId(null);
  }

  const reading = section === "reading";
  const entries = notes.filter(n => n.status === section);
  if (!entries.length) return null;
  function activity(n: Note) { return stats.get(n.id)?.latest || n.createdAt; }
  function lastRead(n: Note) { return n.readingPosition?.updatedAt || activity(n); }
  entries.sort((a,b) => reading ? lastRead(b).localeCompare(lastRead(a))
    : (reversed ? -1 : 1) * activity(b).localeCompare(activity(a)));
  const index = entries.findIndex(n => n.id === lastId);
  if (reading && index > 0) entries.unshift(...entries.splice(index, 1));
  const first = entries[0];
  const openFromShelf = (note: Note, clipId?: string) => onOpen(note, clipId, entries.map(n => n.id));
  const visible = entries.slice(0, reading && !showAll ? 3 : limit);
  return <section className={reading ? "continue-shelf" : "finished-shelf"} aria-label={reading ? "继续阅读" : "已读完"}>
    {reading && <header className="continue-heading">
      <h2>继续阅读</h2><span>{entries.length}</span>
      <div/>
      {entries.length > 3 && <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
        {showAll ? "收起" : "展开全部"}<ChevronDown size={13}/></button>}
      <button type="button" onClick={() => openFromShelf(first, lastPassage(first)?.id)}>回到上次<ArrowUpRight size={15}/></button>
    </header>}
    <div className={reading ? "reading-books" : "finished-books"}>{visible.map(note => {
        const title = shelfTitle(note);
        const stamp = reading ? lastRead(note) : activity(note);
        const count = stats.get(note.id)?.count || 0;
        const active = menuId === note.id;
        const publication = formatPublicationMonth(note.published);
        const description = [kinds[note.kind], publication && "发布于 " + publication, ...note.tags].filter(Boolean).join(" · ");
        return <article key={note.id} ref={active ? activeCard : undefined} className="shelf-item" data-menu-open={active}
          onBlur={event => { if (active && !event.currentTarget.contains(event.relatedTarget)) setMenuId(null); }}
          onKeyDown={event => { if (event.key === "Escape" && active) closeActions(); }}>
          {reading ? <ReadingBook note={note} count={count} last={lastId === note.id} stamp={stamp} onOpen={openFromShelf}/> :
            <button type="button" className="finished-book" onClick={() => openFromShelf(note)} aria-label={`打开《${title}》`}>
              <span className="mini-book"><NoteCover note={note} mini/></span>
              <span className="finished-title" title={title + "\n" + description}>{title}</span>
              <span className="finished-count" title={count + " 条记录"}>{count > 0 && <><MessageSquareText size={14}/>{count}</>}</span>
              <time title={stats.get(note.id)?.latest ? "最近记录" : "收藏于"} dateTime={stamp}>{activityLabel(stamp)}</time>
            </button>}
          {!reading && <button type="button" className="book-star" disabled={busy} aria-pressed={note.starred}
            aria-label={`${note.starred ? "取消星标" : "添加星标"}《${title}》`} onClick={() => onStar(note)}>
            <Star size={16} fill={note.starred ? "#ffcf87" : "none"}/></button>}
          <button type="button" className="shelf-more" aria-expanded={active}
            aria-controls={active ? `shelf-actions-${note.id}` : undefined}
            aria-label={`《${title}》更多操作`} onClick={() => setMenuId(active ? null : note.id)}>
            <MoreHorizontal size={16} aria-hidden="true"/>
          </button>
          {active && <div id={`shelf-actions-${note.id}`} className="shelf-actions" role="group" aria-label={`《${title}》快捷操作`}>
            {reading && <button type="button" disabled={busy} onClick={() => { closeActions(); onStar(note); }}>{note.starred ? "取消星标" : "添加星标"}</button>}
            <button type="button" className="shelf-edit" onClick={() => { closeActions(); onEdit(note); }}>编辑基础信息</button>
            <button type="button" disabled={busy} onClick={() => { closeActions(); changeCover(note); }}>更换封面</button>
            <button type="button" className="shelf-delete" onClick={() => { closeActions(); onDelete(note); }}>删除</button>
          </div>}
        </article>;
      })}</div>
  </section>;
}
