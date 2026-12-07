'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  APP_COMMERCIAL_CONFIG,
  isAdsEnabled,
  isCommercialMode,
  isIapEnabled,
  isReviewBoostEnabled,
} from '@/config/appMode';
import { LEGAL_DOCUMENTS } from '@/data/legalDocuments';
import { UNIVERSITIES } from '@/data/universities';
import {
  fetchSupportTickets,
  finalizeAdminKomaIdWithPurge,
  getAdminIdSignedUrl,
  isMasterUniversityEmail,
  updateSupportTicketStatus,
} from '@/lib/komanaviService';
import {
  computeIdentityCooldownHash,
  loadKomaVerificationRecord,
  recordLocalIdCooldownHash,
  saveKomaVerificationRecord,
} from '@/lib/komaVerification';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { SupportTicketItem } from '@/types/komanavi';

type AdminTab = 'id_verify' | 'moderation' | 'tickets' | 'ocr_review' | 'notices' | 'commercial';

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

interface IdVerificationRow {
  id: string;
  user_id: string;
  university_name: string | null;
  declared_birth_date?: string | null;
  ai_status: 'ai_passed' | 'manual_review' | 'rejected' | 'verified';
  ai_reason: string | null;
  detected_university: string | null;
  age_verified: boolean;
  storage_path?: string | null;
  isLocalDemo?: boolean;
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
  title: string;
  body: string;
  author_id: string | null;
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

interface OcrSubmissionCourse {
  course_code?: string;
  title?: string;
  professor_name?: string;
  day?: number;
  period?: number;
  room?: string;
  semester?: string;
  credits?: number;
}

interface OcrSubmissionRow {
  id: string;
  submitter_id: string | null;
  university_id: string;
  academic_year: number;
  courses: OcrSubmissionCourse[];
  status: 'pending' | 'accepted' | 'rejected';
  created_at: string;
}

const OCR_DAY_LABELS = ['月', '火', '水', '木', '金', '土'] as const;

export default function AdminDashboardPage() {
  const [authorizedEmail, setAuthorizedEmail] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loginEmailInput, setLoginEmailInput] = useState('');
  const [loginPasswordInput, setLoginPasswordInput] = useState('');
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('id_verify');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // ① ID Queue
  const [idRows, setIdRows] = useState<IdVerificationRow[]>([]);
  const [idFilter, setIdFilter] = useState<'all' | 'manual_review' | 'ai_passed'>('all');
  const [previewUrls, setPreviewUrls] = useState<Record<string, string | null>>({});
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [recentPurgeHashes, setRecentPurgeHashes] = useState<
    { id: string; uni: string; decision: 'verified' | 'rejected'; hash: string; at: string }[]
  >([]);

  // ② Moderation & Strikes
  const [reportFilter, setReportFilter] = useState<'pending' | 'resolved' | 'rejected'>('pending');
  const [takedownRows, setTakedownRows] = useState<TakedownReportRow[]>([]);
  const [flaggedPosts, setFlaggedPosts] = useState<ReportedPostRow[]>([]);
  const [strikeProfiles, setStrikeProfiles] = useState<StrikeProfileRow[]>([]);

