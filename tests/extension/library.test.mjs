import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {diskFolder} from './folder-fixture.mjs';
import {openFolder,createFolderRepository} from '../../extension/folder-store.js';

test('shared library UI writes actual files: create, records, summary, drafts, tags and reopening',async t=>{
 const interval=globalThis.setInterval;globalThis.setInterval=(...args)=>interval(...args).unref();t.after(()=>{globalThis.setInterval=interval;});
 const disk=await diskFolder(t),target={...await openFolder(disk.root),connection:'session'},repo=createFolderRepository(disk.root,target.id);
 // 0.15.0 side-panel AI summaries were stored without optional images/edited.
 // Start from that on-disk format, not only notes created by this UI.
 const seeded=(await repo.request({method:'POST',body:{id:crypto.randomUUID(),fields:{title:'侧栏 AI 摘要兼容验证'}}})).note;
 const png=Buffer.from([137,80,78,71,13,10,26,10,0,0]).toString('base64');
 const {image}=await repo.request({path:'/api/media',method:'POST',body:{name:'示意图.png',base64:png}});
 const legacy=JSON.parse(await disk.read('clips.json'));
 const illustrated={id:crypto.randomUUID(),text:'',thought:'**结合图示**',images:[image],createdAt:seeded.createdAt,sourceUrl:'https://example.org/read',sourceTitle:'阅读手记',videoTime:null};
 legacy.notes[0].clips=[
   illustrated,
   {...illustrated,id:crypto.randomUUID(),text:'引用一段',thought:'带图批注'},
   {...illustrated,id:crypto.randomUUID(),thought:''},
 ];
 legacy.notes[0].published='2024.2.19';
 legacy.notes[0].coreSummary={id:crypto.randomUUID(),text:'- 从侧栏保存的纯文字摘要',origin:'ai',scope:'原文与随读记录',provider:'DeepSeek',model:'deepseek-flash',createdAt:seeded.createdAt};
 legacy.notes[0].coreSummaryHistory=[{...legacy.notes[0].coreSummary,id:crypto.randomUUID(),text:'上一版纯文字摘要'}];
 await disk.write('clips.json',JSON.stringify(legacy));
 const dom=new JSDOM(await readFile(new URL('../../extension/library.html',import.meta.url),'utf8'),{url:'https://extension.test/library.html',pretendToBeVisual:true});
 t.after(()=>dom.window.close());
 for(const name of ['window','document','localStorage','sessionStorage','location','history','HTMLElement','HTMLInputElement','HTMLTextAreaElement','HTMLDialogElement','Element','Node','MutationObserver','Event','MouseEvent','getComputedStyle','navigator'])Object.defineProperty(globalThis,name,{configurable:true,value:typeof dom.window[name]==='function'&&name==='getComputedStyle'?dom.window[name].bind(dom.window):dom.window[name]});
 window.confirm=()=>true;window.scrollTo=()=>{};Element.prototype.scrollIntoView=()=>{};
 globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
 document.fonts=new window.EventTarget();
 HTMLDialogElement.prototype.showModal=function(){this.open=true;};HTMLDialogElement.prototype.close=function(){this.open=false;};
 globalThis.requestAnimationFrame=window.requestAnimationFrame.bind(window);globalThis.cancelAnimationFrame=window.cancelAnimationFrame.bind(window);
 const cache={clipsStorageTarget:target};globalThis.chrome={runtime:{id:'test',getURL:path=>'https://extension.test/'+path,async sendMessage(m){try{return {ok:true,data:await repo.request(m.request)};}catch(e){return {ok:false,error:e.message,status:e.status};}}},tabs:{query:async()=>[]},storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,cache[k]])),set:async values=>Object.assign(cache,values),remove:async keys=>(Array.isArray(keys)?keys:[keys]).forEach(k=>delete cache[k])},onChanged:{addListener(){}}}};
 await import('../../extension/library-app.js?integration');
 const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],until=async pred=>{for(let i=0;i<250;i++){if(pred())return;await new Promise(r=>setTimeout(r,10));}assert.fail('Timed out: '+document.body.textContent.slice(-1800));};
 const clickText=(text,scope=document)=>{const b=[...scope.querySelectorAll('button')].find(b=>b.textContent.trim()===text);assert.ok(b,'Button '+text);b.click();};
 const input=(selector,value)=>{const el=$(selector);assert.ok(el,selector);const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));};
 const submit=selector=>$(selector).dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 const pause=()=>new Promise(r=>setTimeout(r,40));
 await until(()=>!!$('.reading-book'));
 const rail = $('.sidebar');
 $('.rail-toggle').click();
 await until(()=>rail.dataset.compact==='true');
 assert.equal($('.rail-toggle').getAttribute('aria-expanded'),'false');
 assert.equal($('.sidebar [aria-current="page"]').getAttribute('aria-label'),'笔记库');
 $('.rail-tags').click();
 await until(()=>rail.dataset.compact==='false');
 assert.equal($('.rail-toggle').getAttribute('aria-expanded'),'true');
 assert.ok($('.continue-shelf[aria-label="继续阅读"] .reading-book canvas'));
 assert.ok(!$('.library-home').textContent.includes('从侧栏保存的纯文字摘要'));
 assert.ok($('.book-name').title.includes('发布于 2024年2月'));
 assert.equal($('.book-meta time[data-last-read="true"]'), null);
 $('.reading-book').click();await until(()=>!!$('.note-detail'));
 assert.equal($('.passage-illustrated .passage-note strong')?.textContent,'结合图示');
 assert.equal($('.passage-illustrated .clip-origin a')?.href,illustrated.sourceUrl);
 assert.equal($('.passage-illustrated .passage-text'),null);
 assert.equal(all('.passage-illustrated img').length,1);
 assert.ok($('.passage-pair .passage-original + .passage-note img'));
 assert.ok($('.passage-solo .passage-figures img'));
 $('.passage-illustrated .reading-event-image').click();
 await until(()=>!!$('dialog.lightbox img'));
 $('dialog.lightbox [aria-label="关闭"]').click();
 await until(()=>!$('dialog.lightbox'));
 $('[aria-label="返回列表"]').click();
 await until(()=>$('.book-meta time[data-last-read="true"]')?.textContent.includes('上次阅读'));
 async function editShelfNote() {
   $('.shelf-more').click();
   await until(()=>!!$('.shelf-edit'));
   $('.shelf-edit').click();
   await until(()=>!!$('dialog.editor-modal input[type="month"]'));
 }
 await editShelfNote();
 assert.equal($('dialog.editor-modal input[type="month"]').value,'2024-02');
 input('dialog.editor-modal [aria-label="笔记标题"]','侧栏 AI 摘要兼容验证（已改名）');await pause();submit('dialog.editor-modal form');
 await until(()=>!$('dialog.editor-modal')&&!!$('.reading-book'));
 assert.equal((await repo.request()).notes[0].published,'2024.2.19');
 await editShelfNote();
 input('dialog.editor-modal input[type="month"]','2025-03');await pause();submit('dialog.editor-modal form');
 await until(()=>!$('dialog.editor-modal')&&!!$('.reading-book'));
 assert.equal((await repo.request()).notes[0].published,'2025-03');
 clickText('全部记录');await until(()=>!!$('.library-record')&&document.body.textContent.includes('从侧栏保存的纯文字摘要'));
 $('.library-add').click();await until(()=>$('dialog.editor-modal'));
 input('.title-input','共享界面验证');await pause();submit('dialog.editor-modal form');await until(()=>!$('dialog.editor-modal'));
 let note=(await repo.request()).notes[0];assert.equal(note.title,'共享界面验证');
 // Detail entry uses the same records UI as the hosted notebook.
 await until(()=>document.body.textContent.includes('共享界面验证'));
 await until(()=>$('.note-detail'));
 clickText('记一笔');await until(()=>$('[aria-label="我的想法内容"]'));
 input('[aria-label="我的想法内容"]','**本地与云端共用界面**');await pause();submit('form.reading-inline-editor');await until(()=>!$('form.reading-inline-editor'));
 note=(await repo.request()).notes[0];assert.equal(note.clips.length,1);assert.equal(note.clips[0].thought,'**本地与云端共用界面**');assert.ok($('.reading-log strong'));
 assert.ok($('.reading-event > .passage-thought strong'));
 assert.equal($('.reading-event .passage-pair'),null);
 // A new record starts empty and its draft survives a component round trip.
 clickText('记一笔');await until(()=>$('[aria-label="我的想法内容"]'));assert.equal($('[aria-label="我的想法内容"]').value,'');input('[aria-label="我的想法内容"]','下一条未保存');await pause();assert.ok(Object.values(localStorage).some(v=>v.includes('下一条未保存')));clickText('放弃修改');await pause();
 // The summary is edited inline and keeps the most recent record revision.
 clickText('自己写');await until(()=>$('section.core-summary textarea'));input('section.core-summary textarea','- 简洁的核心摘要');await pause();clickText('保存摘要');await until(()=>!$('section.core-summary textarea'));assert.equal((await repo.request()).notes[0].coreSummary.text,'- 简洁的核心摘要');
 $('[aria-label="管理标签"]').click();await until(()=>$('[aria-label="新标签名称"]'));input('[aria-label="新标签名称"]','测试标签');await pause();submit('.tag-manager-create');await until(()=>!!$('[aria-label="重命名标签 测试标签"]'));
 $('[aria-label="重命名标签 测试标签"]').click();await pause();input('input[aria-label="重命名标签 测试标签"]','已改名');await pause();submit('.tag-rename-form');await until(()=>!!$('[aria-label="筛选标签 已改名"]'));$('[aria-label="关闭标签管理"]').click();await pause();
 const reopened=createFolderRepository(disk.root,target.id);assert.equal((await reopened.request()).notes[0].clips.length,1);assert.ok((await reopened.request({path:'/api/tags'})).tags.some(t=>t.name==='已改名'));
 // Cancelling deletion is a no-op; confirming removes exactly one record.
 let confirmation='';window.confirm=m=>{confirmation=m;return false;};
 $('.reading-log [aria-label="删除记录"]').click();await pause();
 assert.match(confirmation,/随读记录/);assert.equal((await repo.request()).notes[0].clips.length,1);
 window.confirm=()=>true;$('.reading-log [aria-label="删除记录"]').click();
 await until(()=>!$('.reading-log [aria-label="删除记录"]'));assert.equal((await repo.request()).notes[0].clips.length,0);
 assert.equal((await repo.request()).notes[0].coreSummary.text,'- 简洁的核心摘要');
 window.confirm=()=>false;clickText('删除笔记');await pause();assert.equal((await repo.request()).notes[0].deletedAt,null);
 window.confirm=()=>true;clickText('删除笔记');await until(()=>!$('.note-detail') && !!$('.library-heading'));
 assert.ok((await repo.request()).notes.find(n=>n.id===note.id).deletedAt);
 clickText('已删除');
 await until(()=>!!$('.shelf-card[aria-label="打开《共享界面验证》"]'));
 $('.shelf-card[aria-label="打开《共享界面验证》"]').click();
 await until(()=>$('.note-detail')?.textContent.includes('共享界面验证'));
 clickText('恢复');await pause();assert.equal((await repo.request()).notes.find(n=>n.id===note.id).deletedAt,null);
 // A sidebar tag remains the destination while record tabs and optional filters change.
 const tagButton = () => $('.sidebar .topic[title="已改名"]');
 tagButton().click();
 await until(() => $('.library-heading h1')?.textContent === '# 已改名');
 clickText('全部记录');await pause();clickText('想法');await pause();
 await until(() => $('.record-filters [aria-pressed="true"]')?.textContent === '想法');
 tagButton().click();
 $('.library-filter-menu input[type="checkbox"]').click();
 await until(() => !!$('.reset-shelf-filters'));
 $('.reset-shelf-filters').click();await pause();
 assert.equal(tagButton().getAttribute('aria-current'),'page');
 assert.equal(all('.sidebar [aria-current="page"]').length,1);
 assert.equal($('.record-filters [aria-pressed="true"]').textContent,'想法');
 assert.equal(new URLSearchParams(location.search).get('tag'),'已改名');
 assert.equal($('.reset-shelf-filters'),null);
 // The active destination preselects a removable tag for each new note.
 for (const remove of [false, true]) {
   clickText('新建笔记', $('.library-heading'));
   await until(() => $('dialog[aria-label="新建笔记"] [aria-label="移除标签 已改名"]'));
   const title = remove ? '移除默认标签的笔记' : '保留默认标签的笔记';
   if (remove) $('[aria-label="移除标签 已改名"]').click();
   input('.title-input',title);await pause();submit('dialog.editor-modal form');
   await until(() => $('.note-title')?.textContent === title);
   assert.deepEqual((await reopened.request()).notes.find(n => n.title === title).tags,remove ? [] : ['已改名']);
   $('[aria-label="返回列表"]').click();
   await until(() => $('.library-heading h1')?.textContent === '# 已改名');
 }
 // Unmount to remove polling timers before closing the DOM.
 dom.window.close();
});
