# v8 financial dashboard

The v8.1 candidate extends this layout with salary-cycle and custom-range controls. Use the [v8.1 upgrade runbook](V8_1_REPORTING.md) when deploying that version.

The default view is the current Jakarta month. Select another month in Dashboard B2. The list includes the latest twelve months, earlier ledger months and gaps between them. B3 filters only transaction history; headline metrics and charts still describe the whole selected month. Dashboard_Data contains chart inputs. Transactions and Batches remain authoritative.

## Definitions

- Total and count use validated active rows and transaction dates. Average divides total by count and is shown as unavailable for an empty month. Largest category is by spending, with a category-name tie-break.
- Completed months compare against the entire preceding calendar month. The current month compares against the same elapsed number of days in the preceding month, capped at that month's last day. The comparison dates are displayed. Percentage change is unavailable when prior spending is zero.
- Daily charts include elapsed zero days and stop at today for the current month. The trailing 12-month chart always ends at the current month and uses a separate series for month-to-date.
- Excluded invalid rows produce an incomplete-data warning, consistent with Telegram. Failed reads, unsafe totals, or future-dated active rows leave an explicit stale/incomplete warning. Do not rely on displayed figures while this warning is present.
- The dashboard sorts details by date descending, then transaction ID, and shows all eligible rows without exposing IDs.

## Owner setup and validation

1. Keep a private spreadsheet backup and record the deployed version. Verify `npm test` and `npm run clasp -- show-file-status`. Check screenshot/layout and refresh against a dummy spreadsheet before production activation. No ledger migration is required.
2. After approval, push code and open the Apps Script editor as the owner. Set `SPREADSHEET_ID` to the intended workbook in the test project. Run `installExpenseDashboard` and grant the trigger permission when prompted. The installer creates only Dashboard and Dashboard_Data, then installs a selector-edit trigger and a 15-minute clock trigger. Use a single owner account for installation. Name collisions with unowned tabs stop setup.
3. Verify the dropdown and category filter, totals against a Telegram report, all three charts on a nonempty month, and an empty month. On a dummy ledger only, add and reverse a batch and correct a transaction date in Sheets. Verify the next timed refresh updates the views and leaves the selected month intact. Use `refreshExpenseDashboard` for an immediate owner-run refresh.
4. Authorize the new scope in the editor before updating the existing Telegram deployment. Check /ping and /summary after rollout. The same webhook URL remains in use. No separate Active_Transactions tab is required.

Periodic refresh is eventually consistent and does not slow down Telegram saves. Google schedules triggers on a best-effort cadence. The status line shows the last successful refresh time, or warns of a refresh error. Derived ranges use warning-only protection. Only the app-owned tabs are rebuilt.

## Rollback

In Apps Script → Triggers, remove only the `refreshExpenseDashboard` and `expenseDashboardOnEdit` triggers installed for this feature. Point the existing web app back to its prior version if already updated. Keep Transactions and Batches intact. The two derived tabs can remain as snapshots; remove them only if you have confirmed that they contain no user work.
