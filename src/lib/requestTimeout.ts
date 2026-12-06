export async function withRequestTimeout<T>(
  milliseconds: number,
  run: (signal: AbortSignal) => PromiseLike<T>,
  parent?: AbortSignal,
): Promise<T> {
  if (parent?.aborted) throw new DOMException('Request cancelled', 'AbortError');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  parent?.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, milliseconds);
  try {
    const result = await run(controller.signal);
    if (timedOut) throw new DOMException('Request timed out', 'TimeoutError');
    return result;
  } catch (error) {
    if (timedOut) throw new DOMException('Request timed out', 'TimeoutError');
    throw error;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', cancel);
  }
}
