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

function expenseTable_(book, name, headers) {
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
    })),
    append(rows) {
      if (!rows.length) return;
      const range = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, columns.length);
      range.setNumberFormats(rows.map(() => columns.map(column =>
        ['amount', 'expected_count'].includes(column) ? '0' : '@')));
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

function saveExpenseBatch_(updateId, transactions, source) {
  const id = 'telegram-' + updateId;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) throw new Error('Expense storage busy');
  try {
    const spreadsheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
    if (!spreadsheetId) throw new Error('Expense storage unavailable');
    const book = SpreadsheetApp.openById(spreadsheetId);
    let batches = expenseTable_(book, 'Batches', BATCH_HEADERS);
    const matches = batches.values.filter(entry => entry.fields.batch_id === id);
    if (matches.length > 1) throw new Error('Duplicate expense batch');
    let batch = matches[0];
    const createdAt = batch?.fields.created_at || new Date().toISOString();
    if (!batch) {
      batches.append([{ batch_id: id, origin_update_id: String(updateId),
        commit_update_id: String(updateId), expected_count: transactions.length,
        status: 'pending', created_at: createdAt }]);
      SpreadsheetApp.flush();
      batches = expenseTable_(book, 'Batches', BATCH_HEADERS);
      batch = batches.values.find(entry => entry.fields.batch_id === id);
    }
    if (!batch || batch.fields.expected_count !== transactions.length
      || !['pending', 'active'].includes(batch.fields.status)) throw new Error('Invalid expense batch');
    const expected = transactions.map((row, index) => ({
      transaction_id: id + '-' + (index + 1), batch_id: id, transaction_date: row.transaction_date,
      type: 'expense', description: row.description, category_id: row.category_id, amount: row.amount,
      currency: 'IDR', source_message: source, created_at: createdAt, updated_at: createdAt
    }));
    const table = expenseTable_(book, 'Transactions', EXPENSE_HEADERS);
    const missing = verifyExpenseRows_(table, expected, id);
    if (batch.fields.status === 'active') {
      if (missing.length) throw new Error('Active expense batch is incomplete');
      return;
    }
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
