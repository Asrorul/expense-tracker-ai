# Data model
Use header-based mapping, schema version 1. ISO date strings YYYY-MM-DD and UTC ISO timestamps; amounts integer IDR. IDs stored as text.
## Transactions
transaction_id (unique), batch_id, transaction_date, type (expense), description, category_id, amount, currency (IDR), source_message, created_at, updated_at. Store text safely as literal text. Effective status derives from batch status.
## Batches
batch_id (unique), origin_update_id, commit_update_id, expected_count, status (pending/active/reversed/failed), created_at, committed_at, reversed_at, reversed_by_update_id. Active is the sole included status for summaries. Reversal is a single batch status change.
## Categories
category_id, name, description, active. Seed:
food | Food & Beverage; transport | Transportation; housing | Housing & Utilities; household | Household; health | Health; shopping | Shopping; entertainment | Entertainment; education | Education; family | Family & Social; charity | Charity; other | Other.
## Settings
key, value: schema_version=1, currency=IDR, timezone=Asia/Jakarta, language=adaptive, week_start=Monday. No secrets.
## MessageLogs
update_id (unique), status (processing/completed/failed), lease_until, batch_id, outcome, reply_text, reply_status, created_at, updated_at, error_code. Do not log raw API responses or secrets.
## PendingState
chat_id, origin_update_id, draft_json, original_text, language, expires_at, updated_at. One pending draft per authorized chat. Expire after 30 minutes; /cancel clears. Draft not a financial record.
