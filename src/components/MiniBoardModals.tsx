'use client';

import React, { useEffect, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { resolvePublicAppOrigin } from '@/lib/appUrl';
import {
  MINI_BOARD_CATEGORIES,
  MINI_BOARD_DESC_MAX_LEN,
  MINI_BOARD_NAME_MAX_LEN,
  MINI_BOARD_REASON_MAX_LEN,
  canRenameMiniBoard,
  getMiniBoardRole,
  normalizeMiniBoardSlug,
  validateMiniBoardApplication,
  type MiniBoardApplicationDraft,
  type MiniBoardApplicationRecord,
  type MiniBoardMetaRecord,
  type MiniBoardVisibility,
} from '@/lib/miniBoardSystem';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { BoardDirectoryItem } from '@/types/komanavi';

interface MiniBoardApplyModalProps {
  initialName?: string;
  existingBoards: BoardDirectoryItem[];
  applications: MiniBoardApplicationRecord[];
  actorId: string;
  actorName: string;
  isMasterUser?: boolean;
  onSubmitApplication: (
    draft: MiniBoardApplicationDraft,
    options?: { instantApprove?: boolean }
  ) => { ok: boolean; error?: string; openedImmediately?: boolean; slug?: string };
  onOpenBoardRoom: (boardName: string) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export function MiniBoardApplyModal({
  initialName = '',
  existingBoards,
  applications,
  actorId,
  isMasterUser = false,
  onSubmitApplication,
  onOpenBoardRoom,
  onToast,
  onClose,
}: MiniBoardApplyModalProps) {
  const sheet = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);

  const [tab, setTab] = useState<'create' | 'status'>('create');
  const [name, setName] = useState(initialName);
  const [category, setCategory] = useState<string>(MINI_BOARD_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [reason, setReason] = useState('');
  const [visibility, setVisibility] = useState<MiniBoardVisibility>('public');
  const [memberOnly, setMemberOnly] = useState(false);
  const [privateMemberView, setPrivateMemberView] = useState(false);
  const [agreedGuideline, setAgreedGuideline] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = () => {
    const draft: MiniBoardApplicationDraft = {
      visibility,
      memberOnly,
      privateMemberView: visibility === 'private' ? privateMemberView : false,
      agreedGuideline,
      name,
      description,
      category,
      reason,
    };

    const validation = validateMiniBoardApplication({
      draft,
      existingBoards,
      existingApplications: applications,
    });
    if (!validation.ok) {
      setFormError(validation.error);
      onToast(validation.error);
      return;
    }

    const res = onSubmitApplication(
      { ...draft, slug: validation.cleanSlug },
      { instantApprove: true }
    );
    if (!res.ok) {
      const err = res.error ?? 'ミニ板を作成できませんでした';
      setFormError(err);
      onToast(err);
      return;
    }

    setFormError(null);
    if (res.openedImmediately) {
      onClose();
      onOpenBoardRoom(validation.cleanName);
    } else {
      setTab('status');
      setName('');
      setDescription('');
      setReason('');
      setAgreedGuideline(false);
    }
  };

  const myApplications = applications.filter((a) => isMasterUser || a.applicantId === actorId);

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-50')}>
        <div onClick={sheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[76dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            sheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          {/* Header */}
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title inline-flex items-center gap-1.5">
                  <AppIcon name="boardM" className="w-4 h-4 text-[var(--kn-brand)] shrink-0" />
                  <span className="truncate">ミニ板を開設</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={sheet.animateClose}
                aria-label="閉じる"
                className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors kn-press"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>

            <SegmentedTabs
              className="mt-3"
              value={tab}
              onChange={(next) => {
                setTab(next);
                setFormError(null);
              }}
              options={[
                { value: 'create', label: '新規開設' },
                { value: 'status', label: `開設済み (${myApplications.length})` },
              ]}
            />
          </div>

          <div
            ref={sheet.scrollRef}
            className={`flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-4 ${
              tab === 'status' ? 'bg-[var(--kn-bg)] safe-sheet-pb' : ''
            }`}
          >
            {tab === 'status' ? (
              <div className="space-y-3">
                {myApplications.length === 0 ? (
                  <EmptyStateCard
                    borderless
                    emoji="📌"
                    title="開設済みのミニ板はありません"
                    description="ゼミ・趣味・授業ごとに開設したミニ板が表示されます"
                  />
                ) : (
                  myApplications.map((app) => {
                    const badgeCls =
                      app.status === 'approved'
                        ? 'crayon-green-badge'
                        : app.status === 'rejected'
                          ? 'bg-[var(--kn-badge-pink-bg)] text-[var(--kn-status-danger)]'
                          : 'crayon-yellow-badge';
                    const statusLabel =
                      app.status === 'approved' ? '開設済み' : app.status === 'rejected' ? '閉鎖・停止' : '準備中';
                    return (
                      <div key={app.id} className="kn-section-card p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">
                              {app.name}
                            </span>
                            <span className="px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                              {app.visibility === 'private' ? '非公開' : '公開'}
                            </span>
                            {app.memberOnly && (
                              <span className="px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                                メンバー承認制
                              </span>
                            )}
                          </div>
                          <span className={`px-2.5 py-0.5 kn-tag shrink-0 ${badgeCls}`}>
                            {statusLabel}
                          </span>
                        </div>
                        <div className="kn-meta">
                          {app.category} · {app.reason}
                        </div>
                        {app.status === 'rejected' && app.rejectReason && (
                          <p className="text-[12px] font-medium text-[var(--kn-status-danger)]">
                            停止理由: {app.rejectReason}
                          </p>
                        )}
                        {app.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenBoardRoom(app.name);
                            }}
                            className="w-full h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors kn-press"
                          >
                            ミニ板を開く
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {/* タイトル */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <label className="font-bold text-[var(--kn-text-primary)]">
                      タイトル<span className="text-[var(--kn-status-danger)] ml-0.5">*</span>
                    </label>
                    <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                      {Array.from(name).length}/{MINI_BOARD_NAME_MAX_LEN}
                    </span>
                  </div>
                  <input
                    type="text"
                    maxLength={MINI_BOARD_NAME_MAX_LEN}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="ミニ板の名前"
                    className="kn-input w-full px-3.5 py-2.5 font-semibold"
                  />
                </div>

                {/* カテゴリー */}
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-bold text-[var(--kn-text-primary)]">
                    カテゴリー<span className="text-[var(--kn-status-danger)] ml-0.5">*</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {MINI_BOARD_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold transition-colors kn-press ${
                          category === cat
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 公開設定 */}
                <div className="space-y-2">
                  <label className="block text-[12px] font-bold text-[var(--kn-text-primary)]">公開設定</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setVisibility('public');
                        setPrivateMemberView(false);
                      }}
                      className={`p-3 rounded-[var(--kn-radius-md)] border text-left transition-colors kn-press ${
                        visibility === 'public'
                          ? 'bg-[var(--kn-surface)] border-[var(--kn-border-focus)]'
                          : 'bg-[var(--kn-surface-subtle)] border-transparent'
                      }`}
                    >
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">公開</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
                        学内検索から参加・閲覧可能
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisibility('private')}
                      className={`p-3 rounded-[var(--kn-radius-md)] border text-left transition-colors kn-press ${
                        visibility === 'private'
                          ? 'bg-[var(--kn-surface)] border-[var(--kn-border-focus)]'
                          : 'bg-[var(--kn-surface-subtle)] border-transparent'
                      }`}
                    >
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">非公開</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
                        招待リンクからのみ入室
                      </div>
                    </button>
                  </div>

                  <div className="kn-card-subtle p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">メンバー承認制</div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                          承認されたメンバーのみ投稿可能
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={memberOnly}
                        onClick={() => {
                          setMemberOnly((v) => {
                            const next = !v;
                            if (!next) setPrivateMemberView(false);
                            return next;
                          });
                        }}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          memberOnly ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                            memberOnly ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    {visibility === 'private' && memberOnly && (
                      <label className="flex items-center gap-2 text-[12px] text-[var(--kn-text-primary)] font-semibold cursor-pointer pt-2 border-t border-[var(--kn-border-subtle)]">
                        <input
                          type="checkbox"
                          checked={privateMemberView}
                          onChange={(e) => setPrivateMemberView(e.target.checked)}
                          className="accent-[var(--kn-brand)]"
                        />
                        <span>メンバー以外の閲覧も制限する</span>
                      </label>
                    )}
                  </div>
                </div>

                {/* 紹介・説明 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <label className="font-bold text-[var(--kn-text-primary)]">紹介・説明</label>
                    <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                      {Array.from(description).length}/{MINI_BOARD_DESC_MAX_LEN}
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={MINI_BOARD_DESC_MAX_LEN}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="説明を入力"
                    className="kn-input w-full px-3.5 py-2.5 resize-none"
                  />
                </div>

                {/* 開設目的・ルールメモ */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <label className="font-bold text-[var(--kn-text-primary)]">
                      開設目的・一言テーマ<span className="text-[var(--kn-status-danger)] ml-0.5">*</span>
                    </label>
                    <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                      {Array.from(reason).length}/{MINI_BOARD_REASON_MAX_LEN}
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={MINI_BOARD_REASON_MAX_LEN}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="目的・ルールを入力"
                    className="kn-input w-full px-3.5 py-2.5 resize-none"
                  />
                </div>

                {/* ガイドライン同意 */}
                <label className="kn-card-subtle flex items-start gap-2.5 p-3.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={agreedGuideline}
                    onChange={(e) => setAgreedGuideline(e.target.checked)}
                    className="mt-0.5 accent-[var(--kn-brand)] shrink-0"
                  />
                  <span className="text-[11px] text-[var(--kn-text-secondary)] leading-[1.55]">
                    誹謗中傷・違法行為・営利勧誘・個人情報収集を行わないことに同意します（管理責任は開設マネージャーに帰属します）。
                  </span>
                </label>

                {formError && (
                  <p role="alert" className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)]">
                    {formError}
                  </p>
                )}
              </div>
            )}
          </div>

          {tab === 'create' && (
            <div className="px-4 pt-3 safe-sheet-pb border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface-elevated)] shrink-0">
              <button
                type="button"
                onClick={handleSubmit}
                className="w-full h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors kn-press"
              >
                ミニ板を開設する
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}

interface MiniBoardManagerModalProps {
  boardName: string;
  meta: MiniBoardMetaRecord;
  actorId: string;
  actorName: string;
  actorFaculty?: string;
  isMasterUser?: boolean;
  onUpdateMeta: (nextMeta: MiniBoardMetaRecord, renamedFrom?: string) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export function MiniBoardManagerModal({
  boardName,
  meta,
  actorId,
  actorName,
  actorFaculty,
  isMasterUser = false,
  onUpdateMeta,
  onToast,
  onClose,
}: MiniBoardManagerModalProps) {
  const sheet = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);

  const actorRole = getMiniBoardRole(meta, actorId, actorName);
  const isManager = actorRole === 'manager' || isMasterUser;
  const isSubManager = actorRole === 'sub_manager';
  const isStaff = isManager || isSubManager;
  const isMember =
    meta.managerId === actorId ||
    meta.subManagerIds.includes(actorId) ||
    meta.memberIds.includes(actorId);
  const hasPendingJoin = meta.pendingMemberRequests.some((r) => r.userId === actorId);
  const subManagerNames = meta.subManagerNames ?? [];
  const bannedAuthors = meta.bannedAuthorNames ?? [];

  const renameCheck = canRenameMiniBoard(meta, isMasterUser ? meta.managerId : actorId);
  const [renameDraft, setRenameDraft] = useState(meta.name || boardName);
  const [descDraft, setDescDraft] = useState(meta.description || '');
  const [newSubManagerName, setNewSubManagerName] = useState('');
  const [newManagerTargetName, setNewManagerTargetName] = useState('');

  useEffect(() => {
    setRenameDraft(meta.name || boardName);
    setDescDraft(meta.description || '');
  }, [meta.name, meta.description, boardName]);

  const shareUrl = `${resolvePublicAppOrigin()}/?mini=${encodeURIComponent(normalizeMiniBoardSlug(meta.slug))}`;

  const handleCopyUrl = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(shareUrl);
    } else {
      onToast(shareUrl);
    }
  };

  const handleRename = () => {
    const clean = renameDraft.trim();
    if (!clean || Array.from(clean).length > MINI_BOARD_NAME_MAX_LEN) {
      onToast(`タイトルは1〜${MINI_BOARD_NAME_MAX_LEN}文字で入力してください`);
      return;
    }
    if (clean === meta.name) return;
    if (!renameCheck.allowed) {
      onToast(renameCheck.reason || 'タイトルを変更できません');
      return;
    }
    onUpdateMeta({ ...meta, name: clean }, meta.name);
  };

  const handleSaveDescription = () => {
    const cleanDesc = descDraft.trim().slice(0, MINI_BOARD_DESC_MAX_LEN);
    onUpdateMeta({ ...meta, description: cleanDesc });
  };

  const handleAddSubManager = () => {
    const clean = newSubManagerName.trim();
    if (!clean) return;
    if (clean === meta.managerName) {
      onToast('管理人本人です');
      return;
    }
    if (subManagerNames.includes(clean)) {
      onToast(`${clean}さんはすでに副管理人です`);
      return;
    }
    onUpdateMeta({
      ...meta,
      subManagerNames: [...subManagerNames, clean],
    });
    setNewSubManagerName('');
  };

  const handleTransferManager = () => {
    const clean = newManagerTargetName.trim();
    if (!clean || clean === meta.managerName) return;
    onUpdateMeta({
      ...meta,
      managerName: clean,
      subManagerNames: subManagerNames.filter((n) => n !== clean),
    });
    setNewManagerTargetName('');
  };

  const handleRequestMember = () => {
    if (isMember || hasPendingJoin) return;
    onUpdateMeta({
      ...meta,
      pendingMemberRequests: [
        ...meta.pendingMemberRequests,
        {
          userId: actorId,
          name: actorName || '在学生',
          faculty: actorFaculty,
          requestedAt: new Date().toISOString(),
        },
      ],
    });
  };

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-50')}>
        <div onClick={sheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'h-[76dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            sheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title truncate">ミニ板の管理</h3>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 kn-tag crayon-amber-badge">
                    管理人 · {meta.managerName}
                  </span>
                  {subManagerNames.length > 0 && (
                    <span className="px-2 py-0.5 kn-tag crayon-yellow-badge font-num tabular-nums">
                      副管理人 {subManagerNames.length}名
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={sheet.animateClose}
                aria-label="閉じる"
                className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors kn-press"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div ref={sheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar bg-[var(--kn-bg)] p-4 safe-sheet-pb space-y-3">
            <div className="kn-section-card p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]">
                  {meta.visibility === 'private' ? '非公開' : '公開'}
                </span>
                <span className="px-2.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                  {meta.memberOnly ? 'メンバー承認制' : '自由投稿'}
                </span>
                <span className="px-2.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                  {meta.category}
                </span>
              </div>
              {meta.description && (
                <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.55] whitespace-pre-line">
                  {meta.description}
                </p>
              )}

              {/* Active Manager / Sub-Manager Roster */}
              <div className="pt-2 border-t border-[var(--kn-border-subtle)] flex items-center gap-1.5 flex-wrap">
                <span className="px-2.5 py-0.5 kn-tag crayon-amber-badge">
                  ★ 管理人: {meta.managerName}
                </span>
                {subManagerNames.map((subName) => (
                  <span
                    key={subName}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 kn-tag crayon-yellow-badge"
                  >
                    <span>◆ 副管理人: {subName}</span>
                    {isManager && (
                      <button
                        type="button"
                        aria-label={`${subName}の副管理人を解除`}
                        onClick={() => {
                          onUpdateMeta({
                            ...meta,
                            subManagerNames: subManagerNames.filter((n) => n !== subName),
                          });
                        }}
                        className="min-w-[36px] min-h-[36px] -my-2 -mr-2 inline-flex items-center justify-center rounded-full text-[11px] opacity-75 hover:opacity-100 kn-press"
                      >
                        ✕
                      </button>
                    )}
                  </span>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)] min-w-0">
                <span className="font-mono text-[11px] text-[var(--kn-text-secondary)] truncate min-w-0 flex-1">{shareUrl}</span>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 transition-colors kn-press"
                >
                  リンクコピー
                </button>
              </div>
            </div>

            {meta.memberOnly && !isMember && (
              <div className="kn-section-card p-4 space-y-2.5">
                <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">参加申請</div>
                <p className="kn-meta">
                  承認制のため、投稿には管理人または副管理人の承認が必要です。
                </p>
                <button
                  type="button"
                  disabled={hasPendingJoin}
                  onClick={handleRequestMember}
                  className={`w-full h-10 rounded-[var(--kn-radius-sm)] text-[13px] font-bold transition-colors kn-press ${
                    hasPendingJoin
                      ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                  }`}
                >
                  {hasPendingJoin ? '承認待ち' : '参加をリクエスト'}
                </button>
              </div>
            )}

            {isStaff && (
              <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)]">
                {isManager && (
                  <>
                    <div className="p-4 space-y-2.5">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">投稿権限の設定</div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[12px] text-[var(--kn-text-secondary)]">
                          承認されたメンバーのみ投稿可能にする
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={meta.memberOnly}
                          onClick={() => {
                            onUpdateMeta({ ...meta, memberOnly: !meta.memberOnly });
                          }}
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                            meta.memberOnly ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                              meta.memberOnly ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                      {meta.visibility === 'private' && meta.memberOnly && (
                        <label className="flex items-center gap-2 text-[12px] text-[var(--kn-text-primary)] font-semibold cursor-pointer pt-1">
                          <input
                            type="checkbox"
                            checked={meta.privateMemberView}
                            onChange={(e) => onUpdateMeta({ ...meta, privateMemberView: e.target.checked })}
                            className="accent-[var(--kn-brand)]"
                          />
                          <span>メンバー以外の閲覧も制限する</span>
                        </label>
                      )}
                    </div>

                    <div className="p-4 space-y-2.5">
                      <span className="text-[13px] font-bold text-[var(--kn-text-primary)] block">副管理人の設定</span>
                      <p className="kn-meta">副管理人はお知らせ固定・削除・書き込み制限・参加承認ができます。</p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newSubManagerName}
                          onChange={(e) => setNewSubManagerName(e.target.value)}
                          placeholder="追加するニックネームを入力"
                          className="kn-input flex-1 min-w-0 px-3 py-2 text-[13px]"
                        />
                        <button
                          type="button"
                          onClick={handleAddSubManager}
                          className="min-h-[40px] px-3.5 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-badge-yellow-bg)] text-[var(--kn-badge-yellow-ink)] text-[12px] font-bold shrink-0 transition-opacity hover:opacity-90 kn-press"
                        >
                          副管理人に追加
                        </button>
                      </div>
                    </div>

                    <div className="p-4 space-y-2.5">
                      <span className="text-[13px] font-bold text-[var(--kn-text-primary)] block">タイトル・ルール編集</span>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={MINI_BOARD_NAME_MAX_LEN}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className="kn-input flex-1 min-w-0 px-3 py-2"
                        />
                        <button
                          type="button"
                          onClick={handleRename}
                          className="min-h-[40px] px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 transition-colors kn-press"
                        >
                          保存
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={MINI_BOARD_DESC_MAX_LEN}
                          value={descDraft}
                          onChange={(e) => setDescDraft(e.target.value)}
                          placeholder="掲示板の説明・禁止事項など"
                          className="kn-input flex-1 min-w-0 px-3 py-2 text-[13px]"
                        />
                        <button
                          type="button"
                          onClick={handleSaveDescription}
                          className="min-h-[40px] px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold shrink-0 transition-colors kn-press"
                        >
                          説明保存
                        </button>
                      </div>
                    </div>

                    <div className="p-4 space-y-2">
                      <span className="text-[13px] font-bold text-[var(--kn-text-primary)] block">管理人の引き継ぎ</span>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newManagerTargetName}
                          onChange={(e) => setNewManagerTargetName(e.target.value)}
                          placeholder="次の管理人のニックネーム"
                          className="kn-input flex-1 min-w-0 px-3 py-2 text-[13px]"
                        />
                        <button
                          type="button"
                          onClick={handleTransferManager}
                          className="min-h-[40px] px-3.5 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-badge-amber-bg)] text-[var(--kn-status-warning)] text-[12px] font-bold shrink-0 transition-opacity hover:opacity-90 kn-press"
                        >
                          引き継ぐ
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {bannedAuthors.length > 0 && (
                  <div className="p-4 space-y-2">
                    <div className="font-num tabular-nums text-[13px] font-bold text-[var(--kn-text-primary)]">
                      書き込み制限中のユーザー ({bannedAuthors.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {bannedAuthors.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => {
                            onUpdateMeta({
                              ...meta,
                              bannedAuthorNames: bannedAuthors.filter((n) => n !== name),
                            });
                          }}
                          className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-badge-pink-bg)] text-[var(--kn-status-danger)] text-[11px] font-bold inline-flex items-center gap-1 transition-opacity hover:opacity-90 kn-press"
                        >
                          <span>{name}</span>
                          <span>×解除</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-4 space-y-2.5">
                  <div className="font-num tabular-nums text-[13px] font-bold text-[var(--kn-text-primary)]">
                    参加申請 ({meta.pendingMemberRequests.length})
                  </div>
                  {meta.pendingMemberRequests.length === 0 ? (
                    <p className="kn-meta">参加申請はありません</p>
                  ) : (
                    <div className="space-y-2">
                      {meta.pendingMemberRequests.map((req) => (
                        <div
                          key={req.userId}
                          className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{req.name}</div>
                            <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                              {req.faculty || '在学生'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateMeta({
                                  ...meta,
                                  memberIds: Array.from(new Set([...meta.memberIds, req.userId])),
                                  pendingMemberRequests: meta.pendingMemberRequests.filter(
                                    (r) => r.userId !== req.userId
                                  ),
                                });
                              }}
                              className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11px] font-bold transition-colors kn-press"
                            >
                              承認
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateMeta({
                                  ...meta,
                                  pendingMemberRequests: meta.pendingMemberRequests.filter(
                                    (r) => r.userId !== req.userId
                                  ),
                                });
                              }}
                              className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[11px] font-semibold transition-colors kn-press"
                            >
                              見送り
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
