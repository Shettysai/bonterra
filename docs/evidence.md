# Evidence: verification, AI workflow, time and limits

## Verification results

| Check | 25 November 2026 (original) | 28 November 2026 (recheck) |
|---|---|---|
| `npm test`, includes build | 29/29 passed, 0 skipped | 29/29 passed, 0 skipped |
| `npm run format:check` | Passed | Passed |
| `npm audit` | 0 vulnerabilities | 0 vulnerabilities at `--audit-level=low` |
| Reset, then real SDK stdio demo | Passed | Passed on a temporary database |
| Demo final balance, cents | allocation 1000000, committed 0, paid 30000, available 970000 | Same |

Raw output from 25 November: [tests](test-output.txt), [demo](demo-output.txt), [audit](audit-output.txt), [clean archive install and checks](archive-check-output.txt). The 28 November recheck used Node 24.14.1 and compared the code with the original assignment. It needed no code changes.

## What the tests prove

| Risk | Test result |
|---|---|
| Overspending | Two $6,000 approvals race on independent SQLite connections against $10,000. One succeeds, one gets `INSUFFICIENT_FUNDS`. The loser stays Pending and can be rejected next. [concurrency](../tests/concurrency.test.ts) |
| Duplicate effects | Concurrent same-key creates give one request. Concurrent approval retries commit once. Concurrent payment retries give one identical payment row. [concurrency](../tests/concurrency.test.ts) |
| Partial writes | A failure injected between payment insert and state update rolls both back. The next retry succeeds. [service](../tests/service.test.ts) |
| Wrong state | All 12 state and action pairs. [transitions](../tests/transitions.test.ts) |
| Role and tenant | Wrong role for every write, cross-nonprofit references, foreign IDs equal to absent, impersonation text in a purpose field. [permissions](../tests/permissions.test.ts) |
| Contracts | Strict input, NUL and lossy text rejected, Unicode round-trip, saved schemas match discovery. [contracts](../tests/contracts.test.ts) |
| Real protocol | SDK client over stdio: discovery, roles, retry, final balance, startup refusal without stdout output. [mcp](../tests/mcp.test.ts) |

## Three AI-assisted examples

| Stage | Context given | AI change | How it was checked |
|---|---|---|---|
| Specification | "lets start working on it", then "lets do it nodejs!" | Saved requirements and acceptance criteria before code. Switched tooling to Node and recorded the change as a revision. | The $300 example in the assignment matches the executable accounting and state assertions. The initial spec stays separate from revisions. |
| Coding | "Derive balances from requests to avoid duplicate mutable counters." | One shared summary query, plus atomic decision and payment transactions. | Race tests on independent connections, exact exhaustion with one-cent refusal, full state matrix. |
| Debugging | TS2339 and `Cannot find module` build failures | Fixed types and compiled entry-point paths. A later review reproduced a malformed-text retry failure and added shared validation. | Build, real MCP demo, Unicode round-trip and retry tests, unchanged state after failure, next valid operation succeeds. |

Corrections made during the work: dependency advisories were fixed by pinning versions, and contradictory wording in the revisions was corrected. Checks ran again after the fixes. These are recorded corrections, not staged mistakes.

## Time record

| Period | Time | Basis |
|---|---|---|
| Original implementation, 25 November | 18:11:36 to 18:20:43 IST, 9 min 8 s | Measured |
| Initial reading | About 2 min | Estimated |
| Original session, start to final review at 18:34:46 IST | About 26 min, including chat pauses | Bounded by timestamps |
| Recheck and documentation, 28 November | Not measured | Separate from the original session |

Exact total active time is not available. Follow-up review on 25 November was not timed on its own. The 28 November work added no runtime features.

## Limits and next steps

| Area | Limit | Next step |
|---|---|---|
| Identity | Filesystem and launcher are trusted. Fixtures are not authentication. | OAuth and membership lookup for HTTP hosting, as designed in the [initial specification](spec-initial.md#production-security-and-open-questions). |
| Storage | `node:sqlite` is experimental and synchronous. Lock wait is 5 seconds. | Migrations, audit log, backup and recovery. |
| Scale | No pagination. No performance testing. | Paginate list tools. Load test. |
| Failure | Only macOS tested. Disk full, kill and power loss not tested. MCP cancellation cannot interrupt a synchronous transaction. | Fault tests. Lost responses already recover by same-key retry. |
| Scope | No real payments. Not deployed. | Business questions are listed in the initial specification. |
