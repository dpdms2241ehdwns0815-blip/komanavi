'use client';

import { GroupAvatarTile } from './GroupAvatarTile';
import { ChatMessageContextMenu, type ChatContextMenuAction } from '@/components/chat/ChatMessageContextMenu';
import { resolveChatMediaDisplayUrl } from '@/hooks/useResolvedChatMediaUrls';
import { WallpaperChoices } from '@/components/chat/WallpaperChoices';
import React from 'react';
import Image from 'next/image';
import { ChatPhotoLightbox } from '@/components/chat/ChatPhotoLightbox';
import { MANNER_FEEDBACK_OPTIONS, isGroupAutoArchived, type ClubMemberRole } from '@/lib/campusGroups';
import { backgroundName, DEFAULT_GROUP_CHAT_BACKGROUND, processChatWallpaperFile, saveChatWallpaper } from '@/lib/chatWallpaper';
import { ScheduleFormFields } from '@/components/koma/ScheduleFormFields';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { getUniversityId, submitChatSafetyReport } from '@/lib/komanaviService';
import { blockAuthorRemote } from '@/lib/liveSocialService';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar as resolveCampusMemberAvatar } from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { TelegramAttachSheetModal } from '@/components/chat/TelegramAttachSheetModal';
import { CHAT_DISPATCH_PHASE_PCT } from '@/lib/chatMediaService';

type OverlayKey = 'myAvatarUrl' | 'myDoodleIdx' | 'myName' | 'saving' | 'activeRoom' | 'activeRoomSortedMessages' | 'activeRoomPeerHints' | 'activeRoomWallpaper' | 'chatDrawerAsideRef' | 'chatDrawerBackdropRef' | 'chatDrawerOpen' | 'chatDrawerSettingsRef' | 'chatToolModal' | 'chatToolSheet' | 'drawerSwipeRef' | 'expandedChatParticipantsRoomId' | 'handleCreatePoll' | 'handleCreateScheduleOrLightning' | 'handleLeaveRoom' | 'handleRateManner' | 'handleSaveManagerSettings' | 'handleSendOpenChatAttachment' | 'handleUnsendOpenChatMessage' | 'handleUpdateRoomCover' | 'isClubManager' | 'mutedGroupRoomIds' | 'onBlockUser' | 'onOpenMemberProfile' | 'onShareToFeed' | 'onToast' | 'openChatComposerFocusRef' | 'openChatContextMenuMsgId' | 'openChatMeetupPin' | 'openChatViewerMedia' | 'openImagePreview' | 'openOpenChatMediaBubble' | 'pinnedGroupRoomIds' | 'OPEN_CHAT_QUICK_REACTIONS' | 'pinOpenChatMessageAsAnnouncement' | 'remoteUserId' | 'requestShareGroupInvite' | 'resolvedOpenChatMediaMap' | 'roomCoverUploading' | 'roomWallpaperInputRef' | 'scrollOpenChatToBottom' | 'setActiveRoomId' | 'setActiveRoomWallpaper' | 'setChatDrawerOpen' | 'setChatSearchOpen' | 'setChatToolModal' | 'setExpandedChatParticipantsRoomId' | 'setManagerRoomId' | 'setOpenChatContextMenuMsgId' | 'setOpenChatLocallyBlockedIds' | 'setOpenChatMeetupPin' | 'setOpenChatReplyTarget' | 'setOpenChatUploadingPhotos' | 'setOpenChatViewerMedia' | 'setPendingConfirm' | 'setShowMannerPicker' | 'setTgAttachTab' | 'setToolNoticeDraft' | 'setToolPollOpts' | 'setToolPollQ' | 'setToolSchDay' | 'setToolSchLoc' | 'setToolSchMax' | 'setToolSchMonth' | 'setToolSchTime' | 'setToolSchTitle' | 'setToolSchWeekday' | 'showMannerPicker' | 'startOpenChatVoiceRecording' | 'tgAttachTab' | 'toggleGroupMute' | 'toggleGroupPin' | 'toggleOpenChatReaction' | 'toolNoticeDraft' | 'toolPollOpts' | 'toolPollQ' | 'toolSchDay' | 'toolSchLoc' | 'toolSchMax' | 'toolSchMonth' | 'toolSchTime' | 'toolSchTitle' | 'toolSchWeekday' | 'uni' | 'userId' | 'wallpaperScope' | 'CHAT_DISPATCH_PHASE_PCT' | 'canShare' | 'closeImagePreview' | 'confirmImagePreview' | 'detailRoom' | 'handleApproveJoinRequest' | 'handleArchiveClub' | 'handleChangeMemberRole' | 'handleDeleteClub' | 'handleDirectJoin' | 'handleRejectJoinRequest' | 'handleRemoveMember' | 'handleSaveManagerSettings' | 'handleToggleClubInterest' | 'handleToggleEndSchedule' | 'handleToggleJoinSchedule' | 'imagePreviewTask' | 'isRemoteGroupUuid' | 'managerRoom' | 'manualRefreshGroups' | 'myFaculty' | 'myYear' | 'openRoomChat' | 'pendingConfirm' | 'roomCoverError' | 'setDetailRoomId' | 'setRemoteGroups' | 'setReportedGroupIds' | 'setRoomCoverError';
type OverlayValues = Partial<Record<OverlayKey, any>>;
type OverlayScope = 'chat' | 'late';

