function telegramRequest_(token, method, payload) {
  try {
    const response = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
      followRedirects: false
    });
    if (response.getResponseCode() !== 200) throw new Error();
    const body = JSON.parse(response.getContentText());
    if (body?.ok !== true) throw new Error();
    return body.result;
  } catch {
    throw new Error('Telegram API request failed');
  }
}

// Run from the Apps Script editor after deploying and obtaining approval.
function registerTelegramWebhook_() {
  const config = readConfig_();
  const url = PropertiesService.getScriptProperties().getProperty('WEB_APP_URL');
  if (!url || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)) {
    throw new Error('Invalid WEB_APP_URL');
  }
  if (telegramRequest_(config.token, 'setWebhook', {
    url: webhookUrl_(url, config.secret),
    allowed_updates: ['message'],
    max_connections: 1
  }) !== true) throw new Error('Telegram webhook registration failed');
}

function checkTelegramWebhook_() {
  const config = readConfig_();
  const url = PropertiesService.getScriptProperties().getProperty('WEB_APP_URL');
  const info = telegramRequest_(config.token, 'getWebhookInfo', {});
  console.log(JSON.stringify({
    matchesDeployment: Boolean(url) && info.url === webhookUrl_(url, config.secret),
    pendingUpdates: info.pending_update_count,
    lastDeliveryErrorAt: info.last_error_date || null,
    lastDeliveryHttpStatus: (info.last_error_message || '').match(/\b[45]\d{2}\b/)?.[0] || null,
    reportedRedirect: /redirect|\b30[1278]\b/i.test(info.last_error_message || '')
  }));
}

function webhookUrl_(url, secret) {
  return url + '?hook=' + encodeURIComponent(secret);
}

function registerTelegramWebhook() {
  registerTelegramWebhook_();
}

function checkTelegramWebhook() {
  checkTelegramWebhook_();
}
