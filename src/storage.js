const BATCH_HEADERS = ['batch_id', 'origin_update_id', 'commit_update_id', 'expected_count',
  'status', 'created_at', 'committed_at', 'reversed_at', 'reversed_by_update_id'];
const EXPENSE_HEADERS = ['transaction_id', 'batch_id', 'transaction_date', 'type', 'description',
  'category_id', 'amount', 'currency', 'source_message', 'created_at', 'updated_at'];

// Run from the owner editor to grant and verify Sheets access without writing rows.
function verifyExpenseSheetAccess() {
  try {
    const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (!id) throw new Error();
    SpreadsheetApp.openById(id).getSheets();
    console.log('Expense spreadsheet access verified.');
  } catch {
    throw new Error('Unable to access the configured expense spreadsheet.');
  }
}

function expenseTable_(book, name, headers, initialize = true) {
  if (!initialize && !book.getSheetByName(name)?.getLastRow()) return { values: [] };
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  const columns = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  if (columns.length !== headers.length || headers.some(header => !columns.includes(header))) {
    throw new Error('Unexpected expense sheet headers');
  }
  const values = sheet.getLastRow() <= 1 ? []
    : sheet.getRange(2, 1, sheet.getLastRow() - 1, columns.length).getValues();
  return {
    values: values.map((cells, index) => ({
      index: index + 2, fields: Object.fromEntries(columns.map((column, i) => [column, cells[i]]))
    })).filter(row => Object.values(row.fields).some(value => value !== '')),
    append(rows) {
      if (!rows.length) return;
      const range = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, columns.length);
      range.setNumberFormats(rows.map(() => columns.map(column =>
        ['amount', 'expected_count', 'total', 'transaction_count'].includes(column) ? '0' : '@')));
      range.setValues(rows.map(row => columns.map(column => {
        const value = row[column] ?? '';
        return typeof value === 'string' && /^[=+\-@'\s]/.test(value) ? "'" + value : value;
      })));
    },
    set(index, column, value) {
      sheet.getRange(index, columns.indexOf(column) + 1).setNumberFormat('@').setValue(value);
    }
  };
}

function withExpenseBook_(operation) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) throw new Error('Expense storage busy');
  try {
    const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (!id) throw new Error('Expense storage unavailable');
    return operation(SpreadsheetApp.openById(id));
  } finally {
    lock.releaseLock();
  }
}

function readLedger_(book, includeDescriptions = false) {
  const batches = expenseTable_(book, 'Batches', BATCH_HEADERS, false);
  const groups = new Map();
  const seen = new Map();
  const duplicates = new Set();
  for (const { fields } of expenseTable_(book, 'Transactions', EXPENSE_HEADERS, false).values) {
    const group = groups.get(fields.batch_id) || [];
    group.push(fields);
    groups.set(fields.batch_id, group);
    if (seen.has(fields.transaction_id)) {
      duplicates.add(fields.batch_id);
      duplicates.add(seen.get(fields.transaction_id));
    }
    seen.set(fields.transaction_id, fields.batch_id);
  }
  const ids = new Set();
  for (const { fields } of batches.values) {
    if (ids.has(fields.batch_id)) duplicates.add(fields.batch_id);
    ids.add(fields.batch_id);
  }
  const timezone = book.getSpreadsheetTimeZone();
  const active = [];
  let invalid = [...groups.keys()].some(id => !ids.has(id));
  for (const batch of batches.values) {
    const fields = batch.fields;
    if (['pending', 'reversed', 'failed'].includes(fields.status)) continue;
    const raw = groups.get(fields.batch_id) || [];
    const timestamp = fields.committed_at;
    const committed = (typeof timestamp === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(timestamp))
      || Object.prototype.toString.call(timestamp) === '[object Date]' ? Number(new Date(timestamp)) : NaN;
    const count = ledgerInteger_(fields.expected_count);
    const rows = raw.map(row => ({
      date: sheetDate_(row.transaction_date, timezone),
      amount: ledgerInteger_(row.amount),
      category: row.category_id,
      id: row.transaction_id,
      ...(includeDescriptions ? { description: String(row.description ?? '') } : {}),
      valid: row.type === 'expense' && row.currency === 'IDR'
    }));
    const rowIds = new Set(rows.map(row => row.id));
    if (fields.status !== 'active' || !/^telegram-\d+$/.test(fields.batch_id)
      || duplicates.has(fields.batch_id) || !Number.isFinite(committed)
      || !Number.isSafeInteger(count) || count < 1 || count !== rows.length
      || rows.some((row, i) => !rowIds.has(fields.batch_id + '-' + (i + 1))
        || !row.valid || !row.date || !Number.isSafeInteger(row.amount) || row.amount <= 0
        || !EXPENSE_CATEGORIES.includes(row.category))) {
      invalid = true;
      continue;
    }
    active.push({ ...batch, committed, rows });
  }
  return { active, invalid };
}

