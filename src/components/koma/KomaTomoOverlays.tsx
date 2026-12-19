'use client';

import { KomaTomoProfileOverlay, type OverlayValues } from '@/components/koma/KomaTomoProfileOverlay';
import { KomaTomoUserDetailOverlay } from '@/components/koma/KomaTomoUserDetailOverlay';
import dynamic from 'next/dynamic';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { KOMA_POST_ONBOARDING_STEPS, TutorialLiveCoachHud } from '@/components/TutorialOverlay';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { closeAllOverlays } from '@/lib/overlayNavigation';
import { deleteRemoteKomaThread } from '@/lib/liveSocialService';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { getKomaAccountAvatarPhoto } from '@/components/koma/komaShared';
import { normalizeUniversityCatalogId } from '@/data/universities';
import { supabase } from '@/lib/supabase';
const KomaInboxModal = dynamic(
  () => import('@/components/koma/KomaInboxModal').then((m) => m.KomaInboxModal),
  { ssr: false }
);
const NotificationInboxModal = dynamic(
  () => import('@/components/NotificationInboxModal').then((m) => m.NotificationInboxModal),
  { ssr: false }
);
const RichChatThreadView = dynamic(
  () => import('@/components/RichChatThreadView').then((m) => m.RichChatThreadView),
  { ssr: false }
);

const ViralShareModal = dynamic(
  () => import('@/components/ViralShareModal').then((m) => m.ViralShareModal),
  { ssr: false }
);

