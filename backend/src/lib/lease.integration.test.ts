import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { assertTestDatabaseSafety } from "../test/assert-test-database.js";
import { Lease } from "./lease.js";
import { prisma } from "./prisma.js";

// Every Lease object stands for one API server.

const JOB = "integ-lease";
const server = () => new Lease(JOB, 30);

const deleteLease = () => prisma.lease.deleteMany({ where: { name: JOB } });

/** As if the leader had crashed long enough ago. */
async function runOut(): Promise<void> {
  const past = new Date(Date.now() - 60_000);
  await prisma.lease.update({ where: { name: JOB }, data: { expiresAt: past } });
}

beforeEach(async () => {
  assertTestDatabaseSafety();
  await deleteLease();
});
afterAll(deleteLease);

describe("choosing a leader", { timeout: 30_000 }, () => {
  it("chooses one of 10 servers that ask at once, and it stays the leader", async () => {
    const servers = Array.from({ length: 10 }, server);

    const first = await Promise.all(servers.map((one) => one.acquire()));
    const second = await Promise.all(servers.map((one) => one.acquire()));

    expect(first.filter((token) => token !== null)).toEqual([1]);
    expect(second).toEqual(first);
  });

  it("gives the next leader a higher token once the time of the old one is up", async () => {
    const [old, next] = [server(), server()];
    expect(await old.acquire()).toBe(1);
    expect(await next.acquire()).toBeNull();

    await runOut();

    expect(await next.acquire()).toBe(2);
    expect(await old.acquire()).toBeNull();
  });

  it("lets another server take over at once after a normal shutdown", async () => {
    const [old, next] = [server(), server()];
    await old.acquire();

    // Only the leader can give it up
    await next.release();
    expect(await next.acquire()).toBeNull();

    await old.release();
    expect(await next.acquire()).toBe(2);
  });
});
