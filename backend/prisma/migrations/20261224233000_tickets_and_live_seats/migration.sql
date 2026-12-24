-- AlterTable
ALTER TABLE "seats" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "qrVersion" INTEGER NOT NULL DEFAULT 1;
