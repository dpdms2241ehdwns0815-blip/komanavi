'use client';

import { getUniversityId } from '@/lib/komanaviService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { ChatMessage, DmThread, UniversityName } from '@/types/komanavi';

export const MANDATORY_UNI_NOTICE_THREAD_ID = 'dm5';

export interface LiveUniversityNoticeRow {
  id: string;
  university_id: string;
  course_title: string;
  notice_type: 'cancelled' | 'makeup' | 'room_change' | 'academic' | string;
  target_date: string;
  period: number;
  detail: string;
  source_url?: string | null;
  created_at?: string;
}

export function isMandatoryUniversityNoticeThread(thread: Pick<DmThread, 'id' | 'category'>): boolean {
  return thread.category === '公式・通知' || thread.id === MANDATORY_UNI_NOTICE_THREAD_ID;
}

const DEMO_DM5_SNIPPETS = [
  '春学期の履修登録確認・修正期間が始まっています。詳細は大学ポータルをご確認ください。',
  '来週火曜2限「憲法Ⅰ」（1号館101）は休講予定です。補講日は後日お知らせします。',
];

/**
 * Strips demo-only seed threads while preserving the mandatory university official notice
 * thread (`dm5`) and any live `uni_notice_*` / `uni_official_upgrade_*` messages already received.
 */
export function preserveMandatoryOfficialThread(params: {
  filteredThreads: DmThread[];
  previousThreads: DmThread[];
  uni: UniversityName;
  officialVerified?: boolean;
}): DmThread[] {
  const { filteredThreads, previousThreads, uni, officialVerified = false } = params;
  const prevOfficial = previousThreads.find((t) => isMandatoryUniversityNoticeThread(t));
  const filteredHasOfficial = filteredThreads.some((t) => isMandatoryUniversityNoticeThread(t));

  let base = filteredThreads;
  if (!filteredHasOfficial && prevOfficial) {
    const cleanedMsgs = prevOfficial.messages.filter(
      (m) => !DEMO_DM5_SNIPPETS.includes(m.text)
    );
    base = [
      ...filteredThreads,
      {
        ...prevOfficial,
        messages: cleanedMsgs,
      },
    ];
  } else if (filteredHasOfficial) {
    // Merge any live uni_notice_* / uni_official_upgrade_* messages from previousThreads into the official thread
    base = filteredThreads.map((t) => {
      if (!isMandatoryUniversityNoticeThread(t) || !prevOfficial) return t;
      const existingIds = new Set(t.messages.map((m) => m.id).filter(Boolean));
      const existingTexts = new Set(t.messages.map((m) => m.text));
      const liveExtras = prevOfficial.messages.filter(
        (m) =>
          (m.id?.startsWith('uni_notice_') || m.id?.startsWith('uni_official_upgrade_')) &&
          (!m.id || !existingIds.has(m.id)) &&
          !existingTexts.has(m.text)
      );
      if (liveExtras.length === 0) return t;
      return {
        ...t,
        messages: [...t.messages, ...liveExtras],
      };
    });
  }

  return ensureMandatoryUniversityNoticeThread(base, uni, officialVerified);
}

/**
 * Guarantees every student has their university's Academic & Registrar Notice account
 * automatically present in `dmThreads` (muteable, never deletable).
 */
export function ensureMandatoryUniversityNoticeThread(
  threads: DmThread[],
  uni: UniversityName,
  officialVerified = false
): DmThread[] {
  const existingIdx = threads.findIndex((t) => isMandatoryUniversityNoticeThread(t));
  const titleName = `${uni} 教務・学事通知`;
  const subText = officialVerified
    ? `${uni} 公式認証アカウント · 大学教務課直接配信`
    : '大学公開サイト・学事情報の自動要約（非公式・自動購読）';

  if (existingIdx >= 0) {
    const existing = threads[existingIdx];
    const nextTier = officialVerified ? 'official_verified' : existing.officialTier ?? 'unverified_summary';
    if (existing.name === titleName && existing.sub === subText && existing.officialTier === nextTier) {
      return threads;
    }
    return threads.map((t, i) =>
      i === existingIdx
        ? {
            ...t,
            name: titleName,
            sub: subText,
            officialTier: nextTier,
            officialRole: t.officialRole || '教務課 / 学生部',
          }
        : t
    );
  }

  const mandatoryThread: DmThread = {
    id: MANDATORY_UNI_NOTICE_THREAD_ID,
    category: '公式・通知',
    name: titleName,
    sub: subText,
    doodleIdx: 9,
    unread: true,
    time: '自動購読',
    officialTier: officialVerified ? 'official_verified' : 'unverified_summary',
    officialRole: '教務課 / 学生部',
    messages: [
      {
        id: `uni_notice_init_${getUniversityId(uni)}`,
        from: 'them',
        text: `【自動購読】${uni}の休講・補講・履修日程などの公開学事情報を自動でまとめてお届けします（長押しで通知オフ可・削除不可）。大学公式アカウントが参加すると自動で公式認証へ切り替わります。`,
        time: '自動配信',
      },
    ],
  };

  return [...threads, mandatoryThread];
}

