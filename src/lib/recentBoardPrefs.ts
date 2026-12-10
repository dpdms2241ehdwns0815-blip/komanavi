import { OFFICIAL_BOARDS } from '@/data/constants';
import type { BoardDirectoryItem } from '@/types/komanavi';

const OFFICIAL_BOARD_SET = new Set<string>(OFFICIAL_BOARDS);

export function resolveRecentBoardItems(
  recentNames: string[],
  pinnedNames: string[],
  boardDirectory: BoardDirectoryItem[],
  maxSlots = 10
): BoardDirectoryItem[] {
  const byName = new Map(boardDirectory.map((b) => [b.name.trim(), b]));
  const seen = new Set<string>();
  const resolved: BoardDirectoryItem[] = [];

  const getOrBuildEntry = (rawName: string): BoardDirectoryItem | null => {
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || seen.has(name)) return null;
    const existing = byName.get(name);
    if (existing) return existing;
    return {
      id: `board_${name}`,
      name,
      minor: !OFFICIAL_BOARD_SET.has(name),
      fav: false,
    };
  };

  for (const name of pinnedNames) {
    const entry = getOrBuildEntry(name);
    if (entry) {
      seen.add(entry.name);
      resolved.push(entry);
    }
  }

  for (const name of recentNames) {
    const entry = getOrBuildEntry(name);
    if (entry) {
      seen.add(entry.name);
      resolved.push(entry);
    }
  }

  return resolved.slice(0, maxSlots);
}

export function recordRecentBoardVisit(
  recentNames: string[],
  boardName: string,
  maxSlots = 10
): string[] {
  return [boardName, ...recentNames.filter((n) => n !== boardName)].slice(0, maxSlots);
}

export function togglePinnedRecentBoard(
  pinnedNames: string[],
  recentNames: string[],
  boardName: string
): { nextPinned: string[]; nextRecent: string[]; pinnedNow: boolean } {
  if (pinnedNames.includes(boardName)) {
    const nextPinned = pinnedNames.filter((n) => n !== boardName);
    const nextRecent = recentNames.includes(boardName)
      ? recentNames
      : [boardName, ...recentNames].slice(0, 10);
    return { nextPinned, nextRecent, pinnedNow: false };
  }
  const nextPinned = [boardName, ...pinnedNames.filter((n) => n !== boardName)];
  return { nextPinned, nextRecent: recentNames, pinnedNow: true };
}

export function removeRecentBoardEntry(
  recentNames: string[],
  pinnedNames: string[],
  boardName: string
): { nextRecent: string[]; nextPinned: string[] } {
  return {
    nextRecent: recentNames.filter((n) => n !== boardName),
    nextPinned: pinnedNames.filter((n) => n !== boardName),
  };
}
