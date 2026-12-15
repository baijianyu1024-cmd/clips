"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, MessagesSquare, Star } from "lucide-react";
import { renderRecordPreview } from "@/extension/markdown.js";
import { MediaImage, pageURL } from "./client-runtime";
import { CoverButton } from "./cover-button";
import DeleteRecord from "./delete-record";
import type { LibraryRecord } from "./library-records";
import Markdown from "./markdown";
import { titleOf, type Note } from "./model";
import { formatPublicationMonth } from "./publication-month";
import "./library-record-feed.css";

type FeedProps = {
  records: LibraryRecord[];
  onOpen: (record: LibraryRecord) => void;
  onUpdate: (note: Note) => void;
  busy: boolean;
  onStar: (note: Note) => void;
  editing: string | null;
  onEdit: (key: string | null) => void;
  renderEditor: (record: LibraryRecord) => ReactNode;
  onPreview: (key: string) => void;
};

const fullDate = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric" });
const clockTime = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const monthDay = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "short" });

export default function RecordFeed({ records, onOpen, onUpdate, editing, onEdit, renderEditor, onPreview, onStar, busy }: FeedProps) {
  const year = new Date().getFullYear();
  const days = new Map<string, { date: Date | null; records: LibraryRecord[] }>();
  for (const record of records) {
    const at = Date.parse(record.at || "");
    const date = Number.isFinite(at) ? new Date(at) : null;
    const label = date ? fullDate.format(date) : "时间未记录";
    const group = days.get(label);
    if (group) group.records.push(record);
    else days.set(label, { date, records: [record] });
  }

  return <div className="record-feed">
    {Array.from(days, ([label, group]) => <section className="record-day" key={label} aria-label={label}>
      <h2 className="record-day-heading">
        {group.date?.getFullYear() === year ? monthDay.format(group.date) : label}
        {group.date && <small>{weekday.format(group.date)}</small>}
      </h2>
      {group.records.map((record, index) => {
        const { note } = record;
        // Only collapse adjacent headers. Moving a record across another note would change the timeline.
        const first = note.id !== group.records[index - 1]?.note.id;
        const title = titleOf(note);
        const published = first && formatPublicationMonth(note.published);
        const isEditing = editing === record.key;
        const metadata = <>
          <span className="record-kind">{record.label}</span>
          {group.date && record.at && <time dateTime={record.at}>{clockTime.format(new Date(record.at))}</time>}
        </>;
        const actions = <div className="record-actions">
          {!isEditing && <button className="library-edit" type="button" onClick={() => onEdit(record.key)}>编辑</button>}
          <DeleteRecord note={note} kind={record.type} id={record.id} onUpdate={onUpdate}
            onDeleted={() => { if (isEditing) onEdit(null); }}/>
        </div>;
        return <article className="library-record" key={record.key} data-record-key={record.key}
          data-continuation={!first} aria-label={title + " · " + record.label}>
          <header className="record-heading">
            {first && <>
              <div className="record-cover"><CoverButton note={note}/></div>
              <div className="record-origin">
                <button type="button" className="library-source" title={title} aria-label={`打开笔记：${title}`} onClick={() => onOpen(record)}>
                  <span>{title}</span>
                </button>
                <button type="button" className="book-star" disabled={busy} aria-pressed={note.starred}
                  aria-label={`${note.starred ? "取消星标" : "添加星标"}《${title}》`} onClick={() => onStar(note)}>
                  <Star size={16} fill={note.starred ? "#ffcf87" : "none"} aria-hidden="true"/>
                </button>
              </div>
            </>}
            <div className="record-meta">
              {first ? metadata : <button type="button" className="library-source" title={`打开笔记：${title}`}
                aria-label={`在《${title}》中查看${record.label}`} onClick={() => onOpen(record)}>{metadata}</button>}
              {first && note.tags.length > 0 && <span className="record-tag" title={note.tags.join("、")}>{note.tags[0]}</span>}
              {published && <span className="content-published">发布于 {published}</span>}
            </div>
          </header>
          {isEditing ? <>{renderEditor(record)}{actions}</> :
            <RecordContent record={record} onPreview={onPreview} first={first} actions={actions}/>}
        </article>;
      })}
    </section>)}
  </div>;
}

