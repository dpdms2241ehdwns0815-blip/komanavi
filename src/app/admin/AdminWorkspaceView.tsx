import type { Dispatch, PointerEvent, RefObject, SetStateAction, TouchEvent, WheelEvent } from 'react';
import Image from 'next/image';
import { UNIVERSITIES, getUniversitySchoolColor } from '@/data/universities';
import { adminClearDeletionCooldown } from '@/lib/komanaviService';
import type { FreshmanAdmissionVerificationRow, SupportTicketItem } from '@/types/komanavi';
import AdminReportSection from '@/components/admin/AdminReportSection';
import AdminLogSection, { type AdminLogSectionHandle } from '@/components/admin/AdminLogSection';
import { AdminNotificationSection } from './AdminNotificationSection';
import AdminContentSection from './AdminContentSection';
import AdminOverviewSection from './AdminOverviewSection';
import type { AdminOverviewMetrics } from './AdminStatsSection';
import AdminSystemSection, { type CircuitBreakerRow } from './AdminSystemSection';
import type { useAdminModeration } from './useAdminModeration';

export type AdminTab = 'overview' | 'moderation' | 'tickets' | 'notices';

export const ADMIN_TABS: ReadonlyArray<{ id: AdminTab; label: string }> = [
  { id: 'overview', label: '概要・会員' },
  { id: 'moderation', label: '通報・投稿管理' },
  { id: 'tickets', label: 'お問い合わせ' },
  { id: 'notices', label: 'お知らせ・監視' },
];

function getUniNameFromId(uniId: string): string {
  return UNIVERSITIES.find((u) => u.id === uniId)?.name ?? uniId;
}

type AdminModerationState = ReturnType<typeof useAdminModeration>;
type AdminModerationViewProps = Pick<
  AdminModerationState,
  | 'reportFilter'
  | 'setReportFilter'
  | 'takedownRows'
  | 'flaggedPosts'
  | 'flaggedFeeds'
  | 'flaggedGroups'
  | 'allPostsSearch'
  | 'setAllPostsSearch'
  | 'searchedPosts'
  | 'strikeProfiles'
  | 'modBusyKey'
  | 'loadModeration'
  | 'handleTakedownDecision'
  | 'handleTogglePostBlind'
  | 'handleToggleFeedBlind'
  | 'handleToggleGroupBlind'
  | 'handleDeleteContentAndPurge'
  | 'handleBanUser'
  | 'handleAddUserStrike'
  | 'handleResetStrikes'
>;

