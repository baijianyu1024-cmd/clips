import test from "node:test";
import assert from "node:assert/strict";
import { createCoverService } from "../../extension/cover-service.js";

function area() {
  const data = {};
  return { data, get: async keys => Object.fromEntries([keys].flat().map(k=>[k,data[k]])), set: async v => Object.assign(data,v), remove:async k=>{delete data[k];} };
}
function fixture() {
  const storage = {local:area(),session:area()};
  const grants = new Set(["https://api.deepseek.com/*"]);
  const permissions = {contains: async ({origins})=>grants.has(origins[0]),remove: async ({origins})=>grants.delete(origins[0])};
  const requests = [];
  const service = createCoverService({storage,permissions,
    credentials:async()=>({key:"fake-ds",config:{model:"test"}}),
    generate:async input=>{requests.push(input);return {type:"image/jpeg",base64:"fixture"};}
  });
  const save = (key="",remember=false,model)=>service.config("COVER_CONFIG_SAVE",{key,remember,model});
  return { storage, grants, service, save, requests };
}
const origin="https://ark.cn-beijing.volces.com/*";
const note = {id:crypto.randomUUID(),revision:5,title:"纸桥",coreSummary:{text:"协作"},thought:"不发送",clips:[{text:"引用"}]};
const input = {noteId:note.id,revision:note.revision,style:"editorial"};
const library = {request:async()=>({notes:[note]}),check:async()=>{}};

test("cover credentials stay independent, default to one session and never echo", async()=>{
  const {storage,grants,service,save}=fixture();
  storage.local.data.savedApiKey="ds";
  await assert.rejects(save("fixture"),/允许/);
  assert.deepEqual(storage.session.data,{});
  grants.add(origin);
  await assert.rejects(save(""),/填写/);
  await assert.rejects(save("foo\nbar"),/格式/);
  assert.deepEqual(await save("fixture"),{configured:true,remember:false,allowed:true,model:"flash"});
  assert.deepEqual(storage.local.data,{savedApiKey:"ds"});
  assert.equal(storage.session.data.coverApiKey,"fixture");
  await save("",true);
  assert.equal(storage.local.data.savedCoverApiKey,"fixture");
  assert.deepEqual(storage.session.data,{});
  await save("fixture2",false);
  assert.deepEqual(storage.local.data,{savedApiKey:"ds",coverModel:"flash"});
  assert.deepEqual(await service.config("COVER_CONFIG_CLEAR"),{configured:false,remember:false,allowed:false,model:"flash"});
  assert.deepEqual(storage.session.data,{});
  assert.deepEqual([...grants],["https://api.deepseek.com/*"]);
});
test("generation requires key, permission, valid style, current revision and a single active request",async()=>{
  const {service,grants,save,requests}=fixture();
  await assert.rejects(service.preview(input,library),/配置/);
  grants.add(origin);
  await save("fake");
  for(const change of [{revision:4},{noteId:crypto.randomUUID()},{style:"custom"}])
    await assert.rejects(service.preview({...input,...change},library));
  await assert.rejects(service.preview(input,{...library,check:async()=>{throw Error("切换");}}),/切换/);
  assert.equal(requests.length,0);
  const first=service.preview({...input,title:"伪造",summary:"伪造",endpoint:"https://invalid.test/"},library);
  await assert.rejects(service.preview(input,library),/正在/);
  assert.equal((await first).type,"image/jpeg");
  assert.deepEqual(requests,[{title:"纸桥",summary:"协作",style:"editorial",model:"flash",deepseek:{key:"fake-ds",model:"test"},key:"fake"}]);
  grants.delete("https://api.deepseek.com/*");
  await service.preview(input,library);
  assert.equal(requests[1].deepseek,null);
  grants.delete(origin);
  await assert.rejects(service.preview(input,library),/配置/);
  assert.equal(requests.length,2);
});

test("upgrading defaults existing keys to Flash and respects only the saved model", async()=>{
  const {storage,grants,service,save,requests}=fixture();
  grants.add(origin);
  storage.local.data.savedCoverApiKey="existing";
  const read=()=>service.config("COVER_CONFIG_GET");
  assert.deepEqual(await read(),{configured:true,remember:true,allowed:true,model:"flash"});
  await service.preview({...input,model:"flash"},library);
  assert.equal(requests[0].model,"flash");
  assert.equal(requests[0].key,"existing");
  for (const model of ["other",null,"",{},false])
    await assert.rejects(save("replacement",false,model),/生图模型/);
  assert.equal(storage.local.data.savedCoverApiKey,"existing");
  assert.equal((await read()).model,"flash");
  assert.equal((await save("",true,"4.0")).model,"4.0");
  await assert.rejects(service.preview({...input,model:"flash"},library),/模型已更改/);
  await assert.rejects(service.preview({...input,model:"other"},library),/模型已更改/);
  assert.equal(requests.length,1);
  await service.preview(input,library);
  assert.equal(requests[1].model,"4.0");
  assert.equal(requests[1].key,"existing");
  assert.equal((await save("",false)).model,"4.0");
  assert.equal((await save("",false,"flash")).model,"flash");
  assert.equal(storage.local.data.savedCoverApiKey,undefined);
  assert.equal(storage.session.data.coverApiKey,"existing");
  assert.equal((await save("",false,"4.0")).model,"4.0");
  assert.deepEqual(await service.config("COVER_CONFIG_CLEAR"),{configured:false,remember:false,allowed:false,model:"4.0"});
  assert.deepEqual(storage.local.data,{coverModel:"4.0"});
  storage.local.data.coverModel="not-supported";
  assert.equal((await read()).model,"flash");
});
