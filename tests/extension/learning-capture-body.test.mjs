import test from 'node:test';
import assert from 'node:assert/strict';
import { retainMaterial, savedPageText } from '../../extension/learning-capture.js';
import { validateCapture } from '../../extension/learning-model.js';
import { buildMaterials } from '../../extension/learning-retrieval.js';

const registered = 'https://mp.weixin.qq.com/s?__biz=abc&mid=12&idx=1&sn=original&chksm=signed';
const page = { url: 'https://mp.weixin.qq.com/s?idx=1&mid=12&__biz=abc&sn=updated&from=group', text: '标题之外的原文证据。' };
const prefix = 'a'.repeat(64);
const image = label => ({ label, dataUrl: 'data:image/png;base64,iVBORw==' });

function fixture() {
  const note = { id: crypto.randomUUID(), title: '阅读笔记', sources: [{ url: 'https://example.com/a' }, { url: registered }] };
  const cache = { activeNoteId: crypto.randomUUID() };
  const snapshots = [], uploads = [];
  const storage = {
    get: async key => ({ [key]: cache[key] }),
    set: async data => Object.assign(cache, data),
  };
  async function request({ path, body }) {
    if (path === '/api/notes') return { notes: [note, { ...note, id: cache.activeNoteId }] };
    if (path === '/api/materials?note=' + note.id) return { snapshots };
    if (path === '/api/media') {
      uploads.push(body.name);
      if (body.name === '失败.jpg') throw new Error('上传失败');
      return { image: { name: body.name, key: prefix + '/' + crypto.randomUUID() + '.png' } };
    }
    assert.equal(path, '/api/materials');
    assert.equal(body.noteId, note.id);
    snapshots.unshift(validateCapture(body, note, prefix));
    return { saved: true };
  }
  return { note, cache, snapshots, uploads, options: { request, storage, noteId: note.id } };
}

test('a confirmed note retains the registered signed URL for the same WeChat article and later questions', async () => {
  const { note, snapshots, options } = fixture();
  const result = await retainMaterial(page, options);
  assert.equal(result.retained, true);
  assert.equal(result.url, page.url);
  assert.equal(snapshots[0].sourceUrl, registered);
  const { materials } = await buildMaterials([note], options.request);
  assert.ok(materials.some(m => m.kind === 'original' && m.text === page.text && m.url === registered && m.snapshotId === snapshots[0].id));
  const repeated = await retainMaterial({ ...page, url: registered }, options);
  assert.equal(repeated.retained, true);
  assert.equal(snapshots.length, 1);
  snapshots.length = 0;
  assert.equal((await retainMaterial(page, options)).retained, true);
  assert.equal(snapshots.length, 1, 'a stale cache cannot stand in for a missing snapshot');
});

test('a mismatched page or unavailable target never falls back to a different note or uploads images', async () => {
  const { note, options, uploads, snapshots } = fixture();
  const input = { ...page, images: [image('图')] };
  for (const url of [page.url.replace('idx=1', 'idx=2'), page.url.replace('mid=12', 'mid=123'), 'https://example.com/a?p=1', 'invalid']) {
    assert.equal((await retainMaterial({ ...input, url }, options)).retained, false);
  }
  for (const noteId of [null, '', crypto.randomUUID()]) {
    assert.equal((await retainMaterial(input, { ...options, noteId })).retained, false);
  }
  note.deletedAt = '2026-01-01T00:00:00Z';
  assert.equal((await retainMaterial(input, options)).retained, false);
  assert.deepEqual(uploads, []);
  assert.deepEqual(snapshots, []);
});

