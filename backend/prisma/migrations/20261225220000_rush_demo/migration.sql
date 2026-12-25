-- AlterTable
ALTER TABLE "events" ADD COLUMN     "isDemo" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "demo_runs" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "runId" TEXT NOT NULL,
    "eventId" TEXT,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "finishedAt" TIMESTAMPTZ(3),
    "stats" JSONB NOT NULL,

    CONSTRAINT "demo_runs_pkey" PRIMARY KEY ("id")
);
