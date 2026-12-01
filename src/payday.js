const DEFAULT_PAYDAY = 25;
const PAYDAY_HEADERS = ['operation_id', 'previous_day', 'new_day', 'confirmed_date',
  'effective_date', 'updated_at', 'source'];

function paydayValue_(value) {
  return /^[1-9]\d?$/.test(String(value)) && Number(value) <= 31 ? Number(value) : null;
}

function shiftMonth_(month, offset) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function paydayBoundary_(month, day) {
  const last = dayOffset_(shiftMonth_(month, 1) + '-01', -1);
  return month + '-' + String(Math.min(day, Number(last.slice(8)))).padStart(2, '0');
}

function nextPayday_(date, day) {
  const month = date.slice(0, 7);
  const boundary = paydayBoundary_(month, day);
  return boundary > date ? boundary : paydayBoundary_(shiftMonth_(month, 1), day);
}

function readPaydays_(book) {
  const rows = expenseTable_(book, 'PaydayHistory', PAYDAY_HEADERS, false).values.map(row => row.fields);
  const ids = new Set();
  let previous = DEFAULT_PAYDAY;
  let last = '';
  return rows.map(row => {
    const day = paydayValue_(row.new_day);
    if (!day || paydayValue_(row.previous_day) !== previous || day === previous
      || !row.operation_id || ids.has(row.operation_id) || !sheetDate_(row.confirmed_date)
      || row.confirmed_date < last || nextPayday_(row.confirmed_date, day) !== row.effective_date
      || !['telegram', 'sheets'].includes(row.source) || !Number.isFinite(Date.parse(row.updated_at))) {
      throw new Error('Invalid payday history');
    }
    ids.add(row.operation_id);
    previous = day;
    last = row.effective_date;
    return { ...row, new_day: day };
  });
}

function paydayHistoryTable_(book) {
  if (!book.getSheetByName('PaydayHistory')) {
    const sheet = book.insertSheet('PaydayHistory');
    const protection = sheet.protect().setDescription('Application-managed payday history');
    protection.addEditor(Session.getEffectiveUser());
    protection.removeEditors(protection.getEditors());
    if (protection.canDomainEdit()) protection.setDomainEdit(false);
  }
  return expenseTable_(book, 'PaydayHistory', PAYDAY_HEADERS);
}

function salaryStarts_(month, history) {
  const starts = [];
  for (let index = -1; index < history.length; index++) {
    const from = history[index];
    const until = history[index + 1];
    const day = from?.new_day || DEFAULT_PAYDAY;
    const start = paydayBoundary_(month, day);
    if ((!from || start >= from.effective_date) && (!until || start <= until.confirmed_date)) {
      starts.push({ start, day });
    }
  }
  return starts.sort((a, b) => a.start.localeCompare(b.start));
}

function salaryCycle_(date, history) {
  const month = date.slice(0, 7);
  const starts = [-2, -1, 0, 1, 2].flatMap(offset => salaryStarts_(shiftMonth_(month, offset), history));
  const index = starts.findLastIndex(entry => entry.start <= date);
  if (index < 0 || !starts[index + 1]) throw new Error('Salary cycle boundary unavailable');
  return { ...starts[index], end: dayOffset_(starts[index + 1].start, -1) };
}

function selectedSalaryCycle_(selection, today, history) {
  const current = salaryCycle_(today, history);
  if (!selection) return current;
  if (selection === 'previous') return salaryCycle_(dayOffset_(current.start, -1), history);
  if (!/^[1-9]\d{3}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/.test(selection)) return null;
  const starts = salaryStarts_(selection.slice(0, 7), history).filter(row => row.start <= today);
  const matches = selection.length === 7 ? starts : starts.filter(row => row.start === selection);
  if (matches.length > 1) return { choices: matches.map(row => row.start) };
  return matches.length ? salaryCycle_(matches[0].start, history) : null;
}

function paydayProposal_(day, today, history) {
  const current = salaryCycle_(today, history);
  if (history.at(-1)?.effective_date > today) return { error: 'Sudah ada perubahan tanggal gajian yang dijadwalkan.' };
  if (current.day === day) return { error: 'Tanggal gajian tersebut sudah berlaku.' };
  return { day, previous: current.day, effective: nextPayday_(today, day),
    start: current.start, confirmed: today, revision: history.at(-1)?.operation_id || '' };
}

function savePayday_(book, proposal, id, source, today) {
  const history = readPaydays_(book);
  const old = history.find(row => row.operation_id === id);
  if (old) return old.effective_date;
  const current = paydayProposal_(proposal.day, today, history);
  if (!paydayValue_(proposal.day) || current.error || current.effective !== proposal.effective
    || current.revision !== proposal.revision || current.start !== proposal.start) return null;
  paydayHistoryTable_(book).append([{
    operation_id: id, previous_day: current.previous, new_day: current.day,
    confirmed_date: today, effective_date: current.effective, updated_at: new Date().toISOString(), source
  }]);
  SpreadsheetApp.flush();
  const recorded = readPaydays_(book).find(row => row.operation_id === id);
  if (!recorded) throw new Error('Payday write not verified');
  return recorded.effective_date;
}

