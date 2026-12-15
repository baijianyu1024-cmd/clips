import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { parseHTML } from 'linkedom';
import { readPageContent } from '../../extension/page-content.js';
import { coreMaterial } from '../../extension/core.js';
import { validateCapture } from '../../extension/learning-model.js';
import { contextForQuery } from '../../extension/understanding.js';

const prose = '正文应优先采用文章区域。侧栏、登录提示和编辑框均不属于作者的内容。'.repeat(4);
const other = '非正文区域的文字。'.repeat(25);
const wechat = 'https://mp.weixin.qq.com/s/test';
function page(html, url = 'https://example.com/story') {
  const { document, window } = parseHTML(`<html><head><title>测试</title></head><body>${html}</body></html>`);
  window.getSelection = () => '';
  window.HTMLElement.prototype.getClientRects = () => [{}];
  const context = { document, window, location: new URL(url), scrollY: 0, innerWidth: 1024, innerHeight: 768,
    NodeFilter: { SHOW_TEXT: 4 }, getComputedStyle: el => el.style };
  // Simulate Chrome injecting only the exported function, without module bindings.
  return { document, read: runInNewContext(`(${readPageContent})`, context) };
}

test('WeChat uses the rendered article and ignores a verification page with a long main', () => {
  for (const attr of ['id="js_content"', 'class="rich_media_content"']) {
    const { read } = page(`<main>${other}<section ${attr}>${prose}</section></main>`, wechat);
    for (const mode of ['body', 'material']) assert.equal(read(mode).text, prose);
  }
  const { read } = page(`<main>${other}</main><div id="js_content" style="opacity:0">${prose}</div>`, wechat);
  assert.equal(read('material').status, 'unavailable');
});

test('schema article body takes precedence for text and visuals and preserves paragraph boundaries', () => {
  const { read, document } = page(`<article><img alt="广告">${other}
    <div itemprop="articleBody"><p>理解 <strong>Tool Search</strong> 的作用</p><p>${prose}</p>
    <figure><img alt="示意图"><span hidden>不应出现</span></figure></div></article>`);
  for (const img of document.querySelectorAll('img')) img.getBoundingClientRect = () => ({
    width: 200, height: 150, left: 5, top: 5, right: 205, bottom: 155,
  });
  const result = read('material');
  assert.equal(result.text, '理解 Tool Search 的作用\n\n' + prose);
  assert.equal(result.visuals.length, 1);
  assert.match(result.visuals[0].label, /示意图/);
  assert.doesNotMatch(result.visuals[0].label, /不应出现/);
  assert.equal(read('body').visuals, undefined);
});

test('a hidden, empty or short article does not mask a loaded main or a mounted post', () => {
  for (const placeholder of ['<article hidden>' + other + '</article>', '<article></article>', '<article>加载中</article>']) {
    const { read } = page(placeholder + `<main>${prose}</main>`);
    assert.equal(read('material').text, prose);
    assert.equal(read().status, 'partial');
  }
  const { read, document } = page('<div class="post-content"></div>');
  assert.equal(read().status, 'unavailable');
  document.querySelector('.post-content').textContent = prose;
  assert.equal(read('material').text, prose);
  assert.equal(read().status, 'partial');
  const loading = page(`<article aria-busy="true">${prose}</article>`).read();
  assert.equal(loading.status, 'partial');
  assert.match(loading.reason, /加载/);
});

test('never use the entire document, hidden text, forms or drafts as article text', () => {
  const { document, read } = page(`<div>${other}</div><main><form>${other}</form><p inert>${other}</p>
    <div contenteditable>${other}</div><div role="textbox">${other}</div><aside>${other}</aside></main>`);
  document.body.setAttribute('role', 'main');
  assert.equal(read('material').status, 'unavailable');
});

test('Feishu joins rendered sibling document blocks only once and marks them partial', () => {
  const { read } = page(`<main>${other}<div class="docx-editor" contenteditable="true">
    <div class="docx-page-block">${prose}</div></div><div data-page-id="2">第二页</div>
    <div class="docx-page-block" aria-hidden="true">${other}</div></main>`, 'https://team.feishu.cn/wiki/example');
  const result = read('material');
  assert.equal(result.text, prose + '\n第二页');
  assert.equal(result.status, 'partial');
  assert.match(result.reason, /已加载/);
  const empty = page(`<main>${other}<div class="docx-editor"></div></main>`, 'https://team.feishu.cn/wiki/example');
  assert.equal(empty.read('material').status, 'unavailable');
});

test('retain up to 180,000 characters independently of the summary and Q&A budgets', () => {
  const text = '文'.repeat(100000) + '末段举例';
  const result = page(`<article>${text}</article>`).read('material');
  assert.equal(result.text, text);
  assert.equal(result.truncated, false);
  const note = { id: crypto.randomUUID(), sources: [{ url: result.url }] };
  const saved = validateCapture({ ...result, id: crypto.randomUUID() }, note, 'fixture');
  assert.equal(saved.blocks.map(block => block.text).join(''), text);
  assert.ok(coreMaterial(note, result).text.length <= 40000);
  const excerpt = contextForQuery('末段举例', result.text);
  assert.ok(excerpt.length <= 14000);
  assert.match(excerpt, /末段举例/);

  const clipped = page(`<article>${'长'.repeat(180001)}</article>`).read('material');
  assert.equal(clipped.text.length, 180000);
  assert.equal(clipped.truncated, true);
  assert.equal(clipped.status, 'partial');
  assert.match(clipped.reason, /180,000/);
});

test('generic publisher fallback requires an article signal and adjacent paragraphs', () => {
  const signal = '<meta property="og:type" content="article">';
  const group = '<div>' + ('<p>' + prose + '</p>').repeat(3) + '</div>';
  const hidden = '<div class="comments">' + ('<p>' + other + '</p>').repeat(5) + '</div>';
  const result = page(signal + group + hidden).read('material');
  assert.equal(result.status, 'partial');
  assert.equal(result.text, [prose, prose, prose].join('\n\n'));
  assert.equal(page(group).read('material').text, '');
  assert.equal(page(signal + hidden).read('material').text, '');
});
