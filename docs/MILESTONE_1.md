# Milestone 1 setup and verification

## Local setup

Use Node.js 22 or later. Run `npm ci`, `npm test`, and `npm exec -- clasp --version`. The tests replace Apps Script services with local fakes. The manifest, upload allowlist, and runtime source live in `src/`.

## Connect the existing project

1. In a local terminal run `npm run clasp -- login`. Complete Google consent in your browser using the Apps Script owner account. Confirm Apps Script API access in the [account settings](https://script.google.com/home/usersettings). Keep OAuth files local.
2. From the repository root, run the following PowerShell commands to clone the existing remote into an isolated directory. If the backup directory already exists, use a fresh directory under it.

   ```powershell
   $scriptId = Read-Host 'Existing Apps Script Script ID'
   $clasp = (Resolve-Path '.\node_modules\.bin\clasp.cmd').Path
   New-Item -ItemType Directory '.clasp-backup' | Out-Null
   Push-Location '.clasp-backup'
   try { & $clasp clone-script $scriptId } finally { Pop-Location }
   ```

3. A successful clone verifies read access. Inspect the backup locally for existing code, manifest settings, and scopes. A push replaces the entire remote source. Reconcile any files to retain and obtain approval before replacing existing content.
4. Copy `.clasp.example.json` to the ignored `.clasp.json` in the repository root and replace the placeholder with the existing Script ID. Run `npm run clasp -- show-file-status`. The tracked list must contain only `appsscript.json`, `config.js`, `main.js`, and `telegram.js`. After remote review and approval, run `npm run clasp -- push`. Avoid force unless the remote manifest difference has been reviewed and approved. [Official clasp commands](https://github.com/google/clasp#commands)

## Script Properties

Keep the existing `TELEGRAM_BOT_TOKEN`. Set `ALLOWED_TELEGRAM_USER_ID` and `ALLOWED_CHAT_ID` to the IDs from a message you sent to your own bot in a private chat. Before any webhook is registered, use the Bot API `getUpdates` from an owner-controlled client with its request history and logging disabled. Send a unique test message from your phone and match it locally to `message.from.id`, `message.chat.id`, and `message.chat.type` equal to `private`. Keep the token out of browser URLs, shell history, screenshots, and shared logs. [Telegram Bot API](https://core.telegram.org/bots/api#getupdates)

Generate the webhook secret on your machine and copy it directly to the clipboard with this PowerShell command. Paste it only into the `WEBHOOK_SECRET` Script Property, then clear the clipboard. Disable clipboard history and cloud clipboard sync before using this method.

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
# After pasting into Script Properties:
Set-Clipboard -Value ''
```

Keep the Apps Script project restricted to trusted editors. The secret is a bearer credential. Anyone who obtains it could forge sender and chat IDs in the request body. Rotate it and re-register if exposed.

## Deployment and live checks

1. After approval, deploy a version as a **Web app** from Apps Script. Set **Execute as** to **Me** (the owner) and **Who has access** to **Anyone** so Telegram can post without a Google login. If the account does not permit anonymous access, stop and review the deployment choice. Approve the external request scope when prompted.
2. Store the bare `https://script.google.com/macros/s/…/exec` URL as `WEB_APP_URL` in Script Properties. After webhook registration is approved, run the editor wrapper `registerTelegramWebhook` to call `registerTelegramWebhook_`. The registration helper appends the secret query internally. Run the editor wrapper `checkTelegramWebhook` to call `checkTelegramWebhook_` and see redacted status. Add these wrappers in the editor if absent, with a single call to the corresponding trailing-underscore helper in each body. Treat the full query-bearing URL as a credential and keep raw webhook info out of logs and support messages.
3. From the allowed private account, send `/start` and `/ping` and verify the exact documented replies. From another private account, verify neither command gets a reply. Run `checkTelegramWebhook_` again and confirm the deployment matches, the queue drains, and no new delivery error appears. A matching registration by itself only verifies Telegram saved the URL.
4. If the queue grows, check the sanitized status first. For redirects or sign-in responses, verify the endpoint is the published `/exec` deployment and permits anonymous requests. Apps Script documents `e.pathInfo` but does not expose Telegram's secret-token header in its event contract. Content Service redirects and Telegram does not support redirects. This implementation uses a fixed HTML acknowledgment. Verify the actual delivery response on the published deployment before accepting this approach. If delivery is incompatible, pause for a decision on the documented fallback. [Apps Script web apps](https://developers.google.com/apps-script/guides/web), [Content Service](https://developers.google.com/apps-script/guides/content), [Telegram webhook FAQ](https://core.telegram.org/bots/faq#what-problems-might-i-have-with-webhooks)

Replies are best-effort in this connectivity milestone. A send failure produces a fixed warning and the webhook still acknowledges the update. Send the command again after resolving the failure. Replayed updates can produce duplicate replies.
