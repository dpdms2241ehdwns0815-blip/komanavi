'use client';

import type { Dispatch, SetStateAction } from 'react';
import { UNIVERSITIES, UNIVERSITY_CAP_DEFAULTS, getUniversitySchoolColor } from '@/data/universities';
import type { FreshmanAdmissionVerificationRow } from '@/types/komanavi';
import AdminUserSection from '@/components/admin/AdminUserSection';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import AdminStatsSection, { type AdminOverviewMetrics } from './AdminStatsSection';

interface AdminOverviewSectionProps {
  freshmanQueueTitle: string;
  freshmanFilter: 'pending_review' | 'all';
  setFreshmanFilter: Dispatch<SetStateAction<'pending_review' | 'all'>>;
  freshmanVerifications: FreshmanAdmissionVerificationRow[];
  getUniNameFromId: (uniId: string) => string;
  freshmanImageMap: Record<string, string>;
  freshmanReviewingId: string | null;
  freshmanImageLoadingId: string | null;
  handleLoadFreshmanImage: (verificationId: string) => Promise<void>;
  freshmanRejectReasons: Record<string, string>;
  setFreshmanRejectReasons: Dispatch<SetStateAction<Record<string, string>>>;
  handleReviewFreshman: (verificationId: string, decision: 'approved' | 'rejected') => Promise<void>;
  overviewMetrics: AdminOverviewMetrics;
  selectedAdminUniId: string;
  loading: boolean;
  loadOverviewAndUsers: () => Promise<void>;
  switchTab: (next: number) => void;
  userListRefreshKey: number;
  handleAddUserStrike: (userId: string) => Promise<void>;
  openAppForUniversity: (uniId: string) => void;
  uniSearchQuery: string;
  setUniSearchQuery: Dispatch<SetStateAction<string>>;
  uniRegionFilter: string;
  setUniRegionFilter: Dispatch<SetStateAction<string>>;
  uniUserCounts: Record<string, number>;
  uniNoticeCounts: Record<string, number>;
  selectGlobalUniversity: (uniId: string) => void;
}

