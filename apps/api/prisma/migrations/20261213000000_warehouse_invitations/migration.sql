-- CreateTable
CREATE TABLE "warehouse_invitations" (
    "id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "WarehouseRole" NOT NULL,
    "invited_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "warehouse_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_invitations_warehouse_id_email_key" ON "warehouse_invitations"("warehouse_id", "email");

-- AddForeignKey
ALTER TABLE "warehouse_invitations" ADD CONSTRAINT "warehouse_invitations_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_invitations" ADD CONSTRAINT "warehouse_invitations_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
