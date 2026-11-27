# Product requirements v1.0
## Goal
Record expenses with less friction than a manual form; target under 10 seconds of user effort. Single authorized user; phone access without running a laptop.
## Confirmed decisions
Expense Tracker AI; automatic save then confirmation; adaptive response language; expenses only; payment method deferred. IDR and Asia/Jakarta. Telegram, Apps Script, Gemini and Sheets are the selected initial stack.
## Requirements
- FR-01: Extract and record a single expense, confirming only after durable storage.
- FR-02: Record multiple expenses as individual rows sharing one batch ID. Validate the whole batch before writing.
- FR-03: Support rb, ribu, k, juta, Indonesian thousands separators, explicit dates and relative dates. Default missing dates to today in Jakarta.
- FR-04: Ask a focused clarification when an amount, description or date is ambiguous. Retain draft for follow-up; never save an incomplete batch. /cancel discards draft.
- FR-05: /undo or natural-language equivalent reverses the most recently committed active batch; preserve history. Repeated distinct undo requests reverse successive batches.
- FR-06: Summaries for today, yesterday, this week (Monday through Sunday), this month; show total, count and category totals. Compute in backend.
- FR-07: /start and /help explain supported inputs; /cancel clears pending draft. Unknown messages do not mutate records.
## Out of scope
Income, transfers, refunds, foreign currencies, payment methods, arbitrary edits, receipts, voice, budgets, recurring transactions, dashboard.
## Quality targets
Typical response under 5 seconds (best effort, measure during pilot); no unauthorized writes or duplicate records; exportable CSV; no secrets in logs or Git. Free tier is a target, not a guarantee.
