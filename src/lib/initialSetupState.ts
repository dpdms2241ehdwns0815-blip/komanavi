const PREFIX = 'komanavi_initial_setup_done_v1_';

export function getInitialSetupDoneKey(scope: string): string {
  return `${PREFIX}${scope || 'local'}`;
}

export function isInitialSetupDone(scope: string, aliases: string[] = []): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const scopes = [scope, ...aliases].filter(Boolean);
    const done = scopes.some((key) => window.localStorage.getItem(getInitialSetupDoneKey(key)) === 'true');
    if (done) markInitialSetupDone(scope, aliases);
    return done;
  } catch {
    return false;
  }
}

export function markInitialSetupDone(scope: string, aliases: string[] = []): void {
  if (typeof window === 'undefined') return;
  for (const key of new Set([scope, ...aliases].filter(Boolean))) {
    try {
      window.localStorage.setItem(getInitialSetupDoneKey(key), 'true');
    } catch {
      // Attempt each alias independently if storage is temporarily unavailable.
    }
  }
}

export function clearInitialSetupDone(scope: string, aliases: string[] = []): void {
  if (typeof window === 'undefined') return;
  for (const key of new Set([scope, ...aliases].filter(Boolean))) {
    try {
      window.localStorage.removeItem(getInitialSetupDoneKey(key));
    } catch {
      // Storage can be unavailable in restricted browsing contexts.
    }
  }
}
