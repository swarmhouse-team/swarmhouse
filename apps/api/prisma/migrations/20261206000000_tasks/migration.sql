-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "from_station_id" UUID NOT NULL,
    "to_station_id" UUID NOT NULL,
    "from_station_name" TEXT NOT NULL,
    "to_station_name" TEXT NOT NULL,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tasks_warehouse_id_created_at_id_idx" ON "tasks"("warehouse_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "tasks_warehouse_id_from_station_id_idx" ON "tasks"("warehouse_id", "from_station_id");

-- CreateIndex
CREATE INDEX "tasks_warehouse_id_to_station_id_idx" ON "tasks"("warehouse_id", "to_station_id");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_warehouse_id_idempotency_key_key" ON "tasks"("warehouse_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
