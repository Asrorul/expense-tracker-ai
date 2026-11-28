# v6 release candidate

## Commands and recording

- `/start` and `/ping` check connectivity. `/help` lists supported formats.
- Record expenses using `Kopi 18rb` or `18rb kopi`. Use one item per line for a batch. The default date is today in Jakarta. Put `kemarin` on the first line to record the entire message for yesterday.
- `/summary` and `/summary month` show the current month. Also supported: `/summary today`, `/summary yesterday`, `/summary week` (Monday through Sunday), and any valid `/summary YYYY-MM`.
- `/undo` reverses the most recently committed active batch. Equal commit timestamps use descending batch ID as a deterministic tie-breaker. A new /undo message can reverse a different batch. If a reversal fails, inspect its status before sending another command.

Reports use transaction dates, read the same Transactions and Batches tabs across all months, and warn when invalid or orphaned rows prevent a complete report. Categories and totals use the stored rows, without Gemini. Sheet date cells are converted using the spreadsheet timezone. Summary and mutation share a script lock for consistent application snapshots. Manual edits made outside Apps Script do not acquire that lock. Avoid editing IDs, headers, batch state, reversal metadata, or the undo journal.

Undo first records the selected batch in UndoRequests, then writes reversal metadata and flips batch status last. After an interruption, a pending request is resumed against its original target. An empty undo is recorded too. Transaction rows are retained, and reversed batches are excluded from reports. No existing ledger migration is required. Reports scan the ledger on demand, so latency grows with history. Telegram reply delivery remains best-effort. Recording still depends on Gemini. Explicit expense dates, edits, persistent clarification, and natural-language reports are outside v6.

## Before rollout

1. Run `npm ci`, `npm test`, and `npm run clasp -- show-file-status`. Expect the manifest and seven JavaScript files under src, including report.js. Back up the remote source to an isolated ignored directory and reconcile any editor changes.
2. Make a private copy of the spreadsheet, including Transactions, Batches, and UndoRequests if it exists. Keep access restricted. Record the current Apps Script deployment ID and version, without copying credentials into Git or logs.
3. For integration testing, use a separate script, dummy spreadsheet, and test bot with owner approval. Verify /start and /ping, recording a fictional multi-item yesterday batch, /summary today/yesterday/week/month and a historical month, then /undo and a second summary. Check that transaction rows remain and the batch is reversed. Verify invalid input and a request from an unauthorized account. Exercise replay and forced interruption against fakes or the isolated setup.
4. Obtain approval before pushing or deploying. Update the existing web app deployment to the approved version so the webhook URL stays the same. After rollout, use read-only production checks such as /ping and /summary. Production recording and undo tests require explicit approval.

## Rollback

Point the existing web app deployment back to its recorded prior version in Manage deployments. Leave the spreadsheet, reversal metadata, and UndoRequests intact. Rolling back code does not undo a financial operation. Verify /ping and webhook health. Restore spreadsheet data only under a separate, approved recovery plan that accounts for transactions added after the backup.
