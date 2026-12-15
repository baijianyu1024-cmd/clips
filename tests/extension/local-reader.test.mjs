import test from 'node:test';
import assert from 'node:assert/strict';
import {createFields} from '../../extension/core.js';
import {openFolder, createFolderRepository} from '../../extension/folder-store.js';
import {createLibraryPlatform} from '../../extension/library-platform.js';
import {buildMaterials} from '../../extension/learning-retrieval.js';
import {diskFolder} from './folder-fixture.mjs';

const url='https://example.org/book', text='一段已经保存的文字，供本地阅读。\n\n另一段可以在这里摘录的原文。';
const uuid=()=>crypto.randomUUID();
async function setup(t) {
  const disk=await diskFolder(t), target={...await openFolder(disk.root),connection:'reader'};
  const repo=createFolderRepository(disk.root,target.id);
  const {note}=await repo.request({method:'POST',body:{id:uuid(),fields:createFields({url,title:'本地阅读'})}});
  const adapter={target:async()=>target,cloud:repo.request};
  const platform=createLibraryPlatform({target,adapter,storage:{},baseURL:'https://extension.test/library.html'});
  const post=body=>platform.request('/api/reader',{method:'POST',body:JSON.stringify({noteId:note.id,...body})});
  const get=async query=>(await platform.request('/api/reader?'+query)).json();
  return {disk,target,repo,note,adapter,platform,post,get};
}

test('legacy captured materials open without migrating the index and use the existing local image route',async t=>{
  const {disk,repo,note,platform,get}=await setup(t);
  const id=uuid(), noteId=note.id;
  const form=new FormData();
  form.set('file',new Blob([Buffer.from([137,80,78,71,13,10,26,10,0,0])],{type:'image/png'}),'drawing.png');
  const {image}=await (await platform.request('/api/media',{method:'POST',body:form})).json();
  await repo.request({path:'/api/materials',method:'POST',body:{id,noteId,url,text,images:[image]}});
  const index=JSON.parse(await disk.read('clips.json'));
  index.materials=[{id,noteId,createdAt:index.materials[0].createdAt}];
  await disk.write('clips.json',JSON.stringify(index));
  const {snapshots}=await get('noteId='+noteId);
  assert.equal(snapshots[0].blockCount,3);
  assert.equal(snapshots[0].sourceUrl,url);
  assert.ok(!('blocks' in snapshots[0]));
  const {snapshot}=await get('id='+id+'&noteId='+noteId);
  assert.equal(snapshot.coverage,'partial');
  assert.equal(snapshot.blocks[2].imageKey,image.key);
  assert.match(await platform.media('/api/media?key='+encodeURIComponent(image.key)),/^data:image\/png;base64,/);
  assert.deepEqual(JSON.parse(await disk.read('clips.json')),index);
});

test('manual preview writes nothing, saving is idempotent and reading, annotations and retrieval share block IDs',async t=>{
  const {disk,target,note,repo,post,get}=await setup(t);
  const before=await disk.read('clips.json');
  const {article}=await (await post({action:'manual',url,text})).json();
  assert.equal(article.method,'manual');
  assert.equal(await disk.read('clips.json'),before);
  const id=uuid(), save={action:'save',id,article};
  const {snapshot}=await (await post(save)).json();
  assert.deepEqual((await (await post(save)).json()).snapshot,snapshot);
  assert.equal((await get('noteId='+note.id)).snapshots.length,1);
  const block=snapshot.blocks[1], anchor={snapshotId:id,blockId:block.id,start:0,end:3};
  const clip={id:uuid(),anchor,text:block.text.slice(0,3),thought:'回顾这一段',sourceUrl:url};
  await repo.request({method:'PATCH',body:{action:'add_clip',id:note.id,revision:note.revision,clip}});
  const reopened=createFolderRepository(disk.root,target.id);
  const {notes}=await reopened.request();
  assert.deepEqual(notes[0].clips[0].anchor,anchor);
  assert.deepEqual((await reopened.request({path:'/api/reader?id='+id})).snapshot,snapshot);
  const {materials}=await buildMaterials(notes,reopened.request);
  assert.ok(materials.some(m=>m.snapshotId===id && m.blockId===block.id && m.text===block.text));
});

test('imports retain block positions, ignore supplied image locations and cannot switch sources, folders or notes',async t=>{
  const {disk,repo,note,post,platform,adapter}=await setup(t);
  const id=uuid(), heading={id:'b-7',type:'heading',text:'这是一段标题',level:2};
  const article={method:'import',sourceUrl:url,blocks:[heading,{id:'b-9',text:'图例',type:'image',imageKey:'../other',imageUrl:'https://example.org/private.png'}]};
  const {snapshot}=await (await post({action:'save',id,article})).json();
  assert.deepEqual(snapshot.blocks,[heading,{id:'b-9',text:'图例',type:'image'}]);
  const {note:other}=await repo.request({method:'POST',body:{id:uuid(),fields:createFields({url,title:'另一篇'})}});
  const before=await disk.read('clips.json');
  for(const body of [
    {action:'preview',url},{action:'manual',url,text:'太短'},{action:'manual',url:'https://example.org/wrong',text},
    {action:'save',id:uuid(),article:{...article,sourceUrl:'https://example.org/other'}},
    {action:'save',id:uuid(),article:{...article,blocks:[heading,heading]}},
    {action:'save',id:'../other',article},{action:'save',id,article,noteId:other.id}
  ])assert.equal((await post(body)).ok,false);
  assert.equal((await platform.request('/api/reader?id='+id+'&noteId='+other.id)).ok,false);
  assert.equal((await platform.request('/api/reader?id=../other&noteId='+note.id)).ok,false);
  const folder=await diskFolder(t), second=await openFolder(folder.root);
  adapter.cloud=createFolderRepository(folder.root,second.id).request;
  assert.equal((await post({action:'save',id:uuid(),article})).status,409);
  assert.equal(await disk.read('clips.json'),before);
});
