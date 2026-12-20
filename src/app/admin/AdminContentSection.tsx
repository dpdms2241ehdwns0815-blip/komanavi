'use client';

import React from 'react';
import type { ReportedPostRow } from '@/components/admin/AdminReportSection';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';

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
}: AdminContentSectionProps) {
  const handleDeletePost = async (postId: string) => {
    await handleDeleteContentAndPurge('post', postId);
  };

  return (
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              {/* Post Search & Direct Moderation */}
              <div className="kn-section-card p-4 sm:p-5 space-y-3">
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
                      className="kn-input flex-1 sm:w-52 h-9 px-3 rounded-xl text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void loadModeration()}
                      className="kn-press min-h-[36px] px-3.5 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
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
                          <span className="text-[var(--kn-text-muted)] min-w-0 truncate">
                            {p.university_id ? getUniNameFromId(p.university_id) : '不明'}
                          </span>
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
                            onClick={() => void handleTogglePostBlind(p.id, !p.is_blinded)}
                            className="kn-press min-h-[36px] px-3 rounded-lg bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            {p.is_blinded ? '表示に戻す' : 'ブラインド'}
                          </button>
                          {p.author_id && (
                            <button
                              type="button"
                              onClick={() => void handleAddUserStrike(p.author_id!)}
                              className="kn-press min-h-[36px] px-3 rounded-lg crayon-yellow-badge text-[11px] font-bold font-num tabular-nums whitespace-nowrap shrink-0"
                            >
                              警告 +1
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={modBusyKey !== null}
                            onClick={() => void handleDeletePost(p.id)}
                            className="kn-press min-h-[36px] px-3 rounded-lg bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-status-danger)] text-[11px] font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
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
                              className="kn-press min-h-[36px] px-3 rounded-lg bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] text-[11px] font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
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
