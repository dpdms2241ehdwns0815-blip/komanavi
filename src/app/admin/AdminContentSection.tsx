'use client';

import React from 'react';
import type { ReportedPostRow } from '@/components/admin/AdminReportSection';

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
                      className="px-3.5 py-1.5 rounded-xl bg-ink-primary text-white text-xs font-bold shrink-0"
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
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              p.is_blinded ? 'bg-red-50 text-[var(--kn-status-danger)]' : 'bg-emerald-50 text-[var(--kn-status-success)]'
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
                            className="px-2.5 py-1 rounded-lg bg-ink-primary text-white text-[11px] font-bold"
                          >
                            {p.is_blinded ? '表示に戻す' : 'ブラインド'}
                          </button>
                          {p.author_id && (
                            <button
                              type="button"
                              onClick={() => void handleAddUserStrike(p.author_id!)}
                              className="px-2.5 py-1 rounded-lg bg-surface-subtle text-ink-primary text-[11px] font-bold"
                            >
                              警告 +1
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={modBusyKey !== null}
                            onClick={() => void handleDeletePost(p.id)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--kn-surface)] text-[var(--kn-status-danger)] text-[11px] font-bold disabled:opacity-50"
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
                              className="px-2.5 py-1 rounded-lg bg-[var(--kn-status-danger)] text-white text-[11px] font-bold disabled:opacity-50"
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
