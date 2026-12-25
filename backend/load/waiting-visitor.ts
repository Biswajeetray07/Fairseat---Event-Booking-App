import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  WaitingRoomDTO,
  WaitingRoomProgressDTO,
} from "../src/modules/waiting-room/waiting-room.dto.js";

// One person in waiting-crowd.ts. It talks to the API the way the web app does: it keeps
// the live stream open, asks for its own status when there is news, and asks again after an error.

const MAX_TRIES = 8;
const TEMPORARY_STATUSES = new Set([502, 503, 504]);
/** In case the stream is broken. The web app waits 30 seconds, which is too slow for a test. */
const SLOW_CHECK_MS = 5_000;

interface Answer<T> {
  status: number;
  data: T;
  code?: string;
}

/** What went wrong for everyone together. */
export class Trouble {
  /** Requests that got no proper answer and were sent again. */
  requestsRepeated = 0;
  streamsReopened = 0;
  /** How often each reason came up. */
  readonly reasons = new Map<string, number>();
  /** One line for each time, to compare with the logs of the servers. */
  readonly lines: string[] = [];

  addRequest(reason: string): void {
    this.requestsRepeated += 1;
    this.add(`request: ${reason}`);
  }

  addStream(reason: string): void {
    this.streamsReopened += 1;
    this.add(`stream: ${reason}`);
  }

  private add(reason: string): void {
    this.reasons.set(reason, (this.reasons.get(reason) ?? 0) + 1);
    this.lines.push(`${new Date().toISOString()} ${reason}`);
  }
}

/** A code like ECONNRESET means that there was no answer at all, not even from Nginx. */
const describeError = (error: NodeJS.ErrnoException): string => error.code ?? error.message;

export class WaitingVisitor {
  private readonly agent = new http.Agent({ keepAlive: true });
  private progress: WaitingRoomProgressDTO | null = null;
  private wakeUp: (() => void) | null = null;
  private isGone = false;
  private stream: http.ClientRequest | null = null;

  constructor(
    private readonly eventUrl: string,
    private readonly bookingsUrl: string,
    private readonly token: string,
    private readonly trouble: Trouble,
  ) {}

  /** Real people open the event page before they join, so they are already connected. */
  async openEventPage(): Promise<void> {
    await this.send("GET", this.eventUrl);
  }

  async join(): Promise<WaitingRoomDTO> {
    return (await this.send<WaitingRoomDTO>("POST", `${this.eventUrl}/waiting-room`)).data;
  }

  /** Resolves once the first news has arrived. Then it stays open and reconnects by itself. */
  watch(): Promise<void> {
    return new Promise((resolve) => this.openStream(resolve));
  }

  /** Waits for the turn. onPlace is called once, when the place in line is known. */
  async waitForTurn(onPlace: () => void): Promise<void> {
    let hasPlace = false;
    for (;;) {
      const { data: own } = await this.send<WaitingRoomDTO>("GET", `${this.eventUrl}/waiting-room`);
      if (!hasPlace && (own.place !== null || own.status !== "WAITING")) {
        hasPlace = true;
        onPlace();
      }
      if (own.status === "INVITED") return;
      if (own.status !== "WAITING") throw new Error(`Unexpected status ${own.status}`);

      await this.waitForNews(own.place);
      // The web app spreads out the questions in the same way
      await sleep(500 + Math.random() * 2_000);
    }
  }

  async enter(): Promise<number> {
    return (await this.send("POST", `${this.eventUrl}/waiting-room/enter`)).status;
  }

  async leave(): Promise<void> {
    await this.send("DELETE", `${this.eventUrl}/waiting-room`);
  }

  hold(seatId: number): Promise<Answer<{ id: string }>> {
    return this.send("POST", `${this.eventUrl}/holds`, { seatIds: [seatId] });
  }

  async release(bookingId: string): Promise<void> {
    await this.send("DELETE", `${this.bookingsUrl}/${bookingId}`);
  }

  close(): void {
    this.isGone = true;
    this.stream?.destroy();
    this.agent.destroy();
  }

  private waitForNews(place: number | null): Promise<void> {
    const hasNews = () => {
      if (!this.progress) return false;
      const { nextPlace, lastPlace } = this.progress;
      return place === null ? lastPlace !== null : nextPlace === null || nextPlace > place;
    };
    if (hasNews()) return Promise.resolve();

    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.wakeUp = null;
        resolve();
      };
      const timer = setTimeout(finish, SLOW_CHECK_MS);
      this.wakeUp = () => {
        if (hasNews()) finish();
      };
    });
  }

  private openStream(onFirstNews?: () => void): void {
    if (this.isGone) return;
    let isDone = false;
    const reopen = (reason: string) => {
      if (isDone || this.isGone) return;
      isDone = true;
      this.trouble.addStream(reason);
      setTimeout(() => this.openStream(onFirstNews), 1_000 + Math.random() * 2_000);
    };

    const request = http.get(`${this.eventUrl}/waiting-room/stream`, { agent: this.agent });
    this.stream = request;
    request.on("error", (error) => reopen(describeError(error)));
    request.on("response", (res) => {
      res.on("error", (error) => reopen(`cut, ${describeError(error)}`));
      res.on("close", () => reopen(`ended, status ${res.statusCode}`));
      if (res.statusCode !== 200) {
        res.resume();
        return;
      }

      let unread = "";
      res.setEncoding("utf8").on("data", (text: string) => {
        unread += text;
        for (let end = unread.indexOf("\n\n"); end !== -1; end = unread.indexOf("\n\n")) {
          const data = /^event: progress\ndata: (.*)$/.exec(unread.slice(0, end))?.[1];
          unread = unread.slice(end + 2);
          if (!data) continue;

          this.progress = JSON.parse(data) as WaitingRoomProgressDTO;
          onFirstNews?.();
          onFirstNews = undefined;
          this.wakeUp?.();
        }
      });
    });
  }

  /** Everything here can be repeated safely, so it asks again if a server is gone or busy. */
  private async send<T>(method: string, url: string, body?: unknown): Promise<Answer<T>> {
    for (let attempt = 1; ; attempt += 1) {
      const answer = await this.sendOnce<T>(method, url, body).catch(describeError);
      if (typeof answer !== "string" && !TEMPORARY_STATUSES.has(answer.status)) return answer;
      if (attempt === MAX_TRIES) {
        throw new Error(`${method} ${new URL(url).pathname}: no answer after ${MAX_TRIES} tries`);
      }
      this.trouble.addRequest(typeof answer === "string" ? answer : `status ${answer.status}`);
      await sleep(500 * attempt + Math.random() * 1_000);
    }
  }

  private sendOnce<T>(method: string, url: string, body?: unknown): Promise<Answer<T>> {
    return new Promise((resolve, reject) => {
      const json = body === undefined ? undefined : JSON.stringify(body);
      const request = http.request(url, {
        method,
        agent: this.agent,
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(json && { "Content-Type": "application/json", "Content-Length": json.length }),
        },
      });
      request.on("error", reject);
      request.on("response", (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (part: string) => (text += part));
        res.on("error", reject);
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          // Nginx answers with a web page when no server could
          if (TEMPORARY_STATUSES.has(status)) {
            resolve({ status, data: undefined as T });
            return;
          }
          const answer = JSON.parse(text) as { data: T; error?: { code?: string } };
          resolve({ status, data: answer.data, code: answer.error?.code });
        });
      });
      request.end(json);
    });
  }
}
