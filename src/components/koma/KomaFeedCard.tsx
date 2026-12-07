'use client';

import React from 'react';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { StarConnectSvg, KomaCardPhotoOverlay, formatKomaProfileMetaLine } from '@/components/koma/komaShared';
import type { KomaProfile, UniversityName } from '@/types/komanavi';

interface KomaFeedCardProps {
  prof: KomaProfile;
  uni: UniversityName;
  photoIdx?: number;
  sharedCards: string[];
  freeMatches: string[];
  isMessagingApproved: boolean;
  onOpenProfile: () => void;
  onSkip: () => void;
  onLike: () => void;
  onOpenMsgLike: () => void;
}

export function KomaFeedCard({
  prof,
  uni,
  sharedCards,
  freeMatches,
  isMessagingApproved,
  onOpenProfile,
  onSkip,
  onLike,
  onOpenMsgLike,
}: KomaFeedCardProps) {
  const activePhoto = prof.photos[0];

  return (
    <article className="rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] overflow-hidden anim-fade">
      <div onClick={onOpenProfile} className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
        <div className="flex items-center gap-2.5 min-w-0">
          <KomaPhotoAvatar
            photo={prof.photos.find((p) => Boolean(p?.customUrl)) ?? prof.photos[0]}
            doodleIdx={prof.doodleIdx}
            name={prof.name}
            sizeClass="w-8 h-8"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-bold text-ink-primary truncate">{prof.name}</span>
              {prof.isObOg && (
                <span className="px-2 py-0.5 rounded-full bg-brand text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-0.5">
                  <AppIcon name="gradCap" className="w-3 h-3" />
                  <span>OB/OG</span>
                </span>
              )}
              {prof.matched && (
                <span className="px-2 py-0.5 rounded-full bg-brand-soft text-brand-ink text-[11px] font-semibold shrink-0">
                  つながり中
                </span>
              )}
            </div>
            <div className="text-[11px] text-ink-secondary truncate mt-0.5">
              {formatKomaProfileMetaLine(prof, uni)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {(freeMatches.length > 0 || sharedCards.length > 0) && (
            <span className="px-2.5 py-0.5 rounded-full bg-brand-soft text-brand-ink font-num text-[11px] font-semibold">
              {freeMatches.length > 0 ? `空き ${freeMatches[0]}` : `共通 ${sharedCards.length}`}
            </span>
          )}
          <button
            type="button"
            aria-label="スキップ"
            onClick={(e) => {
              e.stopPropagation();
              onSkip();
            }}
            className="w-7 h-7 rounded-full bg-surface-subtle border border-line-subtle text-ink-secondary hover:text-ink-primary flex items-center justify-center shrink-0 smooth-tap"
          >
            <AppIcon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Basic profile card: tap opens detailed profile; left/right photo swiping is only in KomaProfileDetailModal */}
      <div
        onClick={onOpenProfile}
        className="relative aspect-[4/5] w-full bg-[#F4F4F5] cursor-pointer overflow-hidden select-none touch-pan-y"
      >
        <EditorialPhoto scene={activePhoto.scene} caption="" customUrl={activePhoto.customUrl} />
        {prof.photos.length > 1 && (
          <span className="absolute top-3.5 right-3.5 z-10 px-2 py-0.5 rounded-full bg-black/45 text-white font-num text-[9.5px] font-semibold pointer-events-none">
            1/{prof.photos.length}
          </span>
        )}
        <KomaCardPhotoOverlay
          name={prof.name}
          ageLabel={prof.specs.age || `${18 + (prof.yearNum ?? 2)}歳`}
          faculty={prof.faculty}
          showFaculty={prof.showFaculty !== false}
        />
      </div>

      <div className="p-3.5 space-y-2.5">
        {prof.receivedLike && (
          <div className="relative px-3 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] text-[#111111]">
            <div className="font-bold flex items-center gap-1">
              <StarConnectSvg filled className="w-3 h-3 text-[#111111]" />
              <span>相手からつながりリクエストが届いています</span>
            </div>
            {prof.receivedMessage && (
              <p className="mt-1 text-[11px] text-[#52525B] leading-snug">「{prof.receivedMessage}」</p>
            )}
          </div>
        )}

        <div onClick={onOpenProfile} className="cursor-pointer space-y-2">
          <p className="text-[12.5px] text-[#111111] leading-[1.6] line-clamp-2">{prof.specs.bio}</p>
          <div className="flex flex-wrap gap-1">
            {prof.purposeBadge && (
              <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold">
                {prof.purposeBadge}
              </span>
            )}
            {prof.konomiCards.slice(0, 4).map((card) => {
              const isShared = sharedCards.includes(card);
              return (
                <span
                  key={card}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    isShared
                      ? 'bg-[#FEF9C3] border-[#FDE047] text-[#854D0E] komanavi-pastel-yellow'
                      : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                  }`}
                >
                  {isShared ? `✓ ${card}` : card}
                </span>
              );
            })}
          </div>
        </div>

        <div className="pt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={onLike}
            className={`flex-1 py-2.5 rounded-2xl font-bold text-[12px] inline-flex items-center justify-center gap-1.5 transition smooth-tap ${
              prof.liked
                ? 'bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46]'
                : 'bg-[#111111] text-[#FFFFFF]'
            }`}
          >
            <StarConnectSvg filled={prof.liked} className={`w-3.5 h-3.5 ${prof.liked ? 'text-[#059669]' : 'text-[#FFFFFF]'}`} />
            <span>{prof.matched ? 'つながり成立' : prof.liked ? 'リクエスト済' : prof.receivedLike ? 'リクエスト承認' : 'つながり申請'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenMsgLike}
            className="px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[11.5px] font-bold text-[#111111] inline-flex items-center gap-1 shrink-0 smooth-tap"
          >
            {!isMessagingApproved && <AppIcon name="lock" className="w-3 h-3" />}
            <span>メッセージ付き</span>
          </button>
        </div>
      </div>
    </article>
  );
}
