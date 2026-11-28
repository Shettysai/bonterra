# Verification and AI workflow evidence

## Results and corrections

Raw results: test-output.txt, demo-output.txt, audit-output.txt. Separate SQLite connections synchronize before competing writes; two $6,000 approvals against $10,000 yield one approval and one refusal. Concurrent creation/approval/payment retries produce one effect. A trigger fails payment after insertion: rollback preserves Approved/no payment, then retry succeeds. Tests cover all state/action pairs, exact exhaustion, roles, tenants and schema drift.

Earlier failed checks: TypeScript TS2339 typings; wrong dist entry points; dependency advisories. Corrected each and reran checks. Review fixed contradictory revision wording and reproduced SQLite's lossy handling of NUL/unpaired-surrogate text, which caused storage failures or retry conflicts. Shared validation now rejects it; tests verify unchanged state, the next valid operation and valid Unicode retries.

## AI-assisted examples

1. Specification context: “lets start working on it.” AI saved requirements/acceptance criteria before coding. Evidence: source's $300 example matched executable accounting/state tests. “lets do it nodejs!” changed tooling before server code; revisions preserve this.
2. Coding context: saved specification said “Derive balances from requests to avoid duplicate mutable counters.” AI implemented shared summary SQL/atomic writes. Evidence: independent-connection races and the full state matrix.
3. Debugging context: compiler TS2339 and `Cannot find module` failures. AI corrected types/paths; builds and real MCP demo verified them. Review reproduced malformed-text retry failures and verified the correction with regression tests. No fabricated mistakes.

## Limits and time

Reviewed create/decision/payment/reset producers, list/get/summary/MCP consumers, retries and rollback. Lost responses recover through same-key retry; synchronous transactions cannot be interrupted by MCP cancellation.

Deferred: HTTP/OAuth, real payments, operational auditing, migrations, pagination/performance. Node SQLite is experimental/synchronous, with a 5-second lock timeout. Other OSes, disk-full, abrupt kill/power loss were not tested. Filesystem/launcher access is trusted. Production priorities: authentication/membership, auditing, backup/recovery.

Original measured work: 18:11:36–18:20:43 IST, 25 November 2026 (9m 8s), plus ~2 minutes initial reading. Follow-up review was not separately timed; exact aggregate active time is unavailable. Final timestamps below bound total elapsed time including chat pauses, within three hours.

Final review completed 25 November 2026 at 18:34:46 IST: **29/29 tests passed**, none skipped; build, format check and audit passed (**0 vulnerabilities**). Extracted archive separately passed npm ci, tests, formatting, audit, reset and the multi-role MCP demo (970000 available cents). Full output: archive-check-output.txt. Counting all elapsed time plus estimated initial reading gives a conservative budget of at most approximately 26 minutes, including pauses.

## Submission recheck on 28 November 2026

Reviewed the existing implementation against the original assignment, including tenant and role boundaries, all request transitions, create/decision/payment retries, funding-summary consumers, transaction rollback and concurrent writers. No implementation changes were needed. On Node 24.14.1, `npm test` passed all 29 tests with none skipped; `npm run format:check` passed; `npm audit --audit-level=low` reported 0 vulnerabilities. A separate temporary database passed the explicit reset and real multi-role MCP demo: final allocation 1000000, committed 0, paid 30000 and available 970000 USD cents. Existing local databases were preserved. This later submission recheck is separate from the original implementation time above.
