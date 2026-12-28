'use client';

import { AppIcon, type AppIconName } from '@/components/AppIcon';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';

export type CourseFacultyScope = 'my_faculty' | 'all';
export type CourseV10Filter = 'none' | 'rakutan' | 'no_exam' | 'online';
export type CourseSortBy = 'overall' | 'rakutan' | 'fulfillment' | 'reviews';

interface CourseSearchFilterSectionProps {
  studentFaculty: string;
  facultyScope: CourseFacultyScope;
  onFacultyScopeChange: (scope: CourseFacultyScope) => void;
  v10Filter: CourseV10Filter;
  onV10FilterChange: (filter: CourseV10Filter) => void;
  tagFilter: string;
  onTagFilterChange: (tag: string) => void;
  sortBy: CourseSortBy;
  onSortByChange: (sort: CourseSortBy) => void;
  availableV10Chips: ReadonlyArray<{ id: CourseV10Filter; label: string; icon: AppIconName | null }>;
  availableExtraTagChips: ReadonlyArray<{ tag: string; label: string }>;
  v10Loading: boolean;
}

export function CourseSearchFilterSection({
  studentFaculty, facultyScope, onFacultyScopeChange, v10Filter, onV10FilterChange,
  tagFilter, onTagFilterChange, sortBy, onSortByChange, availableV10Chips,
  availableExtraTagChips, v10Loading,
}: CourseSearchFilterSectionProps) {
  const chipDrag = useHorizontalDragScroll();

  return (
    <>
      <div {...chipDrag.handlers} className="-mx-4 px-4 flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none">
        {studentFaculty ? (
          <>
            <button
              type="button"
              onClick={() => onFacultyScopeChange('my_faculty')}
              className={`px-3 py-1 kn-control text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                facultyScope === 'my_faculty'
                  ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              {studentFaculty}・共通
            </button>
            <button
              type="button"
              onClick={() => onFacultyScopeChange('all')}
              className={`px-3 py-1 kn-control text-[11px] font-semibold shrink-0 transition-colors smooth-tap ${
                facultyScope === 'all'
                  ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              全学部
            </button>
            <span aria-hidden="true" className="w-[1px] h-4 bg-[var(--kn-border-subtle)] shrink-0 mx-0.5" />
          </>
        ) : (
          <>
            <span className="px-3 py-1 kn-control text-[11px] font-bold shrink-0 bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
              全学部
            </span>
            <span aria-hidden="true" className="w-[1px] h-4 bg-[var(--kn-border-subtle)] shrink-0 mx-0.5" />
          </>
        )}
        {availableV10Chips.map((vf) => (
          <button
            key={vf.id}
            type="button"
            onClick={() => onV10FilterChange(vf.id)}
            className={`px-3 py-1 kn-control text-[11px] font-semibold shrink-0 transition-colors inline-flex items-center gap-1 smooth-tap ${
              v10Filter === vf.id
                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)]'
            }`}
          >
            {vf.icon && <AppIcon name={vf.icon} className="w-3 h-3" />}
            <span>{vf.label}</span>
          </button>
        ))}
        {availableExtraTagChips.map((chip) => (
          <button
            key={chip.tag}
            type="button"
            onClick={() => onTagFilterChange(chip.tag)}
            className={`px-3 py-1 kn-control text-[11px] font-semibold shrink-0 transition-colors smooth-tap ${
              tagFilter === chip.tag
                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
            }`}
          >
            {chip.label}
          </button>
        ))}
        {v10Loading && (
          <span
            role="status"
            aria-label="検索中"
            className="h-6 w-14 rounded-full kn-skeleton-block-brand shrink-0"
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">並び替え</span>
        <div {...chipDrag.handlers} className="flex items-center gap-1 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none">
          {[
            { id: 'overall' as const, label: '総合★' },
            { id: 'rakutan' as const, label: '楽単★' },
            { id: 'fulfillment' as const, label: '充実★' },
            { id: 'reviews' as const, label: 'レビュー数' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSortByChange(s.id)}
              className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                sortBy === s.id
                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
