## Decisions

- Define repository methods around task creation and station removal. The Prisma implementation applies PostgreSQL row locks and requires an active transaction for these methods.
- Enforce idempotency with a Prisma unique index on warehouse, creator and key. After each conflicting insert, read the winner before deciding to replay, return a conflict or retry. Stop after three insert attempts.
- Dispatch station reference commands and queries within the active map transaction. Keep event publication after commit so transaction rollback suppresses notifications.

## Queue order (SWARMHOUSE-69)

- Backfill positions per warehouse from the previous descending creation time and ID order. A unique constraint on warehouse and position checks swaps at the end of the UPDATE statement.
- Serialize appends, removals and permutations with the same transaction-scoped warehouse advisory lock. Acquire any required map lock first. Read the affected rows after acquiring the queue lock.
- Keep position gaps on deletion. The next append uses the maximum remaining position plus one. Clients display ordinal numbers from the page offset and row index.
- PUT /api/warehouses/:id/tasks/order accepts taskIds and an optional offset. Omission retains full-queue membership checks. An explicit offset, including zero, selects a contiguous window as long as taskIds. This distinction prevents a stale full request from silently becoming a page update.
- Assign the window's sorted occupied positions to the submitted IDs in one statement. The response includes the affected items and warehouse-wide total. A changed window emits task.reordered with corresponding IDs and positions after commit.
- Concurrent writes with the same membership are serialized. The last committed permutation wins. A membership mismatch in the requested window returns 409. Changes outside that window do not invalidate it.
