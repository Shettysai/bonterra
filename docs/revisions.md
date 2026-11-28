# Current revisions to the specification

The [initial specification](spec-initial.md) is a historical record. It stays exactly as saved before code on 25 November 2026. This page records significant changes. Where the two differ, this page and the [tool schemas](tool-schemas.json) describe current behavior.

| # | Date | Change | Reason | Current contract |
|---|---|---|---|---|
| V1 | 25 Nov, before code | Python and Pydantic replaced by TypeScript, Zod and Node 24 `node:sqlite` | The user chose Node.js before coding started. | Same requirements and acceptance criteria. Mentions of Pydantic in the initial spec refer to the old plan. |
| V2 | Original review | Malformed input and unknown tools return `isError: true` text | Matches the MCP validation boundary as built. | Domain and storage failures still return the structured `{ok, data, error}` envelope. |
| V3 | Original review | Pinned SDK 1.32.2, Zod 4.6.7 and all transitive dependencies | Audit findings, and reproducible installs. | `package-lock.json` is the source of truth. |
| V4 | Original review | `STORAGE_ERROR` means "result unknown, retry" | A transaction can commit and the response can still be lost. | Failed transactions still roll back. Only the response is uncertain. Retry with the same arguments and operation key. |
| V5 | Original review | NUL characters and unpaired surrogates rejected in IDs, keys and purpose | SQLite converted them lossily, which broke immutable payload comparison and retries. | Valid Unicode round-trips. Purpose is trimmed. Tests check unchanged state and the next valid operation. |
| V6 | 28 Nov | Submission documents rewritten with two SVG diagrams | Faster review against the original assignment. | Documents only. No runtime, test or dependency change. |