export default function AdminOverviewSection({
  freshmanQueueTitle,
  freshmanFilter,
  setFreshmanFilter,
  freshmanVerifications,
  getUniNameFromId,
  freshmanImageMap,
  freshmanReviewingId,
  freshmanImageLoadingId,
  handleLoadFreshmanImage,
  freshmanRejectReasons,
  setFreshmanRejectReasons,
  handleReviewFreshman,
  overviewMetrics,
  selectedAdminUniId,
  loading,
  loadOverviewAndUsers,
  switchTab,
  userListRefreshKey,
  handleAddUserStrike,
  openAppForUniversity,
  uniSearchQuery,
  setUniSearchQuery,
  uniRegionFilter,
  setUniRegionFilter,
  uniUserCounts,
  uniNoticeCounts,
  selectGlobalUniversity,
}: AdminOverviewSectionProps) {
  const filteredUniversities = UNIVERSITIES.filter((u) => {
    if (uniRegionFilter !== 'ALL' && u.region !== uniRegionFilter) return false;
    const q = uniSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return [u.id, u.name, u.shortName, u.domain, u.region, ...u.campusNames].some((v) =>
      v.toLowerCase().includes(q)
    );
  });

  return (
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              {/* 2027 Freshman Admission Certificate AI Review Queue */}
              <div className="kn-section-card p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                      {freshmanQueueTitle}
                    </h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">
                      AI自動抽出結果と原本画像を確認し、1タップ承認・却下で原本画像を即時物理破棄します
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['pending_review', 'all'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFreshmanFilter(f)}
                        className={`kn-press min-h-[36px] px-3 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                          freshmanFilter === f
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                        }`}
                      >
                        {f === 'pending_review' ? '検収待ち' : 'すべて'}
                      </button>
                    ))}
                  </div>
                </div>

                {freshmanVerifications.length === 0 ? (
                  <EmptyStateCard
                    icon="clipboard"
                    title="検収対象の申請はありません"
                    description="現在、表示対象の合格通知書検収申請はありません"
                    borderless
                    className="py-6"
                  />
                ) : (
                  <div className="space-y-3">
                    {freshmanVerifications.map((item) => {
                      const expectedUniName = getUniNameFromId(item.university_id);
                      const detectedUni = item.ai_detected_university || '未検出';
                      const uniMatched =
                        Boolean(item.ai_detected_university) &&
                        (detectedUni.includes(expectedUniName.replace(/大学$/, '')) ||
                          expectedUniName.includes(detectedUni.replace(/大学$/, '')));
                      const riskBadge =
                        item.ai_tampering_risk === 'low'
                          ? { label: '偽造リスク: 低', cls: 'crayon-green-badge' }
                          : item.ai_tampering_risk === 'high'
                            ? { label: '偽造リスク: 高', cls: 'crayon-pink-badge' }
                            : { label: '偽造リスク: 中', cls: 'crayon-amber-badge' };
                      const previewUrl = freshmanImageMap[item.id];
                      const isBusy = freshmanReviewingId === item.id;

                      return (
                        <div
                          key={item.id}
                          className="kn-card-subtle p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap min-w-0">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                                {expectedUniName}
                              </span>
                              {item.ai_detected_faculty && (
                                <span className="text-xs text-[var(--kn-text-secondary)]">
                                  {item.ai_detected_faculty}
                                </span>
                              )}
                              <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                                {new Date(item.created_at).toLocaleString('ja-JP')}
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                                item.status === 'approved'
                                  ? 'crayon-green-badge'
                                  : item.status === 'rejected' || item.status === 'ai_rejected'
                                    ? 'crayon-pink-badge'
                                    : 'crayon-blue-badge'
                              }`}
                            >
                              {item.status === 'pending_review'
                                ? '検収待ち'
                                : item.status === 'approved'
                                  ? '承認済み'
                                  : item.status === 'ai_rejected'
                                    ? 'AI自動却下'
                                    : '却下済み'}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                uniMatched ? 'crayon-green-badge' : 'crayon-amber-badge'
                              }`}
                            >
                              大学一致: {uniMatched ? '一致' : `要確認 (${detectedUni})`}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                item.ai_is_passed ? 'crayon-green-badge' : 'crayon-pink-badge'
                              }`}
                            >
                              合格確認: {item.ai_is_passed ? '合格表記あり' : '未確認'}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full ${riskBadge.cls}`}>
                              {riskBadge.label}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-num tabular-nums">
                              AI信頼度 {Math.round(Number(item.ai_confidence ?? 0) <= 1 ? Number(item.ai_confidence ?? 0) * 100 : Number(item.ai_confidence ?? 0))}%
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                item.exam_number_hmac ? 'crayon-green-badge' : 'crayon-neutral-badge'
                              }`}
                            >
                              重複ハッシュ: {item.exam_number_hmac ? '重複なし通過' : '未記録'}
                            </span>
                          </div>

                          {item.ai_summary && (
                            <p className="text-xs text-[var(--kn-text-secondary)] leading-relaxed">
                              AI要約: {item.ai_summary}
                            </p>
                          )}

                          {previewUrl ? (
                            <div className="space-y-1.5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={previewUrl}
                                alt="合格通知書原本プレビュー"
                                className="max-h-[320px] w-auto rounded-xl border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)]"
                              />
                            </div>
                          ) : (
                            !item.purge_enqueued_at && (
                              <button
                                type="button"
                                disabled={freshmanImageLoadingId === item.id}
                                onClick={() => void handleLoadFreshmanImage(item.id)}
                                className="kn-press min-h-[36px] px-3 rounded-xl bg-[var(--kn-surface)] text-xs font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] disabled:opacity-50"
                              >
                                {freshmanImageLoadingId === item.id ? '読み込み中...' : '合格通知書画像を表示（非公開R2）'}
                              </button>
                            )
                          )}

                          {item.purge_enqueued_at && (
                            <div className="text-[11px] font-medium font-num tabular-nums text-[var(--kn-text-muted)]">
                              原本画像破棄キュー投入済み: {new Date(item.purge_enqueued_at).toLocaleString('ja-JP')}
                            </div>
                          )}

                          {item.status === 'pending_review' && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewFreshman(item.id, 'approved')}
                                className="kn-press min-h-[36px] px-4 rounded-xl bg-[var(--kn-status-success)] text-[var(--kn-brand-ink)] text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
                              >
                                {isBusy ? '処理中...' : '承認（画像即時破棄）'}
                              </button>
                              <input
                                type="text"
                                value={freshmanRejectReasons[item.id] ?? ''}
                                onChange={(e) =>
                                  setFreshmanRejectReasons((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                placeholder="却下理由（任意）"
                                className="kn-input flex-1 min-w-[160px] h-9 px-3 text-xs rounded-xl"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewFreshman(item.id, 'rejected')}
                                className="kn-press min-h-[36px] px-4 rounded-xl bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
                              >
                                却下（画像即時破棄）
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <AdminStatsSection
                overviewMetrics={overviewMetrics}
                selectedAdminUniId={selectedAdminUniId}
                getUniNameFromId={getUniNameFromId}
                loading={loading}
                loadOverviewAndUsers={loadOverviewAndUsers}
                switchTab={switchTab}
              />

              <AdminUserSection
                selectedAdminUniId={selectedAdminUniId}
                refreshKey={userListRefreshKey}
                handleAddUserStrike={handleAddUserStrike}
                openAppForUniversity={openAppForUniversity}
              />

              <div className="kn-section-card p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">全55大学別 会員数 &amp; クイック切替</h3>
                  <input
                    type="text"
                    value={uniSearchQuery}
                    onChange={(e) => setUniSearchQuery(e.target.value)}
                    placeholder="大学名・地域で絞り込み"
                    className="kn-input w-full sm:w-56 h-9 rounded-xl px-3 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', '関東', '関西', '北海道・東北', '中部・北陸', '中国・四国', '九州・沖縄'] as const).map((region) => (
                    <button
                      key={region}
                      type="button"
                      onClick={() => setUniRegionFilter(region)}
                      className={`kn-press min-h-[36px] px-3 rounded-full text-[11px] font-bold font-num tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                        uniRegionFilter === region
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                      }`}
                    >
                      {region === 'ALL' ? `全地域 (${UNIVERSITIES.length})` : region}
                    </button>
                  ))}
                </div>
                {filteredUniversities.length === 0 ? (
                  <EmptyStateCard
                    icon="search"
                    title="該当する大学はありません"
                    description="検索条件を変更して再度お試しください"
                    borderless
                    className="py-6"
                  />
                ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredUniversities.map((u) => {
                    const isActive = selectedAdminUniId === u.id;
                    const userCnt = uniUserCounts[u.id] ?? 0;
                    const noticeCnt = uniNoticeCounts[u.id] ?? 0;
                    const capLimit = UNIVERSITY_CAP_DEFAULTS[u.id] ?? 24;
                    return (
                      <div
                        key={u.id}
                        className={`p-3.5 rounded-[18px] flex items-center justify-between gap-2 ${
                          isActive ? 'bg-[var(--kn-surface)] ring-2 ring-[var(--kn-text-primary)]' : 'bg-[var(--kn-surface-subtle)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: getUniversitySchoolColor(u.id) }}
                            />
                            <span className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">{u.name}</span>
                          </div>
                          <div className="text-[11px] text-[var(--kn-text-secondary)] font-num tabular-nums mt-0.5">
                            会員 <span className="font-bold text-[var(--kn-text-primary)]">{userCnt}名</span> · 通知 {noticeCnt} · CAP {capLimit}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => selectGlobalUniversity(u.id)}
                            className="kn-press min-h-[36px] px-3 rounded-xl bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            {isActive ? '選択中' : '選択'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openAppForUniversity(u.id)}
                            className="kn-press min-h-[36px] px-3 rounded-xl bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            開く ›
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                )}
              </div>
            </div>
          </section>
  );
}
