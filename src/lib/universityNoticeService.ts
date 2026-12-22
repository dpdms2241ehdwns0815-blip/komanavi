'use client';

import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { isAcademicNoticeChannelRelevant } from '@/lib/academicNoticeFilter';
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

type OfficialNoticeMessageLike = {
  id?: string;
  from: 'me' | 'them' | 'system';
  text: string;
  time: string;
  createdAtIso?: string | null;
};

function cleanOfficialNoticeText(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function officialNoticeSummary(value: string, title: string): string {
  const body = cleanOfficialNoticeText(value)
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^【[^】]+】\s*/, '')
    .replace(/\.{2,}|…{2,}/g, '')
    .trim();
  if (!body || body === title) return '詳細は原文をご確認ください。';
  return body
    .split(/(?<=[。.!?！？])\s*/)
    .map((line) => line.trim())
    .filter((line) => line && line !== title)
    .slice(0, 3)
    .map((line) => line.slice(0, 160))
    .join('\n');
}

function officialNoticeTitle(raw: string): string {
  return cleanOfficialNoticeText(raw.replace(/^【[^】]+】\s*/, '').replace(/https?:\/\/\S+/gi, ''))
    .slice(0, 120);
}

function officialNoticeUrl(value?: string | null): string {
  return value?.match(/https?:\/\/[^\s]+/i)?.[0].replace(/[.,;!?。、「」]+$/, '') ?? '';
}

function formatOfficialNoticeText(titleValue: string, bodyValue: string, sourceUrlValue?: string | null): string {
  const title = officialNoticeTitle(titleValue) || '大学からの学事連絡';
  const summary = officialNoticeSummary(bodyValue, title);
  const sourceUrl = officialNoticeUrl(sourceUrlValue);
  return [
    `【学事・教務通知】${title}`,
    summary,
    sourceUrl,
  ].filter(Boolean).join('\n');
}

