import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { KomaOnboardingWizard } from '@/components/koma/KomaOnboardingWizard';
import { KomaTomoUnlockGate } from '@/components/koma/KomaTomoUnlockGate';
import { PullToRefreshIndicator } from '@/lib/usePullToRefresh';
import type { usePullToRefresh } from '@/lib/usePullToRefresh';
import type { useCommunitySwipe } from '@/components/koma/useCommunitySwipe';
import type { KomatomoUnlockStatus } from '@/lib/komatomoUnlockService';
import type { UniversityName } from '@/types/komanavi';

type CommunityTab = 'groups' | 'feed' | 'talk' | 'my';
type PullToRefreshViewState = ReturnType<typeof usePullToRefresh>;
type CommunitySwipeProps = ReturnType<typeof useCommunitySwipe>;
type WizardProps = React.ComponentProps<typeof KomaOnboardingWizard>;

interface KomaTomoChapterEntryProps {
  onExit: () => void;
  uni: UniversityName;
  isGuest?: boolean;
  myName?: string;
  myFaculty: string;
  myYear: string;
  myPrivateCustomCards: string[];
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
  onToast?: (msg: string) => void;
}

interface EntryViewBaseProps {
  chapterProps: KomaTomoChapterEntryProps;
}

type KomaTomoChapterEntryViewsProps =
  | (EntryViewBaseProps & {
      mode: 'unlock';
      unlockLoaded: boolean;
      unlockStatus: KomatomoUnlockStatus;
      komaPull: PullToRefreshViewState;
      communitySwipe: CommunitySwipeProps;
      komaScrollRef: React.RefObject<HTMLDivElement | null>;
    })
  | (EntryViewBaseProps & {
      mode: 'guest';
      isGroupPreview: boolean;
      komaPull: PullToRefreshViewState;
      communitySwipe: CommunitySwipeProps;
      komaScrollRef: React.RefObject<HTMLDivElement | null>;
      renderCommunityChrome: (
        tab: CommunityTab,
        close?: () => void,
        part?: 'all' | 'header' | 'nav'
      ) => React.ReactNode;
      komaMainView: 'groups' | 'feed';
      subtabAnimClass: string;
    })
  | (EntryViewBaseProps & {
      mode: 'onboarding';
      wizardProps: WizardProps;
    });

