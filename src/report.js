function dayOffset_(date, offset) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

function reportPeriod_(argument, seconds) {
  const today = jakartaDate_(seconds);
  if (argument === 'today') return [today, today];
  if (argument === 'yesterday') return [dayOffset_(today, -1), dayOffset_(today, -1)];
  if (argument === 'year' || argument === 'previous_year') {
    const year = String(Number(today.slice(0, 4)) - (argument === 'previous_year' ? 1 : 0)).padStart(4, '0');
    return [year + '-01-01', year + '-12-31'];
  }
  if (argument === 'week' || argument === 'previous_week') {
    const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
    const monday = dayOffset_(today, -((weekday + 6) % 7) - (argument === 'previous_week' ? 7 : 0));
    return [monday, dayOffset_(monday, 6)];
  }
  const month = argument === 'previous_month' ? dayOffset_(today.slice(0, 8) + '01', -1).slice(0, 7)
    : ['', 'month'].includes(argument) ? today.slice(0, 7) : argument;
  if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const first = month + '-01';
  const end = new Date(first + 'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return [first, end.toISOString().slice(0, 10)];
}

function sheetDate_(value, timezone) {
  const date = Object.prototype.toString.call(value) === '[object Date]'
    ? Utilities.formatDate(value, timezone, 'yyyy-MM-dd') : value;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

function ledgerInteger_(value) {
  return typeof value === 'number' ? value
    : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
}

function ledgerTotal_(rows) {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  if (!Number.isSafeInteger(total)) throw new Error('Ledger total overflow');
  return total;
}

function ledgerRowsForPeriod_(period, ledger, filter) {
  return ledger.active.flatMap(batch => batch.rows)
    .filter(row => row.date >= period[0] && row.date <= period[1] && (!filter || row.category === filter));
}

function reportReply_(period, ledger, filter) {
  const rows = ledgerRowsForPeriod_(period, ledger, filter);
  const total = ledgerTotal_(rows);
  const categories = new Map();
  for (const row of rows) categories.set(row.category, (categories.get(row.category) || 0) + row.amount);
  const lines = ['📊 Ringkasan Pengeluaran', 'Periode: ' + period.join(' – '),
    'Total: ' + formatRupiah_(total), 'Jumlah transaksi: ' + rows.length];
  if (filter) lines.splice(2, 0, 'Kategori: ' + filter);
  if (rows.length) {
    lines.push('', 'Kategori:');
    for (const [category, amount] of [...categories].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
      lines.push('- ' + category + ': ' + formatRupiah_(amount) + ' ('
        + (amount / total * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%)');
    }
  } else lines.push('Tidak ada pengeluaran pada periode ini.');
  if (ledger.invalid) lines.push('', '⚠️ Laporan tidak lengkap. Batch atau baris yang tidak valid dikecualikan.');
  return lines.join('\n');
}

function formatRupiah_(amount) {
  return 'Rp' + amount.toLocaleString('id-ID');
}
