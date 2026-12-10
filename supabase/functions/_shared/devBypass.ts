export const PRODUCTION_SUPABASE_PROJECT_REF = 'omyigmzxoorbbqhhqlpp';
export const PRODUCTION_SUPABASE_HOSTNAME = `${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`;

export const DEV_BYPASS_ALLOWED_HOSTNAMES = [
  'localhost',
  '127.0.0.1',
  'host.docker.internal',
  'bfiwwfvzzgszeiimvnis.supabase.co',
] as const;

export function isNonAcJpDevBypassAllowed(enabled: boolean, supabaseUrl?: string | null): boolean {
  if (!enabled) return false;
  try {
    const hostname = new URL((supabaseUrl ?? '').trim()).hostname.toLowerCase();
    if (hostname === PRODUCTION_SUPABASE_HOSTNAME) return false;
    return DEV_BYPASS_ALLOWED_HOSTNAMES.includes(hostname as (typeof DEV_BYPASS_ALLOWED_HOSTNAMES)[number]);
  } catch {
    return false;
  }
}
