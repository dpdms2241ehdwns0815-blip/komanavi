'use client';

import type { OverlayValues } from '@/components/koma/KomaTomoProfileOverlay';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { dispatchKomaMyProfileOpen } from '@/lib/komaRailBridge';
import { supabase } from '@/lib/supabase';

interface KomaTomoFilterOverlayProps {
  values: OverlayValues;
}

export function KomaTomoFilterOverlay({ values }: KomaTomoFilterOverlayProps) {
  const {
    KOMA_DISCOVERY_FILTERS,
    blockedSet,
    closeMenuDrawerOnly,
    formatProfileMetaLine,
    getMatchedFreeSlots,
    incomingRequests,
    komaTourActive,
    komaUnreadNotifCount,
    menuOriginTabRef,
    menuPage,
    navigateFromMenu,
    openProfileSettings,
    openProfileSheet,
    props,
    quickDrawerDragRef,
    quickDrawerDragX,
    quickDrawerDragging,
    quickDrawerMounted,
    quickDrawerVisible,
    seenRequestIds,
    setActiveKthId,
    setInboxOpen,
    setInboxTab,
    setKomaNotifOpen,
    setKomaTourActive,
    setKomaTourCloseModalsSeq,
    setKomaTourCompletedIds,
    setKomaTourStepIdx,
    setMenuPage,
    setMyEditOpen,
    setOpenComposerSeq,
    setOpenCreateGroupSeq,
    setOpenLinkedGroupId,
    setOpenMyIgProfileSeq,
    setQuickActionOpen,
    setQuickDrawerDragX,
    setQuickDrawerDragging,
    setSavedSignal,
    setSheetProfileId,
    setTabMode,
    switchKomaMainView,
    tabMode,
    visibleProfiles,
  } = values;
  return (
    <>
      {quickDrawerMounted && (
        <ModalPortal>
          <div className={`absolute inset-0 lg:left-[82px] xl:left-[238px] z-[55] flex justify-end p-0 ${quickDrawerVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}>
            <div
              onClick={() => setQuickActionOpen(false)}
              data-open={quickDrawerVisible ? 'true' : 'false'}
              style={
                quickDrawerDragging
                  ? {
                      transition: 'none',
                      opacity: Math.max(0, 1 - quickDrawerDragX / 320),
                    }
                  : undefined
              }
              className="kn-koma-menu-backdrop absolute inset-0"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="コマ友メニュー"
              data-open={quickDrawerVisible ? 'true' : 'false'}
              style={
                quickDrawerDragging
                  ? {
                      transition: 'none',
                      transform: `translate3d(${quickDrawerDragX}px, 0, 0)`,
                    }
                  : undefined
              }
              onTouchStart={(e) => {
                if (e.touches.length !== 1) return;
                const t = e.touches[0];
                quickDrawerDragRef.current = { x: t.clientX, y: t.clientY, t: Date.now(), locked: null };
              }}
              onTouchMove={(e) => {
                const drag = quickDrawerDragRef.current;
                if (!drag || e.touches.length !== 1) return;
                const t = e.touches[0];
                const dx = t.clientX - drag.x;
                const dy = t.clientY - drag.y;
                if (!drag.locked) {
                  if (dx > 8 && dx > Math.abs(dy) * 1.15) {
                    drag.locked = 'x';
                    setQuickDrawerDragging(true);
                  } else if (Math.abs(dy) > 10) {
                    drag.locked = 'y';
                    return;
                  } else {
                    return;
                  }
                }
                if (drag.locked === 'x') {
                  setQuickDrawerDragX(Math.max(0, dx));
                }
              }}
              onTouchEnd={() => {
                const drag = quickDrawerDragRef.current;
                quickDrawerDragRef.current = null;
                if (!drag || drag.locked !== 'x') return;
                const elapsed = Math.max(1, Date.now() - drag.t);
                const velocity = quickDrawerDragX / elapsed;
                setQuickDrawerDragging(false);
                if (quickDrawerDragX > 78 || (quickDrawerDragX > 28 && velocity > 0.35)) {
                  setQuickActionOpen(false);
                } else {
                  setQuickDrawerDragX(0);
                }
              }}
              onTouchCancel={() => {
                quickDrawerDragRef.current = null;
                setQuickDrawerDragging(false);
                setQuickDrawerDragX(0);
              }}
              className="kn-koma-menu relative overflow-y-auto touch-pan-y space-y-3"
            >
              <div className="flex items-center justify-between gap-2 px-1 pb-1">
                <div className="min-w-0">
                  <h3 className="kn-title">コマ友</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickActionOpen(false)}
                  aria-label="閉じる"
                  className="w-9 h-9 rounded-full bg-[#F2F4F6] hover:bg-[#E5E8EB] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              {menuPage ? (
                <div className="space-y-2">
                  <button type="button" className="min-h-[44px] px-1 text-sm font-bold kn-press" onClick={() => setMenuPage(null)}>
                    ← {menuPage === 'mates' ? 'コマメイト' : 'ブロック一覧'}
                  </button>
                  {menuPage === 'blocked' ? (
                    blockedSet.size ? (
                      <div className="space-y-2">
                        {Array.from(blockedSet).map((id) => (
                          <div key={id} className="kn-section-card p-3 flex items-center justify-between gap-2 min-w-0">
                            <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                              {props.profiles.find((p) => p.id === id)?.name ?? 'ブロック中のユーザー'}
                            </span>
                            {props.onUnblockProfile && (
                              <button
                                type="button"
                                onClick={() => void props.onUnblockProfile?.(id)}
                                className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
                              >
                                解除
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="kn-section-card py-8 text-center text-[13px] text-[var(--kn-text-secondary)]">ブロック中のユーザーはいません</div>
                    )
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        {KOMA_DISCOVERY_FILTERS.map((f: { id: string; label: string }) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setTabMode(f.id)}
                            className={`px-3 py-1.5 kn-control text-[12px] font-bold shrink-0 whitespace-nowrap transition-colors smooth-tap ${
                              tabMode === f.id
                                ? 'bg-[#191F28] text-[#FFFFFF]'
                                : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      {visibleProfiles.length ? visibleProfiles.map((p) => (
                        <button type="button" key={p.id} className="w-full text-left kn-section-card p-3.5 hover:bg-[#F9FAFB] transition-colors kn-press [overflow-wrap:anywhere]"
                          onClick={() => { closeMenuDrawerOnly(); openProfileSheet(p); }}>
                          <strong>{p.name}</strong>
                          <span className="ml-2 text-xs text-[var(--kn-text-secondary)]">{formatProfileMetaLine(p)}</span>
                          {getMatchedFreeSlots(p).length > 0 && (
                            <span className="ml-2 text-xs">{getMatchedFreeSlots(p).join(' · ')}</span>
                          )}
                        </button>
                      )) : <div className="kn-section-card py-6 text-center text-sm text-[var(--kn-text-secondary)]">条件に合う学生はまだいません</div>}
                    </div>
                  )}
                </div>
              ) : (
              <div className="kn-tablet-menu-stagger space-y-4 pb-4">
                {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && (
                  <button
                    type="button"
                    onClick={() => {
                      navigateFromMenu();
                      setInboxOpen(false);
                      setActiveKthId(null);
                      switchKomaMainView('feed');
                      setOpenComposerSeq((s) => s + 1);
                    }}
                    className="kn-tablet-card-hover kn-tablet-aurora-sheen w-full px-4 py-3.5 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-left flex items-center justify-between shadow-[0_8px_22px_rgba(49,130,246,0.28)] kn-press smooth-tap"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AppIcon name="camera" className="w-5 h-5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[14px] font-bold truncate">キャンパスフィードに投稿</div>
                        <div className="text-[11px] opacity-85 truncate">写真やキャンパスの近況をシェア</div>
                      </div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 opacity-85 shrink-0" />
                  </button>
                )}

                <section aria-label="作成・コミュニケーション" className="space-y-1.5">
                  <div className="px-1.5 text-[11px] font-bold text-[var(--kn-text-muted)]">コミュニティ</div>
                  <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        if (!komaTourActive && !(supabase && props.userId) && !IS_DEMO_SEED_ENABLED) {
                          closeMenuDrawerOnly();
                          props.onToast?.('在学生ログイン後にグループを作成できます');
                          return;
                        }
                        navigateFromMenu();
                        setInboxOpen(false);
                        setActiveKthId(null);
                        switchKomaMainView('groups');
                        setOpenCreateGroupSeq((s) => s + 1);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="users" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">募集・グループチャットを作成</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (menuOriginTabRef.current === 'talk') {
                          closeMenuDrawerOnly();
                          setActiveKthId(null);
                          setInboxTab('requests');
                          setInboxOpen(true);
                          return;
                        }
                        navigateFromMenu();
                        setActiveKthId(null);
                        setInboxTab('requests');
                        setInboxOpen(true);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="mail" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">トークリクエスト</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {incomingRequests.some((r) => !seenRequestIds.includes(r.id)) && (
                          <span className="w-2 h-2 rounded-full bg-[#F04452]" />
                        )}
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMenuPage('mates')}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="sparkles" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">コマメイト</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeMenuDrawerOnly();
                        setKomaNotifOpen(true);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="bell" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">通知ボックス</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {komaUnreadNotifCount > 0 && <span className="w-2 h-2 rounded-full bg-[#F04452]" />}
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                      </span>
                    </button>
                  </div>
                </section>

                <section aria-label="プロフィール・管理" className="space-y-1.5">
                  <div className="px-1.5 text-[11px] font-bold text-[var(--kn-text-muted)]">アカウント・管理</div>
                  <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        if (menuOriginTabRef.current === 'my') {
                          closeMenuDrawerOnly();
                          return;
                        }
                        navigateFromMenu();
                        setInboxOpen(false);
                        setActiveKthId(null);
                        if (FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) {
                          setOpenMyIgProfileSeq((s) => s + 1);
                        } else {
                          openProfileSettings();
                        }
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="user" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate"><span>マイプロフィール</span></span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeMenuDrawerOnly();
                        openProfileSettings();
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="edit" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">プロフィール設定</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && (
                      <button
                        type="button"
                        onClick={() => {
                          navigateFromMenu();
                          setInboxOpen(false);
                          setActiveKthId(null);
                          switchKomaMainView('feed');
                          setSavedSignal((n) => n + 1);
                        }}
                        className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <AppIcon name="bookmark" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                          <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">保存済みの投稿</span>
                        </span>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMenuPage('blocked')}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="shield" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">ブロック一覧</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateFromMenu();
                        dispatchKomaMyProfileOpen(false);
                        setKomaTourCloseModalsSeq((s: number) => s + 1);
                        setInboxOpen(false);
                        setKomaNotifOpen(false);
                        setActiveKthId(null);
                        setSheetProfileId(null);
                        setOpenLinkedGroupId(null);
                        setMyEditOpen(false);
                        setKomaTourStepIdx(0);
                        setKomaTourCompletedIds([]);
                        switchKomaMainView('groups');
                        setKomaTourActive(true);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="book" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">コマ友 機能ガイド</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                  </div>
                </section>
              </div>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