test('a failed image still leaves searchable text and other images, and a retry can recover the missing image', async () => {
  const { options, snapshots } = fixture();
  const input = { ...page, images: [image('失败'), image('成功')] };
  const partial = await retainMaterial(input, options);
  assert.equal(partial.retained, true);
  assert.match(partial.retentionWarning, /1 张/);
  assert.ok(snapshots[0].warnings.includes(partial.retentionWarning));
  assert.deepEqual(snapshots[0].blocks.map(b => b.text), [page.text, '成功.jpg']);
  const retry = await retainMaterial(input, { ...options, request: r => {
    if (r.path === '/api/media') r.body.name = '恢复.jpg';
    return options.request(r);
  } });
  assert.equal(retry.retained, true);
  assert.ok(!retry.retentionWarning);
  assert.equal(snapshots[0].blocks.length, 3);
});

test('no empty image-only snapshot, no false success, no loss of a confirmed save on cache failure', async () => {
  const { snapshots, options } = fixture();
  assert.equal((await retainMaterial({ ...page, text: '', images: [image('失败')] }, options)).retained, false);
  assert.equal((await retainMaterial(page, {
    ...options, request: r => r.path === '/api/materials' ? { saved: false } : options.request(r),
  })).retained, false);
  assert.equal(snapshots.length, 0);
  options.storage.set = async () => { throw new Error('缓存写入失败'); };
  assert.equal((await retainMaterial(page, options)).retained, true);
  assert.equal(snapshots.length, 1);
});

test('fallback requires a matching source and note, and prefers a text copy over a newer partial capture', async () => {
  const { note } = fixture();
  const snapshot = { noteId: note.id, title: '另存的正文', sourceUrl: page.url, method: 'import' };
  let reads = 0;
  const request = async input => {
    reads++;
    assert.deepEqual(input, { path: '/api/materials?note=' + note.id });
    return { snapshots: [
      { ...snapshot, noteId: crypto.randomUUID(), blocks: [{ type: 'paragraph', text: '另一篇笔记' }] },
      { ...snapshot, sourceUrl: note.sources[0].url, blocks: [{ type: 'paragraph', text: '别的来源' }] },
      { ...snapshot, coverage: 'partial', blocks: [{ type: 'paragraph', text: '片段' }] },
      { ...snapshot, blocks: [{ type: 'image', text: '仅图片' }] },
      { ...snapshot, blocks: [{ type: 'heading', text: '小标题' }, { type: 'image', text: '图片说明' }, { type: 'paragraph', text: '正文' }] },
    ] };
  };
  assert.equal(await savedPageText(note, undefined, request), null);
  assert.equal(await savedPageText(note, page.url.replace('idx=1', 'idx=2'), request), null);
  assert.equal(await savedPageText({ ...note, deletedAt: '2026-01-01' }, page.url, request), null);
  assert.equal(reads, 0);
  assert.deepEqual(await savedPageText(note, registered, request), {
    text: '小标题\n\n正文', url: registered, title: snapshot.title,
    status: 'partial', reason: '使用已保存的原文副本，可能不完整。', fromSnapshot: true, images: [],
  });
  assert.equal(reads, 1);
});

test('a sole registered source can reuse a captured article without a live page, preserving long text', async () => {
  const { note, options } = fixture();
  note.sources = [{ url: registered }];
  const text = '长文'.repeat(89999) + '结尾';
  await retainMaterial({ ...page, text }, options);
  const result = await savedPageText(note, '', options.request);
  assert.equal(result.text.length, 180000);
  assert.ok(result.text.endsWith('结尾'));
  assert.equal(result.status, 'partial');
  assert.equal(result.fromSnapshot, true);
  assert.equal(await savedPageText(note, '', async () => ({ snapshots: [] })), null);
  assert.equal(await savedPageText(note, '', async () => { throw new Error('离线'); }), null);
  await assert.rejects(savedPageText(note, '', async () => { throw new Error('资料库已切换'); }), /切换/);
});

test('switching libraries during an image upload aborts the entire retention attempt', async () => {
  const { options, snapshots } = fixture();
  const request = r => {
    if (r.path === '/api/media') throw new Error('资料库已切换');
    return options.request(r);
  };
  await assert.rejects(retainMaterial({ ...page, images: [image('图')] }, { ...options, request }), /切换/);
  assert.equal(snapshots.length, 0);
});
