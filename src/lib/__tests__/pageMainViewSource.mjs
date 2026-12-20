import { readFileSync } from 'node:fs';

export const pageMainViewSourceFiles = [
  'src/app/usePageWorkspaceState.ts',
  'src/app/usePageRuntime.ts',
  'src/app/PageMainView.tsx',
];

export function readPageMainViewSource() {
  return pageMainViewSourceFiles
    .map((file) => readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'))
    .join('\n');
}
