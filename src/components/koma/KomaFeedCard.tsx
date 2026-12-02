'use client';

import React from 'react';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { FootprintSvg, HeartSvg, KomaCardPhotoOverlay, formatKomaProfileMetaLine } from '@/components/koma/komaShared';
import type { KomaProfile, UniversityName } from '@/types/komanavi';

interface KomaFeedCardProps {
  prof: KomaProfile;
  uni: UniversityName;
  photoIdx: number;
  sharedCards: string[];
  freeMatches: string[];
  isMessagingApproved: boolean;
  onOpenProfile: () => void;
  onCardPhotoTap: (e: React.MouseEvent<HTMLDivElement>) => void;
  onSkip: () => void;
  onLike: () => void;
  onOpenMsgLike: () => void;
}

export function KomaFeedCard({
  prof,
  uni,
  photoIdx,
  sharedCards,
  freeMatches,
  isMessagingApproved,
  onOpenProfile,
  onCardPhotoTap,
  onSkip,
  onLike,
  onOpenMsgLike,
}: KomaFeedCardProps) {
  const activePhoto = prof.photos[photoIdx] ?? prof.photos[0];

  return (
    <article className="rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] overflow-hidden anim-fade">
      <div onClick={onOpenProfile} className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
        <div className="flex items-center gap-2.5 min-w-0">
          <KomaPhotoAvatar photo={prof.photos[0]} sizeClass="w-8 h-8" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[13.5px] font-bold text-[#111111] truncate">{prof.name}</span>
              {prof.isObOg && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[8.5px] font-bold shrink-0">
                  🎓 OB/OG
                </span>
              )}
              {prof.matched && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#FFE4E6] border border-[#FECDD3] text-[#9F1239] text-[8.5px] font-bold shrink-0">
                  ♥ マッチ中
                </span>
              )}
              {prof.footprintAt && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF9C3] border border-[#FDE047] font-num text-[9.5px] font-bold text-[#854D0E] shrink-0 komanavi-pastel-yellow">
                  <FootprintSvg className="w-3 h-3 text-[#A16207]" />
                  <span>足あと {prof.footprintAt}</span>
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-[#71717A] truncate mt-0.5">
              {formatKomaProfileMetaLine(prof, uni)}
            </div>
          </div>
        </div>
        <div className="flex items-start gap-1.5 shrink-0">
          <div className="flex flex-col items-end gap-1">
            {sharedCards.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] font-num text-[9.5px] font-bold">
                共通好み {sharedCards.length}個
              </span>
            )}
            {freeMatches.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] font-num text-[9.5px] font-semibold text-[#111111]">
                空き合致: {freeMatches[0]}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="スキップ"
            onClick={(e) => {
              e.stopPropagation();
              onSkip();
            }}
            className="w-6 h-6 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[#71717A] text-[10px] hover:border-[#111111] shrink-0 smooth-tap"
          >
            ✕
          </button>
        </div>
      </div>

      <div onClick={onCardPhotoTap} className="relative aspect-[4/5] w-full bg-[#F4F4F5] cursor-pointer overflow-hidden">
        <EditorialPhoto scene={activePhoto.scene} caption="" customUrl={activePhoto.customUrl} />
        <span
          aria-label={prof.gender === '女性' ? '女性' : '男性'}
          className={`absolute top-6 left-3 z-10 w-3.5 h-3.5 rounded-full border-[1.5px] border-white/95 shadow-sm pointer-events-none ${
            prof.gender === '女性' ? 'bg-[#F9A8D4]' : 'bg-[#93C5FD]'
          }`}
        />
        {prof.photos.length > 1 && (
          <div className="absolute top-3 inset-x-3 flex items-center gap-1.5 pointer-events-none z-10">
            {prof.photos.map((_, idx) => (
              <div
                key={idx}
                className={`h-1 flex-1 rounded-full transition-all ${idx === photoIdx ? 'bg-[#111111]' : 'bg-[#FFFFFF]/75'}`}
              />
            ))}
          </div>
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
          <div className="relative px-3 py-2 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] text-[11px] text-[#9F1239]">
            <div className="font-bold flex items-center gap-1">
              <HeartSvg filled className="w-3 h-3 text-[#F43F5E]" />
              <span>相手からいいねが届いています！</span>
            </div>
            {prof.receivedMessage && (
              <p className="mt-0.5 text-[11px] text-[#881337] leading-snug">「{prof.receivedMessage}」</p>
            )}
          </div>
        )}

        <p onClick={onOpenProfile} className="text-[12px] text-[#111111]/90 leading-relaxed line-clamp-2 cursor-pointer">
          {prof.specs.bio}
        </p>

        {sharedCards.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {sharedCards.map((card) => (
              <span
                key={card}
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-[#111111] border-[#111111] text-[#FFFFFF]"
              >
                ★ {card}
              </span>
            ))}
          </div>
        )}

        {prof.likeMessage && (
          <div className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#111111]">
            送信済みメッセージ: 「{prof.likeMessage}」
          </div>
        )}

        <div className="pt-1 flex items-center gap-1.5">
          <button
            onClick={onLike}
            aria-label="いいね"
            className={`w-10 h-9 rounded-full border flex items-center justify-center smooth-tap shrink-0 ${
              prof.liked ? 'bg-[#FFFFFF] border-[#111111] text-[#EF4444]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            <span className="text-[14px]">♥</span>
          </button>
          <button
            onClick={onOpenMsgLike}
            className={`flex-1 py-2 rounded-full text-[11px] font-bold smooth-tap ${
              isMessagingApproved
                ? 'bg-[#111111] text-[#FFFFFF]'
                : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            {isMessagingApproved ? 'メッセージ付きいいね' : '🔒 メッセージ付きいいね'}
          </button>
          <button
            onClick={onOpenProfile}
            className="px-3 py-2 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] shrink-0 smooth-tap"
          >
            詳細
          </button>
        </div>
      </div>
    </article>
  );
}
