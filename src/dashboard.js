const DASHBOARD_TAG = 'expense-tracker-dashboard';
const DASHBOARD_LABELS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DASHBOARD_ALL = 'Semua kategori';
const DASHBOARD_IDR = '"Rp" #,##0';

function dashboardMonthLabel_(month) {
  return DASHBOARD_LABELS[Number(month.slice(5)) - 1] + ' ' + month.slice(0, 4);
}

function dashboardModel_(ledger, seconds, selection, filter, options = {}) {
  const today = jakartaDate_(seconds);
  const current = today.slice(0, 7);
  const rows = ledger.active.flatMap(batch => batch.rows);
  if (rows.some(row => row.date > today)) throw new Error('Future-dated ledger row');
  const shift = (month, offset) => {
    const date = new Date(month + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + offset);
    return date.toISOString().slice(0, 7);
  };
  let oldest = rows.reduce((month, row) => row.date.slice(0, 7) < month
    ? row.date.slice(0, 7) : month, shift(current, -11));
  const selectedLabel = typeof selection === 'string' && selection.match(/^([A-Za-z]+) ([1-9]\d{3})$/);
  const selectedIndex = selectedLabel ? DASHBOARD_LABELS.indexOf(selectedLabel[1]) + 1 : 0;
  if (selectedIndex) {
    const retained = selectedLabel[2] + '-' + String(selectedIndex).padStart(2, '0');
    if (retained < oldest) oldest = retained;
  }
  const months = {};
  for (let month = current; month >= oldest; month = shift(month, -1)) {
    months[dashboardMonthLabel_(month)] = month;
  }
  const month = Object.hasOwn(months, selection) ? months[selection] : current;
  let period = reportPeriod_(month, seconds);
  if (month === current) period[1] = today;
  let previous = reportPeriod_(shift(month, -1), seconds);
  if (month === current) previous[1] = previous[1].slice(0, 8) + String(Math.min(
    Number(today.slice(8)), Number(previous[1].slice(8)))).padStart(2, '0');
  const mode = options.mode || 'Calendar Month';
  if (!['Calendar Month', 'Salary Cycle', 'Custom Date Range'].includes(mode)) throw new Error('Invalid reporting mode');
  let cycle;
  let cycleStarts = [];
  if (options.history) {
    for (const key of Object.values(months)) {
      cycleStarts.push(...salaryStarts_(key, options.history).map(entry => entry.start).filter(start => start <= today));
    }
  }
  if (mode === 'Salary Cycle') {
    cycle = selectedSalaryCycle_(options.cycle, today, options.history);
    if (!cycle || cycle.choices) throw new Error('Invalid salary cycle selector');
    if (!cycleStarts.includes(cycle.start)) cycleStarts.push(cycle.start);
    period = [cycle.start, cycle.end < today ? cycle.end : today];
    const prior = salaryCycle_(dayOffset_(cycle.start, -1), options.history);
    const sameLength = dayOffset_(prior.start, calendarDays_(period) - 1);
    previous = [prior.start, cycle.end >= today && sameLength < prior.end ? sameLength : prior.end];
  } else if (mode === 'Custom Date Range') {
    period = customPeriod_(options.start, options.end, today);
    if (!period) throw new Error('Invalid custom date range');
    previous = [dayOffset_(period[0], -calendarDays_(period)), dayOffset_(period[0], -1)];
  }
  const selected = ledgerRowsForPeriod_(period, ledger);
  const total = ledgerTotal_(selected);
  const previousTotal = ledgerTotal_(ledgerRowsForPeriod_(previous, ledger));
  const daily = new Map();
  const categories = new Map();
  for (const row of selected) {
    daily.set(row.date, (daily.get(row.date) || 0) + row.amount);
    const entry = categories.get(row.category) || { amount: 0, count: 0 };
    entry.amount += row.amount;
    entry.count++;
    categories.set(row.category, entry);
  }
  const breakdown = [...categories].sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0]))
    .map(([category, entry]) => [category, entry.amount, entry.count, entry.amount / total]);
  const days = [];
  for (let date = period[0]; date <= period[1]; date = dayOffset_(date, 1)) {
    days.push([date, daily.get(date) || 0]);
  }
  const history = Array.from({ length: 12 }, (_, index) => {
    const key = shift(current, index - 11);
    const bounds = reportPeriod_(key, seconds);
    if (key === current) bounds[1] = today;
    const amount = ledgerTotal_(ledgerRowsForPeriod_(bounds, ledger));
    return [dashboardMonthLabel_(key), key === current ? '' : amount, key === current ? amount : ''];
  });
  const categoryFilter = EXPENSE_CATEGORIES.includes(filter) ? filter : DASHBOARD_ALL;
  const details = selected.filter(row => categoryFilter === DASHBOARD_ALL || row.category === categoryFilter)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    .map(row => [row.date, row.description, row.category, row.amount]);
  return { months: Object.keys(months), month: dashboardMonthLabel_(month), categoryFilter, mode, cycle,
    cycleStarts: cycleStarts.sort().reverse(),
    period, previous, current: month === current, total, count: selected.length,
    average: selected.length ? total / selected.length : null, largest: breakdown[0]?.[0] || '—',
    delta: previousTotal ? (total - previousTotal) / previousTotal : null,
    breakdown, days, history, details, invalid: ledger.invalid };
}

