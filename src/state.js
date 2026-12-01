const STATE_HEADERS = ['update_id', 'chat_id', 'user_id', 'status', 'expires_at', 'draft_json'];

function currentConversation_(book, message) {
  return expenseTable_(book, 'ConversationEvents', STATE_HEADERS, false).values
    .filter(row => String(row.fields.chat_id) === String(message.chat.id)
      && String(row.fields.user_id) === String(message.from.id)).at(-1);
}

function verifyConversationForSave_(book, message, key) {
  const current = currentConversation_(book, message)?.fields;
  if (key ? current?.update_id !== key || current.status !== 'ready'
    : ['pending', 'ready', 'undo_pending', 'undo_ready', 'payday_pending', 'payday_ready'].includes(current?.status)) {
    throw new Error('Conversation changed before save');
  }
}

function conversationTransition_(message, source) {
  return withExpenseBook_(book => {
    const key = 'state-' + message.updateId;
    const chat = String(message.chat.id);
    const user = String(message.from.id);
    const view = expenseTable_(book, 'ConversationEvents', STATE_HEADERS, false);
    const rows = view.values.filter(row => String(row.fields.chat_id) === chat
      && String(row.fields.user_id) === user);
    const latest = rows.at(-1)?.fields;
    const cancel = /^(?:\/cancel|batal|batalkan|cancel|never mind)[.!]?$/i.test(message.text.trim());
    const prior = rows.find(row => row.fields.update_id === key)?.fields;
    const now = Date.now();
    const setting = typeof paydayRequest_ === 'function' ? paydayRequest_(message.text) : null;
    if (prior && (prior !== latest || !['ready', 'undo_ready', 'payday_ready'].includes(prior.status))) {
      return { reply: 'Pesan ini sudah diproses.' };
    }
    function append(status, draft, expires) {
      const table = expenseTable_(book, 'ConversationEvents', STATE_HEADERS);
      table.append([{ update_id: key, chat_id: chat, user_id: user,
        status, expires_at: String(expires), draft_json: draft ? JSON.stringify(draft) : '' }]);
      SpreadsheetApp.flush();
      // Previous payload is no longer needed. Keep its key for replay protection.
      const old = rows.at(-1);
      if (old?.fields.draft_json) {
        table.set(old.index, 'draft_json', '');
        SpreadsheetApp.flush();
      }
    }
    if (['ready', 'undo_ready', 'payday_ready'].includes(latest?.status)) {
      if (cancel && latest.status === 'ready') {
        const origin = JSON.parse(latest.draft_json).origin;
        const started = expenseTable_(book, 'Batches', BATCH_HEADERS, false).values
          .some(row => row.fields.batch_id === 'telegram-' + origin);
        if (!started) {
          append('cancelled', null, now);
          return { reply: 'Draft dibatalkan. Tidak ada pengeluaran yang disimpan.' };
        }
      }
      if (prior || /^(?:lanjut|continue|retry)$/i.test(message.text.trim())) {
        return { ready: JSON.parse(latest.draft_json), kind: latest.status, key: latest.update_id };
      }
      return { reply: 'Penyimpanan draft belum selesai. Balas "lanjut" untuk memeriksa atau melanjutkan.' };
    }
    if (cancel) {
      if (!['pending', 'undo_pending', 'payday_pending'].includes(latest?.status)) {
        append('cancelled', null, now);
        return { reply: 'Tidak ada draft untuk dibatalkan.' };
      }
      append('cancelled', null, now);
      return { reply: 'Draft dibatalkan. Tidak ada pengeluaran yang disimpan.' };
    }
    if (['pending', 'undo_pending', 'payday_pending'].includes(latest?.status)) {
      const draft = JSON.parse(latest.draft_json);
      if (Number(latest.expires_at) <= now) {
        append('expired', null, now);
        return { reply: 'Draft sudah kedaluwarsa. Kirim ulang pengeluaran lengkap.' };
      }
      if (message.date < draft.date || message.updateId <= Number(latest.update_id.slice(6))) {
        return { reply: 'Balasan lebih lama dari permintaan yang sedang menunggu.' };
      }
      if (latest.status !== 'pending') {
        if (!/^(?:ya|iya|yes|confirm|konfirmasi|setuju)[.!]?$/i.test(message.text.trim())) {
          return { reply: 'Balas "ya" untuk mengonfirmasi tindakan yang ditampilkan, atau /cancel.' };
        }
        if (message.date < draft.date || message.updateId <= draft.origin) {
          return { reply: 'Konfirmasi ini lebih lama dari permintaan pembatalan.' };
        }
        const ready = { ...draft, commit: message.updateId };
        const kind = latest.status === 'payday_pending' ? 'payday_ready' : 'undo_ready';
        append(kind, ready, Number(latest.expires_at));
        return { ready, kind, key };
      }
      const text = clarifyExpense_(draft, message.text.trim());
      if (!text) return { reply: clarificationReply_(draft.draft) + ' Gunakan /cancel untuk membatalkan.' };
      const parsed = conversationalExpenses_(text, draft.date);
      if (parsed?.missing) {
        append('pending', { ...draft, draft: parsed }, Number(latest.expires_at));
        return { reply: clarificationReply_(parsed) };
      }
      if (!parsed?.rows) return { reply: 'Draft masih ambigu. Gunakan /cancel lalu kirim ulang pengeluaran lengkap.' };
      const ready = { text, date: draft.date, origin: draft.origin, commit: message.updateId };
      append('ready', ready, Number(latest.expires_at));
      return { ready, key };
    }
    if (setting?.day) {
      const proposal = paydayProposal_(setting.day, jakartaDate_(now / 1000), readPaydays_(book));
      if (proposal.error) return { reply: proposal.error };
      append('payday_pending', { ...proposal, date: message.date, origin: message.updateId }, now + 1800000);
      return { reply: 'Tanggal gajian: ' + proposal.previous + ' → ' + proposal.day
        + '\nMulai: ' + proposal.effective + '\nSiklus berjalan: ' + proposal.start + ' – '
        + dayOffset_(proposal.effective, -1) + '\nBalas "ya" atau /cancel.' };
    }
    if (/^(?:batalkan pengeluaran terakhir|undo pengeluaran terakhir|cancel my last expense|hapus pencatatan terakhir)[.!]?$/i.test(message.text.trim())) {
      const batch = latestActiveBatch_(readLedger_(book));
      if (!batch) {
        append('completed', null, now);
        return { reply: 'Tidak ada batch pengeluaran aktif untuk dibatalkan.' };
      }
      const target = { id: batch.fields.batch_id, signature: undoTargetSignature_(batch),
        date: message.date, origin: message.updateId };
      append('undo_pending', target, now + 1800000);
      return { reply: 'Batalkan ' + batch.rows.length + ' transaksi (' + formatRupiah_(ledgerTotal_(batch.rows))
        + ') untuk ' + [...new Set(batch.rows.map(row => row.date))].join(', ')
        + '? Balas "ya" atau /cancel.' };
    }
    if (!source?.missing) return null;
    append('pending', { draft: source, date: message.date, origin: message.updateId }, now + 1800000);
    return { reply: clarificationReply_(source) };
  });
}

function finishConversation_(message, key) {
  withExpenseBook_(book => {
    const table = expenseTable_(book, 'ConversationEvents', STATE_HEADERS, false);
    const current = currentConversation_(book, message);
    if (current?.fields.update_id !== key || !['ready', 'undo_ready', 'payday_ready'].includes(current.fields.status)) return;
    table.set(current.index, 'status', 'completed');
    SpreadsheetApp.flush();
    table.set(current.index, 'draft_json', '');
    SpreadsheetApp.flush();
  });
}
