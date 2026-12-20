'use client';

import type { Dispatch, SetStateAction } from 'react';
import { COURSE_CATEGORIES } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { AppIcon } from '@/components/AppIcon';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import type { MatchedTimetableReviewItem } from '@/lib/timetableMatcher';
import type { CourseCategory } from '@/types/komanavi';

interface TimetableImportReviewSummary {
  matchedCount: number;
  confirmCount: number;
  unmatchedCount: number;
  includedCount: number;
}

interface TimetableImportReviewSectionProps {
  travelConflicts: Array<{ fromCampus: string; toCampus: string }>;
  summary: TimetableImportReviewSummary;
  catalogSourceLabel: string;
  pendingCandidates: MatchedTimetableReviewItem[];
  setCandidateReviewOpen: Dispatch<SetStateAction<boolean>>;
  orderedReviewItems: MatchedTimetableReviewItem[];
  dayLabels: readonly string[];
  expandedAltId: string | null;
  setExpandedAltId: Dispatch<SetStateAction<string | null>>;
  searchingItemId: string | null;
  setSearchingItemId: Dispatch<SetStateAction<string | null>>;
  inlineSearchQuery: string;
  setInlineSearchQuery: Dispatch<SetStateAction<string>>;
  editingItemId: string | null;
  setEditingItemId: Dispatch<SetStateAction<string | null>>;
  inlineSearchResults: CourseCatalogItem[];
  handleSelectCandidate: (itemId: string, candidate: CourseCatalogItem) => void;
  patchReviewItem: (itemId: string, patch: Partial<MatchedTimetableReviewItem>) => void;
  onOpenCourseSearch?: (initialQuery?: string) => void;
  onClose: () => void;
  isFullscreen: boolean;
}

