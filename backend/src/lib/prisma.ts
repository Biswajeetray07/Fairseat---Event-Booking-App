import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  max: env.DATABASE_POOL_SIZE,
  // The default is to wait forever. Neon pauses an unused database, and waking it takes a moment.
  connectionTimeoutMillis: 10_000,
});

export const prisma = new PrismaClient({ adapter });

export default prisma;