const UNDO_HEADERS = ['update_id', 'batch_id', 'reversed_at', 'transaction_count', 'total', 'status'];

function latestActiveBatch_(ledger) {
  if (ledger.invalid) throw new Error('Ledger integrity prevents undo');
  return ledger.active.sort((a, b) => b.committed - a.committed
    || b.fields.batch_id.localeCompare(a.fields.batch_id))[0];
}

function undoTargetSignature_(batch) {
  return JSON.stringify([batch.committed, batch.rows]);
}

function undoExpenseBatch_(updateId, target) {
  return withExpenseBook_(book => {
    const id = 'undo-' + updateId;
    const readJournal = () => expenseTable_(book, 'UndoRequests', UNDO_HEADERS);
    let journal = readJournal();
    function finish(request) {
      const entry = request.fields;
      if (entry.status === 'completed') return entry;
      if (entry.status !== 'pending' || !entry.batch_id) throw new Error('Invalid undo request');
      const table = expenseTable_(book, 'Batches', BATCH_HEADERS, false);
      const matches = table.values.filter(row => row.fields.batch_id === entry.batch_id);
      if (matches.length !== 1) throw new Error('Invalid undo target');
      const batch = matches[0];
      const owner = String(entry.update_id).slice(5);
      if (batch.fields.status === 'active'
        && (!batch.fields.reversed_by_update_id || String(batch.fields.reversed_by_update_id) === owner)) {
        table.set(batch.index, 'reversed_by_update_id', owner);
        table.set(batch.index, 'reversed_at', entry.reversed_at);
        SpreadsheetApp.flush();
        table.set(batch.index, 'status', 'reversed');
        SpreadsheetApp.flush();
      }
      const verified = expenseTable_(book, 'Batches', BATCH_HEADERS, false).values
        .find(row => row.fields.batch_id === entry.batch_id)?.fields;
      if (verified?.status !== 'reversed' || String(verified.reversed_by_update_id) !== owner
        || verified.reversed_at !== entry.reversed_at) throw new Error('Undo verification failed');
      journal.set(request.index, 'status', 'completed');
      SpreadsheetApp.flush();
      return { ...entry, status: 'completed' };
    }
    const existing = journal.values.filter(row => row.fields.update_id === id);
    if (existing.length > 1) throw new Error('Duplicate undo journal entry');
    if (existing.length) return finish(existing[0]);
    for (const request of journal.values) {
      if (request.fields.status !== 'completed') finish(request);
    }
    const ledger = readLedger_(book);
    const latest = target ? ledger.active.find(batch => batch.fields.batch_id === target.id)
      : latestActiveBatch_(ledger);
    if (target && (ledger.invalid || !latest || undoTargetSignature_(latest) !== target.signature)) {
      return { stale: true };
    }
    journal.append([{ update_id: id, batch_id: latest?.fields.batch_id || '',
      reversed_at: new Date().toISOString(), transaction_count: latest?.rows.length || 0,
      total: latest ? ledgerTotal_(latest.rows) : 0, status: latest ? 'pending' : 'completed' }]);
    SpreadsheetApp.flush();
    journal = readJournal();
    const request = journal.values.find(row => row.fields.update_id === id);
    if (!request) throw new Error('Undo intent was not persisted');
    return finish(request);
  });
}