export function TimetableImportReviewSection({
  travelConflicts,
  summary,
  catalogSourceLabel,
  pendingCandidates,
  setCandidateReviewOpen,
  orderedReviewItems,
  dayLabels,
  expandedAltId,
  setExpandedAltId,
  searchingItemId,
  setSearchingItemId,
  inlineSearchQuery,
  setInlineSearchQuery,
  editingItemId,
  setEditingItemId,
  inlineSearchResults,
  handleSelectCandidate,
  patchReviewItem,
  onOpenCourseSearch,
  onClose,
  isFullscreen,
}: TimetableImportReviewSectionProps) {
  return (
                <div className="-mx-4 -mb-3 px-4 pt-3.5 pb-4 bg-[var(--kn-bg)] space-y-2.5">
                  {travelConflicts.length > 0 && (
                    <div className="rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] border-0 px-3.5 py-2.5 text-[12px] font-semibold text-[var(--kn-status-warning)] flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-warning)] shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words">キャンパス間の移動時間に注意（例: {travelConflicts[0].fromCampus} → {travelConflicts[0].toCampus}）</span>
                    </div>
                  )}
                  {/* Summary Status Header */}
                  <div className="px-0.5 py-0.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[12px] font-bold text-[var(--kn-text-primary)] font-num tabular-nums truncate">
                        読み取り結果 · {summary.includedCount}件
                      </span>
                      {catalogSourceLabel && (
                        <span className="text-[12px] text-[var(--kn-text-muted)] shrink-0">
                          {catalogSourceLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] font-num tabular-nums">
                      {summary.matchedCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--kn-text-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-success)] shrink-0" aria-hidden="true" />
                          <span>自動連携</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">{summary.matchedCount}件</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--kn-text-muted)]">自動連携 0件</span>
                      )}
                      {summary.confirmCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--kn-text-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-warning)] shrink-0" aria-hidden="true" />
                          <span>要確認</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">{summary.confirmCount}件</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--kn-text-muted)]">要確認 0件</span>
                      )}
                      {summary.unmatchedCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--kn-text-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-danger)] shrink-0" aria-hidden="true" />
                          <span>未一致</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">{summary.unmatchedCount}件</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--kn-text-muted)]">未一致 0件</span>
                      )}
                    </div>
                  </div>

                  {pendingCandidates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCandidateReviewOpen(true)}
                      className="min-h-[44px] w-full rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] border-0 px-4 py-3 flex items-center justify-between gap-3 transition-colors kn-press smooth-tap"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-warning)] shrink-0" aria-hidden="true" />
                        <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                          担当教員を確認
                        </span>
                        <span className="text-[12px] font-medium text-[var(--kn-text-muted)] font-num tabular-nums shrink-0">
                          {pendingCandidates.length}件
                        </span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                  )}
                  {/* Ordered Cards: Disambiguation Questions FIRST, then Unmatched, then Compact Matched */}
                  {orderedReviewItems.map((it) => {
                    const dayLabel = dayLabels[it.editedDay] ?? '月';
                    const showCandidates =
                      expandedAltId === it.id;
                    const showInlineSearch = searchingItemId === it.id;
                    const showEditForm =
                      editingItemId === it.id;
                    const actionChipBase =
                      'min-h-[36px] min-w-[36px] rounded-[var(--kn-radius-xs)] px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 border-0 transition-colors kn-press smooth-tap';
                    const actionChipIdle =
                      'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]';
                    const actionChipActive = 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]';
                    return (
                      <div
                        key={it.id}
                        className={`kn-section-card p-3.5 space-y-2.5 transition-opacity ${
                          !it.included ? 'opacity-55' : ''
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <label className="relative inline-flex items-center justify-center w-9 h-9 min-w-[36px] min-h-[36px] -ml-1.5 -mt-1 shrink-0 cursor-pointer kn-press">
                            <input
                              type="checkbox"
                              checked={it.included}
                              onChange={(e) => patchReviewItem(it.id, { included: e.target.checked })}
                              aria-label={`${it.editedName}を登録に含める`}
                              className="peer sr-only"
                            />
                            <span
                              aria-hidden="true"
                              className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center transition-colors ${
                                it.included
                                  ? 'bg-[var(--kn-brand)] border-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                                  : 'border-[var(--kn-border-strong)] bg-[var(--kn-surface)] text-transparent'
                              }`}
                            >
                              {it.included && (
                                <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 stroke-current" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
                                </svg>
                              )}
                            </span>
                          </label>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-num tabular-nums text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                                {dayLabel}曜{it.editedPeriod}限
                              </span>
                              {it.extracted.isSpanContinuation && (
                                <span className="text-[11px] font-medium text-[var(--kn-text-muted)]">
                                  · 連続枠
                                </span>
                              )}
                              <span className="text-[12px] text-[var(--kn-text-muted)]" aria-hidden="true">·</span>
                              <span
                                className={`inline-flex items-center gap-1 text-[12px] font-semibold shrink-0 ${
                                  it.status === 'matched'
                                    ? 'text-[var(--kn-status-success)]'
                                    : it.status === 'needs_confirmation'
                                      ? 'text-[var(--kn-status-warning)]'
                                      : 'text-[var(--kn-status-danger)]'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    it.status === 'matched'
                                      ? 'bg-[var(--kn-status-success)]'
                                      : it.status === 'needs_confirmation'
                                        ? 'bg-[var(--kn-status-warning)]'
                                        : 'bg-[var(--kn-status-danger)]'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>
                                  {it.status === 'matched'
                                    ? '自動連携'
                                    : it.status === 'needs_confirmation'
                                      ? '要確認'
                                      : '未一致'}
                                </span>
                              </span>
                            </div>
                            <div className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate mt-0.5">
                              {it.editedName}
                            </div>
                            <div className="font-num tabular-nums text-[12px] text-[var(--kn-text-secondary)] truncate">
                              {it.editedProf} · {it.editedRoom} · {it.editedCredits}単位
                              {it.editedCourseCode ? ` · ${it.editedCourseCode}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center flex-wrap gap-1.5 pl-7">
                          {it.candidates.length > 0 && (
                            <button
                              type="button"
                              aria-pressed={showCandidates}
                              onClick={() =>
                                setExpandedAltId((prev) => (prev === it.id ? null : it.id))
                              }
                              className={`${actionChipBase} ${
                                showCandidates ? actionChipActive : actionChipIdle
                              }`}
                            >
                              {showCandidates ? '閉じる' : '別候補'}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-pressed={showInlineSearch}
                            onClick={() => {
                              if (showInlineSearch) {
                                setSearchingItemId(null);
                              } else {
                                setSearchingItemId(it.id);
                                setInlineSearchQuery(it.editedName || it.extracted.rawTitle);
                              }
                            }}
                            className={`${actionChipBase} ${
                              showInlineSearch ? actionChipActive : actionChipIdle
                            }`}
                          >
                            {showInlineSearch ? '検索閉じる' : 'シラバス検索'}
                          </button>
                          <button
                            type="button"
                            aria-pressed={showEditForm}
                            onClick={() =>
                              setEditingItemId((prev) => (prev === it.id ? null : it.id))
                            }
                            className={`${actionChipBase} ${
                              showEditForm ? actionChipActive : actionChipIdle
                            }`}
                          >
                            {editingItemId === it.id ? '完了' : '編集'}
                          </button>
                        </div>

                        {/* 1-Tap Disambiguation Card for Same-Name / Ambiguous Candidates */}
                        {showCandidates && it.candidates.length > 0 && (
                          <div className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-bg)] space-y-2">
                            <div className="font-num tabular-nums text-[11px] font-bold text-[var(--kn-text-secondary)] px-0.5 break-words">
                              {dayLabel}曜{it.editedPeriod}限『{it.extracted.rawTitle}』の担当教員・クラスを選択
                            </div>
                            <div className="space-y-1.5">
                              {it.candidates.slice(0, 5).map((cand, cIdx) => {
                                const picked =
                                  it.selectedCandidate?.courseCode === cand.course.courseCode &&
                                  it.selectedCandidate?.professor === cand.course.professor;
                                return (
                                  <button
                                    key={`${cand.course.courseCode}-${cIdx}`}
                                    type="button"
                                    onClick={() => handleSelectCandidate(it.id, cand.course)}
                                    className={`min-h-[44px] w-full px-3 py-2 rounded-[var(--kn-radius-xs)] border-0 text-left transition-colors kn-press smooth-tap flex items-center justify-between gap-2 ${
                                      picked
                                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                        : 'bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="text-[12px] font-bold truncate">
                                        {cand.course.title}
                                      </div>
                                      <div
                                        className={`font-num tabular-nums text-[11px] truncate ${
                                          picked ? 'opacity-80' : 'text-[var(--kn-text-secondary)]'
                                        }`}
                                      >
                                        担当: {cand.course.professor} · {cand.course.campus} · {cleanRoomLabel(cand.course.room) || '未定'} · {cand.course.credits}単位 ({cand.course.courseCode})
                                      </div>
                                    </div>
                                    {cand.course.campusName || cand.course.campus ? (
                                      <span
                                        className={`shrink-0 kn-tag px-2 py-0.5 whitespace-nowrap ${
                                          picked
                                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
                                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                                        }`}
                                      >
                                        {cand.course.campusName || cand.course.campus}
                                      </span>
                                    ) : null}
                                    <span
                                      className={`shrink-0 font-num tabular-nums px-2 py-0.5 text-[11px] font-semibold rounded-[6px] whitespace-nowrap ${
                                        picked
                                          ? 'bg-transparent text-[var(--kn-surface)]'
                                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                                      }`}
                                    >
                                      {picked ? '選択中 ✓' : `一致 ${Math.round(cand.score * 100)}%`}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Inline Quick Syllabus Search (links course without losing scan state) */}
                        {showInlineSearch && (
                          <div className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-bg)] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <input
                                value={inlineSearchQuery}
                                onChange={(e) => setInlineSearchQuery(e.target.value)}
                                placeholder="講義名・教員名・科目コードで検索"
                                className="min-h-[40px] flex-1 min-w-0 px-3 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] border border-transparent text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:border-[var(--kn-border-focus)] transition-colors"
                              />
                              {onOpenCourseSearch && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenCourseSearch(inlineSearchQuery || it.editedName);
                                  }}
                                  className="min-h-[36px] min-w-[36px] px-1.5 text-[12px] font-semibold text-[var(--kn-link)] hover:underline shrink-0 whitespace-nowrap kn-press"
                                >
                                  詳細検索
                                </button>
                              )}
                            </div>
                            {inlineSearchResults.length === 0 ? (
                              <div className="text-[12px] text-[var(--kn-text-secondary)] px-1 py-1">
                                一致するシラバスがありません。下の編集欄でそのまま登録できます。
                              </div>
                            ) : (
                              <div
                                className={`rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)] ${
                                  isFullscreen ? 'max-h-[360px]' : 'max-h-[160px]'
                                } overflow-y-auto no-scrollbar`}
                              >
                                {inlineSearchResults.map((cand, sIdx) => (
                                  <button
                                    key={`quick-${cand.courseCode}-${sIdx}`}
                                    type="button"
                                    onClick={() => {
                                      handleSelectCandidate(it.id, cand);
                                      setSearchingItemId(null);
                                    }}
                                    className="min-h-[44px] w-full px-3 py-2 hover:bg-[var(--kn-surface-subtle)] text-left transition-colors kn-press smooth-tap"
                                  >
                                    <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                                      {cand.title}
                                    </div>
                                    <div className="font-num tabular-nums text-[11px] text-[var(--kn-text-secondary)] truncate">
                                      {cand.professor} · {dayLabels[cand.day] ?? '月'}{cand.period}限 · {cleanRoomLabel(cand.room) || '未定'} · {cand.credits}単位 ({cand.courseCode})
                                    </div>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Direct Inline Edit Grid (shown on toggle or for unmatched items) */}
                        {showEditForm && (
                          <div className="space-y-2 pt-2 border-t border-[var(--kn-border-subtle)]">
                            <div className="flex items-center gap-1.5">
                              <input
                                value={it.editedName}
                                onChange={(e) => patchReviewItem(it.id, { editedName: e.target.value })}
                                placeholder="講義名"
                                className="min-h-[40px] flex-1 min-w-0 px-3 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] border border-transparent text-[13px] font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors"
                              />
                              <select
                                value={it.editedDay}
                                onChange={(e) =>
                                  patchReviewItem(it.id, { editedDay: Number(e.target.value) })
                                }
                                aria-label="曜日"
                                className="min-h-[40px] min-w-[44px] bg-[var(--kn-surface-subtle)] border border-transparent rounded-[var(--kn-radius-xs)] px-2 py-1.5 text-[12px] font-bold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors"
                              >
                                {dayLabels.map((d, di) => (
                                  <option key={d} value={di}>
                                    {d}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={it.editedPeriod}
                                onChange={(e) =>
                                  patchReviewItem(it.id, { editedPeriod: Number(e.target.value) })
                                }
                                aria-label="時限"
                                className="min-h-[40px] min-w-[44px] font-num tabular-nums bg-[var(--kn-surface-subtle)] border border-transparent rounded-[var(--kn-radius-xs)] px-2 py-1.5 text-[12px] font-bold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors"
                              >
                                {[1, 2, 3, 4, 5, 6, 7].map((p) => (
                                  <option key={p} value={p}>
                                    {p}限
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 text-[12px]">
                              <input
                                value={it.editedProf}
                                onChange={(e) => patchReviewItem(it.id, { editedProf: e.target.value })}
                                placeholder="担当教員"
                                className="min-h-[40px] min-w-0 px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] border border-transparent text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors"
                              />
                              <input
                                value={it.editedRoom}
                                onChange={(e) => patchReviewItem(it.id, { editedRoom: e.target.value })}
                                placeholder="教室"
                                className="min-h-[40px] min-w-0 px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] border border-transparent text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors"
                              />
                              <select
                                value={it.editedCategory}
                                onChange={(e) =>
                                  patchReviewItem(it.id, {
                                    editedCategory: e.target.value as CourseCategory,
                                  })
                                }
                                aria-label="科目区分"
                                className="min-h-[40px] min-w-0 px-2 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] border border-transparent text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition-colors"
                              >
                                {COURSE_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
  );
}
