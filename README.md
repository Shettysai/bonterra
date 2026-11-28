# Community Bridge emergency assistance

![Architecture: an MCP client sends untrusted arguments over stdio to a local MCP server. A trusted launcher sets the caller identity. The domain service checks role and nonprofit, then writes to SQLite inside BEGIN IMMEDIATE transactions. Only an explicit reset command replaces data.](docs/assets/architecture.svg)

A local stdio MCP server for nonprofit emergency assistance funding. A case worker creates a request. A program manager approves or rejects it. Finance records one simulated full payment. All money is integer USD cents.

Recheck on 28 November 2026: 29/29 tests passed with none skipped, the format check passed, `npm audit` found 0 vulnerabilities, and the real stdio demo ended with $9,700 available. [Evidence and limits](docs/evidence.md)

## Reviewer path

| Step | Read | What it shows |
|---|---|---|
| 1 | [Initial specification](docs/spec-initial.md) | Historical. Saved before code on 25 November. Requirements R1 to R7, money rules, plan, OAuth design, open questions. |
| 2 | [Current revisions](docs/revisions.md) | Changes since step 1. Read with step 1 for current behavior. |
| 3 | [Lifecycle and money](#lifecycle-and-money) | States, roles and exact balances. |
| 4 | [Requirements, code and tests](#requirements-code-and-tests) | Each requirement linked to its code and tests. |
| 5 | [Evidence](docs/evidence.md) | Results, AI examples, corrections, time and limits. |

## Trust boundary

- The launcher sets `ASSISTANCE_IDENTITY`. The server resolves it against stored staff. A missing or unknown identity stops startup.
- Tool arguments and stored text never set identity, role or nonprofit.
- All record access is scoped to the caller's nonprofit. Composite foreign keys enforce ownership. Foreign and absent IDs both return `NOT_FOUND`.
- Startup never seeds or resets. A missing database stops startup.
- Stdout carries MCP messages only. Logs go to stderr.

## Lifecycle and money

![Lifecycle: Pending goes to Approved when a program manager approves, or to Rejected with no funding change. Approved goes to Paid when finance records payment. For a $300 request on a $10,000 fund, available is $10,000 after create, $9,700 after approve, and stays $9,700 after payment and payment retry.](docs/assets/funding-lifecycle.svg)

Balances come from request states. No stored counter can drift.

- Committed is the sum of Approved requests. Paid is the sum of Paid requests.
- Approval reserves the full amount. Payment moves it from committed to paid, so available does not drop twice.
- Each write runs in `BEGIN IMMEDIATE` and re-reads state and balance inside the transaction.
- Two concurrent $6,000 approvals against $10,000 give one approval and one `INSUFFICIENT_FUNDS`. Available ends at $4,000. [Race tests](tests/concurrency.test.ts)
- For the same creator and nonprofit, the same operation key and normalized payload returns the original request in its current state. A changed payload returns `CONFLICT`.

## Run locally

```sh
nvm use                                   # Node 24.14.1 from .nvmrc
npm ci                                    # pinned package-lock.json
npm test                                  # builds, then runs all tests
npm run format:check
npm audit --audit-level=low
npm run reset -- --db ./assistance.sqlite3   # replaces all data in this file
npm run demo  -- --db ./assistance.sqlite3
```

The demo starts one server per identity: `bridge-cw` creates $300, `bridge-pm` approves, `bridge-fin` pays and reads the summary. Expected final cents: `committed_cents: 0`, `paid_cents: 30000`, `available_cents: 970000`. Each run adds a new request, so reset before a repeat. Stop running servers before reset.

### Synthetic fixtures

| Role | Community Bridge | Harbor Help | Write tool |
|---|---|---|---|
| Case worker | `bridge-cw` | `harbor-cw` | `create_request` |
| Program manager | `bridge-pm` | `harbor-pm` | `decide_request` |
| Finance | `bridge-fin` | `harbor-fin` | `record_payment` |

Every role can call the five read tools: `list_participants`, `list_funds`, `get_request`, `list_requests`, `funding_summary`. Reads return only the caller's nonprofit. Each nonprofit has participants `<id>-p1` and `<id>-p2`, a $10,000 `<id>-general` fund and a $500 `<id>-transport` fund.

### Connect an MCP client

Run `npm test` or `npm run build` first, then reset a database. Use absolute paths. Find the Node path with `command -v node`.

```json
{
  "mcpServers": {
    "community-bridge-case-worker": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/bonterra/dist/src/server.js"],
      "env": {
        "ASSISTANCE_DB": "/absolute/path/bonterra/assistance.sqlite3",
        "ASSISTANCE_IDENTITY": "bridge-cw"
      }
    }
  }
}
```

One entry is one identity. Add separate entries for `bridge-pm` and `bridge-fin` only when you want that client to hold those roles. Point the client only at a synthetic database. Do not expose the reset command to the client.

### Results and errors

Success: `{ok: true, data, error: null}` in `structuredContent`. Domain and storage failures set `isError: true` and return `{ok: false, data: null, error: {code, message}}`. Codes: `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INVALID_STATE`, `INSUFFICIENT_FUNDS`, `STORAGE_ERROR`. Malformed input and unknown tools return `isError: true` text. After `STORAGE_ERROR`, the write can already be committed: retry with the same arguments and operation key.

Full input and output schemas: [docs/tool-schemas.json](docs/tool-schemas.json). Regenerate with `npm run schemas`.

## Requirements, code and tests

| ID | Requirement | Code | Tests |
|---|---|---|---|
| R1 | Identity and nonprofit boundary | [service](src/service.ts), [ownership keys](src/db.ts) | [permissions](tests/permissions.test.ts), [stdio startup](tests/mcp.test.ts) |
| R2 | Nonprofit-scoped reads | [service](src/service.ts) | [permissions](tests/permissions.test.ts), [stdio lifecycle](tests/mcp.test.ts) |
| R3 | Immutable, validated create | [models](src/models.ts), [service](src/service.ts) | [service](tests/service.test.ts), [contracts](tests/contracts.test.ts), [races](tests/concurrency.test.ts) |
| R4 | Approve or reject | [service](src/service.ts) | [state matrix](tests/transitions.test.ts), [races](tests/concurrency.test.ts) |
| R5 | One full payment | [service](src/service.ts), [unique payment](src/db.ts) | [state matrix](tests/transitions.test.ts), [races](tests/concurrency.test.ts) |
| R6 | Exact, atomic money | [service](src/service.ts) | [injected rollback](tests/service.test.ts), [exhaustion](tests/contracts.test.ts), [races](tests/concurrency.test.ts) |
| R7 | MCP over stdio, explicit reset | [server](src/server.ts), [tools](src/tools.ts), [reset](src/reset.ts), [client](src/client.ts) | [real stdio](tests/mcp.test.ts), [reset](tests/reset.test.ts), [schema drift](tests/contracts.test.ts) |

## Scope

This is a local exercise with synthetic data and simulated full payments in USD. It is not production ready. Out of scope: HTTP hosting and OAuth, frontend, real payments, edits, partial payments, cancellation, refunds, intake, resources, prompts and LLM calls. See the [production OAuth design](docs/spec-initial.md#production-security-and-open-questions) and [limits and next steps](docs/evidence.md#limits-and-next-steps).
