import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';

test('reading rail shows a single target, filters by title, and preserves cross-page warnings and the selected note', async () => {
  const { document, window } = parseHTML(await readFile(new URL('../../extension/panel.html', import.meta.url), 'utf8'));
  Object.assign(globalThis, { document, window });
  window.HTMLElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  window.HTMLElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
  const { adapter } = await import('../../extension/adapter.js');
  const notes = ['一篇文章', 'Agent 的记忆', '无关的文章'].map((title, i) => ({
    id: String(i), title, kind: 'article', status: 'reading', updatedAt: '2026-01-01T00:00:00Z',
    sources: [{ url: 'https://example.com/' + i }], tags: [], aiSummaries: [], images: [],
    clips: [{ id: 'solo', thought: '只有想法', createdAt: '2026-01-01T00:00:00Z' }],
    coreSummary: { id: 'summary-' + i, text: '**结论**' }
  }));
  const storage = new Map([['activeNoteId', '0']]);
  let index = 0, subscribe;
  Object.assign(adapter, {
    page: async () => ({ title: notes[index].title, url: notes[index].sources[0].url }),
    read: async key => storage.get(key), write: async (key, value) => storage.set(key, value),
    pending: async () => null, subscribe: fn => { subscribe = fn; },
    cloud: async request => { assert.equal(request.method, undefined); return { notes: structuredClone(notes) }; }
  });
  const $ = selector => document.querySelector(selector);
  const flush = async () => { for (let i=0; i<12; i++) await new Promise(resolve => setImmediate(resolve)); };
  const click = async selector => { $(selector).dispatchEvent(new window.Event('click', {bubbles:true})); await flush(); };
  const interval = globalThis.setInterval; globalThis.setInterval = () => 1;
  try { await import('../../extension/panel.js'); } finally { globalThis.setInterval = interval; }
  await flush();
  assert.equal($('#page-card').hidden, true);
  assert.equal($('#record-context').hidden, true);
  assert.ok($('#active-note canvas'));
  assert.match($('#active-note [data-action="review"]').textContent, /一篇文章/);
  assert.equal($('#entries .entry > a'), null, 'a source-free thought has no broken link');
  assert.equal($('#summary-body').hidden, true);
  await click('.summary-toggle');
  assert.equal($('#summary-body').hidden, false);
  assert.equal($('#summary-body strong').textContent, '结论');
  const pinnedCover = $('#active-note canvas');
  index = 1;
  subscribe('page'); await flush();
  assert.equal($('#active-note canvas'), pinnedCover, 'switching browser tabs preserves the pinned cover');
  const startButton = $('#page-card button');
  subscribe('page'); await flush();
  assert.equal($('#page-card button'), startButton, 'repeated tab events do not rebuild the same page');
  assert.equal($('#record-context').hidden, false);
  assert.equal($('#save-target').classList.contains('context-target-warning'), true);
  assert.equal($('#page-card').hidden, false);
  assert.equal(storage.get('activeNoteId'), '0');
  await click('.section-label [data-action="choose"]');
  const search = $('#note-search');
  search.value = '  agent  '; search.dispatchEvent(new window.Event('input'));
  assert.deepEqual([...document.querySelectorAll('.note-option:not([hidden])')].map(b => b.dataset.id), ['1']);
  search.value = '不存在'; search.dispatchEvent(new window.Event('input'));
  assert.equal($('#note-no-match').hidden, false);
  search.value = ''; search.dispatchEvent(new window.Event('input'));
  await click('.note-option[data-id="1"]');
  assert.equal(storage.get('activeNoteId'), '1');
  assert.equal($('#summary-body').hidden, true);
  assert.equal($('#record-context').hidden, true);
  assert.equal($('#page-card').hidden, true);
});
