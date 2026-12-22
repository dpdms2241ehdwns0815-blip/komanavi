'use client';

import React, { type ComponentProps } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { HomeBoardFeedSection } from '@/components/HomeBoardFeedSection';
import { HomeSearchOverlay } from '@/components/HomeSearchOverlay';
import { ProvisionalUpgradeBanner } from '@/components/AcJpUpgradeModal';
import { AppHeader, HeaderPill } from '@/components/ui/AppHeader';
import { UserAvatar } from '@/components/UserAvatar';
import { DEFAULT_RECENT_FALLBACK_BOARDS } from '@/lib/recentBoardPrefs';
import { cleanSearchInput } from '@/lib/searchInput';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { AccountRoleMode, BoardDirectoryItem, NoticeItem, PostItem, UniversityName } from '@/types/komanavi';
import type { ProvisionalStatus, VerificationTier } from '@/types/komanavi';

type HomeBoardFeedProps = ComponentProps<typeof HomeBoardFeedSection>;

interface HomeBoardChapterMainViewProps {
  props: {
    uni: UniversityName;
    onOpenRank: () => void;
    onOpenNotifications?: () => void;
    unreadNotificationsCount?: number;
    onOpenMyPage: () => void;
    doodleIdx: number;
    customPhotoUrl: string | null;
    courseCatalog?: CourseCatalogItem[];
    onOpenCourseDetailFromSearch?: (course: CourseCatalogItem) => void;
    onOpenCourseSearch?: (query?: string) => void;
    onOpenProfessorFromSearch?: (professorName: string) => void;
    isGuest?: boolean;
    verificationTier?: VerificationTier;
    provisionalStatus?: ProvisionalStatus;
    provisionalReadOnly?: boolean;
    onOpenAcJpUpgrade?: (reason?: string) => void;
    accountRoleMode?: AccountRoleMode;
  };
  searchQuery: string;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  searchOpen: boolean;
  setSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  searchCloseCooldownUntilRef: React.RefObject<number>;
  closeHomeSearch: () => void;
  searchableBoards: BoardDirectoryItem[];
  searchablePosts: PostItem[];
  rankBadge: { communityLabel: string };
  liveNowMs: number;
  openBoardRoom: (boardName: string) => void;
  openPostWithGuestMetering: (post: PostItem) => Promise<void>;
  requireAuthForGuest: (reasonText: string, title?: string) => boolean;
  setMiniBoardInitialName: React.Dispatch<React.SetStateAction<string>>;
  setShowMiniModal: React.Dispatch<React.SetStateAction<boolean>>;
  homeScrollRef: React.RefObject<HTMLDivElement | null>;
  boardChipScrollRef: React.RefObject<HTMLDivElement | null>;
  hStripDidDragRef: React.RefObject<boolean>;
  startHScrollDrag: React.PointerEventHandler<HTMLDivElement>;
  moveHScrollDrag: React.PointerEventHandler<HTMLDivElement>;
  endHScrollDrag: React.PointerEventHandler<HTMLDivElement>;
  topRecentBoardItems: BoardDirectoryItem[];
  pinnedRecentSet: Set<string>;
  recentBoardLongPressedRef: React.RefObject<boolean>;
  getRecentPinHandlers: (boardName: string, enabled: boolean) => React.HTMLAttributes<HTMLElement>;
  setHotCategory: HomeBoardFeedProps['setHotCategory'];
  goToHotPage: HomeBoardFeedProps['goToHotPage'];
  setHotPage: HomeBoardFeedProps['setHotPage'];
  feedProps: HomeBoardFeedProps;
}

