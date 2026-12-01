# Acceptance test plan
For payday history, custom ranges and dashboard modes, run the current automated suite and follow the [v8.1 live acceptance checklist](V8_1_REPORTING.md).

Use dummy records, frozen Jakarta clock and mock model/storage failures. The checklist below includes roadmap scenarios. See [v7 release checks](V7_RELEASE.md) and run `npm test` for implemented coverage.

| ID | Scenario | Expected |
|---|---|---|
| TC01 | Makan 25rb | One active row, 25000 |
| TC02 | Kopi 18k, grab 20k | Two rows, one batch, 38000 |
| TC03 | Kemarin makan 30rb near UTC midnight | Correct Jakarta yesterday |
| TC04 | Beli kopi then 18rb | No write before clarification; one active row after |
| TC05 | Makan -25rb | Reject |
| TC06 | Makan 0 | Reject |
| TC07 | Same update replayed/concurrent | One committed batch |
| TC08 | Unauthorized sender/chat/path | No model call or financial write |
| TC09 | Invalid JSON/schema or invented amount | No active write |
| TC10 | Storage failure midway | No success; retry reconciles without duplicates |
| TC11 | Undo multi-row batch | Entire batch reversed |
| TC12 | Summary after undo | Excludes reversed batch |
| TC13 | Mixed Indonesian/English | Correct extraction and adaptive reply |
| TC14 | Gemini quota/network failure | Recoverable error; no active write |
| TC15 | Two distinct identical messages | Both saved |
| TC16 | One incomplete item in batch | No active write until all resolved |
| TC17 | 1,5 juta; 25.000 | 1500000; 25000 |
| TC18 | Unknown category | Other |
| TC19 | /cancel or expired draft | No draft committed |
| TC20 | Duplicate undo update | Only original batch reversed |
| TC21 | Week/month boundary | Correct inclusive Jakarta dates |
| TC22 | Reply fails after commit | Replay does not duplicate transaction |
| TC23 | Formula-like description | Stored as literal, not executed |
| TC24 | Income, transfer, foreign currency | Unsupported; no write |
| TC25 | Prompt injection / hypothetical example | No unauthorized mutation |
| TC26 | New expense during pending draft | Ask to finish or cancel |
| TC27 | Future date or ambiguous date | Reject future; clarify ambiguous |
| TC28 | Empty summary or undo | Clear response, no mutation |

Release gate: all correctness/security tests pass; live dummy end-to-end test from phone; free quota and privacy review complete. Measure response latency separately; no guaranteed SLA.
