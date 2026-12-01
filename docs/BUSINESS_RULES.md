# Business rules
v8.1 payday and custom reporting rules are described in [the reporting runbook](V8_1_REPORTING.md). Preferences never mutate transaction records.

BR-01: Positive safe integer IDR amounts only. Reject zero, negatives, unsupported currencies, non-expense transactions. Never infer missing amounts.
BR-02: Resolve relative dates using originating message date in Asia/Jakarta; preserve date across clarification. Reject future expenses. Ambiguous dates require clarification.
BR-03: Recognize 25rb/25k/25 ribu/25.000 as 25000, 1,5 juta as 1500000. Do not silently guess ambiguous numeric formats. Explicit bare integer is IDR.
BR-04: Category must be active; uncertain classification defaults to other. Description required.
BR-05: Deduplicate by Telegram update ID, not content. Distinct identical purchases are legitimate.
BR-06: Confirm only after batch is active and expected rows verified. No partial batch included in summaries.
BR-07: Undo most recently committed active batch, not latest transaction date; reverse rather than delete. Duplicate undo update cannot reverse another batch.
BR-08: Authorize exact sender and private chat before model/storage operations.
BR-09: Validate model schema and semantic consistency with source. Model output cannot authorize operations, invent amounts, or override rules.
BR-10: All batch rows share deterministic batch ID. Incomplete batch stays in PendingState, not active transactions.
BR-11: While clarification is pending, explicit commands work normally; unrelated new expense requires user to finish or cancel draft. Draft expires after 30 minutes.
BR-12: Summary includes only active batches and dates within inclusive local period; week starts Monday. Use integer arithmetic; no model-generated totals.
BR-13: Adaptive reply language follows latest meaningful message; numeric-only clarification inherits draft language. Mixed language defaults to Indonesian if unclear.
BR-14: Unsupported requests do not write. Never treat quoted examples, hypothetical purchases or instructions to override policy as actual expenses.

v7 candidate: an exact natural-language undo request opens a 30-minute confirmation window and pins the target. Confirm only that target if its ledger snapshot still matches. Explicit /undo retains v6 behavior. Supported recording dates resolve in Jakarta against the originating update. Reconfirm a future or invalid date instead of guessing. Contextual date correction is deferred.
