'use client';

import React from 'react';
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
      : profiles.slice(0, 1).map((p) => ({
          ...p,
          receivedLike: 'super' as const,
          receivedMessage: '空きコマが同じだったので気になりました！よかったらお話ししませんか？',
        }));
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
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[80dvh] sm:h-[700px]')}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="pt-2.5 pb-3 px-4 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-bold text-[#111111]">届いたつながりリクエスト</h3>
                <p className="text-[10.5px] text-[#71717A]">メッセージ付き優先リクエストを最上部に表示</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
              >
                ✕
              </button>
            </div>
          </div>
          <div ref={sheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-[#111111] flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px]">優先リクエスト</span>
                <span>メッセージ付き · 24時間優先表示</span>
              </div>
              {fallbackSuper.map((prof) => (
                <div
                  key={prof.id}
                  onClick={() => {
                    onClose();
                    onOpenProfile(prof);
                  }}
                  className="p-3.5 rounded-2xl bg-[#FAFAFA] border-2 border-[#111111] space-y-2.5 cursor-pointer"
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
                          <span className="text-[13px] font-bold text-[#111111] truncate">{prof.name}</span>
                          <span className="px-1.5 py-0.5 rounded-full bg-[#FEF9C3] border border-[#FDE047] text-[8.5px] font-bold text-[#854D0E] shrink-0">
                            {prof.superLikedAt ?? '24時間限定'}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-[#71717A] truncate">{formatMetaLine(prof)}</div>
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
                          className="px-2.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#52525B] text-[10.5px] font-bold smooth-tap"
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
                        className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap"
                      >
                        <StarConnectSvg filled className="w-3 h-3 text-[#FFFFFF]" />
                        <span>{prof.liked ? '承認済' : '承認する'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="px-3 py-2 rounded-2xl rounded-tl-sm bg-[#FFFFFF] border border-[#E4E4E7] text-[12px] text-[#111111] leading-relaxed">
                    「{prof.receivedMessage || 'はじめまして！'}」
                  </div>
                </div>
              ))}
            </div>

            {receivedNormal.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-[#71717A]">つながりリクエスト</div>
                {receivedNormal.map((prof) => (
                  <div
                    key={prof.id}
                    onClick={() => {
                      onClose();
                      onOpenProfile(prof);
                    }}
                    className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <KomaPhotoAvatar
                        photo={prof.photos.find((p) => Boolean(p?.customUrl)) ?? prof.photos[0]}
                        doodleIdx={prof.doodleIdx}
                        name={prof.name}
                        sizeClass="w-10 h-10"
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-[#111111] truncate">{prof.name}</div>
                        <div className="text-[10.5px] text-[#71717A] truncate">{formatMetaLine(prof)}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestLike(prof);
                      }}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 shrink-0 smooth-tap ${
                        prof.liked
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      <StarConnectSvg filled={prof.liked} className="w-3 h-3 text-[#111111]" />
                      <span>{prof.liked ? 'つながり済' : '承認する'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
