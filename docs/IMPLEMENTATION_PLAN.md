# Implementation plan
The v8.1 implementation adds settings history, period resolution, Telegram routing and dashboard controls incrementally over the existing ledger. Use the [v8.1 rollout checklist](V8_1_REPORTING.md) for integration and migration checks.

The [v7 release candidate](V7_RELEASE.md) records the incremental conversational changes and the deferred correction design. The roadmap below describes the original v1.0 plan.

1. Infrastructure spike: verify current Gemini model/free quotas/privacy; create private test Sheet and bot; verify webhook path, delivery and retries using dummy data. Decide fallback if needed.
2. Initialize repo, clasp, config, schema initializer and test fixtures. Set secrets outside source.
3. Vertical slice: authorized message -> Gemini -> validator -> batch persistence -> confirmation. Test single expense and replay.
4. Extend multi-expense, clarification state, cancellation, undo and summaries. Add deterministic command routing.
5. Failure recovery, concurrency, security and acceptance tests. Run real mobile test with dummy data.
6. Pilot: after privacy acceptance, record real expenses for one week; review errors, friction, categories and latency before adding features.

Estimated 4–8 hours for first implementation, not a guarantee; integration and recovery may take longer. Do not expand scope before vertical slice works.
## Definition of done
All MVP requirements implemented, release gate passed, credentials private, export works, setup instructions updated, user can record/undo/summarize from phone without laptop.
