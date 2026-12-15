import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { mountCoverSettings } from '../../extension/cover-settings.js';

async function page(file) {
  const { window, document } = parseHTML(await readFile(new URL('../../extension/' + file, import.meta.url), 'utf8'));
  Object.assign(globalThis, { window, document, location: new URL('chrome-extension://test/' + file) });
  return selector => document.querySelector(selector);
}
const settle = () => new Promise(resolve => setImmediate(resolve));
function submit(form) {
  const event = new window.Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(event);
  assert.ok(event.defaultPrevented);
}

test('the web demo cannot collect a cover credential', async () => {
  const $ = await page('panel.html');
  mountCoverSettings($('#cover-settings'), null, false);
  assert.equal($('#cover-settings input'), null);
  assert.match($('#cover-settings').textContent, /不接收密钥/);
});

test('first run can skip covers and never requests the provider until explicit save', async () => {
  const $ = await page('storage.html');
  const messages = [], permissions = [];
  let allowed = false, savedModel;
  globalThis.chrome = {
    storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } },
    runtime: { id: 'test', sendMessage: async message => {
      messages.push(message);
      if (message.type === 'COVER_CONFIG_SAVE') savedModel = message.input.model;
      return { ok: true, data: { configured: message.type === 'COVER_CONFIG_SAVE', remember: message.input?.remember, allowed, model: savedModel } };
    }},
    permissions: { request: async options => { permissions.push(options); return allowed; } },
  };
  await import('../../extension/storage.js');
  const section = $('#setup #cover-settings'), key = $('#cover-key'), form = $('#cover-settings form');
  assert.equal($('#setup').hidden, false);
  assert.equal($('#choose-folder').disabled, false);
  assert.equal(messages.length, 0);
  assert.equal(permissions.length, 0);
  assert.ok(section && !section.open);
  assert.equal(key.type, 'password');
  assert.equal(key.getAttribute('autocomplete'), 'off');
  assert.ok(!key.required);
  section.open = true;
  section.dispatchEvent(new window.Event('toggle'));
  await settle();
  assert.equal(messages[0].type, 'COVER_CONFIG_GET');
  const model = $('#cover-model');
  assert.equal(model.value, 'flash');
  assert.deepEqual(Array.from(model.options, option=>option.textContent), ['Seedream 5.0 Flash','Seedream 4.0']);
  assert.equal($('#cover-remember').checked, false);
  submit(form);
  assert.equal(permissions.length, 0);
  key.value = 'TEST_VALUE';
  submit(form);
  assert.deepEqual(permissions, [{ origins: ['https://ark.cn-beijing.volces.com/*'] }]);
  await settle();
  assert.equal(messages.length, 1);
  assert.match($('#cover-state').textContent, /未获准/);
  assert.equal($('#choose-folder').disabled, false);
  allowed = true;
  submit(form);
  await settle();
  assert.equal(messages[1].type, 'COVER_CONFIG_SAVE');
  assert.deepEqual(messages[1].input, { key: 'TEST_VALUE', remember: false, model: 'flash' });
  assert.equal(key.value, '');
  assert.doesNotMatch(section.innerHTML, /TEST_VALUE/);
  model.options[1].selected = true;
  $('#cover-remember').checked = true;
  submit(form);
  await settle();
  assert.deepEqual(messages[2].input, { key: '', remember: true, model: '4.0' });
  assert.equal(model.value, '4.0');
  $('#cover-settings button[type=button]').click();
  await settle();
  assert.equal(messages[3].type, 'COVER_CONFIG_CLEAR');
  assert.equal(model.value, '4.0');
  assert.equal($('#cover-remember').checked, false);
  assert.equal($('#cover-settings button[type=button]').disabled, true);
  section.open = false;
  section.dispatchEvent(new window.Event('toggle'));
  assert.ok(model.disabled);
  section.open = true;
  section.dispatchEvent(new window.Event('toggle'));
  assert.ok(model.disabled);
  await settle();
  assert.ok(!model.disabled);
  assert.equal(model.value, '4.0');
});

test('the cover setup link opens only the optional section and clears unsaved credentials on close', async () => {
  const $ = await page('panel.html');
  globalThis.chrome = { runtime: { id: 'test' } };
  location.search = '?settings=1&cover=1';
  window.HTMLElement.prototype.showModal = function () { this.setAttribute('open',''); };
  const { adapter } = await import('../../extension/adapter.js');
  Object.assign(adapter, {
    target: async () => null, read: async () => null, subscribe: () => {}, pending: async () => null, youtubeEntry: async () => {},
    page: async () => ({ title: 'Test', url: 'https://example.com' }),
    config: async () => ({ model: 'demo', configured: false }), transcriptConfig: async () => ({ configured: false }),
  });
  const interval = globalThis.setInterval;
  globalThis.setInterval = () => 1;
  try { await import('../../extension/panel.js'); await settle(); } finally { globalThis.setInterval = interval; }
  assert.ok($('#settings').hasAttribute('open'), $('#notice').textContent);
  assert.equal($('#cover-settings').open, true);
  assert.equal($('#settings .settings-service').open, false);
  $('#cover-key').value = 'UNSAVED';
  $('#settings').dispatchEvent(new window.Event('close'));
  assert.equal($('#cover-key').value, '');
  assert.equal($('#cover-settings').open, false);
});