  // ③ Tickets
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [ticketFilter, setTicketFilter] = useState<'all' | SupportTicketItem['status']>('all');
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});

  // ④ OCR Submissions
  const [ocrRows, setOcrRows] = useState<OcrSubmissionRow[]>([]);
  const [ocrFilter, setOcrFilter] = useState<'pending' | 'accepted' | 'rejected' | 'all'>('pending');
  const [updatingOcrId, setUpdatingOcrId] = useState<string | null>(null);

  // ⑤ Live Notices (Transit / University / Course / Cancel)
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

  useEffect(() => {
    const checkMasterSession = async () => {
      try {
        if (!isSupabaseConfigured || !supabase) {
          return;
        }
        const { data, error } = await supabase.auth.getUser();
        const email = data.user?.email ?? '';
        if (!error && email && isMasterUniversityEmail(email)) {
          setAuthorizedEmail(email);
          setHasLiveJwt(true);
        }
      } finally {
        setAuthChecked(true);
      }
    };
    void checkMasterSession();
  }, []);

  const loadIdQueue = useCallback(async () => {
    const localRec = loadKomaVerificationRecord('local-student');
    const localFallback: IdVerificationRow[] =
      localRec.adminStatus === 'pending_admin' ||
      localRec.aiStatus === 'ai_passed' ||
      localRec.aiStatus === 'manual_review'
        ? [
            {
              id: 'local_local-student',
              user_id: 'local-student',
              university_name: localRec.detectedUniversity || '立命館大学',
              declared_birth_date: localRec.extractedBirthDate ?? '2005-04-01',
              ai_status: localRec.aiStatus === 'ai_passed' ? 'ai_passed' : 'manual_review',
              ai_reason:
                localRec.reason || '端末ローカル申請（AI一次審査済 · 承認時に原本を即時削除しハッシュのみ保持）',
              detected_university: localRec.detectedUniversity ?? null,
              age_verified: true,
              isLocalDemo: true,
              created_at: localRec.submittedAt || new Date().toISOString(),
            },
          ]
        : [];

    if (!isSupabaseConfigured || !supabase) {
      setIdRows(localFallback);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('koma_id_verifications')
        .select(
          'id, user_id, university_name, declared_birth_date, ai_status, ai_reason, detected_university, age_verified, storage_path, created_at'
        )
        .in('ai_status', ['ai_passed', 'manual_review'])
        .order('created_at', { ascending: false })
        .limit(80);
      if (error || !data || data.length === 0) {
        setIdRows(localFallback);
      } else {
        setIdRows(data as IdVerificationRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadModeration = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setTakedownRows([]);
      setFlaggedPosts([]);
      setStrikeProfiles([]);
      return;
    }
    setLoading(true);
    try {
      const [tdRes, postRes, profRes] = await Promise.all([
        supabase
          .from('content_takedown_reports')
          .select('id, university_id, category, target_ref, detail, contact_email, status, created_at')
          .eq('status', reportFilter)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('posts')
          .select('id, title, body, author_id, report_count, is_blinded, created_at')
          .or('is_blinded.eq.true,report_count.gte.1')
          .order('report_count', { ascending: false })
          .limit(40),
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
        status: (String(r.status ?? 'pending') as TakedownReportRow['status']),
        created_at: String(r.created_at ?? new Date().toISOString()),
      }));
      setTakedownRows(mappedTd);
      setFlaggedPosts((postRes.data as ReportedPostRow[] | null) ?? []);
      setStrikeProfiles((profRes.data as StrikeProfileRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  }, [reportFilter]);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchSupportTickets();
      setTickets(list);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOcrSubmissions = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setOcrRows([]);
      return;
    }
    setLoading(true);
    try {
      let query = supabase
        .from('timetable_ocr_submissions')
        .select('id, submitter_id, university_id, academic_year, courses, status, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      if (ocrFilter !== 'all') {
        query = query.eq('status', ocrFilter);
      }
      const { data, error } = await query;
      if (error) {
        setFeedback(`OCR投稿の取得に失敗しました: ${error.message}`);
        setOcrRows([]);
        return;
      }
      const mapped = ((data ?? []) as Array<Record<string, unknown>>).map((row): OcrSubmissionRow => ({
        id: String(row.id),
        submitter_id: row.submitter_id ? String(row.submitter_id) : null,
        university_id: String(row.university_id ?? ''),
        academic_year: Number(row.academic_year) || new Date().getFullYear(),
        courses: Array.isArray(row.courses) ? (row.courses as OcrSubmissionCourse[]) : [],
        status:
          row.status === 'accepted' || row.status === 'rejected'
            ? row.status
            : 'pending',
        created_at: String(row.created_at ?? new Date().toISOString()),
      }));
      setOcrRows(mapped);
    } finally {
      setLoading(false);
    }
  }, [ocrFilter]);

  const loadNotices = useCallback(async () => {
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
      const [nRes, cRes] = await Promise.all([nQuery, cQuery]);
      setNoticeRows((nRes.data as AdminNoticeRow[] | null) ?? []);
      setCancelNoticeRows((cRes.data as AdminCancelNoticeRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  }, [noticeUniId]);

  useEffect(() => {
    if (!authorizedEmail) return;
    setFeedback(null);
    if (activeTab === 'id_verify') void loadIdQueue();
    else if (activeTab === 'moderation') void loadModeration();
    else if (activeTab === 'tickets') void loadTickets();
    else if (activeTab === 'ocr_review') void loadOcrSubmissions();
    else if (activeTab === 'notices') void loadNotices();
  }, [authorizedEmail, activeTab, loadIdQueue, loadModeration, loadTickets, loadOcrSubmissions, loadNotices]);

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
    setAuthBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmed,
        password,
      });
      if (error || !data.user?.email || !isMasterUniversityEmail(data.user.email)) {
        if (data.user) {
          await supabase.auth.signOut().catch(() => {});
        }
        setAuthMessage('権限がありません / 認証に失敗しました。');
        return;
      }
      setAuthorizedEmail(data.user.email);
      setHasLiveJwt(true);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoadSignedPreview = async (row: IdVerificationRow) => {
    if (!row.storage_path) return;
    setLoadingPreviewId(row.id);
    const url = await getAdminIdSignedUrl(row.storage_path);
    setLoadingPreviewId(null);
    setPreviewUrls((prev) => ({ ...prev, [row.id]: url }));
  };

  const handleFinalizeId = async (row: IdVerificationRow, decision: 'verified' | 'rejected') => {
    const hash = await computeIdentityCooldownHash({
      universityName: row.university_name || row.detected_university || 'unknown',
      birthDate: row.declared_birth_date || '1999-01-01',
      userId: row.user_id,
    });

    if (!row.isLocalDemo) {
      await finalizeAdminKomaIdWithPurge({
        verificationId: row.id,
        decision,
        storagePath: row.storage_path,
        identityHash: hash,
      });
    }

    recordLocalIdCooldownHash(hash);
    const existing = loadKomaVerificationRecord(row.user_id);
    const purgedAt = new Date().toISOString();
    saveKomaVerificationRecord(row.user_id, {
      ...existing,
      aiStatus: decision === 'verified' ? 'ai_passed' : 'rejected',
      adminStatus: decision === 'verified' ? 'approved' : 'rejected',
      cooldownHash: hash,
      purgedAt,
      reason:
        decision === 'verified'
          ? '運営事務局により承認されました（提出画像は即時破棄済）'
          : '運営事務局により差し戻しとなりました（提出画像は即時破棄済）',
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('komanavi-verify-updated', {
          detail: { userId: row.user_id, decision },
        })
      );
    }

    setPreviewUrls((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    setIdRows((prev) => prev.filter((r) => r.id !== row.id));
    setRecentPurgeHashes((prev) => [
      {
        id: row.id,
        uni: row.university_name || row.detected_university || '不明大学',
        decision,
        hash,
        at: new Date().toLocaleTimeString('ja-JP'),
      },
      ...prev.slice(0, 7),
    ]);
    setFeedback(
      `${decision === 'verified' ? '承認' : '否認'}を完了しました。原本画像は即時永久削除され、SHA-256ハッシュ（${hash.slice(0, 14)}…）のみ30日間クールダウン記録に保存しました。`
    );
  };

  const handleTakedownDecision = async (id: string, nextStatus: 'resolved' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) return;
    await supabase
      .from('content_takedown_reports')
      .update({ status: nextStatus, resolved_at: new Date().toISOString() })
      .eq('id', id);
    setTakedownRows((prev) => prev.filter((r) => r.id !== id));
    setFeedback(nextStatus === 'resolved' ? '権利申告を対応済みにしました。' : '権利申告を却下しました。');
  };

  const handleTogglePostBlind = async (postId: string, nextBlind: boolean) => {
    if (!isSupabaseConfigured || !supabase) return;
    await supabase.from('posts').update({ is_blinded: nextBlind }).eq('id', postId);
    setFlaggedPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, is_blinded: nextBlind } : p)));
    setFeedback(nextBlind ? '投稿を非表示（ブラインド）にしました。' : '投稿のブラインドを解除しました。');
  };

  const handleResetStrikes = async (userId: string) => {
    if (!isSupabaseConfigured || !supabase) return;
    await supabase
      .from('student_profiles')
      .update({ strike_count: 0, posting_restricted_until: null })
      .eq('user_id', userId);
    setStrikeProfiles((prev) => prev.filter((u) => u.user_id !== userId));
    setFeedback('ユーザーの警告ストライクを解除しました。');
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
    setFeedback('問い合わせステータスを更新しました。');
  };

  const handleOcrDecision = async (submissionId: string, nextStatus: 'accepted' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) return;
    setUpdatingOcrId(submissionId);
    try {
      const { error } = await supabase
        .from('timetable_ocr_submissions')
        .update({ status: nextStatus })
        .eq('id', submissionId);
      if (error) {
        setFeedback(`OCR審査の更新に失敗しました: ${error.message}`);
        return;
      }
      setOcrRows((prev) =>
        ocrFilter === 'pending'
          ? prev.filter((row) => row.id !== submissionId)
          : prev.map((row) => (row.id === submissionId ? { ...row, status: nextStatus } : row))
      );
      setFeedback(
        nextStatus === 'accepted'
          ? 'OCR時間割投稿を承認（カタログ候補として受理）しました。'
          : 'OCR時間割投稿を却下しました。'
      );
    } finally {
      setUpdatingOcrId(null);
    }
  };

  const handlePublishNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured || !supabase) return;
    if (!hasLiveJwt) {
      setFeedback('Supabase Authの管理者JWTセッションが必要です。右上の「Supabase再認証」からパスワードログインしてください。');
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
          setFeedback(`休講・補講通知の配信に失敗しました: ${error.message}`);
          return;
        }
        setFeedback(`${targetIds.length}校へ休講・補講通知（${noticeCourseTitle.trim()}）を配信しました。`);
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
          setFeedback(`お知らせの配信に失敗しました: ${error.message}`);
          return;
        }
        setFeedback(`${targetIds.length}校へお知らせ（${noticeCategory}）を配信しました。`);
      }

      setNoticeTitle('');
      setNoticeBody('');
      setNoticeCourseTitle('');
      setNoticeSourceUrl('');
      await loadNotices();
    } finally {
      setPublishingNotice(false);
    }
  };

  const handleDeleteHomeNotice = async (id: string) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase.from('university_notices').delete().eq('id', id);
    if (error) {
      setFeedback(`削除に失敗しました: ${error.message}`);
      return;
    }
    setNoticeRows((prev) => prev.filter((r) => r.id !== id));
    setFeedback('お知らせを削除しました。');
  };

  const handleDeleteCancelNotice = async (id: string) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase.from('university_cancel_notices').delete().eq('id', id);
    if (error) {
      setFeedback(`削除に失敗しました: ${error.message}`);
      return;
    }
    setCancelNoticeRows((prev) => prev.filter((r) => r.id !== id));
    setFeedback('休講・学事通知を削除しました。');
  };

  const filteredIdRows = useMemo(() => {
    if (idFilter === 'all') return idRows;
    return idRows.filter((r) => r.ai_status === idFilter);
  }, [idRows, idFilter]);

  const filteredTickets = useMemo(() => {
    if (ticketFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === ticketFilter);
  }, [tickets, ticketFilter]);

  const commercialReady = isCommercialMode();
  const hasIosAdmob = Boolean(process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID);
  const hasAndAdmob = Boolean(process.env.NEXT_PUBLIC_ADMOB_ANDROID_BANNER_ID);
  const hasIosRc = Boolean(process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY);
  const hasAndRc = Boolean(process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY);
  const legalTabsReady = Object.keys(LEGAL_DOCUMENTS).length >= 5;

  const preflightItems = [
    {
      label: 'リリースモード切替 (src/config/appMode.ts)',
      detail: `commercialEnabled = ${String(APP_COMMERCIAL_CONFIG.commercialEnabled)}`,
      status: commercialReady ? '商用ON' : 'MVP待機中（広告・課金非表示）',
      ok: commercialReady,
    },
    {
      label: 'AdMob / RevenueCat / ReviewBoost 連携フラグ',
      detail: `Ads=${String(isAdsEnabled())} / IAP=${String(isIapEnabled())} / Boost=${String(isReviewBoostEnabled())}`,
      status: commercialReady ? '稼働準備済' : 'MVPセーフモード',
      ok: true,
    },
    {
      label: 'AdMob 本番広告ユニットID (.env)',
      detail: `iOS: ${hasIosAdmob ? '設定済' : 'テストID使用'} / Android: ${hasAndAdmob ? '設定済' : 'テストID使用'}`,
      status: hasIosAdmob && hasAndAdmob ? '設定済' : '要リリース前確認',
      ok: hasIosAdmob && hasAndAdmob,
    },
    {
      label: 'RevenueCat ストア課金APIキー (.env)',
      detail: `iOS: ${hasIosRc ? '設定済' : '未設定'} / Android: ${hasAndRc ? '設定済' : '未設定'}`,
      status: hasIosRc && hasAndRc ? '設定済' : 'ストア申請前設定',
      ok: hasIosRc && hasAndRc,
    },
    {
      label: '特商法・利用規約・プライバシーポリシー',
      detail: `${Object.keys(LEGAL_DOCUMENTS).length}法務ドキュメント格納済`,
      status: legalTabsReady ? '準備完了' : '要確認',
      ok: legalTabsReady,
    },
    {
      label: '身分証原本即時パージ・SHA-256 30日冷却',
      detail: '承認/否認直後にStorage原本を完全削除しハッシュのみ保持',
      status: '厳格保護稼働中',
      ok: true,
    },
  ];

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#F4F4F5] flex items-center justify-center text-[#71717A] text-sm">
        管理者認証を確認中...
      </div>
    );
  }

  if (!authorizedEmail) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-7 shadow-sm space-y-5">
          <div className="space-y-1">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold">
              KOMANAVI ADMIN CONSOLE
            </span>
            <h1 className="text-xl font-bold text-[#111111] pt-1">運営マスター専用ログイン</h1>
            <p className="text-xs text-[#71717A] leading-relaxed">
              一般学生画面からは分離された PC 管理コンソールです。運営マスターアカウントで認証してください。
            </p>
          </div>

          <form onSubmit={(e) => void handleMasterSignIn(e)} className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-[#52525B] mb-1">マスターメールアドレス</label>
              <input
                type="email"
                required
                value={loginEmailInput}
                onChange={(e) => setLoginEmailInput(e.target.value)}
                placeholder="admin@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-sm outline-none focus:border-[#111111]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#52525B] mb-1">パスワード</label>
              <input
                type="password"
                required
                value={loginPasswordInput}
                onChange={(e) => setLoginPasswordInput(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-sm outline-none focus:border-[#111111]"
              />
            </div>
            {authMessage && (
              <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs font-bold">
                {authMessage}
              </div>
            )}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-sm font-bold hover:opacity-90 disabled:opacity-50"
            >
              {authBusy ? '認証中...' : '管理コンソールへ入室'}
            </button>
          </form>

          <div className="pt-2 border-t border-[#E4E4E7] flex justify-between items-center text-xs text-[#71717A]">
            <Link href="/" className="underline hover:text-[#111111]">
              ← コマナビ一般画面へ戻る
            </Link>
            <span>Access Restricted</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F4F5] text-[#111111]">
      {/* Wide Desktop Header */}
      <header className="bg-[#FFFFFF] border-b border-[#E4E4E7] sticky top-0 z-20">
        <div className="max-w-[1280px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#111111] text-[#FFFFFF] flex items-center justify-center font-bold text-sm">
              K
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-[#111111]">KomaNavi 運営マスターコンソール (/admin)</h1>
                <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[10px] font-bold">
                  原本即時破棄ポリシー適用済
                </span>
              </div>
              <p className="text-xs text-[#71717A]">
                ログイン中: <span className="font-mono font-bold text-[#111111]">{authorizedEmail}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isSupabaseConfigured && !hasLiveJwt && (
              <button
                type="button"
                onClick={() => {
                  setLoginEmailInput(authorizedEmail || '');
                  setAuthorizedEmail(null);
                }}
                className="px-3.5 py-2 rounded-xl bg-[#FEF3C7] border border-[#F59E0B] text-xs font-bold text-[#92400E] hover:bg-[#FDE68A]"
              >
                Supabase再認証（JWT未取得）
              </button>
            )}
            <Link
              href="/"
              className="px-3.5 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs font-bold text-[#111111] hover:border-[#111111]"
            >
              学生アプリ (/ ) を開く
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Navigation + KPI Sidebar */}
        <aside className="lg:col-span-3 space-y-4">
          <nav className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-2 space-y-1">
            {[
              { id: 'id_verify' as const, label: '① 身分証・本人確認審査', badge: `${idRows.length}件` },
              { id: 'moderation' as const, label: '② 通報・ブラインド・警告管理', badge: `${takedownRows.length + flaggedPosts.length}` },
              { id: 'tickets' as const, label: '③ お問い合わせ・バグ報告', badge: `${tickets.filter((t) => t.status === 'open').length}件` },
              { id: 'ocr_review' as const, label: '④ OCR時間割投稿審査', badge: `${ocrRows.filter((r) => r.status === 'pending').length}件` },
              { id: 'notices' as const, label: '⑤ お知らせ配信（交通・大学・休講）', badge: `${noticeRows.length + cancelNoticeRows.length}件` },
              { id: 'commercial' as const, label: '⑥ 商用化チェック・法務', badge: commercialReady ? 'ON' : 'MVP' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left text-xs font-bold transition ${
                  activeTab === item.id
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'text-[#52525B] hover:bg-[#F4F4F5]'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] ${
                    activeTab === item.id ? 'bg-[#FFFFFF]/20 text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#71717A]'
                  }`}
                >
                  {item.badge}
                </span>
              </button>
            ))}
          </nav>

          <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-4 space-y-2">
            <div className="text-xs font-bold text-[#111111]">直近の原本破棄・ハッシュ監査ログ</div>
            {recentPurgeHashes.length === 0 ? (
              <p className="text-[11px] text-[#71717A]">
                審査（承認・否認）を行うと原本画像は Storage から即時に完全削除され、SHA-256 ハッシュのみここに記録されます。
              </p>
            ) : (
              <div className="space-y-1.5">
                {recentPurgeHashes.map((log) => (
                  <div key={`${log.id}-${log.at}`} className="p-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10px] space-y-0.5">
                    <div className="flex items-center justify-between font-bold">
                      <span>{log.uni}</span>
                      <span className={log.decision === 'verified' ? 'text-[#059669]' : 'text-[#DC2626]'}>
                        {log.decision === 'verified' ? '承認・破棄済' : '否認・破棄済'}
                      </span>
                    </div>
                    <div className="font-mono text-[#71717A] truncate">SHA256: {log.hash}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Content Panel */}
        <section className="lg:col-span-9 space-y-4">
          {feedback && (
            <div className="p-3.5 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-bold">
              {feedback}
            </div>
          )}

          {activeTab === 'id_verify' && (
            <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E4E4E7]">
                <div>
                  <h2 className="text-base font-bold text-[#111111]">本人確認待機キュー（AI 1次判定 + 要目視確認）</h2>
                  <p className="text-xs text-[#71717A]">
                    承認または否認を実行した瞬間、Storage（koma-id-verify）の原本画像は即時永久削除され、単方向 SHA-256 ハッシュのみ30日間の再申請制御用に保持されます。
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {[
                    { id: 'all' as const, label: `すべて (${idRows.length})` },
                    { id: 'manual_review' as const, label: '曖昧・要目視のみ' },
                    { id: 'ai_passed' as const, label: 'AI一次通過' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setIdFilter(f.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                        idFilter === f.id
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="py-12 text-center text-sm text-[#71717A]">読み込み中...</div>
              ) : filteredIdRows.length === 0 ? (
                <div className="py-14 text-center rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                  <div className="text-sm font-bold text-[#111111]">現在待機中の本人確認リクエストはありません</div>
                  <p className="text-xs text-[#71717A]">新規提出があるとAI 1次結果とともに一覧表示されます。</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredIdRows.map((row) => (
                    <div key={row.id} className="p-4 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              row.ai_status === 'ai_passed'
                                ? 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]'
                                : 'bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]'
                            }`}
                          >
                            {row.ai_status === 'ai_passed' ? 'AI 1次判定: 通過' : 'AI 1次判定: 要目視確認'}
                          </span>
                          <span className="font-mono text-[10.5px] text-[#71717A]">
                            {new Date(row.created_at).toLocaleString('ja-JP')}
                          </span>
                        </div>

                        <div className="text-sm font-bold text-[#111111]">
                          申請大学: {row.university_name || '未指定'} · 判定大学: {row.detected_university || '確認中'}
                        </div>
                        <div className="text-xs text-[#52525B]">
                          申告生年月日: {row.declared_birth_date || '未入力'} ·{' '}
                          <span className={row.age_verified ? 'text-[#059669] font-bold' : 'text-[#DC2626] font-bold'}>
                            {row.age_verified ? '18歳以上確認済' : '年齢確認要'}
                          </span>
                        </div>
                        {row.ai_reason && (
                          <p className="text-xs text-[#52525B] bg-[#FFFFFF] p-2.5 rounded-xl border border-[#E4E4E7]">
                            AI判定所見: {row.ai_reason}
                          </p>
                        )}

                        {row.storage_path && (
                          <div>
                            {previewUrls[row.id] ? (
                              <Image
                                src={previewUrls[row.id]!}
                                alt="本人確認書類プレビュー"
                                width={640}
                                height={420}
                                unoptimized
                                className="w-full h-auto max-h-[210px] object-contain rounded-xl bg-[#FFFFFF] border border-[#E4E4E7]"
                              />
                            ) : (
                              <button
                                type="button"
                                disabled={loadingPreviewId === row.id}
                                onClick={() => void handleLoadSignedPreview(row)}
                                className="w-full py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-xs font-bold text-[#111111] hover:border-[#111111]"
                              >
                                {loadingPreviewId === row.id ? '署名URL生成中...' : '署名付きURLで原本画像を表示（180秒有効）'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2 pt-2 border-t border-[#E4E4E7]">
                        <button
                          type="button"
                          onClick={() => void handleFinalizeId(row, 'verified')}
                          className="flex-1 py-2.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-xs font-bold hover:opacity-90"
                        >
                          承認して原本即時削除
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleFinalizeId(row, 'rejected')}
                          className="flex-1 py-2.5 rounded-xl bg-[#FFFFFF] border border-[#FECACA] text-[#DC2626] text-xs font-bold hover:bg-[#FEF2F2]"
                        >
                          否認して原本即時削除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'moderation' && (
            <div className="space-y-4">
              <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E4E4E7]">
                  <div>
                    <h2 className="text-base font-bold text-[#111111]">権利侵害・削除申告キュー</h2>
                    <p className="text-xs text-[#71717A]">著作権・プライバシー申告の対応状況</p>
                  </div>
                  <div className="flex gap-1.5">
                    {(['pending', 'resolved', 'rejected'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setReportFilter(st)}
                        className={`px-3 py-1 rounded-full text-xs font-bold border ${
                          reportFilter === st
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {st === 'pending' ? '未対応' : st === 'resolved' ? '対応済' : '却下済'}
                      </button>
                    ))}
                  </div>
                </div>
                {takedownRows.length === 0 ? (
                  <p className="text-xs text-[#71717A] py-4">該当する申告はありません。</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {takedownRows.map((row) => (
                      <div key={row.id} className="p-3.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                        <div className="flex justify-between text-xs">
                          <span className="font-bold">{row.category}</span>
                          <span className="text-[#71717A]">{new Date(row.created_at).toLocaleDateString('ja-JP')}</span>
                        </div>
                        <div className="text-xs font-bold text-[#111111]">{row.target}</div>
                        <p className="text-xs text-[#52525B] whitespace-pre-line">{row.detail}</p>
                        {reportFilter === 'pending' && (
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleTakedownDecision(row.id, 'resolved')}
                              className="flex-1 py-1.5 rounded-lg bg-[#111111] text-[#FFFFFF] text-xs font-bold"
                            >
                              対応完了
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTakedownDecision(row.id, 'rejected')}
                              className="flex-1 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-xs font-bold"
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#111111]">通報・自動ブラインド投稿（3件以上で自動非表示）</h3>
                  {flaggedPosts.length === 0 ? (
                    <p className="text-xs text-[#71717A]">通報累積投稿はありません。</p>
                  ) : (
                    flaggedPosts.map((p) => (
                      <div key={p.id} className="p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#111111] truncate">{p.title}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#DC2626] font-bold">
                            通報 {p.report_count}件
                          </span>
                        </div>
                        <p className="text-xs text-[#52525B] line-clamp-2">{p.body}</p>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[11px] font-bold">
                            状態: {p.is_blinded ? 'ブラインド非表示中' : '表示中'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleTogglePostBlind(p.id, !p.is_blinded)}
                            className="px-3 py-1 rounded-lg bg-[#111111] text-[#FFFFFF] text-[11px] font-bold"
                          >
                            {p.is_blinded ? 'ブラインド解除' : '強制非表示'}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-3">
                  <h3 className="text-sm font-bold text-[#111111]">警告ストライク累積ユーザー（3回で投稿制限）</h3>
                  {strikeProfiles.length === 0 ? (
                    <p className="text-xs text-[#71717A]">警告対象ユーザーはいません。</p>
                  ) : (
                    strikeProfiles.map((u) => (
                      <div key={u.user_id} className="p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#111111]">{u.nickname || u.user_id.slice(0, 8)}</div>
                          <div className="text-[11px] text-[#DC2626] font-bold">
                            累積ストライク: {u.strike_count} / 3
                            {u.posting_restricted_until ? '（7日間投稿停止中）' : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleResetStrikes(u.user_id)}
                          className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-xs font-bold hover:border-[#111111]"
                        >
                          制限解除
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'tickets' && (
            <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E4E7]">
                <div>
                  <h2 className="text-base font-bold text-[#111111]">ユーザー問い合わせ・バグ報告一覧</h2>
                  <p className="text-xs text-[#71717A]">マイページ「お問い合わせ・バグ報告」から送信されたチケットを管理します。</p>
                </div>
                <div className="flex gap-1.5">
                  {(['all', 'open', 'in_progress', 'resolved'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTicketFilter(st)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border ${
                        ticketFilter === st
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {st === 'all' ? 'すべて' : st === 'open' ? '未対応' : st === 'in_progress' ? '調査中' : '完了'}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTickets.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#71717A] bg-[#FAFAFA] rounded-xl border border-[#E4E4E7]">
                  表示するチケットはありません
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTickets.map((t) => (
                    <div key={t.id} className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold">
                            {t.category}
                          </span>
                          <span className="text-sm font-bold text-[#111111]">{t.subject}</span>
                        </div>
                        <span className="text-[11px] text-[#71717A]">
                          {t.email || '匿名'} · {new Date(t.createdAt).toLocaleString('ja-JP')}
                        </span>
                      </div>
                      <p className="text-xs text-[#52525B] whitespace-pre-line">{t.detail}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={ticketNotes[t.id] ?? t.adminNote ?? ''}
                          onChange={(e) => setTicketNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="運営対応メモ・返信内容..."
                          className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-xs outline-none focus:border-[#111111]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleUpdateTicket(t.id, 'in_progress')}
                          className="px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-xs font-bold"
                        >
                          調査中
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUpdateTicket(t.id, 'resolved')}
                          className="px-3 py-1.5 rounded-lg bg-[#111111] text-[#FFFFFF] text-xs font-bold"
                        >
                          対応完了
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'ocr_review' && (
            <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E4E7]">
                <div>
                  <h2 className="text-base font-bold text-[#111111]">OCR時間割投稿の審査・承認キュー</h2>
                  <p className="text-xs text-[#71717A]">
                    ユーザーから送信された時間割スクショ解析候補を確認し、カタログ反映候補として承認（accepted）または却下（rejected）します。
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {(['pending', 'accepted', 'rejected', 'all'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setOcrFilter(st)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border ${
                        ocrFilter === st
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {st === 'pending' ? '審査待ち' : st === 'accepted' ? '承認済' : st === 'rejected' ? '却下' : 'すべて'}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="py-10 text-center text-xs text-[#71717A]">OCR投稿データを読み込み中...</div>
              ) : ocrRows.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#71717A] bg-[#FAFAFA] rounded-xl border border-[#E4E4E7]">
                  該当するOCR時間割投稿はありません
                </div>
              ) : (
                <div className="space-y-3">
                  {ocrRows.map((row) => (
                    <div key={row.id} className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold">
                            {row.university_id}
                          </span>
                          <span className="text-xs font-bold text-[#111111]">
                            {row.academic_year}年度 · {row.courses.length}科目
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              row.status === 'accepted'
                                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                                : row.status === 'rejected'
                                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                                  : 'bg-[#FEF9C3] border-[#FDE047] text-[#854D0E]'
                            }`}
                          >
                            {row.status === 'accepted' ? '承認済' : row.status === 'rejected' ? '却下' : '審査待ち'}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#71717A]">
                          {row.submitter_id ? `${row.submitter_id.slice(0, 8)}…` : '管理者'} ·{' '}
                          {new Date(row.created_at).toLocaleString('ja-JP')}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                        {row.courses.slice(0, 12).map((course, idx) => {
                          const dayLabel =
                            typeof course.day === 'number' ? OCR_DAY_LABELS[course.day] ?? '月' : '?';
                          const periodLabel = typeof course.period === 'number' ? `${course.period}限` : '';
                          return (
                            <div
                              key={`${row.id}-${course.course_code ?? idx}-${idx}`}
                              className="px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-[#111111] truncate">
                                  {dayLabel}{periodLabel} {course.title || '無題講義'}
                                </div>
                                <div className="text-[10px] text-[#71717A] truncate">
                                  {[course.professor_name, course.room, course.course_code].filter(Boolean).join(' · ') || '詳細未入力'}
                                </div>
                              </div>
                              {typeof course.credits === 'number' && (
                                <span className="shrink-0 text-[10px] font-bold text-[#52525B]">
                                  {course.credits}単位
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {row.courses.length > 12 && (
                        <div className="text-[11px] text-[#71717A]">ほか {row.courses.length - 12}科目</div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        {row.status !== 'accepted' && (
                          <button
                            type="button"
                            disabled={updatingOcrId === row.id}
                            onClick={() => void handleOcrDecision(row.id, 'accepted')}
                            className="px-4 py-1.5 rounded-lg bg-[#111111] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
                          >
                            承認して受理
                          </button>
                        )}
                        {row.status !== 'rejected' && (
                          <button
                            type="button"
                            disabled={updatingOcrId === row.id}
                            onClick={() => void handleOcrDecision(row.id, 'rejected')}
                            className="px-4 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-xs font-bold text-[#DC2626] hover:border-[#DC2626] disabled:opacity-50"
                          >
                            却下する
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'notices' && (
            <div className="space-y-4">
              <form onSubmit={handlePublishNotice} className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E4E4E7]">
                  <div>
                    <h2 className="text-base font-bold text-[#111111]">大学公式・周辺交通・講義/休講お知らせ配信</h2>
                    <p className="text-xs text-[#71717A]">
                      配信すると対象大学のホーム上段お知らせ・教務通知DM（Realtime）・受講者マッチングへ即座に反映されます。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadNotices()}
                    className="px-3 py-1.5 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] text-xs font-bold hover:border-[#111111]"
                  >
                    再読込
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#52525B] mb-1">対象大学</label>
                    <select
                      value={noticeUniId}
                      onChange={(e) => setNoticeUniId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs font-semibold"
                    >
                      <option value="ALL">全55大学（一斉配信）</option>
                      {UNIVERSITIES.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.id})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#52525B] mb-1">お知らせ種別</label>
                    <select
                      value={noticeCategory}
                      onChange={(e) =>
                        setNoticeCategory(e.target.value as 'transit' | 'university' | 'course' | 'cancel_notice')
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs font-semibold"
                    >
                      <option value="university">大学公式（ホーム＋教務通知）</option>
                      <option value="transit">周辺交通情報（電車・バス遅延）</option>
                      <option value="course">履修中講義お知らせ（科目名一致で表示）</option>
                      <option value="cancel_notice">休講・補講・教室変更（Realtime DM＋時間割連動）</option>
                    </select>
                  </div>
                  <div className="flex items-end pb-1">
                    {noticeCategory === 'cancel_notice' ? (
                      <select
                        value={noticeCancelType}
                        onChange={(e) => setNoticeCancelType(e.target.value as 'cancelled' | 'makeup' | 'room_change')}
                        className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs font-semibold"
                      >
                        <option value="cancelled">休講連絡</option>
                        <option value="makeup">補講連絡</option>
                        <option value="room_change">教室変更</option>
                      </select>
                    ) : (
                      <label className="flex items-center gap-2 text-xs font-bold text-[#111111] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={noticeImportant}
                          onChange={(e) => setNoticeImportant(e.target.checked)}
                        />
                        重要アラートとして強調（赤バッジ＋アプリ内通知）
                      </label>
                    )}
                  </div>
                </div>

                {(noticeCategory === 'course' || noticeCategory === 'cancel_notice') && (
                  <div>
                    <label className="block text-[11px] font-bold text-[#52525B] mb-1">
                      対象講義名（学生の時間割の科目名と自動照合されます）
                    </label>
                    <input
                      type="text"
                      value={noticeCourseTitle}
                      onChange={(e) => setNoticeCourseTitle(e.target.value)}
                      placeholder="例: 憲法Ⅰ / データ構造とアルゴリズム"
                      required={noticeCategory === 'cancel_notice'}
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs outline-none focus:border-[#111111]"
                    />
                  </div>
                )}

                {noticeCategory !== 'cancel_notice' && (
                  <div>
                    <label className="block text-[11px] font-bold text-[#52525B] mb-1">タイトル</label>
                    <input
                      type="text"
                      value={noticeTitle}
                      onChange={(e) => setNoticeTitle(e.target.value)}
                      placeholder="例: JR嵯峨野線 列車遅延（約15分遅れ）"
                      required
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs outline-none focus:border-[#111111]"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#52525B] mb-1">詳細本文</label>
                    <textarea
                      value={noticeBody}
                      onChange={(e) => setNoticeBody(e.target.value)}
                      rows={2}
                      placeholder="学生に表示される詳細メッセージ..."
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs outline-none focus:border-[#111111]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#52525B] mb-1">出典URL（任意）</label>
                    <input
                      type="url"
                      value={noticeSourceUrl}
                      onChange={(e) => setNoticeSourceUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-xs outline-none focus:border-[#111111]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={publishingNotice}
                  className="px-5 py-2.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-xs font-bold hover:opacity-90 disabled:opacity-50"
                >
                  {publishingNotice ? '配信中...' : 'お知らせを配信する'}
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-2.5">
                  <h3 className="text-sm font-bold text-[#111111]">配信済みホームお知らせ ({noticeRows.length})</h3>
                  {noticeRows.length === 0 ? (
                    <p className="text-xs text-[#71717A]">該当大学のお知らせはありません。</p>
                  ) : (
                    noticeRows.map((n) => (
                      <div key={n.id} className="p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-[#111111]">
                            [{n.university_id}] {n.category} {n.is_important ? '· 重要' : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteHomeNotice(n.id)}
                            className="text-[#DC2626] font-bold hover:underline"
                          >
                            削除
                          </button>
                        </div>
                        <div className="text-xs font-bold text-[#111111]">{n.title}</div>
                        <div className="text-[11px] text-[#52525B] line-clamp-2">{n.body}</div>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-2.5">
                  <h3 className="text-sm font-bold text-[#111111]">配信済み休講・学事通知 ({cancelNoticeRows.length})</h3>
                  {cancelNoticeRows.length === 0 ? (
                    <p className="text-xs text-[#71717A]">該当大学の休講・学事通知はありません。</p>
                  ) : (
                    cancelNoticeRows.map((c) => (
                      <div key={c.id} className="p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-[#111111]">
                            [{c.university_id}] {c.notice_type} · {c.target_date}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCancelNotice(c.id)}
                            className="text-[#DC2626] font-bold hover:underline"
                          >
                            削除
                          </button>
                        </div>
                        <div className="text-xs font-bold text-[#111111]">{c.course_title}</div>
                        {c.detail && <div className="text-[11px] text-[#52525B] line-clamp-2">{c.detail}</div>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'commercial' && (
            <div className="bg-[#FFFFFF] rounded-2xl border border-[#E4E4E7] p-5 space-y-3">
              <div className="pb-2 border-b border-[#E4E4E7]">
                <h2 className="text-base font-bold text-[#111111]">商用化リリースチェック (AdMob / RevenueCat / 法務)</h2>
                <p className="text-xs text-[#71717A]">
                  現在は MVP モード（<code>commercialEnabled: false</code>）として全広告・有料アイテムを非表示運用しています。
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {preflightItems.map((item) => (
                  <div key={item.label} className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#111111]">{item.label}</div>
                      <div className="text-[11px] text-[#71717A] mt-0.5 truncate">{item.detail}</div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 border ${
                        item.ok
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                          : 'bg-[#FEF9C3] border-[#FDE047] text-[#854D0E]'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
