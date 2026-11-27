function doPost(event) {
  try {
    const config = readConfig_();
    if (matchesWebhookPath_(event?.pathInfo, config.secret)) {
      const update = parseTelegramUpdate_(event.postData?.contents);
      if (update && String(update.from.id) === config.userId
          && String(update.chat.id) === config.chatId) {
        const reply = commandReply_(update.text);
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

function matchesWebhookPath_(path, secret) {
  if (typeof path !== 'string' || path.length !== secret.length) return false;
  let difference = 0;
  for (let index = 0; index < secret.length; index++) {
    difference |= path.charCodeAt(index) ^ secret.charCodeAt(index);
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
  return message;
}

function commandReply_(text) {
  switch (text.trim()) {
    case '/start': return 'Expense Tracker AI is online!';
    case '/ping': return 'Pong! Expense Tracker AI is operational.';
    default: return null;
  }
}
