# v8.1 flexible reporting and payday settings

## Telegram

`Recap periode ini` and `Total pengeluaranku periode gajian sekarang` use the active salary cycle through today. Say `bulan ini` for the calendar month.

- Existing calendar commands retain their behavior. Use `/summary salary` for current cycle-to-date, `/summary salary previous` for the full previous cycle, and `/summary salary 2026-11` for a starting month. If a transition yields two starts in the month, choose one explicitly, for example `/summary salary 2026-11-25`.
- `/summary 2026-11-25 2026-12-05` includes both dates. Reversed, pending and invalid batches stay excluded. Explicit future dates and backwards ranges are rejected.
- Supported phrases include `Rekap pengeluaran bulan ini`, `Recap bulan lalu`, `Rekap sejak gajian`, `Berapa habis buat makan sejak gajian?`, and `Pengeluaran dari tanggal 25 sampai sekarang`. An explicit day is independent of payday. Bounded phrase matching asks for clarification or explicit ISO dates for unsupported or ambiguous wording. Most replies remain Indonesian.
- `/settings` or `/settings payday` shows the effective payday and any schedule. `/settings payday 28` and `Change my payday to the 28th` preview a change. Reply `iya`, `ya`, or `yes` within 30 minutes or use `/cancel`.

## Rules and data

The Jakarta/IDR settings are fixed. Payday defaults to 25 as a historical baseline, not a verified salary date. Each month independently clamps a payday of 29–31 to its last day if necessary. A cycle starts inclusively and runs through the day before the next start. A confirmed change becomes effective on the next occurrence of the new payday strictly after the confirmation date. Until then the current cycle continues, even if it crosses an old scheduled boundary. Completed cycles keep their original dates. A second change is refused while a change is already scheduled. Use a custom period for an early or late salary payment. Income and one-time overrides are outside scope.

`PaydayHistory` is created on the first change and records the operation ID, prior and new day, confirmation and effective dates, timestamp, and source. Telegram and Sheets use the same locked append and verification. Do not edit the history directly, including as owner. No existing transaction, batch, conversation, or settings headers are migrated.

## Dashboard

- B2 remains Calendar Month and B3 remains the detail-only category filter.
- F2 chooses Calendar Month, Salary Cycle or Custom Date Range. G2 holds `Current` (or blank) or an exact cycle-start date. H2 and I2 accept ISO dates for custom mode.
- Existing refresh triggers handle controls and scheduled updates. `Reporting_Settings!B2` is the requested payday. Review the preview in B9, then run `applyExpensePayday` as owner in Apps Script. Editing B2 alone cannot change the effective configuration. The refresh updates the display after Telegram changes.
- Current calendar months and salary cycles compare elapsed days against the previous equivalent period, capped at its actual end. Completed periods compare full boundaries. Custom reports compare the immediately preceding equal-length range. No percentage is displayed for a zero comparison total. The 12-month chart remains an independent calendar overview.
- Undefined or invalid controls produce a stale-data warning. Large custom ranges and long history can increase refresh cost. Triggers run best-effort and are not required for Telegram expense recording.

## Release and rollback

1. Back up the private workbook and pull current Apps Script source into an ignored folder. Record the prior web deployment version and verify the existing refresh/edit handlers on the owner account. Compare any editor-only changes before uploading.
2. Run `npm test`, `git diff --check` and `npm run clasp -- show-file-status`. Confirm payday.js is in the upload list. The existing v8 manifest already has Sheets and trigger scopes; no new scope is declared for v8.1.
3. With explicit approval, upload to an isolated dummy project and run the existing `installExpenseDashboard` twice. Inspect derived tabs and verify there is one edit and one timed dashboard trigger. Test all three modes, filtering, empty periods, selector persistence, and a failed refresh. Check chart captions and rendered ranges.
4. On the dummy bot, verify expense recording, calendar reports, current/previous/historical payday reports, exact starts, inclusive ranges, rekap/recap, and category reports. Cancel one proposal and confirm another. Check the history row and unchanged completed cycles. Apply a setting in Sheets and verify Telegram reads it. Use test fixtures to exercise a future transition and shorter months. Compare the dashboard and Telegram totals and reverse a dummy batch to test exclusion in all modes.
5. After production approval, upload and update the existing web deployment, keeping the webhook URL. Have the owner refresh the dashboard and check `/settings` and `/summary salary` read-only. Do not exercise real payday changes or reverse real expenses as acceptance tests.

Rollback has two parts: point the same Telegram deployment to the prior version, and restore the backed-up Apps Script source if the triggers must use the prior dashboard renderer. Retain PaydayHistory, existing ledger tabs, and operation history. Code rollback does not reverse saved settings.
