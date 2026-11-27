const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const secret = 'a'.repeat(64);
const update = {
  update_id: 1,
  message: {
    from: { id: 42, is_bot: false },
    chat: { id: 42, type: 'private' },
    date: 1700000000,
    text: '/start'
  }
};
const source = ['config.js', 'main.js', 'telegram.js']
  .map(file => readFileSync(join(__dirname, '../src', file), 'utf8')).join('\n');

function fixture(overrides = {}, respond = () => [200, '{"ok":true}']) {
  const calls = [];
  const warnings = [];
  const settings = {
    TELEGRAM_BOT_TOKEN: '123:fake',
    ALLOWED_TELEGRAM_USER_ID: '42',
    ALLOWED_CHAT_ID: '42',
    WEBHOOK_SECRET: secret,
    ...overrides
  };
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => settings[key] ?? null
    }) },
    HtmlService: { createHtmlOutput: value => value },
    UrlFetchApp: { fetch: (url, options) => {
      calls.push({ url, payload: JSON.parse(options.payload) });
      const [status, body] = respond();
      return { getResponseCode: () => status, getContentText: () => body };
    } },
    console: { warn: message => warnings.push(message) }
  });
  vm.runInContext(source, context);
  return { post: context.doPost, calls, warnings };
}

function event(body = JSON.stringify(update)) {
  return { parameters: { hook: [secret] }, postData: { contents: body } };
}

for (const [command, text] of [
  ['/start', 'Expense Tracker AI is online!'],
  ['/ping', 'Pong! Expense Tracker AI is operational.']
]) {
  test(command + ' sends the exact response to the allowed private chat', () => {
    const { post, calls } = fixture();
    assert.equal(post(event(JSON.stringify({
      ...update, message: { ...update.message, text: command }
    }))), 'OK');
    assert.deepEqual(calls, [{
      url: 'https://api.telegram.org/bot123:fake/sendMessage',
      payload: { chat_id: 42, text }
    }]);
  });
}

for (const [name, body] of [
  ['malformed JSON', '{'],
  ['invalid update ID', JSON.stringify({ ...update, update_id: '1' })],
  ['edited message', JSON.stringify({ update_id: 1, edited_message: update.message })],
  ['missing text', JSON.stringify({ ...update, message: { ...update.message, text: null } })],
  ['unknown command', JSON.stringify({ ...update, message: { ...update.message, text: '/help' } })],
  ['unauthorized sender', JSON.stringify({ ...update, message: {
    ...update.message, from: { id: 43, is_bot: false }
  } })],
  ['unauthorized chat', JSON.stringify({ ...update, message: {
    ...update.message, chat: { id: 43, type: 'private' }
  } })],
  ['group chat', JSON.stringify({ ...update, message: {
    ...update.message, chat: { id: 42, type: 'group' }
  } })]
]) {
  test(name + ' is ignored', () => {
    const { post, calls } = fixture();
    assert.equal(post(event(body)), 'OK');
    assert.equal(calls.length, 0);
  });
}

test('invalid query credentials and legacy paths do not read the request body', () => {
  const { post, calls, warnings } = fixture();
  for (const request of [
    {}, { pathInfo: secret }, { parameters: { hook: ['b'.repeat(64)] } },
    { parameters: { hook: [secret, secret] } },
    { pathInfo: 'extra', parameters: { hook: [secret] } }
  ]) {
    assert.equal(post({ ...request, get postData() { throw new Error(); } }), 'OK');
  }
  assert.equal(calls.length, 0);
  assert.equal(warnings.length, 0);
});

for (const key of ['TELEGRAM_BOT_TOKEN', 'ALLOWED_TELEGRAM_USER_ID',
  'ALLOWED_CHAT_ID', 'WEBHOOK_SECRET']) {
  test('fails closed without ' + key, () => {
    const { post, calls } = fixture({ [key]: null });
    assert.equal(post(event()), 'OK');
    assert.equal(calls.length, 0);
  });
}

for (const [name, response] of [
  ['HTTP failure', () => [429, 'sensitive upstream details']],
  ['Bot API failure', () => [200, '{"ok":false}']],
  ['invalid API response', () => [200, '<html>']],
  ['network failure', () => { throw new Error('sensitive upstream details'); }]
]) {
  test(name + ' logs only a fixed warning', () => {
    const { post, warnings, calls } = fixture({}, response);
    assert.equal(post(event()), 'OK');
    assert.equal(calls.length, 1);
    assert.deepEqual(warnings, ['Telegram webhook processing failed']);
  });
}
