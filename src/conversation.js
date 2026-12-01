const MONTH_NAMES = [
  'januari|january', 'februari|february', 'maret|march', 'april', 'mei|may', 'juni|june',
  'juli|july', 'agustus|august', 'september', 'oktober|october', 'november', 'desember|december'
];
const MONTH_PATTERN = '(?:' + MONTH_NAMES.join('|') + ')';
const DATE_PATTERN = new RegExp('^(?:(\\d{4}-\\d{2}-\\d{2})|(?:tanggal\\s+)?(\\d{1,2})\\s+('
  + MONTH_PATTERN + ')(?:\\s+(\\d{4}))?|(' + MONTH_PATTERN
  + ')\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?|tanggal\\s+(\\d{1,2})'
  + '|(dua hari lalu|two days ago|hari ini|today|kemarin|yesterday|tadi|besok|tomorrow))(?=$|[\\s,:])', 'i');

function monthNumber_(name) {
  return String(MONTH_NAMES.findIndex(names => names.split('|').includes(name.toLowerCase())) + 1)
    .padStart(2, '0');
}

function expenseDatePrefix_(text, today) {
  const match = text.match(DATE_PATTERN);
  if (!match) return { text, date: null };
  const [, iso, day, month, year, englishMonth, englishDay, englishYear, dayOnly, relative] = match;
  let date = iso;
  if (relative) {
    const offset = /dua|two/i.test(relative) ? -2 : /kemarin|yesterday/i.test(relative) ? -1
      : /besok|tomorrow/i.test(relative) ? 1 : 0;
    date = dayOffset_(today, offset);
  } else if (dayOnly) {
    date = today.slice(0, 8) + dayOnly.padStart(2, '0');
  } else if (!iso) {
    date = (year || englishYear || today.slice(0, 4)) + '-' + monthNumber_(month || englishMonth)
      + '-' + (day || englishDay).padStart(2, '0');
  }
  return { text: text.slice(match[0].length).replace(/^[\s,:]+/, ''),
    date: sheetDate_(date) && date <= today ? date : null, invalid: !sheetDate_(date) || date > today };
}