function extractOfficialNoticeParts(message: OfficialNoticeMessageLike): { title: string; body: string; url: string } {
  const lines = message.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const title = officialNoticeTitle(lines[0] ?? '');
  const url = officialNoticeUrl(message.text);
  const body = lines.slice(1).filter((line) => !/https?:\/\//i.test(line)).join(' ');
  return { title, body, url };
}

function officialNoticeIdentityKeys(message: OfficialNoticeMessageLike): string[] {
  const { title, url } = extractOfficialNoticeParts(message);
  const keys: string[] = [];
  if (url) {
    try {
      const parsed = new URL(url);
      parsed.hash = '';
      parsed.hostname = parsed.hostname.toLowerCase();
      parsed.pathname = parsed.pathname.replace(/\/$/, '') || '/';
      keys.push(`url:${parsed.toString()}`);
    } catch {
      keys.push(`url:${url.trim().replace(/\/$/, '').toLowerCase()}`);
    }
  }
  const titleKey = title.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  if (titleKey) keys.push(`title:${titleKey}`);
  return keys;
}

function officialNoticeQuality(message: OfficialNoticeMessageLike): number {
  const { body, url } = extractOfficialNoticeParts(message);
  return (url ? 500 : 0) + Math.min(300, body.length);
}

/** Rewrites legacy messages to the single channel format, filters PR, and collapses URL/title duplicates. */
export function normalizeOfficialNoticeMessages<T extends OfficialNoticeMessageLike>(messages: T[]): T[] {
  const normalized: T[] = [];
  const byIdentity = new Map<string, number>();

  for (const original of messages) {
    if (original.id?.startsWith('uni_notice_init_')) {
      normalized.push(original);
      continue;
    }
    if (!original.id?.startsWith('uni_notice_')) {
      continue;
    }

    const parts = extractOfficialNoticeParts(original);
    if (!isAcademicNoticeChannelRelevant(parts.title, parts.body)) continue;
    const message = {
      ...original,
      text: formatOfficialNoticeText(parts.title, parts.body, parts.url),
    };
    const identityKeys = officialNoticeIdentityKeys(message);
    const previousIndex = identityKeys.map((key) => byIdentity.get(key)).find((index) => index !== undefined);
    if (previousIndex === undefined) {
      for (const key of identityKeys) byIdentity.set(key, normalized.length);
      normalized.push(message);
      continue;
    }
    if (officialNoticeQuality(message) > officialNoticeQuality(normalized[previousIndex])) {
      normalized[previousIndex] = message;
    }
    for (const key of identityKeys) byIdentity.set(key, previousIndex);
  }

  return normalized;
}

export function mergeOfficialNoticeMessages<T extends OfficialNoticeMessageLike>(existing: T[], incoming: T[]): T[] {
  return normalizeOfficialNoticeMessages([...existing, ...incoming]);
}

export function isLiveUniversityNoticeRelevant(row: LiveUniversityNoticeRow): boolean {
  const categoryLabel = row.notice_type === 'cancelled'
    ? '休講'
    : row.notice_type === 'makeup'
      ? '補講'
      : row.notice_type === 'room_change'
        ? '教室変更'
        : '';
  return isAcademicNoticeChannelRelevant(`${categoryLabel} ${row.course_title}`, row.detail);
}

export function isMandatoryUniversityNoticeThread(thread: Pick<DmThread, 'id' | 'category'>): boolean {
  return thread.category === '公式・通知' || thread.id === MANDATORY_UNI_NOTICE_THREAD_ID;
}

/**
 * Strips demo-only seed threads while preserving the mandatory university official notice
 * thread (`dm5`) and database-backed `uni_notice_*` messages already received.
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
    base = [
      ...filteredThreads,
      {
        ...prevOfficial,
        messages: prevOfficial.messages,
      },
    ];
  } else if (filteredHasOfficial) {
    // Merge live database notice messages from previousThreads into the official thread.
    base = filteredThreads.map((t) => {
      if (!isMandatoryUniversityNoticeThread(t) || !prevOfficial) return t;
      const existingIds = new Set(t.messages.map((m) => m.id).filter(Boolean));
      const existingTexts = new Set(t.messages.map((m) => m.text));
      const liveExtras = prevOfficial.messages.filter(
        (m) =>
          m.id?.startsWith('uni_notice_') && !m.id.startsWith('uni_notice_init_') &&
          (!m.id || !existingIds.has(m.id)) &&
          !existingTexts.has(m.text)
      );
      if (liveExtras.length === 0) return t;
      return {
        ...t,
        messages: mergeOfficialNoticeMessages(t.messages, liveExtras),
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
    const existingWelcome = existing.messages.find((m) => m.id === `uni_notice_init_${getUniversityId(uni)}`);
    const welcomeMessage: ChatMessage = existingWelcome
      ? {
          ...existingWelcome,
          text: welcomeText,
          ...(existingWelcome.createdAtIso ? {} : { createdAtIso: welcomeIso, time: welcomeTime }),
        }
      : {
          id: `uni_notice_init_${getUniversityId(uni)}`,
          from: 'them',
          text: welcomeText,
          time: welcomeTime,
          createdAtIso: welcomeIso,
        };
    const databaseMessages = normalizeOfficialNoticeMessages(existing.messages.filter(
      (m) => m.id?.startsWith('uni_notice_') && !m.id.startsWith('uni_notice_init_')
    ));
    const nextMessages = [welcomeMessage, ...databaseMessages];
    if (
      existing.messages.length === nextMessages.length &&
      existing.messages.every((message, index) => message.id === nextMessages[index]?.id && message.text === nextMessages[index]?.text) &&
      existing.name === titleName &&
      existing.sub === subText &&
      existing.officialTier === nextTier
    ) {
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
  const detailWithoutUrl = (row.detail ?? '').replace(/https?:\/\/[^\s]+/gi, '').trim();
  const cleanTitle = row.course_title?.trim() || detailWithoutUrl.split(/\r?\n/)[0]?.trim() || '大学からのお知らせ';
  const cleanUrl = officialNoticeUrl(row.source_url) || officialNoticeUrl(row.detail);
  const text = formatOfficialNoticeText(cleanTitle, detailWithoutUrl, cleanUrl);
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

export function formatUniversityNoticeToMessage(
  row: {
    id: string;
    university_id: string;
    title: string;
    body?: string | null;
    source_url?: string | null;
    published_at?: string | null;
  },
  options?: { now?: Date | number }
): ChatMessage {
  const createdAtIso = row.published_at && Number.isFinite(Date.parse(row.published_at))
    ? new Date(row.published_at).toISOString()
    : new Date(options?.now ?? Date.now()).toISOString();
  const sourceUrl = row.source_url?.trim();
  return {
    id: `uni_notice_university_${row.id}`,
    from: 'them',
    text: formatOfficialNoticeText(row.title, row.body ?? '', sourceUrl),
    time: formatChatBubbleTime(createdAtIso, null, { now: options?.now }),
    createdAtIso,
  };
}

/**
 * Loads recent university academic/cancel notices + checks official account verification status,
 * and subscribes to Supabase Realtime for continuous automatic delivery to all students at `uni`.
 */
export interface RemoteUniversityNoticeFeedRow {
  id: string;
  university_id: string;
  category: string;
  is_important?: boolean | null;
  title: string;
  body?: string | null;
  course_id?: string | null;
  course_title?: string | null;
  source_url?: string | null;
  campus_code?: string | null;
  expires_at?: string | null;
  published_at?: string | null;
  metadata?: Record<string, unknown> | null;
}

export function subscribeUniversityAcademicNotices(params: {
  uni: UniversityName;
  sinceIso?: string | null;
  enableRealtime?: boolean;
  onNoticesBatch: (messages: ChatMessage[]) => void;
  onCancelRowsLoaded?: (rows: LiveUniversityNoticeRow[], meta?: { isRealtimeInsert: boolean }) => void;
  onUniversityNoticesLoaded?: (rows: RemoteUniversityNoticeFeedRow[]) => void;
  onUniversityNoticeInserted?: (notice: {
    id: string;
    title: string;
    body: string;
    important: boolean;
    publishedAtIso?: string | null;
    sourceUrl?: string | null;
    campusCode?: string | null;
    expiresAtIso?: string | null;
    metadata?: Record<string, unknown> | null;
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
        const dmRows = (params.sinceIso
          ? rows.filter((r) => isNoticeAtOrAfterAnchor(r.created_at, params.sinceIso))
          : rows).filter(isLiveUniversityNoticeRelevant);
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

    // Load university-wide announcements & convenience notices from the same database source used by the notice feed.
    try {
      const fullQuery = await client
        .from('university_notices')
        .select('id,university_id,category,is_important,title,body,course_id,course_title,source_url,campus_code,expires_at,published_at,metadata')
        .eq('university_id', uniId)
        .order('published_at', { ascending: false })
        .limit(40);
      let rawData = fullQuery.data as RemoteUniversityNoticeFeedRow[] | null;
      if (fullQuery.error && /column|schema cache/i.test(fullQuery.error.message || '')) {
        const fallbackQuery = await client
          .from('university_notices')
          .select('id,university_id,category,is_important,title,body,course_id,course_title,source_url,campus_code,expires_at,published_at')
          .eq('university_id', uniId)
          .order('published_at', { ascending: false })
          .limit(40);
        rawData = (fallbackQuery.data as RemoteUniversityNoticeFeedRow[] | null) ?? null;
      }

      if (!cancelled && Array.isArray(rawData)) {
        params.onUniversityNoticesLoaded?.(rawData);
        const messages = rawData
          .filter((row) => row.category === 'university' && row.title)
          .filter((row) => isAcademicNoticeChannelRelevant(row.title, row.body))
          .filter((row) => isNoticeAtOrAfterAnchor(row.published_at, params.sinceIso))
          .slice(0, 12)
          .reverse()
          .map((row) => formatUniversityNoticeToMessage(row));
        if (messages.length > 0) params.onNoticesBatch(messages);
      }
    } catch {
      // Keep the official channel usable when the optional notice table is unavailable.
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
    .channel(`komanavi-uni-notices-${uniId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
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
          if (isNoticeAtOrAfterAnchor(rowCreatedIso, params.sinceIso) && isLiveUniversityNoticeRelevant(row)) {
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
          source_url?: string | null;
          campus_code?: string | null;
          expires_at?: string | null;
          metadata?: Record<string, unknown> | null;
        } | undefined;
        if (row?.id && row.title && row.category === 'university') {
          const publishedAtIso = row.published_at ?? new Date().toISOString();
          if (
            isNoticeAtOrAfterAnchor(publishedAtIso, params.sinceIso) &&
            isAcademicNoticeChannelRelevant(row.title, row.body)
          ) {
            params.onNoticesBatch([
              formatUniversityNoticeToMessage({
                id: String(row.id),
                university_id: uniId,
                title: row.title,
                body: row.body ?? '',
                source_url: row.source_url ?? null,
                published_at: publishedAtIso,
              }),
            ]);
          }
          params.onUniversityNoticeInserted?.({
            id: String(row.id),
            title: row.title,
            body: row.body ?? '',
            important: Boolean(row.is_important),
            publishedAtIso,
            sourceUrl: row.source_url ?? null,
            campusCode: row.campus_code ?? null,
            expiresAtIso: row.expires_at ?? null,
            metadata: row.metadata ?? null,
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
