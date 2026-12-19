'use client';

import { ClubDetailView } from '@/components/koma/ClubDetailView';
import { ClubManagerModal } from '@/components/koma/ClubManagerModal';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { ModalPortal } from '@/components/ModalPortal';
import { campusGroupError, reportCampusGroup } from '@/lib/campusGroupService';

type DetailModalKey = 'canShare' | 'closeImagePreview' | 'confirmImagePreview' | 'coverUploading' | 'detailRoom' | 'handleApproveJoinRequest' | 'handleArchiveClub' | 'handleChangeMemberRole' | 'handleCreateScheduleOrLightning' | 'handleDeleteClub' | 'handleDirectJoin' | 'handleLeaveRoom' | 'handleRejectJoinRequest' | 'handleRemoveMember' | 'handleSaveManagerSettings' | 'handleToggleClubInterest' | 'handleToggleEndSchedule' | 'handleToggleJoinSchedule' | 'handleUpdateRoomCover' | 'imagePreviewTask' | 'isClubManager' | 'isRemoteGroupUuid' | 'managerRoom' | 'manualRefreshGroups' | 'myAvatarUrl' | 'myDoodleIdx' | 'myFaculty' | 'myName' | 'myYear' | 'onOpenMemberProfile' | 'onToast' | 'openRoomChat' | 'pendingConfirm' | 'remoteUserId' | 'requestShareGroupInvite' | 'roomCoverError' | 'roomCoverUploading' | 'saving' | 'setDetailRoomId' | 'setManagerRoomId' | 'setPendingConfirm' | 'setRemoteGroups' | 'setReportedGroupIds' | 'setRoomCoverError';
type DetailModalValues = Partial<Record<DetailModalKey, any>>;

interface CampusGroupDetailModalProps<T extends DetailModalValues> {
  values: T;
}

export function CampusGroupDetailModal<T extends DetailModalValues>({ values }: CampusGroupDetailModalProps<T>) {
  const { canShare, closeImagePreview, confirmImagePreview, coverUploading, detailRoom, handleApproveJoinRequest, handleArchiveClub, handleChangeMemberRole, handleCreateScheduleOrLightning, handleDeleteClub, handleDirectJoin, handleLeaveRoom, handleRejectJoinRequest, handleRemoveMember, handleSaveManagerSettings, handleToggleClubInterest, handleToggleEndSchedule, handleToggleJoinSchedule, handleUpdateRoomCover, imagePreviewTask, isClubManager, isRemoteGroupUuid, managerRoom, manualRefreshGroups, myAvatarUrl, myDoodleIdx, myFaculty, myName, myYear, onOpenMemberProfile, onToast, openRoomChat, remoteUserId, requestShareGroupInvite, roomCoverError, roomCoverUploading, saving, setDetailRoomId, setManagerRoomId, setPendingConfirm, setRemoteGroups, setReportedGroupIds, setRoomCoverError } = values;
  return (
    <>
      {/* Slim 3-Section Club Home / Detail View */}
      {detailRoom && (
        <ModalPortal>
          <ClubDetailView
            room={detailRoom}
            myName={myName}
            myFaculty={myFaculty}
            myYear={myYear}
            myDoodleIdx={myDoodleIdx}
            myAvatarUrl={myAvatarUrl}
            isManager={isClubManager(detailRoom)}
            hasPendingRequest={(detailRoom.pendingRequests ?? []).some(
              (r: any) => (remoteUserId && r.userId === remoteUserId) || r.name === (myName.trim() || 'あなた')
            )}
            canShare={canShare}
            onBack={() => setDetailRoomId(null)}
            onOpenChat={() => openRoomChat(detailRoom)}
            onRequestJoin={() => handleDirectJoin(detailRoom)}
            onLeaveClub={() =>
              setPendingConfirm({
                title: 'グループから退出しますか？',
                message: `「${detailRoom.title}」から退出します。あとから再参加できます。`,
                confirmLabel: '退出する',
                danger: true,
                onConfirm: () => {
                  setPendingConfirm(null);
                  handleLeaveRoom(detailRoom.id);
                },
              })
            }
            onOpenManager={() => setManagerRoomId(detailRoom.id)}
            onToggleInterest={() => handleToggleClubInterest(detailRoom)}
            onShareClub={() => requestShareGroupInvite(detailRoom)}
            onReportClub={() => {
              const targetId = detailRoom.id;
              setReportedGroupIds((prev: any) => (prev.includes(targetId) ? prev : [...prev, targetId]));
              setDetailRoomId(null);
              if (remoteUserId && isRemoteGroupUuid(targetId)) {
                void reportCampusGroup(targetId)
                  .then((res) => {
                    setRemoteGroups((prev: any) =>
                      prev.map((r: any) =>
                        r.id === targetId
                          ? { ...r, reportCount: res.reportCount, isBlinded: res.isBlinded }
                          : r
                      )
                    );
                    onToast?.(
                      res.isBlinded
                        ? '通報が3件に達したため、この募集を非表示にしました。'
                        : 'この募集を通報しました。運営が確認します。'
                    );
                  })
                  .catch((err) => {
                    setReportedGroupIds((prev: any) => prev.filter((id: any) => id !== targetId));
                    onToast?.(campusGroupError(err));
                  });
              } else {
                onToast?.('この募集を通報しました。');
              }
            }}
            onCreateSchedule={(input) => handleCreateScheduleOrLightning(detailRoom, input, true)}
            onToggleJoinSchedule={(scheduleId) => handleToggleJoinSchedule(detailRoom, scheduleId)}
            onToggleEndSchedule={(scheduleId) => handleToggleEndSchedule(detailRoom, scheduleId)}
            onOpenMemberProfile={onOpenMemberProfile}
            onRefresh={manualRefreshGroups}
          />
        </ModalPortal>
      )}

      {/* Manager Control Console Modal (Strictly Manager-Only) */}
      {managerRoom && isClubManager(managerRoom) && (
        <ClubManagerModal
          room={managerRoom}
          myUserId={remoteUserId ?? undefined}
          myName={myName}
          myDoodleIdx={myDoodleIdx}
          myAvatarUrl={myAvatarUrl}
          saving={saving}
          coverUploading={roomCoverUploading}
          coverError={roomCoverError}
          onClose={() => {
            setRoomCoverError(null);
            setManagerRoomId(null);
          }}
          onSaveSettings={(patch) => handleSaveManagerSettings(managerRoom, patch)}
          onUpdateCoverFile={(file) => handleUpdateRoomCover(managerRoom, file)}
          onChangeMemberRole={(memberId, role) => handleChangeMemberRole(managerRoom, memberId, role)}
          onRemoveMember={(memberId) => handleRemoveMember(managerRoom, memberId)}
          onApproveJoinRequest={(reqId) => handleApproveJoinRequest(managerRoom, reqId)}
          onRejectJoinRequest={(reqId) => handleRejectJoinRequest(managerRoom, reqId)}
          onArchiveClub={() => handleArchiveClub(managerRoom)}
          onDeleteClub={() => handleDeleteClub(managerRoom)}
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
