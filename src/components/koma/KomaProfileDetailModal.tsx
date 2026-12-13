'use client';

import React, { useEffect, useRef, useState } from 'react';
import { fetchFollowSummaryRemote, type CampusFollowSummary } from '@/lib/campusFollowService';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { StarConnectSvg, getKomaAccountAvatarPhoto } from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { KomaProfile } from '@/types/komanavi';

interface KomaProfileDetailModalProps {
  profile: KomaProfile;
  myKonomiCards?: string[];
  photoIndex: number;
  isMessagingApproved: boolean;
  playingVoiceProfId: string | null;
  commonCourses: string[];
  sharedOfficialCards?: string[];
  metaLine: string;
  hasBlockCallback: boolean;
  isFollowing?: boolean;
  isGuest?: boolean;
  onToggleFollow?: () => void;
  requestCooldownMessage?: string | null;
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
  photoIndex,
  isMessagingApproved,
  playingVoiceProfId,
  commonCourses,
  metaLine,
  hasBlockCallback,
  isFollowing = false,
  isGuest = false,
  onToggleFollow,
  requestCooldownMessage,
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
  const [followSummary, setFollowSummary] = useState<CampusFollowSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchFollowSummaryRemote(profile.id, { isGuest }).then((summary) => {
      if (!cancelled) setFollowSummary(summary);
    });
    return () => {
      cancelled = true;
    };
  }, [profile.id, isGuest, isFollowing]);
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
  const avatarPhoto = getKomaAccountAvatarPhoto(profile);
  const hasUploadedPhotos = profile.photos.some(
    (p) => Boolean(p?.customUrl) && !p.customUrl?.startsWith('/assets/doodles/')
  );
  const firstCaption = profile.photos.find((p) => Boolean(p?.caption?.trim()))?.caption?.trim() ?? '';
  const isMeaningfulSpec = (val?: string) => {
    const t = (val ?? '').trim();
    return Boolean(t) && t !== '非公開' && t !== '未設定' && t !== '土日休み';
  };
  const formattedFocusAreas = (profile.specs.holiday ?? '')
    .split(/\s*\|\|\s*/)
    .map((s) => s.trim())
    .filter((s) => isMeaningfulSpec(s))
    .join('・');
  const campusProfileRows: Array<[string, string]> = [
    ['目的', profile.purposeBadge ?? '学内交流'],
    ...(isMeaningfulSpec(profile.specs.birthplace) ? [['出身地', profile.specs.birthplace] as [string, string]] : []),
    ...(formattedFocusAreas ? [['関心領域', formattedFocusAreas] as [string, string]] : []),
    ...(isMeaningfulSpec(profile.specs.replyPace) ? [['スタイル', profile.specs.replyPace] as [string, string]] : []),
    ...(isMeaningfulSpec(profile.specs.meetPref) ? [['交流スタンス', profile.specs.meetPref] as [string, string]] : []),
  ];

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
        <div onClick={onClose} className="absolute inset-0 bg-black/35 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[86dvh]')} !bg-[var(--kn-surface)]`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="pt-2.5 pb-2.5 px-4 bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2.5">
              {hasUploadedPhotos ? (
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-label={`${profile.name}のプロフィール写真を見る`}
                    onClick={() => setAvatarLightboxMode('avatar')}
                    className="rounded-full shrink-0 cursor-pointer smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-border-focus)]"
                  >
                    <KomaPhotoAvatar
                      photo={avatarPhoto}
                      doodleIdx={profile.doodleIdx}
                      name={profile.name}
                      sizeClass="w-9 h-9"
                    />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate">
                        {profile.name}
                      </span>
                      {profile.isObOg && (
                        <span className="px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shrink-0">
                          OB/OG
                        </span>
                      )}
                      {profile.purposeBadge && (
                        <span className="px-2.5 py-0.5 kn-tag bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] whitespace-nowrap shrink-0">
                          {profile.purposeBadge}
                        </span>
                      )}
                    </div>
                    <div className="text-[11.5px] text-[var(--kn-text-secondary)] truncate mt-0.5">{metaLine}</div>
                    {followSummary && (
                      <div className="text-[11px] font-num text-[var(--kn-text-muted)] mt-0.5">
                        {followSummary.followingCount} フォロー · {followSummary.followerCount} フォロワー
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <span className="text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight pl-0.5">
                  プロフィール
                </span>
              )}
              <div className="flex items-center gap-1.5 shrink-0">
                {onToggleFollow && (
                  <button
                    type="button"
                    onClick={onToggleFollow}
                    className={`px-3 py-1.5 kn-control text-[11.5px] font-bold shrink-0 transition-colors smooth-tap ${
                      isFollowing
                        ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                    }`}
                  >
                    {isFollowing ? 'フォロー中' : 'フォロー'}
                  </button>
                )}
                {hasBlockCallback && (
                  <button
                    type="button"
                    onClick={() => onRequestBlock(profile)}
                    className="px-3 h-8 kn-control bg-[var(--kn-surface)] hover:bg-[#FFEEEE] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)] whitespace-nowrap transition-colors smooth-tap"
                  >
                    通報
                  </button>
                )}
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pt-1 pb-5 space-y-3.5 bg-[var(--kn-surface)]">
            {hasUploadedPhotos ? (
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
                    if (Math.hypot(rawDx, rawDy) < 12) return;
                    if (Math.abs(rawDx) > Math.abs(rawDy) * 1.5) {
                      st.locked = true;
                      st.swiped = true;
                      st.sx = e.touches[0].clientX;
                      st.t0 = Date.now();
                      e.stopPropagation();
                    } else {
                      st.active = false;
                      return;
                    }
                  }
                  e.stopPropagation();
                  const dragDx = e.touches[0].clientX - st.sx;
                  const isEdge = (idx === 0 && dragDx > 0) || (idx === total - 1 && dragDx < 0);
                  const damped = isEdge
                    ? (dragDx < 0 ? -1 : 1) * Math.round(52 * (1 - Math.exp(-(Math.abs(dragDx) * 0.44) / 52)))
                    : dragDx;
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
                    if (Math.hypot(rawDx, rawDy) < 12) return;
                    if (Math.abs(rawDx) > Math.abs(rawDy) * 1.5) {
                      st.locked = true;
                      st.swiped = true;
                      st.sx = e.clientX;
                      st.t0 = Date.now();
                      e.stopPropagation();
                    } else {
                      st.active = false;
                      return;
                    }
                  }
                  e.stopPropagation();
                  const dragDx = e.clientX - st.sx;
                  const isEdge = (idx === 0 && dragDx > 0) || (idx === total - 1 && dragDx < 0);
                  const damped = isEdge
                    ? (dragDx < 0 ? -1 : 1) * Math.round(52 * (1 - Math.exp(-(Math.abs(dragDx) * 0.44) / 52)))
                    : dragDx;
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
                className="relative aspect-[4/5] w-full rounded-[24px] overflow-hidden bg-[var(--kn-surface)] cursor-pointer select-none touch-pan-y"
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
                  className="absolute bottom-3 right-3 z-10 w-8 h-8 rounded-full bg-black/60 hover:bg-black/75 text-white flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="search" className="w-3.5 h-3.5" />
                </button>
                {total > 1 && (
                  <div className="absolute top-3 inset-x-3.5 flex gap-1.5 z-10 pointer-events-none">
                    {profile.photos.map((_, i) => (
                      <span
                        key={i}
                        className={`h-1 flex-1 rounded-full transition-colors ${i === idx ? 'bg-white shadow-sm' : 'bg-white/45'}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* Apple iOS Contacts-Style Compact Identity Hero Island (when no real photo uploaded) */
              <div className="kn-section-card p-5 flex flex-col items-center text-center">
                <button
                  type="button"
                  aria-label={`${profile.name}のプロフィール写真を見る`}
                  onClick={() => setAvatarLightboxMode('avatar')}
                  className="rounded-full shrink-0 cursor-pointer smooth-tap ring-1 ring-black/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-border-focus)]"
                >
                  <KomaPhotoAvatar
                    photo={avatarPhoto}
                    doodleIdx={profile.doodleIdx}
                    name={profile.name}
                    sizeClass="w-20 h-20"
                  />
                </button>
                <div className="mt-3 flex items-center justify-center gap-1.5 flex-wrap">
                  <h3 className="text-[18px] font-bold text-[var(--kn-text-primary)] tracking-tight">
                    {profile.name}
                  </h3>
                  {profile.isObOg && (
                    <span className="px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                      OB/OG
                    </span>
                  )}
                </div>
                <p className="text-[12.5px] text-[var(--kn-text-secondary)] mt-0.5">{metaLine}</p>
                <div className="mt-3 flex items-center justify-center gap-1.5 flex-wrap">
                  {profile.purposeBadge && (
                    <span className="px-3 py-1 kn-tag bg-[var(--kn-surface-subtle)] text-[11.5px] text-[var(--kn-text-primary)]">
                      {profile.purposeBadge}
                    </span>
                  )}
                  {firstCaption && (
                    <span className="px-3 py-1 kn-tag bg-[var(--kn-surface-subtle)] text-[11.5px] text-[var(--kn-text-secondary)]">
                      {firstCaption}
                    </span>
                  )}
                </div>
              </div>
            )}

            {commonCourses.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">共通の履修授業</span>
                  <span className="font-num text-[11px] font-semibold text-[var(--kn-text-muted)]">{commonCourses.length}科目</span>
                </div>
                <div className="kn-section-card p-4">
                  <div className="flex flex-wrap gap-1.5">
                    {commonCourses.map((c) => (
                      <span key={c} className="px-3 py-1 kn-tag bg-[var(--kn-surface-subtle)] text-[12px] text-[var(--kn-text-primary)]">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {campusProfileRows.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                  基本プロフィール
                </div>
                <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                  {campusProfileRows.map(([k, v]) => (
                    <div key={k} className="px-4 py-3.5 flex items-baseline justify-between gap-4">
                      <span className="text-[13px] text-[var(--kn-text-secondary)] shrink-0">{k}</span>
                      <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] text-right min-w-0 break-words">
                        {v}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {profile.voiceIntroUrl && (
              <div className="kn-section-card p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-2xl bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[var(--kn-text-primary)] shrink-0">
                    <AppIcon name="mic" className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">ボイス自己紹介</div>
                    {profile.voiceIntroDurationSec && (
                      <div className="font-num text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                        {profile.voiceIntroDurationSec}秒クリップ
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleVoicePlay(profile.id, profile.voiceIntroUrl)}
                  className="px-3.5 h-8 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold inline-flex items-center gap-1.5 shrink-0 smooth-tap"
                >
                  <AppIcon name={playingVoiceProfId === profile.id ? 'pause' : 'play'} className="w-3 h-3" />
                  <span>{playingVoiceProfId === profile.id ? '停止' : '再生'}</span>
                </button>
              </div>
            )}
          </div>

          {FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (
            <div className="px-3.5 pt-2.5 safe-sheet-pb sm:pb-3.5 bg-[var(--kn-surface)] flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onRequestLike(profile)}
                className={`flex-1 min-w-0 h-12 px-3 rounded-[16px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors smooth-tap ${
                  requestCooldownMessage
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-muted)] opacity-70'
                    : profile.liked
                      ? 'bg-[var(--kn-surface)] ring-1 ring-inset ring-[var(--kn-text-primary)] text-[var(--kn-text-primary)]'
                      : 'bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                }`}
              >
                <StarConnectSvg filled={profile.liked} className={`w-3.5 h-3.5 shrink-0 ${profile.liked ? 'text-[var(--kn-text-primary)]' : ''}`} />
                <span className="truncate">{requestCooldownMessage ? '申請制限中' : profile.liked ? 'リクエスト済' : 'つながり申請'}</span>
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
                  className={`flex-1 min-w-0 h-12 px-3 rounded-[16px] text-[13px] font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                    isMessagingApproved
                      ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-muted)]'
                  }`}
                >
                  {!isMessagingApproved && <AppIcon name="lock" className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{isMessagingApproved ? 'メッセージを送る' : '事務局承認待ち'}</span>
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
                  className={`flex-[1.25] min-w-0 h-12 px-3 rounded-[16px] text-[13px] font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                    isMessagingApproved
                      ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-muted)]'
                  }`}
                >
                  {!isMessagingApproved && <AppIcon name="lock" className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{isMessagingApproved ? 'メッセージ付き申請' : '事務局承認待ち'}</span>
                </button>
              )}
            </div>
          )}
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
