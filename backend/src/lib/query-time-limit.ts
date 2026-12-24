import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./prisma.js";

/** PostgreSQL's code for a query that was stopped before it finished. */
const QUERY_STOPPED = "57014";

export class QueryTooSlowError extends Error {}

/**
 * Lets PostgreSQL stop each query inside that runs longer than the limit, so one bad request
 * cannot keep the database busy. The transaction is there because "SET LOCAL" ends with it.
 * Otherwise the limit would stay on a connection that other requests use later.
 */
export async function withQueryTimeLimit<T>(
  limitMs: number,
  runQueries: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(limitMs)}, true)`;
        return runQueries(tx);
      },
      // How long to wait for a free connection, and for everything together
      { maxWait: 10_000, timeout: 10_000 },
    );
  } catch (error) {
    // Prisma has no code of its own for this. It puts PostgreSQL's code in the message.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.message.includes(`\`${QUERY_STOPPED}\``)
    ) {
      throw new QueryTooSlowError("The query was stopped at its time limit", { cause: error });
    }
    throw error;
  }
}