export interface AdminWorkspaceViewProps extends AdminModerationViewProps {
  authorizedEmail: string;
  hasLiveJwt: boolean;
  refreshAllSections: () => Promise<void>;
  handleSignOutAdmin: () => Promise<void>;
  selectedAdminUniId: string;
  selectGlobalUniversity: (uniId: string) => void;
  openAppForUniversity: (uniId: string) => void;
  onGoHome: () => void;
  tabPillsRef: RefObject<HTMLDivElement | null>;
  pillDragRef: RefObject<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>;
  tabIdx: number;
  overviewMetrics: AdminOverviewMetrics;
  tickets: SupportTicketItem[];
  noticeCount: number;
  tabPillBtnRefs: RefObject<Array<HTMLButtonElement | null>>;
  switchTab: (next: AdminTab | number, durationMs?: number) => void;
  feedback: { type: 'success' | 'error'; text: string } | null;
  setFeedback: Dispatch<SetStateAction<{ type: 'success' | 'error'; text: string } | null>>;
  viewportRef: RefObject<HTMLDivElement | null>;
  didSwipeDragRef: RefObject<boolean>;
  handleViewportWheel: (event: WheelEvent<HTMLDivElement>) => void;
  handlePointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  handleTouchStart: (event: TouchEvent<HTMLDivElement>) => void;
  handleTouchMove: (event: TouchEvent<HTMLDivElement>) => void;
  handleTouchEnd: () => void;
  endSwipe: (cancelled?: boolean) => void;
  trackRef: RefObject<HTMLDivElement | null>;
  freshmanFilter: 'pending_review' | 'all';
  setFreshmanFilter: Dispatch<SetStateAction<'pending_review' | 'all'>>;
  freshmanVerifications: FreshmanAdmissionVerificationRow[];
  freshmanImageMap: Record<string, string>;
  freshmanReviewingId: string | null;
  freshmanImageLoadingId: string | null;
  handleLoadFreshmanImage: (verificationId: string) => Promise<void>;
  freshmanRejectReasons: Record<string, string>;
  setFreshmanRejectReasons: Dispatch<SetStateAction<Record<string, string>>>;
  handleReviewFreshman: (verificationId: string, decision: 'approved' | 'rejected') => Promise<void>;
  loading: boolean;
  loadOverviewAndUsers: () => Promise<void>;
  userListRefreshKey: number;
  uniSearchQuery: string;
  setUniSearchQuery: Dispatch<SetStateAction<string>>;
  uniRegionFilter: string;
  setUniRegionFilter: Dispatch<SetStateAction<string>>;
  uniUserCounts: Record<string, number>;
  uniNoticeCounts: Record<string, number>;
  ticketFilter: 'all' | SupportTicketItem['status'];
  setTicketFilter: Dispatch<SetStateAction<'all' | SupportTicketItem['status']>>;
  filteredTickets: SupportTicketItem[];
  ticketNotes: Record<string, string>;
  setTicketNotes: Dispatch<SetStateAction<Record<string, string>>>;
  handleUpdateTicket: (ticketId: string, nextStatus: SupportTicketItem['status']) => Promise<void>;
  activeTab: AdminTab;
  showError: (text: string) => void;
  showSuccess: (text: string) => void;
  setNoticeCount: Dispatch<SetStateAction<number>>;
  registerNoticeReload: (reload: () => Promise<void>) => void;
  circuitBreakers: CircuitBreakerRow[];
  handleResetCircuitBreaker: (uniId: string) => Promise<void>;
  logSectionRef: RefObject<AdminLogSectionHandle | null>;
  uniPickerOpen: boolean;
  uniPickerSearch: string;
  setUniPickerSearch: Dispatch<SetStateAction<string>>;
  setUniPickerOpen: Dispatch<SetStateAction<boolean>>;
  uniPickerList: typeof UNIVERSITIES;
}

