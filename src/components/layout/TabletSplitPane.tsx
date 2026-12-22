'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';

export interface TabletEmptyStateProps {
  title: string;
  description?: string;
}

/** Calm, brand-anchored empty state for unselected tablet split-view detail panes. */
export function TabletEmptyState({ title, description }: TabletEmptyStateProps) {
  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-10 text-center bg-[#FFFFFF] select-none">
      <div className="kn-tablet-empty-float w-[68px] h-[68px] rounded-[22px] bg-[#FFFFFF] border border-[var(--kn-border-subtle)] shadow-[0_8px_24px_rgba(17,24,39,0.06)] flex items-center justify-center p-3 mb-5">
        <Image
          src="/assets/brand/komanavi-logo.png"
          alt="コマナビ"
          width={44}
          height={44}
          unoptimized
          className="w-full h-full object-contain opacity-95"
        />
      </div>
      <h3 className="kn-tablet-fade-up text-[16px] font-bold tracking-[-0.02em] text-[var(--kn-text-primary)]">
        {title}
      </h3>
      {description && (
        <p className="kn-tablet-fade-up mt-1.5 max-w-[300px] text-[13px] leading-[1.6] text-[var(--kn-text-secondary)]">
          {description}
        </p>
      )}
    </div>
  );
}

export interface TabletSplitPaneProps {
  master: ReactNode;
  detail?: ReactNode;
  detailKey?: string | number | null;
  emptyDetail?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  masterWidthClass?: string;
  hasSelection: boolean;
  className?: string;
  detailClassName?: string;
}

/**
 * Reusable 2-column master-detail layout active on tablet landscape / desktop (`lg:` >= 1024px).
 * On `< lg`, renders only `master` at full width while callers keep existing mobile sheets/modals.
 */
export function TabletSplitPane({
  master,
  detail,
  detailKey,
  emptyDetail,
  emptyTitle = '項目を選択してください',
  emptyDescription = '左の一覧から選択すると、ここに詳細が表示されます。',
  masterWidthClass = 'lg:w-[40%] lg:min-w-[340px] lg:max-w-[460px]',
  hasSelection,
  className = '',
  detailClassName = '',
}: TabletSplitPaneProps) {
  return (
    <div className={`flex flex-1 min-h-0 min-w-0 w-full h-full overflow-hidden ${className}`}>
      <div
        className={`relative flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden ${masterWidthClass} lg:flex-none lg:shrink-0`}
      >
        {master}
      </div>
      <div
        className={`hidden lg:flex lg:flex-1 lg:min-w-0 lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:border-l lg:border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] ${detailClassName}`}
      >
        {hasSelection && detail ? (
          <div key={detailKey ?? 'detail'} className="kn-tablet-detail-enter flex-1 min-h-0 flex flex-col overflow-hidden">
            {detail}
          </div>
        ) : (
          <div key="empty" className="kn-tablet-fade-up flex-1 min-h-0 flex flex-col">
            {emptyDetail ?? <TabletEmptyState title={emptyTitle} description={emptyDescription} />}
          </div>
        )}
      </div>
    </div>
  );
}
