# Data model
Use header-based mapping, schema version 1. ISO date strings YYYY-MM-DD and UTC ISO timestamps; amounts integer IDR. IDs stored as text.
## Transactions
transaction_id (unique), batch_id, transaction_date, type (expense), description, category_id, amount, currency (IDR), source_message, created_at, updated_at. Store text safely as literal text. Effective status derives from batch status.
## Batches
batch_id (unique), origin_update_id, commit_update_id, expected_count, status (pending/active/reversed/failed), created_at, committed_at, reversed_at, reversed_by_update_id. Active is the sole included status for summaries. Reversal is a single batch status change.
## Categories
category_id, name, description, active. Seed:
food | Food & Beverage; transport | Transportation; housing | Housing & Utilities; household | Household; health | Health; shopping | Shopping; entertainment | Entertainment; education | Education; family | Family & Social; charity | Charity; other | Other.
## UndoRequests (v6)
Created on first undo. Headers: update_id, batch_id, reversed_at, transaction_count, total, status. Keys are text `undo-<Telegram update ID>`. A pending entry pins the target and reversal timestamp before writing batch metadata. A completed entry also records an empty undo (blank batch ID, zero total and count). Keep the journal with the ledger to preserve replay protection. Existing Transactions and Batches headers are unchanged.
## Settings
key, value: schema_version=1, currency=IDR, timezone=Asia/Jakarta, language=adaptive, week_start=Monday. No secrets.

v8.1 leaves any pre-existing Settings tab intact. `Reporting_Settings` is a derived owner interface. Authoritative payday changes are appended to `PaydayHistory` as operation_id, previous_day, new_day, confirmed_date, effective_date, updated_at, source. An empty history represents payday 25. The history is protected when created. Telegram proposals reuse ConversationEvents with payday_pending/payday_ready statuses.
## MessageLogs
update_id (unique), status (processing/completed/failed), lease_until, batch_id, outcome, reply_text, reply_status, created_at, updated_at, error_code. Do not log raw API responses or secrets.
## PendingState
chat_id, origin_update_id, draft_json, original_text, language, expires_at, updated_at. One pending draft per authorized chat. Expire after 30 minutes; /cancel clears. Draft not a financial record.

The v7 candidate uses an additive `ConversationEvents` tab in place of the planned PendingState tab. Headers: update_id, chat_id, user_id, status, expires_at, draft_json. The last row per user and chat represents current state. Event keys use `state-<Telegram update ID>` and remain for replay detection. Payloads hold draft clauses, the original Telegram timestamp and originating update ID, or a pinned undo target and its expected snapshot. The payload is cleared after transition or completion where possible. Pending prompts expire after 30 minutes. A transition already accepted for commit can be recovered using its original operation ID.