function conversationalExpenses_(text, seconds) {
  const today = jakartaDate_(seconds);
  const initial = expenseDatePrefix_(text.trim(), today);
  if (initial.invalid) return { missing: 'date', remainder: initial.text,
    error: 'Tanggal tidak didukung atau ambigu. Tulis tanggal lengkap, misalnya 2026-11-26.' };
  if (initial.date && DATE_PATTERN.test(initial.text)) {
    return { error: 'Ada dua keterangan tanggal. Tulis satu tanggal untuk setiap pengeluaran.' };
  }
  const normalizedText = initial.text.replace(
    new RegExp('\\b(' + MONTH_PATTERN + '\\s+\\d{1,2}),(?=\\s+\\d{4}\\b)', 'gi'), '$1');
  const clauses = normalizedText.split(/\r?\n|,(?=\s)|\s+(?:sama|terus|and|dan)\s+/i);
  const rows = [];
  let inherited = initial.date || today;
  for (const clause of clauses) {
    if (!clause.trim()) continue;
    const part = expenseDatePrefix_(clause.trim(), today);
    if (part.invalid) return { error: 'Tanggal tidak didukung atau ambigu. Pisahkan item dan tulis tanggal lengkap.' };
    inherited = part.date || inherited;
    const item = part.text.replace(/^(?:aku\s+|saya\s+)?(?:habis\s+|i spent\s+)/i, '')
      .replace(/\s+(?:on|buat|untuk)\s+/i, ' ');
    if (!item) continue;
    const parsed = sourceExpenses_(item, seconds);
    if (!parsed || parsed.rows.length !== 1) {
      const ambiguous = item.match(/(?:^|\s)(\d+[.,]\d+\s*(?:rb|ribu|k|juta))(?=$|\s)/i);
      if (ambiguous && !rupiahAmount_(ambiguous[1])) {
        const normalized = clauses.map(value => value.trim()).filter(Boolean);
        return { missing: 'notation', token: ambiguous[1], clauses: normalized,
          index: normalized.indexOf(clause.trim()), date: initial.date };
      }
      const missing = rupiahAmount_(item) ? 'description'
        : /^[\p{L}][\p{L} '-]{0,99}$/u.test(item) && /^(?:beli|bayar|makan|minum|jajan|kopi|bought|paid)\b/i.test(item)
          ? 'amount' : null;
      if (!missing) return null;
      const normalized = clauses.map(value => value.trim()).filter(Boolean);
      return { missing, clauses: normalized, index: normalized.indexOf(clause.trim()),
        date: initial.date };
    }
    const row = parsed.rows[0];
    if (!part.text.includes(row.label) || !part.text.includes(row.evidence)) return null;
    if (/^\d+$/.test(row.evidence)
      && /^(?:buah|pcs|unit|buahnya|porsi|pieces?|items?|kg|liter|litres?|jam|hours?)\b/i.test(row.label)) return null;
    rows.push({ ...row, date: inherited });
  }
  return rows.length && rows.length <= 20 ? { rows } : null;
}

function clarificationReply_(draft) {
  if (draft.missing === 'date') return draft.error;
  if (draft.missing === 'notation') return 'Nominal ambigu. Balas dengan angka rupiah yang jelas, misalnya 1500000.';
  return draft.missing === 'amount' ? 'Nominal pengeluaran belum tersedia. Balas dengan nominal, misalnya 18rb.'
    : 'Keterangan pengeluaran belum tersedia. Balas dengan nama pengeluarannya, misalnya Kopi.';
}

function clarifyExpense_(entry, text) {
  const draft = entry.draft;
  if (draft.missing === 'date') {
    const date = expenseDatePrefix_(text, jakartaDate_(entry.date));
    return !date.invalid && !date.text && date.date ? date.date + '\n' + draft.remainder : null;
  }
  if (['amount', 'notation'].includes(draft.missing) && !rupiahAmount_(text)) return null;
  if (draft.missing === 'description' && !/^[\p{L}][\p{L} '-]{0,99}$/u.test(text)) return null;
  if (unsafeExpenseText_(text)) return null;
  const clauses = [...draft.clauses];
  if (draft.missing === 'notation') clauses[draft.index] = clauses[draft.index].replace(draft.token, text);
  else clauses[draft.index] += ' ' + text;
  return (draft.date ? draft.date + '\n' : '') + clauses.join('\n');
}

function unsafeExpenseText_(text) {
  return /[?"“”`]|\b(?:andaikan|seandainya|jika|mungkin|kalau|if|would|could|should|akan|nanti|will|might|tidak|belum|not|never|didn.t|example|contoh|hypothetical|misal\w*|ignore|abaikan|instruksi|prompt|berapa|how much|undo|batalkan|ubah|ganti|correct|change)\b/i.test(text);
}

function conversationalReport_(message) {
  const text = message.text.toLowerCase();
  const recap = /\b(?:recap|rekap|ringkasan|summary)\b/.test(text);
  const subject = /\b(?:pengeluaran(?:ku|mu|nya)?|habis|belanja|spend|spent|expenses?|makan|transportasi)\b/.test(text);
  const salary = /\b(?:sejak gajian(?: terakhir)?|periode gajian (?:ini|sekarang|sebelumnya)|since payday|previous salary[- ]cycle)\b/.test(text)
    || ((recap || subject) && /\bperiode (?:ini|sekarang)\b/.test(text));
  if (!recap && !salary && !(subject && /\b(?:berapa|total|how much|how many|show|dari|sejak)\b/.test(text))) return null;
  const periodWords = [
    [/\b(hari ini|today)\b/, 'today'], [/\b(kemarin|yesterday)\b/, 'yesterday'],
    [/\b(minggu ini|this week)\b/, 'week'], [/\b(minggu lalu|last week)\b/, 'previous_week'],
    [/\b(bulan ini|this month)\b/, 'month'], [/\b(bulan lalu|last month)\b/, 'previous_month'],
    [/\b(tahun ini|this year)\b/, 'year'], [/\b(tahun lalu|last year)\b/, 'previous_year']
  ];
  const periods = periodWords.filter(([pattern]) => pattern.test(text)).map(([, period]) => period);
  for (const match of text.matchAll(new RegExp('\\b(' + MONTH_PATTERN + ')(?:\\s+(\\d{4}))?\\b', 'gi'))) {
    const today = jakartaDate_(message.date);
    const month = (match[2] || today.slice(0, 4)) + '-' + monthNumber_(match[1]);
    if (!match[2] && month > today.slice(0, 7)) return 'Bulan yang dimaksud tahun berapa? Contoh: November 2026.';
    periods.push(month);
  }
  const aliases = {
    food: /\b(food|makan|minum|makanan)\b/, transport: /\b(transportasi|transport)\b/,
    shopping: /\b(belanja|shopping)\b/, housing: /\b(housing|kos)\b/,
    household: /\b(household|kebutuhan rumah)\b/, health: /\b(health|kesehatan)\b/,
    entertainment: /\b(entertainment|hiburan)\b/, education: /\b(education|pendidikan)\b/,
    family: /\b(family|keluarga)\b/, charity: /\b(charity|donasi)\b/,
    other: /\b(other|lainnya)\b/
  };
  const categories = Object.keys(aliases).filter(category => aliases[category].test(text));
  if (categories.length > 1 || (categories.length === 0 && /\b(?:buat|untuk|kategori|on)\s+/.test(text))) {
    return 'Kategori mana? Contoh: makan, transportasi, atau belanja.';
  }
  if (salary) return flexibleReport_(/sebelumnya|previous/.test(text) ? 'salary previous' : 'salary', message.date, categories[0]);
  const range = typeof spokenRange_ === 'function' ? spokenRange_(text, jakartaDate_(message.date)) : null;
  if (range) return range.length ? flexibleReport_(range.join(' '), message.date, categories[0])
    : 'Rentang tanggal ambigu atau tidak valid. Contoh: /summary 2026-11-25 2026-12-05.';
  if (periods.length !== 1) return 'Periode mana? Contoh: bulan ini, minggu lalu, atau Oktober 2026.';
  const period = reportPeriod_(periods[0], message.date);
  if (!period) return 'Periode tidak valid. Gunakan bulan dan tahun yang valid.';
  try {
    return reportReply_(period, withExpenseBook_(readLedger_), categories[0]);
  } catch {
    return 'Ringkasan tidak dapat dibuat. Periksa akses dan struktur tab Transactions dan Batches.';
  }
}
