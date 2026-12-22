'use client';

import React, { useMemo, useState } from 'react';
import type { ReportedPostRow } from '@/components/admin/AdminReportSection';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { buildOfficialGuideTemplatesForUniversity } from '@/lib/campusGuidePosts';
import type { OfficialBadgeLabel } from '@/types/komanavi';

const OFFICIAL_BOARD_OPTIONS = [
  '新入生板',
  '何でも板',
  '履修・過去問',
  'サークル・部活',
  '留学生板',
  '就活・院試',
  'バイト・生活',
] as const;

const OFFICIAL_BADGE_OPTIONS: OfficialBadgeLabel[] = ['公式ガイド', '学校紹介', '運営お知らせ'];

interface AdminContentSectionProps {
  reportSection: React.ReactNode;
  selectedAdminUniId: string;
  allPostsSearch: string;
  setAllPostsSearch: React.Dispatch<React.SetStateAction<string>>;
  loadModeration: () => Promise<void>;
  searchedPosts: ReportedPostRow[];
  modBusyKey: string | null;
  getUniNameFromId: (uniId: string) => string;
  handleTogglePostBlind: (postId: string, nextBlind: boolean) => Promise<void>;
  handleAddUserStrike: (userId: string) => Promise<void>;
  handleBanUser: (userId: string, alsoDeleteContent?: { targetType: 'post' | 'feed' | 'group'; targetId: string }) => Promise<void>;
  handleDeleteContentAndPurge: (targetType: 'post' | 'feed' | 'group', targetId: string) => Promise<void>;
  handleCreateOfficialPost: (params: {
    boardName: string;
    title: string;
    body: string;
    officialBadge: OfficialBadgeLabel;
    hotPinned: boolean;
    hotPinDays: number | null;
  }) => Promise<boolean>;
  handleTogglePostHotPin: (
    post: ReportedPostRow,
    nextHotPinned: boolean,
    badge?: OfficialBadgeLabel
  ) => Promise<void>;
}

