'use client';

import React, { useState } from 'react';
import {
  CIRCLE_BADGE_OPTIONS,
  CIRCLE_BADGE_PRESETS,
  MIN_MIXED_GENDER_GROUP_MEMBERS,
  getCircleBadgeClass,
  type CampusGroupRoom,
  type CircleBadgeConfig,
  type CircleBadgeTone,
  type ClubMemberRole,
} from '@/lib/campusGroups';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { CircleBadgePicker } from '@/components/koma/CircleBadgePicker';
import { resolveKomaMemberAvatar } from '@/components/koma/komaShared';

interface ClubManagerModalProps {
  room: CampusGroupRoom;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  saving?: boolean;
  coverUploading?: boolean;
  onClose: () => void;
  onSaveSettings: (patch: {
    title: string;
    description: string;
    campusSpot: string;
    targetConditionLabel: string;
    maxMembers: number;
    isUnlimited: boolean;
    joinApprovalRequired: boolean;
    recruitmentClosed: boolean;
    pinnedAnnouncement: string | null;
    circleBadge: CircleBadgeConfig | null;
  }) => void;
  onUpdateCoverFile: (file: File | null) => void;
  onChangeMemberRole: (memberId: string, role: ClubMemberRole) => void;
  onRemoveMember: (memberId: string) => void;
  onApproveJoinRequest: (reqId: string) => void;
  onRejectJoinRequest: (reqId: string) => void;
  onArchiveClub: () => void;
}

