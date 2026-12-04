'use client';

import React, { useEffect, useState } from 'react';
import {
  CAMPUS_GROUP_CATEGORIES,
  MANNER_FEEDBACK_OPTIONS,
  MIN_MIXED_GENDER_GROUP_MEMBERS,
  applyMannerFeedback,
  formatArchiveStatus,
  isGroupAutoArchived,
  loadCampusGroups,
  normalizeActivityScore,
  rankCampusGroupsForStudent,
  saveCampusGroups,
  validateCampusGroupDraft,
  type CampusGroupCategory,
  type CampusGroupGenderPolicy,
  type CampusGroupRoom,
  type MannerFeedbackId,
} from '@/lib/campusGroups';
import { hapticLight } from '@/lib/haptics';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal } from '@/components/ModalPortal';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { UniversityName } from '@/types/komanavi';

export function getPastelMannerTempBadgeClass(_score: number): string {
  // Clean editorial monochrome ink typography across all activity levels (no loud blue/red badges)
  return 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]';
}

interface CampusGroupsAndOpenChatProps {
  uni: UniversityName;
  myName: string;
  myFaculty: string;
  myYear: string;
  myFreeSlotLabels?: string[];
  myInterestTags?: string[];
  externalOpenCreateSignal?: number;
  externalOpenRoomId?: string | null;
  externalCloseModalsSignal?: number;
  onClearExternalRoomId?: () => void;
  onShareGroupCard?: (room: CampusGroupRoom) => void;
  onToast?: (msg: string) => void;
}

