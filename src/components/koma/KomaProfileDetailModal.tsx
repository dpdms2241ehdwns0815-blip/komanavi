'use client';

import React, { useRef, useState } from 'react';
import { KONOMI_CARD_CATALOG } from '@/data/constants';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { StarConnectSvg } from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { ExpandableBioText } from '@/components/koma/ExpandableBioText';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { KomaProfile } from '@/types/komanavi';

const OFFICIAL_CARD_SET = new Set<string>(KONOMI_CARD_CATALOG);

interface KomaProfileDetailModalProps {
  profile: KomaProfile;
  myKonomiCards: string[];
  photoIndex: number;
  isMessagingApproved: boolean;
  playingVoiceProfId: string | null;
  commonCourses: string[];
  sharedOfficialCards: string[];
  metaLine: string;
  hasBlockCallback: boolean;
  onChangePhotoIndex: (nextIdx: number) => void;
  onToggleVoicePlay: (profId: string, url?: string) => void;
  onRequestLike: (prof: KomaProfile) => void;
  onRequestBlock: (prof: KomaProfile) => void;
  onOpenChat: (prof: KomaProfile) => void;
  onOpenMsgLike: (prof: KomaProfile) => void;
  onRequireVerifyToast: (msg: string) => void;
  onClose: () => void;
}

