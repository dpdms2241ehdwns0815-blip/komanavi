import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { getCircleBadgeClass } from '@/lib/campusGroups';
import type { CircleBadgeConfig } from '@/types/komanavi';

type ChatDrawerSwipeState = {
  x: number;
  y: number;
  dx: number;
  t0: number;
  active: boolean;
  dragging: boolean;
};

export interface RichChatThreadLayoutProps {
  children: React.ReactNode;
  wallpaperUrl: string | null;
  drawerOpen: boolean;
  viewerOpen: boolean;
  mapPickerOpen: boolean;
  viewingMeetupPin: boolean;
  chatSwipeRef: React.RefObject<ChatDrawerSwipeState>;
  drawerAsideRef: React.RefObject<HTMLElement | null>;
  drawerBackdropRef: React.RefObject<HTMLDivElement | null>;
  cancelDrawerSwipe: () => void;
  onOpenDrawer: () => void;
  partnerAvatar?: React.ReactNode;
  partnerName: string;
  partnerSub: string;
  onBack: () => void;
  onOpenPartnerProfile?: () => void;
  circleBadge?: CircleBadgeConfig | null;
  isMuted?: boolean;
  headerRight?: React.ReactNode;
  chatSearchOpen: boolean;
  setChatSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  chatSearchQuery: string;
  setChatSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  searchMatchIds: string[];
  activeSearchIdx: number;
  jumpSearchMatch: (direction: number) => void;
  subBanner?: React.ReactNode;
  pinnedNoticeText: string | null;
  handleJumpToPinnedNotice: () => void;
  canManagePinnedAnnouncement: boolean;
  setPinnedAnnouncementMessage: (rawText: string | null, msgId?: string | null) => void;
}