export function CampusGroupsAndOpenChat({
  uni,
  myName,
  myFaculty,
  myYear,
  myFreeSlotLabels = [],
  myInterestTags = [],
  externalOpenCreateSignal = 0,
  externalOpenRoomId = null,
  externalCloseModalsSignal = 0,
  onClearExternalRoomId,
  onShareGroupCard,
  onToast,
}: CampusGroupsAndOpenChatProps) {
  const [groups, setGroups] = useState<CampusGroupRoom[]>(() => loadCampusGroups(uni));
  const [catFilter, setCatFilter] = useState<'すべて' | CampusGroupCategory>('すべて');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [chatDraft, setChatDraft] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [showMannerPicker, setShowMannerPicker] = useState(false);

  // Create form state (default mixed_3plus with capacity >= 3; 2-person mixed forbidden)
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCat, setNewCat] = useState<CampusGroupCategory>('勉強・試験');
  const [newSpot, setNewSpot] = useState('中央図書館・ラウンジ');
  const [newSchedule, setNewSchedule] = useState(myFreeSlotLabels[0] ? `${myFreeSlotLabels[0]} 空きコマ` : '平日 昼休み・空きコマ');
  const [newPolicy, setNewPolicy] = useState<CampusGroupGenderPolicy>('mixed_3plus');
  const [newMaxMembers, setNewMaxMembers] = useState<number>(6);
  const [newUnlimited, setNewUnlimited] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const catDrag = useHorizontalDragScroll();
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    setGroups(loadCampusGroups(uni));
  }, [uni]);

  useEffect(() => {
    if (externalOpenCreateSignal > 0) {
      setFormError(null);
      setCreateOpen(true);
    }
  }, [externalOpenCreateSignal]);

  useEffect(() => {
    if (externalCloseModalsSignal > 0) {
      setCreateOpen(false);
      setActiveRoomId(null);
      setPendingConfirm(null);
    }
  }, [externalCloseModalsSignal]);

  useEffect(() => {
    if (!externalOpenRoomId) return;
    const found = groups.find((g) => g.id === externalOpenRoomId);
    if (found) {
      setActiveRoomId(found.id);
    }
    onClearExternalRoomId?.();
  }, [externalOpenRoomId, groups, onClearExternalRoomId]);

  useOverlayLock(Boolean(activeRoomId), () => setActiveRoomId(null));
  useOverlayLock(createOpen, () => setCreateOpen(false));

  const persist = (next: CampusGroupRoom[]) => {
    setGroups(next);
    saveCampusGroups(uni, next);
  };

  const activeRoom = activeRoomId ? groups.find((g) => g.id === activeRoomId) ?? null : null;
  const filteredGroups =
    catFilter === 'すべて' ? groups : groups.filter((g) => g.category === catFilter);
  const rankedGroups = rankCampusGroupsForStudent(filteredGroups, myFreeSlotLabels, myInterestTags);

  const handleSafetyCheckIn = (roomId: string) => {
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            safetyCheckedIn: true,
            messages: [
              ...g.messages,
              {
                id: `safe_${Date.now()}`,
                senderName: '安全チェックイン',
                senderMeta: 'システム',
                text: `${myName.trim() || 'あなた'}さんが無事合流チェックインを完了しました（終了後24時間で自動アーカイブ）。`,
                time: 'たった今',
              },
            ],
          }
        : g
    );
    persist(next);
    onToast?.('安全チェックインを記録しました');
  };

  const handleRateManner = (roomId: string, feedbackId: MannerFeedbackId) => {
    void hapticLight();
    const opt = MANNER_FEEDBACK_OPTIONS.find((o) => o.id === feedbackId);
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            ratedByMe: true,
            hostTrustTemp: applyMannerFeedback(g.hostTrustTemp, feedbackId),
          }
        : g
    );
    persist(next);
    setShowMannerPicker(false);
    onToast?.(`匿名フィードバック「${opt?.label || ''}」を反映しました`);
  };

  const myDisplayTag = `${myName.trim() || 'あなた'}（${myFaculty ? myFaculty.slice(0, 3) : '在学生'}${myYear ? myYear.slice(0, 1) : ''}）`;

  const executeJoinAndOpen = (room: CampusGroupRoom) => {
    const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
    if (!room.joined) {
      if (!unlimited && room.memberNames.length >= room.maxMembers) {
        onToast?.('この募集は定員に達しています');
        return;
      }
      const next = groups.map((g) =>
        g.id === room.id
          ? {
              ...g,
              joined: true,
              memberNames: g.memberNames.includes(myDisplayTag)
                ? g.memberNames
                : [...g.memberNames, myDisplayTag],
              messages: [
                ...g.messages,
                {
                  id: `sys_${Date.now()}`,
                  senderName: 'システム',
                  senderMeta: 'オープンチャット',
                  text: `${myName.trim() || 'あなた'}さんが参加しました。学内マナーを守って交流しましょう。`,
                  time: 'たった今',
                },
              ],
            }
          : g
      );
      persist(next);
      onToast?.(`「${room.title}」に参加しました`);
    }
    setActiveRoomId(room.id);
  };

  const handleJoinAndOpen = (room: CampusGroupRoom) => {
    if (catDrag.didDrag()) return;
    if (room.joined || isGroupAutoArchived(room)) {
      setActiveRoomId(room.id);
      return;
    }
    const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
    if (!unlimited && room.memberNames.length >= room.maxMembers) {
      onToast?.('この募集は定員に達しています');
      return;
    }
    setPendingConfirm({
      title: `「${room.title}」に参加しますか？`,
      message: `${room.campusSpot} · ${room.scheduleLabel} のオープンチャットに参加します。`,
      confirmLabel: '参加してチャットを開く',
      onConfirm: () => {
        setPendingConfirm(null);
        executeJoinAndOpen(room);
      },
    });
  };

  const requestShareGroupCard = (room: CampusGroupRoom) => {
    if (!onShareGroupCard) return;
    setPendingConfirm({
      title: `「${room.title}」を招待共有しますか？`,
      message: 'この募集・オープンチャットの招待カードを生成して共有できます。',
      confirmLabel: '共有カードを作る',
      onConfirm: () => {
        setPendingConfirm(null);
        onShareGroupCard(room);
      },
    });
  };

  const handleLeaveRoom = (roomId: string) => {
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            joined: false,
            memberNames: g.memberNames.filter((m) => m !== myDisplayTag),
          }
        : g
    );
    persist(next);
    setActiveRoomId(null);
    onToast?.('オープンチャットから退出しました');
  };

  const handleSendOpenChat = () => {
    if (!activeRoom) return;
    const clean = chatDraft.trim();
    if (!clean) return;
    const safety = detectCommunitySafetyViolation(clean);
    if (!safety.ok && safety.severity === 'block') {
      onToast?.(safety.message || '利用規約に反する表現のため送信できません');
      return;
    }
    const next = groups.map((g) =>
      g.id === activeRoom.id
        ? {
            ...g,
            joined: true,
            messages: [
              ...g.messages,
              {
                id: `msg_${Date.now()}`,
                senderName: myName.trim() || 'あなた',
                senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
                text: clean,
                time: 'たった今',
                isMe: true,
              },
            ],
          }
        : g
    );
    persist(next);
    setChatDraft('');
  };

  const handleCreateGroup = () => {
    setFormError(null);
    const effectiveMax = newUnlimited ? 0 : newMaxMembers;
    const check = validateCampusGroupDraft({
      title: newTitle,
      description: newDesc,
      category: newCat,
      campusSpot: newSpot,
      scheduleLabel: newSchedule,
      genderPolicy: newPolicy,
      maxMembers: effectiveMax,
      isUnlimited: newUnlimited,
    });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    const created: CampusGroupRoom = {
      id: `cg_${Date.now()}`,
      universityName: uni,
      category: newCat,
      title: newTitle.trim(),
      description: newDesc.trim(),
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: newSchedule.trim() || '日程相談',
      genderPolicy: newPolicy,
      minMembers: newPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2,
      maxMembers: newUnlimited
        ? 0
        : newPolicy === 'mixed_3plus'
          ? Math.max(MIN_MIXED_GENDER_GROUP_MEMBERS, newMaxMembers)
          : newMaxMembers,
      isUnlimited: newUnlimited,
      memberNames: [myDisplayTag],
      hostName: myName.trim() || 'あなた',
      hostTrustTemp: 75,
      joined: true,
      autoArchiveHours: 48,
      messages: [
        {
          id: `init_${Date.now()}`,
          senderName: myName.trim() || 'あなた',
          senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
          text: `「${newTitle.trim()}」のオープンチャットを作成しました！気軽にコメントしてください。`,
          time: 'たった今',
          isMe: true,
        },
      ],
      createdAt: new Date().toISOString(),
    };
    persist([created, ...groups]);
    setCreateOpen(false);
    setNewTitle('');
    setNewDesc('');
    setNewUnlimited(false);
    setActiveRoomId(created.id);
    onToast?.(newUnlimited ? '定員無制限のオープンチャットを作成しました' : '募集・オープンチャットを作成しました');
  };

  return (
    <div className="p-4 pt-2 space-y-3">
      {/* Safety Rule Banner + Create CTA */}
      <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-[11.5px] font-bold text-[#111111]">
            キャンパス募集・オープンチャット
          </div>
          <div className="text-[10px] text-[#71717A] leading-snug mt-0.5">
            勉強・就活・趣味・空きコマ向けの学内オープンチャット
          </div>
        </div>
        <button
          type="button"
          data-tutorial-target="tutorial-koma-create-group"
          onClick={() => {
            setFormError(null);
            setCreateOpen(true);
          }}
          className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
        >
          + 募集を作る
        </button>
      </div>

      {/* Category Chips (Smooth horizontal swipe & drag scroll) */}
      <div
        {...catDrag.handlers}
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 touch-pan-x select-none cursor-grab active:cursor-grabbing"
      >
        {(['すべて', ...CAMPUS_GROUP_CATEGORIES] as const).map((cat) => {
          const active = catFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border shrink-0 smooth-tap ${
                active
                  ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A] hover:text-[#111111]'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Group Cards (Free-Slot & Interest-Tag Ranked) */}
      <div className="space-y-3">
        {rankedGroups.map(({ group: room, matchedFreeSlots, matchedTags }) => {
          const lastMsg = room.messages[room.messages.length - 1];
          const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
          const isFull = !unlimited && room.memberNames.length >= room.maxMembers && !room.joined;
          const archived = isGroupAutoArchived(room);
          return (
            <article
              key={room.id}
              onClick={() => {
                void hapticLight();
                handleJoinAndOpen(room);
              }}
              className="p-3.5 rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] transition cursor-pointer space-y-2.5 smooth-tap komanavi-list-item"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold">
                    {room.category}
                  </span>
                  {matchedFreeSlots.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#111111]/90 text-[#FFFFFF] text-[9px] font-bold inline-flex items-center gap-1">
                      <AppIcon name="zap" className="w-2.5 h-2.5" />
                      <span>空きコマ一致 ({matchedFreeSlots[0]})</span>
                    </span>
                  )}
                  {matchedFreeSlots.length === 0 && matchedTags.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[9px] font-bold">
                      # {matchedTags[0]}
                    </span>
                  )}
                  {room.joined && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[9.5px] font-bold">
                      参加中
                    </span>
                  )}
                </div>
                <span
                  className={`font-num text-[10px] font-bold border px-2 py-0.5 rounded-full shrink-0 ${getPastelMannerTempBadgeClass(
                    room.hostTrustTemp
                  )}`}
                >
                  活性度 {normalizeActivityScore(room.hostTrustTemp)}
                </span>
              </div>

              <div>
                <h3 className="text-[13.5px] font-bold text-[#111111] leading-snug">{room.title}</h3>
                <p className="text-[11px] text-[#52525B] leading-relaxed mt-1 line-clamp-2">
                  {room.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#71717A]">
                <span className="inline-flex items-center gap-1">
                  <AppIcon name="pin" className="w-3 h-3" />
                  <span>{room.campusSpot}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <AppIcon name="clock" className="w-3 h-3" />
                  <span>{room.scheduleLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <AppIcon name="folder" className="w-3 h-3" />
                  <span>{formatArchiveStatus(room)}</span>
                </span>
              </div>

              {lastMsg && (
                <div className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#52525B] truncate">
                  <span className="font-bold text-[#111111]">{lastMsg.senderName}: </span>
                  {lastMsg.text}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="font-num text-[10.5px] font-bold text-[#111111]">
                  {unlimited
                    ? `参加メンバー ${room.memberNames.length}名（無制限）`
                    : `参加メンバー ${room.memberNames.length} / ${room.maxMembers}名`}
                </div>
                <div className="flex items-center gap-1.5">
                  {onShareGroupCard && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        requestShareGroupCard(room);
                      }}
                      className="px-2.5 py-1.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10px] font-bold text-[#111111]"
                    >
                      招待共有
                    </button>
                  )}
                  <span
                    className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold ${
                      archived
                        ? 'bg-[#F4F4F5] text-[#71717A]'
                        : room.joined
                          ? 'bg-[#111111] text-[#FFFFFF]'
                          : isFull
                            ? 'bg-[#F4F4F5] text-[#A1A1AA]'
                            : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111]'
                    }`}
                  >
                    {archived ? 'アーカイブ閲覧 ›' : room.joined ? 'チャットを開く ›' : isFull ? '満員' : '参加して話す ›'}
                  </span>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Create Group Modal (Strict 3+ rule for mixed-gender) */}
      {createOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setCreateOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
            <div className="relative w-full max-w-[430px] max-h-[88dvh] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up">
              <div className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-[14.5px] font-bold text-[#111111]">募集・オープンチャットを作成</h3>
                  <p className="text-[10px] text-[#71717A]">テーマと集合場所を設定して学内メンバーを募集します</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">カテゴリー</label>
                  <div className="flex flex-wrap gap-1.5">
                    {CAMPUS_GROUP_CATEGORIES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewCat(c)}
                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border ${
                          newCat === c
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">募集タイトル（4〜48字）</label>
                  <input
                    type="text"
                    maxLength={48}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="例: 木曜2限空きコマ 図書館でTOEIC勉強会"
                    className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">内容・参加条件（8〜260字）</label>
                  <textarea
                    rows={3}
                    maxLength={260}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="活動内容や持ち物、集合目安などを書いてください（恋愛・勧誘目的は禁止）"
                    className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#111111]">場所・キャンパス</label>
                    <input
                      type="text"
                      value={newSpot}
                      onChange={(e) => setNewSpot(e.target.value)}
                      className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-[#111111]">日程・時間帯</label>
                    <input
                      type="text"
                      value={newSchedule}
                      onChange={(e) => setNewSchedule(e.target.value)}
                      className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px]"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#111111]">参加構成</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setNewPolicy('mixed_3plus');
                        if (newMaxMembers < 3) setNewMaxMembers(3);
                      }}
                      className={`py-2 px-2 rounded-xl text-[10.5px] font-bold border ${
                        newPolicy === 'mixed_3plus'
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      男女混合
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewPolicy('same_gender')}
                      className={`py-2 px-2 rounded-xl text-[10.5px] font-bold border ${
                        newPolicy === 'same_gender'
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      同性限定
                    </button>
                  </div>
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#52525B]">
                        募集定員（無制限可）
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewUnlimited((v) => !v)}
                        className={`px-3 py-1 rounded-full text-[10.5px] font-bold border smooth-tap ${
                          newUnlimited
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                        }`}
                      >
                        {newUnlimited ? '無制限 ON' : '無制限にする'}
                      </button>
                    </div>
                    {!newUnlimited && (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1 flex-wrap flex-1">
                          {[3, 5, 10, 20].map((cap) => (
                            <button
                              key={cap}
                              type="button"
                              onClick={() => setNewMaxMembers(cap)}
                              className={`px-2 py-1 rounded-lg font-num text-[10.5px] font-bold border ${
                                newMaxMembers === cap
                                  ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                  : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                              }`}
                            >
                              {cap}名
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min={newPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2}
                            value={newMaxMembers}
                            onChange={(e) => {
                              const parsed = parseInt(e.target.value, 10);
                              setNewMaxMembers(Number.isFinite(parsed) ? parsed : MIN_MIXED_GENDER_GROUP_MEMBERS);
                            }}
                            aria-label="募集人数を直接入力"
                            className="w-16 bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-lg px-2 py-1 font-num text-[11px] font-bold text-center outline-none"
                          />
                          <span className="text-[11px] font-semibold text-[#52525B]">名</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {formError && (
                  <div className="px-3 py-2 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-semibold text-[#B91C1C]">
                    {formError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCreateGroup}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
                >
                  オープンチャットを公開する
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Open Chat Room Modal */}
      {activeRoom && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col">
            <div className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveRoomId(null)}
                  className="w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[14px] font-bold shrink-0"
                >
                  ‹
                </button>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-[#111111] truncate">{activeRoom.title}</div>
                  <div className="text-[10px] text-[#71717A] truncate">
                    {activeRoom.category} ·{' '}
                    {activeRoom.isUnlimited || activeRoom.maxMembers === 0
                      ? `${activeRoom.memberNames.length}名（無制限）`
                      : `${activeRoom.memberNames.length}/${activeRoom.maxMembers}名`}{' '}
                    · {activeRoom.campusSpot}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setPendingConfirm({
                    title: 'オープンチャットから退出しますか？',
                    message: `「${activeRoom.title}」のメンバー一覧から抜けます。後から再参加も可能です。`,
                    confirmLabel: '退出する',
                    danger: true,
                    onConfirm: () => {
                      setPendingConfirm(null);
                      handleLeaveRoom(activeRoom.id);
                    },
                  })
                }
                className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10px] font-bold text-[#71717A] shrink-0"
              >
                退出
              </button>
            </div>

            <div className="px-4 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] space-y-1.5 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span
                  className={`font-num px-2 py-0.5 rounded-full border text-[9.5px] font-bold shrink-0 ${getPastelMannerTempBadgeClass(
                    activeRoom.hostTrustTemp
                  )}`}
                >
                  アクティブ度 {normalizeActivityScore(activeRoom.hostTrustTemp)}/100
                </span>
                <span className="text-[10px] font-medium text-[#111111] shrink-0">
                  {formatArchiveStatus(activeRoom)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold shrink-0 inline-flex items-center gap-1">
                  <AppIcon name="zap" className="w-2.5 h-2.5" />
                  <span>共通空きコマ目安: {myFreeSlotLabels[0] || activeRoom.scheduleLabel}</span>
                </span>
                {activeRoom.memberNames.map((m) => (
                  <span
                    key={m}
                    className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] text-[#52525B] shrink-0"
                  >
                    {m}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  disabled={Boolean(activeRoom.safetyCheckedIn)}
                  onClick={() =>
                    setPendingConfirm({
                      title: '無事合流（安全チェックイン）を記録しますか？',
                      message: '参加メンバーへ安全チェックイン完了の通知がチャットに記録されます。',
                      confirmLabel: 'チェックインを記録',
                      onConfirm: () => {
                        setPendingConfirm(null);
                        handleSafetyCheckIn(activeRoom.id);
                      },
                    })
                  }
                  className={`px-2.5 py-1 rounded-full text-[9.5px] font-bold border inline-flex items-center gap-1 smooth-tap ${
                    activeRoom.safetyCheckedIn
                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                  }`}
                >
                  <AppIcon name={activeRoom.safetyCheckedIn ? 'check' : 'shield'} className="w-3 h-3" />
                  <span>{activeRoom.safetyCheckedIn ? '安全チェックイン済' : '安全チェックイン（無事合流）'}</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(activeRoom.ratedByMe)}
                  onClick={() => setShowMannerPicker((v) => !v)}
                  className={`px-2.5 py-1 rounded-full text-[9.5px] font-bold border inline-flex items-center gap-1 smooth-tap ${
                    activeRoom.ratedByMe
                      ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                  }`}
                >
                  <AppIcon name="temp" className="w-3 h-3" />
                  <span>
                    {activeRoom.ratedByMe
                      ? `活性度評価済 (${normalizeActivityScore(activeRoom.hostTrustTemp)}/100)`
                      : `アクティブ度を評価 (${normalizeActivityScore(activeRoom.hostTrustTemp)}/100)`}
                  </span>
                </button>
                {onShareGroupCard && (
                  <button
                    type="button"
                    onClick={() => requestShareGroupCard(activeRoom)}
                    className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold ml-auto"
                  >
                    招待カード共有
                  </button>
                )}
              </div>
              {showMannerPicker && !activeRoom.ratedByMe && (
                <div className="pt-1.5 border-t border-[#E4E4E7] flex flex-wrap gap-1.5 anim-fade">
                  {MANNER_FEEDBACK_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleRateManner(activeRoom.id, opt.id)}
                      className={`px-2.5 py-1 rounded-full text-[9.5px] font-semibold border ${
                        opt.positive
                          ? 'bg-[#FFFFFF] border-[#111111] text-[#111111]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      {opt.label} ({opt.delta > 0 ? `+${opt.delta}` : opt.delta})
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2.5 bg-[#FFFFFF]">
              {activeRoom.messages.map((msg) => (
                <div key={msg.id} className={`flex flex-col ${msg.isMe ? 'items-end' : 'items-start'}`}>
                  {!msg.isMe && (
                    <span className="text-[9.5px] text-[#71717A] mb-0.5 px-1">
                      {msg.senderName} · {msg.senderMeta}
                    </span>
                  )}
                  <div
                    className={`max-w-[82%] px-3.5 py-2 rounded-2xl text-[12px] leading-relaxed ${
                      msg.isMe
                        ? 'bg-[#111111] text-[#FFFFFF] rounded-br-sm'
                        : 'bg-[#F4F4F5] text-[#111111] rounded-bl-sm'
                    }`}
                  >
                    {msg.text}
                  </div>
                  <span className="font-num text-[9px] text-[#A1A1AA] mt-0.5 px-1">{msg.time}</span>
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-2 shrink-0 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
              {isGroupAutoArchived(activeRoom) ? (
                <div className="w-full py-2 text-center text-[11px] font-semibold text-[#71717A] bg-[#FAFAFA] rounded-full border border-[#E4E4E7]">
                  終了24時間経過のため自動アーカイブされました（閲覧専用）
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSendOpenChat();
                      }
                    }}
                    placeholder="オープンチャットにメッセージ..."
                    className="flex-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] px-3.5 py-2 text-[12px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSendOpenChat}
                    className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shrink-0 smooth-tap"
                  >
                    送信
                  </button>
                </>
              )}
            </div>
          </div>
        </ModalPortal>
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
    </div>
  );
}
