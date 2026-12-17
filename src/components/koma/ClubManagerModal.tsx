'use client';

import { useState } from 'react';
import {
  MIN_MIXED_GENDER_GROUP_MEMBERS,
  isGroupAutoArchived,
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
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';

interface ClubManagerModalProps {
  room: CampusGroupRoom;
  myUserId?: string;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  saving?: boolean;
  coverUploading?: boolean;
  coverError?: string | null;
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
  onDeleteClub: () => void;
}

function ManagerSwitch({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[2px] transition-colors smooth-tap ${
        checked ? 'bg-[#34C759]' : 'bg-[#D1D6DB]'
      }`}
    >
      <span
        className={`inline-block h-[22px] w-[22px] rounded-full bg-[#FFFFFF] shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-[20px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function ClubManagerModal({
  room,
  myUserId,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  saving = false,
  coverUploading = false,
  coverError = null,
  onClose,
  onSaveSettings,
  onUpdateCoverFile,
  onChangeMemberRole,
  onRemoveMember,
  onApproveJoinRequest,
  onRejectJoinRequest,
  onArchiveClub,
  onDeleteClub,
}: ClubManagerModalProps) {
  const isArchived = isGroupAutoArchived(room);
  const [tab, setTab] = useState<'settings' | 'members'>('settings');
  const [title, setTitle] = useState(room.title);
  const [description, setDescription] = useState(room.description);
  const [campusSpot, setCampusSpot] = useState(room.campusSpot);
  const [targetConditionLabel, setTargetConditionLabel] = useState(room.targetConditionLabel ?? '全学部歓迎');
  const minMaxMembers = room.genderPolicy === 'mixed_3plus' ? MIN_MIXED_GENDER_GROUP_MEMBERS : 2;
  const [isUnlimited, setIsUnlimited] = useState(Boolean(room.isUnlimited || room.maxMembers === 0));
  const [maxMembersInput, setMaxMembersInput] = useState(() =>
    String(room.maxMembers > 0 ? Math.max(minMaxMembers, room.maxMembers) : 10)
  );
  const [joinApprovalRequired, setJoinApprovalRequired] = useState(Boolean(room.joinApprovalRequired));
  const [recruitmentClosed, setRecruitmentClosed] = useState(Boolean(room.recruitmentClosed));
  const [pinnedAnnouncement, setPinnedAnnouncement] = useState(room.pinnedAnnouncement ?? '');
  const [circleBadgeEnabled, setCircleBadgeEnabled] = useState(Boolean(room.circleBadge?.label));
  const [circleBadgeLabel, setCircleBadgeLabel] = useState(room.circleBadge?.label ?? '新歓中');
  const [circleBadgeTone, setCircleBadgeTone] = useState<CircleBadgeTone>(room.circleBadge?.tone ?? 'blue');

  const members = room.members ?? [];
  const pendingRequests = room.pendingRequests ?? [];

  const handleSave = () => {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    if (cleanTitle.length < 4 || cleanDesc.length < 8) return;
    const cleanBadgeLabel = (circleBadgeLabel.trim() || 'サークル').slice(0, 14);
    const parsedMax = Number.parseInt(maxMembersInput, 10);
    const clampedMax = Math.min(999, Math.max(minMaxMembers, Number.isFinite(parsedMax) ? parsedMax : minMaxMembers));
    onSaveSettings({
      title: cleanTitle,
      description: cleanDesc,
      campusSpot: campusSpot.trim() || room.campusSpot,
      targetConditionLabel: targetConditionLabel.trim() || '全学部歓迎',
      maxMembers: isUnlimited ? 0 : clampedMax,
      isUnlimited,
      joinApprovalRequired,
      recruitmentClosed,
      pinnedAnnouncement: pinnedAnnouncement.trim() || null,
      circleBadge: circleBadgeEnabled ? { label: cleanBadgeLabel, tone: circleBadgeTone } : null,
    });
    onClose();
  };

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-[65] bg-[var(--kn-bg)] flex flex-col anim-slide">
        {/* Clean Native Header */}
        <header className="px-4 pt-[max(0.65rem,var(--sat))] pb-2.5 bg-[var(--kn-surface)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="戻る"
              className="w-8 h-8 -ml-1 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center transition-colors smooth-tap"
            >
              <AppIcon name="chevronLeft" className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-[var(--kn-text-primary)] truncate">グループ管理</h2>
            </div>
          </div>
          {tab === 'settings' && !isArchived && (
            <button
              type="button"
              disabled={saving || title.trim().length < 4 || description.trim().length < 8}
              onClick={handleSave}
              className="px-4 py-1.5 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold disabled:opacity-40 transition-colors smooth-tap"
            >
              保存
            </button>
          )}
        </header>

        {/* Clean Tab Bar */}
        <div className="grid grid-cols-2 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] shrink-0">
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`relative py-2.5 text-[13px] transition-colors ${
              tab === 'settings' ? 'font-bold text-[var(--kn-text-primary)]' : 'font-medium text-[var(--kn-text-muted)]'
            }`}
          >
            設定
            {tab === 'settings' && <span className="absolute bottom-0 inset-x-10 h-[2px] rounded-full bg-[var(--kn-text-primary)]" />}
          </button>
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`relative py-2.5 text-[13px] inline-flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'members' ? 'font-bold text-[var(--kn-text-primary)]' : 'font-medium text-[var(--kn-text-muted)]'
            }`}
          >
            <span>メンバー ({members.length})</span>
            {pendingRequests.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#F04452] text-[10.5px] font-bold text-[#FFFFFF] leading-none">
                {pendingRequests.length}
              </span>
            )}
            {tab === 'members' && <span className="absolute bottom-0 inset-x-10 h-[2px] rounded-full bg-[var(--kn-text-primary)]" />}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-4 pb-12">
          {tab === 'settings' ? (
            <>
              {/* Profile / Cover + Group Name (LINE / iOS Settings Style) */}
              <div className="bg-[var(--kn-surface)] rounded-[18px] overflow-hidden divide-y divide-[var(--kn-border-subtle)]">
                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {room.coverImageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={room.coverImageUrl}
                        alt={`${room.title} の代表画像`}
                        className="w-13 h-13 rounded-2xl object-cover shrink-0 bg-[var(--kn-surface-subtle)]"
                      />
                    ) : (
                      <div className="w-13 h-13 rounded-2xl bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[var(--kn-text-muted)] shrink-0">
                        <AppIcon name="camera" className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[var(--kn-text-primary)]">カバー画像</div>
                      <div className="text-[12px] text-[var(--kn-text-muted)] mt-0.5">
                        {room.coverImageUrl ? '設定済み' : '未設定'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {room.coverImageUrl && (
                      <button
                        type="button"
                        disabled={coverUploading || saving}
                        onClick={() => onUpdateCoverFile(null)}
                        className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] text-[12px] font-semibold text-[#DC2626] disabled:opacity-45 transition-colors smooth-tap"
                      >
                        削除
                      </button>
                    )}
                    <label className="px-3.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] cursor-pointer transition-colors smooth-tap">
                      {coverUploading ? '保存中...' : room.coverImageUrl ? '変更' : '選択'}
                      <input
                        type="file"
                        accept={UNIVERSAL_IMAGE_ACCEPT}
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
                {coverError && (
                  <div className="px-4 py-2.5 bg-[#FFF5F5]">
                    <p role="alert" className="text-[12px] font-semibold text-[#DC2626]">
                      {coverError}
                    </p>
                  </div>
                )}

                <label className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0">グループ名</span>
                  <input
                    type="text"
                    maxLength={48}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="グループ名"
                    className="flex-1 min-w-0 bg-transparent text-right text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                  />
                </label>

                <label className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0">活動場所</span>
                  <input
                    type="text"
                    value={campusSpot}
                    onChange={(e) => setCampusSpot(e.target.value)}
                    placeholder="キャンパス内"
                    className="flex-1 min-w-0 bg-transparent text-right text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                  />
                </label>

                <label className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0">参加対象</span>
                  <input
                    type="text"
                    value={targetConditionLabel}
                    onChange={(e) => setTargetConditionLabel(e.target.value)}
                    placeholder="全学部歓迎"
                    className="flex-1 min-w-0 bg-transparent text-right text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                  />
                </label>
              </div>

              {/* Description & Pinned Announcement */}
              <div className="bg-[var(--kn-surface)] rounded-[18px] overflow-hidden divide-y divide-[var(--kn-border-subtle)]">
                <div className="px-4 py-3 space-y-1.5">
                  <label className="block text-[12px] font-semibold text-[var(--kn-text-muted)]">紹介・ルール</label>
                  <textarea
                    rows={3}
                    maxLength={260}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="活動内容やルールを入力"
                    className="w-full bg-transparent text-[14px] leading-relaxed text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] resize-none outline-none"
                  />
                </div>

                <div className="px-4 py-3 space-y-1.5">
                  <label className="block text-[12px] font-semibold text-[var(--kn-text-muted)]">お知らせ</label>
                  <textarea
                    rows={2}
                    maxLength={200}
                    value={pinnedAnnouncement}
                    onChange={(e) => setPinnedAnnouncement(e.target.value)}
                    placeholder="メンバーへの連絡事項"
                    className="w-full bg-transparent text-[14px] leading-relaxed text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] resize-none outline-none"
                  />
                </div>
              </div>

              {/* Circle Badge */}
              <div className="bg-[var(--kn-surface)] rounded-[18px] p-4">
                <CircleBadgePicker
                  enabled={circleBadgeEnabled}
                  onToggleEnabled={setCircleBadgeEnabled}
                  label={circleBadgeLabel}
                  onChangeLabel={setCircleBadgeLabel}
                  tone={circleBadgeTone}
                  onChangeTone={setCircleBadgeTone}
                />
              </div>

              {/* iOS-style Recruitment & Capacity Toggles */}
              <div className="bg-[var(--kn-surface)] rounded-[18px] overflow-hidden divide-y divide-[var(--kn-border-subtle)]">
                <div className="px-4 py-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-medium text-[var(--kn-text-primary)]">定員なし</span>
                    <ManagerSwitch
                      checked={isUnlimited}
                      label="定員なし"
                      onToggle={() => setIsUnlimited((v) => !v)}
                    />
                  </div>
                  {!isUnlimited && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)]">
                      <span className="text-[13px] text-[var(--kn-text-secondary)]">最大人数</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={4}
                          value={maxMembersInput}
                          onChange={(e) => {
                            setMaxMembersInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 4));
                          }}
                          onBlur={() => {
                            const parsed = Number.parseInt(maxMembersInput, 10);
                            const clamped = Math.min(
                              999,
                              Math.max(minMaxMembers, Number.isFinite(parsed) ? parsed : minMaxMembers)
                            );
                            setMaxMembersInput(String(clamped));
                          }}
                          aria-label="最大メンバー数"
                          className="w-16 rounded-lg bg-[var(--kn-surface-subtle)] px-2 py-1 font-num text-[14px] font-bold text-center text-[var(--kn-text-primary)] outline-none focus:ring-1 focus:ring-[var(--kn-brand)]"
                        />
                        <span className="text-[13px] text-[var(--kn-text-secondary)]">名</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[14px] font-medium text-[var(--kn-text-primary)]">参加承認制</span>
                  <ManagerSwitch
                    checked={joinApprovalRequired}
                    label="参加承認制"
                    onToggle={() => setJoinApprovalRequired((v) => !v)}
                  />
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-[14px] font-medium text-[var(--kn-text-primary)]">新規メンバー募集</span>
                  <ManagerSwitch
                    checked={!recruitmentClosed}
                    label="新規メンバー募集"
                    onToggle={() => setRecruitmentClosed((v) => !v)}
                  />
                </div>
              </div>

              {/* Quiet iOS Grouped Destructive Actions */}
              <div className="bg-[var(--kn-surface)] rounded-[18px] overflow-hidden divide-y divide-[var(--kn-border-subtle)]">
                {isArchived ? (
                  <div className="py-3.5 px-4 text-[13px] font-medium text-[var(--kn-text-muted)] text-center">
                    このグループは終了済みです
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={onArchiveClub}
                    className="w-full py-3.5 px-4 text-[14px] font-semibold text-[#DC2626] hover:bg-[#FFF5F5] disabled:opacity-45 transition-colors smooth-tap"
                  >
                    このグループを終了する
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={onDeleteClub}
                  className="w-full py-3.5 px-4 text-[14px] font-semibold text-[#DC2626] hover:bg-[#FFF5F5] disabled:opacity-45 transition-colors smooth-tap"
                >
                  このグループを完全に削除する
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Pending Approval Queue */}
              {pendingRequests.length > 0 && (
                <div className="space-y-2">
                  <div className="px-1 text-[12px] font-semibold text-[var(--kn-text-muted)]">
                    参加申請 ({pendingRequests.length})
                  </div>
                  <div className="bg-[var(--kn-surface)] rounded-[18px] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                    {pendingRequests.map((req) => {
                      const reqAv = resolveKomaMemberAvatar(
                        req.name,
                        myName,
                        myDoodleIdx,
                        myAvatarUrl,
                        undefined,
                        { id: req.userId, doodleIdx: req.doodleIdx, avatarUrl: req.avatarUrl }
                      );
                      return (
                        <div key={req.id} className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <UserAvatar doodleIdx={reqAv.doodleIdx} customPhotoUrl={reqAv.photoUrl} sizeClass="w-9 h-9 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">{req.name}</div>
                                <div className="text-[11.5px] text-[var(--kn-text-muted)] truncate">
                                  {req.campusMeta} · {req.preferredTime}
                                  {req.attributeSummary ? ` · ${req.attributeSummary}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onRejectJoinRequest(req.id)}
                                className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-secondary)] transition-colors smooth-tap"
                              >
                                却下
                              </button>
                              <button
                                type="button"
                                onClick={() => onApproveJoinRequest(req.id)}
                                className="px-3 py-1.5 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap"
                              >
                                承認
                              </button>
                            </div>
                          </div>
                          {req.intro && <p className="text-[12.5px] text-[var(--kn-text-secondary)]">{req.intro}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Member Management */}
              <div className="space-y-2">
                <div className="px-1 text-[12px] font-semibold text-[var(--kn-text-muted)]">
                  メンバー ({members.length})
                </div>
                <div className="bg-[var(--kn-surface)] rounded-[18px] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                  {members.map((m) => {
                    const av = resolveKomaMemberAvatar(
                      m.name,
                      myName,
                      myDoodleIdx,
                      myAvatarUrl,
                      members.map((peer) => ({ id: peer.id, name: peer.name, doodleIdx: peer.doodleIdx, avatarUrl: peer.avatarUrl })),
                      { id: m.id, doodleIdx: m.doodleIdx, avatarUrl: m.avatarUrl }
                    );
                    const isSelf = Boolean(myUserId && m.id === myUserId) || m.name === (myName.trim() || 'あなた');
                    const managerCount = members.filter((mem) => mem.role === 'manager').length;
                    const canDemoteManager = m.role === 'manager' && managerCount > 1 && !isSelf;
                    const canModerate = !isSelf && (m.role !== 'manager' || managerCount > 1);
                    return (
                      <div key={m.id} className="p-3.5 space-y-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-9 h-9 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[14px] font-semibold text-[var(--kn-text-primary)]">{m.name}</span>
                              {m.role !== 'member' && (
                                <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                                  {m.role === 'manager' ? 'マネージャー' : '副マネージャー'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11.5px] text-[var(--kn-text-muted)] truncate">
                              {m.campusMeta}
                              {m.attributeSummary ? ` · ${m.attributeSummary}` : ''}
                              {m.preferredTime ? ` · ${m.preferredTime}` : ''}
                            </div>
                            {m.intro && <p className="text-[12px] text-[var(--kn-text-secondary)] mt-1">{m.intro}</p>}
                          </div>
                        </div>

                        {canModerate && (
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {m.role !== 'manager' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeMemberRole(
                                    m.id,
                                    m.role === 'sub_manager' ? 'member' : 'sub_manager'
                                  )
                                }
                                className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11.5px] font-semibold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                              >
                                {m.role === 'sub_manager' ? '副マネージャー解除' : '副マネージャーにする'}
                              </button>
                            ) : (
                              canDemoteManager && (
                                <button
                                  type="button"
                                  onClick={() => onChangeMemberRole(m.id, 'member')}
                                  className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11.5px] font-semibold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                                >
                                  権限を解除
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => onRemoveMember(m.id)}
                              className="px-3 py-1.5 rounded-full bg-[#FFF5F5] text-[11.5px] font-semibold text-[#DC2626] transition-colors smooth-tap"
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
