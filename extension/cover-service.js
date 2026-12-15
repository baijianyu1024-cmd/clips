import { generateCover } from "./cover-generator.js";

const origins = ["https://ark.cn-beijing.volces.com/*"];
const localKey = "savedCoverApiKey", sessionKey = "coverApiKey";
const modelKey = "coverModel";
const models = new Set(["flash", "4.0"]);
const styles = new Set(["auto", "editorial", "woodcut", "geometric"]);

// The worker owns credentials. Neither the library nor the settings form can read them back.
export function createCoverService({ storage, permissions, credentials, generate = generateCover }) {
  const inFlight = new Set();
  async function read() {
    const [saved, session, allowed] = await Promise.all([
      storage.local.get([localKey, modelKey]), storage.session.get(sessionKey), permissions.contains({origins})
    ]);
    // Older installations keep their key and default to Flash without a migration.
    const model = models.has(saved[modelKey]) ? saved[modelKey] : "flash";
    return { key: session[sessionKey] || saved[localKey] || "", remember: !!saved[localKey], allowed, model };
  }
  async function config(type, input) {
    if (type === "COVER_CONFIG_CLEAR") {
      await Promise.all([storage.session.remove(sessionKey), storage.local.remove(localKey)]);
      await permissions.remove({origins});
    } else if (type === "COVER_CONFIG_SAVE") {
      const current = await read();
      if (typeof input?.key !== "string" || /[\r\n]/.test(input.key)) throw new Error("火山方舟 Key 格式不正确。");
      const model = input.model === undefined ? current.model : input.model;
      if (!models.has(model)) throw new Error("请选择支持的豆包生图模型。");
      const key = input.key.trim() || current.key;
      if (!key || !/^[!-~]{1,1000}$/.test(key)) throw new Error("请填写火山方舟 API Key。");
      if (!current.allowed) throw new Error("请先允许插件连接火山方舟。");
      // Keep a single copy, including when switching from persistent to session storage.
      if (input.remember === true) {
        await storage.local.set({ [localKey]: key, [modelKey]: model });
        await storage.session.remove(sessionKey);
      } else {
        await storage.session.set({ [sessionKey]: key });
        await storage.local.remove(localKey);
        if (model !== current.model) await storage.local.set({ [modelKey]: model });
      }
    } else if (type !== "COVER_CONFIG_GET") throw new Error("未知的封面设置。");
    const { key, remember, allowed, model } = await read();
    return { configured: !!key, remember, allowed, model };
  }

  async function preview(input, { request, check }) {
    const { noteId, revision, style } = input || {};
    if (typeof noteId !== "string" || !/^[a-f0-9-]{36}$/.test(noteId) || !Number.isSafeInteger(revision) ||
        revision < 1 || !styles.has(style)) throw new Error("封面请求无效。");
    if (inFlight.has(noteId)) throw new Error("这篇笔记正在生成封面，请稍候。");
    inFlight.add(noteId);
    try {
      const { key, allowed, model } = await read();
      if (!key || !allowed) throw new Error("请先在阅读设置中配置豆包并允许连接火山方舟。");
      if (input.model !== undefined && input.model !== model)
        throw new Error("生图模型已更改，请重新打开封面窗口确认。");
      // Resolve the saved note in this library. No web-supplied prompts, API URLs or credentials.
      const { notes } = await request({path: "/api/notes"});
      const note = notes.find(n => n.id === noteId);
      if (!note || note.deletedAt || note.archived || note.revision !== revision)
        throw new Error("笔记已更改，请刷新后再生成。");
      const ai = await credentials();
      const deepseek = ai.key && await permissions.contains({origins:["https://api.deepseek.com/*"]})
        ? {key: ai.key, model: ai.config.model} : null;
      await check();
      const image = await generate({key, model, style, title: note.title || "", summary: note.coreSummary?.text || "", deepseek});
      await check();
      return image;
    } finally {
      inFlight.delete(noteId);
    }
  }
  return { config, preview };
}