export default function AdminContentSection({
  reportSection,
  selectedAdminUniId,
  allPostsSearch,
  setAllPostsSearch,
  loadModeration,
  searchedPosts,
  modBusyKey,
  getUniNameFromId,
  handleTogglePostBlind,
  handleAddUserStrike,
  handleBanUser,
  handleDeleteContentAndPurge,
  handleCreateOfficialPost,
  handleTogglePostHotPin,
}: AdminContentSectionProps) {
  const [guideBoard, setGuideBoard] = useState<string>('新入生板');
  const [guideBadge, setGuideBadge] = useState<OfficialBadgeLabel>('公式ガイド');
  const [guideTitle, setGuideTitle] = useState('');
  const [guideBody, setGuideBody] = useState('');
  const [guideHotPinned, setGuideHotPinned] = useState(true);
  const [guidePinDays, setGuidePinDays] = useState<string>('0');

  const templates = useMemo(
    () => buildOfficialGuideTemplatesForUniversity(selectedAdminUniId),
    [selectedAdminUniId]
  );

  const handleDeletePost = async (postId: string) => {
    await handleDeleteContentAndPurge('post', postId);
  };

  const handleSubmitOfficialGuide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guideTitle.trim() || !guideBody.trim()) return;
    const parsedDays = Number(guidePinDays);
    const ok = await handleCreateOfficialPost({
      boardName: guideBoard,
      title: guideTitle.trim(),
      body: guideBody.trim(),
      officialBadge: guideBadge,
      hotPinned: guideHotPinned,
      hotPinDays: guideHotPinned && parsedDays > 0 ? parsedDays : null,
    });
    if (ok) {
      setGuideTitle('');
      setGuideBody('');
    }
  };

  return (
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              {/* Official Guide & HOT-Pinned Post Composer */}
              <form onSubmit={handleSubmitOfficialGuide} className="kn-section-card p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                      公式ガイド・学校紹介を投稿（{getUniNameFromId(selectedAdminUniId)}）
                    </h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">
                      HOT掲示板に公式固定でき、通報・ブロックから保護されます（ユーザーからのコメント・共感に対応）
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {templates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setGuideBoard(tpl.boardName);
                          setGuideBadge(tpl.officialBadge);
                          setGuideTitle(tpl.title);
                          setGuideBody(tpl.body);
                          setGuideHotPinned(true);
                        }}
                        className="kn-press px-2.5 py-1 rounded-lg bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] whitespace-nowrap"
                      >
                        + {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-[var(--kn-text-secondary)]">投稿先ボード</span>
                    <select
                      value={guideBoard}
                      onChange={(e) => setGuideBoard(e.target.value)}
                      className="kn-input w-full h-9 px-3 rounded-xl text-xs"
                    >
                      {OFFICIAL_BOARD_OPTIONS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-[var(--kn-text-secondary)]">公式バッジ</span>
                    <select
                      value={guideBadge}
                      onChange={(e) => setGuideBadge(e.target.value as OfficialBadgeLabel)}
                      className="kn-input w-full h-9 px-3 rounded-xl text-xs"
                    >
                      {OFFICIAL_BADGE_OPTIONS.map((badge) => (
                        <option key={badge} value={badge}>
                          {badge}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1 text-xs">
                    <span className="font-semibold text-[var(--kn-text-secondary)]">HOT固定期限</span>
                    <select
                      value={guidePinDays}
                      disabled={!guideHotPinned}
                      onChange={(e) => setGuidePinDays(e.target.value)}
                      className="kn-input w-full h-9 px-3 rounded-xl text-xs disabled:opacity-50"
                    >
                      <option value="0">無期限（手動解除まで）</option>
                      <option value="7">7日間</option>
                      <option value="14">14日間</option>
                      <option value="30">30日間</option>
                    </select>
                  </label>
                </div>

                <input
                  type="text"
                  value={guideTitle}
                  onChange={(e) => setGuideTitle(e.target.value)}
                  maxLength={160}
                  placeholder="タイトル"
                  className="kn-input w-full h-10 px-3 rounded-xl text-xs"
                />

                <textarea
                  value={guideBody}
                  onChange={(e) => setGuideBody(e.target.value)}
                  rows={5}
                  maxLength={6000}
                  placeholder="本文"
                  className="kn-input w-full p-3 rounded-xl text-xs leading-relaxed resize-y"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--kn-text-primary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={guideHotPinned}
                      onChange={(e) => setGuideHotPinned(e.target.checked)}
                      className="w-4 h-4 accent-[var(--kn-brand)]"
                    />
                    <span>HOT掲示板に公式固定する（いいね数に関わらず掲載）</span>
                  </label>
                  <button
                    type="submit"
                    disabled={modBusyKey !== null || !guideTitle.trim() || !guideBody.trim()}
                    className="kn-press px-4 py-2 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-xs font-bold whitespace-nowrap disabled:opacity-50 transition-colors"
                  >
                    公式ガイドを公開
                  </button>
                </div>
              </form>

              {/* Post Search & Direct Moderation */}
              <div className="kn-section-card p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                      投稿検索 &amp; モデレーション（{getUniNameFromId(selectedAdminUniId)}）
                    </h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">非表示（ブラインド）・HOT固定・削除・警告付与を即時実行</p>
                  </div>
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <input
                      type="text"
                      value={allPostsSearch}
                      onChange={(e) => setAllPostsSearch(e.target.value)}
                      placeholder="タイトル・本文で検索..."
                      className="kn-input flex-1 sm:w-52 h-9 px-3 rounded-xl text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void loadModeration()}
                      className="kn-press px-3.5 py-1.5 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
                    >
                      検索
                    </button>
                  </div>
                </div>

                {searchedPosts.length === 0 ? (
                  <EmptyStateCard
                    icon="search"
                    title="該当する投稿はありません"
                    borderless
                    className="py-6"
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {searchedPosts.map((p) => (
                      <div key={p.id} className="p-3.5 rounded-[16px] bg-[var(--kn-surface-subtle)] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="text-[var(--kn-text-muted)] truncate">
                              {p.university_id ? getUniNameFromId(p.university_id) : '不明'}
                            </span>
                            {p.is_official && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#E8F3FF] text-[#1D4ED8] text-[10px] font-bold shrink-0">
                                {p.official_badge || '公式ガイド'}
                              </span>
                            )}
                            {p.hot_pinned && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#FFF3E8] text-[#C2410C] text-[10px] font-bold shrink-0">
                                HOT固定中
                              </span>
                            )}
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold font-num tabular-nums shrink-0 ${
                              p.is_blinded ? 'crayon-pink-badge' : 'crayon-green-badge'
                            }`}
                          >
                            {p.is_blinded ? 'ブラインド中' : `公開中 · 通報${p.report_count}`}
                          </span>
                        </div>
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{p.title}</div>
                        <p className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-2">{p.body}</p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            disabled={modBusyKey !== null}
                            onClick={() => void handleTogglePostHotPin(p, !p.hot_pinned, p.official_badge ?? '公式ガイド')}
                            className={`kn-press px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 disabled:opacity-50 ${
                              p.hot_pinned
                                ? 'bg-[#FFF3E8] text-[#C2410C]'
                                : 'bg-[#E8F3FF] text-[#1D4ED8]'
                            }`}
                          >
                            {p.hot_pinned ? 'HOT固定解除' : '公式HOT固定'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTogglePostBlind(p.id, !p.is_blinded)}
                            className="kn-press px-2.5 py-1 rounded-lg bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            {p.is_blinded ? '表示に戻す' : 'ブラインド'}
                          </button>
                          {p.author_id && !p.is_official && (
                            <button
                              type="button"
                              onClick={() => void handleAddUserStrike(p.author_id!)}
                              className="kn-press px-2.5 py-1 rounded-lg crayon-yellow-badge text-[11px] font-bold font-num tabular-nums whitespace-nowrap shrink-0"
                            >
                              警告 +1
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={modBusyKey !== null}
                            onClick={() => void handleDeletePost(p.id)}
                            className="kn-press px-2.5 py-1 rounded-lg bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-status-danger)] text-[11px] font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            完全削除(R2)
                          </button>
                          {p.author_id && !p.is_official && (
                            <button
                              type="button"
                              disabled={modBusyKey !== null}
                              onClick={() =>
                                void handleBanUser(p.author_id!, { targetType: 'post', targetId: p.id })
                              }
                              className="kn-press px-2.5 py-1 rounded-lg bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] text-[11px] font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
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

              {reportSection}
            </div>
          </section>
  );
}
