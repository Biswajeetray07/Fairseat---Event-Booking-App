import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../../config/env.js";
import { PubSubService } from "./pubsub.service.js";

// Every PubSubService here stands for one API server. They share a real Redis, started with
// "npm run services:up".

const servers: PubSubService[] = [];

function startServer(url = env.REDIS_URL) {
  const server = new PubSubService(url);
  servers.push(server);
  return server;
}

/** Subscribes and waits until Redis has confirmed it. */
async function listen(server: PubSubService, channel: string) {
  const [onMessage, onConnected] = [vi.fn(), vi.fn()];
  server.subscribe(channel, { onMessage, onConnected });
  await vi.waitFor(
    () =>
      expect(
        onConnected,
        'Redis is not running. Start it with "npm run services:up".',
      ).toHaveBeenCalled(),
    { timeout: 5000 },
  );
  return { onMessage, onConnected };
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

describe("messages between servers", () => {
  it("reach every other server, but not the one that sent them", async () => {
    const channel = `test-${randomUUID()}`;
    const [first, second, third] = [startServer(), startServer(), startServer()];
    const [own, ...others] = await Promise.all(
      [first, second, third].map((server) => listen(server, channel)),
    );

    await first.publish(channel, { seats: [1, 2] });

    for (const { onMessage } of others) {
      await vi.waitFor(() => expect(onMessage).toHaveBeenCalledWith({ seats: [1, 2] }));
    }
    // The second server's message arrives later, so our own would already be here
    await second.publish(channel, "from the second server");
    await vi.waitFor(() => expect(own.onMessage).toHaveBeenCalled());
    expect(own.onMessage.mock.calls).toEqual([["from the second server"]]);
  });

  it("only go to servers that listen to the same channel", async () => {
    const [channel, otherChannel] = [`test-${randomUUID()}`, `test-${randomUUID()}`];
    const [sender, receiver] = [startServer(), startServer()];
    const wanted = await listen(receiver, channel);
    const unwanted = await listen(receiver, otherChannel);

    await sender.publish(channel, "hello");

    await vi.waitFor(() => expect(wanted.onMessage).toHaveBeenCalledWith("hello"));
    expect(unwanted.onMessage).not.toHaveBeenCalled();
  });

  it("arrive again after a lost connection, and the server is told to catch up", async () => {
    const channel = `test-${randomUUID()}`;
    const [sender, receiver] = [startServer(), startServer()];
    const { onMessage, onConnected } = await listen(receiver, channel);

    // Cuts off everyone who listens, also a running development server. They all reconnect.
    const admin = new Redis(env.REDIS_URL!);
    await admin.call("CLIENT", "KILL", "TYPE", "pubsub");
    admin.disconnect();

    await vi.waitFor(() => expect(onConnected).toHaveBeenCalledTimes(2), { timeout: 5000 });
    await sender.publish(channel, "after");
    await vi.waitFor(() => expect(onMessage).toHaveBeenCalledWith("after"));
  });

  it("do no harm when they cannot be read", async () => {
    const channel = `test-${randomUUID()}`;
    const [sender, receiver] = [startServer(), startServer()];
    const { onMessage } = await listen(receiver, channel);

    const admin = new Redis(env.REDIS_URL!);
    await admin.publish(channel, "{ not json");
    admin.disconnect();

    await sender.publish(channel, "still works");
    await vi.waitFor(() => expect(onMessage.mock.calls).toEqual([["still works"]]));
  });

  it("are not sent when Redis is not set up", async () => {
    const alone = new PubSubService(undefined);

    expect(alone.isEnabled).toBe(false);
    await expect(alone.publish("channel", "hello")).resolves.toBeUndefined();
    alone.close();
  });
});
