'use client';

import type { KomaTomoChapter } from '@/components/KomaTomoChapter';
import type { ComponentProps, Dispatch, SetStateAction } from 'react';
import type { AppNotificationItem, KomaPhotoItem, KomaProfile, KomaSpecs, KomaThread } from '@/types/komanavi';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import type { KomaIncomingTalkRequest } from '@/components/koma/KomaInboxModal';
import dynamic from 'next/dynamic';
import { AppIcon } from '@/components/AppIcon';
import { DEFAULT_CAMPUS_FOCUS_AREAS, FOCUS_AREA_DELIMITER, UNIVERSITY_LIFE_STYLES, parseFocusAreaList } from '@/components/koma/KomaOnboardingWizard';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { KOMA_PURPOSE_BADGES, PREFECTURES_47 } from '@/data/constants';
import { KomaAgeWheelPicker } from '@/components/koma/KomaAgeWheelPicker';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { VOICE_INTRO_LIMIT_SECONDS } from '@/lib/media/voiceIntroRecorder';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { getKomaRequestBlockStatus } from '@/lib/komaRequestCooldown';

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

const KomaProfileDetailModal = dynamic(
  () => import('@/components/koma/KomaProfileDetailModal').then((m) => m.KomaProfileDetailModal),
  { ssr: false }
);