export function CampusGroupOverlays<T extends OverlayValues>({ scope, values }: { scope: OverlayScope; values: T }) {
  const { myAvatarUrl, myDoodleIdx, myName, saving, OPEN_CHAT_QUICK_REACTIONS, isRemoteGroupUuid, activeRoom, activeRoomSortedMessages, activeRoomPeerHints, activeRoomWallpaper, chatDrawerAsideRef, chatDrawerBackdropRef, chatDrawerOpen, chatDrawerSettingsRef, chatToolModal, chatToolSheet, drawerSwipeRef, expandedChatParticipantsRoomId, handleCreatePoll, handleCreateScheduleOrLightning, handleLeaveRoom, handleRateManner, handleSaveManagerSettings, handleSendOpenChatAttachment, handleUnsendOpenChatMessage, handleUpdateRoomCover, isClubManager, mutedGroupRoomIds, onBlockUser, onOpenMemberProfile, onShareToFeed, onToast, openChatComposerFocusRef, openChatContextMenuMsgId, openChatMeetupPin, openChatViewerMedia, openImagePreview, openOpenChatMediaBubble, pinnedGroupRoomIds, pinOpenChatMessageAsAnnouncement, remoteUserId, requestShareGroupInvite, resolvedOpenChatMediaMap, roomCoverUploading, roomWallpaperInputRef, scrollOpenChatToBottom, setActiveRoomId, setActiveRoomWallpaper, setChatDrawerOpen, setChatSearchOpen, setChatToolModal, setExpandedChatParticipantsRoomId, setManagerRoomId, setOpenChatContextMenuMsgId, setOpenChatLocallyBlockedIds, setOpenChatMeetupPin, setOpenChatReplyTarget, setOpenChatUploadingPhotos, setOpenChatViewerMedia, setPendingConfirm, setShowMannerPicker, setTgAttachTab, setToolNoticeDraft, setToolPollOpts, setToolPollQ, setToolSchDay, setToolSchLoc, setToolSchMax, setToolSchMonth, setToolSchTime, setToolSchTitle, setToolSchWeekday, showMannerPicker, startOpenChatVoiceRecording, tgAttachTab, toggleGroupMute, toggleGroupPin, toggleOpenChatReaction, toolNoticeDraft, toolPollOpts, toolPollQ, toolSchDay, toolSchLoc, toolSchMax, toolSchMonth, toolSchTime, toolSchTitle, toolSchWeekday, uni, userId, wallpaperScope, CHAT_DISPATCH_PHASE_PCT, canShare, closeImagePreview, confirmImagePreview, detailRoom, handleApproveJoinRequest, handleArchiveClub, handleChangeMemberRole, handleDeleteClub, handleDirectJoin, handleRejectJoinRequest, handleRemoveMember, handleToggleClubInterest, handleToggleEndSchedule, handleToggleJoinSchedule, imagePreviewTask, managerRoom, manualRefreshGroups, myFaculty, myYear, openRoomChat, pendingConfirm, roomCoverError, setDetailRoomId, setRemoteGroups, setReportedGroupIds, setRoomCoverError } = values;
  return (
    <>
      {scope === 'chat' && (
        <>
            {activeRoom.joined && !isGroupAutoArchived(activeRoom) && (
              <TelegramAttachSheetModal
                openTab={tgAttachTab}
                threadId={`group_${activeRoom.id}`}
                userId={remoteUserId}
                recentImages={activeRoom.messages
                  .filter((m: any) => m.mediaType === 'image' && Boolean(m.mediaUrl))
                  .map((m: any) => ({
                    id: m.id,
                    url: m.mediaUrl!,
                    fileName: m.fileName,
                  }))}
                recentFiles={activeRoom.messages
                  .filter(
                    (m: any) =>
                      Boolean(m.mediaUrl) &&
                      (m.mediaType === 'file' || m.mediaType === 'audio' || m.mediaType === 'video')
                  )
                  .map((m: any) => ({
                    id: m.id,
                    name: m.fileName || '添付ファイル',
                    size: m.fileSize ?? 0,
                    mimeType: m.mimeType || 'application/octet-stream',
                    mediaType: m.mediaType || 'file',
                    mediaUrl: m.mediaUrl,
                  }))}
                onChangeTab={setTgAttachTab}
                onSendAttachment={handleSendOpenChatAttachment}
                onBeginPhotoUploads={(items) => {
                  const targetRoomId = activeRoom.id;
                  setOpenChatUploadingPhotos((prev: any) => [
                    ...prev,
                    ...items.map((item: any) => ({ ...item, roomId: targetRoomId, progress: 0 })),
                  ]);
                  requestAnimationFrame(() => scrollOpenChatToBottom('smooth'));
                }}
                onPhotoUploadProgress={(id, progress) => {
                  setOpenChatUploadingPhotos((prev: any) =>
                    prev.map((p: any) => (p.id === id ? { ...p, progress: Math.max(p.progress, progress) } : p))
                  );
                }}
                onPhotoSending={(ids, pendingMessageId) => {
                  const idSet = new Set(ids);
                  setOpenChatUploadingPhotos((prev: any) =>
                    prev.map((p: any) =>
                      idSet.has(p.id)
                        ? { ...p, pendingMessageId, progress: Math.max(p.progress, CHAT_DISPATCH_PHASE_PCT) }
                        : p
                    )
                  );
                }}
                onEndPhotoUpload={(id: any) => {
                  setOpenChatUploadingPhotos((prev: any) => prev.filter((p: any) => p.id !== id));
                }}
                onStartVoiceRecording={() => void startOpenChatVoiceRecording()}
                onToast={onToast}
              />
            )}

            {openChatViewerMedia && (
              <ModalPortal>
                <ChatPhotoLightbox
                  items={openChatViewerMedia.items}
                  initialIndex={openChatViewerMedia.initialIndex}
                  onClose={() => setOpenChatViewerMedia(null)}
                />
              </ModalPortal>
            )}

            {openChatMeetupPin && (
              <div
                onClick={() => setOpenChatMeetupPin(null)}
                className="fixed inset-0 z-[85] kn-overlay-scrim flex items-center justify-center p-5 anim-fade"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-[330px] rounded-[var(--kn-radius-sheet)] bg-[var(--kn-surface)] p-5 shadow-[var(--kn-shadow-sheet)] space-y-3 anim-pop"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[var(--kn-text-primary)]">
                      <AppIcon name="pin" className="w-4 h-4" />
                      <span>待ち合わせ場所</span>
                    </span>
                    <button
                      type="button"
                      aria-label="閉じる"
                      onClick={() => setOpenChatMeetupPin(null)}
                      className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                    >
                      <AppIcon name="close" className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{openChatMeetupPin.label}</div>
                  <div className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                    {openChatMeetupPin.lat.toFixed(5)}, {openChatMeetupPin.lng.toFixed(5)}
                  </div>
                  <a
                    href={`https://maps.google.com/?q=${openChatMeetupPin.lat},${openChatMeetupPin.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] py-2.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold flex items-center justify-center gap-1.5 kn-press smooth-tap"
                  >
                    <AppIcon name="map" className="w-4 h-4" />
                    <span>Googleマップで開く</span>
                  </a>
                </div>
              </div>
            )}

            {openChatContextMenuMsgId && (() => {
              const msg = activeRoomSortedMessages.find((item: any) => item.id === openChatContextMenuMsgId);
              if (!msg) return null;
              const actions: ChatContextMenuAction[] = [
                {
                  key: 'reply',
                  label: '返信',
                  icon: 'reply' as const,
                  onClick: () => {
                    setOpenChatReplyTarget(msg);
                    setOpenChatContextMenuMsgId(null);
                    openChatComposerFocusRef.current?.();
                  },
                },
                ...(isClubManager(activeRoom)
                  ? [
                      {
                        key: 'announce',
                        label: 'お知らせに固定',
                        icon: 'pin' as const,
                        onClick: () => pinOpenChatMessageAsAnnouncement(msg),
                      },
                    ]
                  : []),
                ...(msg.isMe && msg.msgType !== 'system' && msg.deliveryStatus !== 'sending' && handleUnsendOpenChatMessage
                  ? [
                      {
                        key: 'unsend',
                        label: '送信を取り消す',
                        icon: 'unsend' as const,
                        tone: 'danger' as const,
                        onClick: async () => {
                          setOpenChatContextMenuMsgId(null);
                          await handleUnsendOpenChatMessage(activeRoom, msg);
                        },
                      },
                    ]
                  : []),
                ...(!msg.isMe && msg.senderId && remoteUserId
                  ? [
                      {
                        key: 'report',
                        label: '通報する',
                        icon: 'report' as const,
                        tone: 'danger' as const,
                        onClick: async () => {
                          try {
                            await submitChatSafetyReport({
                              reporterId: remoteUserId,
                              targetUserId: msg.senderId!,
                              universityId: getUniversityId(uni),
                              messageId: msg.id,
                              messageText: msg.text,
                            });
                            setOpenChatContextMenuMsgId(null);
                          } catch (error) {
                            onToast?.(error instanceof Error ? error.message : '通報に失敗しました');
                          }
                        },
                      },
                      {
                        key: 'block',
                        label: 'ブロックする',
                        icon: 'block' as const,
                        tone: 'danger' as const,
                        onClick: async () => {
                          try {
                            if (onBlockUser) await onBlockUser(msg.senderId!, msg.senderName);
                            else await blockAuthorRemote(remoteUserId, getUniversityId(uni), msg.senderName, msg.senderId);
                            setOpenChatLocallyBlockedIds((prev: any) =>
                              prev.includes(msg.senderId!) ? prev : [...prev, msg.senderId!]
                            );
                            setOpenChatContextMenuMsgId(null);
                          } catch (error) {
                            onToast?.(error instanceof Error ? error.message : 'ブロックに失敗しました');
                          }
                        },
                      },
                    ]
                  : []),
              ];
              const copyableText =
                msg.text && !msg.text.startsWith('[写真') && msg.text !== 'メディアを送信しました'
                  ? msg.text
                  : '';
              return (
                <ChatMessageContextMenu
                  open
                  isMe={msg.isMe}
                  timestamp={msg.time || undefined}
                  reactions={OPEN_CHAT_QUICK_REACTIONS}
                  activeReaction={msg.myReaction}
                  onSelectReaction={(em) => {
                    toggleOpenChatReaction(msg.id, em);
                    setOpenChatContextMenuMsgId(null);
                  }}
                  copyText={copyableText}
                  actions={actions}
                  dataAttr={{ 'data-openchat-context-menu': 'true' }}
                  onToast={onToast}
                  onClose={() => setOpenChatContextMenuMsgId(null)}
                />
              );
            })()}
            {/* Chat Room Slide-Over Drawer (☰ / Swipe): Always mounted inside activeRoom for 120fps GPU slide */}
            <div
              data-chat-drawer="group"
              aria-hidden={!chatDrawerOpen}
              className={`absolute inset-0 z-20 flex justify-end transition-opacity duration-300 ${
                chatDrawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <div
                ref={chatDrawerBackdropRef}
                onClick={() => {
                  setChatDrawerOpen(false);
                }}
                className="absolute inset-0 kn-overlay-scrim transition-opacity duration-300"
              />
              <aside
                ref={chatDrawerAsideRef}
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (t) {
                    drawerSwipeRef.current = { x: t.clientX, y: t.clientY, dx: 0, t0: Date.now(), active: true, dragging: false };
                  }
                }}
                onTouchMove={(e) => {
                  const sw = drawerSwipeRef.current;
                  if (!sw.active) return;
                  const t = e.touches[0];
                  if (!t) return;
                  const dx = t.clientX - sw.x;
                  const dy = t.clientY - sw.y;
                  if (!sw.dragging) {
                    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                    if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                      sw.dragging = true;
                      sw.t0 = Date.now();
                    } else {
                      sw.active = false;
                      return;
                    }
                  }
                  sw.dx = Math.max(0, dx);
                  const aside = chatDrawerAsideRef.current;
                  const backdrop = chatDrawerBackdropRef.current;
                  if (aside) {
                    aside.parentElement?.classList.add('kn-dragging-drawer');
          aside.style.transition = 'none';
                    aside.style.transform = `translate3d(${sw.dx}px, 0, 0)`;
                  }
                  if (backdrop) {
                    const w = aside?.offsetWidth || 300;
                    backdrop.style.transition = 'none';
                    backdrop.style.opacity = String(Math.max(0, 1 - sw.dx / w));
                  }
                }}
                onTouchEnd={(e) => {
                  const sw = drawerSwipeRef.current;
                  if (!sw.active) return;
                  const wasDragging = sw.dragging;
                  sw.active = false;
                  sw.dragging = false;
                  const t = e.changedTouches[0];
                  const dx = t ? t.clientX - sw.x : sw.dx;
                  const dy = t ? t.clientY - sw.y : 0;
                  const velocity = Math.abs(dx) / Math.max(1, Date.now() - sw.t0);
                  const fastFlick = dx > 24 && velocity >= 0.32;
                  const aside = chatDrawerAsideRef.current;
                  const backdrop = chatDrawerBackdropRef.current;
                  if (aside) {
                    aside.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                    aside.parentElement?.classList.remove('kn-dragging-drawer');
          aside.style.transform = chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)';
                  }
                  if (backdrop) {
                    backdrop.style.transition = '';
                    backdrop.style.opacity = '';
                  }
                  if ((wasDragging && (dx > 44 || fastFlick)) || (!wasDragging && dx > 44 && Math.abs(dx) > Math.abs(dy) * 1.2)) {
                    setChatDrawerOpen(false);
                  }
                }}
                onTouchCancel={() => {
                  drawerSwipeRef.current.active = false;
                  drawerSwipeRef.current.dragging = false;
                  if (chatDrawerAsideRef.current) {
                    chatDrawerAsideRef.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
                    chatDrawerAsideRef.current.parentElement?.classList.remove('kn-dragging-drawer');
                    chatDrawerAsideRef.current.style.transform = 'translate3d(0%, 0, 0)';
                  }
                  if (chatDrawerBackdropRef.current) {
                    chatDrawerBackdropRef.current.style.transition = '';
                    chatDrawerBackdropRef.current.style.opacity = '';
                  }
                }}
                style={{
                  transform: chatDrawerOpen ? 'translate3d(0%, 0, 0)' : 'translate3d(100%, 0, 0)',
                  transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                }}
                  className="relative z-10 w-[86%] max-w-[348px] h-full bg-[var(--kn-bg)] flex flex-col shadow-[-10px_0_34px_rgba(25,31,40,0.14)]"
              >
                <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
                  <button type="button" aria-label="閉じる" onClick={() => setChatDrawerOpen(false)} className="w-9 h-9 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center kn-press smooth-tap">
                    <AppIcon name="chevronLeft" className="w-5 h-5" />
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={mutedGroupRoomIds.includes(activeRoom.id) ? '通知をオンにする' : '通知をオフにする'}
                      aria-pressed={!mutedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => toggleGroupMute(activeRoom.id)}
                      className={`w-9 h-9 rounded-full hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center kn-press smooth-tap ${mutedGroupRoomIds.includes(activeRoom.id) ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-brand)]'}`}
                    >
                      <AppIcon name="bell" className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="グループ設定を開く"
                      onClick={() => chatDrawerSettingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="w-9 h-9 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center kn-press smooth-tap"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
                        <circle cx="12" cy="12" r="3" />
                        <path d="m19.4 15 .1.1 1.4 1.1-1.5 2.6-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-3l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.5-2.6 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.1 1.5-2.6 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h3l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.5 2.6-1.4 1.1a7 7 0 0 1 0 1.9Z" />
                      </svg>
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto no-scrollbar px-3 py-2 space-y-3">
                  <div className="p-3.5 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)]">
                    <div className="flex flex-col items-center gap-2 min-w-0 text-center">
                      <GroupAvatarTile
                        memberNames={activeRoom.memberNames}
                        members={activeRoom.members}
                        category={activeRoom.category}
                        coverImageUrl={activeRoom.coverImageUrl}
                        myName={myName}
                        myDoodleIdx={myDoodleIdx}
                        myAvatarUrl={myAvatarUrl}
                        compact
                        showBadge={false}
                      />
                      <div className="min-w-0 w-full">
                        <div className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">{activeRoom.title}</div>
                        <div className="text-[12px] text-[var(--kn-text-muted)] truncate">{activeRoom.campusSpot || activeRoom.category}</div>
                      </div>
                    </div>
                  </div>
                  {isClubManager(activeRoom) && (
                    <button
                      type="button"
                      onClick={() => {
                        setChatDrawerOpen(false);
                        setManagerRoomId(activeRoom.id);
                      }}
                      className="w-full p-3.5 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] text-left space-y-2 kn-press smooth-tap"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-[14px] font-bold text-[var(--kn-text-primary)]">
                          <AppIcon name="shield" className="w-4 h-4 text-[var(--kn-brand)] shrink-0" />
                          <span>マネージャー管理</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          {(activeRoom.pendingRequests?.length ?? 0) > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] font-num tabular-nums text-[11px] font-bold leading-none">
                              申請 {activeRoom.pendingRequests?.length}
                            </span>
                          )}
                          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-semibold">
                        <span
                          className={`px-2 py-0.5 rounded-full ${
                            activeRoom.recruitmentClosed
                              ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                              : 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
                          }`}
                        >
                          {activeRoom.recruitmentClosed ? '募集停止中' : '募集中'}
                        </span>
                        {activeRoom.joinApprovalRequired && (
                          <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                            承認制
                          </span>
                        )}
                        <span className="font-num tabular-nums text-[var(--kn-text-muted)]">
                          メンバー {Math.max(activeRoom.memberNames.length, activeRoom.members?.length ?? 0)}
                          {activeRoom.isUnlimited || activeRoom.maxMembers === 0 ? '名' : `/${activeRoom.maxMembers}名`}
                        </span>
                      </div>
                    </button>
                  )}
                  <section className="p-3.5 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)]">共有メディア</h3>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </div>
                    {activeRoomSortedMessages.some((message: any) => message.mediaType === 'image' && Boolean(message.mediaUrl)) ? (
                      <div className="grid grid-cols-4 gap-1.5">
                        {activeRoomSortedMessages.filter((message: any) => message.mediaType === 'image' && Boolean(message.mediaUrl)).slice(-4).reverse().map((message: any) => {
                          const drawerImageUrl = resolveChatMediaDisplayUrl(message.mediaUrl, resolvedOpenChatMediaMap);
                          return (
                            <button key={message.id} type="button" aria-label="共有写真を見る" onClick={() => { setChatDrawerOpen(false); void openOpenChatMediaBubble(message); }} className="aspect-square min-w-0 overflow-hidden rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] kn-press smooth-tap">
                              {drawerImageUrl ? (
                                <Image src={drawerImageUrl} alt={message.fileName || '共有写真'} width={120} height={120} unoptimized className="h-full w-full object-cover" />
                              ) : (
                                <div className="h-full w-full flex items-center justify-center text-[11px] text-[var(--kn-text-muted)]">画像</div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="py-2 text-center text-[12px] text-[var(--kn-text-muted)]">共有された写真はありません</p>
                    )}
                  </section>
                  <section className="p-3.5 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)]">今後の日程</h3>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </div>
                    {(activeRoom.schedules ?? []).filter((schedule: any) => schedule.status === 'open').length ? (
                      <div className="space-y-2">
                        {(activeRoom.schedules ?? []).filter((schedule: any) => schedule.status === 'open').slice(0, 2).map((schedule: any) => (
                          <div key={schedule.id} className="rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] p-2.5 min-w-0">
                            <div className="truncate text-[12px] font-semibold text-[var(--kn-text-primary)]">{schedule.title}</div>
                            <div className="truncate font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">{schedule.dateMonth}{schedule.dateDay}日({schedule.dateWeekday}) · {schedule.timeLabel}</div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="py-1 text-center text-[12px] text-[var(--kn-text-muted)]">今後の日程はありません</p>}
                    <button type="button" disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)} onClick={() => { setToolSchTitle(''); setToolSchLoc(''); setChatDrawerOpen(false); setChatToolModal('schedule'); }} className="w-full min-h-[44px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] px-3 py-3 text-[13px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press smooth-tap disabled:opacity-50">＋ 日程を作成</button>
                  </section>
                  <section className="p-3.5 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)]">進行中の投票</h3>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </div>
                    {(activeRoom.polls ?? []).filter((poll: any) => !poll.closed).length ? (
                      <div className="space-y-2">
                        {(activeRoom.polls ?? []).filter((poll: any) => !poll.closed).slice(0, 2).map((poll: any) => (
                          <div key={poll.id} className="rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] p-2.5 min-w-0 text-[12px] font-semibold text-[var(--kn-text-primary)] break-words">{poll.question}</div>
                        ))}
                      </div>
                    ) : <p className="py-1 text-center text-[12px] text-[var(--kn-text-muted)]">進行中の投票はありません</p>}
                    <button type="button" disabled={!activeRoom.joined || isGroupAutoArchived(activeRoom)} onClick={() => { setToolPollQ(''); setToolPollOpts(['', '', '']); setChatDrawerOpen(false); setChatToolModal('poll'); }} className="w-full min-h-[44px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] px-3 py-3 text-[13px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press smooth-tap disabled:opacity-50">＋ 投票を作成</button>
                  </section>
                  <div ref={chatDrawerSettingsRef} className="p-3.5 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)] space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">トーク設定</div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!mutedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => toggleGroupMute(activeRoom.id)}
                      className="w-full min-h-[44px] py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between kn-press smooth-tap"
                    >
                      <span>通知設定</span>
                      <span className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${mutedGroupRoomIds.includes(activeRoom.id) ? 'bg-[var(--kn-surface-hover)]' : 'bg-[var(--kn-switch-on)]'}`}>
                        <span className={`w-[22px] h-[22px] rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${mutedGroupRoomIds.includes(activeRoom.id) ? 'translate-x-0' : 'translate-x-[18px]'}`} />
                      </span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={pinnedGroupRoomIds.includes(activeRoom.id)}
                      onClick={() => toggleGroupPin(activeRoom.id)}
                      className="w-full min-h-[44px] py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between kn-press smooth-tap"
                    >
                      <span>ピン留め</span>
                      <span className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors shrink-0 ${pinnedGroupRoomIds.includes(activeRoom.id) ? 'bg-[var(--kn-switch-on)]' : 'bg-[var(--kn-surface-hover)]'}`}>
                        <span className={`w-[22px] h-[22px] rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${pinnedGroupRoomIds.includes(activeRoom.id) ? 'translate-x-[18px]' : 'translate-x-0'}`} />
                      </span>
                    </button>
                    {activeRoom.joined && !isGroupAutoArchived(activeRoom) && onShareToFeed && (
                      <button
                        type="button"
                        onClick={() => {
                          setChatDrawerOpen(false);
                          setActiveRoomId(null);
                          onShareToFeed(activeRoom);
                        }}
                        className="w-full min-h-[44px] py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between kn-press smooth-tap"
                      >
                        <span className="inline-flex items-center gap-2">
                          <span>フィードに共有</span>
                        </span>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setChatDrawerOpen(false);
                        requestShareGroupInvite(activeRoom);
                      }}
                      className="w-full min-h-[44px] py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between kn-press smooth-tap"
                    >
                      <span>友だちに共有</span><AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                    </button>
                    <WallpaperChoices scope={wallpaperScope} room={activeRoom.id} value={activeRoomWallpaper} change={setActiveRoomWallpaper} toast={onToast} defaultBackground={DEFAULT_GROUP_CHAT_BACKGROUND} />
                    <button type="button" onClick={() => roomWallpaperInputRef.current?.click()} className="w-full min-h-[44px] py-3 text-[14px] font-semibold text-[var(--kn-text-primary)] flex items-center justify-between kn-press smooth-tap">
                      <span>トーク背景を変更</span>
                      <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--kn-text-secondary)]">{backgroundName(activeRoomWallpaper ?? DEFAULT_GROUP_CHAT_BACKGROUND)}<AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" /></span>
                    </button>
                    {activeRoomWallpaper && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!saveChatWallpaper(wallpaperScope, activeRoom.id, null)) { onToast?.('背景を保存できませんでした'); return; }
                          setActiveRoomWallpaper(null);
                        }}
                        className="w-full min-h-[36px] py-2 text-left text-[12px] font-semibold text-[var(--kn-text-secondary)] kn-press smooth-tap"
                      >
                        背景をデフォルトに戻す
                      </button>
                    )}
                  </div>

                  {/* Quick Shortcuts Grid — Always Even 2-Col Pairs */}
                  <div className="p-3.5 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)] space-y-2">
                    <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">ショートカット</div>
                    <input
                      ref={roomWallpaperInputRef}
                      type="file"
                      accept={UNIVERSAL_IMAGE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !activeRoom) return;
                        void openImagePreview(
                          file,
                          async (edited: any) => {
                            try {
                              const dataUrl = await processChatWallpaperFile(edited[0]);
                              if (!saveChatWallpaper(wallpaperScope, activeRoom.id, dataUrl)) { onToast?.('背景を保存できませんでした'); return; }
                              setActiveRoomWallpaper(dataUrl);
                            } catch {
                              onToast?.('画像の読み込みに失敗しました');
                            }
                          },
                          {
                            title: 'トーク背景の調整',
                            defaultAspect: 'original',
                            defaultMaxSide: 1280,
                          }
                        );
                      }}
                    />
                    {(() => {
                      const tileButtons: React.ReactNode[] = [];
                      if (!activeRoom.isHost && activeRoom.joined) {
                        tileButtons.push(
                          <button
                            key="manner"
                            type="button"
                            disabled={Boolean(activeRoom.ratedByMe)}
                            onClick={() => setShowMannerPicker((v: any) => !v)}
                            className="min-h-[40px] px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] disabled:opacity-45 text-left flex items-center justify-between transition kn-press smooth-tap"
                          >
                            <span className="truncate">{activeRoom.ratedByMe ? 'マナー評価済' : 'マナー評価'}</span>
                            <AppIcon name="star" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] shrink-0" />
                          </button>
                        );
                      }
                      if (isClubManager(activeRoom) && !isGroupAutoArchived(activeRoom)) {
                        tileButtons.push(
                          <label
                            key="cover"
                            className="min-h-[40px] px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] cursor-pointer flex items-center justify-between transition kn-press smooth-tap"
                          >
                            <span className="truncate">{roomCoverUploading ? '変更中...' : '代表画像を変更'}</span>
                            <AppIcon name="camera" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] shrink-0" />
                            <input
                              type="file"
                              accept={UNIVERSAL_IMAGE_ACCEPT}
                              disabled={roomCoverUploading || saving}
                              onChange={(e) => {
                                const f = e.target.files?.[0] ?? null;
                                e.target.value = '';
                                if (f) handleUpdateRoomCover(activeRoom, f);
                              }}
                              className="hidden"
                            />
                          </label>
                        );
                      }
                      if (tileButtons.length % 2 === 1) {
                        tileButtons.push(
                          <button
                            key="search-chat"
                            type="button"
                            onClick={() => {
                              setChatDrawerOpen(false);
                              setChatSearchOpen(true);
                            }}
                            className="min-h-[40px] px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] text-left flex items-center justify-between transition kn-press smooth-tap"
                          >
                            <span className="truncate">トーク内検索</span>
                            <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] shrink-0" />
                          </button>
                        );
                      }
                      return <div className="grid grid-cols-2 gap-2">{tileButtons}</div>;
                    })()}

                    {showMannerPicker && !activeRoom.ratedByMe && (
                      <div className="pt-1 flex flex-wrap gap-1.5 anim-fade">
                        {MANNER_FEEDBACK_OPTIONS.map((opt: any) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleRateManner(activeRoom.id, opt.id)}
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold transition kn-press smooth-tap ${
                              opt.positive
                                ? 'bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {(() => {
                    const chatParticipants: Array<{ id: string; name: string; doodleIdx?: number; avatarUrl?: string | null; campusMeta: string; role: ClubMemberRole }> = (activeRoom.members && activeRoom.members.length > 0
                      ? activeRoom.members
                      : activeRoom.memberNames.map((name: any, index: any) => ({
                          id: `chat_member_${index}`,
                          name,
                          avatarUrl: null,
                          campusMeta: '在学生',
                          role: (index === 0 ? 'manager' : 'member') as ClubMemberRole,
                        }))
                    ).slice();
                    const roomMyName = myName.trim() || activeRoom.myClubProfile?.nickname.trim() || 'あなた';
                    const selfAliases = new Set([myName.trim(), activeRoom.myClubProfile?.nickname.trim()].filter(Boolean));
                    const selfIsInMembership = chatParticipants.some(
                      (member) => selfAliases.has(member.name) || (remoteUserId && member.id === remoteUserId)
                    );
                    if (!selfIsInMembership && activeRoom.joined) {
                      chatParticipants.unshift({
                        id: 'chat_self',
                        name: roomMyName,
                        avatarUrl: myAvatarUrl,
                        campusMeta: '自分',
                        role: 'member' as ClubMemberRole,
                      });
                    }
                    const expanded = expandedChatParticipantsRoomId === activeRoom.id;
                    const visibleParticipants = expanded ? chatParticipants : chatParticipants.slice(0, 6);
                    return (
                      <section className="p-3.5 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)] space-y-2.5" aria-label="参加メンバー">
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-semibold text-[var(--kn-text-primary)]">メンバー <span className="font-num tabular-nums">{chatParticipants.length}</span></span>
                          {isClubManager(activeRoom) && (
                            <span className="inline-flex items-center rounded-[5px] bg-[var(--kn-brand)] px-2 py-0.5 text-[11px] font-bold text-[var(--kn-brand-ink)]">マネージャー</span>
                          )}
                        </div>
                        <div className="divide-y divide-[var(--kn-bg)] rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] overflow-hidden px-1">
                          {visibleParticipants.map((member) => {
                            const isSelf = selfAliases.has(member.name) || member.name === roomMyName || Boolean(remoteUserId && member.id === remoteUserId);
                            const avatar = isSelf
                              ? { doodleIdx: myDoodleIdx, photoUrl: myAvatarUrl }
                              : resolveCampusMemberAvatar(
                                  member.name,
                                  myName,
                                  myDoodleIdx,
                                  myAvatarUrl,
                                  activeRoomPeerHints,
                                  { id: member.id, doodleIdx: member.doodleIdx, avatarUrl: member.avatarUrl }
                                );
                            return (
                              <button
                                key={member.id}
                                type="button"
                                disabled={!onOpenMemberProfile || !member.id}
                                onClick={() => {
                                  if (onOpenMemberProfile) {
                                    setChatDrawerOpen(false);
                                    onOpenMemberProfile(member.id, isSelf ? roomMyName : member.name, {
                                      id: member.id,
                                      name: isSelf ? roomMyName : member.name,
                                      avatarUrl: member.avatarUrl ?? avatar.photoUrl ?? null,
                                      doodleIdx: avatar.doodleIdx,
                                      campusMeta: member.campusMeta,
                                      intro: activeRoom.members?.find((m: { id: string; intro?: string }) => m.id === member.id)?.intro,
                                      role: member.role,
                                      isSelf,
                                      groupTitle: activeRoom.title,
                                    });
                                  }
                                }}
                                className="w-full flex items-center gap-2.5 px-2.5 py-2.5 text-left hover:bg-[var(--kn-surface-subtle)] disabled:hover:bg-transparent transition-colors kn-press"
                              >
                                <UserAvatar doodleIdx={avatar.doodleIdx} customPhotoUrl={member.avatarUrl ?? avatar.photoUrl} sizeClass="w-9 h-9" />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-[13px] font-bold text-[var(--kn-text-primary)]">{isSelf ? roomMyName : member.name}</span>
                                    {isSelf && <span className="shrink-0 kn-tag bg-[var(--kn-surface-subtle)] px-1.5 py-0.5 text-[var(--kn-text-secondary)]">自分</span>}
                                    {member.role === 'manager' && <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[11px] font-semibold leading-none shrink-0">マネージャー</span>}
                                    {member.role === 'sub_manager' && <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--kn-badge-yellow-bg)] text-[var(--kn-badge-yellow-ink)] text-[11px] font-semibold leading-none shrink-0">副マネージャー</span>}
                                  </div>
                                  <div className="truncate text-[11px] text-[var(--kn-text-muted)]">{member.campusMeta}</div>
                                </div>
                                <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
                              </button>
                            );
                          })}
                        </div>
                        {chatParticipants.length > 6 && (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedChatParticipantsRoomId(expanded ? null : activeRoom.id)}
                            className="w-full min-h-[36px] py-1.5 text-[12px] font-semibold text-[var(--kn-text-muted)] kn-press smooth-tap"
                          >
                            {expanded ? '閉じる' : 'メンバーをすべて表示'}
                          </button>
                        )}
                      </section>
                    );
                  })()}
                </div>

                {activeRoom.joined && (
                  <div className="p-3 shrink-0 mx-3 mb-3 rounded-[var(--kn-radius-card)] border-0 shadow-none bg-[var(--kn-surface)]">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setChatDrawerOpen(false);
                        setPendingConfirm({
                          title: 'グループから退出しますか？',
                          message: `「${activeRoom.title}」から退出します。あとから再参加できます。`,
                          confirmLabel: '退出する',
                          danger: true,
                          onConfirm: () => {
                            setPendingConfirm(null);
                            handleLeaveRoom(activeRoom.id);
                          },
                        });
                      }}
                      className="w-full min-h-[44px] py-3 rounded-[var(--kn-radius-xs)] text-[13px] font-bold text-[var(--kn-status-danger)] hover:bg-[var(--kn-badge-pink-bg)] transition kn-press smooth-tap"
                    >
                      グループから退出
                    </button>
                  </div>
                )}
              </aside>
            </div>

            {/* Chat Action Tool Bottom Sheet (Schedule / Lightning / Poll / Manager Notice) */}
            {chatToolModal && (
              <div ref={chatToolSheet.overlayRef} className={getExpandableSheetOverlayClass(chatToolSheet.isFullscreen, 'z-30')}>
                <div
                  onClick={chatToolSheet.animateClose}
                  className="absolute inset-0 kn-overlay-scrim anim-fade"
                />
                <div
                  ref={chatToolSheet.sheetRef}
                  {...chatToolSheet.bodyHandlers}
                  className={`${getExpandableSheetFrameClass(chatToolSheet.isFullscreen, chatToolSheet.hasSheetInteracted, 'h-[76dvh]')} shadow-[var(--kn-shadow-sheet)]`}
                >
                  <div
                    ref={chatToolSheet.headerDragZoneRef}
                    {...chatToolSheet.headerHandlers}
                    className="px-5 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
                  >
                    <SheetGrabberBar grabberProps={chatToolSheet.grabberProps} isFullscreen={chatToolSheet.isFullscreen} />
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-[16px] font-bold text-[var(--kn-text-primary)] tracking-tight">
                        {chatToolModal === 'lightning'
                          ? '突発集合を立てる'
                          : chatToolModal === 'schedule'
                            ? '新しい日程を作る'
                            : chatToolModal === 'poll'
                              ? 'グループ投票を作成'
                              : isClubManager(activeRoom)
                                ? 'マネージャーお知らせ'
                                : 'グループのお知らせ'}
                      </h4>
                      <button
                        type="button"
                        aria-label="閉じる"
                        onClick={chatToolSheet.animateClose}
                        className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                      >
                        <AppIcon name="close" className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div
                    ref={chatToolSheet.scrollRef}
                    className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 py-4 flex flex-col gap-4 ${
                      chatToolSheet.isFullscreen ? 'pb-5' : 'safe-sheet-pb'
                    }`}
                  >

                  {(chatToolModal === 'schedule' || chatToolModal === 'lightning') && (
                    <div className="flex-1 flex flex-col gap-4">
                      <ScheduleFormFields
                        title={toolSchTitle}
                        onChangeTitle={setToolSchTitle}
                        titlePlaceholder="タイトル"
                        dateMonth={toolSchMonth}
                        onChangeDateMonth={setToolSchMonth}
                        dateDay={toolSchDay}
                        onChangeDateDay={setToolSchDay}
                        dateWeekday={toolSchWeekday}
                        onChangeDateWeekday={setToolSchWeekday}
                        timeLabel={toolSchTime}
                        onChangeTimeLabel={setToolSchTime}
                        maxParticipants={toolSchMax}
                        onChangeMaxParticipants={setToolSchMax}
                        location={toolSchLoc}
                        onChangeLocation={setToolSchLoc}
                      />
                      <button
                        type="button"
                        disabled={!toolSchTitle.trim()}
                        onClick={() => {
                          handleCreateScheduleOrLightning(
                            activeRoom,
                            {
                              title: toolSchTitle.trim(),
                              dateMonth: toolSchMonth,
                              dateDay: toolSchDay,
                              dateWeekday: toolSchWeekday,
                              timeLabel: toolSchTime.trim() || '時間相談',
                              location: toolSchLoc.trim() || activeRoom.campusSpot,
                              maxParticipants: toolSchMax,
                              kind: chatToolModal === 'lightning' ? 'lightning' : 'schedule',
                            },
                            true
                          );
                          setChatToolModal(null);
                        }}
                        className="mt-auto shrink-0 w-full h-[50px] rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:bg-[var(--kn-surface-subtle)] disabled:text-[var(--kn-text-muted)] kn-press smooth-tap"
                      >
                        トークに投稿して募集する
                      </button>
                    </div>
                  )}

                  {chatToolModal === 'poll' && (
                    <div className="flex-1 flex flex-col gap-3">
                      <input
                        type="text"
                        maxLength={60}
                        value={toolPollQ}
                        onChange={(e) => setToolPollQ(e.target.value)}
                        placeholder="質問を入力"
                        className={`w-full rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-4 font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition ${
                          chatToolSheet.isFullscreen ? 'py-3.5 text-[15px]' : 'py-2.5 text-[13px]'
                        }`}
                      />
                      <div className="space-y-2">
                        {toolPollOpts.map((opt: any, idx: any) => (
                          <input
                            key={idx}
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setToolPollOpts((prev: any) =>
                                prev.map((v: any, i: any) => (i === idx ? e.target.value : v))
                              )
                            }
                            placeholder={`選択肢 ${idx + 1}`}
                            className={`w-full rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] px-3.5 text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] transition ${
                              chatToolSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
                            }`}
                          />
                        ))}
                        {toolPollOpts.length < 5 && (
                          <button
                            type="button"
                            onClick={() => setToolPollOpts((prev: any) => [...prev, ''])}
                            className="text-[12px] font-bold text-[var(--kn-link)] hover:underline px-1 kn-press smooth-tap"
                          >
                            ＋ 選択肢を追加
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!toolPollQ.trim() || toolPollOpts.filter((o: any) => o.trim()).length < 2}
                        onClick={() => {
                          handleCreatePoll(activeRoom, toolPollQ, toolPollOpts);
                          setChatToolModal(null);
                        }}
                        className="mt-auto shrink-0 w-full h-[50px] rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:opacity-40 kn-press smooth-tap"
                      >
                        投票をトークに送信
                      </button>
                    </div>
                  )}

                  {chatToolModal === 'notice' && (
                    isClubManager(activeRoom) ? (
                      <div className="flex-1 flex flex-col gap-3">
                        <textarea
                          rows={chatToolSheet.isFullscreen ? 10 : 4}
                          maxLength={220}
                          value={toolNoticeDraft}
                          onChange={(e) => setToolNoticeDraft(e.target.value)}
                          placeholder="お知らせを入力"
                          className={`w-full rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] p-4 text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] resize-none transition ${
                            chatToolSheet.isFullscreen ? 'flex-1 min-h-[200px] text-[15px] leading-relaxed' : 'text-[13px]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            handleSaveManagerSettings(activeRoom, {
                              title: activeRoom.title,
                              description: activeRoom.description,
                              campusSpot: activeRoom.campusSpot,
                              targetConditionLabel: activeRoom.targetConditionLabel || '全学部歓迎',
                              maxMembers: activeRoom.maxMembers,
                              isUnlimited: Boolean(activeRoom.isUnlimited || activeRoom.maxMembers === 0),
                              joinApprovalRequired: Boolean(activeRoom.joinApprovalRequired),
                              recruitmentClosed: Boolean(activeRoom.recruitmentClosed),
                              pinnedAnnouncement: toolNoticeDraft.trim() || null,
                              circleBadge: activeRoom.circleBadge ?? null,
                            });
                            setChatToolModal(null);
                          }}
                          className="mt-auto shrink-0 w-full h-[50px] rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold kn-press smooth-tap"
                        >
                          お知らせを固定保存する
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] border-0 text-[13px] text-[var(--kn-text-primary)] leading-relaxed whitespace-pre-wrap break-words">
                          {activeRoom.pinnedAnnouncement?.trim() || '現在、固定されたお知らせはありません。'}
                        </div>
                        <button
                          type="button"
                          onClick={() => setChatToolModal(null)}
                          className="w-full min-h-[44px] py-2.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold kn-press smooth-tap"
                        >
                          閉じる
                        </button>
                      </div>
                    )
                  )}
                  </div>
                </div>
              </div>
            )}
        </>
      )}
      {scope === 'late' && (
        <>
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
        </>
      )}
    </>
  );
}
