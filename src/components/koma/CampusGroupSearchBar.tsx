'use client';

import { AppIcon } from '@/components/AppIcon';
import { cleanSearchInput } from '@/lib/searchInput';

interface CampusGroupSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  placeholder: string;
}

export function CampusGroupSearchBar({ value, onChange, onClear, placeholder }: CampusGroupSearchBarProps) {
  return (
    <div className="mx-4 mb-2 relative flex items-center">
      <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] absolute left-3.5 pointer-events-none" />
      <input
        type="search"
        value={value}
        name="komanavi-group-search"
        autoComplete="new-password"
        onFocus={(e) => { if (e.currentTarget.value.trim() && cleanSearchInput(e.currentTarget.value) === '') onClear(); }}
        onChange={(e) => onChange(cleanSearchInput(e.target.value))}
        autoFocus
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full min-h-[44px] pl-9 pr-10 rounded-2xl bg-[var(--kn-surface)] border border-transparent focus:border-[var(--kn-border-focus)] text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none transition-colors"
      />
      {value && (
        <button
          type="button"
          aria-label="検索クリア"
          onClick={onClear}
          className="absolute right-0 w-[44px] h-[44px] rounded-full text-[var(--kn-text-secondary)] flex items-center justify-center"
        >
          <AppIcon name="close" className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
