'use client';

import type { KomaTomoChapter } from '@/components/KomaTomoChapter';
import type { ComponentProps, Dispatch, SetStateAction } from 'react';
import type { AppNotificationItem, KomaPhotoItem, KomaProfile, KomaSpecs, KomaThread } from '@/types/komanavi';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import type { KomaIncomingTalkRequest } from '@/components/koma/KomaInboxModal';
import { AppIcon } from '@/components/AppIcon';
import {
  DEFAULT_CAMPUS_FOCUS_AREAS,
  FOCUS_AREA_DELIMITER,
  UNIVERSITY_LIFE_STYLES,
  parseFocusAreaList,
} from '@/components/koma/KomaOnboardingWizard';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { AppHeader } from '@/components/ui/AppHeader';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { KOMA_PURPOSE_BADGES, PREFECTURES_47 } from '@/data/constants';
import { KomaAgeWheelPicker } from '@/components/koma/KomaAgeWheelPicker';
import { ModalPortal } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { VOICE_INTRO_LIMIT_SECONDS } from '@/lib/media/voiceIntroRecorder';
import { useSystemBarOverride } from '@/lib/systemBarTheme';

type KomaTomoChapterProps = ComponentProps<typeof KomaTomoChapter>;
export type OverlayValues = {
  props: KomaTomoChapterProps;
  draftPhotos: KomaPhotoItem[];
  setDraftPhotos: Dispatch<SetStateAction<KomaPhotoItem[]>>;
  draftSpecs: KomaSpecs;
  setDraftSpecs: Dispatch<SetStateAction<KomaSpecs>>;
  draftShowFaculty: boolean;
  setDraftShowFaculty: Dispatch<SetStateAction<boolean>>;
  draftShowGrade: boolean;
  setDraftShowGrade: Dispatch<SetStateAction<boolean>>;
  showAllFocusAreas: boolean;
  setShowAllFocusAreas: Dispatch<SetStateAction<boolean>>;
  photoIndices: Record<string, number>;
  setPhotoIndices: Dispatch<SetStateAction<Record<string, number>>>;
  followingIds: string[];
  setFollowingIds: Dispatch<SetStateAction<string[]>>;
  joinedGroupRooms: CampusGroupRoom[];
  activeThread: KomaThread | null;
  incomingRequests: KomaIncomingTalkRequest[];
  komaNotifItems: AppNotificationItem[];
  setReadKomaNotifIds: Dispatch<SetStateAction<string[]>>;
  setDeletedKomaNotifIds: Dispatch<SetStateAction<string[]>>;
  seenRequestIds: string[];
  visibleProfiles: KomaProfile[];
  blockedSet: Set<string>;
  setKomaTourCloseModalsSeq: Dispatch<SetStateAction<number>>;
  setKomaTourCompletedIds: Dispatch<SetStateAction<string[]>>;
  setOpenMyIgProfileSeq: Dispatch<SetStateAction<number>>;
  setOpenComposerSeq: Dispatch<SetStateAction<number>>;
  setOpenCreateGroupSeq: Dispatch<SetStateAction<number>>;
  setSavedSignal: Dispatch<SetStateAction<number>>;
  [key: string]: any;
};

const BIO_MAX_LENGTH = 200;