function completedExpense_(updateId) {
  return withExpenseBook_(book => {
    const matches = expenseTable_(book, 'Batches', BATCH_HEADERS, false).values
      .filter(row => row.fields.batch_id === 'telegram-' + updateId);
    if (matches.length > 1) throw new Error('Duplicate expense batch');
    return matches[0]?.fields.status;
  });
}

function verifyExpenseRows_(table, expected, id) {
  const present = table.values.filter(row => row.fields.batch_id === id
    || expected.some(item => item.transaction_id === row.fields.transaction_id));
  const expectedById = new Map(expected.map(row => [row.transaction_id, row]));
  for (const { fields } of present) {
    const row = expectedById.get(fields.transaction_id);
    if (!row || Object.keys(row).some(key => fields[key] !== row[key])) {
      throw new Error('Expense batch integrity mismatch');
    }
    expectedById.delete(fields.transaction_id);
  }
  return [...expectedById.values()];
}

function saveExpenseBatch_(updateId, transactions, source, commitId = updateId, verifyState = () => {}) {
  const id = 'telegram-' + updateId;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) throw new Error('Expense storage busy');
  try {
    const spreadsheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (!spreadsheetId) throw new Error('Expense storage unavailable');
    const book = SpreadsheetApp.openById(spreadsheetId);
    verifyState(book);
    let batches = expenseTable_(book, 'Batches', BATCH_HEADERS);
    const matches = batches.values.filter(entry => entry.fields.batch_id === id);
    if (matches.length > 1) throw new Error('Duplicate expense batch');
    let batch = matches[0];
    const createdAt = batch?.fields.created_at || new Date().toISOString();
    if (!batch) {
      batches.append([{ batch_id: id, origin_update_id: String(updateId),
        commit_update_id: String(commitId), expected_count: transactions.length,
        status: 'pending', created_at: createdAt }]);
      SpreadsheetApp.flush();
      batches = expenseTable_(book, 'Batches', BATCH_HEADERS);
      batch = batches.values.find(entry => entry.fields.batch_id === id);
    }
    if (batch?.fields.status === 'reversed') return 'reversed';
    if (batch?.fields.status === 'active') return 'active';
    if (!batch || ledgerInteger_(batch.fields.expected_count) !== transactions.length
      || !['pending', 'active'].includes(batch.fields.status)) throw new Error('Invalid expense batch');
    const expected = transactions.map((row, index) => ({
      transaction_id: id + '-' + (index + 1), batch_id: id, transaction_date: row.transaction_date,
      type: 'expense', description: row.description, category_id: row.category_id, amount: row.amount,
      currency: 'IDR', source_message: source, created_at: createdAt, updated_at: createdAt
    }));
    const table = expenseTable_(book, 'Transactions', EXPENSE_HEADERS);
    // A retry may classify a row differently. Keep the category already staged.
    for (const row of expected) {
      const staged = table.values.find(entry => entry.fields.transaction_id === row.transaction_id
        && entry.fields.batch_id === id)?.fields;
      if (staged && EXPENSE_CATEGORIES.includes(staged.category_id)) row.category_id = staged.category_id;
    }
    const missing = verifyExpenseRows_(table, expected, id);
    table.append(missing);
    SpreadsheetApp.flush();
    if (verifyExpenseRows_(expenseTable_(book, 'Transactions', EXPENSE_HEADERS), expected, id).length) {
      throw new Error('Expense write was incomplete');
    }
    batches.set(batch.index, 'committed_at', new Date().toISOString());
    batches.set(batch.index, 'status', 'active');
    SpreadsheetApp.flush();
    if (expenseTable_(book, 'Batches', BATCH_HEADERS).values
      .find(entry => entry.fields.batch_id === id)?.fields.status !== 'active') {
      throw new Error('Expense commit was not confirmed');
    }
  } finally {
    lock.releaseLock();
  }
}
