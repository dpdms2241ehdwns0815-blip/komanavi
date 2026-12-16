'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UNIVERSITIES, UNIVERSITY_CAP_DEFAULTS, getUniversitySchoolColor } from '@/data/universities';
import {
  adminBanUser,
  adminClearDeletionCooldown,
  adminDeleteContentAndPurge,
  checkAccountDeletionCooldown,
  fetchSupportTickets,
  formatSupabaseAuthErrorJa,
  isSessionAdmin,
  updateSupportTicketStatus,
} from '@/lib/komanaviService';
import { TurnstileWidget, isTurnstileConfigured } from '@/components/TurnstileWidget';
import {
  SPRING_CURVE,
  classifySwipeVector,
  computeEdgeRubberBand,
  computeSpringSnapDuration,
  prefersReducedMotion,
} from '@/lib/gesturePhysics';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  fetchAdminFreshmanImage,
  fetchAdminFreshmanVerifications,
  reviewAdminFreshmanAdmission,
} from '@/lib/freshmanAdmission';
import type { FreshmanAdmissionVerificationRow, SupportTicketItem } from '@/types/komanavi';

type AdminTab = 'overview' | 'moderation' | 'tickets' | 'notices';

const ADMIN_TABS: ReadonlyArray<{ id: AdminTab; label: string }> = [
  { id: 'overview', label: '概要・会員' },
  { id: 'moderation', label: '通報・投稿管理' },
  { id: 'tickets', label: 'お問い合わせ' },
  { id: 'notices', label: 'お知らせ・監視' },
];

interface AdminOverviewMetrics {
  usersCount: number;
  recent24hUsersCount: number;
  selectedUniUsersCount: number;
  postsCount: number;
  openTicketsCount: number;
  pendingReportsCount: number;
}

interface AdminUserRow {
  id: string;
  university_id: string;
  nickname: string;
  faculty: string | null;
  grade: string | null;
  exp_points: number | null;
  created_at: string;
}

interface CrawlHealthRow {
  id: string;
  university_id: string;
  academic_year: string;
  status: string;
  crawled_count: number;
  synced_count: number;
  error_summary: string | null;
  created_at: string;
}

interface CircuitBreakerRow {
  university_id: string;
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  consecutive_failures: number;
  opened_until: string | null;
  last_error: string | null;
}

interface SecurityAuditRow {
  id: string;
  event_type: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
}

interface AdminNoticeRow {
  id: string;
  university_id: string;
  category: string;
  is_important: boolean;
  title: string;
  body: string;
  course_title?: string | null;
  source_url?: string | null;
  published_at: string;
}

interface AdminCancelNoticeRow {
  id: string;
  university_id: string;
  course_title: string;
  notice_type: string;
  target_date: string;
  period: number | null;
  detail: string | null;
  source_url?: string | null;
  created_at: string;
}

interface TakedownReportRow {
  id: string;
  university_id: string | null;
  category: string;
  target: string;
  detail: string;
  contact_email: string | null;
  status: 'pending' | 'resolved' | 'rejected';
  created_at: string;
}

interface ReportedPostRow {
  id: string;
  university_id?: string | null;
  title: string;
  body: string;
  author_id: string | null;
  images?: unknown;
  report_count: number;
  is_blinded: boolean;
  created_at: string;
}

interface ReportedFeedRow {
  id: string;
  university_id?: string | null;
  caption: string;
  photo_url?: string | null;
  photo_urls?: string[] | null;
  author_id: string | null;
  report_count: number;
  is_blinded: boolean;
  created_at: string;
}

interface ReportedGroupRow {
  id: string;
  university_id?: string | null;
  title: string;
  description: string;
  cover_image_url?: string | null;
  host_user_id: string | null;
  report_count: number;
  is_blinded: boolean;
  created_at: string;
}

interface StrikeProfileRow {
  user_id: string;
  nickname: string | null;
  university_id: string | null;
  strike_count: number;
  posting_restricted_until: string | null;
}

const NOTICE_TEMPLATES: Array<{
  label: string;
  category: 'transit' | 'university' | 'course' | 'cancel_notice';
  cancelType?: 'cancelled' | 'makeup' | 'room_change';
  important?: boolean;
  title: string;
  body: string;
  courseTitle?: string;
}> = [
  {
    label: '列車遅延',
    category: 'transit',
    important: true,
    title: 'JR・私鉄 列車遅延情報',
    body: '通学路線で一部運転見合わせ・遅延が発生しています。最新の運行状況をご確認ください。',
  },
  {
    label: '休講連絡',
    category: 'cancel_notice',
    cancelType: 'cancelled',
    courseTitle: '憲法Ⅰ',
    title: '',
    body: '担当教員の都合により本日の講義は休講となりました。補講日程は追って連絡します。',
  },
  {
    label: '補講案内',
    category: 'cancel_notice',
    cancelType: 'makeup',
    courseTitle: 'データ構造とアルゴリズム',
    title: '',
    body: '土曜日3限にて補講を実施します。履修者は出席確認を行ってください。',
  },
  {
    label: '教室変更',
    category: 'cancel_notice',
    cancelType: 'room_change',
    courseTitle: '英語プレゼンテーション',
    title: '',
    body: '本日の講義室はB棟302教室へ変更となりました。',
  },
  {
    label: '履修締切',
    category: 'university',
    important: true,
    title: '履修登録・修正期間の締切案内',
    body: '今学期の履修登録確定・修正期限が近づいています。時間割と単位上限（CAP）をご確認ください。',
  },
];

