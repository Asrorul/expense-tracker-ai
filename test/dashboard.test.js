const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function model(rows, date, month = '', category = '', invalid = false, options = {}) {
  const scope = vm.createContext({});
  for (const name of ['expense', 'report', 'payday', 'dashboard']) {
    vm.runInContext(readFileSync(join(__dirname, '../src', name + '.js'), 'utf8'), scope);
  }
  return JSON.parse(JSON.stringify(scope.dashboardModel_({ active: [{ rows }], invalid },
    Date.parse(date) / 1000, month, category, options)));
}

function expense(date, amount, category = 'food', id = date) {
  return { date, amount, category, id, description: '=literal expense text' };
}

test('dashboard reconciles elapsed daily totals, categories and details with month-to-date total', () => {
  const view = model([
    expense('2026-03-31', 20), expense('2026-03-31', 30, 'transport', 'x'),
    expense('2026-02-28', 25), expense('2026-01-10', 5)
  ], '2026-03-30T18:00:00Z', '', 'transport');
  assert.equal(view.month, 'Maret 2026');
  assert.equal(view.total, 50);
  assert.equal(view.count, 2);
  assert.equal(view.average, 25);
  assert.equal(view.largest, 'transport');
  assert.deepEqual(view.previous, ['2026-02-01', '2026-02-28']);
  assert.equal(view.delta, 1);
  assert.deepEqual(view.breakdown, [['transport', 30, 1, 0.6], ['food', 20, 1, 0.4]]);
  assert.equal(view.days.length, 31);
  assert.deepEqual(view.days[0], ['2026-03-01', 0]);
  assert.equal(view.days.reduce((total, [, amount]) => total + amount, 0), view.total);
  assert.deepEqual(view.details, [['2026-03-31', '=literal expense text', 'transport', 30]]);
});

test('history is independent of the selection and separates the current incomplete month', () => {
  const rows = [expense('2024-02-29', 100), expense('2027-01-03', 50)];
  const current = model(rows, '2027-01-03T00:00:00Z');
  const historical = model(rows, '2027-01-03T00:00:00Z', 'Februari 2024');
  assert.equal(current.days.length, 3);
  assert.equal(historical.days.length, 29);
  assert.equal(historical.total, 100);
  assert.equal(historical.delta, null);
  assert.deepEqual(historical.history, current.history);
  assert.deepEqual(current.history[0], ['Februari 2026', 0, '']);
  assert.deepEqual(current.history.at(-1), ['Januari 2027', '', 50]);
});

test('empty selection survives refresh and integrity warnings stay visible', () => {
  const view = model([], '2026-11-28T00:00:00Z', 'Desember 2024', '', true);
  assert.equal(view.month, 'Desember 2024');
  assert.equal(view.total, 0);
  assert.equal(view.average, null);
  assert.equal(view.delta, null);
  assert.equal(view.invalid, true);
  assert.deepEqual(view.details, []);
});

test('future source dates and unsafe totals fail closed', () => {
  assert.throws(() => model([expense('2026-11-29', 1)], '2026-11-28T00:00:00Z'), /Future-dated/);
  assert.throws(() => model([expense('2026-11-28', Number.MAX_SAFE_INTEGER),
    expense('2026-11-28', 1)], '2026-11-28T00:00:00Z'), /overflow/);
});

test('salary and custom modes compare elapsed and equal-length ranges respectively', () => {
  const rows = [expense('2026-11-25', 40), expense('2026-12-05', 60), expense('2026-11-15', 20)];
  const now = '2026-12-05T01:00:00Z';
  const salary = model(rows, now, '', '', false, { mode: 'Salary Cycle', history: [] });
  assert.deepEqual(salary.period, ['2026-11-25', '2026-12-05']);
  assert.deepEqual(salary.previous, ['2026-10-25', '2026-11-04']);
  assert.equal(salary.days.length, 11);
  const custom = model(rows, now, '', '', false, {
    mode: 'Custom Date Range', start: '2026-11-25', end: '2026-12-05'
  });
  assert.deepEqual(custom.previous, ['2026-11-14', '2026-11-24']);
  assert.equal(custom.delta, 4);
  assert.equal(custom.total, salary.total);
  assert.deepEqual(custom.history, salary.history);
});

test('derived rendering escapes descriptions, retains distinct chart ranges, and refuses an unowned tab', () => {
  const writes = [];
  const charts = [];
  const chain = result => new Proxy({}, { get: (_, key) =>
    key === 'build' ? () => result : () => chain(result) });
  const makeSheet = name => ({
    clearContents() { writes.push([name, 'clear']); },
    getLastRow: () => 0,
    getMaxRows: () => 1000,
    getDeveloperMetadata: () => [],
    getRange(...range) {
      const result = chain(range);
      return new Proxy(result, { get: (target, key) => key === 'setValues'
        ? values => {
          assert.equal(values.length, range[2]);
          assert.ok(values.every(row => row.length === range[3]), 'Sheets requires a rectangular grid');
          writes.push([name, range, values]);
        } : target[key] });
    },
    getCharts: () => [],
    newChart: () => chain(name),
    insertChart: chart => charts.push(chart),
    setFrozenRows() {},
    setColumnWidth() {}
  });
  const view = model([expense('2026-11-28', 20)], '2026-11-28T00:00:00Z');
  const scope = vm.createContext({
    SpreadsheetApp: { newDataValidation: () => chain('validation') },
    Charts: { ChartType: { BAR: 'bar', COLUMN: 'column' } }
  });
  for (const name of ['expense', 'dashboard']) {
    vm.runInContext(readFileSync(join(__dirname, '../src', name + '.js'), 'utf8'), scope);
  }
  const dashboard = makeSheet('Dashboard');
  const data = makeSheet('Dashboard_Data');
  scope.renderDashboard_(dashboard, data, view);
  assert.equal(charts.length, 3);
  assert.ok(writes.some(([name, range, values]) => name === 'Dashboard' && range[0] === 29
    && values[0][1] === "'=literal expense text"));
  assert.deepEqual(writes.filter(([name, range]) => name === 'Dashboard_Data' && Array.isArray(range))
    .map(([, range]) => range[1]), [1, 4, 7]);
  assert.throws(() => scope.dashboardTab_({ getSheetByName: () => dashboard }, 'Dashboard'),
    /already in use/);
});
