const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const source = ['config', 'main', 'telegram', 'expense', 'gemini', 'storage']
  .map(name => readFileSync(join(__dirname, '../src', name + '.js'), 'utf8')).join('\n');
const example = 'kemarin\n10rb jajan\n23rb makan siang';
const seconds = Date.parse('2026-11-27T18:00:00Z') / 1000;
const expected = {
  intent: 'record_expense', language: 'id', period: null,
  requires_clarification: false, clarification_question: null,
  transactions: [['jajan', 10000, '10rb'], ['makan siang', 23000, '23rb']]
    .map(([description, amount, amount_evidence]) => ({
      description, amount, amount_evidence, category_id: 'food',
      currency: 'IDR', transaction_date: '2026-11-27'
    }))
};

function fixture(proposal = expected) {
  const book = new Map();
  const replies = [];
  const controls = { interruptWrite: false, modelCalls: 0 };
  const settings = {
    TELEGRAM_BOT_TOKEN: '123:fake', ALLOWED_TELEGRAM_USER_ID: '42',
    ALLOWED_CHAT_ID: '42', WEBHOOK_SECRET: 'a'.repeat(64),
    GEMINI_API_KEY: ' fake ', GEMINI_MODEL: ' models/gemini-3.1-flash-lite ', SPREADSHEET_ID: 'fake'
  };
  const sheet = name => ({
    getLastRow: () => book.get(name).length,
    getLastColumn: () => book.get(name)[0]?.length || 0,
    getRange(row, column, height = 1, width = 1) {
      const cells = book.get(name);
      const range = {
        getValues: () => Array.from({ length: height }, (_, y) =>
          Array.from({ length: width }, (_, x) => cells[row + y - 1]?.[column + x - 1] ?? '')),
        setNumberFormats: () => range,
        setNumberFormat: () => range,
        setValue: value => range.setValues([[value]]),
        setValues(values) {
          values.forEach((line, y) => {
            const target = cells[row + y - 1] ??= [];
            line.forEach((value, x) => { target[column + x - 1] = value; });
            if (name === 'Transactions' && row > 1 && controls.interruptWrite) {
              controls.interruptWrite = false;
              throw new Error('interrupted');
            }
          });
          return range;
        }
      };
      return range;
    }
  });
  const context = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => settings[key] }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: {
      flush() {},
      openById: () => ({
        getSheetByName: name => book.has(name) ? sheet(name) : null,
        insertSheet: name => { book.set(name, []); return sheet(name); }
      })
    },
    UrlFetchApp: { fetch(url, options) {
      let body;
      if (url.includes('generativelanguage.googleapis.com')) {
        controls.modelCalls++;
        assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent');
        assert.equal(options.headers['x-goog-api-key'], 'fake');
        body = { candidates: [{ finishReason: 'STOP', content: {
          parts: [{ text: JSON.stringify(proposal) }]
        } }] };
      } else {
        replies.push(JSON.parse(options.payload).text);
        body = { ok: true };
      }
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
    } },
    HtmlService: { createHtmlOutput: text => text },
    console
  });
  vm.runInContext(source, context);
  return { book, replies, controls, post(text = example, sender = 42) {
    return context.doPost({ parameters: { hook: [settings.WEBHOOK_SECRET] },
      postData: { contents: JSON.stringify({ update_id: 73, message: {
        text, date: seconds, chat: { id: 42, type: 'private' }, from: { id: sender, is_bot: false }
      } }) } });
  } };
}

test('records both yesterday expenses in Jakarta and replay adds no rows', () => {
  const app = fixture();
  assert.equal(app.post(), 'OK');
  assert.match(app.replies[0], /2 pengeluaran untuk 2026-11-27.*Rp33\.000/);
  assert.deepEqual(app.book.get('Transactions').slice(1).map(row => row[6]), [10000, 23000]);
  assert.equal(app.book.get('Batches')[1][4], 'active');
  app.post();
  assert.equal(app.book.get('Transactions').length, 3);
});

test('a partial write stays pending and the same update can reconcile it', () => {
  const app = fixture();
  app.controls.interruptWrite = true;
  app.post();
  assert.match(app.replies[0], /Could not confirm/);
  assert.equal(app.book.get('Batches')[1][4], 'pending');
  app.post();
  assert.equal(app.book.get('Batches')[1][4], 'active');
  assert.equal(app.book.get('Transactions').length, 3);
});

test('an invented amount rejects the whole batch', () => {
  const changed = structuredClone(expected);
  changed.transactions[1].amount = 24000;
  const app = fixture(changed);
  app.post();
  assert.match(app.replies[0], /No expenses saved/);
  assert.equal(app.book.size, 0);
});

test('unauthorized, negative, and incomplete inputs do not reach Gemini or Sheets', () => {
  const app = fixture();
  app.post(example, 99);
  app.post('makan -25rb');
  app.post('10rb jajan\nmakan siang');
  assert.equal(app.controls.modelCalls, 0);
  assert.equal(app.book.size, 0);
});