export function KomaProfileDetailModal({
  profile,
  myKonomiCards,
  photoIndex,
  isMessagingApproved,
  playingVoiceProfId,
  commonCourses,
  sharedOfficialCards,
  metaLine,
  hasBlockCallback,
  onChangePhotoIndex,
  onToggleVoicePlay,
  onRequestLike,
  onRequestBlock,
  onOpenChat,
  onOpenMsgLike,
  onRequireVerifyToast,
  onClose,
}: KomaProfileDetailModalProps) {
  const sheet = useExpandableSheet({ onClose });
  const [avatarLightboxMode, setAvatarLightboxMode] = useState<'avatar' | 'gallery' | null>(null);
  const detailPhotoTrackRef = useRef<HTMLDivElement | null>(null);
  const detailPhotoSwipeRef = useRef<{
    active: boolean;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    t0: number;
    swiped: boolean;
    pointerId: number | null;
    source: 'touch' | 'pointer' | null;
  }>({
    active: false,
    locked: false,
    sx: 0,
    sy: 0,
    dx: 0,
    t0: 0,
    swiped: false,
    pointerId: null,
    source: null,
  });
  const total = profile.photos.length;
  const idx = ((photoIndex % Math.max(1, total)) + Math.max(1, total)) % Math.max(1, total);
  const avatarPhoto = profile.photos.find((p) => Boolean(p?.customUrl)) ?? profile.photos[0];

  const snapDetailPhotoTrack = (targetIdx: number, animate = true) => {
    const track = detailPhotoTrackRef.current;
    if (!track || total <= 1) return;
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    track.style.transition = animate && !reduced ? 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    track.style.transform = `translate3d(${-targetIdx * (100 / total)}%, 0, 0)`;
  };

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-40')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[88dvh] sm:h-[780px]')}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="pt-2.5 pb-2.5 px-4 border-b border-[#E4E4E7] bg-[#FFFFFF] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  aria-label={`${profile.name}のプロフィール写真を見る`}
                  onClick={() => setAvatarLightboxMode('avatar')}
                  className="rounded-full shrink-0 cursor-pointer smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                >
                  <KomaPhotoAvatar
                    photo={avatarPhoto}
                    doodleIdx={profile.doodleIdx}
                    name={profile.name}
                    sizeClass="w-8 h-8"
                  />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="text-[13.5px] font-bold text-[#111111] truncate">{profile.name}</span>
                    {profile.isObOg && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold shrink-0">
                        OB/OG
                      </span>
                    )}
                    {profile.purposeBadge && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[9px] font-bold text-[#111111] whitespace-nowrap shrink-0">
                        {profile.purposeBadge}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-[#71717A] truncate">{metaLine}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {hasBlockCallback && (
                  <button
                    type="button"
                    onClick={() => onRequestBlock(profile)}
                    className="px-2 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10px] font-semibold text-[#71717A] hover:border-[#EF4444] hover:text-[#EF4444] whitespace-nowrap"
                  >
                    ブロック・通報
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] whitespace-nowrap shrink-0"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>

          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-4 space-y-4">
            <div
              data-no-chapter-swipe={total > 1 ? 'strict' : undefined}
              onTouchStart={(e) => {
                if (total <= 1 || e.touches.length !== 1) return;
                detailPhotoSwipeRef.current = {
                  active: true,
                  locked: false,
                  sx: e.touches[0].clientX,
                  sy: e.touches[0].clientY,
                  dx: 0,
                  t0: Date.now(),
                  swiped: false,
                  pointerId: null,
                  source: 'touch',
                };
              }}
              onTouchMove={(e) => {
                const st = detailPhotoSwipeRef.current;
                if (!st.active || st.source !== 'touch' || total <= 1 || e.touches.length !== 1) return;
                const rawDx = e.touches[0].clientX - st.sx;
                const rawDy = e.touches[0].clientY - st.sy;
                if (!st.locked) {
                  if (Math.abs(rawDx) < 8 && Math.abs(rawDy) < 8) return;
                  if (Math.abs(rawDx) > Math.abs(rawDy) * 1.15) {
                    st.locked = true;
                    st.swiped = true;
                    st.t0 = Date.now();
                    e.stopPropagation();
                  } else {
                    st.active = false;
                    return;
                  }
                }
                e.stopPropagation();
                const damped = (idx === 0 && rawDx > 0) || (idx === total - 1 && rawDx < 0) ? rawDx * 0.28 : rawDx;
                st.dx = damped;
                const track = detailPhotoTrackRef.current;
                if (track) {
                  const boxW = track.parentElement?.clientWidth || 340;
                  const pct = (damped / boxW) * (100 / total);
                  track.style.transition = 'none';
                  track.style.transform = `translate3d(${-idx * (100 / total) + pct}%, 0, 0)`;
                }
              }}
              onTouchEnd={() => {
                const st = detailPhotoSwipeRef.current;
                if (!st.active || st.source !== 'touch') return;
                const wasLocked = st.locked;
                const dx = st.dx;
                const velocity = Math.abs(dx) / Math.max(1, Date.now() - st.t0);
                st.active = false;
                st.locked = false;
                st.source = null;
                if (wasLocked && total > 1) {
                  const boxW = detailPhotoTrackRef.current?.parentElement?.clientWidth || 340;
                  const threshold = Math.max(40, boxW * 0.16);
                  const fastFlick = Math.abs(dx) >= 24 && velocity >= 0.34;
                  if ((dx < -threshold || (dx < 0 && fastFlick)) && idx < total - 1) {
                    snapDetailPhotoTrack(idx + 1, true);
                    onChangePhotoIndex(idx + 1);
                  } else if ((dx > threshold || (dx > 0 && fastFlick)) && idx > 0) {
                    snapDetailPhotoTrack(idx - 1, true);
                    onChangePhotoIndex(idx - 1);
                  } else {
                    snapDetailPhotoTrack(idx, true);
                  }
                  setTimeout(() => {
                    detailPhotoSwipeRef.current.swiped = false;
                  }, 70);
                } else {
                  detailPhotoSwipeRef.current.swiped = false;
                }
              }}
              onTouchCancel={() => {
                detailPhotoSwipeRef.current.active = false;
                detailPhotoSwipeRef.current.locked = false;
                detailPhotoSwipeRef.current.swiped = false;
                snapDetailPhotoTrack(idx, true);
              }}
              onPointerDown={(e) => {
                if (e.pointerType === 'touch' || e.button !== 0 || total <= 1) return;
                detailPhotoSwipeRef.current = {
                  active: true,
                  locked: false,
                  sx: e.clientX,
                  sy: e.clientY,
                  dx: 0,
                  t0: Date.now(),
                  swiped: false,
                  pointerId: e.pointerId,
                  source: 'pointer',
                };
              }}
              onPointerMove={(e) => {
                const st = detailPhotoSwipeRef.current;
                if (!st.active || st.source !== 'pointer' || st.pointerId !== e.pointerId || total <= 1) return;
                const rawDx = e.clientX - st.sx;
                const rawDy = e.clientY - st.sy;
                if (!st.locked) {
                  if (Math.abs(rawDx) < 8 && Math.abs(rawDy) < 8) return;
                  if (Math.abs(rawDx) > Math.abs(rawDy) * 1.15) {
                    st.locked = true;
                    st.swiped = true;
                    st.t0 = Date.now();
                    e.stopPropagation();
                  } else {
                    st.active = false;
                    return;
                  }
                }
                e.stopPropagation();
                const damped = (idx === 0 && rawDx > 0) || (idx === total - 1 && rawDx < 0) ? rawDx * 0.28 : rawDx;
                st.dx = damped;
                const track = detailPhotoTrackRef.current;
                if (track) {
                  const boxW = track.parentElement?.clientWidth || 340;
                  const pct = (damped / boxW) * (100 / total);
                  track.style.transition = 'none';
                  track.style.transform = `translate3d(${-idx * (100 / total) + pct}%, 0, 0)`;
                }
              }}
              onPointerUp={(e) => {
                const st = detailPhotoSwipeRef.current;
                if (!st.active || st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
                const wasLocked = st.locked;
                const dx = st.dx;
                const velocity = Math.abs(dx) / Math.max(1, Date.now() - st.t0);
                st.active = false;
                st.locked = false;
                st.pointerId = null;
                st.source = null;
                if (wasLocked && total > 1) {
                  const boxW = detailPhotoTrackRef.current?.parentElement?.clientWidth || 340;
                  const threshold = Math.max(40, boxW * 0.16);
                  const fastFlick = Math.abs(dx) >= 24 && velocity >= 0.34;
                  if ((dx < -threshold || (dx < 0 && fastFlick)) && idx < total - 1) {
                    snapDetailPhotoTrack(idx + 1, true);
                    onChangePhotoIndex(idx + 1);
                  } else if ((dx > threshold || (dx > 0 && fastFlick)) && idx > 0) {
                    snapDetailPhotoTrack(idx - 1, true);
                    onChangePhotoIndex(idx - 1);
                  } else {
                    snapDetailPhotoTrack(idx, true);
                  }
                  setTimeout(() => {
                    detailPhotoSwipeRef.current.swiped = false;
                  }, 70);
                } else {
                  detailPhotoSwipeRef.current.swiped = false;
                }
              }}
              onPointerCancel={() => {
                detailPhotoSwipeRef.current.active = false;
                detailPhotoSwipeRef.current.locked = false;
                detailPhotoSwipeRef.current.swiped = false;
                detailPhotoSwipeRef.current.pointerId = null;
                snapDetailPhotoTrack(idx, true);
              }}
              onClick={(e) => {
                if (detailPhotoSwipeRef.current.swiped) {
                  detailPhotoSwipeRef.current.swiped = false;
                  return;
                }
                if (total <= 1) {
                  setAvatarLightboxMode('gallery');
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = (e.clientX - rect.left) / rect.width;
                onChangePhotoIndex(relX < 0.45 ? (idx - 1 + total) % total : (idx + 1) % total);
              }}
              className="relative aspect-[4/5] w-full rounded-3xl overflow-hidden border border-[#E4E4E7] cursor-pointer select-none touch-pan-y"
            >
              <div
                ref={detailPhotoTrackRef}
                style={{
                  width: `${Math.max(1, total) * 100}%`,
                  transform: `translate3d(${-idx * (100 / Math.max(1, total))}%, 0, 0)`,
                  transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: total > 1 ? 'transform' : undefined,
                }}
                className="flex h-full"
              >
                {profile.photos.map((ph, i) => (
                  <div
                    key={i}
                    style={{ width: `${100 / Math.max(1, total)}%` }}
                    className="relative h-full shrink-0"
                  >
                    <EditorialPhoto scene={ph.scene} caption={ph.caption} customUrl={ph.customUrl} />
                  </div>
                ))}
              </div>
              <button
                type="button"
                aria-label="写真を拡大表示"
                onClick={(e) => {
                  e.stopPropagation();
                  setAvatarLightboxMode('gallery');
                }}
                className="absolute bottom-3 right-3 z-10 w-8 h-8 rounded-full bg-[#111111]/55 hover:bg-[#111111]/75 text-[#FFFFFF] flex items-center justify-center smooth-tap"
              >
                <AppIcon name="search" className="w-3.5 h-3.5" />
              </button>
              {total > 1 && (
                <>
                  <div className="absolute top-3 inset-x-3 flex gap-1.5 z-10 pointer-events-none">
                    {profile.photos.map((_, i) => (
                      <span
                        key={i}
                        className={`h-1 flex-1 rounded-full transition ${i === idx ? 'bg-[#111111]' : 'bg-[#FFFFFF]/75'}`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-label="前の写真"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangePhotoIndex((idx - 1 + total) % total);
                    }}
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#111111]/35 text-[#FFFFFF] flex items-center justify-center text-[13px] z-10"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="次の写真"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangePhotoIndex((idx + 1) % total);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#111111]/35 text-[#FFFFFF] flex items-center justify-center text-[13px] z-10"
                  >
                    ›
                  </button>
                </>
              )}
            </div>

            {commonCourses.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#71717A]">共通の履修授業</span>
                  <span className="font-num text-[10px] font-bold text-[#111111]">{commonCourses.length}科目</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {commonCourses.map((c) => (
                    <span key={c} className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] font-semibold text-[#111111]">
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="p-3.5 rounded-2xl bg-[#FAF9F6] border border-[#E4E4E7] space-y-1.5">
              <div className="text-[11px] font-bold text-[#71717A]">自己紹介</div>
              <ExpandableBioText
                text={profile.specs.bio}
                maxChars={150}
                className="text-[12.5px] text-[#111111] leading-relaxed whitespace-pre-wrap"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-[#71717A]">興味・趣味タグ</span>
                <span className="font-num text-[10px] font-bold text-[#111111]">共通 {sharedOfficialCards.length}枚</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {profile.konomiCards
                  .filter((c) => OFFICIAL_CARD_SET.has(c))
                  .map((card) => {
                    const isShared = myKonomiCards.includes(card);
                    return (
                      <span
                        key={card}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                          isShared
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
                        }`}
                      >
                        {isShared ? `★ ${card}` : card}
                      </span>
                    );
                  })}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4E4E7] overflow-hidden bg-[#FFFFFF]">
              <div className="px-3.5 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] text-[11px] font-bold text-[#71717A]">
                基本プロフィール
              </div>
              <div className="grid grid-cols-2 gap-[1px] bg-[#E4E4E7]">
                {[
                  ['目的', profile.purposeBadge ?? '友だち探し'],
                  ['身長', profile.specs.height],
                  ['出身地', profile.specs.birthplace],
                  ['血液型', profile.specs.bloodType],
                  ['MBTI', profile.specs.mbti],
                  ['お酒', profile.specs.alcohol],
                  ['タバコ', profile.specs.smoking],
                  ['休日', profile.specs.holiday],
                  ['連絡頻度', profile.specs.replyPace],
                  ['会うまでの希望', profile.specs.meetPref],
                ].map(([k, v]) => (
                  <div key={k} className="px-3 py-2 bg-[#FFFFFF]">
                    <div className="text-[9.5px] text-[#71717A]">{k}</div>
                    <div className="text-[11.5px] font-semibold text-[#111111] mt-0.5 truncate">{v}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {profile.qa.map((item, i) => (
                <div key={i} className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                  <div className="text-[10.5px] font-bold text-[#71717A]">Q{i + 1}. {item.q}</div>
                  <div className="text-[12.5px] text-[#111111] mt-1 leading-relaxed">{item.a}</div>
                </div>
              ))}
            </div>

            {profile.voiceIntroUrl && (
              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-[#111111]">ボイス自己紹介</div>
                  {profile.voiceIntroDurationSec && (
                    <div className="font-num text-[9.5px] text-[#71717A]">{profile.voiceIntroDurationSec}秒クリップ</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onToggleVoicePlay(profile.id, profile.voiceIntroUrl)}
                  className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold inline-flex items-center gap-1 smooth-tap"
                >
                  <AppIcon name={playingVoiceProfId === profile.id ? 'pause' : 'play'} className="w-3 h-3" />
                  <span>{playingVoiceProfId === profile.id ? '停止' : '再生する'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-3.5 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onRequestLike(profile)}
              className={`flex-1 py-3 px-3 rounded-2xl border text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap smooth-tap ${
                profile.liked
                  ? 'bg-[#FFFFFF] border-[#111111] text-[#111111]'
                  : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#111111]'
              }`}
            >
              <StarConnectSvg filled={profile.liked} className={`w-3.5 h-3.5 ${profile.liked ? 'text-[#111111]' : ''}`} />
              <span>{profile.liked ? 'リクエスト済' : 'つながり申請'}</span>
            </button>
            {profile.matched ? (
              <button
                type="button"
                onClick={() => {
                  if (!isMessagingApproved) {
                    onRequireVerifyToast('事務局による本人確認の承認完了後にメッセージを送信できます');
                    return;
                  }
                  onOpenChat(profile);
                }}
                className={`flex-1 py-3 px-3 rounded-2xl text-[12.5px] font-bold whitespace-nowrap inline-flex items-center justify-center gap-1 smooth-tap ${
                  isMessagingApproved
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                {!isMessagingApproved && <AppIcon name="lock" className="w-3.5 h-3.5" />}
                <span>{isMessagingApproved ? 'メッセージを送る' : '事務局承認待ち'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!isMessagingApproved) {
                    onRequireVerifyToast('事務局による本人確認の承認完了後にメッセージ付きリクエストを送信できます');
                    return;
                  }
                  onOpenMsgLike(profile);
                }}
                className={`flex-[1.35] py-3 px-3 rounded-2xl border text-[12px] font-bold whitespace-nowrap inline-flex items-center justify-center gap-1 smooth-tap ${
                  isMessagingApproved
                    ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                    : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                {!isMessagingApproved && <AppIcon name="lock" className="w-3.5 h-3.5" />}
                <span>{isMessagingApproved ? 'メッセージ付きリクエスト' : 'メッセージ付き申請'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
      <KomaAvatarLightbox
        open={avatarLightboxMode !== null}
        name={profile.name}
        subtitle={metaLine}
        customPhotoUrl={avatarLightboxMode === 'avatar' ? avatarPhoto?.customUrl : undefined}
        doodleIdx={avatarLightboxMode === 'avatar' && !avatarPhoto?.customUrl ? profile.doodleIdx : undefined}
        scene={
          avatarLightboxMode === 'avatar' && !avatarPhoto?.customUrl && typeof profile.doodleIdx !== 'number'
            ? avatarPhoto?.scene
            : undefined
        }
        caption={avatarLightboxMode === 'avatar' ? avatarPhoto?.caption : undefined}
        photos={avatarLightboxMode === 'gallery' ? profile.photos : undefined}
        photoIndex={idx}
        onChangePhotoIndex={onChangePhotoIndex}
        onClose={() => setAvatarLightboxMode(null)}
      />
    </ModalPortal>
  );
}
