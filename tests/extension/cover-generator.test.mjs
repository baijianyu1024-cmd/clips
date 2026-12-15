import test from "node:test";
import assert from "node:assert/strict";
import { generateCover } from "../../extension/cover-generator.js";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const jpeg = "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpAB//Z";
const key = "TEST-ARK";
const deepseek = { key: "TEST-DEEPSEEK", model: "deepseek-flash" };
const title = "如何协同工作";
const summary = "产品和设计看到的是同一份演示，可以接手续做。";
const scene = "两只手轻轻托起一座折纸桥，桥顶有小小的行人。";
const image = () => Response.json({ data: [{ b64_json: png }] });
const plan = text => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ scene: text }) } }] });

function mock(...responses) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, ...options, body: JSON.parse(options.body) });
    const respond = responses.shift();
    if (!respond) throw new Error("Unexpected request");
    return respond();
  };
  return { fetchImpl, calls };
}

test("default to one landscape Seedream 5.0 Flash image without exposing credentials or note content", async () => {
  const { calls, fetchImpl } = mock(() => plan(scene), image);
  const result = await generateCover({
    key, title, summary: summary + " 文".repeat(900) + "截断内容", deepseek, style: "editorial", fetchImpl,
    thought: "个人想法", article: "文章全文", url: "https://example.invalid",
  });
  assert.deepEqual(result, { type: "image/png", name: "seedream-cover.png", base64: png });
  assert.equal(calls.length, 2);
  const [planner, painter] = calls;
  for (const call of calls) {
    assert.equal(call.method, "POST");
    assert.equal(call.credentials, "omit");
    assert.equal(call.redirect, "error");
    assert.ok(call.signal instanceof AbortSignal);
    assert.doesNotMatch(JSON.stringify(call.body), /TEST-|个人想法|文章全文|截断内容|example\.invalid/);
  }
  assert.equal(planner.url, "https://api.deepseek.com/chat/completions");
  assert.equal(planner.headers.Authorization, "Bearer TEST-DEEPSEEK");
  assert.equal(planner.body.model, deepseek.model);
  const input = JSON.parse(planner.body.messages[1].content);
  assert.equal(input.title, title);
  assert.ok(input.summary.startsWith(summary));
  assert.equal(input.summary.length, 1200);
  assert.equal(painter.url, "https://ark.cn-beijing.volces.com/api/v3/images/generations");
  assert.equal(painter.headers.Authorization, "Bearer TEST-ARK");
  assert.equal(painter.body.model, "doubao-seedream-5-0-flash-260915");
  assert.equal(painter.body.size, "2560x1440");
  assert.equal(painter.body.response_format, "b64_json");
  assert.ok(!("sequential_image_generation" in painter.body));
  assert.ok(!("stream" in painter.body));
  assert.ok(painter.body.prompt.includes(scene));
  assert.match(painter.body.prompt, /杂志/);
  assert.doesNotMatch(painter.body.prompt, /如何协同|产品和设计/);
});

test("title-only product research keeps the subject for planning and sends just the scene to Ark", async () => {
  const lampScene = "书桌上两盏阅读灯分别照亮一本书的左右两页。";
  const { calls, fetchImpl } = mock(() => plan(lampScene), image);
  await generateCover({ key, title: "Reading\u200b\u2063Lamp竞品调研 - 飞书云文档", deepseek, fetchImpl });
  assert.equal(calls.length, 2);
  const [system, input] = calls[0].body.messages;
  assert.deepEqual(JSON.parse(input.content), { title: "ReadingLamp竞品调研", summary: "" });
  assert.match(system.content, /产品/);
  assert.match(system.content, /场景/);
  assert.ok(calls[1].body.prompt.includes(lampScene));
  assert.doesNotMatch(calls[1].body.prompt, /ReadingLamp|飞书云文档/);
});

test("direct product comparisons keep the cleaned name but omit the summary and masked key", async () => {
  const { calls, fetchImpl } = mock(image);
  const title = "Desk\u2063Lamp竞品调研 TEST-\u200bARK - 飞书云文档";
  await generateCover({ key, title, summary, fetchImpl });
  assert.equal(calls.length, 1);
  const { prompt } = calls[0].body;
  assert.match(prompt, /DeskLamp竞品调研/);
  assert.match(prompt, /差异|不同|区别/);
  assert.doesNotMatch(prompt, /TEST-|\p{Cf}|飞书云文档|产品和设计/u);
});

test("explicit 4.0 keeps the older single-image and non-streaming controls", async () => {
  const { calls, fetchImpl } = mock(image);
  await generateCover({ key, title, fetchImpl, model: "4.0" });
  assert.equal(calls.length, 1);
  const { body } = calls[0];
  assert.equal(body.model, "doubao-seedream-4-0-260415");
  assert.equal(body.size, "2560x1440");
  assert.equal(body.response_format, "b64_json");
  assert.equal(body.sequential_image_generation, "disabled");
  assert.equal(body.stream, false);
});

