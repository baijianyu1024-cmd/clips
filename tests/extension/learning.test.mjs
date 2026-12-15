import test from 'node:test';
import assert from 'node:assert/strict';
import {openFolder,createFolderRepository,copyLibrary} from '../../extension/folder-store.js';
import {diskFolder} from './folder-fixture.mjs';
import {createFields} from '../../extension/core.js';
import {createLearningEngine} from '../../extension/learning-engine.js';
import {buildMaterials,retrieve,validateAnswer} from '../../extension/learning-retrieval.js';
import {fingerprint} from '../../extension/learning-model.js';
import {retainMaterial} from '../../extension/learning-capture.js';
import {JSDOM} from 'jsdom';
import {mountLearning} from '../../extension/learning-ui.js';
const url='https://example.com/agent',id=()=>crypto.randomUUID();
async function setup(t){const disk=await diskFolder(t),target=await openFolder(disk.root);const repo=createFolderRepository(disk.root,target.id);const {note}=await repo.request({method:'POST',body:{id:id(),fields:{...createFields({url,title:'Agent 架构'}),thought:'Agent 应当管理任务状态。'}}});const cache={};return {...disk,target,repo,note,storage:{get:async key=>({[key]:cache[key]}),set:async data=>Object.assign(cache,data),remove:async key=>delete cache[key]}};}
function aiReply(data){return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]}),{status:200});}
function engine(s,options={}){return createLearningEngine({request:s.repo.request,storage:s.storage,credentials:async()=>({key:'fixture',config:{model:'fixture'}}),allowed:async()=>true,...options});}
test('context capture only retains a matching active source, with deduplication and portable files',async t=>{
 const s=await setup(t);await s.storage.set({activeNoteId:s.note.id});
 const different={url:'https://example.com/other',text:'私有的另一个页面'};await retainMaterial(different,{storage:s.storage,request:s.repo.request});assert.deepEqual((await s.repo.request({path:'/api/materials?note='+s.note.id})).snapshots,[]);
 const material={url,title:'Agent 架构',text:'Agent 通过状态和事件继续执行。\n\n必须避免重复交付。',reason:'已加载内容，非全文'};
 await retainMaterial(material,{storage:s.storage,request:s.repo.request});await retainMaterial(material,{storage:s.storage,request:s.repo.request});
 const {snapshots}=await s.repo.request({path:'/api/materials?note='+s.note.id});assert.equal(snapshots.length,1);assert.equal(snapshots[0].blocks.length,2);
 const copy=await diskFolder(t);await copyLibrary(s.root,copy.root);const dest=await openFolder(copy.root),r=createFolderRepository(copy.root,dest.id);assert.equal((await r.request({path:'/api/materials?note='+s.note.id})).snapshots[0].warnings[0],material.reason);
});
test('answers retain an exact supplied manifest, stable fragment IDs, history reuse, and independent saved provenance',async t=>{
 const s=await setup(t);await s.repo.request({path:'/api/materials',method:'POST',body:{id:id(),noteId:s.note.id,url,text:'Agent 持久状态与事件接续。\n\n事件需要去重。'}});
 const calls=[];const run=engine(s,{fetcher:async(_u,options)=>{const body=JSON.parse(options.body);calls.push(body);if(body.max_tokens===500)return aiReply({queries:['Agent 状态']});if(body.max_tokens===2300)return aiReply({title:'Agent 的持久状态',text:'- 状态与事件让任务持续执行。\n- 具体实现尚需核对。'});const data=JSON.parse(body.messages.at(-1).content);return aiReply({paragraphs:[{text:'持久状态让任务可以继续。',type:'evidence',references:[data.evidence[0].reference]},{text:'具体实现尚需核对。',type:'gap',references:[]}]});}});
 const first=await run('ask',{chatId:id(),turnId:id(),revision:0,question:'Agent 如何持久执行？'});assert.ok(first.chat.turns[0].used.length);assert.equal(first.chat.turns[0].retrieved.length,first.chat.materials.length);
 const firstRequest=JSON.parse(calls.find(c=>c.max_tokens===3500).messages.at(-1).content);assert.equal(firstRequest.evidence.length,first.chat.turns[0].used.length);
 const next=await run('ask',{chatId:first.chat.id,turnId:id(),revision:1,question:'继续解释这些状态'});assert.equal(next.chat.materials[0].id,first.chat.materials[0].id);assert.ok(next.chat.turns[1].used.some(x=>first.chat.turns[0].used.includes(x)));assert.deepEqual(next.chat.turns[1].history,[first.chat.turns[0].id]);
 const {draft}=await run('draft',{chatId:next.chat.id});const saved=await run('save',{draft});assert.equal(saved.note.learningOrigin.chatId,next.chat.id);assert.equal(saved.note.learningOrigin.questions.length,2);assert.notEqual(saved.note.summary,next.chat.turns[1].answer[0].text);assert.ok(saved.note.learningOrigin.materials.some(m=>m.kind==='original'));
 assert.equal((await run('save',{draft})).note.id,saved.note.id);assert.equal((await s.repo.request()).notes.length,2);
 const reopened=createFolderRepository(s.root,s.target.id);assert.equal((await reopened.request({path:'/api/learning?id='+next.chat.id})).chat.turns.length,2);
 await assert.rejects(s.repo.request({path:'/api/learning',method:'POST',body:{chat:first.chat}}),e=>e.status===409);
});
test('invalid references, deleted sources and unavailable images cannot be silently used',async t=>{
 assert.throws(()=>validateAnswer({paragraphs:[{text:'伪造',type:'evidence',references:['madeup']}]},['real']),/引用/);
 const s=await setup(t),run=engine(s,{fetcher:async(_u,options)=>JSON.parse(options.body).max_tokens===500?aiReply({queries:['Agent']}):aiReply({paragraphs:[{text:'伪造',type:'evidence',references:[999]}]})});
 await assert.rejects(run('ask',{chatId:id(),turnId:id(),revision:0,question:'Agent 架构'}),/引用/);assert.equal((await s.repo.request({path:'/api/learning'})).chats.length,0);
 const imageKey=await fingerprint(s.target.id)+'/'+id()+'.png';let sent;
 const notes=[{...s.note,images:[{key:imageKey,name:'架构图'}]}];const repo={request:async q=>q.path==='/api/notes'?{notes}:q.path.startsWith('/api/media')?Promise.reject(Error('missing')):s.repo.request(q)};
 const vision=engine({...s,repo},{fetcher:async(_u,o)=>{const b=JSON.parse(o.body);if(b.max_tokens===500)return aiReply({queries:['Agent 架构图']});sent=JSON.parse(b.messages.at(-1).content);return aiReply({paragraphs:[{text:'只根据文字。',type:'evidence',references:[sent.evidence[0].reference]}]});}});
 const result=await vision('ask',{chatId:id(),turnId:id(),revision:0,question:'Agent 架构图是什么意思'});assert.ok(result.chat.turns[0].warnings.some(w=>w.includes('图片')));assert.ok(sent.evidence.every(m=>!m.hasImage));
 const deleted=engine({...s,repo:{request:async q=>q.path==='/api/notes'?{notes:[{...s.note,deletedAt:new Date().toISOString()}]}:s.repo.request(q)}},{fetcher:()=>{throw new Error('must not call AI');}});
 const empty=await deleted('ask',{chatId:id(),turnId:id(),revision:0,question:'Agent'});assert.deepEqual(empty.chat.turns[0].used,[]);assert.equal(empty.chat.turns[0].answer[0].type,'gap');
});
test('saving a generated answer can be retried without another paid request and failed disk writes never acknowledge success',async t=>{
 const s=await setup(t);let fail=true,calls=0;
 const run=engine({...s,repo:{request:async q=>{if(q.path==='/api/learning'&&q.method==='POST'&&fail)throw Error('Disk full');return s.repo.request(q);}}},{fetcher:async(_u,o)=>{calls++;return aiReply(JSON.parse(o.body).max_tokens===500?{queries:['Agent']}:{paragraphs:[{text:'任务状态',type:'evidence',references:[1]}]});}});
 const input={chatId:id(),turnId:id(),revision:0,question:'Agent 状态'};await assert.rejects(run('ask',input),/Disk full/);assert.equal((await s.repo.request({path:'/api/learning'})).chats.length,0);fail=false;const result=await run('ask',input);assert.equal(result.chat.turns.length,1);assert.equal(calls,2);await run('ask',input);assert.equal(calls,2);
});
test('material dialog shows each fragment, defaults to actual inputs, and citation opens that exact fragment',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://clips.local/learn'}),{window}=dom;window.HTMLDialogElement.prototype.showModal=function(){this.open=true};window.HTMLDialogElement.prototype.close=function(){this.open=false};window.HTMLElement.prototype.scrollIntoView=function(){};
 const nid=id(),cid=id(),tid=id(),one='a'.repeat(64),two='b'.repeat(64),chat={id:cid,title:'测试对话',revision:1,materials:[{id:one,noteId:nid,title:'同一笔记',kind:'thought',text:'用户想法'},{id:two,noteId:nid,title:'同一笔记',kind:'original',text:'原文完整片段'}],turns:[{id:tid,question:'怎么理解',used:[one],retrieved:[one,two],answer:[{text:'有依据的回答',type:'evidence',references:[one]}]}]};
 const root=window.document.querySelector('#root');const dispose=mountLearning(root,{libraryURL:'/',noteURL:x=>'/?note='+x,chatId:cid,request:async q=>q.path==='/api/notes'?{notes:[]}:q.path.includes('?id=')?{chat}:{chats:[chat]},run:async()=>({configured:true})});
 await new Promise(r=>setTimeout(r,30));root.querySelector('[data-ref]').click();assert.equal(root.querySelector('#learn-materials').open,true);assert.equal(root.querySelectorAll('.learn-material').length,1);assert.equal(root.querySelector('.highlight').id,'material-'+one);root.querySelector('[data-material-tab="all"]').click();assert.equal(root.querySelectorAll('.learn-material').length,2);assert.ok(root.textContent.includes('未用于本轮'));assert.ok(!root.textContent.includes('查看引用'));dispose();dom.window.close();
});
test('learning sends immediately, streams Markdown and only referenced thumbnails, with safe retry',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://clips.local/learn'}),root=dom.window.document.querySelector('#root'),wait=()=>new Promise(r=>setTimeout(r,10));
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true};let progress,finish,captured;
 const dispose=mountLearning(root,{libraryURL:'/',noteURL:x=>'/?note='+x,request:async q=>q.path==='/api/notes'?{notes:[]}:{chats:[]},image:async key=>'data:image/png;base64,'+key,run:(action,input,p)=>action==='status'?Promise.resolve({configured:true}):new Promise((resolve,reject)=>{captured=input;progress=p;finish={resolve,reject};})});
 await wait();assert.equal(root.querySelector('#learn-notice').hidden,true);const input=root.querySelector('#learn-question');input.value='解释图中的架构';root.querySelector('#learn-form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
 assert.equal(input.value,'');assert.equal(root.querySelector('.learn-question').textContent,'解释图中的架构');assert.equal(root.querySelector('.learn-answer').getAttribute('aria-busy'),'true');
 const materials=[{id:'a',kind:'image',imageKey:'AAA',title:'架构图'},{id:'b',kind:'image',imageKey:'BBB',title:'无关图'}];progress({answer:[{text:'### 架构\n使用 `run_code`。',type:'evidence',references:['a']},{text:'第二段',type:'evidence',references:['a']}],materials});await wait();
 assert.equal(root.querySelectorAll('[data-answer-image]').length,1);assert.equal(root.querySelector('.clips-markdown code').textContent,'run_code');assert.ok(root.querySelector('.clips-markdown h3'));root.querySelector('[data-image-key]').click();await wait();assert.equal(root.querySelector('#learn-image-dialog').open,true);
 const turnId=captured.turnId;finish.reject(Error('连接中断'));await wait();assert.equal(input.value,'解释图中的架构');assert.equal(root.querySelectorAll('.learn-turn').length,0);
 root.querySelector('#learn-form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));assert.equal(captured.turnId,turnId);
 finish.resolve({chat:{id:captured.chatId,title:'架构',revision:1,materials,turns:[{id:turnId,question:captured.question,used:['a'],retrieved:['a','b'],answer:[{text:'回答',type:'evidence',references:['a']}]}]}});await wait();assert.equal(root.querySelectorAll('.learn-question').length,1);assert.equal(input.value,'');assert.ok(root.querySelector('.learn-history-panel #learn-history'));assert.equal(root.querySelector('.learn-nav'),null);dispose();dom.window.close();
});
test('learning streams complete validated paragraphs before saving, never unfinished output',async t=>{
 const s=await setup(t),seen=[];let payload;
 const run=engine(s,{fetcher:async(_u,o)=>{const b=JSON.parse(o.body);if(b.max_tokens===500)return aiReply({queries:['Agent']});assert.equal(b.stream,true);payload=b;
 const result={paragraphs:[{text:'## 任务状态\n用 **状态** 接续执行。',type:'evidence',references:[1]}]},json=JSON.stringify(result);
 const event=content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n';
 return new Response(event(json.slice(0,-2))+event(json.slice(-2))+'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');}});
 const result=await run('ask',{chatId:id(),turnId:id(),revision:0,question:'Agent 状态'},p=>seen.push(p));assert.equal(seen.filter(p=>p.answer).length,1);assert.equal(seen.find(p=>p.answer).answer[0].references[0],result.chat.turns[0].answer[0].references[0]);assert.match(payload.messages[0].content,/必须使用 Markdown/);
});

