import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { KEY_LOCK_MS } from "./payments.constants.js";

export interface KeyedRequest {
  userId: string;
  key: string;
  /** What is being asked for, such as "pay-booking:<id>". */
  request: string;
}

type ClaimResult =
  /** This request may do the work. */
  | { status: "CLAIMED" }
  /** The work was done before. This was the answer. */
  | { status: "COMPLETED"; response: Prisma.JsonValue }
  /** Another request with this key is still running. */
  | { status: "IN_PROGRESS" }
  /** The key was already used to ask for something else. */
  | { status: "KEY_REUSED" };

/** Makes sure that sending the same request many times does the work once. */
export class IdempotencyRepository {
  async claim(
    tx: Prisma.TransactionClient,
    { userId, key, request }: KeyedRequest,
    now: Date,
  ): Promise<ClaimResult> {
    const lockedUntil = new Date(now.getTime() + KEY_LOCK_MS);

    // If two requests insert the same key, PostgreSQL makes the second wait for the first
    const created = await tx.idempotencyKey.createMany({
      data: [{ userId, key, request, lockedUntil }],
      skipDuplicates: true,
    });
    if (created.count === 1) return { status: "CLAIMED" };

    // The first request may have stopped halfway, for example because the server crashed
    const takenOver = await tx.idempotencyKey.updateMany({
      where: { userId, key, request, status: "IN_PROGRESS", lockedUntil: { lte: now } },
      data: { lockedUntil },
    });
    if (takenOver.count === 1) return { status: "CLAIMED" };

    const existing = await tx.idempotencyKey.findUnique({
      where: { userId_key: { userId, key } },
    });
    if (!existing) return { status: "IN_PROGRESS" };
    if (existing.request !== request) return { status: "KEY_REUSED" };
    if (existing.status === "IN_PROGRESS") return { status: "IN_PROGRESS" };
    return { status: "COMPLETED", response: existing.response };
  }

  async complete(
    tx: Prisma.TransactionClient,
    { userId, key }: KeyedRequest,
    response: Prisma.InputJsonObject,
  ): Promise<void> {
    await tx.idempotencyKey.updateMany({
      where: { userId, key },
      data: { status: "COMPLETED", response },
    });
  }

  /** Lets the same key be used again right away after a failure. */
  async release({ userId, key }: KeyedRequest): Promise<void> {
    await prisma.idempotencyKey.deleteMany({ where: { userId, key, status: "IN_PROGRESS" } });
  }

  async deleteCreatedBefore(cutoff: Date): Promise<number> {
    const { count } = await prisma.idempotencyKey.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    return count;
  }
}

export const idempotencyRepository = new IdempotencyRepository();
