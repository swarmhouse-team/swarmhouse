-- Scope idempotency to the warehouse and the owner who created the task.
BEGIN;
CREATE UNIQUE INDEX "tasks_warehouse_id_created_by_idempotency_key_key"
    ON "tasks"("warehouse_id", "created_by", "idempotency_key");
DROP INDEX "tasks_warehouse_id_idempotency_key_key";
COMMIT;
