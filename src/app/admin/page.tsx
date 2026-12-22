'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UNIVERSITIES } from '@/data/universities';
import {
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
import AdminLogSection, { type AdminLogSectionHandle } from '@/components/admin/AdminLogSection';
import type { AdminOverviewMetrics } from './AdminStatsSection';
import type { CircuitBreakerRow } from './AdminSystemSection';
import { useAdminModeration } from './useAdminModeration';
import AdminWorkspaceView, { ADMIN_TABS, type AdminTab } from './AdminWorkspaceView';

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
  const [userListRefreshKey, setUserListRefreshKey] = useState(0);
  const [freshmanVerifications, setFreshmanVerifications] = useState<FreshmanAdmissionVerificationRow[]>([]);
  const [freshmanFilter, setFreshmanFilter] = useState<'pending_review' | 'all'>('pending_review');
  const [freshmanImageMap, setFreshmanImageMap] = useState<Record<string, string>>({});
  const [freshmanImageLoadingId, setFreshmanImageLoadingId] = useState<string | null>(null);
  const [freshmanReviewingId, setFreshmanReviewingId] = useState<string | null>(null);
  const [freshmanRejectReasons, setFreshmanRejectReasons] = useState<Record<string, string>>({});
  const [circuitBreakers, setCircuitBreakers] = useState<CircuitBreakerRow[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Support Tickets
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [ticketFilter, setTicketFilter] = useState<'all' | SupportTicketItem['status']>('all');
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});

  const [noticeCount, setNoticeCount] = useState(0);
  const noticeReloadRef = useRef<(() => Promise<void>) | null>(null);
  const logSectionRef = useRef<AdminLogSectionHandle>(null);
  const registerNoticeReload = useCallback((reload: () => Promise<void>) => {
    noticeReloadRef.current = reload;
  }, []);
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

  const {
    reportFilter, setReportFilter, takedownRows, flaggedPosts, flaggedFeeds, flaggedGroups,
    allPostsSearch, setAllPostsSearch, searchedPosts, strikeProfiles, modBusyKey,
    loadModeration, handleTakedownDecision, handleTogglePostBlind, handleToggleFeedBlind,
    handleToggleGroupBlind, handleDeleteContentAndPurge, handleBanUser, handleAddUserStrike,
    handleResetStrikes, handleCreateOfficialPost, handleTogglePostHotPin,
  } = useAdminModeration({ selectedAdminUniId, setLoading, showError, showSuccess });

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
      const [
        usersHead,
        recentUsersHead,
        selectedUniHead,
        postsHead,
        ticketsHead,
        reportsHead,
        userRowsRes,
        noticeRowsRes,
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
      setFreshmanVerifications(freshmanRows);
    } finally {
      setLoading(false);
      setUserListRefreshKey((key) => key + 1);
    }
  }, [selectedAdminUniId, freshmanFilter]);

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

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchSupportTickets();
      setTickets(list);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSystem = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    setLoading(true);
    try {
      const [cbRes] = await Promise.all([
        supabase
          .from('university_circuit_breakers')
          .select('university_id, state, consecutive_failures, opened_until, last_error')
          .order('consecutive_failures', { ascending: false })
          .limit(30),
        logSectionRef.current?.loadLogs(),
      ]);
      setCircuitBreakers((cbRes.data as CircuitBreakerRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAllSections = useCallback(async () => {
    await Promise.all([
      loadOverviewAndUsers(),
      loadModeration(),
      loadTickets(),
      loadSystem(),
      noticeReloadRef.current?.(),
    ]);
    showSuccess('最新データに同期しました。');
  }, [loadOverviewAndUsers, loadModeration, loadTickets, loadSystem, showSuccess]);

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
    else if (activeTab === 'notices') void loadSystem();
  }, [
    authorizedEmail,
    activeTab,
    selectedAdminUniId,
    loadOverviewAndUsers,
    loadModeration,
    loadTickets,
    loadSystem,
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
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-ink-primary text-white text-[11px] font-bold">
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
              <p role="alert" className="px-1 text-xs font-semibold text-[var(--kn-status-danger)] break-words [word-break:normal] leading-relaxed">
                {authMessage}
              </p>
            )}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-3 rounded-xl bg-ink-primary text-white text-sm font-bold hover:opacity-90 disabled:opacity-50"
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
    <AdminWorkspaceView
      authorizedEmail={authorizedEmail}
      hasLiveJwt={hasLiveJwt}
      refreshAllSections={refreshAllSections}
      handleSignOutAdmin={handleSignOutAdmin}
      selectedAdminUniId={selectedAdminUniId}
      selectGlobalUniversity={selectGlobalUniversity}
      openAppForUniversity={openAppForUniversity}
      onGoHome={() => router.push('/')}
      tabPillsRef={tabPillsRef}
      pillDragRef={pillDragRef}
      tabIdx={tabIdx}
      overviewMetrics={overviewMetrics}
      tickets={tickets}
      noticeCount={noticeCount}
      tabPillBtnRefs={tabPillBtnRefs}
      switchTab={switchTab}
      feedback={feedback}
      setFeedback={setFeedback}
      viewportRef={viewportRef}
      didSwipeDragRef={didSwipeDragRef}
      handleViewportWheel={handleViewportWheel}
      handlePointerDown={handlePointerDown}
      handleTouchStart={handleTouchStart}
      handleTouchMove={handleTouchMove}
      handleTouchEnd={handleTouchEnd}
      endSwipe={endSwipe}
      trackRef={trackRef}
      freshmanFilter={freshmanFilter}
      setFreshmanFilter={setFreshmanFilter}
      freshmanVerifications={freshmanVerifications}
      freshmanImageMap={freshmanImageMap}
      freshmanReviewingId={freshmanReviewingId}
      freshmanImageLoadingId={freshmanImageLoadingId}
      handleLoadFreshmanImage={handleLoadFreshmanImage}
      freshmanRejectReasons={freshmanRejectReasons}
      setFreshmanRejectReasons={setFreshmanRejectReasons}
      handleReviewFreshman={handleReviewFreshman}
      loading={loading}
      loadOverviewAndUsers={loadOverviewAndUsers}
      userListRefreshKey={userListRefreshKey}
      uniSearchQuery={uniSearchQuery}
      setUniSearchQuery={setUniSearchQuery}
      uniRegionFilter={uniRegionFilter}
      setUniRegionFilter={setUniRegionFilter}
      uniUserCounts={uniUserCounts}
      uniNoticeCounts={uniNoticeCounts}
      ticketFilter={ticketFilter}
      setTicketFilter={setTicketFilter}
      filteredTickets={filteredTickets}
      ticketNotes={ticketNotes}
      setTicketNotes={setTicketNotes}
      handleUpdateTicket={handleUpdateTicket}
      activeTab={activeTab}
      showError={showError}
      showSuccess={showSuccess}
      setNoticeCount={setNoticeCount}
      registerNoticeReload={registerNoticeReload}
      circuitBreakers={circuitBreakers}
      handleResetCircuitBreaker={handleResetCircuitBreaker}
      logSectionRef={logSectionRef}
      uniPickerOpen={uniPickerOpen}
      uniPickerSearch={uniPickerSearch}
      setUniPickerSearch={setUniPickerSearch}
      setUniPickerOpen={setUniPickerOpen}
      uniPickerList={uniPickerList}
      reportFilter={reportFilter}
      setReportFilter={setReportFilter}
      takedownRows={takedownRows}
      flaggedPosts={flaggedPosts}
      flaggedFeeds={flaggedFeeds}
      flaggedGroups={flaggedGroups}
      allPostsSearch={allPostsSearch}
      setAllPostsSearch={setAllPostsSearch}
      searchedPosts={searchedPosts}
      strikeProfiles={strikeProfiles}
      modBusyKey={modBusyKey}
      loadModeration={loadModeration}
      handleTakedownDecision={handleTakedownDecision}
      handleTogglePostBlind={handleTogglePostBlind}
      handleToggleFeedBlind={handleToggleFeedBlind}
      handleToggleGroupBlind={handleToggleGroupBlind}
      handleDeleteContentAndPurge={handleDeleteContentAndPurge}
      handleBanUser={handleBanUser}
      handleAddUserStrike={handleAddUserStrike}
      handleResetStrikes={handleResetStrikes}
      handleCreateOfficialPost={handleCreateOfficialPost}
      handleTogglePostHotPin={handleTogglePostHotPin}
    />
  );
}
