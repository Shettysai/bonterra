# Community Bridge emergency assistance

Node.js/TypeScript stdio MCP server with persistent SQLite. Current specification: [initial specification](docs/spec-initial.md) plus [revisions](docs/revisions.md). [Tool schemas](docs/tool-schemas.json) define complete contracts.

## Setup and demonstration

Use Node **24.14.1** (`nvm use`). Dependencies are pinned in package.json/package-lock.json.

```sh
npm ci
npm run build
npm test
npm run reset -- --db ./assistance.sqlite3
npm run demo -- --db ./assistance.sqlite3
```

Reset replaces exercise data: stop servers first. Startup never resets/seeds. Each demo run creates another $300 request; reset separately for repeatable starting balances. Fresh demo result: **970000 available, 30000 paid, 0 committed USD cents**.

Fixture identities: `bridge-cw/pm/fin` and `harbor-cw/pm/fin` (expand each suffix), respectively case_worker/program_manager/finance. Each nonprofit has `<prefix>-p1/p2` participants and `<prefix>-general` ($10,000)/`<prefix>-transport` ($500) funds.

Configure an MCP client to execute Node with absolute server/database paths and a trusted fixture identity:

```sh
ASSISTANCE_DB="$PWD/assistance.sqlite3" ASSISTANCE_IDENTITY=bridge-cw node dist/src/server.js
```

Stdout is MCP only; logs/SQLite warnings use stderr. Inputs use integer cents. Success: `{ok:true,data,error:null}`. Domain failures: `isError:true` with `{ok:false,data:null,error:{code,message}}`. Invalid input/unknown tools: `isError:true` text. `npm run schemas` exports contracts; `npm run format:check` checks formatting.

## Requirement traceability

Paths below are under src/ and tests/ respectively.

| Requirement | Implementation | Tests |
|---|---|---|
| R1 identity/tenant | service.ts constructor/require/owned; db.ts ownership FKs | permissions.test.ts; mcp.test.ts |
| R2 reads | service.ts list/get/fundingSummary | permissions.test.ts; mcp.test.ts |
| R3 creation/validation | models.ts; service.ts createRequest | service.test.ts; contracts.test.ts; concurrency.test.ts |
| R4 decisions | service.ts decideRequest | transitions.test.ts; concurrency.test.ts |
| R5 payments | service.ts recordPayment; db.ts payment uniqueness | transitions.test.ts; concurrency.test.ts |
| R6 atomic money | service.ts transaction/fundQuery | service.test.ts rollback; concurrency.test.ts; contracts.test.ts exhaustion |
| R7 MCP/operations | server/tools/reset/client/demo.ts | mcp.test.ts; reset.test.ts; contracts.test.ts schema drift |

Acceptance mapping: A1 → service accounting; A2 → concurrent approvals; A3 → permissions/MCP; A4 → service/transitions/contracts; A5 → MCP/demo. [Evidence, time and limitations](docs/evidence.md).