export function ClubManagerModal({
  room,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  saving = false,
  coverUploading = false,
  onClose,
  onSaveSettings,
  onUpdateCoverFile,
  onChangeMemberRole,
  onRemoveMember,
  onApproveJoinRequest,
  onRejectJoinRequest,
  onArchiveClub,
}: ClubManagerModalProps) {
  const [tab, setTab] = useState<'settings' | 'members'>('settings');
  const [title, setTitle] = useState(room.title);
  const [description, setDescription] = useState(room.description);
  const [campusSpot, setCampusSpot] = useState(room.campusSpot);
  const [targetConditionLabel, setTargetConditionLabel] = useState(room.targetConditionLabel ?? '全学部歓迎');
  const [isUnlimited, setIsUnlimited] = useState(Boolean(room.isUnlimited || room.maxMembers === 0));
  const [maxMembers, setMaxMembers] = useState(room.maxMembers > 0 ? room.maxMembers : 10);
  const [joinApprovalRequired, setJoinApprovalRequired] = useState(Boolean(room.joinApprovalRequired));
  const [recruitmentClosed, setRecruitmentClosed] = useState(Boolean(room.recruitmentClosed));
  const [pinnedAnnouncement, setPinnedAnnouncement] = useState(room.pinnedAnnouncement ?? '');
  const [circleBadgeEnabled, setCircleBadgeEnabled] = useState(Boolean(room.circleBadge?.label));
  const [circleBadgeLabel, setCircleBadgeLabel] = useState(room.circleBadge?.label ?? '新歓中');
  const [circleBadgeTone, setCircleBadgeTone] = useState<CircleBadgeTone>(room.circleBadge?.tone ?? 'green');

  const members = room.members ?? [];
  const pendingRequests = room.pendingRequests ?? [];

  const handleSave = () => {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    if (cleanTitle.length < 4 || cleanDesc.length < 8) return;
    const cleanBadgeLabel = circleBadgeLabel.trim().slice(0, 14);
    onSaveSettings({
      title: cleanTitle,
      description: cleanDesc,
      campusSpot: campusSpot.trim() || room.campusSpot,
      targetConditionLabel: targetConditionLabel.trim() || '全学部歓迎',
      maxMembers: isUnlimited
        ? 0
        : room.genderPolicy === 'mixed_3plus'
          ? Math.max(MIN_MIXED_GENDER_GROUP_MEMBERS, maxMembers)
          : Math.max(2, maxMembers),
      isUnlimited,
      joinApprovalRequired,
      recruitmentClosed,
      pinnedAnnouncement: pinnedAnnouncement.trim() || null,
      circleBadge: circleBadgeEnabled && cleanBadgeLabel ? { label: cleanBadgeLabel, tone: circleBadgeTone } : null,
    });
    onClose();
  };

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-[65] bg-[#FFFFFF] flex flex-col anim-slide">
        <header className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="戻る"
              className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
            >
              <AppIcon name="chevronLeft" className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-[14.5px] font-bold text-[#111111] truncate">マネージャー管理</h2>
              <p className="text-[10.5px] text-[#71717A] truncate">{room.title}</p>
            </div>
          </div>
          {tab === 'settings' && (
            <button
              type="button"
              disabled={saving || title.trim().length < 4 || description.trim().length < 8}
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold disabled:opacity-40 smooth-tap"
            >
              保存
            </button>
          )}
        </header>

        {/* Sub Tabs */}
        <div className="grid grid-cols-2 border-b border-[#EFEFEF] shrink-0">
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`relative py-2.5 text-[12px] ${
              tab === 'settings' ? 'font-bold text-[#111111]' : 'font-medium text-[#71717A]'
            }`}
          >
            グループ設定・お知らせ
            {tab === 'settings' && <span className="absolute bottom-0 inset-x-8 h-[2px] rounded-full bg-[#111111]" />}
          </button>
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`relative py-2.5 text-[12px] inline-flex items-center justify-center gap-1.5 ${
              tab === 'members' ? 'font-bold text-[#111111]' : 'font-medium text-[#71717A]'
            }`}
          >
            <span>メンバー管理 ({members.length})</span>
            {pendingRequests.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#EF4444] text-[#FFFFFF] text-[9.5px] font-bold leading-none">
                {pendingRequests.length}
              </span>
            )}
            {tab === 'members' && <span className="absolute bottom-0 inset-x-8 h-[2px] rounded-full bg-[#111111]" />}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4 pb-10">
          {tab === 'settings' ? (
            <>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#111111]">グループ名（4〜48字）</label>
                <input
                  type="text"
                  maxLength={48}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12.5px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#111111]">紹介・ルール（8〜260字）</label>
                <textarea
                  rows={3}
                  maxLength={260}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none resize-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#111111]">マネージャーお知らせ（グループ＆トーク上部固定）</label>
                <textarea
                  rows={2}
                  maxLength={200}
                  value={pinnedAnnouncement}
                  onChange={(e) => setPinnedAnnouncement(e.target.value)}
                  placeholder="メンバー全員に知らせたいルールや集合案内を入力"
                  className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-3 py-2 text-[12px] focus:bg-[#FFFFFF] focus:border-[#111111] outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">活動場所</label>
                  <input
                    type="text"
                    value={campusSpot}
                    onChange={(e) => setCampusSpot(e.target.value)}
                    placeholder="場所を入力（例: 中央図書館）"
                    className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] placeholder:text-[#A1A1AA]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#111111]">対象・条件メモ</label>
                  <input
                    type="text"
                    value={targetConditionLabel}
                    onChange={(e) => setTargetConditionLabel(e.target.value)}
                    placeholder="例: 全学部 · 1〜4回生歓迎"
                    className="w-full rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] px-2.5 py-1.5 text-[11.5px] placeholder:text-[#A1A1AA]"
                  />
                </div>
              </div>

              {/* Cover Image (optional) */}
              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-[#111111]">代表画像（任意）</div>
                  <div className="text-[10.5px] text-[#71717A]">
                    {room.coverImageUrl ? '設定済み' : '未設定の場合はメンバーアイコンタイルを使用'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold cursor-pointer">
                    {coverUploading ? '保存中...' : room.coverImageUrl ? '変更' : '設定'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={coverUploading || saving}
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        if (f) onUpdateCoverFile(f);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <CircleBadgePicker
                enabled={circleBadgeEnabled}
                onToggleEnabled={setCircleBadgeEnabled}
                label={circleBadgeLabel}
                onChangeLabel={setCircleBadgeLabel}
                tone={circleBadgeTone}
                onChangeTone={setCircleBadgeTone}
              />

              {/* Capacity & Approval & Recruitment Toggles */}
              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-bold text-[#111111]">人数定員（無制限可）</div>
                    <div className="text-[10.5px] text-[#71717A]">グループメンバーの上限人数</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsUnlimited((v) => !v)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                      isUnlimited ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                    }`}
                  >
                    {isUnlimited ? '無制限 ON' : '上限あり'}
                  </button>
                </div>
                {!isUnlimited && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#52525B]">最大</span>
                    <input
                      type="number"
                      min={room.genderPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2}
                      value={maxMembers}
                      onChange={(e) => setMaxMembers(parseInt(e.target.value, 10) || 10)}
                      className="w-20 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] px-2.5 py-1 font-num text-[12px] font-bold text-center"
                    />
                    <span className="text-[11px] text-[#52525B]">名</span>
                  </div>
                )}

                <div className="pt-2 border-t border-[#E4E4E7] flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-bold text-[#111111]">参加承認制</div>
                    <div className="text-[10.5px] text-[#71717A]">
                      {joinApprovalRequired ? 'マネージャー確認後にトーク参加' : 'プロフィール入力で即参加'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setJoinApprovalRequired((v) => !v)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                      joinApprovalRequired
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                    }`}
                  >
                    {joinApprovalRequired ? '承認制 ON' : '即参加'}
                  </button>
                </div>

                <div className="pt-2 border-t border-[#E4E4E7] flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-bold text-[#111111]">新規参加募集</div>
                    <div className="text-[10.5px] text-[#71717A]">
                      {recruitmentClosed ? '新規入室を一時停止中' : '新規メンバーを受け入れ中'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRecruitmentClosed((v) => !v)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                      recruitmentClosed
                        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                    }`}
                  >
                    {recruitmentClosed ? '募集停止中' : '募集中'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onArchiveClub}
                className="w-full py-2.5 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[12px] font-bold text-[#B91C1C]"
              >
                このグループを運営終了（アーカイブ）にする
              </button>
            </>
          ) : (
            <>
              {/* Pending Approval Queue */}
              {pendingRequests.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[12px] font-bold text-[#111111]">
                    承認待ちの参加申請 ({pendingRequests.length}件)
                  </div>
                  {pendingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[13px] font-bold text-[#111111]">{req.name}</div>
                          <div className="text-[10.5px] text-[#71717A]">
                            {req.campusMeta} · {req.preferredTime}
                            {req.attributeSummary ? ` · ${req.attributeSummary}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onRejectJoinRequest(req.id)}
                            className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] font-bold text-[#71717A]"
                          >
                            却下
                          </button>
                          <button
                            type="button"
                            onClick={() => onApproveJoinRequest(req.id)}
                            className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold"
                          >
                            承認
                          </button>
                        </div>
                      </div>
                      {req.intro && <p className="text-[11.5px] text-[#52525B]">{req.intro}</p>}
                    </div>
                  ))}
                </div>
              )}

              {/* Active Member Management */}
              <div className="space-y-2">
                <div className="text-[12px] font-bold text-[#111111]">
                  参加メンバー管理 ({members.length}名) · マネージャー専用表示
                </div>
                <div className="divide-y divide-[#F4F4F5] rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF]">
                  {members.map((m) => {
                    const av = resolveKomaMemberAvatar(m.name, myName, myDoodleIdx, myAvatarUrl);
                    const isSelf = m.name === (myName.trim() || 'あなた');
                    const managerCount = members.filter((mem) => mem.role === 'manager').length;
                    const canDemoteManager = m.role === 'manager' && managerCount > 1 && !isSelf;
                    const canModerate = !isSelf && (m.role !== 'manager' || managerCount > 1);
                    return (
                      <div key={m.id} className="p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-9 h-9" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[12.5px] font-bold text-[#111111]">{m.name}</span>
                                <span className="px-1.5 py-[1px] rounded bg-[#F4F4F5] text-[9.5px] font-bold text-[#111111]">
                                  {m.role === 'manager'
                                    ? 'マネージャー'
                                    : m.role === 'sub_manager'
                                      ? '副マネージャー'
                                      : 'メンバー'}
                                </span>
                              </div>
                              <div className="text-[10.5px] text-[#71717A]">
                                {m.campusMeta}
                                {m.attributeSummary ? ` · ${m.attributeSummary}` : ''}
                                {m.preferredTime ? ` · ${m.preferredTime}` : ''}
                              </div>
                              {m.intro && <p className="text-[11px] text-[#52525B] mt-0.5">{m.intro}</p>}
                            </div>
                          </div>
                        </div>

                        {canModerate && (
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {m.role !== 'manager' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onChangeMemberRole(m.id, 'manager')}
                                  className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold"
                                >
                                  マネージャー任命
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onChangeMemberRole(
                                      m.id,
                                      m.role === 'sub_manager' ? 'member' : 'sub_manager'
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111]"
                                >
                                  {m.role === 'sub_manager' ? '権限を解除' : '副マネージャー任命'}
                                </button>
                              </>
                            ) : (
                              canDemoteManager && (
                                <button
                                  type="button"
                                  onClick={() => onChangeMemberRole(m.id, 'member')}
                                  className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111]"
                                >
                                  マネージャー解除
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => onRemoveMember(m.id)}
                              className="px-2.5 py-1 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[10.5px] font-bold text-[#B91C1C]"
                            >
                              退出させる
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
