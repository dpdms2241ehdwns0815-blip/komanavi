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
        <header className="px-4 pt-[max(0.75rem,var(--sat))] pb-3 bg-[var(--kn-surface)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="戻る"
              className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] flex items-center justify-center transition-colors smooth-tap"
            >
              <AppIcon name="chevronLeft" className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">マネージャー管理</h2>
              <p className="text-[11px] text-[var(--kn-text-muted)] truncate">{room.title}</p>
            </div>
          </div>
          {tab === 'settings' && !isArchived && (
            <button
              type="button"
              disabled={saving || title.trim().length < 4 || description.trim().length < 8}
              onClick={handleSave}
              className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold disabled:opacity-40 transition-colors smooth-tap"
            >
              保存
            </button>
          )}
        </header>

        {/* Sub Tabs */}
        <div className="grid grid-cols-2 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] shrink-0">
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`relative py-2.5 text-[12.5px] transition-colors ${
              tab === 'settings' ? 'font-bold text-[var(--kn-text-primary)]' : 'font-medium text-[var(--kn-text-muted)]'
            }`}
          >
            グループ設定・お知らせ
            {tab === 'settings' && <span className="absolute bottom-0 inset-x-8 h-[2px] rounded-full bg-[var(--kn-text-primary)]" />}
          </button>
          <button
            type="button"
            onClick={() => setTab('members')}
            className={`relative py-2.5 text-[12.5px] inline-flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'members' ? 'font-bold text-[var(--kn-text-primary)]' : 'font-medium text-[var(--kn-text-muted)]'
            }`}
          >
            <span>メンバー管理 ({members.length})</span>
            {pendingRequests.length > 0 && (
              <span className="px-1.5 py-0.5 kn-tag bg-[#F04452] text-[#FFFFFF] leading-none">
                {pendingRequests.length}
              </span>
            )}
            {tab === 'members' && <span className="absolute bottom-0 inset-x-8 h-[2px] rounded-full bg-[var(--kn-text-primary)]" />}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar px-3.5 py-3.5 space-y-3 pb-10">
          {tab === 'settings' ? (
            <>
              <div className="kn-section-card p-4 space-y-3.5">
                <div className="space-y-1.5">
                  <label className="text-[11.5px] font-bold text-[var(--kn-text-primary)]">グループ名（4〜48字）</label>
                  <input
                    type="text"
                    maxLength={48}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="kn-input w-full px-3.5 py-2.5 text-[13px]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11.5px] font-bold text-[var(--kn-text-primary)]">紹介・ルール（8〜260字）</label>
                  <textarea
                    rows={3}
                    maxLength={260}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="kn-input w-full px-3.5 py-2.5 text-[12.5px] resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11.5px] font-bold text-[var(--kn-text-primary)]">マネージャーお知らせ（グループ＆トーク上部固定）</label>
                  <textarea
                    rows={2}
                    maxLength={200}
                    value={pinnedAnnouncement}
                    onChange={(e) => setPinnedAnnouncement(e.target.value)}
                    placeholder="お知らせを入力"
                    className="kn-input w-full px-3.5 py-2.5 text-[12.5px] resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1.5">
                    <label className="text-[11.5px] font-bold text-[var(--kn-text-primary)]">活動場所</label>
                    <input
                      type="text"
                      value={campusSpot}
                      onChange={(e) => setCampusSpot(e.target.value)}
                      placeholder="場所を入力"
                      className="kn-input w-full px-3 py-2 text-[12px]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11.5px] font-bold text-[var(--kn-text-primary)]">対象・条件メモ</label>
                    <input
                      type="text"
                      value={targetConditionLabel}
                      onChange={(e) => setTargetConditionLabel(e.target.value)}
                      placeholder="対象・条件"
                      className="kn-input w-full px-3 py-2 text-[12px]"
                    />
                  </div>
                </div>
              </div>

              {/* Cover Image (optional) */}
              <div className="kn-section-card p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {room.coverImageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={room.coverImageUrl}
                        alt={`${room.title} の代表画像`}
                        className="w-12 h-12 rounded-xl object-cover shrink-0 border border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)]"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] flex items-center justify-center text-[var(--kn-text-muted)] shrink-0">
                        <AppIcon name="camera" className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">代表画像</div>
                      <div className="text-[11px] text-[var(--kn-text-muted)] mt-0.5 truncate">
                        {room.coverImageUrl ? '設定済み · サイズ/切り抜き調整可' : '未設定の場合はメンバーアイコンタイル'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {room.coverImageUrl && (
                      <button
                        type="button"
                        disabled={coverUploading || saving}
                        onClick={() => onUpdateCoverFile(null)}
                        className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[#FFEEEE] text-[11.5px] font-bold text-[var(--kn-text-secondary)] hover:text-[#BC1B2A] disabled:opacity-45 transition-colors smooth-tap"
                      >
                        削除
                      </button>
                    )}
                    <label className="px-3.5 py-1.5 kn-control bg-[#191F28] text-[#FFFFFF] text-[11.5px] font-bold cursor-pointer smooth-tap">
                      {coverUploading ? '保存中...' : room.coverImageUrl ? '変更' : '設定'}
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
                  <p role="alert" className="text-[11.5px] font-semibold text-[#BC1B2A]">
                    {coverError}
                  </p>
                )}
              </div>

              <div className="kn-section-card p-4">
                <CircleBadgePicker
                  enabled={circleBadgeEnabled}
                  onToggleEnabled={setCircleBadgeEnabled}
                  label={circleBadgeLabel}
                  onChangeLabel={setCircleBadgeLabel}
                  tone={circleBadgeTone}
                  onChangeTone={setCircleBadgeTone}
                />
              </div>

              {/* Capacity & Approval & Recruitment Toggles */}
              <div className="kn-section-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">定員（上限なし可）</div>
                    <div className="text-[11px] text-[var(--kn-text-muted)]">グループメンバーの上限人数</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsUnlimited((v) => !v)}
                    className={`px-3 py-1.5 kn-control text-[11.5px] font-bold transition-colors smooth-tap ${
                      isUnlimited
                        ? 'bg-[#191F28] text-[#FFFFFF]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {isUnlimited ? '無制限 ON' : '上限あり'}
                  </button>
                </div>
                {!isUnlimited && (
                  <div className="flex items-center gap-2">
                    <span className="text-[11.5px] text-[var(--kn-text-secondary)]">最大</span>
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
                      className="kn-input w-20 px-2.5 py-1.5 font-num text-[12px] font-bold text-center"
                    />
                    <span className="text-[11.5px] text-[var(--kn-text-secondary)]">名</span>
                    <span className="text-[11px] text-[var(--kn-text-muted)]">（{minMaxMembers}名〜）</span>
                  </div>
                )}

                <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">参加承認制</div>
                    <div className="text-[11px] text-[var(--kn-text-muted)]">
                      {joinApprovalRequired ? 'マネージャー確認後にトーク参加' : '申請なしですぐ参加'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setJoinApprovalRequired((v) => !v)}
                    className={`px-3 py-1.5 kn-control text-[11.5px] font-bold transition-colors smooth-tap ${
                      joinApprovalRequired
                        ? 'bg-[#191F28] text-[#FFFFFF]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    {joinApprovalRequired ? '承認制 ON' : '即参加'}
                  </button>
                </div>

                <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">新規参加募集</div>
                    <div className="text-[11px] text-[var(--kn-text-muted)]">
                      {recruitmentClosed ? '新規入室を一時停止中' : '新しいメンバーを受付中'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRecruitmentClosed((v) => !v)}
                    className={`px-3 py-1.5 kn-control text-[11.5px] font-bold transition-colors smooth-tap ${
                      recruitmentClosed
                        ? 'bg-[#FFEEEE] text-[#BC1B2A]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {recruitmentClosed ? '募集停止中' : '募集中'}
                  </button>
                </div>
              </div>

              <div className="kn-section-card p-3.5 space-y-2.5">
                {isArchived ? (
                  <div className="w-full py-2.5 px-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] text-[12px] font-semibold text-[var(--kn-text-secondary)] text-center">
                    このグループは終了済みです
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={onArchiveClub}
                    className="w-full py-2.5 rounded-2xl bg-[#FFEEEE] hover:bg-[#FFE0E2] text-[12.5px] font-bold text-[#BC1B2A] disabled:opacity-45 transition-colors smooth-tap"
                  >
                    このグループを終了する
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={onDeleteClub}
                  className="w-full py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[#FFEEEE] text-[12.5px] font-bold text-[#D22030] disabled:opacity-45 transition-colors smooth-tap"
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
                  <div className="px-1 text-[12px] font-bold text-[var(--kn-text-secondary)]">
                    承認待ちの参加申請 ({pendingRequests.length}件)
                  </div>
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
                    <div
                      key={req.id}
                      className="kn-section-card p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar doodleIdx={reqAv.doodleIdx} customPhotoUrl={reqAv.photoUrl} sizeClass="w-8 h-8 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{req.name}</div>
                            <div className="text-[11px] text-[var(--kn-text-muted)]">
                              {req.campusMeta} · {req.preferredTime}
                              {req.attributeSummary ? ` · ${req.attributeSummary}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onRejectJoinRequest(req.id)}
                            className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-secondary)] transition-colors smooth-tap"
                          >
                            却下
                          </button>
                          <button
                            type="button"
                            onClick={() => onApproveJoinRequest(req.id)}
                            className="px-3 py-1 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11px] font-bold transition-colors smooth-tap"
                          >
                            承認
                          </button>
                        </div>
                      </div>
                      {req.intro && <p className="text-[12px] text-[var(--kn-text-secondary)]">{req.intro}</p>}
                    </div>
                    );
                  })}
                </div>
              )}

              {/* Active Member Management */}
              <div className="space-y-2">
                <div className="px-1 text-[12px] font-bold text-[var(--kn-text-secondary)]">
                  メンバー管理 ({members.length}名)
                </div>
                <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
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
                      <div key={m.id} className="p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <UserAvatar doodleIdx={av.doodleIdx} customPhotoUrl={av.photoUrl} sizeClass="w-9 h-9" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[13px] font-bold text-ink-primary">{m.name}</span>
                                <span className="px-1.5 py-[1px] rounded bg-surface-subtle text-[11px] font-bold text-ink-primary">
                                  {m.role === 'manager'
                                    ? 'マネージャー'
                                    : m.role === 'sub_manager'
                                      ? '副マネージャー'
                                      : 'メンバー'}
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-muted)]">
                                {m.campusMeta}
                                {m.attributeSummary ? ` · ${m.attributeSummary}` : ''}
                                {m.preferredTime ? ` · ${m.preferredTime}` : ''}
                              </div>
                              {m.intro && <p className="text-[11px] text-ink-secondary mt-0.5">{m.intro}</p>}
                            </div>
                          </div>
                        </div>

                        {canModerate && (
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {m.role !== 'manager' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onChangeMemberRole(
                                      m.id,
                                      m.role === 'sub_manager' ? 'member' : 'sub_manager'
                                    )
                                  }
                                  className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] border border-line-subtle text-[11px] font-bold text-ink-primary"
                                >
                                  {m.role === 'sub_manager' ? '権限を解除' : '副マネージャー任命'}
                                </button>
                              </>
                            ) : (
                              canDemoteManager && (
                                <button
                                  type="button"
                                  onClick={() => onChangeMemberRole(m.id, 'member')}
                                  className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] border border-line-subtle text-[11px] font-bold text-ink-primary"
                                >
                                  マネージャー解除
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => onRemoveMember(m.id)}
                              className="px-2.5 py-1 kn-control bg-[#FFEEEE] border border-[#FFD4D6] text-[11px] font-bold text-[#BC1B2A]"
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
