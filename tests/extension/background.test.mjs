import test from "node:test";
import assert from "node:assert/strict";


const plan = {subject:'测试主题',main:{claim:'工作重心改变',reason:'执行减少而判断增加',evidence:'更多时间用于判断'},mechanism:null,connection:null};
const planningResponse = () => Response.json({choices:[{message:{content:JSON.stringify(plan)},finish_reason:'stop'}]});
const writingResponse = (body='只改变工作重心，不等于损耗转移。',finish='stop') => new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify({paragraphs:[{heading:'工作重心改变',body}]})},finish_reason:finish}]})+'\n\ndata: [DONE]\n\n');

const local = {}, session = {}, listeners = {};
function storage(data) { return { setAccessLevel: async () => {}, get: async keys => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(k => [k, data[k]])), set: async values => Object.assign(data, structuredClone(values)), remove: async key => { delete data[key]; } }; }
const event = name => ({ addListener: f => { listeners[name] = f; } });
let allowed = true;
globalThis.chrome = {
  storage: { local: storage(local), session: storage(session) },
  runtime: { id: "test-extension", getURL: p => "chrome-extension://test-extension/" + p, getPlatformInfo: async () => ({}), onConnect: event("connect"), onInstalled: event("installed"), onMessage: event("message") },
  action: { onClicked: event("action") }, commands: { onCommand: event("command") }, contextMenus: { onClicked: event("context"), removeAll: f => f(), create: () => {} },
  permissions: { contains: async () => allowed },
  tabs: { query: async () => [{ id: 10, url: "https://example.test/", status: "complete" }] },
  scripting: { executeScript: async () => [{ result: { status: 200, data: { notes: [] } } }] },
};
await import("../../extension/background.js");
const own = { id: chrome.runtime.id, url: chrome.runtime.getURL("panel.html") };
const dispatch = message => new Promise(resolve => listeners.message(message, own, resolve));
test("websites and tab content cannot call privileged actions", () => {
  assert.equal(listeners.message({ type: "CONFIG_GET" }, { id: chrome.runtime.id, tab: { id: 1 }, url: "https://example.com" }, () => assert.fail()), false);
  assert.equal(listeners.message({ type: "CONFIG_GET" }, { id: "other", url: own.url }, () => assert.fail()), false);
});
test("key is session-only by default; config status never returns the key", async () => {
  const result = await dispatch({ type: "CONFIG_SAVE", input: { key: "FAKE_TEST_KEY_NOT_A_SECRET", model: "deepseek-flash", remember: false, baseUrl: "https://attacker.invalid" } });
  assert.equal(result.ok, true); assert.equal(session.apiKey, "FAKE_TEST_KEY_NOT_A_SECRET"); assert.equal(local.savedApiKey, undefined);
  assert.equal(local.aiConfig.baseUrl, "https://api.deepseek.com");
  const status = await dispatch({ type: "CONFIG_GET" }); assert.equal(status.data.configured, true); assert.equal(JSON.stringify(status).includes("FAKE_TEST"), false);
});
test("saving credentials requires the explicit DeepSeek origin grant", async () => {
  allowed = false; const result = await dispatch({ type: "CONFIG_SAVE", input: { key: "ANOTHER_FAKE_KEY", model: "deepseek-flash" } }); allowed = true;
  assert.equal(result.ok, false); assert.equal(session.apiKey, "FAKE_TEST_KEY_NOT_A_SECRET");
});
test("unconfigured library rejects requests without accessing a website", async () => {
  for (const request of [{ path: "https://evil.invalid", method: "POST" }, { path: "/api/notes", method: "DELETE" }, { path: "/unsupported", method: "GET" }]) assert.equal((await dispatch({ type: "CLOUD", request })).ok, false);
});
test("AI request uses only the chosen material and preserves original note target", async () => {
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return new Response('data: {"choices":[{"delta":{"content":"这是测试摘要"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "Content-Type": "text/event-stream" } });
  };
  local.activeNoteId = "B";
  const result = await dispatch({ type: "AI_GENERATE", input: { id: "job-A", noteId: "A", sourceUrl: "https://example.com/a", title: "A", text: "用户确认的材料", scope: "摘录" } });
  assert.equal(result.ok, true); assert.equal(request.url, "https://api.deepseek.com/chat/completions");
  const body = JSON.parse(request.init.body); assert.equal(body.stream, true); assert.equal(body.messages.length, 2); assert.equal(body.messages.some(m => m.content.includes("FAKE_TEST_KEY")), false);
  assert.equal(local["unconfigured:aiJob:A"].record.text, "这是测试摘要"); assert.equal(local["unconfigured:aiJob:B"], undefined); assert.equal(local.activeNoteId, "B");
});
test("core generation keeps its destination and expected summary version across tab switches", async () => {
  let payload;
  globalThis.fetch = async (_url, init) => { payload = JSON.parse(init.body); return payload.stream ? writingResponse() : planningResponse(); };
  local.activeNoteId = "another-note";
  const result = await dispatch({ type: "AI_GENERATE", input: { id: "core-job", noteId: "core-note", sourceUrl: "https://example.com/core", text: "正文与我的想法", scope: "正文 + 记录", purpose: "core", expectedCoreSummaryId: "previous-summary" } });
  assert.equal(result.ok, true); assert.equal(local["unconfigured:aiJob:core-note"].purpose, "core");
  assert.equal(local["unconfigured:aiJob:core-note"].expectedCoreSummaryId, "previous-summary");
  assert.match(payload.messages[0].content, /核心摘要/); assert.equal(local.activeNoteId, "another-note");
});
test("network, API, and interrupted jobs expose actionable errors without secrets", async () => {
  globalThis.fetch = async () => new Response('{"error":"secret-like upstream text"}', { status: 401 });
  const result = await dispatch({ type: "AI_GENERATE", input: { id: "job-error", noteId: "A", sourceUrl: "https://example.com/a", text: "材料", scope: "片段" } });
  assert.equal(result.ok, false); assert.match(result.error, /API Key 无效/); assert.equal(result.error.includes("secret-like"), false);
  local["unconfigured:aiJob:stale"] = { status: "running" };
  assert.equal((await dispatch({ type: "JOB_GET", noteId: "stale" })).data.status, "error");
});
test("remove key clears both persistence modes", async () => {
  await dispatch({ type: "CONFIG_SAVE", input: { key: "FAKE_TEST_KEY_NOT_A_SECRET", model: "deepseek-flash", remember: true } });
  assert.equal(local.savedApiKey, "FAKE_TEST_KEY_NOT_A_SECRET");
  await dispatch({ type: "CONFIG_CLEAR" }); assert.equal(local.savedApiKey, undefined); assert.equal(session.apiKey, undefined);
});
test("understanding requires only the reading question and never persists a note or AI job", async () => {
  session.apiKey = 'FAKE_UNDERSTANDING_TEST_KEY';
  const before = structuredClone(local);
  let body;
  globalThis.fetch = async (_url, options) => { body = JSON.parse(options.body); return Response.json({ choices: [{ message: { content: '这里指检索增强生成。' }, finish_reason: 'stop' }] }); };
  const result = await dispatch({ type: 'UNDERSTAND', input: { query: 'RAG', context: '检索并引用知识库', scope: '部分页面正文', mode: 'explain' } });
  assert.equal(result.ok, true); assert.match(result.data.text, /检索增强生成/); assert.equal(body.stream, false);
  assert.deepEqual(local, before); delete session.apiKey;
});
test('summary sends inline vision context through Flash without persisting captured images', async () => {
  session.apiKey = 'FAKE_VISION_TEST'; let body;
  globalThis.fetch = async (_url, init) => { body = JSON.parse(init.body); return body.stream ? writingResponse() : planningResponse(); };
  const result = await dispatch({type:'AI_GENERATE',input:{id:'visual-job',noteId:'visual-note',sourceUrl:'https://example.com/a',text:'说明图片',supplement:'关注图中依赖关系',scope:'当前图像',purpose:'core',images:[{dataUrl:'data:image/png;base64,AAAA',label:'画板'}]}});
  assert.equal(result.ok,true); assert.equal(body.model,'deepseek-flash'); assert.equal(body.messages[1].content[2].type,'image_url');
  const material = JSON.parse(body.messages[1].content[0].text);
  assert.equal(material.reader_supplement, '关注图中依赖关系');
  assert.equal(material.reading_material, '说明图片');
  assert.equal(JSON.stringify(local).includes('data:image'),false); delete session.apiKey;
});
test("Supadata settings are independent, permission gated and never expose the key", async () => {
  allowed = false;
  assert.equal((await dispatch({ type: "TRANSCRIPT_CONFIG_SAVE", input: { key: "FAKE_SUPADATA", remember: true } })).ok, false);
  allowed = true;
  assert.equal((await dispatch({ type: "TRANSCRIPT_CONFIG_SAVE", input: { key: "FAKE_SUPADATA", remember: false } })).ok, true);
  assert.equal(session.supadataKey, "FAKE_SUPADATA"); assert.equal(local.savedSupadataKey, undefined);
  const status = await dispatch({ type: "TRANSCRIPT_CONFIG" }); assert.equal(status.data.configured, true); assert.equal(JSON.stringify(status).includes("FAKE_SUPADATA"), false);
  await dispatch({ type: "TRANSCRIPT_CONFIG_SAVE", input: { remember: true } }); assert.equal(local.savedSupadataKey, "FAKE_SUPADATA");
});
test("subtitle retries reuse the successful pending result and never change the pinned note", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; local.activeNoteId = "B"; return Response.json({ lang: "en", content: [{ text: "Context", offset: 12000, duration: 3000 }] }); };
  const message = { type: "TRANSCRIPT_FETCH", videoId: "dQw4w9WgXcQ" };
  const first = await dispatch(message), second = await dispatch(message);
  assert.equal(first.ok, true); assert.equal(second.ok, true); assert.equal(calls, 1); assert.equal(first.data.videoId, message.videoId); assert.equal(local.activeNoteId, "B");
  assert.equal(first.data.segments[0].start, 12);
  await dispatch({ type: "TRANSCRIPT_CONFIG_CLEAR" }); assert.equal(session.supadataKey, undefined); assert.equal(local.savedSupadataKey, undefined);
});