function dashboardTab_(book, name) {
  const existing = book.getSheetByName(name);
  if (existing && !existing.getDeveloperMetadata().some(meta => meta.getKey() === DASHBOARD_TAG)) {
    throw new Error('Dashboard name already in use');
  }
  return existing;
}

function newDashboardTab_(book, name) {
  const sheet = book.insertSheet(name);
  sheet.addDeveloperMetadata(DASHBOARD_TAG);
  const protection = sheet.protect().setWarningOnly(true).setDescription('Rebuildable Expense Tracker dashboard');
  if (name === 'Dashboard') protection.setUnprotectedRanges([sheet.getRange('B2:B3'), sheet.getRange('F2:I2')]);
  if (name === 'Reporting_Settings') protection.setUnprotectedRanges([sheet.getRange('B2')]);
  return sheet;
}

function dashboardGrid_(sheet, row, col, values) {
  if (!values.length) return;
  const required = row + values.length - 1;
  if (required > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), required - sheet.getMaxRows());
  const width = values.reduce((max, line) => Math.max(max, line.length), 0);
  const grid = values.map(line => Array.from({ length: width }, (_, index) => {
    const value = line[index] ?? '';
    return typeof value === 'string' && /^[=+\-@'\s]/.test(value) ? "'" + value : value;
  }));
  sheet.getRange(row, col, grid.length, width).setValues(grid);
}

function dashboardChart_(sheet, data, row, firstCol, width, length, title, type, colors) {
  sheet.insertChart(sheet.newChart().setChartType(type)
    .addRange(data.getRange(1, firstCol, length, width)).setNumHeaders(1)
    .setPosition(row, 6, 0, 0).setOption('title', title)
    .setOption('width', 680).setOption('height', 280).setOption('colors', colors)
    .setOption('legend', { position: width > 2 ? 'bottom' : 'none' }).build());
}