export function KomaTomoProfileOverlay({ values }: { values: OverlayValues }) {
  const {
    closeMyEdit,
    draftPhotos,
    draftPurpose,
    draftShowFaculty,
    draftShowGrade,
    draftSpecs,
    handleSaveMyCard,
    handleUploadKomaPhoto,
    uploadingPhotoCount = 0,
    myEditOpen,
    myEditSheet,
    playingVoiceProfId,
    recordButtonLabel,
    setDraftPhotos,
    setDraftPurpose,
    setDraftShowFaculty,
    setDraftShowGrade,
    setDraftSpecs,
    setPendingConfirm,
    setShowAllFocusAreas,
    setVoiceError,
    clearVoiceIntro,
    voiceSaving,
    showAllFocusAreas,
    stopVoicePlayback,
    toggleKomaVoiceRecord,
    toggleProfileVoicePlay,
    voiceCapture,
    voiceError,
    voiceIntro,
  } = values;

  useSystemBarOverride(
    Boolean(myEditOpen),
    { topColor: '#F2F4F6', bottomColor: '#FFFFFF', dark: false },
    { topColor: '#141720', bottomColor: '#141720', dark: true }
  );

  const handleClosePage = () => {
    if (typeof closeMyEdit === 'function') {
      closeMyEdit();
      return;
    }
    myEditSheet.animateClose();
  };

  const bioText = draftSpecs.bio ?? '';
  const totalPhotoCount = Math.min(3, draftPhotos.length + uploadingPhotoCount);

  return (
    <>
      {myEditOpen && (
        <ModalPortal>
          <TabletFloatingWindow
            zIndexClass="z-[68]"
            solidBackdrop
            enterDirection="south"
            onBackdropClick={handleClosePage}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="プロフィール編集"
              data-no-chapter-swipe="strict"
              className="relative w-full h-full pt-[var(--sat)] lg:pt-0 flex flex-col bg-[var(--kn-bg)] overflow-hidden anim-slide lg:animate-none"
            >
            {/* Native Full-Screen Canvas Header */}
            <AppHeader
              variant="canvas"
              title="プロフィール編集"
              left={
                <button
                  type="button"
                  aria-label="戻る"
                  onClick={handleClosePage}
                  className="size-[44px] -ml-2 shrink-0 inline-flex items-center justify-center rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface)] transition-colors smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-[18px] h-[18px]" />
                </button>
              }
            />

            {/* Scrollable Full-Screen Profile Edit Form */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar px-4 pt-1 pb-6 space-y-3.5">
              {/* Photos Section (up to 3) */}
              <section className="rounded-[20px] bg-[var(--kn-surface)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[14px] font-bold text-[var(--kn-text-primary)] block leading-tight">
                      写真{' '}
                      <span className="font-num tabular-nums text-[var(--kn-text-muted)] font-semibold text-[13px]">
                        {totalPhotoCount}/3
                      </span>
                    </span>
                    <span className="text-[12px] text-[var(--kn-text-secondary)]">
                      1枚目がアイコンに表示されます（最大3枚）
                    </span>
                  </div>
                  <label
                    className={`px-3.5 h-8 rounded-full text-[12px] font-bold inline-flex items-center justify-center shrink-0 transition-colors smooth-tap ${
                      totalPhotoCount >= 3
                        ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] cursor-not-allowed'
                        : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] cursor-pointer'
                    }`}
                  >
                    {totalPhotoCount >= 3 ? '上限' : '写真を追加'}
                    <input
                      type="file"
                      accept={UNIVERSAL_IMAGE_ACCEPT}
                      multiple
                      disabled={totalPhotoCount >= 3}
                      className="hidden"
                      onChange={handleUploadKomaPhoto}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {draftPhotos.map((ph, i) => (
                    <div
                      key={ph.customUrl ? `${ph.customUrl.length}-${ph.customUrl.slice(-28)}` : `photo-${i}`}
                      className="space-y-1.5"
                    >
                      <div
                        className={`relative aspect-[4/5] rounded-[16px] overflow-hidden bg-[var(--kn-surface-subtle)] ${
                          i === 0 ? 'ring-2 ring-[var(--kn-brand)] ring-offset-1 ring-offset-[var(--kn-surface)]' : ''
                        }`}
                      >
                        <EditorialPhoto scene={ph.scene} customUrl={ph.customUrl} />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 via-black/20 to-transparent"
                        />
                        {i === 0 ? (
                          <span className="absolute bottom-2 left-2 z-10 inline-flex items-center justify-center min-h-[26px] px-2.5 py-1 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold leading-none whitespace-nowrap shadow-[var(--kn-shadow-xs)]">
                            代表
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftPhotos((prev) => {
                                const picked = prev[i];
                                if (!picked) return prev;
                                return [picked, ...prev.filter((_, idx) => idx !== i)];
                              })
                            }
                            className="absolute bottom-1.5 left-1.5 z-10 inline-flex items-center justify-center min-h-[28px] px-2.5 py-1 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] text-[11px] font-bold leading-none whitespace-nowrap shadow-[var(--kn-shadow-sm)] kn-press smooth-tap"
                          >
                            代表にする
                          </button>
                        )}
                        {draftPhotos.length > 1 && (
                          <button
                            type="button"
                            aria-label="写真を削除"
                            onClick={() =>
                              setPendingConfirm({
                                title: 'この写真を削除しますか？',
                                message: '削除するとこの写真はプロフィールから外れます。',
                                confirmLabel: '削除する',
                                danger: true,
                                onConfirm: () => {
                                  setPendingConfirm(null);
                                  setDraftPhotos((prev) => prev.filter((_, idx) => idx !== i));
                                },
                              })
                            }
                            className="absolute top-1.5 right-1.5 z-10 w-7 h-7 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center transition-colors smooth-tap"
                          >
                            <AppIcon name="close" className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        maxLength={20}
                        value={ph.caption === 'マイフォト' ? '' : (ph.caption ?? '')}
                        onChange={(e) =>
                          setDraftPhotos((prev) =>
                            prev.map((item, idx) =>
                              idx === i ? { ...item, caption: e.target.value.slice(0, 20) } : item
                            )
                          )
                        }
                        placeholder="一言"
                        className="w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-[10px] px-2 py-1.5 text-[11px] text-center text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                      />
                    </div>
                  ))}
                  {Array.from({ length: Math.min(uploadingPhotoCount, Math.max(0, 3 - draftPhotos.length)) }).map((_, sIdx) => (
                    <div key={`pending-slot-${sIdx}`} className="space-y-1.5" aria-busy="true" aria-label="写真を読み込み中">
                      <div className="kn-skeleton-block relative aspect-[4/5] rounded-[14px]" />
                      <div className="kn-skeleton-block h-[29px] w-full rounded-[10px]" />
                    </div>
                  ))}
                </div>
              </section>

              {/* Primary Identity: Unified Read-Only Nickname, Self-Intro, Purpose */}
              <section className="rounded-[20px] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[12px] font-bold text-[var(--kn-text-secondary)]">ニックネーム</div>
                    <div className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate mt-0.5">
                      {values.props.myName || 'キャンパスメンバー'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => values.props.onOpenMyPage?.()}
                    disabled={!values.props.onOpenMyPage}
                    className="inline-flex items-center gap-0.5 pl-3 pr-2 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11.5px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 whitespace-nowrap transition-colors kn-press smooth-tap disabled:pointer-events-none"
                  >
                    <span>マイページで変更</span>
                    <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
                  </button>
                </div>

                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="koma-profile-bio"
                      className="text-[13px] font-bold text-[var(--kn-text-primary)]"
                    >
                      自己紹介
                    </label>
                    <span className="text-[11px] font-num tabular-nums text-[var(--kn-text-muted)]">
                      {bioText.length}/{BIO_MAX_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="koma-profile-bio"
                    rows={3}
                    maxLength={BIO_MAX_LENGTH}
                    value={bioText}
                    onChange={(e) =>
                      setDraftSpecs((prev) => ({
                        ...prev,
                        bio: e.target.value.slice(0, BIO_MAX_LENGTH),
                      }))
                    }
                    placeholder="好きなこと・学部・よくいる場所など、ひとことどうぞ"
                    className="w-full px-3.5 py-2.5 rounded-[12px] bg-[var(--kn-surface-subtle)] border border-transparent text-[14px] leading-[1.6] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] resize-none focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                  />
                </div>

                <div className="p-4 space-y-2.5">
                  <span className="block text-[13px] font-bold text-[var(--kn-text-primary)]">利用目的</span>
                  <div className="flex flex-wrap gap-1.5">
                    {KOMA_PURPOSE_BADGES.map((badge) => (
                      <button
                        key={badge}
                        type="button"
                        onClick={() => setDraftPurpose(badge)}
                        className={`px-3 py-1.5 rounded-full text-[12.5px] font-semibold smooth-tap transition-colors ${
                          draftPurpose === badge
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {badge}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Visibility Toggles */}
              <section className="rounded-[20px] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[13.5px] font-medium text-[var(--kn-text-primary)]">学部を表示</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftShowFaculty}
                    onClick={() => setDraftShowFaculty((v) => !v)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      draftShowFaculty ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                        draftShowFaculty ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[13.5px] font-medium text-[var(--kn-text-primary)]">学年を表示</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftShowGrade}
                    onClick={() => setDraftShowGrade((v) => !v)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      draftShowGrade ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                        draftShowGrade ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[13.5px] font-medium text-[var(--kn-text-primary)]">フォロー・フォロワーを表示</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftSpecs.showFollowStats !== false}
                    onClick={() =>
                      setDraftSpecs((prev) => ({
                        ...prev,
                        showFollowStats: prev.showFollowStats === false,
                      }))
                    }
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      draftSpecs.showFollowStats !== false ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                        draftSpecs.showFollowStats !== false ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <span className="text-[13.5px] font-medium text-[var(--kn-text-primary)]">参加中のグループを表示</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftSpecs.showGroups !== false}
                    onClick={() =>
                      setDraftSpecs((prev) => ({
                        ...prev,
                        showGroups: prev.showGroups === false,
                      }))
                    }
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      draftSpecs.showGroups !== false ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                        draftSpecs.showGroups !== false ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </section>

              {/* Details: Age, Birthplace, Interests, Campus Life */}
              <section className="rounded-[20px] bg-[var(--kn-surface)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                <div className="p-4 space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[13px] font-bold text-[var(--kn-text-primary)]">年齢</label>
                      <span className="font-num tabular-nums text-[13px] font-bold text-[var(--kn-text-primary)]">
                        {draftSpecs.age || '20歳'}
                      </span>
                    </div>
                    <KomaAgeWheelPicker
                      value={draftSpecs.age || '20歳'}
                      onChange={(ageLabel) => setDraftSpecs((prev) => ({ ...prev, age: ageLabel }))}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="koma-profile-birthplace"
                      className="block text-[13px] font-bold text-[var(--kn-text-primary)] mb-1.5"
                    >
                      出身地
                    </label>
                    <select
                      id="koma-profile-birthplace"
                      value={draftSpecs.birthplace}
                      onChange={(e) => setDraftSpecs((prev) => ({ ...prev, birthplace: e.target.value }))}
                      className="kn-input w-full px-3 py-2.5 text-[13.5px] font-medium"
                    >
                      <option value="">未選択</option>
                      {draftSpecs.birthplace.trim() &&
                        !(PREFECTURES_47 as readonly string[]).includes(draftSpecs.birthplace.trim()) && (
                          <option value={draftSpecs.birthplace.trim()}>
                            {draftSpecs.birthplace.trim()}
                          </option>
                        )}
                      {PREFECTURES_47.map((pref) => (
                        <option key={pref} value={pref}>
                          {pref}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                      興味・関心
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAllFocusAreas((v) => !v)}
                      className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]"
                    >
                      {showAllFocusAreas ? '閉じる' : 'すべて見る'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(() => {
                      const curFocus = parseFocusAreaList(draftSpecs.holiday);
                      const displayedAreas = showAllFocusAreas
                        ? DEFAULT_CAMPUS_FOCUS_AREAS
                        : Array.from(
                            new Set([
                              ...DEFAULT_CAMPUS_FOCUS_AREAS.filter((a) => curFocus.includes(a)),
                              ...DEFAULT_CAMPUS_FOCUS_AREAS.slice(0, 6),
                            ])
                          );
                      return displayedAreas.map((area) => {
                        const active = curFocus.includes(area);
                        return (
                          <button
                            key={area}
                            type="button"
                            onClick={() => {
                              const next = active
                                ? curFocus.filter((x) => x !== area)
                                : [...curFocus, area];
                              setDraftSpecs((prev) => ({ ...prev, holiday: next.join(FOCUS_AREA_DELIMITER) }));
                            }}
                            className={`px-3 py-1.5 rounded-full text-[12.5px] font-semibold transition-colors smooth-tap ${
                              active
                                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {area}
                          </button>
                        );
                      });
                    })()}
                  </div>
                </div>

                <div className="p-4 space-y-2.5">
                  <label className="block text-[13px] font-bold text-[var(--kn-text-primary)]">
                    大学生活スタイル
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {UNIVERSITY_LIFE_STYLES.map((opt) => {
                      const active = draftSpecs.meetPref === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setDraftSpecs((prev) => ({ ...prev, meetPref: opt }))}
                          className={`px-3 py-1.5 rounded-full text-[12.5px] font-semibold transition-colors smooth-tap ${
                            active
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    maxLength={24}
                    value={draftSpecs.meetPref}
                    onChange={(e) => setDraftSpecs((prev) => ({ ...prev, meetPref: e.target.value }))}
                    placeholder="自由に入力（24文字以内）"
                    className="kn-input w-full px-3.5 py-2.5 text-[13.5px] font-medium"
                  />
                </div>
              </section>

              {/* Voice Intro */}
              {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && (
                <section className="rounded-[20px] bg-[var(--kn-surface)] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">音声紹介</div>
                      <div className="text-[11.5px] text-[var(--kn-text-secondary)]">
                        最大{VOICE_INTRO_LIMIT_SECONDS}秒のひとことボイス
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={toggleKomaVoiceRecord}
                      disabled={voiceCapture.phase === 'stopping'}
                      className={`px-3.5 h-8 rounded-full text-[12px] font-bold shrink-0 smooth-tap disabled:opacity-60 ${
                        voiceCapture.phase === 'recording'
                          ? 'bg-[var(--kn-status-danger)] text-white kn-live-breathe'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {recordButtonLabel}
                    </button>
                  </div>
                  {voiceCapture.phase === 'requesting' && (
                    <p role="status" className="text-[11.5px] text-[var(--kn-text-secondary)]">
                      マイクの許可を待っています。
                    </p>
                  )}
                  {voiceError && (
                    <p role="alert" className="text-[11.5px] text-[var(--kn-status-danger)]">
                      {voiceError}
                    </p>
                  )}
                  {voiceIntro && voiceCapture.phase === 'idle' && (
                    <div className="px-3 py-2 rounded-[12px] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleProfileVoicePlay('self', voiceIntro.url)}
                        className="px-2.5 py-1 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-primary)] text-[11.5px] font-bold inline-flex items-center gap-1"
                      >
                        <AppIcon name={playingVoiceProfId === 'self' ? 'pause' : 'play'} className="w-3 h-3" />
                        <span>
                          {playingVoiceProfId === 'self'
                            ? '停止'
                            : voiceIntro.duration
                              ? `再生 (${voiceIntro.duration}秒)`
                              : '再生'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: '音声紹介を削除しますか？',
                            message: '録音した音声紹介を削除します。',
                            confirmLabel: '削除する',
                            danger: true,
                            onConfirm: () => {
                              setPendingConfirm(null);
                              stopVoicePlayback();
                              clearVoiceIntro();
                              setVoiceError(null);
                            },
                          })
                        }
                        className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)]"
                      >
                        削除
                      </button>
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* Sticky Safe-Area Save Footer */}
            <footer className="shrink-0 bg-[var(--kn-surface)] border-t border-[var(--kn-border-subtle)] px-4 pt-3 pb-[max(14px,var(--sab))]">
              <button
                type="button"
                onClick={handleSaveMyCard}
                disabled={voiceSaving || voiceCapture.phase !== 'idle'}
                className="w-full min-h-[50px] rounded-[16px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold transition-colors smooth-tap disabled:opacity-60"
              >
                {voiceSaving ? '保存中…' : '保存する'}
              </button>
            </footer>
          </div>
          </TabletFloatingWindow>
        </ModalPortal>
      )}
    </>
  );
}