type Preview = ReturnType<typeof renderRecordPreview>;

function PreviewBody({ part, expanded }: { part: Preview; expanded: boolean }) {
  const html = expanded ? part.html : part.previewHtml;
  const markup = useMemo(() => ({ __html: html }), [html]);
  return <div className="markdown-body library-copy" data-clamp={part.clampParagraph && !expanded}
    dangerouslySetInnerHTML={markup}/>;
}

function RecordContent({ record, onPreview, first, actions }: Pick<FeedProps, "onPreview"> & {
  record: LibraryRecord; first: boolean; actions: ReactNode;
}) {
  const hasThought = Boolean(record.thought.trim());
  const original = record.disclosureOriginal || record.text;
  const text = hasThought ? record.thought : original;
  const translation = hasThought ? undefined : record.translation;
  const pending = !hasThought && record.pending;
  const hasQuote = hasThought && Boolean(original || record.translation || record.pending);
  const isExcerpt = !hasThought && (record.type === "clip" || record.type === "legacy");
  const [showQuote, setShowQuote] = useState(false);
  const quoteId = useId();
  const main = useMemo(() => text ? renderRecordPreview(text) : null, [text]);
  const translated = useMemo(() => translation ? renderRecordPreview(translation) : null, [translation]);
  const hasHiddenBlocks = main?.html !== main?.previewHtml || translated?.html !== translated?.previewHtml;
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const [clipped, setClipped] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const paragraphs = Array.from(el.querySelectorAll<HTMLElement>('[data-clamp="true"] > p:last-child'));
    const measure = () => setClipped(paragraphs.some(p => p.scrollHeight > p.clientHeight + 1));
    measure();
    if (!paragraphs.length) return;
    const observer = new ResizeObserver(measure);
    paragraphs.forEach(p => observer.observe(p));
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [expanded, main, translated]);
  return <>
    {(main || translated || pending) && <div ref={ref} id={id} className="record-text" data-expanded={expanded}
      data-excerpt={isExcerpt}
      onFocusCapture={event => {
        const p = event.target.closest('[data-clamp="true"] > p:last-child');
        if (p && event.target.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom + 1) setExpanded(true);
      }}>
      {main && <PreviewBody part={main} expanded={expanded}/>}
      {translated && <div className="record-translation">
        <small>中文译文</small><PreviewBody part={translated} expanded={expanded}/>
      </div>}
      {pending && <p className="library-placeholder">中文译文待补齐</p>}
    </div>}
    {record.images?.length > 0 && <div className="record-thumbnails">
      {record.images.map(image => <button type="button" key={image.key} onClick={() => onPreview(image.key)}
        title={image.name} aria-label={`放大图片：${image.name}`}>
        <MediaImage src={`/api/media?key=${encodeURIComponent(image.key)}`} loading="lazy" alt={image.name}/>
      </button>)}
    </div>}
    {hasQuote && <blockquote className="record-quote" id={quoteId} hidden={!showQuote}>
      {showQuote && <>
        {original && <Markdown className="library-copy">{original}</Markdown>}
        {record.translation && <div className="record-translation">
          <small>中文译文</small><Markdown className="library-copy">{record.translation}</Markdown>
        </div>}
        {record.pending && <p className="library-placeholder">中文译文待补齐</p>}
      </>}
    </blockquote>}
    <footer className="record-links">
      {(hasHiddenBlocks || clipped || expanded) && <button type="button" className="library-expand"
        aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "收起" : "展开全部"}<ChevronDown size={13} aria-hidden="true"/>
      </button>}
      {hasQuote && <button type="button" className="record-quotation" aria-expanded={showQuote}
        aria-controls={quoteId} onClick={() => setShowQuote(!showQuote)}>
        <ChevronDown size={14} aria-hidden="true"/>关联原文
      </button>}
      {first && <a className="record-ask" href={pageURL("/learn?scope=" + encodeURIComponent(record.note.id))}
        target="_blank" rel="noopener noreferrer"><MessagesSquare size={14} aria-hidden="true"/>就这篇问</a>}
      {actions}
    </footer>
  </>;
}