function getUniNameFromId(uniId: string): string {
  return UNIVERSITIES.find((u) => u.id === uniId)?.name ?? uniId;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [authorizedEmail, setAuthorizedEmail] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loginEmailInput, setLoginEmailInput] = useState('');
  const [loginPasswordInput, setLoginPasswordInput] = useState('');
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [adminTurnstileToken, setAdminTurnstileToken] = useState<string | null>(null);
  const [adminTurnstileReset, setAdminTurnstileReset] = useState(0);

  const [tabIdx, setTabIdx] = useState(0);
  const activeTab: AdminTab = ADMIN_TABS[tabIdx]?.id ?? 'overview';

  const [selectedAdminUniId, setSelectedAdminUniId] = useState<string>('ritsumei');
  const [uniPickerOpen, setUniPickerOpen] = useState(false);
  const [uniPickerSearch, setUniPickerSearch] = useState('');
  const [uniSearchQuery, setUniSearchQuery] = useState('');
  const [uniRegionFilter, setUniRegionFilter] = useState<string>('ALL');

  const [overviewMetrics, setOverviewMetrics] = useState<AdminOverviewMetrics>({
    usersCount: 0,
    recent24hUsersCount: 0,
    selectedUniUsersCount: 0,
    postsCount: 0,
    openTicketsCount: 0,
    pendingReportsCount: 0,
  });
  const [uniUserCounts, setUniUserCounts] = useState<Record<string, number>>({});
  const [uniNoticeCounts, setUniNoticeCounts] = useState<Record<string, number>>({});
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [freshmanVerifications, setFreshmanVerifications] = useState<FreshmanAdmissionVerificationRow[]>([]);
  const [freshmanFilter, setFreshmanFilter] = useState<'pending_review' | 'all'>('pending_review');
  const [freshmanImageMap, setFreshmanImageMap] = useState<Record<string, string>>({});
  const [freshmanImageLoadingId, setFreshmanImageLoadingId] = useState<string | null>(null);
  const [freshmanReviewingId, setFreshmanReviewingId] = useState<string | null>(null);
  const [freshmanRejectReasons, setFreshmanRejectReasons] = useState<Record<string, string>>({});
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userFilterAllUnis, setUserFilterAllUnis] = useState(false);
  const [crawlLogs, setCrawlLogs] = useState<CrawlHealthRow[]>([]);
  const [circuitBreakers, setCircuitBreakers] = useState<CircuitBreakerRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditRow[]>([]);
  const [cooldownEmailInput, setCooldownEmailInput] = useState('');
  const [cooldownLookupResult, setCooldownLookupResult] = useState<string | null>(null);
  const [cooldownBusy, setCooldownBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Moderation, Post Search & Strikes
  const [reportFilter, setReportFilter] = useState<'pending' | 'resolved' | 'rejected'>('pending');
  const [takedownRows, setTakedownRows] = useState<TakedownReportRow[]>([]);
  const [flaggedPosts, setFlaggedPosts] = useState<ReportedPostRow[]>([]);
  const [flaggedFeeds, setFlaggedFeeds] = useState<ReportedFeedRow[]>([]);
  const [flaggedGroups, setFlaggedGroups] = useState<ReportedGroupRow[]>([]);
  const [allPostsSearch, setAllPostsSearch] = useState('');
  const [searchedPosts, setSearchedPosts] = useState<ReportedPostRow[]>([]);
  const [strikeProfiles, setStrikeProfiles] = useState<StrikeProfileRow[]>([]);
  const [modBusyKey, setModBusyKey] = useState<string | null>(null);

  // Support Tickets
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [ticketFilter, setTicketFilter] = useState<'all' | SupportTicketItem['status']>('all');
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});

  // Live Notices
  const [noticeRows, setNoticeRows] = useState<AdminNoticeRow[]>([]);
  const [cancelNoticeRows, setCancelNoticeRows] = useState<AdminCancelNoticeRow[]>([]);
  const [noticeUniId, setNoticeUniId] = useState<string>('ritsumei');
  const [noticeCategory, setNoticeCategory] = useState<'transit' | 'university' | 'course' | 'cancel_notice'>('university');
  const [noticeCancelType, setNoticeCancelType] = useState<'cancelled' | 'makeup' | 'room_change'>('cancelled');
  const [noticeImportant, setNoticeImportant] = useState(false);
  const [noticeCourseTitle, setNoticeCourseTitle] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeSourceUrl, setNoticeSourceUrl] = useState('');
  const [publishingNotice, setPublishingNotice] = useState(false);
  const [hasLiveJwt, setHasLiveJwt] = useState(false);

  // Horizontal Swipe Gesture Refs (4 tabs -> 25% per slide)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const tabPillsRef = useRef<HTMLDivElement | null>(null);
  const tabPillBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pillDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, pointerId: null, startX: 0, startScrollLeft: 0, moved: false });
  const didSwipeDragRef = useRef(false);
  const wheelSwipeRef = useRef<{ dx: number; lastTs: number; cooldownUntil: number }>({
    dx: 0,
    lastTs: 0,
    cooldownUntil: 0,
  });
  const swipeRef = useRef<{
    active: boolean;
    mode: 'idle' | 'pending' | 'horizontal' | 'vertical';
    source: 'touch' | 'pointer' | null;
    pointerId: number | null;
    sx: number;
    sy: number;
    dx: number;
    t0: number;
    frameW: number;
  }>({
    active: false,
    mode: 'idle',
    source: null,
    pointerId: null,
    sx: 0,
    sy: 0,
    dx: 0,
    t0: 0,
    frameW: 360,
  });

  const switchTab = useCallback((next: AdminTab | number, durationMs = 300) => {
    const idx = typeof next === 'number' ? next : ADMIN_TABS.findIndex((t) => t.id === next);
    const clamped = Math.max(0, Math.min(ADMIN_TABS.length - 1, idx));
    setTabIdx(clamped);
    if (trackRef.current) {
      const safeDur = Math.max(180, Math.min(360, Math.round(durationMs)));
      trackRef.current.style.transition = prefersReducedMotion() ? 'none' : `transform ${safeDur}ms ${SPRING_CURVE}`;
      trackRef.current.style.transform = `translate3d(${-clamped * 25}%, 0, 0)`;
    }
  }, []);

  useEffect(() => {
    const btn = tabPillBtnRefs.current[tabIdx];
    if (btn) {
      btn.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [tabIdx]);

  const showSuccess = useCallback((text: string) => {
    setFeedback({ type: 'success', text });
  }, []);

  const showError = useCallback((text: string) => {
    setFeedback({ type: 'error', text });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawTab = new URLSearchParams(window.location.search).get('tab')?.trim().toLowerCase();
    if (!rawTab) return;
    const tabMap: Record<string, AdminTab> = {
      members: 'overview',
      overview: 'overview',
      reports: 'moderation',
      moderation: 'moderation',
      tickets: 'tickets',
      notices: 'notices',
    };
    const target = tabMap[rawTab];
    if (target) {
      switchTab(target, 0);
    }
  }, [switchTab]);

  useEffect(() => {
    const checkMasterSession = async () => {
      try {
        if (!isSupabaseConfigured || !supabase) return;
        const { data, error } = await supabase.auth.getUser();
        const email = data.user?.email ?? '';
        if (!error && email && isSessionAdmin(data.user)) {
          setAuthorizedEmail(email);
          setHasLiveJwt(true);
        }
      } finally {
        setAuthChecked(true);
      }
    };
    void checkMasterSession();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawTab = new URLSearchParams(window.location.search).get('tab')?.trim().toLowerCase();
    if (!rawTab) return;
    if (rawTab === 'reports' || rawTab === 'moderation') switchTab('moderation', 180);
    else if (rawTab === 'tickets') switchTab('tickets', 180);
    else if (rawTab === 'notices') switchTab('notices', 180);
    else if (rawTab === 'members' || rawTab === 'overview') switchTab('overview', 180);
  }, [switchTab]);

  const loadOverviewAndUsers = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    setLoading(true);
    try {
      const yesterdayIso = new Date(Date.now() - 24 * 3600_000).toISOString();
      let uQuery = supabase
        .from('users')
        .select('id, university_id, nickname, faculty, grade, exp_points, created_at')
        .order('created_at', { ascending: false })
        .limit(80);
      if (!userFilterAllUnis) {
        uQuery = uQuery.eq('university_id', selectedAdminUniId);
      }
      if (userSearchQuery.trim()) {
        uQuery = uQuery.ilike('nickname', `%${userSearchQuery.trim()}%`);
      }

      const [
        usersHead,
        recentUsersHead,
        selectedUniHead,
        postsHead,
        ticketsHead,
        reportsHead,
        userRowsRes,
        noticeRowsRes,
        uRes,
        freshmanRows,
      ] = await Promise.all([
        supabase.from('users').select('id', { count: 'exact', head: true }),
        supabase.from('users').select('id', { count: 'exact', head: true }).gte('created_at', yesterdayIso),
        supabase.from('users').select('id', { count: 'exact', head: true }).eq('university_id', selectedAdminUniId),
        supabase.from('posts').select('id', { count: 'exact', head: true }),
        supabase.from('user_support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
        supabase.from('content_takedown_reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('users').select('university_id').limit(2000),
        supabase.from('university_notices').select('university_id').limit(2000),
        uQuery,
        fetchAdminFreshmanVerifications(freshmanFilter),
      ]);

      const uCounts: Record<string, number> = {};
      for (const r of (userRowsRes.data ?? []) as Array<{ university_id?: string | null }>) {
        if (r.university_id) uCounts[r.university_id] = (uCounts[r.university_id] ?? 0) + 1;
      }
      setUniUserCounts(uCounts);

      const nCounts: Record<string, number> = {};
      for (const r of (noticeRowsRes.data ?? []) as Array<{ university_id?: string | null }>) {
        if (r.university_id) nCounts[r.university_id] = (nCounts[r.university_id] ?? 0) + 1;
      }
      setUniNoticeCounts(nCounts);

      const totalCount =
        typeof usersHead.count === 'number'
          ? usersHead.count
          : Object.values(uCounts).reduce((sum, n) => sum + n, 0);
      const selectedCount =
        typeof selectedUniHead.count === 'number'
          ? selectedUniHead.count
          : uCounts[selectedAdminUniId] ?? 0;

      setOverviewMetrics({
        usersCount: totalCount,
        recent24hUsersCount: recentUsersHead.count ?? 0,
        selectedUniUsersCount: selectedCount,
        postsCount: postsHead.count ?? 0,
        openTicketsCount: ticketsHead.count ?? 0,
        pendingReportsCount: reportsHead.count ?? 0,
      });
      setAdminUsers((uRes.data as AdminUserRow[] | null) ?? []);
      setFreshmanVerifications(freshmanRows);
    } finally {
      setLoading(false);
    }
  }, [selectedAdminUniId, userFilterAllUnis, userSearchQuery, freshmanFilter]);

  const handleLoadFreshmanImage = async (verificationId: string) => {
    setFreshmanImageLoadingId(verificationId);
    const res = await fetchAdminFreshmanImage(verificationId);
    setFreshmanImageLoadingId(null);
    if (!res.ok || !res.dataUrl) {
      showError(res.error ?? '合格通知書画像を取得できませんでした。');
      return;
    }
    setFreshmanImageMap((prev) => ({ ...prev, [verificationId]: res.dataUrl! }));
  };

  const handleReviewFreshman = async (verificationId: string, decision: 'approved' | 'rejected') => {
    setFreshmanReviewingId(verificationId);
    const res = await reviewAdminFreshmanAdmission({
      verificationId,
      decision,
      rejectReason: decision === 'rejected' ? freshmanRejectReasons[verificationId] : undefined,
    });
    setFreshmanReviewingId(null);
    if (!res.ok) {
      showError(res.error ?? '審査結果の反映に失敗しました。');
      return;
    }
    setFreshmanImageMap((prev) => {
      const next = { ...prev };
      delete next[verificationId];
      return next;
    });
    showSuccess(
      decision === 'approved'
        ? '合格通知書を承認し、原本画像を即時破棄キューへ投入しました。'
        : '合格通知書を却下し、原本画像を即時破棄キューへ投入しました。'
    );
    await loadOverviewAndUsers();
  };

  const loadModeration = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setTakedownRows([]);
      setFlaggedPosts([]);
      setFlaggedFeeds([]);
      setFlaggedGroups([]);
      setSearchedPosts([]);
      setStrikeProfiles([]);
      return;
    }
    setLoading(true);
    try {
      let postSearchQuery = supabase
        .from('posts')
        .select('id, university_id, title, body, author_id, images, report_count, is_blinded, created_at')
        .eq('university_id', selectedAdminUniId)
        .order('created_at', { ascending: false })
        .limit(40);
      const cleanPostSearch = allPostsSearch.trim();
      if (cleanPostSearch) {
        postSearchQuery = postSearchQuery.or(
          `title.ilike.%${cleanPostSearch}%,body.ilike.%${cleanPostSearch}%`
        );
      }

      const [tdRes, postRes, feedRes, groupRes, searchRes, profRes] = await Promise.all([
        supabase
          .from('content_takedown_reports')
          .select('id, university_id, category, target_ref, detail, contact_email, status, created_at')
          .eq('status', reportFilter)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('posts')
          .select('id, university_id, title, body, author_id, images, report_count, is_blinded, created_at')
          .or('is_blinded.eq.true,report_count.gte.1')
          .order('report_count', { ascending: false })
          .limit(40),
        supabase
          .from('campus_feed_posts')
          .select('id, university_id, caption, photo_url, photo_urls, author_id, report_count, is_blinded, created_at')
          .or('is_blinded.eq.true,report_count.gte.1')
          .order('report_count', { ascending: false })
          .limit(40),
        supabase
          .from('campus_groups')
          .select('id, university_id, title, description, cover_image_url, host_user_id, report_count, is_blinded, created_at')
          .or('is_blinded.eq.true,report_count.gte.1')
          .order('report_count', { ascending: false })
          .limit(40),
        postSearchQuery,
        supabase
          .from('student_profiles')
          .select('user_id, nickname, university_id, strike_count, posting_restricted_until')
          .gt('strike_count', 0)
          .order('strike_count', { ascending: false })
          .limit(40),
      ]);

      const mappedTd: TakedownReportRow[] = ((tdRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        university_id: r.university_id ? String(r.university_id) : null,
        category: String(r.category ?? 'その他'),
        target: String(r.target_ref ?? r.target ?? ''),
        detail: String(r.detail ?? ''),
        contact_email: r.contact_email ? String(r.contact_email) : null,
        status: String(r.status ?? 'pending') as TakedownReportRow['status'],
        created_at: String(r.created_at ?? new Date().toISOString()),
      }));
      setTakedownRows(mappedTd);
      setFlaggedPosts((postRes.data as ReportedPostRow[] | null) ?? []);
      setFlaggedFeeds((feedRes.data as ReportedFeedRow[] | null) ?? []);
      setFlaggedGroups((groupRes.data as ReportedGroupRow[] | null) ?? []);
      setSearchedPosts((searchRes.data as ReportedPostRow[] | null) ?? []);
      setStrikeProfiles((profRes.data as StrikeProfileRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  }, [reportFilter, selectedAdminUniId, allPostsSearch]);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchSupportTickets();
      setTickets(list);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadNoticesAndSystem = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setNoticeRows([]);
      setCancelNoticeRows([]);
      return;
    }
    setLoading(true);
    try {
      let nQuery = supabase
        .from('university_notices')
        .select('id, university_id, category, is_important, title, body, course_title, source_url, published_at')
        .order('published_at', { ascending: false })
        .limit(40);
      let cQuery = supabase
        .from('university_cancel_notices')
        .select('id, university_id, course_title, notice_type, target_date, period, detail, source_url, created_at')
        .order('created_at', { ascending: false })
        .limit(40);
      if (noticeUniId !== 'ALL') {
        nQuery = nQuery.eq('university_id', noticeUniId);
        cQuery = cQuery.eq('university_id', noticeUniId);
      }
      const [nRes, cRes, crawlRes, cbRes, auditRes] = await Promise.all([
        nQuery,
        cQuery,
        supabase
          .from('crawl_health_logs')
          .select('id, university_id, academic_year, status, crawled_count, synced_count, error_summary, created_at')
          .order('created_at', { ascending: false })
          .limit(25),
        supabase
          .from('university_circuit_breakers')
          .select('university_id, state, consecutive_failures, opened_until, last_error')
          .order('consecutive_failures', { ascending: false })
          .limit(30),
        supabase
          .from('security_audit_logs')
          .select('id, event_type, target_type, target_id, created_at')
          .order('created_at', { ascending: false })
          .limit(25),
      ]);
      if (nRes.error) showError(`お知らせの取得に失敗しました: ${nRes.error.message}`);
      setNoticeRows((nRes.data as AdminNoticeRow[] | null) ?? []);
      setCancelNoticeRows((cRes.data as AdminCancelNoticeRow[] | null) ?? []);
      setCrawlLogs((crawlRes.data as CrawlHealthRow[] | null) ?? []);
      setCircuitBreakers((cbRes.data as CircuitBreakerRow[] | null) ?? []);
      setAuditLogs((auditRes.data as SecurityAuditRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  }, [noticeUniId, showError]);

  const refreshAllSections = useCallback(async () => {
    await Promise.all([
      loadOverviewAndUsers(),
      loadModeration(),
      loadTickets(),
      loadNoticesAndSystem(),
    ]);
    showSuccess('最新データに同期しました。');
  }, [loadOverviewAndUsers, loadModeration, loadTickets, loadNoticesAndSystem, showSuccess]);

  const openAppForUniversity = (uniId: string) => {
    const cleanId = uniId || 'ritsumei';
    try {
      window.sessionStorage.setItem('komanavi_admin_preview_uni', cleanId);
    } catch {
      // Ignore sessionStorage block
    }
    router.push(`/?admin_uni=${encodeURIComponent(cleanId)}`);
  };

  const handleResetCircuitBreaker = async (uniId: string) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase
      .from('university_circuit_breakers')
      .update({ state: 'CLOSED', consecutive_failures: 0, opened_until: null, last_error: null })
      .eq('university_id', uniId);
    if (error) {
      showError(`ブレーカー解除に失敗しました: ${error.message}`);
      return;
    }
    setCircuitBreakers((prev) =>
      prev.map((c) =>
        c.university_id === uniId ? { ...c, state: 'CLOSED', consecutive_failures: 0, opened_until: null, last_error: null } : c
      )
    );
    showSuccess(`${uniId} のサーキットブレーカーを CLOSED にリセットしました。`);
  };

  const handleSignOutAdmin = async () => {
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    setAuthorizedEmail(null);
    setHasLiveJwt(false);
    setLoginPasswordInput('');
  };

  useEffect(() => {
    if (!authorizedEmail) return;
    setFeedback(null);
    if (activeTab === 'overview') void loadOverviewAndUsers();
    else if (activeTab === 'moderation') void loadModeration();
    else if (activeTab === 'tickets') void loadTickets();
    else if (activeTab === 'notices') void loadNoticesAndSystem();
  }, [
    authorizedEmail,
    activeTab,
    selectedAdminUniId,
    loadOverviewAndUsers,
    loadModeration,
    loadTickets,
    loadNoticesAndSystem,
  ]);

  const handleMasterSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMessage(null);
    if (!isSupabaseConfigured || !supabase) {
      setAuthMessage('サーバー認証が未設定のため管理コンソールにアクセスできません。');
      return;
    }
    const trimmed = loginEmailInput.trim().toLowerCase();
    const password = loginPasswordInput.trim();
    if (!trimmed || !password) {
      setAuthMessage('メールアドレスとパスワードを入力してください。');
      return;
    }
    if (isTurnstileConfigured() && !adminTurnstileToken) {
      setAuthMessage('セキュリティ確認（CAPTCHA）の完了をお待ちください。');
      return;
    }
    setAuthBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmed,
        password,
        ...(adminTurnstileToken ? { options: { captchaToken: adminTurnstileToken } } : {}),
      });
      if (error) {
        if (isTurnstileConfigured()) {
          setAdminTurnstileToken(null);
          setAdminTurnstileReset((n) => n + 1);
        }
        setAuthMessage(formatSupabaseAuthErrorJa(error.message, 'メールアドレスまたはパスワードが正しくありません。'));
        return;
      }
      if (!data.user?.email || !isSessionAdmin(data.user)) {
        if (data.user) {
          await supabase.auth.signOut().catch(() => {});
        }
        if (isTurnstileConfigured()) {
          setAdminTurnstileToken(null);
          setAdminTurnstileReset((n) => n + 1);
        }
        setAuthMessage('管理者権限がありません。');
        return;
      }
      setAuthorizedEmail(data.user.email);
      setHasLiveJwt(true);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleTakedownDecision = async (id: string, nextStatus: 'resolved' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase
      .from('content_takedown_reports')
      .update({ status: nextStatus, resolved_at: new Date().toISOString() })
      .eq('id', id);
    if (error) {
      showError(`権利申告の更新に失敗しました: ${error.message}`);
      return;
    }
    setTakedownRows((prev) => prev.filter((r) => r.id !== id));
    showSuccess(nextStatus === 'resolved' ? '権利申告を対応済みにしました。' : '権利申告を却下しました。');
  };

  const handleTogglePostBlind = async (postId: string, nextBlind: boolean) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase.from('posts').update({ is_blinded: nextBlind }).eq('id', postId);
    if (error) {
      showError(`投稿状態の更新に失敗しました: ${error.message}`);
      return;
    }
    setFlaggedPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, is_blinded: nextBlind } : p)));
    setSearchedPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, is_blinded: nextBlind } : p)));
    showSuccess(nextBlind ? '投稿を非表示（ブラインド）にしました。' : '投稿のブラインドを解除しました。');
  };

  const handleDeletePost = async (postId: string) => {
    await handleDeleteContentAndPurge('post', postId);
  };

  const handleToggleFeedBlind = async (feedId: string, nextBlind: boolean) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase.from('campus_feed_posts').update({ is_blinded: nextBlind }).eq('id', feedId);
    if (error) {
      showError(`フィード状態の更新に失敗しました: ${error.message}`);
      return;
    }
    setFlaggedFeeds((prev) => prev.map((f) => (f.id === feedId ? { ...f, is_blinded: nextBlind } : f)));
    showSuccess(nextBlind ? 'フィード投稿を非表示にしました。' : 'フィード投稿のブラインドを解除しました。');
  };

  const handleToggleGroupBlind = async (groupId: string, nextBlind: boolean) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase.from('campus_groups').update({ is_blinded: nextBlind }).eq('id', groupId);
    if (error) {
      showError(`募集状態の更新に失敗しました: ${error.message}`);
      return;
    }
    setFlaggedGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, is_blinded: nextBlind } : g)));
    showSuccess(nextBlind ? '募集投稿を非表示にしました。' : '募集投稿のブラインドを解除しました。');
  };

  const handleDeleteContentAndPurge = async (
    targetType: 'post' | 'feed' | 'group',
    targetId: string
  ) => {
    const busyId = `del:${targetType}:${targetId}`;
    setModBusyKey(busyId);
    try {
      const res = await adminDeleteContentAndPurge({ targetType, targetId });
      if (!res.ok) {
        showError(res.error || '削除に失敗しました。');
        return;
      }
      if (targetType === 'post') {
        setFlaggedPosts((prev) => prev.filter((p) => p.id !== targetId));
        setSearchedPosts((prev) => prev.filter((p) => p.id !== targetId));
      } else if (targetType === 'feed') {
        setFlaggedFeeds((prev) => prev.filter((f) => f.id !== targetId));
      } else if (targetType === 'group') {
        setFlaggedGroups((prev) => prev.filter((g) => g.id !== targetId));
      }
      showSuccess(
        `コンテンツと関連画像を削除しました（R2キュー ${res.queuedCount ?? 0}件 / 即時削除 ${res.purgedCount ?? 0}件）。`
      );
    } finally {
      setModBusyKey(null);
    }
  };

  const handleBanUser = async (
    userId: string,
    alsoDeleteContent?: { targetType: 'post' | 'feed' | 'group'; targetId: string }
  ) => {
    if (!userId) return;
    const busyId = `ban:${userId}:${alsoDeleteContent?.targetId ?? 'only'}`;
    setModBusyKey(busyId);
    try {
      const res = await adminBanUser({
        userId,
        reason: 'admin_console_1tap_ban',
        alsoDeleteContent,
      });
      if (!res.ok) {
        showError(res.error || '永久BANに失敗しました。');
        return;
      }
      if (alsoDeleteContent) {
        if (alsoDeleteContent.targetType === 'post') {
          setFlaggedPosts((prev) => prev.filter((p) => p.id !== alsoDeleteContent.targetId));
          setSearchedPosts((prev) => prev.filter((p) => p.id !== alsoDeleteContent.targetId));
        } else if (alsoDeleteContent.targetType === 'feed') {
          setFlaggedFeeds((prev) => prev.filter((f) => f.id !== alsoDeleteContent.targetId));
        } else if (alsoDeleteContent.targetType === 'group') {
          setFlaggedGroups((prev) => prev.filter((g) => g.id !== alsoDeleteContent.targetId));
        }
      }
      await loadModeration();
      showSuccess(
        alsoDeleteContent
          ? '対象コンテンツ・R2画像を完全削除し、作成者を永久停止（BAN）しました。'
          : '対象アカウントを永久停止（BAN）しました。'
      );
    } finally {
      setModBusyKey(null);
    }
  };

  const handleAddUserStrike = async (userId: string) => {
    if (!isSupabaseConfigured || !supabase || !userId) return;
    const { data: existing, error: fetchErr } = await supabase
      .from('student_profiles')
      .select('strike_count')
      .eq('user_id', userId)
      .maybeSingle();
    if (fetchErr) {
      showError(`警告情報の取得に失敗しました: ${fetchErr.message}`);
      return;
    }
    const nextCount = Number(existing?.strike_count ?? 0) + 1;
    const restrictedUntil =
      nextCount >= 3 ? new Date(Date.now() + 7 * 86400_000).toISOString() : null;
    const { error: upErr } = await supabase
      .from('student_profiles')
      .update({ strike_count: nextCount, ...(restrictedUntil ? { posting_restricted_until: restrictedUntil } : {}) })
      .eq('user_id', userId);
    if (upErr) {
      showError(`警告ストライク付与に失敗しました: ${upErr.message}`);
      return;
    }
    await loadModeration();
    showSuccess(
      nextCount >= 3
        ? `警告ストライクを付与しました（合計 ${nextCount}回 · 7日間投稿制限適用）。`
        : `警告ストライクを付与しました（合計 ${nextCount}回）。`
    );
  };

  const handleResetStrikes = async (userId: string) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase
      .from('student_profiles')
      .update({ strike_count: 0, posting_restricted_until: null })
      .eq('user_id', userId);
    if (error) {
      showError(`ストライク解除に失敗しました: ${error.message}`);
      return;
    }
    setStrikeProfiles((prev) => prev.filter((u) => u.user_id !== userId));
    showSuccess('ユーザーの警告ストライクを解除しました。');
  };

  const handleUpdateTicket = async (
    ticketId: string,
    nextStatus: SupportTicketItem['status']
  ) => {
    const note = ticketNotes[ticketId] ?? '';
    await updateSupportTicketStatus({
      ticketId,
      status: nextStatus,
      adminNote: note || undefined,
    });
    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticketId ? { ...t, status: nextStatus, adminNote: note || t.adminNote } : t
      )
    );
    showSuccess('問い合わせステータスを更新しました。');
  };

  const handlePublishNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured || !supabase) return;
    if (!hasLiveJwt) {
      showError('Supabase Authの管理者JWTセッションが必要です。');
      return;
    }
    if (!noticeTitle.trim() && noticeCategory !== 'cancel_notice') return;
    if (noticeCategory === 'cancel_notice' && !noticeCourseTitle.trim()) return;

    setPublishingNotice(true);
    try {
      const targetIds = noticeUniId === 'ALL' ? UNIVERSITIES.map((u) => u.id) : [noticeUniId];
      const todayJst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

      if (noticeCategory === 'cancel_notice') {
        const rows = targetIds.map((uid) => ({
          university_id: uid,
          course_title: noticeCourseTitle.trim(),
          notice_type: noticeCancelType,
          target_date: todayJst,
          period: 0,
          detail: noticeBody.trim() || noticeTitle.trim() || noticeCourseTitle.trim(),
          source_url: noticeSourceUrl.trim() || null,
        }));
        const { error } = await supabase
          .from('university_cancel_notices')
          .upsert(rows, { onConflict: 'university_id,course_title,target_date,period' });
        if (error) {
          showError(`休講・補講通知の配信に失敗しました: ${error.message}`);
          return;
        }
        showSuccess(`${targetIds.length}校へ休講・補講通知（${noticeCourseTitle.trim()}）を配信しました。`);
      } else {
        const rows = targetIds.map((uid) => ({
          university_id: uid,
          category: noticeCategory,
          is_important: noticeImportant,
          title: noticeTitle.trim(),
          body: noticeBody.trim() || noticeTitle.trim(),
          course_title: noticeCategory === 'course' ? noticeCourseTitle.trim() || null : null,
          source_url: noticeSourceUrl.trim() || null,
        }));
        const { error } = await supabase.from('university_notices').insert(rows);
        if (error) {
          showError(`お知らせの配信に失敗しました: ${error.message}`);
          return;
        }
        showSuccess(`${targetIds.length}校へお知らせ（${noticeCategory}）を配信しました。`);
      }

      setNoticeTitle('');
      setNoticeBody('');
      setNoticeCourseTitle('');
      setNoticeSourceUrl('');
      await loadNoticesAndSystem();
    } finally {
      setPublishingNotice(false);
    }
  };

  const handleDeleteHomeNotice = async (id: string) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase.from('university_notices').delete().eq('id', id);
    if (error) {
      showError(`削除に失敗しました: ${error.message}`);
      return;
    }
    setNoticeRows((prev) => prev.filter((r) => r.id !== id));
    showSuccess('お知らせを削除しました。');
  };

  const handleDeleteCancelNotice = async (id: string) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase.from('university_cancel_notices').delete().eq('id', id);
    if (error) {
      showError(`削除に失敗しました: ${error.message}`);
      return;
    }
    setCancelNoticeRows((prev) => prev.filter((r) => r.id !== id));
    showSuccess('休講・学事通知を削除しました。');
  };

  const filteredTickets = useMemo(() => {
    if (ticketFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === ticketFilter);
  }, [tickets, ticketFilter]);

  const uniPickerList = useMemo(() => {
    const q = uniPickerSearch.trim().toLowerCase();
    if (!q) return UNIVERSITIES;
    return UNIVERSITIES.filter((u) =>
      [u.id, u.name, u.shortName, u.region, ...u.campusNames].some((v) => v.toLowerCase().includes(q))
    );
  }, [uniPickerSearch]);

  const selectGlobalUniversity = (uniId: string) => {
    setSelectedAdminUniId(uniId);
    setNoticeUniId(uniId);
    setUniPickerOpen(false);
    setUniPickerSearch('');
  };

  // Shared 4-tab horizontal swipe engine (Touch + Pointer/Mouse + Wheel)
  const beginSwipe = (source: 'touch' | 'pointer', clientX: number, clientY: number, target: HTMLElement | null, pointerId: number | null) => {
    if (uniPickerOpen) return;
    if (target?.closest('input, textarea, select, option, [data-no-admin-swipe="true"]')) return;
    const hScroller = target?.closest('.overflow-x-auto') as HTMLElement | null;
    if (hScroller && hScroller.scrollWidth > hScroller.clientWidth + 4) return;
    swipeRef.current = {
      active: true,
      mode: 'pending',
      source,
      pointerId,
      sx: clientX,
      sy: clientY,
      dx: 0,
      t0: Date.now(),
      frameW: viewportRef.current?.clientWidth || window.innerWidth || 360,
    };
  };

  const moveSwipe = useCallback((clientX: number, clientY: number) => {
    const st = swipeRef.current;
    if (!st.active) return;
    const dx = clientX - st.sx;
    const dy = clientY - st.sy;
    if (st.mode === 'pending') {
      const axis = classifySwipeVector(dx, dy, 12);
      if (axis === 'pending') return;
      if (axis === 'horizontal') {
        st.mode = 'horizontal';
        st.sx = clientX;
        st.t0 = Date.now();
        if (st.source === 'pointer') didSwipeDragRef.current = true;
        if (trackRef.current) {
          trackRef.current.style.transition = 'none';
          trackRef.current.style.willChange = 'transform';
        }
      } else {
        st.mode = 'vertical';
        st.active = false;
        return;
      }
    }
    if (st.mode !== 'horizontal') return;
    const rawDx = clientX - st.sx;
    const isEdge = (tabIdx === 0 && rawDx > 0) || (tabIdx === ADMIN_TABS.length - 1 && rawDx < 0);
    st.dx = isEdge ? computeEdgeRubberBand(rawDx, 68) : rawDx;
    if (trackRef.current) {
      const pctDelta = (st.dx / Math.max(1, st.frameW)) * 25;
      trackRef.current.style.transition = 'none';
      trackRef.current.style.transform = `translate3d(${-tabIdx * 25 + pctDelta}%, 0, 0)`;
    }
  }, [tabIdx]);

  const endSwipe = useCallback((cancelled = false) => {
    const st = swipeRef.current;
    if (!st.active) return;
    const wasH = st.mode === 'horizontal';
    const wasPointer = st.source === 'pointer';
    st.active = false;
    st.mode = 'idle';
    st.source = null;
    st.pointerId = null;
    if (!wasH) {
      if (wasPointer) didSwipeDragRef.current = false;
      return;
    }
    if (wasPointer) {
      window.setTimeout(() => {
        didSwipeDragRef.current = false;
      }, 80);
    }
    if (cancelled) {
      switchTab(tabIdx);
      return;
    }
    const frameW = Math.max(1, st.frameW || 360);
    const dt = Math.max(1, Date.now() - st.t0);
    const velocity = Math.abs(st.dx) / dt;
    const threshold = Math.max(42, frameW * 0.14);
    const fastFlick = Math.abs(st.dx) >= 20 && velocity >= 0.25;
    const remainingPx = Math.max(60, frameW - Math.abs(st.dx));
    const snapMs = computeSpringSnapDuration(remainingPx, velocity, 200, 340);
    if ((st.dx < -threshold || (st.dx < 0 && fastFlick)) && tabIdx < ADMIN_TABS.length - 1) {
      switchTab(tabIdx + 1, snapMs);
    } else if ((st.dx > threshold || (st.dx > 0 && fastFlick)) && tabIdx > 0) {
      switchTab(tabIdx - 1, snapMs);
    } else {
      switchTab(tabIdx, snapMs);
    }
  }, [switchTab, tabIdx]);

  useEffect(() => {
    const onWinPointerMove = (e: PointerEvent) => {
      const st = swipeRef.current;
      if (st.active && st.source === 'pointer' && st.pointerId === e.pointerId) {
        moveSwipe(e.clientX, e.clientY);
      }
      const p = pillDragRef.current;
      if (p.active && p.pointerId === e.pointerId && tabPillsRef.current) {
        const dx = e.clientX - p.startX;
        if (Math.abs(dx) > 5) p.moved = true;
        tabPillsRef.current.scrollLeft = p.startScrollLeft - dx;
      }
    };
    const onWinPointerUp = (e: PointerEvent) => {
      const st = swipeRef.current;
      if (st.active && st.source === 'pointer' && st.pointerId === e.pointerId) {
        endSwipe(e.type === 'pointercancel');
      }
      const p = pillDragRef.current;
      if (p.active && p.pointerId === e.pointerId) {
        p.active = false;
        p.pointerId = null;
        if (p.moved) {
          window.setTimeout(() => {
            pillDragRef.current.moved = false;
          }, 80);
        }
      }
    };
    window.addEventListener('pointermove', onWinPointerMove, { passive: true });
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('pointercancel', onWinPointerUp);
    return () => {
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerUp);
    };
  }, [moveSwipe, endSwipe]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    beginSwipe('touch', t.clientX, t.clientY, e.target as HTMLElement | null, null);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (swipeRef.current.source !== 'touch' || e.touches.length !== 1) return;
    const t = e.touches[0];
    moveSwipe(t.clientX, t.clientY);
  };

  const handleTouchEnd = () => {
    if (swipeRef.current.source !== 'touch') return;
    endSwipe(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    beginSwipe('pointer', e.clientX, e.clientY, e.target as HTMLElement | null, e.pointerId);
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (uniPickerOpen) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, option, [data-no-admin-swipe="true"]')) return;
    const hScroller = target?.closest('.overflow-x-auto') as HTMLElement | null;
    if (hScroller && hScroller.scrollWidth > hScroller.clientWidth + 4) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.25 || Math.abs(e.deltaX) < 6) return;
    const now = Date.now();
    const w = wheelSwipeRef.current;
    if (now < w.cooldownUntil) return;
    if (now - w.lastTs > 260) w.dx = 0;
    w.lastTs = now;
    w.dx += e.deltaX;
    if (Math.abs(w.dx) >= 48) {
      const dir = w.dx > 0 ? 1 : -1;
      w.dx = 0;
      w.cooldownUntil = now + 420;
      switchTab(tabIdx + dir);
    }
  };

  if (!authChecked) {
    return (
      <div className="h-[100dvh] w-full overflow-y-auto overflow-x-hidden bg-[var(--kn-bg)] flex items-center justify-center p-6 text-[var(--kn-text-secondary)] text-sm">
        <div className="flex flex-col items-center gap-3">
          <Image
            src="/assets/brand/komanavi-logo.png"
            alt="コマナビ公式ロゴ"
            width={48}
            height={48}
            unoptimized
            className="w-12 h-12 rounded-2xl object-cover border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-xs)]"
          />
          <span>管理者認証を確認中...</span>
        </div>
      </div>
    );
  }

  if (!authorizedEmail) {
    return (
      <div className="h-[100dvh] w-full overflow-y-auto overflow-x-hidden overscroll-y-contain bg-[var(--kn-bg)] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-[var(--kn-surface)] rounded-[24px] p-6 sm:p-7 shadow-[var(--kn-shadow-sm)] space-y-5">
          <div className="flex items-start gap-3.5">
            <Image
              src="/assets/brand/komanavi-logo.png"
              alt="コマナビ公式ロゴ"
              width={48}
              height={48}
              unoptimized
              className="w-12 h-12 rounded-[16px] object-cover border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-xs)] shrink-0"
            />
            <div className="min-w-0 space-y-1">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#191F28] text-[#FFFFFF] text-[10px] font-bold">
                KOMANAVI ADMIN
              </span>
              <h1 className="text-xl font-bold text-[var(--kn-text-primary)] pt-0.5">運営マスター専用ログイン</h1>
              <p className="text-xs text-[var(--kn-text-secondary)] leading-relaxed break-words [word-break:normal]">
                一般学生画面からは分離された管理コンソールです。運営アカウントで認証してください。
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleMasterSignIn(e)} className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-[var(--kn-text-secondary)] mb-1">マスターメールアドレス</label>
              <input
                type="email"
                required
                value={loginEmailInput}
                onChange={(e) => setLoginEmailInput(e.target.value)}
                placeholder="admin@example.com"
                className="kn-input w-full px-3.5 py-2.5 rounded-xl text-sm font-num"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[var(--kn-text-secondary)] mb-1">パスワード</label>
              <input
                type="password"
                required
                value={loginPasswordInput}
                onChange={(e) => setLoginPasswordInput(e.target.value)}
                placeholder="••••••••"
                className="kn-input w-full px-3.5 py-2.5 rounded-xl text-sm"
              />
            </div>
            {isTurnstileConfigured() && (
              <TurnstileWidget
                action="auth_login"
                theme="light"
                resetSignal={adminTurnstileReset}
                onToken={setAdminTurnstileToken}
              />
            )}
            {authMessage && (
              <p role="alert" className="px-1 text-xs font-semibold text-[#D22030] break-words [word-break:normal] leading-relaxed">
                {authMessage}
              </p>
            )}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-3 rounded-xl bg-[#191F28] text-[#FFFFFF] text-sm font-bold hover:opacity-90 disabled:opacity-50"
            >
              {authBusy ? '認証中...' : '管理コンソールへ入室'}
            </button>
          </form>

          <div className="pt-3 border-t border-[var(--kn-border-subtle)] flex justify-between items-center text-xs text-[var(--kn-text-muted)]">
            <Link href="/" className="underline hover:text-[var(--kn-text-primary)]">
              ← コマナビへ戻る
            </Link>
            <span>Access Restricted</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[var(--kn-bg)] text-[var(--kn-text-primary)]">
      {/* Compact Sticky Header with Back Navigation & Logo */}
      <header className="shrink-0 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] z-30">
        <div className="max-w-[1280px] mx-auto px-3 sm:px-6 pt-[max(0.65rem,env(safe-area-inset-top,0px))] pb-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                aria-label="コマナビへ戻る"
                onClick={() => router.push('/')}
                className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center text-[var(--kn-text-primary)] shrink-0"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <Image
            src="/assets/brand/komanavi-logo.png"
                alt="コマナビ公式ロゴ"
                width={34}
                height={34}
                unoptimized
                className="w-8.5 h-8.5 rounded-[11px] object-cover border border-[var(--kn-border-subtle)] shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h1 className="text-[14.5px] sm:text-base font-bold tracking-tight text-[var(--kn-text-primary)] truncate">
                    運営マスター
                  </h1>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      hasLiveJwt ? 'bg-[#F0FAF6] text-[#027648]' : 'bg-[#FFF9E7] text-[#333D4B]'
                    }`}
                  >
                    {hasLiveJwt ? '認証済' : '再認証'}
                  </span>
                </div>
                <p className="text-[10.5px] font-mono text-[var(--kn-text-muted)] truncate">{authorizedEmail}</p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void refreshAllSections()}
                className="px-2.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)]"
              >
                更新
              </button>
              <button
                type="button"
                onClick={() => void handleSignOutAdmin()}
                className="px-2.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)]"
              >
                ログアウト
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="全55大学スイッチャー"
              value={selectedAdminUniId}
              onChange={(e) => selectGlobalUniversity(e.target.value)}
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] text-xs font-bold text-[var(--kn-text-primary)] outline-none"
            >
              {UNIVERSITIES.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}（{u.region}）
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setUniPickerOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-xs font-bold text-[var(--kn-text-primary)] shrink-0"
            >
              検索
            </button>
            <button
              type="button"
              onClick={() => openAppForUniversity(selectedAdminUniId)}
              className="px-3.5 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-xs font-bold hover:opacity-90 shrink-0"
            >
              アプリへ ›
            </button>
          </div>
        </div>

        {/* 4 Swipeable Tab Pills */}
        <div
          ref={tabPillsRef}
          style={{ touchAction: 'manipulation' }}
          onPointerDown={(e) => {
            if (e.pointerType === 'touch' || e.button !== 0 || !tabPillsRef.current) return;
            pillDragRef.current = {
              active: true,
              pointerId: e.pointerId,
              startX: e.clientX,
              startScrollLeft: tabPillsRef.current.scrollLeft,
              moved: false,
            };
          }}
          onClickCapture={(e) => {
            if (pillDragRef.current.moved) {
              e.preventDefault();
              e.stopPropagation();
              pillDragRef.current.moved = false;
            }
          }}
          onWheel={(e) => {
            const el = tabPillsRef.current;
            if (!el || el.scrollWidth <= el.clientWidth + 2) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
            }
          }}
          className="max-w-[1280px] mx-auto px-3 sm:px-6 pb-2.5 flex items-center gap-1.5 overflow-x-auto overscroll-x-contain no-scrollbar select-none cursor-grab active:cursor-grabbing"
        >
          {ADMIN_TABS.map((t, idx) => {
            const active = tabIdx === idx;
            const badge =
              t.id === 'overview'
                ? `${overviewMetrics.usersCount}`
                : t.id === 'moderation'
                  ? `${takedownRows.length + flaggedPosts.length}`
                  : t.id === 'tickets'
                    ? `${tickets.filter((x) => x.status === 'open').length}`
                    : `${noticeRows.length + cancelNoticeRows.length}`;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabPillBtnRefs.current[idx] = el;
                }}
                type="button"
                onClick={() => switchTab(idx)}
                className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#191F28] text-[#FFFFFF]'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`font-num px-1.5 py-0.5 rounded-full text-[10px] leading-none ${
                    active ? 'bg-[#FFFFFF]/20 text-[#FFFFFF]' : 'bg-[var(--kn-surface)] text-[var(--kn-text-muted)]'
                  }`}
                >
                  {badge}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {feedback && (
        <div className="shrink-0 max-w-[1280px] w-full mx-auto px-3 sm:px-6 pt-2.5">
          <div
            role="status"
            className={`px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 ${
              feedback.type === 'error' ? 'bg-[#FFEEEE] text-[#D22030]' : 'bg-[#F0FAF6] text-[#027648]'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="text-[11px] underline shrink-0">
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* Horizontal Swipe Viewport (4 Slides) */}
      <main
        ref={viewportRef}
        style={{ touchAction: 'pan-y' }}
        onScroll={(e) => {
          if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
        }}
        onClickCapture={(e) => {
          if (didSwipeDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didSwipeDragRef.current = false;
          }
        }}
        onWheel={handleViewportWheel}
        onPointerDown={handlePointerDown}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => endSwipe(true)}
        className="flex-1 min-h-0 overflow-hidden relative"
      >
        <div
          ref={trackRef}
          style={{
            display: 'flex',
            width: '400%',
            height: '100%',
            transition: 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)',
            transform: `translate3d(${-tabIdx * 25}%, 0, 0)`,
          }}
        >
          {/* SLIDE 0: OVERVIEW & LIVE REGISTERED MEMBERS */}
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              {/* 2027 Freshman Admission Certificate AI Review Queue */}
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                      2027年度 新入生 合格通知書 検収キュー（AI一次判定）
                    </h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">
                      AI自動抽出結果と原本画像を確認し、1タップ承認・却下で原本画像を即時物理破棄します
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['pending_review', 'all'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFreshmanFilter(f)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                          freshmanFilter === f
                            ? 'bg-[#191F28] text-[#FFFFFF]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {f === 'pending_review' ? '検収待ち' : 'すべて'}
                      </button>
                    ))}
                  </div>
                </div>

                {freshmanVerifications.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--kn-text-secondary)] bg-[var(--kn-surface-subtle)] rounded-2xl">
                    現在、表示対象の合格通知書検収申請はありません
                  </div>
                ) : (
                  <div className="space-y-3">
                    {freshmanVerifications.map((item) => {
                      const expectedUniName = getUniNameFromId(item.university_id);
                      const detectedUni = item.ai_detected_university || '未検出';
                      const uniMatched =
                        Boolean(item.ai_detected_university) &&
                        (detectedUni.includes(expectedUniName.replace(/大学$/, '')) ||
                          expectedUniName.includes(detectedUni.replace(/大学$/, '')));
                      const riskBadge =
                        item.ai_tampering_risk === 'low'
                          ? { label: '偽造リスク: 低', cls: 'bg-[#E9F9F0] text-[#027648]' }
                          : item.ai_tampering_risk === 'high'
                            ? { label: '偽造リスク: 高', cls: 'bg-[#FFEEEE] text-[#D22030]' }
                            : { label: '偽造リスク: 中', cls: 'bg-[#FFF5E6] text-[#B54708]' };
                      const previewUrl = freshmanImageMap[item.id];
                      const isBusy = freshmanReviewingId === item.id;

                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl border border-[var(--kn-border-subtle)] bg-[var(--kn-bg)] p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                                {expectedUniName}
                              </span>
                              {item.ai_detected_faculty && (
                                <span className="text-xs text-[var(--kn-text-secondary)]">
                                  {item.ai_detected_faculty}
                                </span>
                              )}
                              <span className="font-num text-[11px] text-[var(--kn-text-muted)]">
                                {new Date(item.created_at).toLocaleString('ja-JP')}
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                item.status === 'approved'
                                  ? 'bg-[#E9F9F0] text-[#027648]'
                                  : item.status === 'rejected' || item.status === 'ai_rejected'
                                    ? 'bg-[#FFEEEE] text-[#D22030]'
                                    : 'bg-[#EEF5FF] text-[#1B64DA]'
                              }`}
                            >
                              {item.status === 'pending_review'
                                ? '検収待ち'
                                : item.status === 'approved'
                                  ? '承認済み'
                                  : item.status === 'ai_rejected'
                                    ? 'AI自動却下'
                                    : '却下済み'}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                uniMatched ? 'bg-[#E9F9F0] text-[#027648]' : 'bg-[#FFF5E6] text-[#B54708]'
                              }`}
                            >
                              大学一致: {uniMatched ? '一致' : `要確認 (${detectedUni})`}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                item.ai_is_passed ? 'bg-[#E9F9F0] text-[#027648]' : 'bg-[#FFEEEE] text-[#D22030]'
                              }`}
                            >
                              合格確認: {item.ai_is_passed ? '合格表記あり' : '未確認'}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full ${riskBadge.cls}`}>
                              {riskBadge.label}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-num">
                              AI信頼度 {Math.round(Number(item.ai_confidence ?? 0) <= 1 ? Number(item.ai_confidence ?? 0) * 100 : Number(item.ai_confidence ?? 0))}%
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#E9F9F0] text-[#027648]">
                              重複ハッシュ: {item.exam_number_hmac ? '重複なし通過' : '未記録'}
                            </span>
                          </div>

                          {item.ai_summary && (
                            <p className="text-xs text-[var(--kn-text-secondary)] leading-relaxed">
                              AI要約: {item.ai_summary}
                            </p>
                          )}

                          {previewUrl ? (
                            <div className="space-y-1.5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={previewUrl}
                                alt="合格通知書原本プレビュー"
                                className="max-h-[320px] w-auto rounded-xl border border-[var(--kn-border-subtle)] bg-[#FFFFFF]"
                              />
                            </div>
                          ) : (
                            !item.purge_enqueued_at && (
                              <button
                                type="button"
                                disabled={freshmanImageLoadingId === item.id}
                                onClick={() => void handleLoadFreshmanImage(item.id)}
                                className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-xs font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]"
                              >
                                {freshmanImageLoadingId === item.id ? '読み込み中...' : '合格通知書画像を表示（非公開R2）'}
                              </button>
                            )
                          )}

                          {item.purge_enqueued_at && (
                            <div className="text-[11px] font-medium text-[var(--kn-text-muted)]">
                              原本画像破棄キュー投入済み: {new Date(item.purge_enqueued_at).toLocaleString('ja-JP')}
                            </div>
                          )}

                          {item.status === 'pending_review' && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewFreshman(item.id, 'approved')}
                                className="px-4 py-2 rounded-xl bg-[#029359] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
                              >
                                {isBusy ? '処理中...' : '承認（画像即時破棄）'}
                              </button>
                              <input
                                type="text"
                                value={freshmanRejectReasons[item.id] ?? ''}
                                onChange={(e) =>
                                  setFreshmanRejectReasons((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                placeholder="却下理由（任意）"
                                className="kn-input flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-xl"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewFreshman(item.id, 'rejected')}
                                className="px-4 py-2 rounded-xl bg-[#F04452] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
                              >
                                却下（画像即時破棄）
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">登録会員数 &amp; プラットフォーム概要</h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">
                      Supabase（users）の実登録数をリアルタイム集計しています
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadOverviewAndUsers()}
                    className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] text-xs font-bold text-[var(--kn-text-primary)]"
                  >
                    {loading ? '集計中...' : '再集計'}
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  <div className="p-3.5 rounded-[18px] bg-[#191F28] text-[#FFFFFF] space-y-1">
                    <div className="text-[11px] opacity-75 font-semibold">総登録会員数</div>
                    <div className="text-xl font-bold font-num">{overviewMetrics.usersCount.toLocaleString()}名</div>
                    <div className="text-[10px] opacity-75">直近24h +{overviewMetrics.recent24hUsersCount}名</div>
                  </div>
                  <div className="p-3.5 rounded-[18px] bg-[var(--kn-surface-subtle)] space-y-1">
                    <div className="text-[11px] text-[var(--kn-text-secondary)] font-semibold truncate">
                      {getUniNameFromId(selectedAdminUniId)}
                    </div>
                    <div className="text-xl font-bold font-num text-[var(--kn-text-primary)]">
                      {overviewMetrics.selectedUniUsersCount.toLocaleString()}名
                    </div>
                    <div className="text-[10px] text-[var(--kn-text-muted)]">選択大学会員</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchTab(1)}
                    className="p-3.5 rounded-[18px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-left space-y-1"
                  >
                    <div className="text-[11px] text-[var(--kn-text-secondary)] font-semibold">総投稿数</div>
                    <div className="text-xl font-bold font-num">{overviewMetrics.postsCount.toLocaleString()}</div>
                    <div className="text-[10px] text-[var(--kn-text-muted)]">投稿管理へ ›</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchTab(1)}
                    className="p-3.5 rounded-[18px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-left space-y-1"
                  >
                    <div className="text-[11px] text-[var(--kn-text-secondary)] font-semibold">未処理通報</div>
                    <div className="text-xl font-bold font-num">{overviewMetrics.pendingReportsCount}件</div>
                    <div className="text-[10px] text-[var(--kn-text-muted)]">確認する ›</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchTab(2)}
                    className="p-3.5 rounded-[18px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-left space-y-1"
                  >
                    <div className="text-[11px] text-[var(--kn-text-secondary)] font-semibold">未対応問合</div>
                    <div className="text-xl font-bold font-num">{overviewMetrics.openTicketsCount}件</div>
                    <div className="text-[10px] text-[var(--kn-text-muted)]">回答する ›</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchTab(3)}
                    className="p-3.5 rounded-[18px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-left space-y-1"
                  >
                    <div className="text-[11px] text-[var(--kn-text-secondary)] font-semibold">対応大学</div>
                    <div className="text-xl font-bold font-num">{UNIVERSITIES.length}校</div>
                    <div className="text-[10px] text-[var(--kn-text-muted)]">お知らせ配信 ›</div>
                  </button>
                </div>
              </div>

              {/* Registered Members Table */}
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--kn-text-primary)]">
                      登録会員一覧（{userFilterAllUnis ? '全55大学' : getUniNameFromId(selectedAdminUniId)}）
                    </h3>
                    <p className="text-[11px] text-[var(--kn-text-secondary)]">実登録プロフィール一覧・警告管理</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setUserFilterAllUnis((v) => !v)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                        userFilterAllUnis
                          ? 'bg-[#191F28] text-[#FFFFFF]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {userFilterAllUnis ? '全大学表示中' : '選択大学のみ'}
                    </button>
                    <input
                      type="text"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      placeholder="ニックネーム検索"
                      className="kn-input flex-1 sm:w-44 rounded-xl px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void loadOverviewAndUsers()}
                      className="px-3 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-xs font-bold shrink-0"
                    >
                      検索
                    </button>
                  </div>
                </div>

                {adminUsers.length === 0 ? (
                  <p className="text-xs text-[var(--kn-text-muted)] py-4 text-center">該当する会員データがありません。</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--kn-border-subtle)] text-[var(--kn-text-muted)]">
                          <th className="py-2 pr-3">大学</th>
                          <th className="py-2 pr-3">ニックネーム</th>
                          <th className="py-2 pr-3">学部・学年</th>
                          <th className="py-2 pr-3">EXP</th>
                          <th className="py-2 pr-3">登録日</th>
                          <th className="py-2 text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--kn-border-subtle)]">
                        {adminUsers.map((u) => (
                          <tr key={u.id}>
                            <td className="py-2.5 pr-3 font-medium text-[var(--kn-text-secondary)]">{getUniNameFromId(u.university_id)}</td>
                            <td className="py-2.5 pr-3 font-bold">{u.nickname || '未設定'}</td>
                            <td className="py-2.5 pr-3 text-[var(--kn-text-secondary)]">
                              {[u.faculty, u.grade].filter(Boolean).join(' · ') || '-'}
                            </td>
                            <td className="py-2.5 pr-3 font-num">{u.exp_points ?? 0}</td>
                            <td className="py-2.5 pr-3 font-num text-[var(--kn-text-muted)]">{u.created_at?.slice(0, 10)}</td>
                            <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={() => void handleAddUserStrike(u.id)}
                                className="px-2 py-1 rounded-lg bg-[#FFF9E7] text-[#333D4B] text-[10.5px] font-bold"
                              >
                                警告+1
                              </button>
                              <button
                                type="button"
                                onClick={() => openAppForUniversity(u.university_id)}
                                className="px-2 py-1 rounded-lg bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[10.5px] font-bold"
                              >
                                開く
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* All 55 Universities Selector */}
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--kn-text-primary)]">全55大学別 会員数 &amp; クイック切替</h3>
                  <input
                    type="text"
                    value={uniSearchQuery}
                    onChange={(e) => setUniSearchQuery(e.target.value)}
                    placeholder="大学名・地域で絞り込み"
                    className="kn-input w-full sm:w-56 rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', '関東', '関西', '北海道・東北', '中部・北陸', '中国・四国', '九州・沖縄'] as const).map((region) => (
                    <button
                      key={region}
                      type="button"
                      onClick={() => setUniRegionFilter(region)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        uniRegionFilter === region
                          ? 'bg-[#191F28] text-[#FFFFFF]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {region === 'ALL' ? `全地域 (${UNIVERSITIES.length})` : region}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {UNIVERSITIES.filter((u) => {
                    if (uniRegionFilter !== 'ALL' && u.region !== uniRegionFilter) return false;
                    const q = uniSearchQuery.trim().toLowerCase();
                    if (!q) return true;
                    return [u.id, u.name, u.shortName, u.domain, u.region, ...u.campusNames].some((v) =>
                      v.toLowerCase().includes(q)
                    );
                  }).map((u) => {
                    const isActive = selectedAdminUniId === u.id;
                    const userCnt = uniUserCounts[u.id] ?? 0;
                    const noticeCnt = uniNoticeCounts[u.id] ?? 0;
                    const capLimit = UNIVERSITY_CAP_DEFAULTS[u.id] ?? 24;
                    return (
                      <div
                        key={u.id}
                        className={`p-3.5 rounded-[18px] flex items-center justify-between gap-2 ${
                          isActive ? 'bg-[var(--kn-surface)] ring-2 ring-[#191F28]' : 'bg-[var(--kn-surface-subtle)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: getUniversitySchoolColor(u.id) }}
                            />
                            <span className="text-[13.5px] font-bold truncate">{u.name}</span>
                          </div>
                          <div className="text-[11px] text-[var(--kn-text-secondary)] font-num mt-0.5">
                            会員 <span className="font-bold text-[var(--kn-text-primary)]">{userCnt}名</span> · 通知 {noticeCnt} · CAP {capLimit}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => selectGlobalUniversity(u.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-[var(--kn-surface)] text-[11px] font-bold"
                          >
                            {isActive ? '選択中' : '選択'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openAppForUniversity(u.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold"
                          >
                            開く ›
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* SLIDE 1: MODERATION, POST SEARCH, STRIKES & COOLDOWN */}
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              {/* Post Search & Direct Moderation */}
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                      投稿検索 &amp; モデレーション（{getUniNameFromId(selectedAdminUniId)}）
                    </h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">非表示（ブラインド）・削除・警告付与を即時実行</p>
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <input
                      type="text"
                      value={allPostsSearch}
                      onChange={(e) => setAllPostsSearch(e.target.value)}
                      placeholder="タイトル・本文で検索..."
                      className="kn-input flex-1 sm:w-52 px-3 py-1.5 rounded-xl text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void loadModeration()}
                      className="px-3.5 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-xs font-bold shrink-0"
                    >
                      検索
                    </button>
                  </div>
                </div>

                {searchedPosts.length === 0 ? (
                  <p className="text-xs text-[var(--kn-text-muted)] py-4 text-center">該当する投稿はありません。</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {searchedPosts.map((p) => (
                      <div key={p.id} className="p-3.5 rounded-[16px] bg-[var(--kn-surface-subtle)] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[var(--kn-text-muted)]">
                            {p.university_id ? getUniNameFromId(p.university_id) : '不明'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              p.is_blinded ? 'bg-[#FFEEEE] text-[#D22030]' : 'bg-[#F0FAF6] text-[#027648]'
                            }`}
                          >
                            {p.is_blinded ? 'ブラインド中' : `公開中 · 通報${p.report_count}`}
                          </span>
                        </div>
                        <div className="text-xs font-bold truncate">{p.title}</div>
                        <p className="text-[11.5px] text-[var(--kn-text-secondary)] line-clamp-2">{p.body}</p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleTogglePostBlind(p.id, !p.is_blinded)}
                            className="px-2.5 py-1 rounded-lg bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold"
                          >
                            {p.is_blinded ? '表示に戻す' : 'ブラインド'}
                          </button>
                          {p.author_id && (
                            <button
                              type="button"
                              onClick={() => void handleAddUserStrike(p.author_id!)}
                              className="px-2.5 py-1 rounded-lg bg-[#FFF9E7] text-[#333D4B] text-[11px] font-bold"
                            >
                              警告 +1
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={modBusyKey !== null}
                            onClick={() => void handleDeletePost(p.id)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--kn-surface)] text-[#D22030] text-[11px] font-bold disabled:opacity-50"
                          >
                            完全削除(R2)
                          </button>
                          {p.author_id && (
                            <button
                              type="button"
                              disabled={modBusyKey !== null}
                              onClick={() =>
                                void handleBanUser(p.author_id!, { targetType: 'post', targetId: p.id })
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#D22030] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
                            >
                              削除＋永久BAN
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Takedown Queue */}
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                  <h3 className="text-sm font-bold">権利侵害・削除申告キュー</h3>
                  <div className="flex gap-1.5">
                    {(['pending', 'resolved', 'rejected'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setReportFilter(st)}
                        className={`px-3 py-1 rounded-full text-xs font-bold ${
                          reportFilter === st
                            ? 'bg-[#191F28] text-[#FFFFFF]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {st === 'pending' ? '未対応' : st === 'resolved' ? '対応済' : '却下済'}
                      </button>
                    ))}
                  </div>
                </div>
                {takedownRows.length === 0 ? (
                  <p className="text-xs text-[var(--kn-text-muted)] py-3">該当する申告はありません。</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {takedownRows.map((row) => (
                      <div key={row.id} className="p-3.5 rounded-[16px] bg-[var(--kn-surface-subtle)] space-y-2">
                        <div className="flex justify-between text-xs">
                          <span className="font-bold">{row.category}</span>
                          <span className="text-[var(--kn-text-muted)]">{new Date(row.created_at).toLocaleDateString('ja-JP')}</span>
                        </div>
                        <div className="text-xs font-bold">{row.target}</div>
                        <p className="text-xs text-[var(--kn-text-secondary)] whitespace-pre-line">{row.detail}</p>
                        {reportFilter === 'pending' && (
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleTakedownDecision(row.id, 'resolved')}
                              className="flex-1 py-1.5 rounded-lg bg-[#191F28] text-[#FFFFFF] text-xs font-bold"
                            >
                              対応完了
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTakedownDecision(row.id, 'rejected')}
                              className="flex-1 py-1.5 rounded-lg bg-[var(--kn-surface)] text-xs font-bold"
                            >
                              問題なし
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Reported Posts, Strikes & 30d Cooldown */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3">
                  <h3 className="text-sm font-bold">通報累積・自動ブラインド投稿</h3>
                  {flaggedPosts.length === 0 ? (
                    <p className="text-xs text-[var(--kn-text-muted)]">通報累積投稿はありません。</p>
                  ) : (
                    flaggedPosts.map((p) => (
                      <div key={p.id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold truncate">{p.title}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#FFEEEE] text-[#D22030] font-bold shrink-0">
                            通報 {p.report_count}件
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] font-bold">{p.is_blinded ? 'ブラインド中' : '表示中'}</span>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleTogglePostBlind(p.id, !p.is_blinded)}
                              className="px-2.5 py-1 rounded-lg bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold"
                            >
                              {p.is_blinded ? '解除' : '非表示'}
                            </button>
                            <button
                              type="button"
                              disabled={modBusyKey !== null}
                              onClick={() => void handleDeleteContentAndPurge('post', p.id)}
                              className="px-2.5 py-1 rounded-lg bg-[var(--kn-surface)] text-[#D22030] text-[11px] font-bold disabled:opacity-50"
                            >
                              完全削除(R2)
                            </button>
                            {p.author_id && (
                              <button
                                type="button"
                                disabled={modBusyKey !== null}
                                onClick={() =>
                                  void handleBanUser(p.author_id!, { targetType: 'post', targetId: p.id })
                                }
                                className="px-2.5 py-1 rounded-lg bg-[#D22030] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
                              >
                                削除＋永久BAN
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}

                  <div className="pt-3 border-t border-[var(--kn-border-subtle)] space-y-2.5">
                    <h4 className="text-xs font-bold text-[var(--kn-text-secondary)]">
                      通報・自動ブラインド キャンパスフィード ({flaggedFeeds.length})
                    </h4>
                    {flaggedFeeds.length === 0 ? (
                      <p className="text-xs text-[var(--kn-text-muted)]">通報対象のフィード投稿はありません。</p>
                    ) : (
                      flaggedFeeds.map((f) => (
                        <div key={f.id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold truncate">{f.caption || '無題フィード'}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[#FFEEEE] text-[#D22030] font-bold shrink-0">
                              通報 {f.report_count}件
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                            <span className="text-[11px] font-bold">{f.is_blinded ? 'ブラインド中' : '表示中'}</span>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleToggleFeedBlind(f.id, !f.is_blinded)}
                                className="px-2.5 py-1 rounded-lg bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold"
                              >
                                {f.is_blinded ? '解除' : '非表示'}
                              </button>
                              <button
                                type="button"
                                disabled={modBusyKey !== null}
                                onClick={() => void handleDeleteContentAndPurge('feed', f.id)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--kn-surface)] text-[#D22030] text-[11px] font-bold disabled:opacity-50"
                              >
                                完全削除(R2)
                              </button>
                              {f.author_id && (
                                <button
                                  type="button"
                                  disabled={modBusyKey !== null}
                                  onClick={() =>
                                    void handleBanUser(f.author_id!, { targetType: 'feed', targetId: f.id })
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#D22030] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
                                >
                                  削除＋永久BAN
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="pt-3 border-t border-[var(--kn-border-subtle)] space-y-2.5">
                    <h4 className="text-xs font-bold text-[var(--kn-text-secondary)]">
                      通報・自動ブラインド 募集グループ ({flaggedGroups.length})
                    </h4>
                    {flaggedGroups.length === 0 ? (
                      <p className="text-xs text-[var(--kn-text-muted)]">通報対象の募集投稿はありません。</p>
                    ) : (
                      flaggedGroups.map((g) => (
                        <div key={g.id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold truncate">{g.title || '無題募集'}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[#FFEEEE] text-[#D22030] font-bold shrink-0">
                              通報 {g.report_count}件
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                            <span className="text-[11px] font-bold">{g.is_blinded ? 'ブラインド中' : '表示中'}</span>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleToggleGroupBlind(g.id, !g.is_blinded)}
                                className="px-2.5 py-1 rounded-lg bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold"
                              >
                                {g.is_blinded ? '解除' : '非表示'}
                              </button>
                              <button
                                type="button"
                                disabled={modBusyKey !== null}
                                onClick={() => void handleDeleteContentAndPurge('group', g.id)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--kn-surface)] text-[#D22030] text-[11px] font-bold disabled:opacity-50"
                              >
                                完全削除(R2)
                              </button>
                              {g.host_user_id && (
                                <button
                                  type="button"
                                  disabled={modBusyKey !== null}
                                  onClick={() =>
                                    void handleBanUser(g.host_user_id!, { targetType: 'group', targetId: g.id })
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-[#D22030] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
                                >
                                  削除＋永久BAN
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3">
                    <h3 className="text-sm font-bold">警告ストライクユーザー</h3>
                    {strikeProfiles.length === 0 ? (
                      <p className="text-xs text-[var(--kn-text-muted)]">警告対象ユーザーはいません。</p>
                    ) : (
                      strikeProfiles.map((u) => (
                        <div key={u.user_id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{u.nickname || u.user_id.slice(0, 8)}</div>
                            <div className="text-[11px] text-[#D22030] font-bold">
                              ストライク {u.strike_count}/3 {u.posting_restricted_until ? '（7日制限中）' : ''}
                            </div>
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleAddUserStrike(u.user_id)}
                              className="px-2.5 py-1 rounded-lg bg-[#FFF9E7] text-[#333D4B] text-[11px] font-bold"
                            >
                              +1
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleResetStrikes(u.user_id)}
                              className="px-2.5 py-1 rounded-lg bg-[var(--kn-surface)] text-xs font-bold"
                            >
                              解除
                            </button>
                            <button
                              type="button"
                              disabled={modBusyKey !== null}
                              onClick={() => void handleBanUser(u.user_id)}
                              className="px-2.5 py-1 rounded-lg bg-[#D22030] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50"
                            >
                              永久BAN
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-2.5">
                    <h3 className="text-sm font-bold">退会30日再登録制限の照会・解除</h3>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="email"
                        value={cooldownEmailInput}
                        onChange={(e) => setCooldownEmailInput(e.target.value)}
                        placeholder="対象メールアドレス"
                        className="kn-input flex-1 min-w-[180px] rounded-xl px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={cooldownBusy || !cooldownEmailInput.includes('@')}
                        onClick={() => {
                          setCooldownBusy(true);
                          void checkAccountDeletionCooldown(cooldownEmailInput.trim())
                            .then((st) => {
                              setCooldownLookupResult(
                                st.blocked
                                  ? `制限中: 残り約${st.daysLeft ?? 30}日`
                                  : '制限なし（登録可能または免除対象）'
                              );
                            })
                            .finally(() => setCooldownBusy(false));
                        }}
                        className="px-3 py-2 rounded-xl bg-[var(--kn-surface-subtle)] text-xs font-bold disabled:opacity-50"
                      >
                        照会
                      </button>
                      <button
                        type="button"
                        disabled={cooldownBusy || !cooldownEmailInput.includes('@')}
                        onClick={() => {
                          setCooldownBusy(true);
                          void adminClearDeletionCooldown(cooldownEmailInput.trim())
                            .then((res) => {
                              setCooldownLookupResult(
                                res.ok
                                  ? res.cleared
                                    ? '30日間制限を解除しました。'
                                    : '該当する制限記録はありませんでした。'
                                  : `解除エラー: ${res.error ?? '権限エラー'}`
                              );
                            })
                            .finally(() => setCooldownBusy(false));
                        }}
                        className="px-3 py-2 rounded-xl bg-[#191F28] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
                      >
                        解除
                      </button>
                    </div>
                    {cooldownLookupResult && (
                      <p className="text-xs font-semibold bg-[var(--kn-surface-subtle)] rounded-xl px-3 py-2">
                        {cooldownLookupResult}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* SLIDE 2: SUPPORT TICKETS */}
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16">
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">ユーザー問い合わせ・バグ報告</h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">マイページから送信されたチケットを管理します</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'open', 'in_progress', 'resolved', 'closed'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setTicketFilter(st)}
                        className={`px-3 py-1 rounded-full text-xs font-bold ${
                          ticketFilter === st
                            ? 'bg-[#191F28] text-[#FFFFFF]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {st === 'all' ? 'すべて' : st === 'open' ? '未対応' : st === 'in_progress' ? '調査中' : st === 'resolved' ? '完了' : 'クローズ'}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredTickets.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--kn-text-muted)] bg-[var(--kn-surface-subtle)] rounded-[18px]">
                    表示するチケットはありません
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredTickets.map((t) => (
                      <div key={t.id} className="p-4 rounded-[18px] bg-[var(--kn-surface-subtle)] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded-full bg-[#191F28] text-[#FFFFFF] text-[10px] font-bold shrink-0">
                              {t.category}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface)] text-[10px] font-bold text-[var(--kn-text-secondary)] shrink-0">
                              {t.status}
                            </span>
                            <span className="text-sm font-bold truncate">{t.subject}</span>
                          </div>
                          <span className="text-[11px] text-[var(--kn-text-muted)]">
                            {t.email || '匿名'} · {new Date(t.createdAt).toLocaleString('ja-JP')}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--kn-text-secondary)] whitespace-pre-line">{t.detail}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={ticketNotes[t.id] ?? t.adminNote ?? ''}
                            onChange={(e) => setTicketNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                            placeholder="運営メモ・返信内容..."
                            className="kn-input flex-1 min-w-[200px] px-3 py-1.5 rounded-xl text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateTicket(t.id, 'in_progress')}
                            className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface)] text-xs font-bold"
                          >
                            調査中
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateTicket(t.id, 'resolved')}
                            className="px-3 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-xs font-bold"
                          >
                            完了
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateTicket(t.id, 'closed')}
                            className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface)] text-[var(--kn-text-muted)] text-xs font-semibold"
                          >
                            クローズ
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* SLIDE 3: NOTICES BROADCAST + SYSTEM / CRAWLER HEALTH */}
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              <form onSubmit={handlePublishNotice} className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">大学公式・交通・休講お知らせ配信</h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">
                      配信するとホーム上段お知らせと教務・学事通知チャンネルへ即時反映されます
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[var(--kn-text-muted)] mr-1">テンプレート:</span>
                  {NOTICE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => {
                        setNoticeCategory(tpl.category);
                        if (tpl.cancelType) setNoticeCancelType(tpl.cancelType);
                        setNoticeImportant(Boolean(tpl.important));
                        setNoticeCourseTitle(tpl.courseTitle ?? '');
                        setNoticeTitle(tpl.title);
                        setNoticeBody(tpl.body);
                      }}
                      className="px-2.5 py-1 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[var(--kn-text-secondary)] mb-1">対象大学</label>
                    <select
                      value={noticeUniId}
                      onChange={(e) => setNoticeUniId(e.target.value)}
                      className="kn-input w-full px-3 py-2 rounded-xl text-xs font-semibold"
                    >
                      <option value="ALL">全55大学へ一斉配信</option>
                      {UNIVERSITIES.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[var(--kn-text-secondary)] mb-1">種別</label>
                    <select
                      value={noticeCategory}
                      onChange={(e) =>
                        setNoticeCategory(e.target.value as 'transit' | 'university' | 'course' | 'cancel_notice')
                      }
                      className="kn-input w-full px-3 py-2 rounded-xl text-xs font-semibold"
                    >
                      <option value="university">大学公式（ホーム＋教務通知）</option>
                      <option value="transit">周辺交通情報</option>
                      <option value="course">履修中講義お知らせ</option>
                      <option value="cancel_notice">休講・補講・教室変更（時間割連動）</option>
                    </select>
                  </div>
                  <div className="flex items-end pb-1">
                    {noticeCategory === 'cancel_notice' ? (
                      <select
                        value={noticeCancelType}
                        onChange={(e) => setNoticeCancelType(e.target.value as 'cancelled' | 'makeup' | 'room_change')}
                        className="kn-input w-full px-3 py-2 rounded-xl text-xs font-semibold"
                      >
                        <option value="cancelled">休講連絡</option>
                        <option value="makeup">補講連絡</option>
                        <option value="room_change">教室変更</option>
                      </select>
                    ) : (
                      <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={noticeImportant}
                          onChange={(e) => setNoticeImportant(e.target.checked)}
                        />
                        重要アラートとして強調
                      </label>
                    )}
                  </div>
                </div>

                {(noticeCategory === 'course' || noticeCategory === 'cancel_notice') && (
                  <input
                    type="text"
                    value={noticeCourseTitle}
                    onChange={(e) => setNoticeCourseTitle(e.target.value)}
                    placeholder="対象講義名（例: 憲法Ⅰ）"
                    required={noticeCategory === 'cancel_notice'}
                    className="kn-input w-full px-3 py-2 rounded-xl text-xs"
                  />
                )}

                {noticeCategory !== 'cancel_notice' && (
                  <input
                    type="text"
                    value={noticeTitle}
                    onChange={(e) => setNoticeTitle(e.target.value)}
                    placeholder="タイトル（例: JR嵯峨野線 列車遅延）"
                    required
                    className="kn-input w-full px-3 py-2 rounded-xl text-xs"
                  />
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <textarea
                    value={noticeBody}
                    onChange={(e) => setNoticeBody(e.target.value)}
                    rows={2}
                    placeholder="詳細メッセージ..."
                    className="kn-input w-full px-3 py-2 rounded-xl text-xs"
                  />
                  <input
                    type="url"
                    value={noticeSourceUrl}
                    onChange={(e) => setNoticeSourceUrl(e.target.value)}
                    placeholder="出典URL"
                    className="kn-input w-full px-3 py-2 rounded-xl text-xs self-start"
                  />
                </div>

                <button
                  type="submit"
                  disabled={publishingNotice}
                  className="px-5 py-2.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-xs font-bold hover:opacity-90 disabled:opacity-50"
                >
                  {publishingNotice ? '配信中...' : 'お知らせを配信する'}
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-2.5">
                  <h3 className="text-sm font-bold">配信済みホームお知らせ ({noticeRows.length})</h3>
                  {noticeRows.length === 0 ? (
                    <p className="text-xs text-[var(--kn-text-muted)]">お知らせはありません。</p>
                  ) : (
                    noticeRows.map((n) => (
                      <div key={n.id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold">
                            [{getUniNameFromId(n.university_id)}] {n.category}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteHomeNotice(n.id)}
                            className="text-[#D22030] font-bold hover:underline"
                          >
                            削除
                          </button>
                        </div>
                        <div className="text-xs font-bold">{n.title}</div>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-2.5">
                  <h3 className="text-sm font-bold">配信済み休講・学事通知 ({cancelNoticeRows.length})</h3>
                  {cancelNoticeRows.length === 0 ? (
                    <p className="text-xs text-[var(--kn-text-muted)]">休講・学事通知はありません。</p>
                  ) : (
                    cancelNoticeRows.map((c) => (
                      <div key={c.id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold">
                            [{getUniNameFromId(c.university_id)}] {c.notice_type} · {c.target_date}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCancelNotice(c.id)}
                            className="text-[#D22030] font-bold hover:underline"
                          >
                            削除
                          </button>
                        </div>
                        <div className="text-xs font-bold">{c.course_title}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3">
                  <h3 className="text-sm font-bold">大学クローラ・サーキットブレーカー</h3>
                  {circuitBreakers.length === 0 ? (
                    <p className="text-xs text-[var(--kn-text-muted)]">記録されたブレーカー状態はありません。</p>
                  ) : (
                    <div className="space-y-2">
                      {circuitBreakers.map((cb) => (
                        <div key={cb.university_id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold">
                              {cb.university_id} · <span className="font-mono">{cb.state}</span>
                            </div>
                            <div className="text-[11px] text-[var(--kn-text-muted)] truncate">
                              連続失敗: {cb.consecutive_failures} {cb.last_error ? `| ${cb.last_error}` : ''}
                            </div>
                          </div>
                          {cb.state !== 'CLOSED' && (
                            <button
                              type="button"
                              onClick={() => void handleResetCircuitBreaker(cb.university_id)}
                              className="px-2.5 py-1 rounded-lg bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold shrink-0"
                            >
                              解除
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3">
                  <h3 className="text-sm font-bold">クロール・監査ログ</h3>
                  {crawlLogs.length === 0 && auditLogs.length === 0 ? (
                    <p className="text-xs text-[var(--kn-text-muted)]">記録されたログはまだありません。</p>
                  ) : (
                    <div className="space-y-2">
                      {crawlLogs.slice(0, 10).map((log) => (
                        <div key={log.id} className="p-2.5 rounded-[14px] bg-[var(--kn-surface-subtle)] text-[11px] flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold">{log.university_id} ({log.academic_year}) · {log.status}</div>
                            <div className="text-[var(--kn-text-muted)] truncate">
                              取得 {log.crawled_count} / 同期 {log.synced_count}
                            </div>
                          </div>
                          <span className="font-num text-[10px] text-[var(--kn-text-muted)] shrink-0">
                            {log.created_at.slice(5, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                      {auditLogs.slice(0, 10).map((a) => (
                        <div key={a.id} className="p-2.5 rounded-[14px] bg-[var(--kn-surface-subtle)] text-[10.5px] flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold truncate">[AUDIT] {a.event_type}</span>
                          <span className="font-num text-[var(--kn-text-muted)] shrink-0">{a.created_at.slice(5, 16).replace('T', ' ')}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Searchable 55-University Quick Picker Modal */}
      {uniPickerOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div onClick={() => setUniPickerOpen(false)} className="absolute inset-0" />
          <div className="relative w-full max-w-md max-h-[82dvh] rounded-[24px] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-[var(--kn-border-subtle)] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">大学を検索・切替</h3>
                <button
                  type="button"
                  onClick={() => setUniPickerOpen(false)}
                  className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] text-xs font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
              <input
                type="text"
                autoFocus
                value={uniPickerSearch}
                onChange={(e) => setUniPickerSearch(e.target.value)}
                placeholder="大学名・略称・エリアで検索..."
                className="kn-input w-full px-3.5 py-2 rounded-xl text-xs"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
              {uniPickerList.map((u) => {
                const active = selectedAdminUniId === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => selectGlobalUniversity(u.id)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-left text-xs flex items-center justify-between gap-2 ${
                      active
                        ? 'bg-[#191F28] text-[#FFFFFF] font-bold'
                        : 'hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <span className="truncate flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: getUniversitySchoolColor(u.id) }}
                      />
                      <span className="truncate">{u.name}</span>
                    </span>
                    <span className="text-[10px] opacity-75 shrink-0">{u.region}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
