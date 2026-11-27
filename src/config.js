function validTelegramId_(value) {
  return typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
    && Number.isSafeInteger(Number(value));
}

function readConfig_() {
  const properties = PropertiesService.getScriptProperties();
  const token = properties.getProperty('TELEGRAM_BOT_TOKEN');
  const userId = properties.getProperty('ALLOWED_TELEGRAM_USER_ID');
  const chatId = properties.getProperty('ALLOWED_CHAT_ID');
  const secret = properties.getProperty('WEBHOOK_SECRET');
  if (!token || !/^[0-9]+:[A-Za-z0-9_-]+$/.test(token)
      || !validTelegramId_(userId) || !validTelegramId_(chatId)
      || !secret || secret.length !== 64 || !/^[a-f0-9]+$/.test(secret)) {
    throw new Error('Invalid Telegram configuration');
  }
  return { token, userId, chatId, secret };
}
