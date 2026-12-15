import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMaterials,retrieve,validateAnswer} from '../../extension/learning-retrieval.js';
import {createLearningEngine} from '../../extension/learning-engine.js';

const id=()=>crypto.randomUUID();
const note={id:id(),title:'林间观察',coreSummary:{text:'植物图鉴'},clips:[{id:id(),text:'手动摘录'}]};
const other={id:id(),title:'另一篇',thought:'阳光'};
const snapshot={id:id(),sourceUrl:'https://example.org/tree',blocks:Array.from({length:21},(_,i)=>({
  id:'p'+i,type:'paragraph',text:i===7?'叶片吸收阳光。':'枝叶间的影子 '+i
}))};
const snapshots=[{id:id(),blocks:[{type:'image'}]},snapshot,{id:id(),blocks:[{id:'old',text:'过去的版本'}]}];
const chat={turns:[]};
const {materials}=await buildMaterials([note,other],async ({path})=>({snapshots:path.endsWith(note.id)?snapshots:[]}));

test('a single-note overview samples the newest text snapshot without keyword matches',()=>{
  const {found,selected}=retrieve(materials,'这篇文章讲了什么？',[],chat,[note.id]);
  assert.deepEqual(selected.map(m=>m.blockId),['p0','p5','p10','p15','p20']);
  assert.ok(selected.every(m=>m.snapshotId===snapshot.id&&m.noteId===note.id));
  assert.deepEqual(found,selected);
  for(const scope of [[],[note.id,other.id],[other.id],[id()]]){
    assert.deepEqual(retrieve(materials,'概括原文',[],chat,scope).selected,[]);
  }
  assert.deepEqual(retrieve(materials,'总结一下我的想法',[],chat,[note.id]).selected,[]);
});

test('precise questions stay focused even with generic planner output and previous out-of-scope evidence',()=>{
  const prior=materials.find(m=>m.noteId===other.id);
  const {found,selected}=retrieve(materials,'继续解释阳光',['概括原文'],{turns:[{used:[prior.id]}]},[note.id]);
  assert.deepEqual(selected.map(m=>m.blockId),['p7','p6','p8']);
  assert.ok(found.every(m=>m.noteId===note.id));
  assert.throws(()=>validateAnswer({paragraphs:[{type:'evidence',text:'无关引用',references:[prior.id]}]},selected.map(m=>m.id)),/引用/);
});

test('overview passages share ranking, deduplication and input limits with precise search hits',()=>{
  const rows=materials.map(m=>({...m,text:m.text.padEnd(1400,'林')}));
  for(let i=0;i<25;i++)rows.unshift({id:id(),noteId:note.id,title:note.title,kind:i>=18?'image':'thought',text:'林'.repeat(i>=18?1800:1400)});
  const {found,selected}=retrieve(rows,'提炼这部分笔记的核心观点',['林间观察','阳光'],chat,[note.id]);
  assert.equal(selected[0].blockId,'p7');
  for(const blockId of ['p0','p10','p20'])assert.ok(selected.some(m=>m.blockId===blockId));
  assert.equal(new Set(selected.map(m=>m.id)).size,selected.length);
  assert.ok(selected.length<=18&&selected.reduce((n,m)=>n+m.text.length,0)<=22000);
  assert.equal(selected.filter(m=>m.kind==='image').length,4);
  assert.ok(selected.every(m=>found.includes(m)));
});

test('a summary-only query rewrite still sends citable original text to the answer model',async()=>{
  const reply=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
  const run=createLearningEngine({
    allowed:async()=>true,credentials:async()=>({key:'test',config:{model:'fixture'}}),
    request:async ({path,body})=>{
      if(path==='/api/notes')return {notes:[note,other]};
      if(path==='/api/materials?note='+note.id)return {snapshots};
      if(path.startsWith('/api/learning?id='))return {chat:null};
      if(path==='/api/learning')return body;
      throw new Error('unexpected request '+path);
    },
    fetcher:async(_url,{body})=>{
      const payload=JSON.parse(body);
      if(payload.max_tokens===500)return reply({queries:['植物图鉴']});
      const {evidence}=JSON.parse(payload.messages.at(-1).content);
      const tail=evidence.find(m=>m.kind==='original'&&m.text.endsWith(' 20'));
      return reply({paragraphs:[{type:'evidence',text:tail.text,references:[tail.reference]}]});
    },
  });
  const {chat:result}=await run('ask',{chatId:id(),turnId:id(),revision:0,question:'请总结这篇文章',scope:[note.id]});
  const turn=result.turns[0],ref=turn.answer[0].references[0];
  assert.ok(turn.used.includes(ref)&&turn.retrieved.includes(ref));
  assert.equal(result.materials.find(m=>m.id===ref).blockId,'p20');
});
