import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { createReadingTools } from '../../extension/reading-tools.js';
import { prepareCoreMaterial } from '../../extension/summary-material.js';
import { captureMaterial } from '../../extension/visual-material.js';
import { sourceUrlKey } from '../../extension/link-metadata.js';

const url = 'https://mp.weixin.qq.com/s?__biz=demo&mid=111&idx=2&sn=stored';
const note = { id: crypto.randomUUID(), sources: [{ url }], title: '一篇长文', thought: '我的随读记录' };
const text = '序言' + '正文'.repeat(26000) + '城市热岛的解释在最后。';
const snapshot = { noteId: note.id, sourceUrl: url, blocks: [{ type: 'paragraph', text }] };
const cloud = async ({path}) => {
  assert.equal(path, '/api/materials?note=' + note.id);
  return {snapshots:[snapshot]};
};
function setup(capture, request = cloud) {
  const { document, window } = parseHTML('<html><body><section></section></body></html>');
  Object.assign(globalThis, { document, window });
  const page = { id: 9, title: '同文新签名', url: url.replace('stored', 'current') };
  const questions = [];
  const adapter = { page: async () => page, capture, cloud: request, read: async () => null,
    config: async () => ({configured:true}), understand: async input => { questions.push(input); return {text:'模拟回答'}; } };
  const reader = createReadingTools({adapter, root:document.querySelector('section'), getPage:()=>page,
    getNotes:()=>[note], getActive:()=>note});
  async function ask(value) {
    document.querySelector('textarea').value = value;
    document.querySelector('[data-reading-action=send]').click();
    for (let i=0;i<6;i++) await new Promise(resolve => setImmediate(resolve));
  }
  return {page, questions, reader, ask};
}
test('a failed live read uses the matching saved body and follow-ups reselect passages without re-reading',async()=>{
  let calls = 0;
  const {page,questions,ask} = setup(async (tabId, mode, target) => {
    calls++;
    assert.equal(tabId, page.id);
    assert.equal(mode, 'material');
    assert.deepEqual(target, {noteId: note.id, pageUrl: page.url});
    throw Error('需要授权');
  });
  await ask('序言');
  await ask('作者如何解释城市热岛？');
  assert.equal(calls,1);
  assert.equal(questions.length,2);
  assert.match(questions[0].scope,/副本/);
  assert.doesNotMatch(questions[0].context,/城市热岛/);
  assert.match(questions[1].context,/城市热岛/);
  assert.ok(questions[1].context.length<=14000);
  assert.equal(questions[1].turns.length,1);
});
test('off-page summary samples a long saved article, records-only and ambiguous sources stay isolated',async()=>{
  const result = await prepareCoreMaterial(note,{cloud});
  assert.ok(result.text.length <= 40000);
  assert.match(result.text,/序言[\s\S]*中间省略[\s\S]*城市热岛/);
  assert.match(result.pageStatus,/已存原文/);
  const never = () => {throw Error('切换资料库');};
  const records = await prepareCoreMaterial(note,{cloud:never,sourceMode:'records'});
  assert.doesNotMatch(records.text,/城市热岛/);
  const multiple = await prepareCoreMaterial({...note,sources:[...note.sources,{url:'https://example.org/other'}]},{cloud:never});
  assert.match(multiple.pageStatus,/未读到正文/);
  await assert.rejects(prepareCoreMaterial(note,{cloud:never}),/切换/);
});
test('a page switch aborts capture instead of falling back, and empty identity fields cannot merge two signatures',async()=>{
  let reads = 0;
  const {reader} = setup(async()=>({url:'https://example.org/wrong',text:''}),async()=>{reads++;return {};});
  await assert.rejects(reader.read(),/切换/);
  assert.equal(reads,0);
  const ambiguous = url.replace('mid=111','mid=');
  assert.notEqual(sourceUrlKey(ambiguous),sourceUrlKey(ambiguous.replace('stored','current')));
});
test('delayed mount is retried once, pending navigation and unsupported pages are not captured',async()=>{
  let calls = 0;
  const tab = {id:9,url,windowId:2};
  const empty = {url, status:'unavailable',text:'',retryable:true};
  const api = {tabs:{get:async()=>tab,query:async()=>[tab]},scripting:{executeScript:async()=>[
    {result: ++calls===1 ? empty : {url,text:'可读正文',status:'readable'}}
  ]}};
  assert.equal((await captureMaterial(9,api,undefined,url)).text,'可读正文');
  assert.equal(calls,2);
  empty.retryable=false; calls=0;
  assert.equal((await captureMaterial(9,api,undefined,url)).text,'');
  assert.equal(calls,1);
  tab.pendingUrl='https://example.org/other';
  await assert.rejects(captureMaterial(9,api,undefined,url),/切换/);
  await assert.rejects(captureMaterial(9,api,undefined,tab.pendingUrl),/切换/);
});