export function KomaTomoOverlays({ values }: { values: OverlayValues }) {
  const {
    KOMA_DISCOVERY_FILTERS,
    activeThread,
    blockedSet,
    closeImagePreview,
    closeMenuDrawerOnly,
    confirmImagePreview,
    dailyLimit,
    deletedKthIds,
    formatProfileMetaLine,
    freeLeft,
    getMatchedFreeSlots,
    groupsRefreshRef,
    handleAcceptIncomingRequest,
    handleBlockFromRequest,
    handleDeclineIncomingRequest,
    imagePreviewTask,
    inboxOpen,
    inboxTab,
    incomingRequests,
    isMasterUser,
    isMessagingApproved,
    joinedGroupRooms,
    komaNotifItems,
    komaNotifOpen,
    komaTourActive,
    komaTourCompletedIds,
    komaTourStepIdx,
    komaUnreadNotifCount,
    markGroupRoomRead,
    markRequestsSeen,
    menuOrigin,
    menuOriginTabRef,
    menuPage,
    msgLikeDraft,
    msgLikeSheet,
    msgLikeTarget,
    mutedGroupRoomIds,
    mutedKthIds,
    navigateFromMenu,
    openProfileSettings,
    openProfileSheet,
    pendingConfirm,
    persistKomaThreadPrefs,
    pinnedGroupRoomIds,
    pinnedKthIds,
    props,
    quickDrawerDragRef,
    quickDrawerDragX,
    quickDrawerDragging,
    quickDrawerMounted,
    quickDrawerVisible,
    renderCommunityChrome,
    requestLikeWithConfirm,
    searchTab,
    seenRequestIds,
    selectCommunityTab,
    setActiveKthId,
    setDeletedKomaNotifIds,
    setFeedExternalPostId,
    setInboxOpen,
    setInboxTab,
    setKomaMainView,
    setKomaNotifOpen,
    setKomaTourActive,
    setKomaTourCloseModalsSeq,
    setKomaTourCompletedIds,
    setKomaTourStepIdx,
    setMenuPage,
    setMsgLikeDraft,
    setMsgLikeTarget,
    setMyEditOpen,
    setOpenComposerSeq,
    setOpenCreateGroupSeq,
    setOpenLinkedGroupId,
    setOpenLinkedGroupMode,
    setOpenMyIgProfileSeq,
    setPendingConfirm,
    setQuickActionOpen,
    setQuickDrawerDragX,
    setQuickDrawerDragging,
    setReadKomaNotifIds,
    setSavedSignal,
    setSearchTab,
    setSheetProfileId,
    setTabMode,
    setViewer,
    setViralShareInput,
    switchKomaMainView,
    tabMode,
    toggleGroupRoomMute,
    toggleGroupRoomPin,
    toggleKomaMute,
    toggleKomaPin,
    unreadGroupIds,
    viewer,
    viralShareInput,
    visibleProfiles
  } = values;
  return (
    <>
      <ViralShareModal
        input={viralShareInput}
        onClose={() => setViralShareInput(null)}
        onToast={props.onToast}
      />

      {/* Message-with-Connection-Request Modal */}
      {msgLikeTarget && (
        <ModalPortal>
          <div ref={msgLikeSheet.overlayRef} className={getExpandableSheetOverlayClass(msgLikeSheet.isFullscreen, 'z-[58]')}>
            <div onClick={msgLikeSheet.animateClose} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={msgLikeSheet.sheetRef}
              {...msgLikeSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(msgLikeSheet.isFullscreen, msgLikeSheet.hasSheetInteracted, 'h-[74dvh]')}
            >
              <div
                ref={msgLikeSheet.headerDragZoneRef}
                {...msgLikeSheet.headerHandlers}
                className="px-4 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={msgLikeSheet.grabberProps} isFullscreen={msgLikeSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <KomaPhotoAvatar
                      photo={getKomaAccountAvatarPhoto(msgLikeTarget)}
                      doodleIdx={msgLikeTarget.doodleIdx}
                      name={msgLikeTarget.name}
                      sizeClass="w-8 h-8 shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">
                        {msgLikeTarget.name}さんにトークリクエスト
                      </h3>
                      <p className="text-[11px] text-[var(--kn-text-secondary)] font-num truncate">
                        {isMasterUser
                          ? 'マスター権限 · リクエスト上限なし'
                          : `本日残り ${freeLeft}/${dailyLimit}回`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={msgLikeSheet.animateClose}
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div ref={msgLikeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb">
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {[
                    '共通の興味・授業が気になりました',
                    '同じ時間が空いていますね。よければ話しませんか？',
                    '勉強やサークルの情報交換ができたら嬉しいです',
                  ].map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setMsgLikeDraft(tpl)}
                      className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[11px] text-[var(--kn-text-primary)] hover:border-[var(--kn-border-strong)] text-left smooth-tap"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  maxLength={140}
                  value={msgLikeDraft}
                  onChange={(e) => setMsgLikeDraft(e.target.value)}
                  placeholder="ひとことメッセージを添える..."
                  className="kn-input w-full px-3.5 py-2.5 text-[13px] resize-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const text = msgLikeDraft.trim() || 'はじめまして。同じ大学なのでよかったらつながりませんか？';
                    requestLikeWithConfirm(msgLikeTarget, text, false, () => setMsgLikeTarget(null));
                  }}
                  className="mt-3 w-full py-3 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                >
                  トークリクエストを送る
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <KomaTomoProfileOverlay values={values} />
      <KomaTomoUserDetailOverlay values={values} />

      {/* KomaTomo Inbox */}
      {inboxOpen && !activeThread && (
        <KomaInboxModal
          searchOpen={searchTab === 'talk'}
          onCloseSearch={() => setSearchTab(null)}
          onSwipeTab={selectCommunityTab}
          renderChrome={(close, part) => renderCommunityChrome('talk', close, part)}
          threads={props.threads.filter((t) => !deletedKthIds.includes(t.id) && !blockedSet.has(t.profileId))}
          groupRooms={joinedGroupRooms}
          groupUnreadIds={unreadGroupIds}
          myName={props.myName || 'キャンパスメンバー'}
          myDoodleIdx={props.doodleIdx ?? 0}
          myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
          pinnedGroupRoomIds={pinnedGroupRoomIds}
          mutedGroupRoomIds={mutedGroupRoomIds}
          onTogglePinGroupRoom={toggleGroupRoomPin}
          onToggleMuteGroupRoom={toggleGroupRoomMute}
          onOpenGroupRoom={(roomId) => {
            const targetRoom = joinedGroupRooms.find((r) => r.id === roomId);
            const last = targetRoom?.messages[targetRoom.messages.length - 1];
            markGroupRoomRead(roomId, last?.createdAtIso);
            setInboxOpen(false);
            setActiveKthId(null);
            setKomaMainView('groups');
            setOpenLinkedGroupMode('chat');
            setOpenLinkedGroupId(roomId);
          }}
          profiles={props.profiles}
          incomingRequests={incomingRequests}
          initialTab={inboxTab}
          onTabChange={setInboxTab}
          pinnedThreadIds={pinnedKthIds}
          mutedThreadIds={mutedKthIds}
          onAcceptRequest={handleAcceptIncomingRequest}
          onDeclineRequest={handleDeclineIncomingRequest}
          onBlockRequest={handleBlockFromRequest}
          onReportRequest={props.onSafetyReport
            ? (req) => props.onSafetyReport!(req.profile.id, req.profile.name)
            : undefined}
          onInspectProfile={(prof) => {
            openProfileSheet(prof);
          }}
          onTogglePinThread={toggleKomaPin}
          onToggleMuteThread={toggleKomaMute}
          onDeleteThread={(kthId) => {
            const nextDeleted = deletedKthIds.includes(kthId)
              ? deletedKthIds
              : [...deletedKthIds, kthId];
            persistKomaThreadPrefs({ deleted: nextDeleted });
            props.onMarkThreadRead(kthId);
            if (props.userId) {
              void deleteRemoteKomaThread(kthId, props.userId);
            }
          }}
          onRefresh={props.onRefresh}
          onCloseInbox={() => {
            if (menuOriginTabRef.current === 'talk') {
              menuOrigin.current = undefined;
              menuOriginTabRef.current = null;
            }
            setActiveKthId(null);
            setInboxOpen(false);
          }}
          onOpenThread={(kthId) => {
            setInboxTab('threads');
            props.onMarkThreadRead(kthId);
            setActiveKthId(kthId);
          }}
          seenRequestIds={seenRequestIds}
          onRequestsViewed={markRequestsSeen}
          onToast={props.onToast}
        />
      )}

      {/* Isolated Chat Thread with Instagram + Telegram Hybrid Pill Bar */}
      {activeThread && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-center justify-center">
            <div data-chat-drawer="dm" className="kn-thread-drawer relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide">
              {(() => {
                const prof = props.profiles.find((p) => p.id === activeThread.profileId);
                const isPromoted = prof?.promotedToMap ?? false;
                const unifiedMsgs: UnifiedChatMessage[] = activeThread.messages.map((m) => ({
                  id: m.id,
                  senderId: m.from === 'them' ? activeThread.profileId : props.userId ?? undefined,
                  from: m.from,
                  text: m.text ?? '',
                  time: m.time,
                  createdAtIso: m.createdAtIso,
                  deliveryStatus: m.deliveryStatus,
                  mediaType: m.mediaType ?? (m.type === 'onetime' ? 'image' : 'text'),
                  mediaUrl: m.mediaUrl,
                  mediaUrls: m.mediaUrls,
                  mediaWidth: m.mediaWidth,
                  mediaHeight: m.mediaHeight,
                  fileName: m.fileName,
                  fileSize: m.fileSize,
                  mimeType: m.mimeType,
                  voiceDurationSec: m.voiceDurationSec,
                  scene: m.scene,
                  viewMode: 'keep',
                  maxViews: undefined,
                  viewCount: 0,
                  replyToId: m.replyToId,
                  replyPreview: m.replyPreview,
                }));

                const isWithdrawnPeer = Boolean(activeThread.peerWithdrawn);
                return (
                  <RichChatThreadView
                    key={activeThread.clientTempId || activeThread.id}
                    threadId={activeThread.id}
                    userId={props.userId}
                    partnerName={isWithdrawnPeer ? '退会済みユーザー' : activeThread.name}
                    partnerSub={isWithdrawnPeer ? '退会したユーザー' : activeThread.sub}
                    myMemberName={props.myName || 'あなた'}
                    myDoodleIdx={props.doodleIdx ?? 0}
                    myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
                    partnerAvatar={
                      isWithdrawnPeer ? (
                        <div className="w-8 h-8 rounded-full bg-[#E5E8EB] text-[#8B95A1] flex items-center justify-center shrink-0">
                          <AppIcon name="user" className="w-4 h-4" />
                        </div>
                      ) : (
                        <KomaPhotoAvatar
                          photo={prof ? getKomaAccountAvatarPhoto(prof) : (activeThread.avatarUrl ? { scene: 'campus_coffee', caption: '', customUrl: activeThread.avatarUrl } : undefined)}
                          doodleIdx={prof?.doodleIdx}
                          name={activeThread.name}
                          sizeClass="w-8 h-8"
                        />
                      )
                    }
                    isReadOnlyChannel={isWithdrawnPeer}
                    readOnlyNoticeText="退会したユーザーとはメッセージのやり取りができません"
                    mapCenter={props.mapCenter}
                    onBack={() => {
                      props.onMarkThreadRead(activeThread.id);
                      setActiveKthId(null);
                      setInboxOpen(true);
                    }}
                    onMarkThreadRead={props.onMarkThreadRead}
                    isMuted={mutedKthIds.includes(activeThread.id)}
                    onToggleMute={() => toggleKomaMute(activeThread.id)}
                    isPinned={pinnedKthIds.includes(activeThread.id)}
                    onTogglePin={() => toggleKomaPin(activeThread.id)}
                      onDeleteThread={() => {
                        persistKomaThreadPrefs({ deleted: Array.from(new Set([...deletedKthIds, activeThread.id])) });
                        props.onMarkThreadRead(activeThread.id);
                        if (props.userId) {
                          void deleteRemoteKomaThread(activeThread.id, props.userId);
                        }
                        setActiveKthId(null);
                        setInboxOpen(true);
                      }}
                    onOpenPartnerProfile={
                      isWithdrawnPeer
                        ? undefined
                        : () => {
                            if (prof) openProfileSheet(prof);
                            else setSheetProfileId(activeThread.profileId);
                          }
                    }
                    headerRight={
                      isWithdrawnPeer ? undefined : (
                        <button
                          onClick={() => props.onPromoteToMap(activeThread.id)}
                          className={`px-3 py-1.5 kn-control text-[11px] font-bold shrink-0 transition-colors smooth-tap inline-flex items-center gap-1 ${
                            isPromoted
                              ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                              : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          }`}
                        >
                          {isPromoted ? (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-success)] shrink-0" />
                              <span className="truncate">マップに表示済</span>
                            </>
                          ) : (
                            <span className="truncate">マップに表示</span>
                          )}
                        </button>
                      )
                    }
                    messages={unifiedMsgs}
                    onEnsureThreadId={
                      props.onEnsureThreadId
                        ? () => props.onEnsureThreadId!(activeThread.id)
                        : undefined
                    }
                    onSendMessage={(msg) =>
                      props.onSendText(activeThread.id, msg.text || 'メディアを送信しました', {
                        ...(msg.id ? { id: msg.id } : {}),
                        mediaType: msg.mediaType,
                        mediaUrl: msg.mediaUrl,
                        ...(msg.mediaUrls ? { mediaUrls: msg.mediaUrls } : {}),
                        ...(msg.mediaWidth ? { mediaWidth: msg.mediaWidth } : {}),
                        ...(msg.mediaHeight ? { mediaHeight: msg.mediaHeight } : {}),
                        fileName: msg.fileName,
                        fileSize: msg.fileSize,
                        mimeType: msg.mimeType,
                        voiceDurationSec: msg.voiceDurationSec,
                        viewMode: 'keep',
                        maxViews: undefined,
                        viewCount: 0,
                        replyToId: msg.replyToId,
                        replyPreview: msg.replyPreview,
                      })
                    }
                    externalPartnerTyping={Boolean(
                      props.typingThreadIds?.[activeThread.id] ||
                        (activeThread.clientTempId && props.typingThreadIds?.[activeThread.clientTempId])
                    )}
                    lastOutgoingRead={!(
                      props.unreadPendingThreadIds?.[activeThread.id] ||
                      (activeThread.clientTempId && props.unreadPendingThreadIds?.[activeThread.clientTempId])
                    )}
                    onToast={props.onToast}
                    blockedUserIds={props.blockedUserIds}
                    universityId={normalizeUniversityCatalogId(props.uni)}
                    onBlockUser={props.onBlockProfile}
                  />
                );
              })()}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Clean Minimalist Photo Viewer */}
      {viewer && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center">
            <div
              className="relative w-full h-full bg-[#191F28] text-[#FFFFFF] flex flex-col justify-between p-4 select-none"
            >
              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px] font-semibold text-[#FFFFFF]/80">写真</span>
                <button
                  type="button"
                  onClick={() => setViewer(null)}
                  aria-label="閉じる"
                  className="w-11 h-11 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 my-3 rounded-3xl overflow-hidden">
                <EditorialPhoto scene={viewer.scene} caption="" />
              </div>
              <div className="pb-1" />
            </div>
          </div>
        </ModalPortal>
      )}

      {komaNotifOpen && (
        <NotificationInboxModal
          items={komaNotifItems}
          title="コマ友 通知ボックス"
          subtitle="リクエスト・グループ・フィード"
          onGroupInviteAccepted={() => {
            void props.onRefresh?.();
            void groupsRefreshRef.current?.();
          }}
          onMarkAllRead={() => {
            setReadKomaNotifIds((prev) => Array.from(new Set([...prev, ...komaNotifItems.map((i) => i.id)])));
            markRequestsSeen(incomingRequests.map((r) => r.id));
          }}
          onDeleteItem={(item) => {
            setDeletedKomaNotifIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
          }}
          onClearAll={() => {
            const ids = komaNotifItems.map((i) => i.id);
            if (ids.length > 0) {
              setDeletedKomaNotifIds((prev) => Array.from(new Set([...prev, ...ids])));
            }
          }}
          onSelectItem={(item) => {
            setReadKomaNotifIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
            setKomaNotifOpen(false);
            const closeOriginForNav = () => {
              menuOrigin.current?.();
              menuOrigin.current = undefined;
              menuOriginTabRef.current = null;
              setSheetProfileId(null);
            };
            if (item.targetGroupId) {
              closeOriginForNav();
              setInboxOpen(false);
              setActiveKthId(null);
              switchKomaMainView('groups');
              setOpenLinkedGroupMode('chat');
              setOpenLinkedGroupId(item.targetGroupId);
              return;
            }
            if (item.targetFeedId) {
              closeOriginForNav();
              setInboxOpen(false);
              setActiveKthId(null);
              switchKomaMainView('feed');
              setFeedExternalPostId(item.targetFeedId);
              return;
            }
            if (item.komaAction === 'profile') {
              closeOriginForNav();
              setInboxOpen(false);
              setActiveKthId(null);
              if (FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) setOpenMyIgProfileSeq((s) => s + 1);
              else openProfileSettings();
              return;
            }
            if (item.komaAction === 'requests') {
              if (menuOriginTabRef.current !== 'talk') closeOriginForNav();
              setActiveKthId(null);
              setSearchTab(null);
              setInboxTab('requests');
              setInboxOpen(true);
              return;
            }
            if (item.komaAction === 'messages' || item.targetThreadId) {
              if (menuOriginTabRef.current !== 'talk') closeOriginForNav();
              const targetThread =
                (item.targetThreadId
                  ? props.threads.find((t) => t.id === item.targetThreadId || t.clientTempId === item.targetThreadId)
                  : undefined) ??
                (item.komaProfileId ? props.threads.find((t) => t.profileId === item.komaProfileId) : undefined);
              if (targetThread && isMessagingApproved) {
                props.onMarkThreadRead(targetThread.id);
                setInboxTab('threads');
                setInboxOpen(true);
                setActiveKthId(targetThread.id);
                return;
              }
              if (item.komaProfileId && isMessagingApproved) {
                const kthId = props.onStartChat(item.komaProfileId);
                setInboxTab('threads');
                setInboxOpen(true);
                setActiveKthId(kthId);
                return;
              }
              setInboxTab('threads');
              setInboxOpen(true);
            }
          }}
          onClose={() => setKomaNotifOpen(false)}
        />
      )}

      {quickDrawerMounted && (
        <ModalPortal>
          <div className={`absolute inset-0 z-[55] flex justify-end p-0 ${quickDrawerVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}>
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
                  className="w-9 h-9 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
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
              <div className="space-y-4 pb-4">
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
                    className="w-full px-4 py-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-left flex items-center justify-between transition-colors smooth-tap"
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
                        setInboxOpen(false);
                        setActiveKthId(null);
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

      {komaTourActive && (
        <TutorialLiveCoachHud
          steps={KOMA_POST_ONBOARDING_STEPS}
          stepIdx={komaTourStepIdx}
          chapterIdx={4}
          completedIds={komaTourCompletedIds}
          doodleIdx={props.doodleIdx ?? 0}
          customPhotoUrl={props.customPhotoUrl ?? null}
          finishButtonLabel="コマ友を始める ✓"
          onPrev={() => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            const prevIdx = Math.max(0, komaTourStepIdx - 1);
            const targetId = KOMA_POST_ONBOARDING_STEPS[prevIdx]?.targetId;
            if (
              targetId === 'tutorial-koma-tab-groups' ||
              targetId === 'tutorial-koma-create-group' ||
              targetId === 'tutorial-koma-tab-feed'
            ) {
              setKomaMainView('groups');
            }
            setKomaTourStepIdx(prevIdx);
          }}
          onRecoverStepContext={(stepId) => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            if (stepId === 'koma_tour_groups' || stepId === 'koma_tour_create') {
              setKomaMainView('groups');
            } else if (stepId === 'koma_tour_feed') {
              setKomaMainView('groups');
            }
          }}
          onMarkStepCompleted={(id) =>
            setKomaTourCompletedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
          }
          onCompleteStepAndNext={() => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            const next = komaTourStepIdx + 1;
            if (next >= KOMA_POST_ONBOARDING_STEPS.length) {
              closeAllOverlays();
              setViralShareInput(null);
              setPendingConfirm(null);
              setKomaTourActive(false);
              setKomaMainView('groups');
            } else {
              const targetId = KOMA_POST_ONBOARDING_STEPS[next]?.targetId;
              if (targetId === 'tutorial-koma-tab-groups' || targetId === 'tutorial-koma-create-group') {
                setKomaMainView('groups');
              }
              setKomaTourStepIdx(next);
            }
          }}
          onSkip={() => {
            closeAllOverlays();
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            setViralShareInput(null);
            setPendingConfirm(null);
            setKomaTourCloseModalsSeq((s) => s + 1);
            setKomaTourActive(false);
          }}
        />
      )}

      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.onConfirm}
        />
      )}

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}
    </>
  );
}