export function HomeBoardChapterMainView({
  props,
  searchQuery,
  setSearchQuery,
  searchOpen,
  setSearchOpen,
  searchCloseCooldownUntilRef,
  closeHomeSearch,
  searchableBoards,
  searchablePosts,
  rankBadge,
  liveNowMs,
  openBoardRoom,
  openPostWithGuestMetering,
  requireAuthForGuest,
  setMiniBoardInitialName,
  setShowMiniModal,
  homeScrollRef,
  boardChipScrollRef,
  hStripDidDragRef,
  startHScrollDrag,
  moveHScrollDrag,
  endHScrollDrag,
  topRecentBoardItems,
  pinnedRecentSet,
  recentBoardLongPressedRef,
  getRecentPinHandlers,
  setHotCategory,
  goToHotPage,
  setHotPage,
  feedProps,
}: HomeBoardChapterMainViewProps) {
  return (
    <>
      <AppHeader
        variant="canvas"
        className="!static shrink-0"
        left={<span className="kn-chapter-title min-w-0 truncate">{props.uni}</span>}
        right={
          <>
            <HeaderPill
              onClick={props.onOpenRank}
            >
              <span>{rankBadge.communityLabel}</span>
            </HeaderPill>
            {props.onOpenNotifications && (
              <button
                type="button"
                onClick={props.onOpenNotifications}
                aria-label="通知ボックス"
                className="kn-home-disc relative w-[38px] h-[38px] rounded-full before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 hover:bg-[var(--kn-surface-hover)] flex items-center justify-center text-[var(--kn-text-primary)] transition-colors smooth-tap"
              >
                <AppIcon name="bellOutline" className="w-5 h-5" />
                {(props.unreadNotificationsCount ?? 0) > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F04452] text-white ring-2 ring-white font-num text-[11px] leading-none font-bold flex items-center justify-center">
                    {props.unreadNotificationsCount}
                  </span>
                )}
              </button>
            )}
            <button onClick={props.onOpenMyPage} aria-label="マイページ" className="w-[38px] h-[38px] rounded-full overflow-hidden smooth-tap flex items-center justify-center shrink-0">
              <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-full h-full" />
            </button>
          </>
        }
      />
      {searchOpen && <HomeSearchOverlay
        query={searchQuery}
        uni={props.uni}
        boards={searchableBoards}
        posts={searchablePosts}
        courses={props.courseCatalog}
        now={liveNowMs}
        onQueryChange={setSearchQuery}
        onClose={closeHomeSearch}
        onOpenBoard={(name) => { closeHomeSearch(); openBoardRoom(name); }}
        onOpenPost={(post) => { closeHomeSearch(); void openPostWithGuestMetering(post); }}
        onOpenCourse={(course) => {
          closeHomeSearch();
          if (props.onOpenCourseDetailFromSearch) props.onOpenCourseDetailFromSearch(course);
          else props.onOpenCourseSearch?.(course.title);
        }}
        onOpenProfessor={(profName) => {
          closeHomeSearch();
          if (props.onOpenProfessorFromSearch) props.onOpenProfessorFromSearch(profName);
          else props.onOpenCourseSearch?.(profName);
        }}
        onCreateBoard={(name) => {
          if (requireAuthForGuest('ミニ板の作成には在学生認証が必要です。', '在学生認証が必要です')) return;
          setMiniBoardInitialName(name);
          closeHomeSearch();
          setShowMiniModal(true);
        }}
      />}

      <div
        ref={homeScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar pb-4"
      >
      <div className="w-full min-w-0 md:max-w-[760px] md:mx-auto lg:max-w-none lg:mx-0">
      {props.accountRoleMode === 'obog' && (
        <div className="mx-3.5 mt-2 px-4 py-2.5 kn-section-card flex items-center justify-between gap-2 text-[12px]">
          <span className="font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1.5">
            <AppIcon name="gradCap" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
            <span>OB・OG モード</span>
          </span>
          <span className="text-[var(--kn-text-secondary)] truncate">キャリア相談専用</span>
        </div>
      )}

      {/* Unified Search + Course/Professor Entry + Horizontal Board Launcher */}
      <div className="mx-3.5 mt-2 mb-3.5 kn-section-card p-3.5 space-y-1">
        <div className="relative">
          <AppIcon
            name="searchOutline"
            className="w-4 h-4 text-[var(--kn-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            name="komanavi-board-search"
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={searchQuery}
            onClick={() => setSearchOpen(true)}
            onFocus={(e) => {
              if (e.currentTarget.value.trim() && cleanSearchInput(e.currentTarget.value) === '') setSearchQuery('');
              e.currentTarget.blur();
              if (Date.now() < searchCloseCooldownUntilRef.current) return;
              setSearchOpen(true);
            }}
            onChange={(e) => {
              setSearchQuery(cleanSearchInput(e.target.value));
              setHotPage(1);
            }}
            placeholder="掲示板・投稿・講義・先生を検索"
            className="kn-input w-full h-[46px] pl-10 pr-9"
          />
          {searchQuery && (
            <button
              aria-label="検索をクリア"
              onClick={() => {
                setSearchQuery('');
                setHotPage(1);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center"
            >
              <AppIcon name="close" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {!props.isGuest && props.verificationTier === 'provisional_freshman' && props.onOpenAcJpUpgrade && (
          <ProvisionalUpgradeBanner
            provisionalStatus={props.provisionalStatus}
            readOnly={props.provisionalReadOnly}
            onClick={() => props.onOpenAcJpUpgrade?.()}
          />
        )}
        {props.onOpenCourseSearch && (
          <button
            type="button"
            data-tutorial-target="tutorial-course-search"
            onClick={() => props.onOpenCourseSearch?.('')}
            className="w-full px-1 py-3 rounded-[var(--kn-radius-xs)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-[13px] transition-colors smooth-tap"
          >
            <span className="font-semibold text-[var(--kn-text-primary)] truncate inline-flex items-center gap-2">
              <span aria-hidden="true" className="text-[15px] leading-none shrink-0 native-emoji">📖</span>
              <span className="truncate">講義・先生・授業評価を探す</span>
            </span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
        )}

        {/* Horizontal Recent Board Launcher ('最近訪問', fallback to default primary boards when empty) */}
        <div
          ref={boardChipScrollRef}
          data-no-chapter-swipe="strict"
          onTouchStart={() => { hStripDidDragRef.current = false; }}
          onPointerDown={startHScrollDrag}
          onPointerMove={moveHScrollDrag}
          onPointerUp={endHScrollDrag}
          onPointerCancel={endHScrollDrag}
          onPointerLeave={endHScrollDrag}
          onLostPointerCapture={endHScrollDrag}
          data-no-sheet-drag="true"
          onClickCapture={(e) => {
            if (hStripDidDragRef.current) {
              e.preventDefault();
              e.stopPropagation();
              hStripDidDragRef.current = false;
            }
          }}
          style={{ WebkitOverflowScrolling: 'touch' }}
          className="-mx-3.5 px-3.5 flex items-center gap-2 overflow-x-auto overscroll-x-contain no-scrollbar touch-pan-x touch-pan-y cursor-grab active:cursor-grabbing"
        >
          <button
            type="button"
            onClick={() => {
              setHotCategory('話題');
              goToHotPage(1);
            }}
            className="kn-control px-4 py-2 bg-[var(--kn-brand)] text-[13px] font-bold shrink-0 text-[var(--kn-brand-ink)] whitespace-nowrap smooth-tap"
          >
            話題
          </button>
          {topRecentBoardItems.length === 0 ? (
            DEFAULT_RECENT_FALLBACK_BOARDS.filter((boardName) => boardName !== '話題').map((boardName) => (
              <button
                key={boardName}
                type="button"
                data-tutorial-target={boardName === '履修・過去問' ? 'tutorial-board-chip' : undefined}
                onClick={() => openBoardRoom(boardName)}
                className="kn-control px-3.5 py-2 text-[13px] font-medium shrink-0 bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] transition-colors smooth-tap whitespace-nowrap"
              >
                {boardName}
              </button>
            ))
          ) : (
            topRecentBoardItems.filter((b) => b.name !== '話題').map((b) => {
              const isPinned = pinnedRecentSet.has(b.name);
              const pinHandlers = getRecentPinHandlers(b.name, true);
              return (
                <button
                  key={b.id}
                  type="button"
                  data-tutorial-target={b.name === '履修・過去問' ? 'tutorial-board-chip' : undefined}
                  {...pinHandlers}
                  onClick={() => {
                    if (recentBoardLongPressedRef.current) {
                      recentBoardLongPressedRef.current = false;
                      return;
                    }
                    openBoardRoom(b.name);
                  }}
                  className={`kn-control px-3.5 py-2 text-[13px] shrink-0 inline-flex items-center gap-1.5 transition-colors smooth-tap whitespace-nowrap ${
                    isPinned
                      ? 'bg-[var(--kn-surface)] font-bold text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'bg-[var(--kn-surface-subtle)] font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                  }`}
                >
                  {isPinned && (
                    <svg className="w-3 h-3 text-[var(--kn-brand)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 17v5" />
                      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                    </svg>
                  )}
                  <span>{b.name}</span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <HomeBoardFeedSection {...feedProps} />
      </div>
      </div>
    </>
  );
}
