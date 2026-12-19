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

export interface CrawlHealthRow {
  id: string;
  university_id: string;
  academic_year: string;
  status: string;
  crawled_count: number;
  synced_count: number;
  error_summary: string | null;
  created_at: string;
}

export interface CircuitBreakerRow {
  university_id: string;
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  consecutive_failures: number;
  opened_until: string | null;
  last_error: string | null;
}

export interface SecurityAuditRow {
  id: string;
  event_type: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
}

type AdminStatsSectionProps =
  | {
      variant: 'overview';
      overviewMetrics: AdminOverviewMetrics;
      selectedAdminUniId: string;
      getUniNameFromId: (uniId: string) => string;
      loading: boolean;
      loadOverviewAndUsers: () => Promise<void>;
      switchTab: (next: number) => void;
    }
  | {
      variant: 'system';
      circuitBreakers: CircuitBreakerRow[];
      crawlLogs: CrawlHealthRow[];
      auditLogs: SecurityAuditRow[];
      handleResetCircuitBreaker: (uniId: string) => Promise<void>;
    };

export default function AdminStatsSection(props: AdminStatsSectionProps) {
  if (props.variant === 'overview') {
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

  const { circuitBreakers, crawlLogs, auditLogs, handleResetCircuitBreaker } = props;
  return (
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
  );
}
