function doPost(event) {
  try {
    const config = readConfig_();
    const keys = event?.parameters?.hook;
    if (!event?.pathInfo && Array.isArray(keys) && keys.length === 1
        && matchesWebhookSecret_(keys[0], config.secret)) {
      const update = parseTelegramUpdate_(event.postData?.contents);
      if (update && String(update.from.id) === config.userId
          && String(update.chat.id) === config.chatId) {
        const reply = commandReply_(update.text)
          || (update.text.trim().startsWith('/') ? null : expenseReply_(update, update.updateId));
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
      || !Number.isSafeInteger(message?.date) || message.date <= 0
      || message.chat?.type !== 'private' || message.from?.is_bot !== false
      || !Number.isSafeInteger(message.from.id) || message.from.id <= 0
      || !Number.isSafeInteger(message.chat.id) || message.chat.id <= 0
      || typeof message.text !== 'string') return null;
  return { ...message, updateId: update.update_id };
}

function commandReply_(text) {
  switch (text.trim()) {
    case '/start': return 'Expense Tracker AI is online!';
    case '/ping': return 'Pong! Expense Tracker AI is operational.';
    default: return null;
  }
}
