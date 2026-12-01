function doPost(event) {
  try {
    const config = readConfig_();
    const keys = event?.parameters?.hook;
    if (!event?.pathInfo && Array.isArray(keys) && keys.length === 1
        && matchesWebhookSecret_(keys[0], config.secret)) {
      const update = parseTelegramUpdate_(event.postData?.contents);
      if (update && String(update.from.id) === config.userId
          && String(update.chat.id) === config.chatId) {
        const reply = (typeof settingsReply_ === 'function' && settingsReply_(update))
          || commandReply_(update) || conversationalReport_(update) || conversationExpenseReply_(update);
        if (reply) telegramRequest_(config.token, 'sendMessage', {
          chat_id: update.chat.id,
          text: reply
        });
      }
    }
  } catch {
    console.warn('Telegram webhook processing failed');
  }
  return HtmlService.createHtmlOutput('OK');
}

function matchesWebhookSecret_(value, secret) {
  if (typeof value !== 'string' || value.length !== secret.length) return false;
  let difference = 0;
  for (let index = 0; index < secret.length; index++) {
    difference |= value.charCodeAt(index) ^ secret.charCodeAt(index);
  }
  return difference === 0;
}

function parseTelegramUpdate_(body) {
  if (typeof body !== 'string' || body.length > 65536) return null;
  let update;
  try {
    update = JSON.parse(body);
  } catch {
    return null;
  }
  const message = update?.message;
  if (!Number.isSafeInteger(update?.update_id) || update.update_id < 0
      || !Number.isSafeInteger(message?.date) || message.date <= 0 || message.date > 253402275599
      || message.chat?.type !== 'private' || message.from?.is_bot !== false
      || !Number.isSafeInteger(message.from.id) || message.from.id <= 0
      || !Number.isSafeInteger(message.chat.id) || message.chat.id <= 0
      || typeof message.text !== 'string') return null;
  return { ...message, updateId: update.update_id };
}

function commandReply_(message) {
  const text = message.text.trim();
  if (!text.startsWith('/')) return null;
  if (text === '/cancel') return conversationExpenseReply_(message);
  switch (text) {
    case '/start': return 'Expense Tracker AI is online!';
    case '/ping': return 'Pong! Expense Tracker AI is operational.';
    case '/help': return [
      'Cara mencatat pengeluaran (IDR): Kopi 18rb atau 18rb kopi.',
      'Beberapa pengeluaran: tulis satu item per baris.',
      'Tanggal bisa ditulis di awal, misalnya "kemarin beli bensin 50rb" atau "2026-11-26 kopi 18rb".',
      'Tanya "Berapa habis buat makan bulan ini?" atau "Berapa pengeluaran bulan lalu?"',
      '/summary atau /summary month — bulan ini',
      '/summary today, /summary yesterday, /summary week',
      '/summary 2026-11 — laporan bulan tertentu (YYYY-MM)',
      '/summary salary [previous | YYYY-MM | YYYY-MM-DD] — siklus gajian',
      '/summary 2026-11-25 2026-12-05 — rentang tanggal',
      '/settings payday 28 — jadwalkan perubahan dengan konfirmasi',
      '/undo — batalkan batch terakhir yang tersimpan.',
      'Atau tulis "batalkan pengeluaran terakhir" dan konfirmasi batch yang ditampilkan.',
      '/cancel — batalkan draft. Koreksi transaksi tersimpan lewat chat belum didukung.'
    ].join('\n');
  }
  if (text === '/undo') {
    try {
      const result = undoExpenseBatch_(message.updateId);
      return result.batch_id
        ? '↩️ Pengeluaran terakhir dibatalkan.\nTanggal pembatalan: '
          + jakartaDate_(Date.parse(result.reversed_at) / 1000) + '\nJumlah transaksi: '
          + result.transaction_count + '\nTotal dibatalkan: ' + formatRupiah_(ledgerInteger_(result.total))
        : 'Tidak ada batch pengeluaran aktif untuk dibatalkan.';
    } catch {
      return 'Pembatalan belum terkonfirmasi. Periksa tab Batches sebelum mengirim /undo lagi.';
    }
  }
  if (/^\/summary(?:\s|$)/.test(text)) {
    const argument = text.slice('/summary'.length).trim().toLowerCase();
    if (/^salary(?:\s|$)|^\d{4}-\d{2}-\d{2}\s/.test(argument)) return flexibleReport_(argument, message.date);
    const period = reportPeriod_(argument, message.date);
    if (!period) return 'Periode tidak valid. Gunakan /summary today, yesterday, week, month, atau /summary 2026-11.';
    try {
      return reportReply_(period, withExpenseBook_(readLedger_));
    } catch {
      return 'Ringkasan tidak dapat dibuat. Periksa akses dan struktur tab Transactions dan Batches.';
    }
  }
  return 'Perintah tidak dikenal. Gunakan /help.';
}

function conversationExpenseReply_(message) {
  try {
    if (/^(?:eh itu|yang tadi|ubah tanggalnya|change that expense)\b/i.test(message.text.trim())) {
      return 'Koreksi tanggal transaksi tersimpan belum tersedia lewat chat. Tidak ada perubahan.';
    }
    const source = unsafeExpenseText_(message.text) ? null : conversationalExpenses_(message.text, message.date);
    const state = conversationTransition_(message, source);
    if (state?.reply) return state.reply;
    if (state?.kind === 'payday_ready') {
      const effective = withExpenseBook_(book => savePayday_(book, state.ready,
        'telegram-' + state.ready.commit, 'telegram', jakartaDate_(Date.now() / 1000)));
      finishConversation_(message, state.key);
      return effective ? 'Pengaturan tersimpan. Payday baru berlaku mulai ' + effective + '.'
        : 'Pengaturan atau periode berubah. Ajukan perubahan kembali.';
    }
    if (state?.kind === 'undo_ready') {
      const outcome = undoExpenseBatch_(state.ready.commit, state.ready);
      finishConversation_(message, state.key);
      return outcome.stale ? 'Batch sudah berubah. Ajukan pembatalan baru jika masih diperlukan.'
        : '↩️ Pengeluaran dibatalkan. Total: ' + formatRupiah_(ledgerInteger_(outcome.total)) + '.';
    }
    if (state?.ready) {
      const { text, date, origin, commit } = state.ready;
      return expenseReply_({ ...message, text, date }, origin, commit,
        () => finishConversation_(message, state.key), state.key);
    }
    return expenseReply_(message, message.updateId);
  } catch {
    return 'Penyimpanan belum terkonfirmasi. / Could not confirm saving. Check the Sheet before sending again.';
  }
}
