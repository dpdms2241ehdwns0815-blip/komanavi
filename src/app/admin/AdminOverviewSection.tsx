'use client';

import type { Dispatch, SetStateAction } from 'react';
import { UNIVERSITIES, UNIVERSITY_CAP_DEFAULTS, getUniversitySchoolColor } from '@/data/universities';
import type { FreshmanAdmissionVerificationRow } from '@/types/komanavi';
import AdminUserSection from '@/components/admin/AdminUserSection';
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
  return (
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              {/* 2027 Freshman Admission Certificate AI Review Queue */}
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3.5">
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
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                          freshmanFilter === f
                            ? 'bg-[#191F28] text-[#FFFFFF]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {f === 'pending_review' ? '検収待ち' : 'すべて'}
                      </button>
                    ))}
                  </div>
                </div>

                {freshmanVerifications.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--kn-text-secondary)] bg-[var(--kn-surface-subtle)] rounded-2xl">
                    現在、表示対象の合格通知書検収申請はありません
                  </div>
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
                          ? { label: '偽造リスク: 低', cls: 'bg-[#E9F9F0] text-[#027648]' }
                          : item.ai_tampering_risk === 'high'
                            ? { label: '偽造リスク: 高', cls: 'bg-[#FFEEEE] text-[#D22030]' }
                            : { label: '偽造リスク: 中', cls: 'bg-[#FFF5E6] text-[#B54708]' };
                      const previewUrl = freshmanImageMap[item.id];
                      const isBusy = freshmanReviewingId === item.id;

                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl border border-[var(--kn-border-subtle)] bg-[var(--kn-bg)] p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                                {expectedUniName}
                              </span>
                              {item.ai_detected_faculty && (
                                <span className="text-xs text-[var(--kn-text-secondary)]">
                                  {item.ai_detected_faculty}
                                </span>
                              )}
                              <span className="font-num text-[11px] text-[var(--kn-text-muted)]">
                                {new Date(item.created_at).toLocaleString('ja-JP')}
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                item.status === 'approved'
                                  ? 'bg-[#E9F9F0] text-[#027648]'
                                  : item.status === 'rejected' || item.status === 'ai_rejected'
                                    ? 'bg-[#FFEEEE] text-[#D22030]'
                                    : 'bg-[#EEF5FF] text-[#1B64DA]'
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
                                uniMatched ? 'bg-[#E9F9F0] text-[#027648]' : 'bg-[#FFF5E6] text-[#B54708]'
                              }`}
                            >
                              大学一致: {uniMatched ? '一致' : `要確認 (${detectedUni})`}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                item.ai_is_passed ? 'bg-[#E9F9F0] text-[#027648]' : 'bg-[#FFEEEE] text-[#D22030]'
                              }`}
                            >
                              合格確認: {item.ai_is_passed ? '合格表記あり' : '未確認'}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full ${riskBadge.cls}`}>
                              {riskBadge.label}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-num">
                              AI信頼度 {Math.round(Number(item.ai_confidence ?? 0) <= 1 ? Number(item.ai_confidence ?? 0) * 100 : Number(item.ai_confidence ?? 0))}%
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#E9F9F0] text-[#027648]">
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
                                className="max-h-[320px] w-auto rounded-xl border border-[var(--kn-border-subtle)] bg-[#FFFFFF]"
                              />
                            </div>
                          ) : (
                            !item.purge_enqueued_at && (
                              <button
                                type="button"
                                disabled={freshmanImageLoadingId === item.id}
                                onClick={() => void handleLoadFreshmanImage(item.id)}
                                className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-xs font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]"
                              >
                                {freshmanImageLoadingId === item.id ? '読み込み中...' : '合格通知書画像を表示（非公開R2）'}
                              </button>
                            )
                          )}

                          {item.purge_enqueued_at && (
                            <div className="text-[11px] font-medium text-[var(--kn-text-muted)]">
                              原本画像破棄キュー投入済み: {new Date(item.purge_enqueued_at).toLocaleString('ja-JP')}
                            </div>
                          )}

                          {item.status === 'pending_review' && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewFreshman(item.id, 'approved')}
                                className="px-4 py-2 rounded-xl bg-[#029359] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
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
                                className="kn-input flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-xl"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReviewFreshman(item.id, 'rejected')}
                                className="px-4 py-2 rounded-xl bg-[#F04452] text-[#FFFFFF] text-xs font-bold disabled:opacity-50"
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

              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--kn-text-primary)]">全55大学別 会員数 &amp; クイック切替</h3>
                  <input
                    type="text"
                    value={uniSearchQuery}
                    onChange={(e) => setUniSearchQuery(e.target.value)}
                    placeholder="大学名・地域で絞り込み"
                    className="kn-input w-full sm:w-56 rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', '関東', '関西', '北海道・東北', '中部・北陸', '中国・四国', '九州・沖縄'] as const).map((region) => (
                    <button
                      key={region}
                      type="button"
                      onClick={() => setUniRegionFilter(region)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        uniRegionFilter === region
                          ? 'bg-[#191F28] text-[#FFFFFF]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {region === 'ALL' ? `全地域 (${UNIVERSITIES.length})` : region}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {UNIVERSITIES.filter((u) => {
                    if (uniRegionFilter !== 'ALL' && u.region !== uniRegionFilter) return false;
                    const q = uniSearchQuery.trim().toLowerCase();
                    if (!q) return true;
                    return [u.id, u.name, u.shortName, u.domain, u.region, ...u.campusNames].some((v) =>
                      v.toLowerCase().includes(q)
                    );
                  }).map((u) => {
                    const isActive = selectedAdminUniId === u.id;
                    const userCnt = uniUserCounts[u.id] ?? 0;
                    const noticeCnt = uniNoticeCounts[u.id] ?? 0;
                    const capLimit = UNIVERSITY_CAP_DEFAULTS[u.id] ?? 24;
                    return (
                      <div
                        key={u.id}
                        className={`p-3.5 rounded-[18px] flex items-center justify-between gap-2 ${
                          isActive ? 'bg-[var(--kn-surface)] ring-2 ring-[#191F28]' : 'bg-[var(--kn-surface-subtle)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: getUniversitySchoolColor(u.id) }}
                            />
                            <span className="text-[13.5px] font-bold truncate">{u.name}</span>
                          </div>
                          <div className="text-[11px] text-[var(--kn-text-secondary)] font-num mt-0.5">
                            会員 <span className="font-bold text-[var(--kn-text-primary)]">{userCnt}名</span> · 通知 {noticeCnt} · CAP {capLimit}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => selectGlobalUniversity(u.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-[var(--kn-surface)] text-[11px] font-bold"
                          >
                            {isActive ? '選択中' : '選択'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openAppForUniversity(u.id)}
                            className="px-2.5 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold"
                          >
                            開く ›
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
  );
}