export function KomaTomoChapterEntryViews(entryProps: KomaTomoChapterEntryViewsProps) {
  const props = entryProps.chapterProps;
  const viewProps = entryProps;

  if (viewProps.mode === 'unlock') {
    const { unlockLoaded, unlockStatus, komaPull, communitySwipe, komaScrollRef } = viewProps;
    return (
      <div
          ref={komaPull.containerRef}
          {...komaPull.handlers}
          className="kn-koma-theme relative h-full w-full max-w-full overflow-hidden flex flex-col bg-[var(--kn-bg)]"
        >
          <PullToRefreshIndicator
            indicatorRef={komaPull.indicatorRef}
            pullPx={komaPull.pullPx}
            refreshing={komaPull.refreshing}
            armed={komaPull.armed}
          />
          <div
            ref={komaPull.contentRef}
            style={komaPull.contentStyle}
            {...communitySwipe}
            data-no-chapter-swipe="strict"
            className={`relative z-10 flex flex-col flex-1 min-h-0 touch-pan-y bg-[var(--kn-bg)] ${komaPull.contentClassName}`}
          >
            <div className="shrink-0 bg-[var(--kn-surface)]">
              <AppHeader
                variant="canvas"
                title={`${props.uni} のコマ友`}
                className="!bg-[var(--kn-surface)]"
                right={
                  <button
                    type="button"
                    aria-label="コマナビに戻る"
                    onClick={props.onExit}
                    className="grid place-items-center w-[40px] h-[40px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] kn-press"
                  >
                    <CampusIcon name="back" className="w-[22px] h-[22px]" />
                  </button>
                }
              />
            </div>
            <div
              ref={komaScrollRef}
              className="relative min-h-0 flex-1 w-full max-w-full overflow-y-auto overflow-x-hidden no-scrollbar pb-[calc(24px+var(--sab))] touch-pan-y bg-[var(--kn-bg)]"
            >
              {!unlockLoaded ? (
                <div className="px-4 py-8 flex justify-center">
                  <div
                    role="status"
                    aria-label="読み込み中"
                    className="w-full max-w-[344px] bg-[var(--kn-surface)] rounded-[22px] p-6 shadow-[var(--kn-shadow-sm)] space-y-4 kn-skeleton-card"
                  >
                    <div className="h-5 w-32 mx-auto rounded-full kn-skeleton-block" />
                    <div className="h-2.5 w-full rounded-full kn-skeleton-block" />
                    <div className="h-12 w-full rounded-[14px] kn-skeleton-block-brand" />
                  </div>
                </div>
              ) : (
                <KomaTomoUnlockGate
                  universityName={props.uni}
                  status={unlockStatus}
                  isGuest={Boolean(props.isGuest)}
                  onRequireAuthGate={props.onRequireAuthGate}
                  onToast={props.onToast}
                />
              )}
            </div>
          </div>
      </div>
    );
  }

  if (viewProps.mode === 'guest') {
    const {
      isGroupPreview,
      komaPull,
      communitySwipe,
      komaScrollRef,
      renderCommunityChrome,
      komaMainView,
      subtabAnimClass,
    } = viewProps;
    return (
      <div
        ref={komaPull.containerRef}
        {...komaPull.handlers}
        className="kn-koma-theme relative h-full w-full max-w-full overflow-hidden flex flex-col bg-[var(--kn-surface)]"
      >
        <PullToRefreshIndicator
          indicatorRef={komaPull.indicatorRef}
          pullPx={komaPull.pullPx}
          refreshing={komaPull.refreshing}
          armed={komaPull.armed}
        />
        <div
          ref={komaPull.contentRef}
          style={komaPull.contentStyle}
          {...communitySwipe}
          data-no-chapter-swipe="strict"
          className={`relative z-10 flex flex-col flex-1 min-h-0 touch-pan-y bg-[var(--kn-surface)] ${komaPull.contentClassName}`}
        >
        {renderCommunityChrome(komaMainView, undefined, 'header')}
        <div
          ref={komaScrollRef}
          className="relative min-h-0 flex-1 w-full max-w-full overflow-y-auto overflow-x-hidden no-scrollbar pb-28 touch-pan-y bg-[var(--kn-surface)]"
        >

        <div data-community-panel className={subtabAnimClass}>
        {isGroupPreview ? (
          <div className="px-4 py-8 flex justify-center">
            <div className="w-full max-w-[340px] kn-section-card p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
                <AppIcon name="users" className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                  {props.uni} のグループ募集
                </div>
                <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed">
                  在学生認証すると3名以上の募集・参加ができます
                </p>
              </div>
              <button
                type="button"
                data-tutorial-target="tutorial-koma-create-group"
                onClick={() =>
                  props.onRequireAuthGate?.(
                    '在学生認証すると3名以上の募集・参加ができます',
                    '募集の作成・参加は在学生限定です'
                  )
                }
                className="w-full py-3 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold kn-press"
              >
                在学生認証して参加する
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-8 flex justify-center">
            <div className="w-full max-w-[340px] kn-section-card p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-[18px] bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center">
                <span aria-hidden="true" className="native-emoji text-[22px] leading-none">🎓</span>
              </div>
              <div className="space-y-1.5">
                <h2 className="text-[16px] font-bold text-[var(--kn-text-primary)]">
                  大学メイト・フィード
                </h2>
                <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal]">
                  <span className="font-num font-semibold">.ac.jp</span>
                  認証すると、同じ大学の募集やフィードが使えます
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  props.onRequireAuthGate?.(
                    'コマ友の利用には.ac.jp認証が必要です。',
                    '在学生認証が必要です'
                  )
                }
                className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-sm)] kn-press"
              >
                会員登録する
              </button>
            </div>
          </div>
        )}
        </div>
        </div>
        </div>
        {renderCommunityChrome(komaMainView, undefined, 'nav')}
      </div>
    );
  }

  const { wizardProps } = viewProps;
    return (
      <div className="kn-koma-theme flex flex-col h-full bg-[var(--kn-surface)]">
      <KomaOnboardingWizard {...wizardProps} />
      </div>
    );
}
