BEGIN;
ALTER TABLE tasks ADD COLUMN position integer;

WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY warehouse_id ORDER BY created_at DESC, id DESC) - 1 AS pos
  FROM tasks
)
UPDATE tasks SET position = ranked.pos FROM ranked WHERE tasks.id = ranked.id;

ALTER TABLE tasks ALTER COLUMN position SET NOT NULL;
-- Check uniqueness at statement end so a single UPDATE can swap two positions.
ALTER TABLE tasks ADD CONSTRAINT tasks_warehouse_id_position_key
  UNIQUE (warehouse_id, position) DEFERRABLE INITIALLY IMMEDIATE;
DROP INDEX tasks_warehouse_id_created_at_id_idx;
COMMIT;
