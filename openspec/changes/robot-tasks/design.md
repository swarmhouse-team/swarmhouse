## Decisions

- Define repository methods around task creation and station removal. The Prisma implementation applies PostgreSQL row locks and requires an active transaction for these methods.
- Enforce idempotency with a Prisma unique index on warehouse, creator and key. After each conflicting insert, read the winner before deciding to replay, return a conflict or retry. Stop after three insert attempts.
- Dispatch station reference commands and queries within the active map transaction. Keep event publication after commit so transaction rollback suppresses notifications.
