"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Archive, ArrowDownToLine, Library, Paperclip, Star, FolderOpen, Inbox, Layers3, MessagesSquare, PanelLeftClose, PanelLeftOpen, Tags, Plus, RotateCcw, Trash2, type LucideIcon } from "lucide-react";
import { draftStorage, isLocalLibrary, openStorage, pageURL } from "./client-runtime";
import type { Note } from "./model";
import { tagKey } from "./tag-model";
import "./desk-shell.css";

type Collection = "all" | "inbox" | "archive" | "trash";
type SidebarProps = {
  notes: Note[];
  tags: string[];
  view: Collection | "learn";
  tag?: string;
  onNavigate?: (view: Collection) => void;
  onTag?: (tag: string) => void;
  stars?: boolean;
  onStars?: () => void;
  onTags?: () => void;
  onData?: () => void;
};

const compactKey = "clips-sidebar-compact";
function getCompact() {
  try { return draftStorage.getItem(compactKey) === "1"; } catch { return false; }
}
function subscribeWidth(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("clips:sidebar-width", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("clips:sidebar-width", notify);
  };
}
export default function Sidebar({ notes, tags, view, tag = "", stars, onStars, onNavigate, onTag, onTags, onData }: SidebarProps) {
  const local = isLocalLibrary();
  const stored = useSyncExternalStore(subscribeWidth, getCompact, () => false);
  const [temporary, setTemporary] = useState<boolean>();
  const compact = temporary ?? stored;
  function toggleWidth() {
    try {
      draftStorage.setItem(compactKey, compact ? "0" : "1");
      window.dispatchEvent(new Event("clips:sidebar-width"));
      setTemporary(undefined);
    } catch { setTemporary(!compact); }
  }
  const toggleLabel = compact ? "展开导航" : "收起导航";
  const settingsLabel = local ? "阅读设置" : "浏览器插件";
  const current = view === "all" && tag ? "tag" : stars && view === "all" ? "stars" : view;
  const activeNotes = notes.filter(note => !note.deletedAt && !note.archived);
  const inboxCount = activeNotes.filter(note => note.status === "inbox").length;
  const go = (path: string) => window.location.assign(pageURL(path));
  function collectionButton(value: Collection, label: string, Icon: LucideIcon, count?: number) {
    const selected = current === value;
    return <button aria-label={label} title={label} aria-current={selected ? "page" : undefined}
      className={selected ? "nav-item active" : "nav-item"} onClick={() => onNavigate ? onNavigate(value) : go(`/?view=${value}`)}>
      <Icon size={18}/><span>{label}</span>{!!count && <span className="nav-count">{count}</span>}
    </button>;
  }
  return <aside className="sidebar" data-compact={compact}>
    <div className="rail-heading">
      <a className="brand" href={pageURL("/")} aria-label="Clips首页">
        <Paperclip size={22} strokeWidth={2.6} aria-hidden="true"/><span>Clips</span>
      </a>
      <button type="button" className="rail-toggle" onClick={toggleWidth} title={toggleLabel}
        aria-label={toggleLabel} aria-expanded={!compact}>
        {compact ? <PanelLeftOpen size={16}/> : <PanelLeftClose size={16}/>}
      </button>
    </div>
    <nav aria-label="笔记导航">
      {collectionButton("all", "笔记库", Library, activeNotes.length - inboxCount)}
      {collectionButton("inbox", "待阅读", Inbox, inboxCount)}
      <button className={current === "stars" ? "nav-item active" : "nav-item"} aria-current={current === "stars" ? "page" : undefined}
        onClick={() => onStars ? onStars() : go("/?stars=1")} title="星标" aria-label="星标"><Star size={17}/><span>星标</span></button>
      <a className={current === "learn" ? "nav-item active" : "nav-item"} href={pageURL("/learn")} title="对话" aria-label="对话"
        aria-current={current === "learn" ? "page" : undefined}><MessagesSquare size={18}/><span>对话</span></a>
      <button type="button" className={current === "tag" ? "nav-item rail-tags active" : "nav-item rail-tags"}
        onClick={toggleWidth} aria-label="展开标签" title={tag || "展开标签"}><Tags size={17}/></button>
    </nav>
    <div className="topics">
      <div className="sidebar-label">标签 <button className="manage-tags-link" aria-label="管理标签"
        onClick={() => onTags ? onTags() : go("/?manage=tags")}>管理</button></div>
      {tags.length ? tags.map(name => {
        const selected = current === "tag" && tagKey(tag) === tagKey(name);
        return <button key={name} title={name} aria-current={selected ? "page" : undefined}
          className={selected ? "topic selected" : "topic"} onClick={() => onTag ? onTag(name) : go(`/?tag=${encodeURIComponent(name)}`)}>
          <span className="tag-bead" aria-hidden="true" style={{backgroundColor: ["#cc9747","#528c77","#7490b8","#c78269","#8d80b2"][name.charCodeAt(0) % 5]}}/>{name}
        </button>;
      }) : <p className="topic-hint">暂无标签</p>}
    </div>
    <div className="sidebar-bottom">
      <a className="nav-item" href={pageURL("/extension-bridge")} title={settingsLabel} aria-label={settingsLabel}><Layers3 size={17}/><span>{settingsLabel}</span></a>
      {collectionButton("archive", "已归档", Archive)}
      {collectionButton("trash", "已删除", Trash2)}
      <button className="nav-item" title="导入与导出" aria-label="导入与导出" onClick={() => onData ? onData() : go("/?manage=data")}>
        <ArrowDownToLine size={17}/><span>导入与导出</span>
      </button>
      {local && <button className="nav-item" title="资料库与备份" aria-label="资料库与备份" onClick={openStorage}>
        <FolderOpen size={17}/><span>资料库与备份</span>
      </button>}
      <div className="personal"><span className="avatar">{local ? "C" : "K"}</span>
        <div>我的笔记<small>{local ? "本地文件夹" : "仅自己可见"}</small></div><span className="status-dot" title="私人笔记空间"/>
      </div>
    </div>
  </aside>;
}

