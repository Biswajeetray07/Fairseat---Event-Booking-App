import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { connectRedis } from "../../lib/redis.js";

// Passes messages between the API servers. Redis hands each one to the servers that are
// connected at that moment and keeps nothing, so a server that was away has to catch up from
// the database. Never use it for something that must not get lost.

interface Subscription {
  /** Gets the messages of the other servers, never our own. */
  onMessage: (message: unknown) => void;
  /** Runs on every new connection. Messages sent before it are gone, so catch up here. */
  onConnected: () => void;
}

interface Envelope {
  from: string;
  message: unknown;
}

export class PubSubService {
  private readonly serverId = randomUUID();
  // Two connections, because one that listens should not do anything else
  private readonly publisher: Redis | null;
  private readonly subscriber: Redis | null;
  private readonly subscriptions = new Map<string, Subscription>();

  /** Without an address there is only this server, and nothing is sent. */
  constructor(url: string | undefined) {
    this.publisher = url ? connectRedis(url, "sending messages") : null;
    // We subscribe again ourselves, to know when it is done
    this.subscriber = url
      ? connectRedis(url, "receiving messages", { autoResubscribe: false })
      : null;

    this.subscriber?.on("ready", () => {
      for (const channel of this.subscriptions.keys()) void this.listen(channel);
    });
    this.subscriber?.on("message", (channel, text) => this.receive(channel, text));
  }

  get isEnabled(): boolean {
    return this.publisher !== null;
  }

  subscribe(channel: string, subscription: Subscription): void {
    this.subscriptions.set(channel, subscription);
    if (this.subscriber?.status === "ready") void this.listen(channel);
  }

  /** If the connection is lost, this waits about a minute for it to come back, then fails. */
  async publish(channel: string, message: unknown): Promise<void> {
    const envelope: Envelope = { from: this.serverId, message };
    await this.publisher?.publish(channel, JSON.stringify(envelope));
  }

  close(): void {
    this.publisher?.disconnect();
    this.subscriber?.disconnect();
  }

  private async listen(channel: string): Promise<void> {
    try {
      await this.subscriber?.subscribe(channel);
    } catch {
      // The connection is gone again. The next one starts over.
      return;
    }
    this.subscriptions.get(channel)?.onConnected();
  }

  private receive(channel: string, text: string): void {
    try {
      const { from, message } = JSON.parse(text) as Envelope;
      if (from !== this.serverId) this.subscriptions.get(channel)?.onMessage(message);
    } catch (err) {
      logger.error({ err, channel }, "Could not handle a message from another server");
    }
  }
}

export const pubSub = new PubSubService(env.REDIS_URL);
