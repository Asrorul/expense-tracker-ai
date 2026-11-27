# Interface contract
## Inbound
Telegram update with update_id and message.from.id, message.chat.id/type, message.text, message.date (Unix seconds). Only authorized private text messages accepted. Ignore unsupported update types. Validate webhook path secret before parsing. Explicit commands /start /help /undo /cancel /summary bypass model; /summary defaults today.
## LLM adapter
Input: current message, originating local date, active category IDs, optional pending draft, locale. Output strict JSON object:
```json
{"intent":"record_expense","language":"id","transactions":[{"description":"Makan siang","category_id":"food","amount":25000,"currency":"IDR","transaction_date":"2026-11-28","amount_evidence":"25rb"}],"period":null,"requires_clarification":false,"clarification_question":null}
```
Allowed intents: record_expense, get_summary, undo_transaction, clarification, unknown. language: id/en. transactions array (empty for non-record operations); amount integer or null for incomplete draft; date YYYY-MM-DD or null for ambiguous date; evidence literal amount span from current or draft input. period: today/yesterday/this_week/this_month/null. requires_clarification boolean; clarification_question string/null. Reject unexpected fields, invalid enums and inconsistent intent/payload. Use provider structured output if supported, plus independent runtime validation. Clarification output must preserve existing draft facts unless explicitly corrected. No free-form execution instructions.
## Service contract
recordBatch(draft, originUpdateId, commitUpdateId) -> committed batch ID, rows, total; undoLastBatch(updateId) -> reversed batch or empty; getSummary(period, localDate) -> count, total, category totals; handleUpdate(update) -> durable outcome then reply. Errors: UNAUTHORIZED, INVALID_INPUT, CLARIFICATION_REQUIRED, MODEL_UNAVAILABLE, INVALID_MODEL_OUTPUT, STORAGE_UNAVAILABLE, BUSY. User-facing errors omit internals and secrets.