export function RichChatThreadLayout({
  children,
  wallpaperUrl,
  drawerOpen,
  viewerOpen,
  mapPickerOpen,
  viewingMeetupPin,
  chatSwipeRef,
  drawerAsideRef,
  drawerBackdropRef,
  cancelDrawerSwipe,
  onOpenDrawer,
  partnerAvatar,
  partnerName,
  partnerSub,
  onBack,
  onOpenPartnerProfile,
  circleBadge,
  isMuted,
  headerRight,
  chatSearchOpen,
  setChatSearchOpen,
  chatSearchQuery,
  setChatSearchQuery,
  searchMatchIds,
  activeSearchIdx,
  jumpSearchMatch,
  subBanner,
  pinnedNoticeText,
  handleJumpToPinnedNotice,
  canManagePinnedAnnouncement,
  setPinnedAnnouncementMessage,
}: RichChatThreadLayoutProps) {
  return (
    <div
      onTouchStart={(e) => {
        if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
        if (drawerOpen || viewerOpen || mapPickerOpen || Boolean(viewingMeetupPin)) return;
        const tEl = e.target as HTMLElement | null;
        const t = e.touches[0];
        if (!t) return;
        if (
          tEl?.closest('input, textarea, select, [data-no-chat-drawer-swipe]') ||
          (t.clientX < window.innerWidth - 30 && tEl?.closest('[data-reply-bubble]'))
        ) {
          return;
        }
        chatSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
      }}
      onTouchMove={(e) => {
        const sw = chatSwipeRef.current;
        if (!sw.active) return;
        if (e.touches.length !== 1) { cancelDrawerSwipe(); return; }
        const t = e.touches[0];
        if (!t) return;
        const dx = t.clientX - sw.x;
        const dy = t.clientY - sw.y;
        if (!sw.dragging) {
          if (Math.hypot(dx, dy) < 12) return;
          if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            sw.dragging = true;
            sw.t0 = Date.now();
          } else {
            sw.active = false;
            return;
          }
        }
        sw.dx = Math.min(0, dx);
        const aside = drawerAsideRef.current;
        const backdrop = drawerBackdropRef.current;
        if (aside) {
          const w = aside.offsetWidth || 300;
          const pct = Math.max(0, Math.min(100, 100 + (sw.dx / w) * 100));
          aside.parentElement?.classList.add('kn-dragging-drawer');
          aside.style.transition = 'none';
          aside.style.transform = `translate3d(${pct}%, 0, 0)`;
        }
        if (backdrop) {
          const w = drawerAsideRef.current?.offsetWidth || 300;
          backdrop.style.transition = 'none';
          backdrop.style.opacity = String(Math.min(1, Math.abs(sw.dx) / w));
        }
      }}
      onTouchEnd={(e) => {
        const sw = chatSwipeRef.current;
        if (!sw.active) return;
        const wasDragging = sw.dragging;
        sw.active = false;
        sw.dragging = false;
        const t = e.changedTouches[0];
        const dx = t ? t.clientX - sw.x : sw.dx;
        const dy = t ? t.clientY - sw.y : 0;
        const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
        const fastFlick = dx < -24 && velocity >= 0.32;
        const aside = drawerAsideRef.current;
        const backdrop = drawerBackdropRef.current;
        if (aside) {
          aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
          aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = drawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
        }
        if (backdrop) {
          backdrop.style.transition = '';
          backdrop.style.opacity = '';
        }
        if ((wasDragging && (dx < -44 || fastFlick)) || (!wasDragging && dx < -44 && Math.abs(dx) > Math.abs(dy) * 1.5)) {
          onOpenDrawer();
        }
      }}
      onTouchCancel={cancelDrawerSwipe}
      data-paper={wallpaperUrl?.startsWith('data:') ? 'photo' : wallpaperUrl || 'grid'}
      style={
        wallpaperUrl?.startsWith('data:image/')
          ? {
              backgroundImage: `linear-gradient(var(--kn-chat-photo-tint), var(--kn-chat-photo-tint)), url(${wallpaperUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : undefined
      }
      className="relative w-full h-full min-h-0 flex flex-col overflow-hidden kn-chat-grid-bg"
    >
      <header className="kn-chat-header sticky top-0 z-20 flex w-full shrink-0 items-center justify-between gap-1 border-b border-[var(--kn-border-subtle)] px-2 pb-1 pt-[calc(var(--sat)+0.25rem)] sm:gap-2 sm:px-3.5">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="戻る"
            className="flex size-[44px] shrink-0 items-center justify-center rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] smooth-tap"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onOpenPartnerProfile}
            disabled={!onOpenPartnerProfile}
            aria-label={`${partnerName}のプロフィールを開く`}
            className={`flex min-h-[44px] items-center gap-1.5 sm:gap-2 flex-1 min-w-0 text-left ${onOpenPartnerProfile ? 'cursor-pointer hover:opacity-80' : ''}`}
          >
            {partnerAvatar}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] sm:text-[14px] font-bold text-[var(--kn-text-primary)] flex items-center flex-wrap gap-1 min-w-0">
                <span className="leading-[1.3] line-clamp-2 break-words [overflow-wrap:anywhere] [word-break:normal] min-w-0">{partnerName}</span>
                {circleBadge?.label && (
                  <span className={`max-w-full truncate px-2 py-0.5 kn-tag ${getCircleBadgeClass(circleBadge.tone)}`}>
                    {circleBadge.label}
                  </span>
                )}
                {isMuted && (
                  <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                    通知OFF
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[var(--kn-text-secondary)] leading-[1.35] line-clamp-1 break-words [overflow-wrap:anywhere] [word-break:normal]">{partnerSub}</div>
            </div>
          </button>
        </div>
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          {headerRight}
          <button
            type="button"
            aria-label="トーク内検索"
            aria-expanded={chatSearchOpen}
            onClick={() => {
              setChatSearchOpen((v) => !v);
              if (chatSearchOpen) setChatSearchQuery('');
            }}
            className={`size-[44px] rounded-full flex items-center justify-center smooth-tap ${
              chatSearchOpen
                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                : 'text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]'
            }`}
          >
            <AppIcon name="search" className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="トークメニュー"
            aria-expanded={drawerOpen}
            onClick={() => onOpenDrawer()}
            className="size-[44px] rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center smooth-tap"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="w-4 h-4">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </header>

      {chatSearchOpen && (
        <div className="px-3.5 py-2 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-2 shrink-0 anim-fade">
          <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchMatchIds.length > 0) {
                e.preventDefault();
                jumpSearchMatch(e.shiftKey ? 1 : -1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setChatSearchOpen(false);
                setChatSearchQuery('');
              }
            }}
            placeholder="トーク内のメッセージを検索..."
            className="flex-1 min-w-0 bg-transparent text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
          />
          {chatSearchQuery && (
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-num text-[11px] font-semibold text-[var(--kn-text-muted)] tabular-nums">
                {searchMatchIds.length > 0 ? `${activeSearchIdx + 1}/${searchMatchIds.length}` : '0件'}
              </span>
              {searchMatchIds.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="前の検索結果"
                    onClick={() => jumpSearchMatch(-1)}
                    className="w-6 h-6 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold flex items-center justify-center transition-colors smooth-tap"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="次の検索結果"
                    onClick={() => jumpSearchMatch(1)}
                    className="w-6 h-6 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold flex items-center justify-center transition-colors smooth-tap"
                  >
                    ↓
                  </button>
                </>
              )}
            </div>
          )}
          {chatSearchQuery ? (
            <button
              type="button"
              onClick={() => setChatSearchQuery('')}
              className="text-[11px] font-bold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 px-1.5 py-0.5 rounded-lg bg-[var(--kn-surface-subtle)] smooth-tap"
            >
              クリア
            </button>
          ) : null}
          <button
            type="button"
            aria-label="検索を閉じる"
            onClick={() => {
              setChatSearchOpen(false);
              setChatSearchQuery('');
            }}
            className="w-6 h-6 rounded-full text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
          >
            <AppIcon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {subBanner}

      {pinnedNoticeText && (
        <div className="mx-3 mt-1.5 px-3.5 py-2 rounded-[12px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-xs)] flex items-start gap-2 shrink-0">
          <button
            type="button"
            onClick={handleJumpToPinnedNotice}
            aria-label="お知らせのメッセージへ移動"
            className="flex items-start gap-2 flex-1 min-w-0 text-left smooth-tap"
          >
            <AppIcon name="bell" className="w-3.5 h-3.5 text-[var(--kn-text-primary)] shrink-0 mt-0.5" />
            <span className="text-[12px] font-semibold text-[var(--kn-text-primary)] leading-[1.35] break-words [overflow-wrap:anywhere] [word-break:normal] flex-1 min-w-0">{pinnedNoticeText}</span>
          </button>
          {canManagePinnedAnnouncement && (
            <button
              type="button"
              aria-label="お知らせ固定を解除"
              onClick={(e) => {
                e.stopPropagation();
                setPinnedAnnouncementMessage(null);
              }}
              className="text-[11px] font-bold text-[var(--kn-text-muted)] px-1 shrink-0"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {children}
    </div>
  );
}