export function KomaTomoProfileOverlay({ values }: { values: OverlayValues }) {
  const {
    draftNickname,
    draftPhotos,
    draftPurpose,
    draftShowFaculty,
    draftShowGrade,
    draftSpecs,
    followingIds,
    formatProfileMetaLine,
    getCommonCourseMatches,
    getSharedOfficialCards,
    handleSaveMyCard,
    handleToggleFollowUser,
    handleUploadKomaPhoto,
    isMessagingApproved,
    komaCooldowns,
    menuOrigin,
    menuOriginTabRef,
    myEditOpen,
    myEditSheet,
    photoIndices,
    playingVoiceProfId,
    props,
    recordButtonLabel,
    requestLikeWithConfirm,
    setActiveKthId,
    setDraftNickname,
    setDraftPhotos,
    setDraftPurpose,
    setDraftShowFaculty,
    setDraftShowGrade,
    setDraftSpecs,
    setFollowingIds,
    setInboxOpen,
    setInboxTab,
    setMsgLikeDraft,
    setMsgLikeTarget,
    setPendingConfirm,
    setPhotoIndices,
    setSheetProfileId,
    setShowAllFocusAreas,
    setVoiceError,
    setVoiceIntro,
    sheetProfile,
    showAllFocusAreas,
    stopVoicePlayback,
    toggleKomaVoiceRecord,
    toggleProfileVoicePlay,
    voiceCapture,
    voiceError,
    voiceIntro
  } = values;
  return (
    <>
      {myEditOpen && (
        <ModalPortal>
          <div ref={myEditSheet.overlayRef} className={getExpandableSheetOverlayClass(myEditSheet.isFullscreen, 'z-[60]')}>
            <div onClick={myEditSheet.animateClose} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={myEditSheet.sheetRef}
              {...myEditSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(myEditSheet.isFullscreen, myEditSheet.hasSheetInteracted, 'h-[80dvh]')} !bg-[var(--kn-surface)]`}
            >
              <div
                ref={myEditSheet.headerDragZoneRef}
                {...myEditSheet.headerHandlers}
                className="pt-2.5 pb-2 px-4 bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={myEditSheet.grabberProps} isFullscreen={myEditSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] font-bold tracking-tight text-[var(--kn-text-primary)]">マイコマ友プロフィール</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={myEditSheet.animateClose}
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div ref={myEditSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar px-3.5 pt-1 pb-4 space-y-3.5 bg-[var(--kn-surface)]">
                {/* Identity Summary Hero */}
                <div className="kn-section-card p-4 flex items-center gap-3.5">
                  <KomaPhotoAvatar photo={draftPhotos[0]} sizeClass="w-14 h-14 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[16px] font-bold text-[var(--kn-text-primary)] truncate">
                        {draftNickname.trim() || props.myName?.trim() || 'あなた'}
                      </span>
                      <span className="px-2.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                        {draftPurpose}
                      </span>
                    </div>
                    <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                      {props.uni} · {props.myFaculty} {props.myYear}
                    </div>
                  </div>
                </div>

                {/* Photos (1st Photo = Representative Profile Picture) */}
                <section className="kn-section-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[14px] font-bold text-[var(--kn-text-primary)] block leading-tight">
                        写真 <span className="font-num text-[var(--kn-text-secondary)] font-semibold">{draftPhotos.length}/5</span>
                      </span>
                      <span className="text-[11px] text-[var(--kn-text-secondary)]">1枚目が代表プロフィール画像</span>
                    </div>
                    <label className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold cursor-pointer shrink-0 transition-colors smooth-tap">
                      + 写真追加
                      <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} className="hidden" onChange={handleUploadKomaPhoto} />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {draftPhotos.map((ph, i) => (
                      <div key={i} className="space-y-1.5">
                        <div className={`relative aspect-[4/5] rounded-2xl overflow-hidden bg-[var(--kn-surface-subtle)] ${i === 0 ? 'ring-2 ring-[var(--kn-brand)]' : ''}`}>
                          <EditorialPhoto scene={ph.scene} customUrl={ph.customUrl} />
                          {i === 0 ? (
                            <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                              ★ 代表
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
                              className="absolute bottom-1.5 left-1.5 px-2 py-0.5 kn-tag bg-white/95 text-[var(--kn-text-primary)] shadow-xs"
                            >
                              代表に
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
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"
                            >
                              <AppIcon name="close" className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          maxLength={20}
                          value={ph.caption ?? ''}
                          onChange={(e) =>
                            setDraftPhotos((prev) =>
                              prev.map((item, idx) =>
                                idx === i ? { ...item, caption: e.target.value.slice(0, 20) } : item
                              )
                            )
                          }
                          placeholder={`一言 (${(ph.caption ?? '').length}/20)`}
                          className="w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2 py-1.5 text-[11px] text-center text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                        />
                      </div>
                    ))}
                  </div>
                </section>

                {/* Purpose, Visibility & Basic Campus Specs (Single iOS Grouped Card) */}
                <section className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="koma-profile-nickname"
                        className="block text-[13px] font-bold text-[var(--kn-text-primary)]"
                      >
                        ニックネーム
                      </label>
                      <span className="text-[11px] font-num text-[var(--kn-text-muted)]">
                        {draftNickname.length}/24
                      </span>
                    </div>
                    <input
                      id="koma-profile-nickname"
                      type="text"
                      maxLength={24}
                      value={draftNickname}
                      onChange={(e) => setDraftNickname(e.target.value.slice(0, 24))}
                      placeholder="ニックネームを入力"
                      className="w-full h-10 px-3.5 rounded-xl bg-[var(--kn-surface-subtle)] border border-transparent text-[13px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                    />
                  </div>
                  <div className="p-4 space-y-2.5">
                    <span className="block text-[13px] font-bold text-[var(--kn-text-primary)]">主な利用目的</span>
                    <div className="flex flex-wrap gap-1.5">
                      {KOMA_PURPOSE_BADGES.map((badge) => (
                        <button
                          key={badge}
                          type="button"
                          onClick={() => setDraftPurpose(badge)}
                          className={`px-3 py-1.5 kn-control text-[12px] font-semibold smooth-tap transition-colors ${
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

                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[13px] font-medium text-[var(--kn-text-primary)]">学部を表示</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftShowFaculty}
                        onClick={() => setDraftShowFaculty((v) => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          draftShowFaculty ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                            draftShowFaculty ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13px] font-medium text-[var(--kn-text-primary)]">学年を表示</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftShowGrade}
                        onClick={() => setDraftShowGrade((v) => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          draftShowGrade ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                            draftShowGrade ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-[13px] font-bold text-[var(--kn-text-primary)]">年齢</label>
                        <span className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">{draftSpecs.age || '20歳'}</span>
                      </div>
                      <KomaAgeWheelPicker
                        value={draftSpecs.age || '20歳'}
                        onChange={(ageLabel) => setDraftSpecs((prev) => ({ ...prev, age: ageLabel }))}
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-bold text-[var(--kn-text-primary)] mb-1.5">出身地</label>
                      <select
                        value={draftSpecs.birthplace}
                        onChange={(e) => setDraftSpecs((prev) => ({ ...prev, birthplace: e.target.value }))}
                        className="kn-input w-full px-3 py-2.5 text-[13px] font-semibold"
                      >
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
                      <label className="block text-[13px] font-bold text-[var(--kn-text-primary)]">
                        キャンパス関心領域
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowAllFocusAreas((v) => !v)}
                        className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]"
                      >
                        {showAllFocusAreas ? '折りたたむ' : `すべて表示 (${DEFAULT_CAMPUS_FOCUS_AREAS.length})`}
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
                              className={`px-3 py-1.5 kn-control text-[12px] font-semibold transition-colors smooth-tap ${
                                active
                                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              {active ? `✓ ${area}` : `+ ${area}`}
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
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold transition-colors smooth-tap ${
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
                      placeholder="自由記入（24文字以内）"
                      className="kn-input w-full px-3.5 py-2.5 text-[13px] font-medium"
                    />
                  </div>
                </section>

                {/* 15s Voice Self-Intro Recorder */}
                {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && <section className="kn-section-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">音声プロフィール · 最大{VOICE_INTRO_LIMIT_SECONDS}秒</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)]">音声を録音してプロフィールに添付</div>
                    </div>
                    <button
                      type="button"
                      onClick={toggleKomaVoiceRecord}
                      disabled={voiceCapture.phase === 'stopping'}
                      className={`px-3 py-1.5 kn-control text-[11px] font-bold shrink-0 smooth-tap disabled:opacity-60 ${
                        voiceCapture.phase === 'recording'
                          ? 'bg-[var(--kn-status-danger)] text-white kn-live-breathe'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {recordButtonLabel}
                    </button>
                  </div>
                  {voiceCapture.phase === 'requesting' && (
                    <p role="status" className="text-[11px] text-[var(--kn-text-secondary)]">マイクの使用許可を待っています。</p>
                  )}
                  {voiceError && <p role="alert" className="text-[11px] text-[var(--kn-status-danger)]">{voiceError}</p>}
                  {voiceIntro && voiceCapture.phase === 'idle' && (
                    <div className="px-3 py-2 rounded-xl bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleProfileVoicePlay('self', voiceIntro.url)}
                        className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <AppIcon name={playingVoiceProfId === 'self' ? 'pause' : 'play'} className="w-3 h-3" />
                        <span>{playingVoiceProfId === 'self' ? '停止' : `再生 (${voiceIntro.duration}s)`}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: '音声プロフィールを削除しますか？',
                            message: '録音した音声プロフィールを削除します。',
                            confirmLabel: '削除する',
                            danger: true,
                            onConfirm: () => {
                              setPendingConfirm(null);
                              stopVoicePlayback();
                              setVoiceIntro(null);
                              setVoiceError(null);
                            },
                          })
                        }
                        className="text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)]"
                      >
                        削除
                      </button>
                    </div>
                  )}
                </section>}
              </div>

              <div className="px-3.5 pt-2 bg-[var(--kn-surface)] safe-sheet-pb">
                <button
                  type="button"
                  onClick={handleSaveMyCard}
                  disabled={voiceCapture.phase !== 'idle'}
                  className="w-full h-12 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors smooth-tap disabled:opacity-60"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {sheetProfile && (
        <KomaProfileDetailModal
          profile={sheetProfile}
          myKonomiCards={props.myKonomiCards}
          photoIndex={photoIndices[sheetProfile.id] ?? 0}
          isMessagingApproved={isMessagingApproved}
          playingVoiceProfId={playingVoiceProfId}
          commonCourses={getCommonCourseMatches(sheetProfile)}
          sharedOfficialCards={getSharedOfficialCards(sheetProfile)}
          metaLine={formatProfileMetaLine(sheetProfile)}
          hasBlockCallback={Boolean(props.onBlockProfile)}
          isFollowing={followingIds.includes(sheetProfile.id)}
          isGuest={Boolean(props.isGuest)}
          onToggleFollow={() => void handleToggleFollowUser(sheetProfile.id)}
          requestCooldownMessage={getKomaRequestBlockStatus(komaCooldowns, sheetProfile.id).message}
          onChangePhotoIndex={(nextIdx) =>
            setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: nextIdx }))
          }
          onToggleVoicePlay={toggleProfileVoicePlay}
          onRequestLike={(prof) => requestLikeWithConfirm(prof)}
          onRequestBlock={(prof) =>
            setPendingConfirm({
              title: `${prof.name}さんをブロック・通報しますか？`,
              message: '一覧やトークから非表示になり、運営に報告されます。',
              confirmLabel: 'ブロック・通報する',
              danger: true,
              onConfirm: async () => {
                try {
                  if (!props.userId || !props.onSafetyReport || !props.onBlockProfile) throw new Error('ログインし直してからもう一度試してください');
                  await props.onSafetyReport(prof.id, prof.name);
                  await props.onBlockProfile(prof.id, prof.name);
                  setFollowingIds((prev) => prev.filter((id) => id !== prof.id));
                  setPendingConfirm(null);
                  setSheetProfileId(null);
                } catch (error) {
                  props.onToast?.(error instanceof Error ? error.message : '通報・ブロックできませんでした。もう一度試してください');
                }
              },
            })
          }
          onOpenChat={(prof) => {
            const kthId = props.onStartChat(prof.id);
            menuOrigin.current?.();
            menuOrigin.current = undefined;
            menuOriginTabRef.current = null;
            setSheetProfileId(null);
            setInboxTab('threads');
            setInboxOpen(true);
            setActiveKthId(kthId);
          }}
          onOpenMsgLike={(prof) => {
            setSheetProfileId(null);
            setMsgLikeTarget(prof);
            setMsgLikeDraft(prof.likeMessage ?? '');
          }}
          onRequireVerifyToast={(msg) => {
            props.onToast?.(msg);
            menuOrigin.current?.();
            menuOrigin.current = undefined;
            menuOriginTabRef.current = null;
            setSheetProfileId(null);
            setActiveKthId(null);
            setInboxOpen(true);
          }}
          onClose={() => setSheetProfileId(null)}
        />
      )}
    </>
  );
}
