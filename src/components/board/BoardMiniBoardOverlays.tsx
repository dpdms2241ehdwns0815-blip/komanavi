'use client';

import type { ComponentProps } from 'react';
import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { MiniBoardApplicationDraft, MiniBoardApplicationRecord, MiniBoardMetaRecord } from '@/lib/miniBoardSystem';
import { MiniBoardApplyModal, MiniBoardManagerModal } from '@/components/MiniBoardModals';
import { saveMiniBoardApplications, saveMiniBoardMetaMap } from '@/lib/miniBoardSystem';

type BoardMiniBoardOverlayValues = {
  props: ComponentProps<typeof HomeBoardChapter>;
  miniApps: MiniBoardApplicationRecord[];
  [key: string]: any;
};

export function BoardMiniBoardOverlays({ values }: { values: BoardMiniBoardOverlayValues }) {
  const {
    activeBoardRoom,
    miniActorId,
    miniApps,
    miniBoardInitialName,
    miniMetaMap,
    openBoardRoom,
    props,
    setActiveBoardRoom,
    setMiniApps,
    setMiniMetaMap,
    setShowMiniManager,
    setShowMiniModal,
    showMiniManager,
    showMiniModal,
  } = values;

  return (
    <>
      {/* Create / Manage Minor Board Modal (DCInside-style 2-step system) */}
      {showMiniModal && (
        <MiniBoardApplyModal
          initialName={miniBoardInitialName}
          existingBoards={props.boardDirectory}
          applications={miniApps}
          actorId={miniActorId}
          actorName={props.nickname || '在学生'}
          isMasterUser={props.isMasterUser}
          onSubmitApplication={(draft: MiniBoardApplicationDraft, options?: { instantApprove?: boolean }) => {
            const cleanName = draft.name.trim();
            const cleanSlug = (draft.slug ?? '').trim().toLowerCase() || `mini-${Date.now().toString(36)}`;
            const nowIso = new Date().toISOString();
            // DCInside Mini-Gallery model: any student can open a mini-board immediately (no admin approval gate)
            const appId = `mb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const record: MiniBoardApplicationRecord = {
              id: appId,
              universityName: props.uni,
              applicantId: miniActorId,
              applicantName: props.nickname || '在学生',
              visibility: draft.visibility ?? 'public',
              memberOnly: draft.memberOnly,
              privateMemberView: Boolean(draft.privateMemberView),
              name: cleanName,
              description: draft.description.trim(),
              slug: cleanSlug,
              category: draft.category,
              reason: draft.reason.trim(),
              status: 'approved',
              createdAt: nowIso,
              reviewedAt: nowIso,
              boardId: `bm_${Date.now()}`,
            };
            const nextApps = [record, ...miniApps];
            saveMiniBoardApplications(props.uni, nextApps);
            setMiniApps(nextApps);

            const meta: MiniBoardMetaRecord = {
              boardId: record.boardId,
              name: cleanName,
              slug: cleanSlug,
              description: record.description,
              category: record.category,
              visibility: record.visibility,
              memberOnly: record.memberOnly,
              privateMemberView: record.privateMemberView,
              managerId: miniActorId,
              managerName: props.nickname || '在学生',
              subManagerIds: [],
              memberIds: [miniActorId],
              pendingMemberRequests: [],
              createdAt: nowIso,
            };
            const nextMap = { ...miniMetaMap, [cleanName]: meta };
            saveMiniBoardMetaMap(props.uni, nextMap);
            setMiniMetaMap(nextMap);
            props.onCreateMiniBoard(cleanName, meta);
            setShowMiniModal(false);
            return { ok: true, openedImmediately: true };
          }}
          onOpenBoardRoom={openBoardRoom}
          onToast={props.onToast}
          onClose={() => setShowMiniModal(false)}
        />
      )}

      {showMiniManager && activeBoardRoom && miniMetaMap[activeBoardRoom] && (
        <MiniBoardManagerModal
          boardName={activeBoardRoom}
          meta={miniMetaMap[activeBoardRoom]}
          actorId={miniActorId}
          actorName={props.nickname || '在学生'}
          actorFaculty={props.faculty}
          isMasterUser={props.isMasterUser}
          onUpdateMeta={(nextMeta, renamedFrom) => {
            const nextMap = { ...miniMetaMap };
            if (renamedFrom && renamedFrom !== nextMeta.name) {
              delete nextMap[renamedFrom];
              nextMap[nextMeta.name] = nextMeta;
              saveMiniBoardMetaMap(props.uni, nextMap);
              setMiniMetaMap(nextMap);
              const nextApps = miniApps.map((a: MiniBoardApplicationRecord) =>
                a.slug === nextMeta.slug ? { ...a, name: nextMeta.name } : a
              );
              saveMiniBoardApplications(props.uni, nextApps);
              setMiniApps(nextApps);
              props.onRenameMiniBoard?.(renamedFrom, nextMeta.name);
              setActiveBoardRoom(nextMeta.name);
            } else {
              nextMap[activeBoardRoom] = nextMeta;
              saveMiniBoardMetaMap(props.uni, nextMap);
              setMiniMetaMap(nextMap);
            }
          }}
          onToast={props.onToast}
          onClose={() => setShowMiniManager(false)}
        />
      )}
    </>
  );
}
