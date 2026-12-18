import { invalidateCachedStoragePrefix } from '@/lib/localJsonCache';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { isMissingColumnPostgrestError } from '@/lib/komanavi/shared';
import type { RemoteUserAppPrefs, RemoteUserSettingsPatch } from '@/lib/komanavi/authProfileTypes';

const USER_PREFS_STORAGE_PREFIX = 'komanavi_user_prefs_v1_';
const MEMBER_PRESERVED_LOCAL_PREFIXES = [
  'komanavi_initial_setup_done_v1_',
  'komanavi_tutorial_done_v1_',
  'komanavi_transit_follow_v1_',
  'komanavi_course_routine_v1_',
  'komanavi_hidden_posts_v1_',
  USER_PREFS_STORAGE_PREFIX,
];

function isPersistentMemberScope(scope?: string | null): boolean {
  const normalized = (scope || '').trim().toLowerCase();
  if (!normalized) return false;
  if (
    normalized === 'local' ||
    normalized.startsWith('local_') ||
    normalized === 'local-student' ||
    normalized === 'member_local' ||
    normalized.startsWith('guest')
  ) {
    return false;
  }
  return true;
}

export function isMemberPreservedLocalKey(key: string): boolean {
  for (const prefix of MEMBER_PRESERVED_LOCAL_PREFIXES) {
    if (!key.startsWith(prefix)) continue;
    return isPersistentMemberScope(key.slice(prefix.length));
  }
  return false;
}

export function loadMemberUserPrefs(userId?: string | null): RemoteUserAppPrefs | null {
  if (typeof window === 'undefined' || !isPersistentMemberScope(userId)) return null;
  try {
    const raw = window.localStorage.getItem(`${USER_PREFS_STORAGE_PREFIX}${String(userId).trim()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as RemoteUserAppPrefs) : null;
  } catch {
    return null;
  }
}

export function saveMemberUserPrefs(userId: string | null | undefined, prefs: RemoteUserAppPrefs): void {
  if (typeof window === 'undefined' || !isPersistentMemberScope(userId)) return;
  try {
    window.localStorage.setItem(`${USER_PREFS_STORAGE_PREFIX}${String(userId).trim()}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearMemberPreservedLocalState(): void {
  if (typeof window === 'undefined') return;
  try {
    invalidateCachedStoragePrefix('komanavi_tutorial_done_v1_');
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (MEMBER_PRESERVED_LOCAL_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // No-op
  }
}

const BASE_USER_SETTING_KEYS = new Set([
  'nickname',
  'avatar_type',
  'custom_photo_key',
  'faculty',
  'grade',
  'doodle_no',
  'location_sharing_enabled',
  'push_enabled',
  'ad_free_until',
]);

export async function updateRemoteUserSettings(
  userId: string,
  patch: RemoteUserSettingsPatch,
  formatSupabaseAuthErrorJa: (message: string, fallback?: string) => string
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: 'アカウント同期を利用できません。' };
  const { error } = await supabase.from('users').update(patch).eq('id', userId);
  if (!error) return { ok: true };
  if (isMissingColumnPostgrestError(error)) {
    const basePatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (BASE_USER_SETTING_KEYS.has(k) && v !== undefined) {
        basePatch[k] = v;
      }
    }
    if (Object.keys(basePatch).length === 0) {
      return { ok: true };
    }
    const { error: baseErr } = await supabase.from('users').update(basePatch).eq('id', userId);
    return baseErr ? { ok: false, error: formatSupabaseAuthErrorJa(baseErr.message, '設定を保存できませんでした。') } : { ok: true };
  }
  return { ok: false, error: formatSupabaseAuthErrorJa(error.message, '設定を保存できませんでした。') };
}
