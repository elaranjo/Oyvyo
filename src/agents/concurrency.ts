export async function runWithConcurrency<T, R>(items: T[], worker: (item: T, index: number) => Promise<R>, limit = 10): Promise<R[]> {
  if (limit < 1) throw new Error('Concurrency limit must be positive');
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}