export default function AdminWorkspaceView({
  authorizedEmail,
  hasLiveJwt,
  refreshAllSections,
  handleSignOutAdmin,
  selectedAdminUniId,
  selectGlobalUniversity,
  openAppForUniversity,
  onGoHome,
  tabPillsRef,
  pillDragRef,
  tabIdx,
  overviewMetrics,
  tickets,
  noticeCount,
  tabPillBtnRefs,
  switchTab,
  feedback,
  setFeedback,
  viewportRef,
  didSwipeDragRef,
  handleViewportWheel,
  handlePointerDown,
  handleTouchStart,
  handleTouchMove,
  handleTouchEnd,
  endSwipe,
  trackRef,
  freshmanFilter,
  setFreshmanFilter,
  freshmanVerifications,
  freshmanImageMap,
  freshmanReviewingId,
  freshmanImageLoadingId,
  handleLoadFreshmanImage,
  freshmanRejectReasons,
  setFreshmanRejectReasons,
  handleReviewFreshman,
  loading,
  loadOverviewAndUsers,
  userListRefreshKey,
  uniSearchQuery,
  setUniSearchQuery,
  uniRegionFilter,
  setUniRegionFilter,
  uniUserCounts,
  uniNoticeCounts,
  ticketFilter,
  setTicketFilter,
  filteredTickets,
  ticketNotes,
  setTicketNotes,
  handleUpdateTicket,
  activeTab,
  showError,
  showSuccess,
  setNoticeCount,
  registerNoticeReload,
  circuitBreakers,
  handleResetCircuitBreaker,
  logSectionRef,
  uniPickerOpen,
  uniPickerSearch,
  setUniPickerSearch,
  setUniPickerOpen,
  uniPickerList,
  reportFilter,
  setReportFilter,
  takedownRows,
  flaggedPosts,
  flaggedFeeds,
  flaggedGroups,
  allPostsSearch,
  setAllPostsSearch,
  searchedPosts,
  strikeProfiles,
  modBusyKey,
  loadModeration,
  handleTakedownDecision,
  handleTogglePostBlind,
  handleToggleFeedBlind,
  handleToggleGroupBlind,
  handleDeleteContentAndPurge,
  handleBanUser,
  handleAddUserStrike,
  handleResetStrikes,
}: AdminWorkspaceViewProps) {
  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[var(--kn-bg)] text-[var(--kn-text-primary)]">
      {/* Compact Sticky Header with Back Navigation & Logo */}
      <header className="shrink-0 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] z-30">
        <div className="max-w-[1280px] mx-auto px-3 sm:px-6 pt-[max(0.65rem,env(safe-area-inset-top,0px))] pb-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                aria-label="コマナビへ戻る"
                onClick={onGoHome}
                className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center text-[var(--kn-text-primary)] shrink-0"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <Image
            src="/assets/brand/komanavi-logo.png"
                alt="コマナビ公式ロゴ"
                width={34}
                height={34}
                unoptimized
                className="w-8.5 h-8.5 rounded-[11px] object-cover border border-[var(--kn-border-subtle)] shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h1 className="text-[14.5px] sm:text-base font-bold tracking-tight text-[var(--kn-text-primary)] truncate">
                    運営マスター
                  </h1>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                      hasLiveJwt ? 'bg-emerald-50 text-[var(--kn-status-success)]' : 'bg-surface-subtle text-ink-primary'
                    }`}
                  >
                    {hasLiveJwt ? '認証済' : '再認証'}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[var(--kn-text-muted)] truncate">{authorizedEmail}</p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void refreshAllSections()}
                className="px-2.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)]"
              >
                更新
              </button>
              <button
                type="button"
                onClick={() => void handleSignOutAdmin()}
                className="px-2.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)]"
              >
                ログアウト
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="全55大学スイッチャー"
              value={selectedAdminUniId}
              onChange={(e) => selectGlobalUniversity(e.target.value)}
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] text-xs font-bold text-[var(--kn-text-primary)] outline-none"
            >
              {UNIVERSITIES.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}（{u.region}）
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setUniPickerOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-xs font-bold text-[var(--kn-text-primary)] shrink-0"
            >
              検索
            </button>
            <button
              type="button"
              onClick={() => openAppForUniversity(selectedAdminUniId)}
              className="px-3.5 py-1.5 rounded-xl bg-ink-primary text-white text-xs font-bold hover:opacity-90 shrink-0"
            >
              アプリへ ›
            </button>
          </div>
        </div>

        {/* 4 Swipeable Tab Pills */}
        <div
          ref={tabPillsRef}
          style={{ touchAction: 'manipulation' }}
          onPointerDown={(e) => {
            if (e.pointerType === 'touch' || e.button !== 0 || !tabPillsRef.current) return;
            pillDragRef.current = {
              active: true,
              pointerId: e.pointerId,
              startX: e.clientX,
              startScrollLeft: tabPillsRef.current.scrollLeft,
              moved: false,
            };
          }}
          onClickCapture={(e) => {
            if (pillDragRef.current.moved) {
              e.preventDefault();
              e.stopPropagation();
              pillDragRef.current.moved = false;
            }
          }}
          onWheel={(e) => {
            const el = tabPillsRef.current;
            if (!el || el.scrollWidth <= el.clientWidth + 2) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
            }
          }}
          className="max-w-[1280px] mx-auto px-3 sm:px-6 pb-2.5 flex items-center gap-1.5 overflow-x-auto overscroll-x-contain no-scrollbar select-none cursor-grab active:cursor-grabbing"
        >
          {ADMIN_TABS.map((t, idx) => {
            const active = tabIdx === idx;
            const badge =
              t.id === 'overview'
                ? `${overviewMetrics.usersCount}`
                : t.id === 'moderation'
                  ? `${takedownRows.length + flaggedPosts.length}`
                  : t.id === 'tickets'
                    ? `${tickets.filter((x) => x.status === 'open').length}`
                    : `${noticeCount}`;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabPillBtnRefs.current[idx] = el;
                }}
                type="button"
                onClick={() => switchTab(idx)}
                className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-ink-primary text-white'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`font-num px-1.5 py-0.5 rounded-full text-[11px] leading-none ${
                    active ? 'bg-white/20 text-white' : 'bg-[var(--kn-surface)] text-[var(--kn-text-muted)]'
                  }`}
                >
                  {badge}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {feedback && (
        <div className="shrink-0 max-w-[1280px] w-full mx-auto px-3 sm:px-6 pt-2.5">
          <div
            role="status"
            className={`px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 ${
              feedback.type === 'error' ? 'bg-red-50 text-[var(--kn-status-danger)]' : 'bg-emerald-50 text-[var(--kn-status-success)]'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="text-[11px] underline shrink-0">
              閉じる
            </button>
          </div>
        </div>
      )}

      {/* Horizontal Swipe Viewport (4 Slides) */}
      <main
        ref={viewportRef}
        style={{ touchAction: 'pan-y' }}
        onScroll={(e) => {
          if (e.currentTarget.scrollLeft !== 0) e.currentTarget.scrollLeft = 0;
        }}
        onClickCapture={(e) => {
          if (didSwipeDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didSwipeDragRef.current = false;
          }
        }}
        onWheel={handleViewportWheel}
        onPointerDown={handlePointerDown}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => endSwipe(true)}
        className="flex-1 min-h-0 overflow-hidden relative"
      >
        <div
          ref={trackRef}
          style={{
            display: 'flex',
            width: '400%',
            height: '100%',
            transition: 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)',
            transform: `translate3d(${-tabIdx * 25}%, 0, 0)`,
          }}
        >
          {/* SLIDE 0: OVERVIEW & LIVE REGISTERED MEMBERS */}
          <AdminOverviewSection
            freshmanQueueTitle="2027年度 新入生 合格通知書 検収キュー（AI一次判定）"
            freshmanFilter={freshmanFilter}
            setFreshmanFilter={setFreshmanFilter}
            freshmanVerifications={freshmanVerifications}
            getUniNameFromId={getUniNameFromId}
            freshmanImageMap={freshmanImageMap}
            freshmanReviewingId={freshmanReviewingId}
            freshmanImageLoadingId={freshmanImageLoadingId}
            handleLoadFreshmanImage={handleLoadFreshmanImage}
            freshmanRejectReasons={freshmanRejectReasons}
            setFreshmanRejectReasons={setFreshmanRejectReasons}
            handleReviewFreshman={handleReviewFreshman}
            overviewMetrics={overviewMetrics}
            selectedAdminUniId={selectedAdminUniId}
            loading={loading}
            loadOverviewAndUsers={loadOverviewAndUsers}
            switchTab={switchTab}
            userListRefreshKey={userListRefreshKey}
            handleAddUserStrike={handleAddUserStrike}
            openAppForUniversity={openAppForUniversity}
            uniSearchQuery={uniSearchQuery}
            setUniSearchQuery={setUniSearchQuery}
            uniRegionFilter={uniRegionFilter}
            setUniRegionFilter={setUniRegionFilter}
            uniUserCounts={uniUserCounts}
            uniNoticeCounts={uniNoticeCounts}
            selectGlobalUniversity={selectGlobalUniversity}
          />

          {/* SLIDE 1: MODERATION, POST SEARCH, STRIKES & COOLDOWN */}
          <AdminContentSection
            reportSection={
              <AdminReportSection
                adminClearDeletionCooldown={adminClearDeletionCooldown} modBusyKey={modBusyKey}
                flaggedPosts={flaggedPosts} flaggedFeeds={flaggedFeeds} flaggedGroups={flaggedGroups}
                takedownRows={takedownRows} strikeProfiles={strikeProfiles} reportFilter={reportFilter} setReportFilter={setReportFilter}
                handleTakedownDecision={handleTakedownDecision} handleResetStrikes={handleResetStrikes}
                handleToggleFeedBlind={handleToggleFeedBlind} handleToggleGroupBlind={handleToggleGroupBlind}
                handleTogglePostBlind={handleTogglePostBlind} handleAddUserStrike={handleAddUserStrike}
                handleBanUser={handleBanUser} handleDeleteContentAndPurge={handleDeleteContentAndPurge}
              />
            }
            selectedAdminUniId={selectedAdminUniId}
            allPostsSearch={allPostsSearch}
            setAllPostsSearch={setAllPostsSearch}
            loadModeration={loadModeration}
            searchedPosts={searchedPosts}
            modBusyKey={modBusyKey}
            getUniNameFromId={getUniNameFromId}
            handleTogglePostBlind={handleTogglePostBlind}
            handleAddUserStrike={handleAddUserStrike}
            handleBanUser={handleBanUser}
            handleDeleteContentAndPurge={handleDeleteContentAndPurge}
          />

          {/* SLIDE 2: SUPPORT TICKETS */}
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16">
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)]">ユーザー問い合わせ・バグ報告</h2>
                    <p className="text-xs text-[var(--kn-text-secondary)]">マイページから送信されたチケットを管理します</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'open', 'in_progress', 'resolved', 'closed'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setTicketFilter(st)}
                        className={`px-3 py-1 rounded-full text-xs font-bold ${
                          ticketFilter === st
                            ? 'bg-ink-primary text-white'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {st === 'all' ? 'すべて' : st === 'open' ? '未対応' : st === 'in_progress' ? '調査中' : st === 'resolved' ? '完了' : 'クローズ'}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredTickets.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--kn-text-muted)] bg-[var(--kn-surface-subtle)] rounded-[18px]">
                    表示するチケットはありません
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredTickets.map((t) => (
                      <div key={t.id} className="p-4 rounded-[18px] bg-[var(--kn-surface-subtle)] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded-full bg-ink-primary text-white text-[11px] font-bold shrink-0">
                              {t.category}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface)] text-[11px] font-bold text-[var(--kn-text-secondary)] shrink-0">
                              {t.status}
                            </span>
                            <span className="text-sm font-bold truncate">{t.subject}</span>
                          </div>
                          <span className="text-[11px] text-[var(--kn-text-muted)]">
                            {t.email || '匿名'} · {new Date(t.createdAt).toLocaleString('ja-JP')}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--kn-text-secondary)] whitespace-pre-line">{t.detail}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={ticketNotes[t.id] ?? t.adminNote ?? ''}
                            onChange={(e) => setTicketNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                            placeholder="運営メモ・返信内容..."
                            className="kn-input flex-1 min-w-[200px] px-3 py-1.5 rounded-xl text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateTicket(t.id, 'in_progress')}
                            className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface)] text-xs font-bold"
                          >
                            調査中
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateTicket(t.id, 'resolved')}
                            className="px-3 py-1.5 rounded-xl bg-ink-primary text-white text-xs font-bold"
                          >
                            完了
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateTicket(t.id, 'closed')}
                            className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface)] text-[var(--kn-text-muted)] text-xs font-semibold"
                          >
                            クローズ
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* SLIDE 3: NOTICES BROADCAST + SYSTEM / CRAWLER HEALTH */}
          <section style={{ touchAction: 'pan-y' }} className="w-[25%] h-full overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar">
            <div className="max-w-[1280px] mx-auto px-3 sm:px-6 py-4 pb-16 space-y-4">
              <AdminNotificationSection
                isActive={activeTab === 'notices'}
                selectedUniversityId={selectedAdminUniId}
                hasLiveJwt={hasLiveJwt}
                showError={showError}
                showSuccess={showSuccess}
                onCountChange={setNoticeCount}
                registerReload={registerNoticeReload}
              />
              <AdminSystemSection
                circuitBreakers={circuitBreakers}
                handleResetCircuitBreaker={handleResetCircuitBreaker}
              >
                <AdminLogSection ref={logSectionRef} />
              </AdminSystemSection>
            </div>
          </section>
        </div>
      </main>

      {/* Searchable 55-University Quick Picker Modal */}
      {uniPickerOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div onClick={() => setUniPickerOpen(false)} className="absolute inset-0" />
          <div className="relative w-full max-w-md max-h-[82dvh] rounded-[24px] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sheet)] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-[var(--kn-border-subtle)] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">大学を検索・切替</h3>
                <button
                  type="button"
                  onClick={() => setUniPickerOpen(false)}
                  className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] text-xs font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
              <input
                type="text"
                autoFocus
                value={uniPickerSearch}
                onChange={(e) => setUniPickerSearch(e.target.value)}
                placeholder="大学名・略称・エリアで検索..."
                className="kn-input w-full px-3.5 py-2 rounded-xl text-xs"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
              {uniPickerList.map((u) => {
                const active = selectedAdminUniId === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => selectGlobalUniversity(u.id)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-left text-xs flex items-center justify-between gap-2 ${
                      active
                        ? 'bg-ink-primary text-white font-bold'
                        : 'hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <span className="truncate flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: getUniversitySchoolColor(u.id) }}
                      />
                      <span className="truncate">{u.name}</span>
                    </span>
                    <span className="text-[11px] opacity-75 shrink-0">{u.region}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
