import type { CSSProperties } from 'react';

// Row order in campus-controls.png. Each cell is a 96px alpha mask.
const symbols = [
  'home', 'timetable', 'plane', 'pin', 'koma',
  'search', 'bookmark', 'saved', 'comment', 'mail',
  'close', 'chevronLeft', 'chevronRight', 'chevronDown', 'camera',
  'lock', 'edit', 'menu', 'back', 'users',
  'user', 'note', 'message', 'check', 'plus',
] as const;

type CampusSymbol = typeof symbols[number];
const positions = symbols.map((_, index): CSSProperties => {
  const position = (index % 5) * 25 + '% ' + Math.floor(index / 5) * 25 + '%';
  return { maskPosition: position, WebkitMaskPosition: position };
});

export function CampusIcon({ name, className = 'h-4 w-4 shrink-0' }: {
  name: CampusSymbol;
  className?: string;
}) {
  if (name === 'plane') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none"
        stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.2 5.4 C20.7 4 19.8 3.1 18.4 3.6 L4.6 8.8 C3.1 9.4 3.1 11.4 4.6 12.1 L9.2 14.1 C9.6 14.3 9.9 14.6 10.1 15 L12.1 19.4 C12.8 20.9 14.8 20.8 15.4 19.3 Z" />
        <path d="M9.9 14.1 C12.2 11.8 14.4 9.7 16.4 7.7" />
      </svg>
    );
  }
  return <span aria-hidden="true" className={'kn-campus-icon ' + className} style={positions[symbols.indexOf(name)]} />;
}