function paydayRequest_(text) {
  const value = text.trim();
  if (/^(?:\/settings(?: payday)?|kapan tanggal gajian saya|tanggal gajian sekarang berapa|what is my current payday)[?]?$/i.test(value)) return { view: true };
  const match = value.match(/^(?:\/settings payday\s+|(?:ubah|ganti) tanggal gajian (?:jadi|ke)(?: tanggal)?\s+|change my payday to (?:the )?)(\S+)$/i);
  if (!match) return /^\/settings\b/i.test(value) ? { invalid: true } : null;
  const day = paydayValue_(match[1].replace(/(st|nd|rd|th)$/i, ''));
  return day ? { day } : { invalid: true };
}

function paydayView_(message) {
  try {
    return withExpenseBook_(book => {
      const history = readPaydays_(book);
      const today = jakartaDate_(message.date);
      const cycle = salaryCycle_(today, history);
      const pending = history.at(-1);
      return 'Tanggal gajian: ' + cycle.day + '\nPeriode: ' + cycle.start + ' – ' + cycle.end
        + '\nZona waktu: Asia/Jakarta · IDR'
        + (pending?.effective_date > today ? '\nTerjadwal: ' + pending.new_day + ' mulai ' + pending.effective_date : '');
    });
  } catch {
    return 'Pengaturan gajian tidak dapat dibaca. Periksa riwayat pengaturan.';
  }
}

function settingsReply_(message) {
  const request = paydayRequest_(message.text);
  if (!request) return null;
  if (request.invalid) return 'Gunakan /settings payday dengan bilangan bulat 1 sampai 31.';
  return request.view ? paydayView_(message) : conversationExpenseReply_(message);
}

function customPeriod_(start, end, today) {
  return sheetDate_(start) && sheetDate_(end) && start <= end && end <= today ? [start, end] : null;
}

function spokenRange_(text, today) {
  const range = text.match(/(?:\bdari |\bfrom |^.*?(?=\b\d{1,2} [a-z]+ (?:\d{4} )?sampai ))(.+?) (?:sampai|hingga|to) (.+?)[?!.]*$/i);
  const since = text.match(/\b(?:sejak|since) (\d{4}-\d{2}-\d{2})[?!.]*$/i);
  if (!range) return since ? customPeriod_(since[1], today, today) || [] : null;
  const endText = range[2].trim();
  const end = /^(?:sekarang|hari ini|today|now)$/.test(endText) ? today : spokenDate_(endText, today);
  const first = range[1].trim();
  let start = spokenDate_(first, today);
  const day = first.match(/^(?:tanggal )?(\d{1,2})$/);
  if (day && end) {
    const key = '-' + day[1].padStart(2, '0');
    start = end.slice(0, 7) + key;
    if (start > end && /^(?:sekarang|hari ini|today|now)$/.test(endText)) {
      start = shiftMonth_(end.slice(0, 7), -1) + key;
    }
  }
  return customPeriod_(start, end, today) || [];
}

function spokenDate_(text, today) {
  const result = expenseDatePrefix_(text, today);
  return !result.text && !result.invalid ? result.date : null;
}

function calendarDays_(period) {
  return (Date.parse(period[1]) - Date.parse(period[0])) / 86400000 + 1;
}

function flexibleReport_(argument, seconds, category) {
  const today = jakartaDate_(seconds);
  try {
    return withExpenseBook_(book => {
      const args = argument.split(/\s+/);
      const salary = args[0] === 'salary';
      const cycle = salary && args.length <= 2 ? selectedSalaryCycle_(args[1], today, readPaydays_(book)) : null;
      if (cycle?.choices) return 'Ada beberapa siklus. Gunakan tanggal mulai: ' + cycle.choices.join(', ') + '.';
      const period = salary ? cycle && [cycle.start, cycle.end < today ? cycle.end : today]
        : args.length === 2 && customPeriod_(args[0], args[1], today);
      if (!period) return 'Periode tidak valid. Gunakan dua tanggal YYYY-MM-DD sampai hari ini, atau tanggal mulai siklus gajian.';
      const reply = reportReply_(period, readLedger_(book), category);
      return cycle ? 'Siklus gajian: ' + cycle.start + ' – ' + cycle.end + '\n' + reply
        + '\nHari berjalan: ' + calendarDays_(period) + ' dari ' + calendarDays_([cycle.start, cycle.end])
        + '\nSisa hari: ' + (calendarDays_([cycle.start, cycle.end]) - calendarDays_(period)) : reply;
    });
  } catch {
    return 'Laporan tidak tersedia. Periksa data transaksi dan riwayat pengaturan.';
  }
}
