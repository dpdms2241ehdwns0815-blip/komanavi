'use client';

import type { GroupFilter } from '@/lib/campusGroups';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';

interface CampusGroupCategoryFilterProps {
  className: string;
  selectedCategoryId: GroupFilter;
  categories: readonly GroupFilter[];
  onSelectCategory: (categoryId: GroupFilter) => void;
}

export function CampusGroupCategoryFilter({
  className,
  selectedCategoryId,
  categories,
  onSelectCategory,
}: CampusGroupCategoryFilterProps) {
  const topicDrag = useHorizontalDragScroll();

  return (
    <div className="pb-2">
      <div
        {...topicDrag.handlers}
        onClickCapture={(e) => {
          if (topicDrag.didDrag()) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        style={{ WebkitOverflowScrolling: 'touch' }}
        className={className}
      >
        {categories.map((cat) => {
          const active = selectedCategoryId === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => onSelectCategory(cat)}
              aria-pressed={active}
              className={`px-3 min-h-[32px] kn-control text-[12px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                active
                  ? 'bg-[#191F28] text-white font-bold'
                  : 'bg-[var(--kn-surface)] border-0 font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>
    </div>
  );
}
