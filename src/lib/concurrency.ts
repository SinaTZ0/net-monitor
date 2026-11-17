/*===== Concurrency =====*/
// Work on many switches at once, a few at a time: each one holds SSH sessions and database connections.

/** A gate that lets `size` callers through at once. */
export function limiter(size: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (active >= size) await new Promise<void>((resolve) => queue.push(resolve));
    active += 1;
    try {
      return await work();
    } finally {
      active -= 1;
      queue.shift()?.();
    }
  };
}

/**
 * Runs `work` on every item, `size` at a time, and yields each result as soon as it is ready. Stopping early starts no
 * more; the ones in flight finish on their own (`work` must not reject).
 */
export async function* settleEach<T, R>({
  items,
  size,
  work,
}: {
  items: T[];
  size: number;
  work: (item: T) => Promise<R>;
}): AsyncGenerator<R> {
  const running = new Map<number, Promise<{ key: number; value: R }>>();
  let next = 0;
  const start = () => {
    const key = next++;
    running.set(
      key,
      work(items[key]!).then((value) => ({ key, value })),
    );
  };
  while (next < items.length && running.size < size) start();
  while (running.size > 0) {
    const { key, value } = await Promise.race(running.values());
    running.delete(key);
    if (next < items.length) start();
    yield value;
  }
}