test('stream ports reject foreign pages, forbidden actions and stale storage contexts',async()=>{
 function port(sender){const out=[];let receive,closed=false;const p={name:'clips-ai-stream',sender,onDisconnect:{addListener:()=>{}},onMessage:{addListener:f=>receive=f},disconnect:()=>closed=true,postMessage:m=>out.push(m)};listeners.connect(p);return {out,get closed(){return closed},send:m=>receive(m)};}
 assert.equal(port({id:chrome.runtime.id,url:'https://evil.invalid',frameId:0,tab:{id:1}}).closed,true);
 const p=port(own);p.send({type:'CONFIG_GET'});await new Promise(r=>setImmediate(r));assert.equal(p.out[0].ok,false);
 const stale=port(own);stale.send({type:'UNDERSTAND',context:'other-folder',input:{question:'问题'}});await new Promise(r=>setImmediate(r));assert.match(stale.out[0].error,/资料库已切换/);
});


test('core generation makes two requests and persists only the rendered result', async () => {
  session.apiKey = 'FAKE_CORE_POLICY_TEST'; let calls=0,first;
  globalThis.fetch = async (_url,init) => {
    const body=JSON.parse(init.body);calls++;
    if(calls===1){first=body;assert.equal(body.stream,false);return planningResponse();}
    assert.equal(body.stream,true);assert.deepEqual(body.messages[1],first.messages[1]);
    return writingResponse();
  };
  const result=await dispatch({type:'AI_GENERATE',input:{id:'two-job',noteId:'two-note',sourceUrl:'https://example.com/a',text:'原始材料核对',purpose:'core'}});
  assert.equal(result.ok,true);assert.equal(calls,2);
  const job=local['unconfigured:aiJob:two-note'];assert.equal(job.status,'ready');
  assert.equal(job.record.text,'**工作重心改变** 只改变工作重心，不等于损耗转移。');
  assert.doesNotMatch(JSON.stringify(job),/FAKE_CORE_POLICY_TEST|原始材料核对|reader_basis|selected_outline/);delete session.apiKey;
});
test('truncated final summary never becomes a saveable result or triggers a third request',async()=>{
  session.apiKey='FAKE_CORE_INTERRUPTED_TEST';let calls=0;
  globalThis.fetch=async()=> ++calls===1 ? planningResponse() : writingResponse('未完成','length');
  const result=await dispatch({type:'AI_GENERATE',input:{id:'cut-job',noteId:'cut-note',sourceUrl:'https://example.com/a',text:'材料',purpose:'core',expectedCoreSummaryId:'saved-before'}});
  assert.equal(result.ok,false);assert.equal(calls,2);assert.match(result.error,/未完整/);
  const job=local['unconfigured:aiJob:cut-note'];assert.equal(job.status,'error');assert.equal(job.record,undefined);assert.equal(job.expectedCoreSummaryId,'saved-before');delete session.apiKey;
});

