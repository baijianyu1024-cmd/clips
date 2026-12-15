import { sourceUrlKey } from './link-metadata.js';
import { fingerprint } from './learning-model.js';
import { MAX_IMAGES } from './visual-material.js';

// Both repositories list recent snapshots first. A fresh partial capture should
// not displace an untruncated copy of the same article for a later question.
export async function savedPageText(note, url, request) {
  if (!note?.id || note.deletedAt || !note.sources?.length) return null;
  const key = sourceUrlKey(url || (note.sources.length === 1 ? note.sources[0].url : ''));
  const source = key && note.sources.find(s => sourceUrlKey(s.url) === key);
  if (!source) return null;

  let snapshots;
  try {
    ({ snapshots } = await request({ path: '/api/materials?note=' + encodeURIComponent(note.id) }));
  } catch (error) {
    if (/切换/.test(error?.message)) throw error;
    return null;
  }
  if (!Array.isArray(snapshots)) return null;
  const candidates = snapshots.filter(s => s?.noteId === note.id && sourceUrlKey(s.sourceUrl) === key && Array.isArray(s.blocks));
  candidates.sort((a, b) => Number(a.coverage === 'partial') - Number(b.coverage === 'partial'));
  for (const snapshot of candidates) {
    const parts = snapshot.blocks
      .filter(block => block?.type !== 'image' && typeof block?.text === 'string' && block.text.trim())
      .map(block => block.text);
    // validateCapture splits long paragraphs into 1,800-character blocks.
    // Rejoin those chunks without consuming the text budget with extra breaks.
    const captured = snapshot.method === 'import' && snapshot.coverage === 'partial';
    const text = parts.map((part, i) => !i || (captured && parts[i - 1].length === 1800) ? part : '\n\n' + part).join('').trim();
    if (text) return {
      text: text.slice(0, 180000), url: source.url, title: snapshot.title || note.title || '',
      status: 'partial', reason: '使用已保存的原文副本，可能不完整。', fromSnapshot: true, images: [],
    };
  }
  return null;
}

// Persist only explicitly acquired material. Never choose a note by URL alone.
export async function retainMaterial(result, { storage, request, noteId }) {
  if (!result) return result;
  const text = String(result.text || '').trim();
  const captures = Array.isArray(result.images) ? result.images : [];
  const sourceKey = sourceUrlKey(result.url);
  if (!sourceKey || result.status === 'unavailable' || (!text && !captures.length)) return { ...result, retained: false };

  // An explicit null means the action had no matching note when it started.
  const targetId = noteId === undefined ? (await storage.get('activeNoteId')).activeNoteId : noteId;
  if (!targetId) return { ...result, retained: false };
  const { notes } = await request({ path: '/api/notes' });
  const note = notes.find(n => n.id === targetId && !n.deletedAt && !n.archived);
  // Match by article identity, but keep the registered URL and its original signature.
  const source = note?.sources.find(s => sourceUrlKey(s.url) === sourceKey);
  if (!source) return { ...result, retained: false, retentionWarning: '页面与笔记来源不匹配，未保存原文。' };

  const hash = await fingerprint(JSON.stringify([source.url, text, captures]));
  const key = 'retainedMaterial:' + note.id;
  const previous = (await storage.get(key).catch(() => ({})))[key];
  if (previous?.hash === hash) {
    // A folder restore can remove a snapshot without clearing extension storage.
    const { snapshots } = await request({ path: '/api/materials?note=' + note.id });
    if (snapshots.some(s => s.id === previous.id && s.noteId === note.id && s.sourceUrl === source.url && s.blocks?.length)) {
      return { ...result, retained: true };
    }
  }

  const images = [];
  for (const item of captures.slice(0, MAX_IMAGES)) {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(item?.dataUrl || '');
    if (!match) continue;
    try {
      const { image } = await request({ path: '/api/media', method: 'POST', body: {
        base64: match[2], type: match[1], name: String(item.label || '原文图片').slice(0, 180) + '.jpg',
      } });
      if (image?.key) images.push(image);
    } catch (error) {
      // An attachment failure is recoverable, but a library change invalidates the entire action.
      if (/切换/.test(error?.message)) throw error;
    }
  }
  if (!text && !images.length) return { ...result, retained: false, retentionWarning: '原文图片未能保存。' };
  const missed = captures.length - images.length;
  const retentionWarning = missed ? '有 ' + missed + ' 张原文图片未能保存。' : '';
  const id = crypto.randomUUID();
  const reply = await request({ path: '/api/materials', method: 'POST', body: {
    id, noteId: note.id, url: source.url, title: result.title, text, images,
    reason: [retentionWarning, result.reason].filter(Boolean).join(' '),
  } });
  if (reply?.saved !== true) return { ...result, retained: false, retentionWarning: '未能确认原文已保存。' };

  // Only cache a fully successful upload so a later capture can retry missing images.
  if (!missed) await storage.set({ [key]: { hash, id } }).catch(() => {});
  return { ...result, retained: true, retentionWarning };
}
