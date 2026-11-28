# v7 conversational release candidate

## Implemented locally

- Recording examples: `Tadi makan 25rb sama kopi 18rb`, `I spent 25k on lunch and 18k on coffee`, and `Bayar kos 1,5 juta`. The backend identifies bounded clauses, validates each original amount and description, and resolves dates. Gemini must return a matching complete proposal before the batch is eligible to save. Supported connectors and dates form a bounded grammar. Unsupported wording may need rephrasing.
- Put a date before an item or on a leading line for the batch. Examples: `dua hari lalu`, `tanggal 26`, `26 November 2026`, `2026-11-26`, and `November 26, 2026`. An undated item inherits the current date prefix. A yearless month/day uses the originating Jakarta year only when that date is valid and not in the future. Day-only dates use the current local month. Conflicting or unsupported dates require restating the date.
- The bot can ask for a missing amount or description, an unambiguous replacement for certain decimal amounts, and a full date for an invalid leading date. Use /cancel to discard a pending draft. A report can be requested while a draft is waiting. If a confirmed commit is interrupted, reply `lanjut` to recover the original operation. Numeric replies keep the originating date even across midnight.
- Ask `Kemarin habis berapa?`, `How much did I spend last month?`, or `Berapa habis buat makan bulan ini?`. Current and previous weeks, months and years, and historical month/year queries use backend periods and the existing category taxonomy. A phrase outside supported aliases may require rephrasing. All v6 commands remain available.
- `Batalkan pengeluaran terakhir` previews the selected batch. Reply `ya` to reverse it, or /cancel to discard. Confirmation expires after 30 minutes and a changed or reversed target is rejected. Explicit /undo retains its immediate behavior.

## Integrity and limitations

Only the authenticated private chat is routed. Date and amount evidence is validated deterministically and Gemini only sees the candidate recording, never the ledger. The same financial identifiers and batch integrity checks remain. App operations use the script lock for state and writes. Manual Sheet edits do not share that lock. Conversation history grows with transitions and summaries scan the ledger. Reply delivery remains best-effort. Prompts and most non-recording replies currently use Indonesian.

Contextual date correction is deferred. Proposed design: persist the exact Telegram reply-to target, original transaction values and proposed dates in an append-only correction journal, bind confirmation to their snapshot, and recover interrupted writes under the same ledger lock before allowing affected rows in reports. Define a separate audit policy and recovery tests before enabling this mutation. Until then, conversational correction does not change committed rows.

## Deployment gate and rollback

1. Run `npm test`, `git diff --check`, and `npm run clasp -- show-file-status`. Check the upload includes conversation.js and state.js, and excludes tests and local credentials.
2. Back up the remote script source and make a private spreadsheet copy. Record the active deployment ID and version. Existing ledger headers remain unchanged. The new ConversationEvents tab is created on first relevant transition. Preserve it and UndoRequests across upgrades and rollback.
3. Obtain deployment approval. Test in an isolated dummy setup with a separate bot and spreadsheet before using production data. Verify /ping, multilingual recording with different dates, a clarification spanning Jakarta midnight, cancellation, previous-month and category reports, undo preview/confirmation, and excluded reversed rows. Verify authorization with a second test account.
4. Update the existing versioned deployment after approval. Roll back by pointing it to the recorded previous version. Code rollback leaves prior financial operations and added tabs intact. Don’t restore a data backup without reconciling later changes.
