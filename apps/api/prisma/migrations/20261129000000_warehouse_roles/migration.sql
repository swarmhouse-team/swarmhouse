-- noinspection SqlNoDataSourceInspectionForFile
CREATE TYPE "WarehouseRole" AS ENUM ('OWNER', 'OBSERVER');
CREATE TABLE "warehouse_members" (
  "warehouse_id" UUID NOT NULL REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "role" "WarehouseRole" NOT NULL,
  PRIMARY KEY ("warehouse_id", "user_id")
);
CREATE INDEX "warehouse_members_user_id_idx" ON "warehouse_members"("user_id");
