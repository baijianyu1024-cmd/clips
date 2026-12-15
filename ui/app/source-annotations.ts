import type { Note } from "./model";
import { canonicalSource, type Block, type Snapshot } from "@/lib/reader/model";

export type ReaderClip = Note["clips"][number];
type Position = { blockId: string; start: number; end: number };
export type MarginNote = Position & { clip: ReaderClip; color: number };

// A repeated sentence, even twice in one paragraph, is ambiguous without an anchor.
function uniquePosition(blocks: Block[], text: string): Position | undefined {
  if (!text) return;
  let found: Position | undefined;
  for (const block of blocks) {
    const start = block.text.indexOf(text);
    if (start < 0) continue;
    if (found || block.text.indexOf(text, start + 1) >= 0) return;
    if (text.length < 6 && text !== block.text.trim()) return;
    found = { blockId: block.id, start, end: start + text.length };
  }
  return found;
}

export function indexAnnotations(snapshot: Snapshot | null, clips: ReaderClip[]) {
  const byBlock = new Map<string, MarginNote[]>();
  const placed: MarginNote[] = [], unplaced: ReaderClip[] = [];
  if (!snapshot) return { byBlock, placed, unplaced };
  const blocks = snapshot.blocks.filter(b => b.type !== "image");
  const textById = new Map(blocks.map(b => [b.id, b.text]));
  const source = canonicalSource(snapshot.sourceUrl);
  for (const clip of clips) {
    const { anchor, text } = clip;
    let position: Position | undefined;
    if (anchor) {
      if (anchor.snapshotId !== snapshot.id) continue;
      const body = textById.get(anchor.blockId);
      if (body && anchor.start >= 0 && anchor.end <= body.length && anchor.end > anchor.start &&
        text && body.slice(anchor.start, anchor.end).trim() === text) position = anchor;
    } else {
      if (!clip.sourceUrl || clip.transcriptAnchor || clip.videoTime != null) continue;
      try { if (canonicalSource(clip.sourceUrl) !== source) continue; }
      catch { continue; }
      position = uniquePosition(blocks, text);
    }
    if (!position) { unplaced.push(clip); continue; }
    const group = byBlock.get(position.blockId) || [];
    group.push({ ...position, clip, color: 0 });
    byBlock.set(position.blockId, group);
  }
  for (const block of blocks) {
    const group = byBlock.get(block.id);
    if (!group) continue;
    group.sort((a, b) => a.start - b.start || a.end - b.end);
    for (const entry of group) {
      entry.color = placed.length % 3;
      placed.push(entry);
    }
  }
  return { byBlock, placed, unplaced };
}
