import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import type { CrashPoint } from "./crash-points.js";
import type { ServerCommand, ServerMessage } from "./crash-server.js";
import { waitForApi } from "./local-api.js";

const LIMIT_MS = 60_000;

/** One process of crash-server.ts. */
class ServerProcess {
  private readonly process: ChildProcess;
  private lastMessage: ServerMessage["type"] | null = null;

  /** `logFile` is an open file for everything the server prints. */
  constructor(logFile: number, onEmail: (to: string) => void) {
    this.process = fork("load/crash-server.ts", {
      execArgv: ["--import", "tsx"],
      env: { ...process.env, RUN_JOBS: "false" },
      stdio: ["ignore", logFile, logFile, "ipc"],
    });
    this.process.on("message", (message: ServerMessage) => {
      if (message.type === "EMAIL") onEmail(message.to);
      else this.lastMessage = message.type;
    });
  }

  send(command: ServerCommand): void {
    this.process.send(command);
  }

  async waitFor(type: ServerMessage["type"], problem: string): Promise<void> {
    const giveUpAt = Date.now() + LIMIT_MS;
    while (this.lastMessage !== type) {
      if (this.process.exitCode !== null || Date.now() > giveUpAt) throw new Error(problem);
      await sleep(10);
    }
  }

  async kill(): Promise<void> {
    // It may have ended by itself, because of an error
    if (this.process.exitCode !== null) return;
    const hasEnded = once(this.process, "exit");
    this.process.kill("SIGKILL");
    await hasEnded;
  }
}

/** An API server that can be killed at an exact step, and replaced by a new one. */
export class CrashingApi {
  /** Who was sent an email. No email really goes out. */
  readonly emails: string[] = [];
  crashes = 0;

  private server: ServerProcess;
  /** Loading the code takes seconds, so the next server does that while this one is in use. */
  private next: ServerProcess;

  constructor(
    private readonly baseUrl: string,
    private readonly logFile: number,
  ) {
    this.server = this.load();
    this.next = this.server;
  }

  async start(): Promise<void> {
    this.server = this.next;
    this.next = this.load();
    await this.server.waitFor("LOADED", "The API could not be loaded");
    this.server.send({ type: "START" });
    await this.server.waitFor("STARTED", "The API did not start");
    await waitForApi(this.baseUrl);
  }

  /** The server stops for good once it gets to this point. Then waitForCrash() kills it. */
  async crashAt(point: CrashPoint): Promise<void> {
    this.server.send({ type: "CRASH_AT", point });
    await this.server.waitFor("ARMED", "The API does not listen to the test");
  }

  async waitForCrash(): Promise<void> {
    await this.server.waitFor("REACHED", "The API never got to the crash point");
    await this.kill();
  }

  /** Like a power cut: the server cannot finish or clean up anything. */
  async kill(): Promise<void> {
    await this.server.kill();
    this.crashes += 1;
  }

  async close(): Promise<void> {
    await Promise.all([this.server.kill(), this.next.kill()]);
  }

  private load(): ServerProcess {
    return new ServerProcess(this.logFile, (to) => this.emails.push(to));
  }
}
