# Interface contract
## Milestone 1 connectivity check
Authenticate a single `hook` query parameter on the bare `/exec` endpoint and both private-chat identifiers before routing. The only supported commands in this milestone are exact `/start` and `/ping` (surrounding whitespace is ignored). Their replies are sent separately via Telegram `sendMessage`. The web handler always returns a fixed acknowledgment, including for rejected updates and send failures. A replay can repeat a reply. Full expense handling and durable replay recovery are later work.

## Inbound
Telegram update with update_id and message.from.id, message.chat.id/type, message.text, message.date (Unix seconds). Only authorized private text messages accepted. Ignore unsupported update types. Validate the webhook query secret before parsing. In v6, commands bypass Gemini and /summary defaults to the originating Jakarta month. See [v6 command syntax](V6_RELEASE.md).

v8.1 adds /summary salary [previous|YYYY-MM|YYYY-MM-DD], /summary START END, and /settings [payday [DD]]. START and END are inclusive ISO dates. Settings changes require a bound confirmation; supported spoken report and settings phrases bypass Gemini. See [v8.1 examples](V8_1_REPORTING.md).

## Expense recording preview

The recording slice accepts one amount and one plain description per item, with one item per line or a comma followed by whitespace. An optional first line of `kemarin`, `yesterday`, `hari ini`, or `today` applies to the entire batch. The backend checks Gemini's proposed rows against the supported source format and confirms only after verifying the active batch in Sheets. v6 replies with guidance for unsupported input. Draft clarification, explicit dates, and general durable reply handling remain future work.

Before live testing, verify the configured Gemini model and its data-use terms, confirm the deployment account can open the private dummy spreadsheet, and authorize the new Sheets scope. Use a dummy Telegram message and check that the `Batches` row is active, the matching `Transactions` rows have the expected Jakarta date and integer amounts, and the reply total matches. The preview initializes the two tabs if missing. Keep real expense data out of testing.
## LLM adapter
The local v7 candidate retains the strict record proposal below and sends independently parsed evidence rows as context. Only `record_expense` with a complete, matching payload can be saved. Backend routing handles supported report and undo phrases, confirmation, cancellation and clarification. No ledger is included in the model request. See [v7 supported grammar and limitations](V7_RELEASE.md).

Input: current message, originating local date, active category IDs, optional pending draft, locale. Output strict JSON object:
```json
{"intent":"record_expense","language":"id","transactions":[{"description":"Makan siang","category_id":"food","amount":25000,"currency":"IDR","transaction_date":"2026-11-28","amount_evidence":"25rb"}],"period":null,"requires_clarification":false,"clarification_question":null}
```
Allowed intents: record_expense, get_summary, undo_transaction, clarification, unknown. language: id/en. transactions array (empty for non-record operations); amount integer or null for incomplete draft; date YYYY-MM-DD or null for ambiguous date; evidence literal amount span from current or draft input. period: today/yesterday/this_week/this_month/null. requires_clarification boolean; clarification_question string/null. Reject unexpected fields, invalid enums and inconsistent intent/payload. Use provider structured output if supported, plus independent runtime validation. Clarification output must preserve existing draft facts unless explicitly corrected. No free-form execution instructions.
## Service contract
recordBatch(draft, originUpdateId, commitUpdateId) -> committed batch ID, rows, total; undoLastBatch(updateId) -> reversed batch or empty; getSummary(period, localDate) -> count, total, category totals; handleUpdate(update) -> durable outcome then reply. Errors: UNAUTHORIZED, INVALID_INPUT, CLARIFICATION_REQUIRED, MODEL_UNAVAILABLE, INVALID_MODEL_OUTPUT, STORAGE_UNAVAILABLE, BUSY. User-facing errors omit internals and secrets.
