-- AlterEnum
ALTER TYPE "EmailKind" ADD VALUE 'PASSWORD_CHANGED';

-- Reset codes only work for 10 minutes, and the ones from before have no token. Whoever is waiting
-- for one asks for a new code.
DELETE FROM "password_resets";

-- AlterTable
ALTER TABLE "password_resets" ADD COLUMN     "tokenHash" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "pending_registrations" ADD COLUMN     "emailsSent" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "lostAt" TIMESTAMPTZ(3),
ADD COLUMN     "replacesId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "password_resets_tokenHash_key" ON "password_resets"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_replacesId_key" ON "sessions"("replacesId");
