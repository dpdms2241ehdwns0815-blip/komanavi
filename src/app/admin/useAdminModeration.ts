'use client';

import { useCallback, useState } from 'react';
import {
  adminBanUser,
  adminCreateOfficialPost,
  adminDeleteContentAndPurge,
  adminUpdatePostOfficialPin,
} from '@/lib/komanaviService';
import { isMissingColumnPostgrestError } from '@/lib/komanavi/shared';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { OfficialBadgeLabel } from '@/types/komanavi';
import type { TakedownReportRow, ReportedPostRow, ReportedFeedRow, ReportedGroupRow, StrikeProfileRow } from '@/components/admin/AdminReportSection';

type UseAdminModerationOptions = {
  selectedAdminUniId: string;
  setLoading: (loading: boolean) => void;
  showError: (message: string) => void;
  showSuccess: (message: string) => void;
};

export function useAdminModeration({ selectedAdminUniId, setLoading, showError, showSuccess }: UseAdminModerationOptions) {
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
      const buildPostSearchQuery = (includeOfficialColumns: boolean) => {
        const cols = includeOfficialColumns
          ? 'id, university_id, title, body, author_id, images, report_count, is_blinded, is_official, official_badge, hot_pinned, hot_pin_until, created_at'
          : 'id, university_id, title, body, author_id, images, report_count, is_blinded, created_at';
        let q = supabase!
          .from('posts')
          .select(cols)
          .eq('university_id', selectedAdminUniId)
          .order('created_at', { ascending: false })
          .limit(40);
        const cleanPostSearch = allPostsSearch.trim();
        if (cleanPostSearch) {
          q = q.or(`title.ilike.%${cleanPostSearch}%,body.ilike.%${cleanPostSearch}%`);
        }
        return q;
      };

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
        buildPostSearchQuery(true),
        supabase
          .from('student_profiles')
          .select('user_id, nickname, university_id, strike_count, posting_restricted_until')
          .gt('strike_count', 0)
          .order('strike_count', { ascending: false })
          .limit(40),
      ]);

      let resolvedSearchRows: ReportedPostRow[] = (searchRes.data as ReportedPostRow[] | null) ?? [];
      if (searchRes.error && isMissingColumnPostgrestError(searchRes.error)) {
        const fallbackSearchRes = await buildPostSearchQuery(false);
        resolvedSearchRows = (fallbackSearchRes.data as ReportedPostRow[] | null) ?? [];
      }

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
      setSearchedPosts(resolvedSearchRows);
      setStrikeProfiles((profRes.data as StrikeProfileRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  }, [reportFilter, selectedAdminUniId, allPostsSearch, setLoading]);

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

  const handleCreateOfficialPost = async (params: {
    boardName: string;
    title: string;
    body: string;
    officialBadge: OfficialBadgeLabel;
    hotPinned: boolean;
    hotPinDays: number | null;
  }): Promise<boolean> => {
    const busyId = `official_create:${selectedAdminUniId}`;
    setModBusyKey(busyId);
    try {
      const res = await adminCreateOfficialPost({
        universityId: selectedAdminUniId,
        boardName: params.boardName,
        title: params.title,
        body: params.body,
        officialBadge: params.officialBadge,
        hotPinned: params.hotPinned,
        hotPinDays: params.hotPinDays,
      });
      if (!res.ok) {
        showError(res.error || '公式ガイド投稿の作成に失敗しました。');
        return false;
      }
      await loadModeration();
      showSuccess(
        params.hotPinned
          ? `「${params.officialBadge}」を投稿し、HOT掲示板に固定しました。`
          : `「${params.officialBadge}」を投稿しました。`
      );
      return true;
    } finally {
      setModBusyKey(null);
    }
  };

  const handleTogglePostHotPin = async (
    post: ReportedPostRow,
    nextHotPinned: boolean,
    badge?: OfficialBadgeLabel
  ): Promise<void> => {
    const busyId = `hot_pin:${post.id}`;
    setModBusyKey(busyId);
    try {
      const res = await adminUpdatePostOfficialPin({
        postId: post.id,
        isOfficial: nextHotPinned ? true : Boolean(post.is_official),
        hotPinned: nextHotPinned,
        officialBadge: badge ?? post.official_badge ?? '公式ガイド',
      });
      if (!res.ok) {
        showError(res.error || 'HOT固定状態の更新に失敗しました。');
        return;
      }
      setSearchedPosts((prev) =>
        prev.map((item) =>
          item.id === post.id
            ? {
                ...item,
                is_official: res.isOfficial ?? item.is_official,
                official_badge: res.officialBadge ?? item.official_badge,
                hot_pinned: res.hotPinned ?? nextHotPinned,
                hot_pin_until: res.hotPinUntil ?? null,
              }
            : item
        )
      );
      showSuccess(nextHotPinned ? '投稿を公式HOT固定に設定しました。' : '投稿のHOT固定を解除しました。');
    } finally {
      setModBusyKey(null);
    }
  };

  return {
    reportFilter, setReportFilter, takedownRows, flaggedPosts, flaggedFeeds, flaggedGroups,
    allPostsSearch, setAllPostsSearch, searchedPosts, strikeProfiles, modBusyKey,
    loadModeration, handleTakedownDecision, handleTogglePostBlind, handleToggleFeedBlind,
    handleToggleGroupBlind, handleDeleteContentAndPurge, handleBanUser, handleAddUserStrike,
    handleResetStrikes, handleCreateOfficialPost, handleTogglePostHotPin,
  };
}
