-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "deviceId" TEXT;

-- Every sign in that exists now counts as a device of its own
UPDATE "sessions" SET "deviceId" = "id";

ALTER TABLE "sessions" ALTER COLUMN "deviceId" SET NOT NULL;
