-- Keep the creation date unknown for existing accounts.
ALTER TABLE "User" ADD COLUMN "created_at" TIMESTAMPTZ(3);
ALTER TABLE "User" ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;
