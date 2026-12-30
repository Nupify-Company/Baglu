// Share only the work in progress. Successes and failures are never cached.
export function singleFlight<T>(operation: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () => {
    pending ??= operation().finally(() => {
      pending = undefined;
    });
    return pending;
  };
}
