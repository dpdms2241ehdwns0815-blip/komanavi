/** Clears email-like values injected into search fields by browser autofill. */
export function cleanSearchInput(value: string): string {
  const trimmed = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? '' : value;
}
