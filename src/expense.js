const EXPENSE_CATEGORIES = ['food', 'transport', 'housing', 'household', 'health',
  'shopping', 'entertainment', 'education', 'family', 'charity', 'other'];

function jakartaDate_(seconds, days = 0) {
  return new Date((seconds + 25200 + days * 86400) * 1000).toISOString().slice(0, 10);
}

// The first slice supports one amount and one plain description per item.
function sourceExpenses_(text, seconds) {
  const items = text.trim().split(/\r?\n|,(?=\s)/).map(item => item.trim()).filter(Boolean);
  let date = jakartaDate_(seconds);
  if (/^(kemarin|yesterday)$/i.test(items[0])) {
    date = jakartaDate_(seconds, -1);
    items.shift();
  } else if (/^(hari ini|today)$/i.test(items[0])) {
    items.shift();
  }
  if (!items.length || items.length > 20) return null;
  const amount = '(\\d+(?:[.,]\\d+)*\\s*(?:ribu|rb|k|juta)?|\\d+)';
  const description = "([\\p{L}][\\p{L} '(’)-]{0,99})";
  const first = new RegExp('^' + amount + '\\s+' + description + '$', 'iu');
  const last = new RegExp('^' + description + '\\s+' + amount + '$', 'iu');
  const rows = [];
  for (const item of items) {
    const leading = item.match(first);
    const trailing = item.match(last);
    if (!leading && !trailing) return null;
    const evidence = (leading ? leading[1] : trailing[2]).trim();
    const label = (leading ? leading[2] : trailing[1]).trim();
    if (/\b(if|example|hypothetical|contoh|kalau|misal\w*|transfer|refund|income|pendapatan|gaji|besok|tomorrow|dollar|usd|eur|sgd|euro|ignore|abaikan)\b/i.test(label)) return null;
    const value = rupiahAmount_(evidence);
    if (!value) return null;
    rows.push({ evidence, label, value });
  }
  return { date, rows };
}

