# Current specification revisions

Read preserved spec-initial.md with these revisions and tool-schemas.json.

- Before coding, the user selected Node.js: TypeScript/Zod/Node 24 SQLite replace Python/Pydantic; business rules unchanged.
- Invalid inputs/unknown tools return `isError:true` text. Domain/storage errors also include the structured failure envelope.
- Audit findings required pinned SDK 1.32.2, Zod 4.6.7 and fixed transitive dependencies.
- Transaction failures roll back, but responses can be lost after commit. STORAGE_ERROR therefore requests same-key retry without claiming rollback.
- Review reproduced lossy SQLite NUL/surrogate conversion and resulting retry failures. IDs/keys/purpose now reject NUL/unpaired surrogates; valid Unicode round-trips. Purpose is trimmed before persistence/comparison. Generated IDs, fixture strings, enums and timestamps are safe. Regression tests cover invalid text, unchanged state, the next valid operation, Unicode retries and discovery/schema agreement.