function renderDashboard_(sheet, data, model) {
  data.clearContents();
  sheet.getRange(5, 1, Math.max(1, sheet.getLastRow() - 4), 4).clearContent();
  sheet.getRange('B2:B3').setNumberFormat('@');
  for (const [cell, options, value] of [
    ['B2', model.months, model.month],
    ['B3', [DASHBOARD_ALL, ...EXPENSE_CATEGORIES], model.categoryFilter]
  ]) {
    sheet.getRange(cell).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(options, true).setAllowInvalid(false).build()).setValue(value);
  }
  dashboardGrid_(sheet, 1, 1, [['Dashboard pengeluaran'], ['Bulan'], ['Filter riwayat']]);
  dashboardGrid_(sheet, 1, 6, [['Mode laporan', 'Mulai siklus', 'Tanggal mulai', 'Tanggal akhir']]);
  sheet.getRange('F2:I2').setNumberFormat('@');
  sheet.getRange('F2').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(['Calendar Month', 'Salary Cycle', 'Custom Date Range'], true).setAllowInvalid(false).build())
    .setValue(model.mode);
  if (model.cycleStarts.length) sheet.getRange('G2').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(['Current', ...model.cycleStarts], true).setAllowInvalid(false).build());
  if (model.cycle) {
    dashboardGrid_(sheet, 3, 6, [['Payday ' + model.cycle.day + ' · ' + model.cycle.start + ' – '
      + model.cycle.end + ' · ' + calendarDays_(model.period) + ' hari berjalan · '
      + (calendarDays_([model.cycle.start, model.cycle.end]) - calendarDays_(model.period)) + ' hari tersisa']]);
  } else sheet.getRange('F3').clearContent();
  dashboardGrid_(sheet, 5, 1, [
    ['Periode', model.period.join(' – ')],
    ['Total pengeluaran', model.total], ['Jumlah transaksi', model.count],
    ['Rata-rata per transaksi', model.average ?? '—'], ['Kategori terbesar', model.largest],
    ['Perubahan vs pembanding', model.delta ?? 'Tidak tersedia'],
    ['Periode pembanding', model.previous.join(' – ')]
  ]);
  sheet.getRange('B6').setNumberFormat(DASHBOARD_IDR);
  sheet.getRange('B8').setNumberFormat(DASHBOARD_IDR);
  sheet.getRange('B10').setNumberFormat('+0.0%;-0.0%;0.0%');
  dashboardGrid_(sheet, 13, 1, [['Kategori', 'Jumlah (IDR)', 'Transaksi', 'Porsi'], ...model.breakdown]);
  if (model.breakdown.length) {
    sheet.getRange(14, 2, model.breakdown.length, 1).setNumberFormat(DASHBOARD_IDR);
    sheet.getRange(14, 4, model.breakdown.length, 1).setNumberFormat('0.0%');
  }
  dashboardGrid_(sheet, 27, 1, [['Riwayat transaksi · tampilan baca'], ['Tanggal', 'Keterangan', 'Kategori', 'Jumlah (IDR)']]);
  dashboardGrid_(sheet, 29, 1, model.details.length ? model.details : [['Tidak ada transaksi untuk pilihan ini.']]);
  if (model.details.length) {
    sheet.getRange(29, 4, model.details.length, 1).setNumberFormat(DASHBOARD_IDR);
    sheet.getRange(29, 2, model.details.length, 1).setWrap(true);
  }
  dashboardGrid_(data, 1, 1, [['Kategori', 'IDR'], ...model.breakdown.map(row => row.slice(0, 2))]);
  dashboardGrid_(data, 1, 4, [['Tanggal', 'IDR'], ...model.days]);
  dashboardGrid_(data, 1, 7, [['Bulan', 'Bulan selesai', 'Bulan berjalan (MTD)'], ...model.history]);
  sheet.getCharts().forEach(chart => sheet.removeChart(chart));
  if (model.breakdown.length) {
    dashboardChart_(sheet, data, 5, 1, 2, model.breakdown.length + 1, 'Pengeluaran per kategori', Charts.ChartType.BAR, ['#276d82']);
  }
  dashboardChart_(sheet, data, 20, 4, 2, model.days.length + 1, 'Pengeluaran harian', Charts.ChartType.COLUMN, ['#276d82']);
  dashboardChart_(sheet, data, 35, 7, 3, 13, '12 bulan kalender terakhir · semua mode', Charts.ChartType.COLUMN, ['#276d82', '#d28b36']);
  sheet.setFrozenRows(4);
  sheet.setColumnWidth(1, 185);
  sheet.setColumnWidth(2, 245);
  sheet.setColumnWidth(3, 135);
  sheet.setColumnWidth(4, 125);
  sheet.getRange('A1').setFontSize(16).setFontWeight('bold');
  for (const header of ['A13:D13', 'A28:D28']) sheet.getRange(header).setBackground('#eef2f4').setFontWeight('bold');
}

function refreshExpenseDashboard() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  let sheet;
  try {
    const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (!id) throw new Error('Missing spreadsheet configuration');
    const book = SpreadsheetApp.openById(id);
    // Check both names before creating or changing anything.
    const existing = dashboardTab_(book, 'Dashboard');
    const support = dashboardTab_(book, 'Dashboard_Data');
    const settings = dashboardTab_(book, 'Reporting_Settings');
    sheet = existing || newDashboardTab_(book, 'Dashboard');
    sheet.getRange('A4').setValue('Memperbarui… jangan gunakan angka sementara.');
    SpreadsheetApp.flush();
    const [ledger, history] = withExpenseBook_(ledgerBook => [readLedger_(ledgerBook, true), readPaydays_(ledgerBook)]);
    const seconds = Date.now() / 1000;
    renderReportingSettings_(settings || newDashboardTab_(book, 'Reporting_Settings'), history, jakartaDate_(seconds));
    const [mode, cycle, start, end] = sheet.getRange('F2:I2').getValues()[0];
    const timezone = book.getSpreadsheetTimeZone();
    const model = dashboardModel_(ledger, seconds, sheet.getRange('B2').getDisplayValue(),
      sheet.getRange('B3').getDisplayValue(), {
        history, mode, cycle: cycle === 'Current' ? '' : sheetDate_(cycle, timezone) || cycle,
        start: sheetDate_(start, timezone), end: sheetDate_(end, timezone)
      });
    renderDashboard_(sheet, support || newDashboardTab_(book, 'Dashboard_Data'), model);
    const stamp = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm');
    sheet.getRange('A4').setValue((model.invalid ? '⚠ Laporan tidak lengkap; data tidak valid dikecualikan. '
      : 'Terakhir diperbarui: ') + stamp + ' WIB');
    SpreadsheetApp.flush();
  } catch {
    if (sheet) sheet.getRange('A4').setValue('⚠ Pembaruan gagal. Periksa periode dan pengaturan; angka mungkin usang.');
    throw new Error('Dashboard refresh failed. Check tab ownership and ledger integrity.');
  } finally {
    lock.releaseLock();
  }
}