export function MobileNavigation({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    dialog?.showModal();
    const wide = window.matchMedia("(min-width: 651px)");
    const onResize = () => { if (wide.matches) dialog?.close(); };
    wide.addEventListener("change", onResize);
    return () => wide.removeEventListener("change", onResize);
  }, [open]);
  return <>
    <button type="button" className="desk-nav-toggle" aria-label="资料库导航" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}><PanelLeftOpen size={18}/></button>
    {open && <dialog ref={ref} className="desk-navigation" aria-label="资料库导航" onClose={() => setOpen(false)}
      onClick={e => { if (e.target === e.currentTarget || (e.target instanceof Element && e.target.closest("button,a"))) ref.current?.close(); }}>
      {children}
    </dialog>}
  </>;
}

export function DeskHeader({ title, navigation, count, onRefresh, onCreate, tools }: {
  title: string; navigation: ReactNode; tools?: ReactNode; count?: string; onRefresh?: () => void; onCreate?: () => void;
}) {
  return <header className="library-heading">
    <div className="library-heading-title">
      <MobileNavigation>{navigation}</MobileNavigation>
      <h1 title={title}>{title}</h1>
      {count && <span className="library-overview" aria-live="polite">{count}</span>}
    </div>
    {tools}
    <div className="library-heading-actions">
      {onRefresh && <button type="button" className="icon-button desk-refresh" title="刷新笔记" aria-label="刷新笔记" onClick={onRefresh}><RotateCcw size={15}/></button>}
      {onCreate && <button type="button" className="primary compact library-add" onClick={onCreate}><Plus size={15}/>新建笔记</button>}
    </div>
  </header>;
}