test("Ark errors identify the requested model without retries or a fallback charge", async () => {
  for (const [model, label] of [["flash","Seedream 5.0 Flash"], ["4.0","Seedream 4.0"]]) {
    for (const [status, code, expected] of [
      [404, "ModelNotOpen", /开通/],
      [403, "OperationDenied.ServiceNotOpen", /开通/],
      [403, "OperationDenied.PermissionDenied", /权限/],
      [404, "InvalidEndpointOrModel.NotFound", /找不到.*无权/],
      [404, "InvalidEndpointOrModel.ModelIDAccessDisabled", /模型 ID/],
      [200, "AccessDenied", /权限/],
    ]) {
      const error = { code, message:key };
      const { calls, fetchImpl } = mock(() => Response.json(status === 200 ? {data:[{error}]} : {error}, {status}));
      await assert.rejects(generateCover({ key, title, model, fetchImpl }), e =>
        expected.test(e.message) && e.message.includes(label) && !e.message.includes(key));
      assert.equal(calls.length, 1);
    }
  }
});

test("without DeepSeek every style uses only the title, without links, emails, or the API key", async () => {
  for (const [style, expected] of Object.entries({auto:/主题/, editorial:/杂志/, woodcut:/木刻/, geometric:/几何/})) {
    const { calls, fetchImpl } = mock(image);
    await generateCover({ key, title: title + " name@example.invalid https://example.invalid " + key, summary, style, fetchImpl });
    assert.equal(calls.length, 1);
    assert.match(calls[0].body.prompt, expected);
    assert.ok(calls[0].body.prompt.includes(title));
    assert.doesNotMatch(calls[0].body.prompt, /产品和设计|example|TEST-ARK/);
  }
});

test("unsupported input and missing key never call either provider", async () => {
  const { calls, fetchImpl } = mock();
  for (const invalid of [{ key:"" }, { key:"bad\nvalue" }, { style:"constructor" }, { title:" " }]) {
    await assert.rejects(generateCover({ key, title, deepseek, fetchImpl, ...invalid }), /标题|API Key|风格/);
  }
  for (const model of ["", "constructor", "__proto__", "ep-other", ["flash"], null, 4]) {
    await assert.rejects(generateCover({ key, title, deepseek, model, fetchImpl }), /模型/);
  }
  assert.equal(calls.length, 0);
});

test("validate JPEG bytes and release the browser bitmap before returning a generated cover", async t => {
  const previous = globalThis.createImageBitmap;
  t.after(() => {
    if (previous) globalThis.createImageBitmap = previous;
    else delete globalThis.createImageBitmap;
  });
  let closed = false;
  globalThis.createImageBitmap = async blob => {
    assert.equal(blob.type, "image/jpeg");
    assert.equal(Buffer.from(await blob.arrayBuffer()).toString("base64"), jpeg);
    return { close() { closed = true; } };
  };
  const paint = () => Response.json({ data: [{ b64_json: jpeg }] });
  const { fetchImpl } = mock(paint, paint);
  assert.deepEqual(await generateCover({ key, title, fetchImpl }), { type: "image/jpeg", name: "seedream-cover.jpg", base64: jpeg });
  assert.ok(closed);
  globalThis.createImageBitmap = async () => { throw new Error("corrupt"); };
  await assert.rejects(generateCover({ key, title, fetchImpl }), /有效/);
});

test("planning errors, secrets, malformed scenes and copied passages fall back to the title only", async () => {
  for (const respond of [
    () => { throw new Error(deepseek.key); },
    () => Response.json({ error: "sensitive" }, {status:401}),
    () => Response.json({ choices: [] }),
    () => plan(summary),
    () => plan("请访问 https://example.invalid/secret"),
    () => plan("一幅水彩" + deepseek.key),
  ]) {
    const { calls, fetchImpl } = mock(respond, image);
    await generateCover({ key, title, summary, deepseek, fetchImpl });
    assert.equal(calls.length, 2);
    assert.ok(calls[1].body.prompt.includes(title));
    assert.doesNotMatch(calls[1].body.prompt, /产品和设计|sensitive|example|TEST-DEEPSEEK/);
  }
  const { calls, fetchImpl } = mock(() => plan(summary));
  await assert.rejects(generateCover({ key, summary, deepseek, fetchImpl }), /标题/);
  assert.equal(calls.length, 1);
});

test("no retry, remote image fetch, or raw error disclosure after an Ark request", async () => {
  for (const [respond, expected] of [
    [() => { throw new Error(key); }, /连接中断/],
    [() => Response.json({ error:{ message:key } }, {status:401}), /API Key/],
    [() => Response.json({ error:{ code:"OperationDenied.ServiceNotOpen", message:key } }, {status:403}), /开通/],
    [() => Response.json({ error:{ code:"AccountOverdueError", message:key } }, {status:403}), /余额/],
    [() => new Response(key, {status:429}), /限制/],
    [() => Response.json({ data:[{error:{message:key}}] }), /未能生成/],
    [() => Response.json({ data:[{url:"https://example.invalid/leak"}] }), /有效/],
    [() => Response.json({ data:[{b64_json:"not base64!"}] }), /有效/],
    [() => Response.json({ data:[{b64_json:btoa("<svg>secret</svg>")}] }), /有效/],
    [() => Response.json({ data:[{b64_json:"A".repeat(11200000)}] }), /8 MB/],
  ]) {
    const { calls, fetchImpl } = mock(respond);
    await assert.rejects(generateCover({ key, title, fetchImpl }), e => expected.test(e.message) && !e.message.includes(key));
    assert.equal(calls.length, 1);
  }
});
