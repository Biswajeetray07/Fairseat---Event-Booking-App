import { apiUrl } from "./api";

// A connection on which the server keeps sending news. The browser opens a broken one again by
// itself, but not always: after an error like "too busy" it gives up for good, and a connection
// that died while a laptop slept can look alive. This one always comes back.

/** The server sends something at least every 20 seconds, so after this the connection is dead. */
const SILENCE_MS = 60_000;
const MAX_RETRY_DELAY_MS = 30_000;

/** 1, 2, 4 seconds and so on. The random part keeps everyone from coming back at the same moment. */
function retryDelay(failureCount: number): number {
  const delay = Math.min(1_000 * 2 ** failureCount, MAX_RETRY_DELAY_MS);
  return delay * (0.5 + Math.random() / 2);
}

interface LiveStreamOptions {
  /** What to do with each kind of message. It gets the JSON text. */
  handlers: Record<string, (json: string) => void>;
  /** The connection broke. A new one is on its way. */
  onBreak?: () => void;
}

/** Opens the stream and keeps it open. Returns a function that closes it. */
export function openLiveStream(path: string, { handlers, onBreak }: LiveStreamOptions): () => void {
  let source: EventSource;
  let failureCount = 0;
  /** Either the wait before the next try, or the limit for how long it may be silent. */
  let timer: number | undefined;

  function setTimer(action: () => void, delayMs: number): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(action, delayMs);
  }

  function reconnect(): void {
    source.close();
    onBreak?.();
    connect();
  }

  function hearSomething(): void {
    failureCount = 0;
    setTimer(reconnect, SILENCE_MS);
  }

  function connect(): void {
    source = new EventSource(apiUrl(path));
    setTimer(reconnect, SILENCE_MS);

    source.addEventListener("heartbeat", hearSomething);
    for (const [name, handle] of Object.entries(handlers)) {
      source.addEventListener(name, (message: MessageEvent<string>) => {
        hearSomething();
        handle(message.data);
      });
    }
    source.addEventListener("error", () => {
      onBreak?.();
      // Otherwise the browser is already trying again
      if (source.readyState !== EventSource.CLOSED) return;
      setTimer(connect, retryDelay(failureCount));
      failureCount += 1;
    });
  }

  // A page that the Back button brings back has lost its connections
  function onPageShow({ persisted }: PageTransitionEvent): void {
    if (persisted) reconnect();
  }

  connect();
  window.addEventListener("pageshow", onPageShow);

  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("pageshow", onPageShow);
    source.close();
  };
}
