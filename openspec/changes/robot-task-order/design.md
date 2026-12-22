## Queue order (SWARMHOUSE-69)

- Backfill positions per warehouse from the previous descending creation time and ID order. A unique constraint on warehouse and position checks swaps at the end of the UPDATE statement.
- Serialize appends, removals and permutations with the same transaction-scoped warehouse advisory lock. Acquire any required map lock first. Read the affected rows after acquiring the queue lock.
- Keep position gaps on deletion. The next append uses the maximum remaining position plus one. Clients display ordinal numbers from the page offset and row index.
- PUT /api/warehouses/:id/tasks/order accepts taskIds and an optional offset. Omission retains full-queue membership checks. An explicit offset, including zero, selects a contiguous window as long as taskIds. This distinction prevents a stale full request from silently becoming a page update.
- Assign the window's sorted occupied positions to the submitted IDs in one statement. The response includes the affected items and warehouse-wide total. A changed window emits task.reordered with corresponding IDs and positions after commit.
- Concurrent writes with the same membership are serialized. The last committed permutation wins. A membership mismatch in the requested window returns 409. Changes outside that window do not invalidate it.