function expenseDashboardOnEdit(event) {
  const range = event?.range;
  if (!range) return;
  const name = range.getSheet().getName();
  if (name === 'Reporting_Settings' && range.getA1Notation() === 'B2') refreshExpenseDashboard();
  if (name !== 'Dashboard') return;
  const existing = range.getColumn() <= 2 && range.getLastColumn() >= 2
    && range.getRow() <= 3 && range.getLastRow() >= 2;
  const period = range.getColumn() <= 9 && range.getLastColumn() >= 6
    && range.getRow() <= 2 && range.getLastRow() >= 2;
  if (existing || period) refreshExpenseDashboard();
}

function renderReportingSettings_(sheet, history, today) {
  const cycle = salaryCycle_(today, history);
  const last = history.at(-1);
  const requested = paydayValue_(sheet.getRange('B2').getValue());
  const proposal = requested ? paydayProposal_(requested, today, history) : null;
  dashboardGrid_(sheet, 1, 1, [['Pengaturan laporan']]);
  dashboardGrid_(sheet, 2, 1, [['Tanggal gajian yang diminta']]);
  sheet.getRange('B2').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(Array.from({ length: 31 }, (_, i) => String(i + 1)), true)
    .setAllowInvalid(false).build());
  dashboardGrid_(sheet, 3, 1, [
    ['Tanggal berlaku sekarang', cycle.day],
    ['Siklus berjalan', cycle.start + ' – ' + cycle.end],
    ['Perubahan terjadwal', last?.effective_date > today ? last.new_day + ' mulai ' + last.effective_date : '—'],
    ['Zona waktu', 'Asia/Jakarta'], ['Mata uang', 'IDR'],
    ['Pembaruan terakhir (UTC)', last?.updated_at || '—'],
    ['Pratinjau B2', proposal?.error || (proposal ? sheetPaydayPreview_(proposal) : 'Pilih bilangan bulat 1 sampai 31.')],
    ['Cara menerapkan', 'Jalankan applyExpensePayday di editor Apps Script setelah meninjau pratinjau.']
  ]);
  sheet.setColumnWidth(1, 230);
  sheet.setColumnWidth(2, 440);
  sheet.getRange('A1:B1').setBackground('#eef2f4').setFontWeight('bold');
  sheet.getRange('B9:B10').setWrap(true);
}

function sheetPaydayPreview_(proposal) {
  return 'Payday ' + proposal.previous + ' → ' + proposal.day + ', berlaku ' + proposal.effective
    + '; siklus berjalan ' + proposal.start + ' – ' + dayOffset_(proposal.effective, -1);
}

function applyExpensePayday() {
  withExpenseBook_(book => {
    const sheet = dashboardTab_(book, 'Reporting_Settings');
    if (!sheet) throw new Error('Run installExpenseDashboard first');
    const day = paydayValue_(sheet.getRange('B2').getValue());
    if (!day) throw new Error('Requested payday must be an integer from 1 to 31');
    const today = jakartaDate_(Date.now() / 1000);
    const proposal = paydayProposal_(day, today, readPaydays_(book));
    if (proposal.error) throw new Error(proposal.error);
    const preview = sheetPaydayPreview_(proposal);
    if (sheet.getRange('B9').getValue() !== preview) throw new Error('Refresh and review the new preview before applying');
    const effective = savePayday_(book, proposal, 'sheets-' + proposal.effective + '-' + day, 'sheets', today);
    if (!effective) throw new Error('Settings changed. Refresh and review the request again.');
    sheet.getRange('B2').clearContent();
  });
  refreshExpenseDashboard();
}

function installExpenseDashboard() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Missing spreadsheet configuration');
  refreshExpenseDashboard();
  const handlers = new Set(ScriptApp.getProjectTriggers().map(trigger => trigger.getHandlerFunction()));
  if (!handlers.has('expenseDashboardOnEdit')) {
    ScriptApp.newTrigger('expenseDashboardOnEdit').forSpreadsheet(id).onEdit().create();
  }
  if (!handlers.has('refreshExpenseDashboard')) {
    ScriptApp.newTrigger('refreshExpenseDashboard').timeBased().everyMinutes(15).create();
  }
}
