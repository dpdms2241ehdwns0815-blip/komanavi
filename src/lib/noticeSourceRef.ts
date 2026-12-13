/**
 * Deterministic `in_app_notifications.source_ref` builders shared across client alerts
 * (`useLiveNoticeAlerts`, `page.tsx`) and mirrored in Supabase Edge Functions
 * (`sync-cancel-notices`, `sync-transit-notices`) so server push fan-out and client
 * realtime/polling never insert duplicate `in_app_notifications` rows.
 */

export function buildCancelNotificationSourceRef(cancelRowId: string): string {
  return `cancel_notice_${String(cancelRowId || '').trim()}`;
}

export function buildAcademicNotificationSourceRef(
  dayKeyJst: string,
  universityId: string,
  title: string
): string {
  const cleanUni = String(universityId || '').trim().toLowerCase();
  const cleanTitle = String(title || '').normalize('NFKC').replace(/\s+/g, '').slice(0, 48);
  return `academic_${dayKeyJst}_${cleanUni}_${cleanTitle}`;
}

export function extractTransitLineKey(lineOrTitle: string): string {
  let clean = String(lineOrTitle || '').normalize('NFKC').trim();
  const colonIdx = clean.search(/[:：]/);
  if (colonIdx > 0) {
    clean = clean.slice(0, colonIdx);
  } else {
    const deMatch = clean.match(/^(.+?)で(?=.*(?:遅延|見合わせ|乱れ|運休|停止|発生|影響|確認|支障))/);
    if (deMatch?.[1]) clean = deMatch[1];
  }
  return clean.replace(/\s+/g, '');
}

export function buildTransitNotificationSourceRef(dayKeyJst: string, lineOrTitle: string): string {
  const lineKey = extractTransitLineKey(lineOrTitle);
  return `transit_notice_${dayKeyJst}_${lineKey}`;
}