test("only settings pages manage the optional cover key, library sees just readiness", async () => {
  const sender = page => ({id:chrome.runtime.id,url:chrome.runtime.getURL(page)});
  const run = (page, message) => new Promise(resolve => listeners.message(message,sender(page),resolve));
  const config = {type:"COVER_CONFIG_SAVE",input:{key:"fake-cover",remember:false}};
  for (const name of ["library.html","agent.html","learning.html"]) {
    assert.equal(listeners.message(config,sender(name),()=>assert.fail()),false);
  }
  assert.equal(listeners.message({type:"COVER_AI",action:"generate"},sender("storage.html"),()=>assert.fail()),false);
  const previous=allowed; allowed=true;
  try {
    const saved = await run("storage.html",config);
    assert.deepEqual(saved,{ok:true,data:{configured:true,remember:false,allowed:true,model:"flash"}});
    assert.equal(session.coverApiKey,"fake-cover");
    const ready=await run("library.html",{type:"COVER_AI",action:"status"});
    assert.deepEqual(ready,{ok:true,data:{ready:true,model:"flash"}});
    assert.deepEqual(await run("panel.html",{type:"COVER_AI",action:"status"}),ready);
    const stale = await run("panel.html",{type:"COVER_AI",action:"generate",context:"wrong-target"});
    assert.equal(stale.ok,false);
    assert.match(stale.error,/资料库/);
    assert.deepEqual(await run("panel.html?settings=1&cover=1",{type:"COVER_CONFIG_GET"}),saved);
  } finally {delete session.coverApiKey;allowed=previous;}
});
