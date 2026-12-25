import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLiveStream } from "./live-stream";

type Listener = (event: { data: string }) => void;

/** Stands in for the browser's connection, so a test can break it whenever it wants. */
class FakeEventSource {
  static readonly CLOSED = 2;
  static all: FakeEventSource[] = [];

  readyState = 1;
  private readonly listeners = new Map<string, Listener>();

  constructor() {
    FakeEventSource.all.push(this);
  }

  addEventListener(name: string, listener: Listener): void {
    this.listeners.set(name, listener);
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  send(name: string, data = ""): void {
    this.listeners.get(name)?.({ data });
  }
}

describe("openLiveStream", () => {
  const pageListeners = new Map<string, (event: { persisted: boolean }) => void>();
  const latest = () => FakeEventSource.all[FakeEventSource.all.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.all = [];
    pageListeners.clear();
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("window", {
      setTimeout: (action: () => void, delayMs: number) => setTimeout(action, delayMs),
      clearTimeout: (timer: number) => clearTimeout(timer),
      addEventListener: (name: string, listener: () => void) => pageListeners.set(name, listener),
      removeEventListener: (name: string) => pageListeners.delete(name),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands over each kind of message", () => {
    const changes = vi.fn();
    openLiveStream("/stream", { handlers: { changes } });
    latest().send("changes", "[1]");
    expect(changes).toHaveBeenCalledExactlyOnceWith("[1]");
  });

  it("opens a new connection when it has heard nothing for a minute", () => {
    const onBreak = vi.fn();
    openLiveStream("/stream", { handlers: {}, onBreak });
    vi.advanceTimersByTime(50_000);
    latest().send("heartbeat");
    vi.advanceTimersByTime(50_000);
    expect(FakeEventSource.all).toHaveLength(1);

    vi.advanceTimersByTime(10_000);
    expect(FakeEventSource.all).toHaveLength(2);
    expect(FakeEventSource.all[0].readyState).toBe(FakeEventSource.CLOSED);
    expect(onBreak).toHaveBeenCalledOnce();
  });

  it("tries again by itself after the browser has given up, and waits longer each time", () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    openLiveStream("/stream", { handlers: {} });

    for (const delayMs of [1_000, 2_000, 4_000]) {
      const count = FakeEventSource.all.length;
      latest().close();
      latest().send("error");
      vi.advanceTimersByTime(delayMs - 1);
      expect(FakeEventSource.all).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(FakeEventSource.all).toHaveLength(count + 1);
    }
    vi.restoreAllMocks();
  });

  it("leaves it to the browser while that is still trying", () => {
    openLiveStream("/stream", { handlers: {} });
    latest().readyState = 0;
    latest().send("error");
    vi.advanceTimersByTime(30_000);
    expect(FakeEventSource.all).toHaveLength(1);
  });

  it("connects again when the Back button brings the page back", () => {
    openLiveStream("/stream", { handlers: {} });
    pageListeners.get("pageshow")?.({ persisted: false });
    expect(FakeEventSource.all).toHaveLength(1);
    pageListeners.get("pageshow")?.({ persisted: true });
    expect(FakeEventSource.all).toHaveLength(2);
  });

  it("stays closed once the page is done with it", () => {
    const close = openLiveStream("/stream", { handlers: {} });
    close();
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeEventSource.all).toHaveLength(1);
    expect(latest().readyState).toBe(FakeEventSource.CLOSED);
    expect(pageListeners.size).toBe(0);
  });
});
