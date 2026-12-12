type SafeLogLevel = 'info' | 'warn' | 'error';

const SAFE_EVENT = /^[a-z][a-z0-9_.-]{0,63}$/i;
const SAFE_CODE = /^[a-z0-9_.:-]{1,48}$/i;

function safeErrorFields(error: unknown): Record<string, string | number> {
  if (!error || typeof error !== 'object') return { errorType: 'UnknownError' };
  const record = error as { name?: unknown; code?: unknown; status?: unknown; statusCode?: unknown };
  const name = typeof record.name === 'string' && /^[a-z]+error$/i.test(record.name)
    ? record.name
    : 'UnknownError';
  const code = typeof record.code === 'string' && SAFE_CODE.test(record.code)
    ? record.code
    : undefined;
  const statusValue = Number(record.status ?? record.statusCode);
  return {
    errorType: name,
    ...(code ? { errorCode: code } : {}),
    ...(Number.isInteger(statusValue) && statusValue >= 100 && statusValue <= 599
      ? { httpStatus: statusValue }
      : {}),
  };
}

export function logSafeError(event: string, error?: unknown): void {
  if (typeof console === 'undefined' || !SAFE_EVENT.test(event)) return;
  try {
    console.error(JSON.stringify({ event, ...safeErrorFields(error) }));
  } catch {
    // Diagnostics must never affect app behavior.
  }
}
