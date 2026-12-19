'use client';

import React, { useState } from 'react';
import { checkAccountDeletionCooldown } from '@/lib/komanaviService';

export interface TakedownReportRow {
  id: string;
  university_id: string | null;
  category: string;
  target: string;
  detail: string;
  contact_email: string | null;
  status: 'pending' | 'resolved' | 'rejected';
  created_at: string;
}

export interface ReportedPostRow {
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

export interface ReportedFeedRow {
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

export interface ReportedGroupRow {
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

export interface StrikeProfileRow {
  user_id: string;
  nickname: string | null;
  university_id: string | null;
  strike_count: number;
  posting_restricted_until: string | null;
}

interface AdminContentSectionProps {
  adminClearDeletionCooldown: (email: string) => Promise<{ ok: boolean; cleared?: boolean; error?: string }>;
  selectedAdminUniId: string;
  allPostsSearch: string;
  setAllPostsSearch: React.Dispatch<React.SetStateAction<string>>;
  loadModeration: () => Promise<void>;
  searchedPosts: ReportedPostRow[];
  flaggedPosts: ReportedPostRow[];
  flaggedFeeds: ReportedFeedRow[];
  flaggedGroups: ReportedGroupRow[];
  takedownRows: TakedownReportRow[];
  strikeProfiles: StrikeProfileRow[];
  reportFilter: 'pending' | 'resolved' | 'rejected';
  setReportFilter: React.Dispatch<React.SetStateAction<'pending' | 'resolved' | 'rejected'>>;
  modBusyKey: string | null;
  getUniNameFromId: (uniId: string) => string;
  handleTogglePostBlind: (postId: string, nextBlind: boolean) => Promise<void>;
  handleAddUserStrike: (userId: string) => Promise<void>;
  handleBanUser: (userId: string, alsoDeleteContent?: { targetType: 'post' | 'feed' | 'group'; targetId: string }) => Promise<void>;
  handleTakedownDecision: (id: string, nextStatus: 'resolved' | 'rejected') => Promise<void>;
  handleDeleteContentAndPurge: (targetType: 'post' | 'feed' | 'group', targetId: string) => Promise<void>;
  handleToggleFeedBlind: (feedId: string, nextBlind: boolean) => Promise<void>;
  handleToggleGroupBlind: (groupId: string, nextBlind: boolean) => Promise<void>;
  handleResetStrikes: (userId: string) => Promise<void>;
}

export default function AdminContentSection({
  adminClearDeletionCooldown,
  selectedAdminUniId,
  allPostsSearch,
  setAllPostsSearch,
  loadModeration,
  searchedPosts,
  flaggedPosts,
  flaggedFeeds,
  flaggedGroups,
  takedownRows,
  strikeProfiles,
  reportFilter,
  setReportFilter,
  modBusyKey,
  getUniNameFromId,
  handleTogglePostBlind,
  handleAddUserStrike,
  handleBanUser,
  handleTakedownDecision,
  handleDeleteContentAndPurge,
  handleToggleFeedBlind,
  handleToggleGroupBlind,
  handleResetStrikes,
}: AdminContentSectionProps) {
  const [cooldownEmailInput, setCooldownEmailInput] = useState('');
  const [cooldownLookupResult, setCooldownLookupResult] = useState<string | null>(null);
  const [cooldownBusy, setCooldownBusy] = useState(false);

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
  );
}
