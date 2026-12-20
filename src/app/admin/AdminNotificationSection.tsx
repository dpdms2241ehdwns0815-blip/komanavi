'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { UNIVERSITIES } from '@/data/universities';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';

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

export interface AdminNotificationSectionProps {
  isActive: boolean;
  selectedUniversityId: string;
  hasLiveJwt: boolean;
  showError: (message: string) => void;
  showSuccess: (message: string) => void;
  onCountChange: (count: number) => void;
  registerReload: (reload: () => Promise<void>) => void;
}

export function AdminNotificationSection({
  isActive,
  selectedUniversityId,
  hasLiveJwt,
  showError,
  showSuccess,
  onCountChange,
  registerReload,
}: AdminNotificationSectionProps) {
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

  useEffect(() => {
    setNoticeUniId(selectedUniversityId);
  }, [selectedUniversityId]);

  const loadNotices = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setNoticeRows([]);
      setCancelNoticeRows([]);
      return;
    }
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
    if (nRes.error) showError(`お知らせの取得に失敗しました: ${nRes.error.message}`);
    setNoticeRows((nRes.data as AdminNoticeRow[] | null) ?? []);
    setCancelNoticeRows((cRes.data as AdminCancelNoticeRow[] | null) ?? []);
  }, [noticeUniId, showError]);

  useEffect(() => {
    if (isActive) void loadNotices();
  }, [isActive, loadNotices]);

  useEffect(() => {
    registerReload(loadNotices);
  }, [loadNotices, registerReload]);

  useEffect(() => {
    onCountChange(noticeRows.length + cancelNoticeRows.length);
  }, [noticeRows.length, cancelNoticeRows.length, onCountChange]);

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
      await loadNotices();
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

  return (
    <>
              <form onSubmit={handlePublishNotice} className="kn-section-card p-4 sm:p-5 space-y-3.5">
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
                      className="kn-press min-h-[36px] px-3 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors"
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
                  className="kn-btn-primary kn-press min-h-[40px] px-5 text-[13px] whitespace-nowrap disabled:opacity-50"
                >
                  {publishingNotice ? '配信中...' : 'お知らせを配信する'}
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="kn-section-card p-4 sm:p-5 space-y-2.5">
                  <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] font-num tabular-nums">配信済みホームお知らせ ({noticeRows.length})</h3>
                  {noticeRows.length === 0 ? (
                    <EmptyStateCard
                      icon="bell"
                      title="お知らせはありません"
                      borderless
                      className="py-6"
                    />
                  ) : (
                    noticeRows.map((n) => (
                      <div key={n.id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-[var(--kn-text-secondary)] min-w-0 truncate">
                            [{getUniNameFromId(n.university_id)}] {n.category}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteHomeNotice(n.id)}
                            className="kn-press min-h-[36px] px-2.5 -my-1.5 -mr-1.5 rounded-lg text-[var(--kn-status-danger)] hover:bg-[var(--kn-surface)] font-bold whitespace-nowrap shrink-0"
                          >
                            削除
                          </button>
                        </div>
                        <div className="text-xs font-bold text-[var(--kn-text-primary)]">{n.title}</div>
                      </div>
                    ))
                  )}
                </div>

                <div className="kn-section-card p-4 sm:p-5 space-y-2.5">
                  <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] font-num tabular-nums">配信済み休講・学事通知 ({cancelNoticeRows.length})</h3>
                  {cancelNoticeRows.length === 0 ? (
                    <EmptyStateCard
                      icon="calendar"
                      title="休講・学事通知はありません"
                      borderless
                      className="py-6"
                    />
                  ) : (
                    cancelNoticeRows.map((c) => (
                      <div key={c.id} className="p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold font-num tabular-nums text-[var(--kn-text-secondary)] min-w-0 truncate">
                            [{getUniNameFromId(c.university_id)}] {c.notice_type} · {c.target_date}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCancelNotice(c.id)}
                            className="kn-press min-h-[36px] px-2.5 -my-1.5 -mr-1.5 rounded-lg text-[var(--kn-status-danger)] hover:bg-[var(--kn-surface)] font-bold whitespace-nowrap shrink-0"
                          >
                            削除
                          </button>
                        </div>
                        <div className="text-xs font-bold text-[var(--kn-text-primary)]">{c.course_title}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>

    </>
  );
}
