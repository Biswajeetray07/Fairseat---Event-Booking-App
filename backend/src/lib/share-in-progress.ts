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
