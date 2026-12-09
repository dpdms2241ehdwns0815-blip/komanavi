'use client';

import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { getUniversityId } from '@/lib/komanaviService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { ChatMessage, DmThread, UniversityName } from '@/types/komanavi';

export const MANDATORY_UNI_NOTICE_THREAD_ID = 'dm5';
export const APP_INSTALL_ANCHOR_STORAGE_KEY = 'komanavi_first_install_at';

export function getOrInitAppInstallAnchorIso(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
  nowMs: number = Date.now()
): string {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  const fallbackIso = new Date(nowMs).toISOString();
  if (!target) return fallbackIso;
  try {
    const existing = target.getItem(APP_INSTALL_ANCHOR_STORAGE_KEY)?.trim() ?? '';
    const parsed = existing ? Date.parse(existing) : NaN;
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
    target.setItem(APP_INSTALL_ANCHOR_STORAGE_KEY, fallbackIso);
    return fallbackIso;
  } catch {
    return fallbackIso;
  }
}

export function setAppInstallAnchorIso(
  iso: string = new Date().toISOString(),
  storage?: Pick<Storage, 'setItem'> | null
): string {
  const parsed = Date.parse(iso);
  const normalized = Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (target) {
    try {
      target.setItem(APP_INSTALL_ANCHOR_STORAGE_KEY, normalized);
    } catch {
      // ignore quota/private-browsing error
    }
  }
  return normalized;
}

