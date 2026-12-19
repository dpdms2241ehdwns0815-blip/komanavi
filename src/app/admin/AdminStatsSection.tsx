'use client';

import { UNIVERSITIES } from '@/data/universities';

export interface AdminOverviewMetrics {
  usersCount: number;
  recent24hUsersCount: number;
  selectedUniUsersCount: number;
  postsCount: number;
  openTicketsCount: number;
  pendingReportsCount: number;
}

interface AdminStatsSectionProps {
  overviewMetrics: AdminOverviewMetrics;
  selectedAdminUniId: string;
  getUniNameFromId: (uniId: string) => string;
  loading: boolean;
  loadOverviewAndUsers: () => Promise<void>;
  switchTab: (next: number) => void;
}

export default function AdminStatsSection(props: AdminStatsSectionProps) {
  const { overviewMetrics, selectedAdminUniId, getUniNameFromId, loading, loadOverviewAndUsers, switchTab } = props;
  return (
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
  );
}