function formatNoticeRowToMessage(row: LiveUniversityNoticeRow): ChatMessage {
  const typePrefix =
    row.notice_type === 'cancelled'
      ? '【休講連絡】'
      : row.notice_type === 'makeup'
        ? '【補講連絡】'
        : row.notice_type === 'room_change'
          ? '【教室変更】'
          : '【学事・教務通知】';
  const body = row.detail?.trim() || row.course_title;
  const sourceNote = row.source_url ? `\n出典: ${row.source_url}` : '';
  return {
    id: `uni_notice_${row.id}`,
    from: 'them',
    text: `${typePrefix}${body}${sourceNote}`,
    time: row.target_date || '最新',
  };
}

/**
 * Loads recent university academic/cancel notices + checks official account verification status,
 * and subscribes to Supabase Realtime for continuous automatic delivery to all students at `uni`.
 */
export function subscribeUniversityAcademicNotices(params: {
  uni: UniversityName;
  onNoticesBatch: (messages: ChatMessage[]) => void;
  onCancelRowsLoaded?: (rows: LiveUniversityNoticeRow[]) => void;
  onOfficialVerifiedDetected?: (orgName: string, deptRole: string) => void;
}): () => void {
  if (!isSupabaseConfigured || !supabase) return () => {};
  const client = supabase;
  const uniId = getUniversityId(params.uni);
  let cancelled = false;

  // 1. Initial load of latest academic/cancellation notices for this university
  void (async () => {
    try {
      const { data } = await client
        .from('university_cancel_notices')
        .select('id,university_id,course_title,notice_type,target_date,period,detail,source_url,created_at')
        .eq('university_id', uniId)
        .order('created_at', { ascending: false })
        .limit(20);

      if (!cancelled && Array.isArray(data) && data.length > 0) {
        const rows = data as LiveUniversityNoticeRow[];
        params.onCancelRowsLoaded?.(rows);
        const msgs = rows
          .slice(0, 12)
          .reverse()
          .map(formatNoticeRowToMessage);
        params.onNoticesBatch(msgs);
      }
    } catch {
      // ignore if offline or table not provisioned
    }

    // 2. Check if university has directly joined as an official verified account (seamless upgrade)
    try {
      const { data: official } = await client
        .from('university_official_accounts')
        .select('organization_name,department_role,badge_tier,verification_status')
        .eq('university_id', uniId)
        .eq('verification_status', 'verified')
        .eq('badge_tier', 'official_verified')
        .limit(1)
        .maybeSingle();

      if (!cancelled && official?.organization_name) {
        params.onOfficialVerifiedDetected?.(
          String(official.organization_name),
          String(official.department_role || '教務課 / 学生部')
        );
      }
    } catch {
      // ignore
    }
  })();

  // 3. Realtime fan-out: any newly inserted notice for this university arrives immediately
  const channel = client
    .channel(`komanavi-uni-notices-${uniId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'university_cancel_notices',
        filter: `university_id=eq.${uniId}`,
      },
      (payload) => {
        if (cancelled) return;
        const row = payload.new as LiveUniversityNoticeRow | undefined;
        if (row?.id) {
          params.onCancelRowsLoaded?.([row]);
          params.onNoticesBatch([formatNoticeRowToMessage(row)]);
        }
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void client.removeChannel(channel);
  };
}
