import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";

export interface Health {
  status: "ok" | "degraded";
  database: "up" | "down";
}

export async function getHealth(): Promise<Health> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { status: "ok", database: "up" };
  } catch (err) {
    logger.warn({ err }, "Database health check failed");
    return { status: "degraded", database: "down" };
  }
}
