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
  return <span aria-hidden="true" className={'kn-campus-icon ' + className} style={positions[symbols.indexOf(name)]} />;
}
