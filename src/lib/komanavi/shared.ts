import { getSupportedUniversity, normalizeUniversityCatalogId } from '@/data/universities';
import type { UniversityName } from '@/types/komanavi';

export function getUniversityId(uni: UniversityName): string {
  return normalizeUniversityCatalogId(uni);
}

export function getUniversityNameById(id: string): UniversityName {
  return getSupportedUniversity(id)?.name ?? id;
}

export function isMissingColumnPostgrestError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '');
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    /column .* does not exist/i.test(msg) ||
    /could not find the '.*' column/i.test(msg)
  );
}

export const REMOTE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let realtimeChannelSequence = 0;
export function nextRealtimeChannelSeq(): number {
  realtimeChannelSequence += 1;
  return realtimeChannelSequence;
}
