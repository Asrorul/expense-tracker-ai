const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const scope = vm.createContext({});
for (const name of ['report', 'payday']) {
  vm.runInContext(readFileSync(require('node:path').join(__dirname, '../src', name + '.js'), 'utf8'), scope);
}

test('supports valid integer days and independently clamps month boundaries', () => {
  for (let day = 1; day <= 31; day++) assert.equal(scope.paydayValue_(day), day);
  for (const bad of [null, '', 0, 32, '1.5', 'abc', '2e1']) assert.equal(scope.paydayValue_(bad), null);
  assert.equal(scope.paydayBoundary_('2027-02', 31), '2027-02-28');
  assert.equal(scope.paydayBoundary_('2028-02', 31), '2028-02-29');
  assert.equal(scope.paydayBoundary_('2028-04', 31), '2028-04-30');
  assert.equal(scope.paydayBoundary_('2028-05', 31), '2028-05-31');
});

test('transition pins completed ranges and neither overlaps nor leaves gaps', () => {
  const history = [{ new_day: 28, confirmed_date: '2026-12-05', effective_date: '2026-12-28' },
    { new_day: 2, confirmed_date: '2027-01-03', effective_date: '2027-02-02' }];
  const cycle = date => scope.salaryCycle_(date, history);
  assert.equal(cycle('2026-11-24').end, '2026-11-24');
  assert.equal(cycle('2026-12-27').start, '2026-11-25');
  assert.equal(cycle('2026-12-28').start, '2026-12-28');
  assert.equal(cycle('2027-02-01').end, '2027-02-01');
  assert.equal(cycle('2027-02-02').start, '2027-02-02');
  assert.equal(scope.selectedSalaryCycle_('previous', '2027-02-02', history).start, '2026-12-28');
  for (let date = '2026-11-01'; date <= '2027-03-31'; date = scope.dayOffset_(date, 1)) {
    const period = cycle(date);
    assert.ok(period.start <= date && date <= period.end);
    assert.equal(cycle(scope.dayOffset_(period.end, 1)).start, scope.dayOffset_(period.end, 1));
  }
});

test('custom ranges are inclusive and reject invalid or future dates', () => {
  const range = scope.customPeriod_('2024-02-29', '2024-03-01', '2024-03-02');
  assert.equal(scope.calendarDays_(range), 2);
  for (const [a, b] of [['2027-02-29', '2027-03-01'], ['2027-01-03', '2027-01-02'],
    ['2027-01-01', '2027-01-04']]) {
    assert.equal(scope.customPeriod_(a, b, '2027-01-03'), null);
  }
});
