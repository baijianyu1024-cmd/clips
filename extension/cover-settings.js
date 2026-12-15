// Shared by the first-run folder picker and the reading settings dialog.
export function mountCoverSettings(section, adapter, native) {
  const form = document.createElement("form");
  form.className = "service-fields";
  section.append(form);
  if (!native) {
    form.textContent = "请在插件内配置豆包。演示页不接收密钥。";
    return;
  }

  form.innerHTML = `
    <p class="hint" id="cover-hint">手动生成时，DeepSeek 可根据标题和核心摘要构思画面。豆包接收画面描述，DeepSeek 不可用时接收标题。生成可能按张计费。</p>
    <div class="settings-field-label">
      <label for="cover-model">生图模型</label>
      <select id="cover-model" disabled>
        <option value="flash">Seedream 5.0 Flash</option>
        <option value="4.0">Seedream 4.0</option>
      </select>
    </div>
    <div class="settings-key-field">
      <div class="settings-field-label">
        <label for="cover-key">火山方舟 API Key</label>
        <a href="https://ark.volcengine.com/region:cn-beijing/apikey" target="_blank" rel="noopener noreferrer">获取 API Key ↗</a>
      </div>
      <input id="cover-key" type="password" autocomplete="off" spellcheck="false" maxlength="1000" placeholder="选填" aria-describedby="cover-hint cover-state" disabled>
    </div>
    <label class="checkline"><input id="cover-remember" type="checkbox" disabled>浏览器重启后在本机保留 Key</label>
    <p id="cover-state" class="hint" role="status"></p>
    <div class="dialog-actions">
      <button class="quiet" type="button" disabled>移除 Key</button>
      <button class="primary" type="submit" disabled>保存豆包设置</button>
    </div>`;
  const model = form.querySelector("#cover-model");
  const key = form.querySelector("#cover-key");
  const remember = form.querySelector("#cover-remember");
  const state = form.querySelector("#cover-state");
  const clear = form.querySelector("button[type=button]");
  const save = form.querySelector("button[type=submit]");
  let configured = false;
  let pending = false;

  function syncControls() {
    const disabled = pending || !section.open;
    model.disabled = key.disabled = remember.disabled = save.disabled = disabled;
    clear.disabled = disabled || !configured;
  }
  function render(config) {
    configured = !!config.configured;
    for (const option of model.options) {
      if (option.value === (config.model || "flash")) option.selected = true;
    }
    key.value = "";
    key.placeholder = configured ? "已配置，留空保留当前 Key" : "选填";
    remember.checked = !!config.remember;
    state.textContent = !configured ? "留空可继续使用原图和本地插画。" :
      !config.allowed ? "连接权限已关闭，请重新保存以授权。" :
      remember.checked ? "Key 已保存在本机插件中。" : "已配置，关闭浏览器后清除。";
  }
  async function update(operation) {
    if (pending) return;
    pending = true;
    syncControls();
    try {
      render(await operation());
    } catch (error) {
      state.textContent = error.message || "暂时无法更新豆包设置，请重试。";
    } finally {
      pending = false;
      syncControls();
    }
  }
  section.addEventListener("toggle", () => {
    if (section.open) void update(() => adapter.coverConfig());
    else {
      key.value = "";
      syncControls();
    }
  });
  section.closest("dialog")?.addEventListener("close", () => {
    key.value = "";
    section.open = false;
  });
  clear.addEventListener("click", () => update(() => adapter.clearCoverConfig()));
  form.addEventListener("submit", event => {
    event.preventDefault();
    const input = { key: key.value.trim(), remember: remember.checked, model: model.value };
    if (!configured && !input.key) {
      state.textContent = "未填写 Key，可跳过此项。";
      return;
    }
    // Keep the optional host permission request inside the original gesture.
    void update(async () => {
      if (!await adapter.allowCover()) throw new Error("未获准连接火山方舟，豆包设置没有更改。");
      return adapter.saveCoverConfig(input);
    });
  });
}