test('ask from a book restricts the first request to that note and leaves the general draft untouched', async () => {
 const noteId = id();
 const dom = new JSDOM('<div id="root"></div>', {url:'https://clips.local/learn?scope='+noteId});
 const root = dom.window.document.querySelector('#root');
 let asked;
 const dispose = mountLearning(root, {
   libraryURL:'/', noteURL:x=>'/?note='+x,
   request:async q=>q.path==='/api/notes'?{notes:[{id:noteId,title:'one',status:'read'}]}:{chats:[]},
   run:async (action, input)=>{
     if(action==='status') return {configured:true};
     if(action==='ask'){ asked=input; throw new Error('offline test'); }
   },
 });
 await new Promise(r=>setTimeout(r,20));
 assert.match(root.querySelector('#learn-scope').textContent, /已选 1 篇/);
 const question=root.querySelector('#learn-question');
 question.value='文章中的关键判断是什么？';
 question.dispatchEvent(new dom.window.Event('input'));
 await new Promise(r=>setTimeout(r,10));
 assert.equal(dom.window.localStorage.getItem('clips:temporary:v1:learning-question:new'), null);
 assert.ok(dom.window.localStorage.getItem('clips:temporary:v1:learning-question:note:'+noteId));
 root.querySelector('#learn-form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
 assert.deepEqual(asked.scope,[noteId]);
 await new Promise(r=>setTimeout(r,10));
 root.querySelector('[data-action="new"]').click();
 assert.match(root.querySelector('#learn-scope').textContent, /全部笔记/);
 dispose(); dom.window.close();
});

test('conversation desk limits cover choices, stages scope edits, and keeps cited fragments accessible', async t => {
 const dom = new JSDOM('<div id="root"></div>', {url:'https://clips.local/learn'});
 const {window}=dom,root=window.document.querySelector('#root'),$=selector=>root.querySelector(selector);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 window.HTMLElement.prototype.scrollIntoView=function(){};
 const titles=['已归档','<img src=x>','已删除','候读','文档乙','文档丙','文档丁'];
 const notes=titles.map((title,i)=>({id:id(),title,status:i===3?'inbox':'read',archived:i===0,deletedAt:i===2?'2026-01-01':null}));
 const target=notes[1],materials=[1,2].map(index=>({id:'m'+index,noteId:target.id,title:target.title,kind:'original',text:'片段'+index}));
 let asked,chat;
 const dispose=mountLearning(root,{
   libraryURL:'library.html',noteURL:x=>'library.html?note='+x,
   request:async ({path})=>path==='/api/notes'?{notes}:path.includes('?id=')?{chat}:{chats:chat?[chat]:[]},
   run:async (action,input)=>{
     if(action==='status')return {configured:true};
     assert.equal(action,'ask');
     asked=input;
     chat={id:input.chatId,title:'测试',revision:1,materials,turns:[{id:input.turnId,question:input.question,scope:input.scope,
       used:['m1','m2'],retrieved:['m1','m2'],answer:[{text:'结论',references:['m1','m2'],type:'evidence'}]}]};
     return {chat};
   },
 });
 t.after(()=>{dispose();window.close();});
 await flush();
 assert.deepEqual([...root.querySelectorAll('[data-pick-note]')].map(b=>b.dataset.pickNote),[target.id,notes[4].id,notes[5].id]);
 assert.equal($('#learn-send').disabled,true);
 $('[data-pick-note]').click();
 assert.equal(root.querySelectorAll('[data-pick-note]').length,1);
 assert.equal($('#learn-scope img'),null);
 assert.ok($('#learn-scope').textContent.includes(target.title));
 $('#learn-scope').click();
 $('[data-action=all-notes]').click();
 $('[data-close=learn-scope-dialog]').click();
 $('[data-suggestion]').click();
 assert.equal(asked,undefined);
 assert.equal($('#learn-send').disabled,false);
 $('#learn-send').click();
 await flush();
 assert.deepEqual(asked.scope,[target.id]);
 assert.equal(root.querySelectorAll('.learn-citations a').length,1);
 assert.equal($('.learn-citations a').getAttribute('href'),'library.html?note='+target.id);
 assert.equal(root.querySelectorAll('[data-ref]').length,2);
 $('[data-ref=m2]').click();
 assert.equal($('.learn-material.highlight').id,'material-m2');
 $('[data-close=learn-materials]').click();
 $('.learn-header [data-action=new]').click();
 await flush();
 assert.equal(root.querySelectorAll('[data-pick-note]').length,3);
 $('[data-action=history]').click();
 assert.equal($('#learn-history-dialog').open,true);
 $('[data-chat]').click();
 await flush();
 assert.equal($('#learn-history-dialog').open,false);
 assert.ok($('#learn-scope').textContent.includes(target.title));
 assert.equal($('.learn-question').textContent,asked.question);
});