export function clearAppInstallAnchor(
  storage?: Pick<Storage, 'removeItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (target) {
    try {
      target.removeItem(APP_INSTALL_ANCHOR_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function isNoticeAtOrAfterAnchor(
  createdAtLike?: string | null,
  anchorIso?: string | null
): boolean {
  if (!anchorIso) return true;
  const anchorMs = Date.parse(anchorIso);
  if (!Number.isFinite(anchorMs)) return true;
  if (!createdAtLike) return false;
  const rowMs = Date.parse(createdAtLike);
  if (!Number.isFinite(rowMs)) return false;
  return rowMs >= anchorMs;
}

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

export function buildOfficialNoticeWelcomeText(uni: UniversityName): string {
  return `【配信専用・ご案内】\nご登録ありがとうございます！ここは「${uni}」の休講・補講・教室変更・履修日程などの学事情報を自動でお届けする公式情報チャンネルです。\n\n・新しい通知に「時間割に反映 ›」が表示されたら、1タップで時間割へ反映できます。\n・トーク一覧を長押しすると通知オフ（ミュート）にできます。\n・大学公式アカウントが参加すると自動で公式認証へ切り替わります（受信専用のため返信はできません）。`;
}

/**
 * Guarantees every student has their university's Academic & Registrar Notice account
 * automatically present in `dmThreads` (muteable, never deletable).
 */
export function ensureMandatoryUniversityNoticeThread(
  threads: DmThread[],
  uni: UniversityName,
  officialVerified = false,
  options?: { installAnchorIso?: string | null }
): DmThread[] {
  const existingIdx = threads.findIndex((t) => isMandatoryUniversityNoticeThread(t));
  const titleName = `${uni} 教務・学事通知`;
  const subText = officialVerified
    ? `${uni} 公式認証アカウント · 大学教務課直接配信`
    : '大学公開サイト・学事情報の自動要約（受信専用）';
  const welcomeIso = options?.installAnchorIso || getOrInitAppInstallAnchorIso();
  const welcomeTime = formatChatBubbleTime(welcomeIso, 'たった今');
  const welcomeText = buildOfficialNoticeWelcomeText(uni);

  if (existingIdx >= 0) {
    const existing = threads[existingIdx];
    const nextTier = officialVerified ? 'official_verified' : existing.officialTier ?? 'unverified_summary';
    const hasNoMessages = existing.messages.length === 0;
    const hasMissingWelcomeTime = existing.messages.some(
      (m) => m.id?.startsWith('uni_notice_init_') && !m.createdAtIso
    );
    if (
      !hasNoMessages &&
      existing.name === titleName &&
      existing.sub === subText &&
      existing.officialTier === nextTier &&
      !hasMissingWelcomeTime
    ) {
      return threads;
    }
    const nextMessages: ChatMessage[] = hasNoMessages
      ? [
          {
            id: `uni_notice_init_${getUniversityId(uni)}`,
            from: 'them',
            text: welcomeText,
            time: welcomeTime,
            createdAtIso: welcomeIso,
          },
        ]
      : hasMissingWelcomeTime
        ? existing.messages.map((m) =>
            m.id?.startsWith('uni_notice_init_') && !m.createdAtIso
              ? { ...m, createdAtIso: welcomeIso, time: welcomeTime }
              : m
          )
        : existing.messages;
    return threads.map((t, i) =>
      i === existingIdx
        ? {
            ...t,
            name: titleName,
            sub: subText,
            officialTier: nextTier,
            officialRole: t.officialRole || '教務課 / 学生部',
            messages: nextMessages,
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
    time: welcomeTime,
    officialTier: officialVerified ? 'official_verified' : 'unverified_summary',
    officialRole: '教務課 / 学生部',
    messages: [
      {
        id: `uni_notice_init_${getUniversityId(uni)}`,
        from: 'them',
        text: welcomeText,
        time: welcomeTime,
        createdAtIso: welcomeIso,
      },
    ],
  };

  return [...threads, mandatoryThread];
}

export function formatNoticeRowToMessage(
  row: LiveUniversityNoticeRow,
  options?: { now?: Date | number }
): ChatMessage {
  const typePrefix =
    row.notice_type === 'cancelled'
      ? '【休講連絡】'
      : row.notice_type === 'makeup'
        ? '【補講連絡】'
        : row.notice_type === 'room_change'
          ? '【教室変更】'
          : '【学事・教務通知】';
  const firstLine = (row.detail ?? '').split(/\r?\n/)[0]?.trim() ?? '';
  const rawTitle = row.course_title?.trim() || firstLine || '大学からのお知らせ';
  const cleanTitle = rawTitle.replace(/\s+/g, ' ').slice(0, 96);
  const cleanUrl = (row.source_url ?? '').trim();
  const text = cleanUrl ? `${typePrefix}${cleanTitle}\n${cleanUrl}` : `${typePrefix}${cleanTitle}`;
  const parsedCreated = row.created_at ? Date.parse(row.created_at) : NaN;
  const parsedTarget = row.target_date ? Date.parse(row.target_date) : NaN;
  const createdAtIso = Number.isFinite(parsedCreated)
    ? new Date(parsedCreated).toISOString()
    : Number.isFinite(parsedTarget)
      ? new Date(parsedTarget).toISOString()
      : new Date(options?.now ?? Date.now()).toISOString();
  return {
    id: `uni_notice_${row.id}`,
    from: 'them',
    text,
    time: formatChatBubbleTime(createdAtIso, null, { now: options?.now }),
    createdAtIso,
  };
}

/**
 * Loads recent university academic/cancel notices + checks official account verification status,
 * and subscribes to Supabase Realtime for continuous automatic delivery to all students at `uni`.
 */
export function subscribeUniversityAcademicNotices(params: {
  uni: UniversityName;
  sinceIso?: string | null;
  enableRealtime?: boolean;
  onNoticesBatch: (messages: ChatMessage[]) => void;
  onCancelRowsLoaded?: (rows: LiveUniversityNoticeRow[], meta?: { isRealtimeInsert: boolean }) => void;
  onUniversityNoticeInserted?: (notice: {
    id: string;
    title: string;
    body: string;
    important: boolean;
    publishedAtIso?: string | null;
  }) => void;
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
        params.onCancelRowsLoaded?.(rows, { isRealtimeInsert: false });
        const dmRows = params.sinceIso
          ? rows.filter((r) => isNoticeAtOrAfterAnchor(r.created_at, params.sinceIso))
          : rows;
        if (dmRows.length > 0) {
          const msgs = dmRows
            .slice(0, 12)
            .reverse()
            .map((r) => formatNoticeRowToMessage(r));
          params.onNoticesBatch(msgs);
        }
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

  if (params.enableRealtime === false) {
    return () => {
      cancelled = true;
    };
  }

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
          params.onCancelRowsLoaded?.([row], { isRealtimeInsert: true });
          const rowCreatedIso = row.created_at || new Date().toISOString();
          if (isNoticeAtOrAfterAnchor(rowCreatedIso, params.sinceIso)) {
            params.onNoticesBatch([formatNoticeRowToMessage({ ...row, created_at: rowCreatedIso })]);
          }
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'university_notices',
        filter: `university_id=eq.${uniId}`,
      },
      (payload) => {
        if (cancelled) return;
        const row = payload.new as {
          id?: string;
          category?: string;
          title?: string;
          body?: string;
          is_important?: boolean;
          published_at?: string | null;
        } | undefined;
        if (row?.id && row.title && row.category === 'university') {
          params.onUniversityNoticeInserted?.({
            id: String(row.id),
            title: row.title,
            body: row.body ?? '',
            important: Boolean(row.is_important),
            publishedAtIso: row.published_at ?? new Date().toISOString(),
          });
        }
      }
    )
    .subscribe();

  return () => {
    cancelled = true;
    void client.removeChannel(channel);
  };
}
