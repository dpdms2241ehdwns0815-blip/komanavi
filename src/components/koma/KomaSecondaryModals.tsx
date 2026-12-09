'use client';

import React from 'react';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { StarConnectSvg } from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { KomaProfile } from '@/types/komanavi';

interface KomaReceivedLikesModalProps {
  profiles: KomaProfile[];
  formatMetaLine: (prof: KomaProfile) => string;
  onOpenProfile: (prof: KomaProfile) => void;
  onRequestLike: (prof: KomaProfile) => void;
  onDeclineLike?: (prof: KomaProfile) => void;
  onClose: () => void;
}

export function KomaReceivedLikesModal({
  profiles,
  formatMetaLine,
  onOpenProfile,
  onRequestLike,
  onDeclineLike,
  onClose,
}: KomaReceivedLikesModalProps) {
  const sheet = useExpandableSheet({ onClose });
  const receivedSuper = profiles.filter(
    (p) => p.receivedLike === 'super' || (p.receivedMessage && p.receivedMessage.trim().length > 0)
  );
  const fallbackSuper =
    receivedSuper.length > 0
      ? receivedSuper
      : IS_DEMO_SEED_ENABLED
        ? profiles.slice(0, 1).map((p) => ({
            ...p,
            receivedLike: 'super' as const,
            receivedMessage: '空きコマが同じだったので気になりました！よかったらお話ししませんか？',
          }))
        : [];
  const receivedNormal = profiles
    .filter((p) => p.receivedLike === 'normal')
    .slice(0, 4);

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-50')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[80dvh] sm:h-[700px]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="pt-2.5 pb-2.5 px-4 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[15.5px] font-bold text-[var(--kn-text-primary)] tracking-tight">届いたつながりリクエスト</h3>
                <p className="text-[11px] text-[var(--kn-text-secondary)]">メッセージ付き優先リクエストを最上部に表示</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[12px] flex items-center justify-center smooth-tap"
              >
                ✕
              </button>
            </div>
          </div>
          <div ref={sheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar px-3.5 pt-1 pb-5 space-y-4 bg-[var(--kn-bg)]">
            <div className="space-y-2">
              <div className="px-1 text-[12px] font-semibold text-[var(--kn-text-secondary)] flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[10px] font-bold">優先</span>
                <span>メッセージ付きリクエスト</span>
              </div>
              {fallbackSuper.length === 0 ? (
                <div className="kn-section-card p-6 text-center text-[12px] text-[var(--kn-text-secondary)]">
                  メッセージ付きの優先リクエストはまだ届いていません
                </div>
              ) : (
                fallbackSuper.map((prof) => (
                <div
                  key={prof.id}
                  onClick={() => {
                    onClose();
                    onOpenProfile(prof);
                  }}
                  className="kn-section-card p-4 space-y-3 cursor-pointer hover:bg-[#FAFAFA] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <KomaPhotoAvatar
                        photo={prof.photos.find((p) => Boolean(p?.customUrl)) ?? prof.photos[0]}
                        doodleIdx={prof.doodleIdx}
                        name={prof.name}
                        sizeClass="w-11 h-11"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13.5px] font-bold text-[var(--kn-text-primary)] truncate">{prof.name}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#FEF9C3] text-[10px] font-bold text-[#854D0E] shrink-0">
                            {prof.superLikedAt ?? '24時間限定'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">{formatMetaLine(prof)}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!prof.liked && onDeclineLike && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeclineLike(prof);
                          }}
                          className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[11px] font-bold smooth-tap"
                        >
                          辞退
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestLike(prof);
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap"
                      >
                        <StarConnectSvg filled className="w-3 h-3 text-[#FFFFFF]" />
                        <span>{prof.liked ? '承認済' : '承認する'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] text-[12.5px] text-[var(--kn-text-primary)] leading-relaxed">
                    {prof.receivedMessage || 'はじめまして！'}
                  </div>
                </div>
              ))
              )}
            </div>

            {receivedNormal.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[12px] font-semibold text-[var(--kn-text-secondary)]">つながりリクエスト</div>
                <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                  {receivedNormal.map((prof) => (
                    <div
                      key={prof.id}
                      onClick={() => {
                        onClose();
                        onOpenProfile(prof);
                      }}
                      className="p-3.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-[var(--kn-surface-subtle)] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <KomaPhotoAvatar
                          photo={prof.photos.find((p) => Boolean(p?.customUrl)) ?? prof.photos[0]}
                          doodleIdx={prof.doodleIdx}
                          name={prof.name}
                          sizeClass="w-10 h-10"
                        />
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-bold text-[var(--kn-text-primary)] truncate">{prof.name}</div>
                          <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">{formatMetaLine(prof)}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestLike(prof);
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap ${
                          prof.liked
                            ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                            : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                        }`}
                      >
                        <StarConnectSvg filled={prof.liked} className={`w-3 h-3 ${prof.liked ? 'text-white' : 'text-[#111111]'}`} />
                        <span>{prof.liked ? 'つながり済' : '承認する'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
