export function createTimetableMutationQueue<Key>() {
  const pending = new Map<Key, Promise<void>>();

  return function enqueue(key: Key, run: () => Promise<void>): Promise<void> {
    const task = (pending.get(key) ?? Promise.resolve()).then(run);
    const settled = task.then(() => undefined, () => undefined);
    pending.set(key, settled);
    void settled.then(() => {
      if (pending.get(key) === settled) pending.delete(key);
    });
    return task;
  };
}

export async function confirmTimetableMutation<T>({
  isCurrent,
  save,
  commit,
  onFailure,
}: {
  isCurrent: () => boolean;
  save: () => Promise<T | null>;
  commit: (value: T) => void;
  onFailure: () => void;
}): Promise<void> {
  if (!isCurrent()) return;

  let saved: T | null;
  try {
    saved = await save();
  } catch {
    saved = null;
  }
  if (!isCurrent()) return;
  if (saved === null) onFailure();
  else commit(saved);
}
