/** Runs at most this many tasks at the same time. The others wait for their turn. */
export function createLimit(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  const waiting: (() => void)[] = [];
  let running = 0;

  return async (task) => {
    if (running < max) running += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));

    try {
      return await task();
    } finally {
      // The next one takes over this place, so the count stays the same
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
