/**
 * Lets requests that need the same thing at the same moment share one database query. Nothing is
 * kept afterwards, so the next request gets a fresh answer.
 */
export function shareInProgress<T>(load: (id: string) => Promise<T>): (id: string) => Promise<T> {
  const inProgress = new Map<string, Promise<T>>();

  return (id) => {
    const running = inProgress.get(id);
    if (running) return running;

    const loading = load(id).finally(() => inProgress.delete(id));
    inProgress.set(id, loading);
    return loading;
  };
}

/**
 * Like shareInProgress, but nobody gets an answer that was already being loaded when they asked.
 * They wait for the next one, together with everyone else who came in the meantime. Use this if
 * missing a change that happened just before the request would be a problem.
 */
export function shareNextLoad<T>(load: (id: string) => Promise<T>): (id: string) => Promise<T> {
  const running = new Map<string, Promise<T>>();
  const waiting = new Map<string, Promise<T>>();

  function start(id: string): Promise<T> {
    const loading = load(id).finally(() => running.delete(id));
    running.set(id, loading);
    return loading;
  }

  return (id) => {
    const next = waiting.get(id);
    if (next) return next;
    const current = running.get(id);
    if (!current) return start(id);

    const startNext = (): Promise<T> => {
      waiting.delete(id);
      return start(id);
    };
    // Also after a failure, which says nothing about the next try
    const loading = current.then(startNext, startNext);
    waiting.set(id, loading);
    return loading;
  };
}
