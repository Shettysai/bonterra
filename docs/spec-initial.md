# Emergency assistance specification

Saved before implementation on 25 November 2026. This is the initial specification; significant changes will be recorded in revisions.md.

## Requirements and business behavior

R1 Identity and ownership: a server process requires ASSISTANCE_IDENTITY, resolved against seeded staff in its local database. Missing/unknown identities fail startup. Every read/write is scoped to that identity's nonprofit. Foreign and absent record IDs return the same NOT_FOUND error. Tool text and arguments never set caller identity or role.

R2 Read: case_worker, program_manager and finance can list participants/funds, list/filter requests, retrieve one request and retrieve a fund summary within their nonprofit.

R3 Create: only case_worker may submit an immutable request referencing an existing same-nonprofit participant and fund, with nonblank purpose (1–500 characters), positive integer USD cents (maximum 100,000,000), and a client-generated operation key (1–100 characters). Initial state is Pending; creation does not reserve funding. Reject booleans, floats, strings for integer amounts and extra arguments. Same nonprofit + creator + operation key and same normalized payload returns the original request; changed payload yields CONFLICT. This makes uncertain create responses safe to retry.

R4 Decision: only program_manager may approve or reject Pending requests. Approval checks available funding and atomically transitions to Approved; insufficient funding returns INSUFFICIENT_FUNDS and leaves Pending unchanged. Rejection transitions to Rejected with no financial effect. Repeating the same decision is an idempotent success, including approve after payment; an incompatible decision/state yields INVALID_STATE. Requests cannot be edited.

R5 Payment: only finance may pay an Approved request, always its full amount, with one persistent payment per request. Approved becomes Paid atomically. Retrying payment returns the original payment, including its ID and timestamp; Pending/Rejected yields INVALID_STATE. No actual payment provider.

R6 Accounting and concurrency: for each fund, committed = sum Approved request cents; paid = sum Paid request cents; available = allocation − committed − paid. All values are integers, currency USD. Allocation is immutable. SQLite BEGIN IMMEDIATE serializes competing financial writers; re-read state and balance inside transaction. Derive balances from requests to avoid duplicate mutable counters. Unique payment/request and operation-key constraints provide additional protection. Validation, authorization, wrong state, insufficient funds and transaction errors roll back; later valid actions must still succeed. SQLite foreign keys, ownership-aware relations and checks enforce data integrity.

R7 Operations: local stdio MCP only, official compatible SDK, structured output and discoverable input/output schemas. Logs use stderr, never stdout. Separate explicit reset/seed command creates two nonprofits, each with participants, funds and all three role fixtures. Normal startup never seeds or resets. Persistent SQLite path is configurable. No UI, network hosting, OAuth implementation, real payments, partial payments, cancellation, refunds, editing, intake, resources or prompts.

## Model and interface

Entities: nonprofit(id,name); staff(id,nonprofit_id,role); participant(id,nonprofit_id,name); fund(id,nonprofit_id,name,allocation_cents,currency); request(id,nonprofit_id,participant_id,fund_id,creator_id,purpose,amount_cents,state,operation_key,created_at); payment(id,request_id unique,recorded_by,paid_at). IDs are opaque strings; composite foreign keys enforce same ownership. Timestamps are UTC. Request states: Pending → Approved or Rejected; Approved → Paid; no other transitions. Staff are trusted local fixtures, not tool-selectable.

Tools: list_participants(), list_funds(), create_request(participant_id,fund_id,purpose,amount_cents,operation_key), decide_request(request_id,decision: approve|reject), record_payment(request_id), get_request(request_id), list_requests(state?: Pending|Approved|Rejected|Paid), funding_summary(fund_id). Descriptions state permissions and effects. Output envelope: {ok:boolean,data:typed object|null,error:{code,message}|null}. Inputs/outputs use strict Pydantic models; full machine schemas are exposed by tools/list and exported to docs/tool-schemas.json. Request output includes all immutable fields and state; payment output includes request and payment; fund outputs expose allocation, committed, paid, available and USD. All tools return tenant-scoped records only. Domain failures use the envelope; malformed MCP input is a protocol tool validation error. Error codes: FORBIDDEN, NOT_FOUND, CONFLICT, INVALID_STATE, INSUFFICIENT_FUNDS, STORAGE_ERROR. Do not expose SQL or other tenants' data in errors.

## Acceptance criteria and verification gates

A1 (R3–R6): $10,000 allocation; submit $300 → available $10,000; approve → committed $300, available $9,700; pay → paid $300, committed $0, available $9,700. Repeat decisions/payments cannot change totals. Repeated create returns same ID; changed payload conflicts.
A2 (R4,R6): against $10,000, competing $6,000 approvals yield exactly one success and one insufficient-funds result; loser remains Pending; available $4,000. Verify with distinct database connections running concurrently.
A3 (R1,R2,R7): every read tool excludes nonprofit B for nonprofit A; foreign and absent IDs indistinguishable. Missing/unknown identities fail; startup preserves data. Fixture text impersonation grants no permissions.
A4 (R1,R3–R6): test wrong roles for every write, invalid amounts/IDs/purpose/extra fields, cross-tenant references, rejection, invalid transitions, retries after payment, persistence across reconnects, and successful next operations after failed writes.
A5 (R7): SDK stdio end-to-end test discovers schemas and invokes tools with fixture roles; reproducible demo creates, approves, pays and reads final balance. Record actual test results and limitations.

## Ordered implementation plan

1. Save this specification (gate: file exists before server code). 2. Implement schema/explicit reset and fixture resolution (depends on 1; verify tenant constraints and reset/start separation). 3. Implement transactional domain operations (depends on 2; verify A1–A4). 4. Add typed MCP tools and stdio startup (depends on 3; verify discoverability, validation and A5). 5. Run tests/demo, review every producer/consumer of state and money, document traceability, exact commands, AI evidence and actual time (depends on all previous gates). No delegation is planned. If delegating to an AI agent, assign one requirement-bounded task with explicit interfaces and acceptance checks, require evidence/diffs, review tenant and transaction branches independently, and run the full integration suite before acceptance.

## Production security and open questions

An HTTP deployment would use MCP OAuth resource metadata and an existing authorization provider. Validate access-token signature against trusted rotating JWKS, algorithm allowlist, issuer, resource audience, expiry/not-before and required scopes. Resolve the verified subject to active server-side nonprofit memberships and roles; never trust tenant/role fields in prompts or arbitrary token claims. Explicitly select among authorized memberships, authorize every operation, audit decisions, protect transport, and follow MCP origin/session protections. OAuth and hosting are outside this implementation.

Assumptions to clarify: USD only; one nonprofit and role per fixture; no separation-of-duties beyond roles; integer cent API; repeat same decisions succeed; no rejection reason required; no fund top-ups or participant intake; no real personal data; returned fixture records are visible to all roles within their nonprofit. Clarify retention/auditing, membership changes, fund eligibility and operational limits before production. Local database/launcher configuration is trusted infrastructure; possession of filesystem access is outside tenant isolation guarantees.
