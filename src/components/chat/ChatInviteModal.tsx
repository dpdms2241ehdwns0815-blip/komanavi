'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { ModalPortal } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { UserAvatar } from '@/components/UserAvatar';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import type { ChatInviteCandidate } from '@/lib/dmInviteCandidates';
import type { DmThread } from '@/types/komanavi';

export interface ChatInviteModalProps {
  open: boolean;
  mode: 'create' | 'invite';
  candidates: ChatInviteCandidate[];
  /** Optional expanded pool searched when the user enters a query (create mode). */
  searchCandidates?: ChatInviteCandidate[];
  /** Existing DM threads used to surface matching group talks (create mode). */
  existingThreads?: DmThread[];
  onClose: () => void;
  onConfirmDirect?: (target: ChatInviteCandidate) => void;
  onCreateGroup?: (payload: { title: string; candidates: ChatInviteCandidate[] }) => void;
  onConfirmInvite?: (candidates: ChatInviteCandidate[]) => void;
  onOpenExistingThread?: (threadId: string) => void;
  /** Optional circle badge configurator rendered in Step 2 (group setup). */
  renderGroupExtra?: () => React.ReactNode;
}

export function ChatInviteModal({
  open,
  mode,
  candidates,
  searchCandidates,
  existingThreads = [],
  onClose,
  onConfirmDirect,
  onCreateGroup,
  onConfirmInvite,
  onOpenExistingThread,
  renderGroupExtra,
}: ChatInviteModalProps) {
  const [step, setStep] = useState<'select' | 'group'>('select');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const chipsDrag = useHorizontalDragScroll();

  useEffect(() => {
    if (!open) {
      setStep('select');
      setSearchQuery('');
      setSelectedIds([]);
      setGroupTitle('');
    }
  }, [open]);

  const pool = searchCandidates && searchCandidates.length > 0 ? searchCandidates : candidates;

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return candidates;
    return pool.filter(
      (c) => c.name.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q)
    );
  }, [candidates, pool, searchQuery]);

  const selectedCandidates = useMemo(() => {
    const byId = new Map<string, ChatInviteCandidate>();
    for (const c of pool) {
      if (!byId.has(c.id)) byId.set(c.id, c);
    }
    for (const c of candidates) {
      if (!byId.has(c.id)) byId.set(c.id, c);
    }
    return selectedIds.map((id) => byId.get(id)).filter((c): c is ChatInviteCandidate => Boolean(c));
  }, [candidates, pool, selectedIds]);

  const matchingGroupThreads = useMemo(() => {
    if (mode !== 'create' || selectedCandidates.length < 2) return [];
    return existingThreads.filter((th) => {
      if (th.category === '公式・通知' || th.category === '友だち') return false;
      const memberIds = new Set((th.members ?? []).map((m) => m.id));
      const memberNames = new Set((th.members ?? []).map((m) => m.name.trim()));
      return selectedCandidates.every((sel) => memberIds.has(sel.id) || memberNames.has(sel.name.trim()));
    });
  }, [existingThreads, mode, selectedCandidates]);

  if (!open) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handlePrimaryHeaderAction = () => {
    if (selectedCandidates.length === 0) return;
    if (mode === 'invite') {
      onConfirmInvite?.(selectedCandidates);
      return;
    }
    if (selectedCandidates.length === 1) {
      onConfirmDirect?.(selectedCandidates[0]);
      return;
    }
    if (step === 'select') {
      setStep('group');
      return;
    }
    onCreateGroup?.({
      title: groupTitle.trim(),
      candidates: selectedCandidates,
    });
  };

  const defaultGroupPlaceholder = selectedCandidates
    .slice(0, 4)
    .map((s) => s.name)
    .join(', ');

  const isGroupSetup = mode === 'create' && step === 'group' && selectedCandidates.length >= 2;
  const headerRightNeedsNext = mode === 'create' && step === 'select' && selectedCandidates.length >= 2;
  const headerActionDisabled = selectedCandidates.length === 0;

  return (
    <ModalPortal>
      <TabletFloatingWindow
        zIndexClass="z-[75]"
        mobileBgClass="bg-[var(--kn-surface)]"
        widthClass="lg:w-[min(540px,calc(100%-48px))]"
        heightClass="lg:h-[min(84dvh,760px)]"
        onBackdropClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isGroupSetup ? 'グループ設定' : '友だちを招待'}
          className="relative w-full h-full bg-[var(--kn-surface)] lg:bg-[#FFFFFF] flex flex-col pt-[var(--sat)] lg:pt-0 pb-[var(--sab)] lg:pb-0 anim-slide lg:animate-none"
        >
        {/* Top KakaoTalk-style Navigation Bar */}
        <header className="h-14 px-4 flex items-center justify-between gap-2 shrink-0 bg-[var(--kn-surface)]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label={isGroupSetup ? '選択画面に戻る' : '閉じる'}
              onClick={() => {
                if (isGroupSetup) setStep('select');
                else onClose();
              }}
              className="w-10 h-10 -ml-2 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
            >
              <AppIcon name="chevronLeft" className="w-5 h-5" />
            </button>
            <h3 className="text-[17px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate">
              {isGroupSetup ? 'グループ設定' : '友だちを招待'}
            </h3>
          </div>

          <button
            type="button"
            disabled={headerActionDisabled}
            onClick={handlePrimaryHeaderAction}
            className={`min-h-[40px] px-2 inline-flex items-center gap-1 text-[15px] font-bold shrink-0 kn-press smooth-tap transition-colors ${
              headerActionDisabled
                ? 'text-[var(--kn-text-muted)] cursor-not-allowed'
                : 'text-[var(--kn-brand)]'
            }`}
          >
            {!headerActionDisabled && !isGroupSetup && (
              <span className="font-num tabular-nums">{selectedCandidates.length}</span>
            )}
            <span>{headerRightNeedsNext ? '次へ' : '確認'}</span>
          </button>
        </header>

        {isGroupSetup ? (
          /* Step 2: Group Chat Info Setup */
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-7 pb-8 space-y-6">
            <div className="flex flex-col items-center">
              <div className="relative w-24 h-20 flex items-center justify-center">
                {selectedCandidates[0] && (
                  <div className="absolute left-2 top-0.5 rounded-[22px] overflow-hidden ring-[3px] ring-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)]">
                    <UserAvatar
                      doodleIdx={selectedCandidates[0].doodleIdx}
                      customPhotoUrl={selectedCandidates[0].avatarUrl}
                      sizeClass="w-14 h-14"
                    />
                  </div>
                )}
                {selectedCandidates[1] && (
                  <div className="absolute right-2 bottom-0 rounded-[22px] overflow-hidden ring-[3px] ring-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)]">
                    <UserAvatar
                      doodleIdx={selectedCandidates[1].doodleIdx}
                      customPhotoUrl={selectedCandidates[1].avatarUrl}
                      sizeClass="w-14 h-14"
                    />
                  </div>
                )}
              </div>
              {selectedCandidates.length > 2 && (
                <div className="mt-2 text-[11px] font-semibold text-[var(--kn-text-muted)] font-num">
                  {selectedCandidates.length}名の友だちを選択中
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <label htmlFor="komanavi-group-title-input" className="font-semibold text-[var(--kn-text-secondary)]">
                  グループ名
                </label>
                <span className="font-num text-[var(--kn-text-muted)]">{groupTitle.length}/50</span>
              </div>
              <input
                id="komanavi-group-title-input"
                type="text"
                maxLength={50}
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder={defaultGroupPlaceholder}
                className="kn-input w-full h-12 px-3.5 text-[15px] font-medium"
              />
            </div>

            {renderGroupExtra && (
              <div className="pt-1">{renderGroupExtra()}</div>
            )}
          </div>
        ) : (
          /* Step 1: Invite / Friend Picker */
          <>
            {/* Selected Avatar Strip with Top-Right X Badge */}
            {selectedCandidates.length > 0 && (
              <div
                {...chipsDrag.handlers}
                className="px-4 pt-1 pb-2.5 flex items-start gap-3 overflow-x-auto no-scrollbar touch-manipulation select-none shrink-0"
              >
                {selectedCandidates.map((sel) => (
                  <button
                    key={sel.id}
                    type="button"
                    aria-label={`${sel.name}の選択を解除`}
                    onClick={() => toggleId(sel.id)}
                    className="relative flex flex-col items-center gap-1 w-14 shrink-0 kn-press smooth-tap"
                  >
                    <div className="relative">
                      <UserAvatar
                        doodleIdx={sel.doodleIdx}
                        customPhotoUrl={sel.avatarUrl}
                        sizeClass="w-11 h-11"
                      />
                      <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[var(--kn-text-muted)] text-[var(--kn-brand-ink)] text-[11px] font-bold flex items-center justify-center ring-2 ring-[var(--kn-surface)]">
                        ×
                      </span>
                    </div>
                    <span className="w-full text-[11px] font-medium text-[var(--kn-text-primary)] truncate text-center">
                      {sel.name}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Existing Matching Group Talk Banner */}
            {matchingGroupThreads.length > 0 && onOpenExistingThread && (
              <button
                type="button"
                onClick={() => onOpenExistingThread(matchingGroupThreads[0].id)}
                className="mx-4 mb-2.5 min-h-[44px] px-2.5 py-2 rounded-[var(--kn-radius-sm)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-left shrink-0 transition-colors kn-press smooth-tap"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <AppIcon name="messageOutline" className="w-4 h-4 text-[var(--kn-text-secondary)] shrink-0" />
                  <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                    選択中の友だちが参加中のトーク
                  </span>
                </span>
                <span className="inline-flex items-center gap-0.5 text-[13px] font-num tabular-nums font-semibold text-[var(--kn-text-secondary)] shrink-0">
                  <span>{matchingGroupThreads.length}</span>
                  <AppIcon name="chevronRight" className="w-4 h-4" />
                </span>
              </button>
            )}

            {/* Rounded Search Input */}
            <div className="px-4 pb-2 shrink-0">
              <div className="relative flex items-center">
                <input
                  type="text"
                  name="komanavi-friend-search"
                  autoComplete="off"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="名前・学部で検索"
                  className="kn-input w-full h-11 pl-4 pr-11 text-[14px]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="検索をクリア"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1 w-9 h-9 rounded-full flex items-center justify-center kn-press smooth-tap"
                  >
                    <span className="w-5 h-5 rounded-full bg-[var(--kn-text-muted)] text-[var(--kn-brand-ink)] flex items-center justify-center">
                      <AppIcon name="close" className="w-3 h-3" />
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Section Subheader */}
            <div className="px-4 pt-1.5 pb-1 text-[12px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
              {searchQuery.trim() ? '検索結果' : '友だち'}
            </div>

            {/* Scrollable Friend List with Brand Radio Check (migrated from legacy #FEE500 to --kn-brand) */}
            {filteredCandidates.length === 0 ? (
              <div className="flex-1 flex items-center justify-center px-6">
                <EmptyStateCard
                  icon={searchQuery.trim() ? 'search' : 'users'}
                  title={searchQuery.trim() ? '一致する友だちが見つかりません' : 'まだ友だちがいません'}
                  borderless
                  className="w-full"
                />
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pb-4">
                {filteredCandidates.slice(0, 80).map((prof) => {
                  const checked = selectedIds.includes(prof.id);
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => toggleId(prof.id)}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-hover)] text-left transition-colors kn-press"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <UserAvatar
                          doodleIdx={prof.doodleIdx}
                          customPhotoUrl={prof.avatarUrl}
                          sizeClass="w-11 h-11 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[15px] font-semibold text-[var(--kn-text-primary)] truncate">
                            {prof.name}
                          </div>
                          {prof.sub && (
                            <div className="text-[12px] text-[var(--kn-text-secondary)] truncate">
                              {prof.sub}
                            </div>
                          )}
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className={`w-[22px] h-[22px] rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                            : 'border-[1.5px] border-[var(--kn-border-strong)] bg-transparent'
                        }`}
                      >
                        {checked && (
                          <svg viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5" aria-hidden="true">
                            <path
                              d="M3.5 8.2L6.6 11.3L12.7 5.2"
                              stroke="currentColor"
                              strokeWidth="2.1"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
      </TabletFloatingWindow>
    </ModalPortal>
  );
}
