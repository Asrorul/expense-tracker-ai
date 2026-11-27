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
      || item.amount !== row.value || item.transaction_date !== source.date
      || item.currency !== 'IDR' || !EXPENSE_CATEGORIES.includes(item.category_id)) return null;
    rows.push(item);
  }
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  return Number.isSafeInteger(total) ? { rows, total, language: proposal.language } : null;
}

function expenseReply_(message, updateId) {
  try {
    const source = sourceExpenses_(message.text, message.date);
    if (!source) return null;
    const proposal = extractExpenses_(message.text, message.date);
    const batch = validateExpenses_(proposal, source);
    if (!batch) return 'Belum disimpan. / No expenses saved. Check the amounts and date.';
    saveExpenseBatch_(updateId, batch.rows, message.text);
    return batch.language === 'en'
      ? 'Saved ' + batch.rows.length + ' expense(s) for ' + source.date + '. Total: IDR ' + batch.total + '.'
      : 'Tersimpan ' + batch.rows.length + ' pengeluaran untuk ' + source.date
        + '. Total: Rp' + batch.total.toLocaleString('id-ID') + '.';
  } catch {
    return 'Penyimpanan belum terkonfirmasi. / Could not confirm saving. Check the Sheet before sending again.';
  }
}