function rupiahAmount_(evidence) {
  const match = evidence.toLowerCase().match(/^(\d+(?:[.,]\d+)*)(?:\s*(ribu|rb|k|juta))?$/);
  if (!match) return null;
  const [, digits, suffix] = match;
  let value;
  if (suffix === 'juta' && /^\d+(?:,\d{1,6})?$/.test(digits)) {
    const [whole, fraction = ''] = digits.split(',');
    value = Number(whole + fraction.padEnd(6, '0'));
  } else if (suffix && suffix !== 'juta' && /^\d+$/.test(digits)) {
    value = Number(digits) * 1000;
  } else if (!suffix && /^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(digits)) {
    value = Number(digits.replace(/\./g, ''));
  }
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function exactKeys_(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validateExpenses_(proposal, source) {
  if (!exactKeys_(proposal, ['intent', 'language', 'transactions', 'period',
    'requires_clarification', 'clarification_question'])
    || proposal.intent !== 'record_expense' || !['id', 'en'].includes(proposal.language)
    || proposal.period !== null || proposal.requires_clarification !== false
    || proposal.clarification_question !== null || !Array.isArray(proposal.transactions)
    || proposal.transactions.length !== source.rows.length) return null;
  const rows = [];
  for (const [index, item] of proposal.transactions.entries()) {
    const row = source.rows[index];
    if (!exactKeys_(item, ['description', 'category_id', 'amount', 'currency',
      'transaction_date', 'amount_evidence'])
      || item.description !== row.label || item.amount_evidence !== row.evidence
      || item.amount !== row.value || item.transaction_date !== (row.date || source.date)
      || item.currency !== 'IDR' || typeof item.category_id !== 'string') return null;
    rows.push({ ...item, category_id: EXPENSE_CATEGORIES.includes(item.category_id) ? item.category_id : 'other' });
  }
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return Number.isSafeInteger(total) ? { rows, total, language: proposal.language } : null;
}

function inputFeedback_(text) {
  const input = text.trim();
  if (/[$€£¥]|\b(?:usd|eur|sgd|myr|gbp|jpy|dollar|euro|income|refund|transfer|gaji|pendapatan|pemasukan)\b/i.test(input)) {
    return 'Hanya pengeluaran dalam rupiah (IDR) yang didukung. Contoh: Kopi 18rb.';
  }
  if (/\b(?:besok|tomorrow)\b|\d{4}-\d{2}-\d{2}|\b\d{1,2}\/\d{1,2}\b/i.test(input)) {
    return 'Tanggal tidak didukung. Gunakan hari ini atau tulis kemarin di baris pertama.';
  }
  if (/(?:^|\s)[+-]\s*\d|\d+[.,]\d|(?:^|\s)0+(?:rb|k|ribu|juta)?(?:\s|$)/i.test(input)) {
    return 'Nominal tidak valid atau ambigu. Gunakan nominal positif, misalnya Kopi 18rb.';
  }
  if (rupiahAmount_(input)) return 'Keterangan pengeluaran belum tersedia. Coba tulis "Kopi 18rb".';
  if (input.split(/\r?\n|,(?=\s)/).some(line =>
    /^(?:beli|bayar|belanja|makan|minum|jajan|kopi|paid|bought)\b/i.test(line.trim())
    && !/\d/.test(line))) {
    return 'Nominal pengeluaran belum tersedia. Coba tulis "Kopi 18rb".';
  }
  return 'Format belum didukung. Coba "Kopi 18rb" atau lihat /help.';
}

function expenseReply_(message, updateId, commitId = updateId, onSaved = () => {}, stateKey) {
  if (/[$€£¥]|\b(?:usd|eur|sgd|myr|gbp|jpy|income|refund|transfer|pemasukan)\b/i.test(message.text)) {
    return inputFeedback_(message.text);
  }
  if (unsafeExpenseText_(message.text)) return inputFeedback_('unsupported');
  const source = conversationalExpenses_(message.text, message.date);
  if (source?.error) return source.error;
  if (!source) return inputFeedback_(message.text);
  const storageError = 'Penyimpanan belum terkonfirmasi. / Could not confirm saving. Check the Sheet before sending again.';
  try {
    const status = completedExpense_(updateId);
    if (status === 'active' || status === 'reversed') {
      onSaved();
      return status === 'active' ? 'Pengeluaran ini sudah tersimpan.' : 'Pengeluaran ini sudah dibatalkan.';
    }
  } catch {
    return storageError;
  }
  let proposal;
  try {
    proposal = extractExpenses_(message.text, message.date, source);
  } catch {
    return 'Layanan Gemini sedang tidak tersedia. Pengeluaran belum disimpan. Coba lagi nanti.';
  }
  const batch = validateExpenses_(proposal, source);
  if (!batch) return 'Belum disimpan. / No expenses saved. Check the amounts and date.';
  try {
    const status = saveExpenseBatch_(updateId, batch.rows, message.text, commitId,
      book => verifyConversationForSave_(book, message, stateKey));
    onSaved();
    if (status === 'active') return 'Pengeluaran ini sudah tersimpan.';
    if (status === 'reversed') return 'Pengeluaran ini sudah dibatalkan.';
    const dates = [...new Set(batch.rows.map(row => row.transaction_date))];
    const heading = batch.language === 'en' ? 'Saved ' + batch.rows.length + ' expense(s) for '
      : 'Tersimpan ' + batch.rows.length + ' pengeluaran untuk ';
    return heading + dates.join(', ') + '. Total: ' + formatRupiah_(batch.total) + '.\n'
      + batch.rows.map(row => '- ' + row.description + ': ' + formatRupiah_(row.amount)
        + (dates.length > 1 ? ' (' + row.transaction_date + ')' : '')).join('\n');
  } catch {
    return storageError;
  }
}
