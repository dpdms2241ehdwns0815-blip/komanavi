export const KNOWN_KOMA_DOODLE_MAP: Record<string, number> = {
  れん: 34,
  はるか: 26,
  みお: 18,
  たいち: 4,
  けんた: 7,
  けんと: 7,
  だいき: 14,
  あおい: 22,
  りく: 2,
  ゆい: 30,
  さくら: 19,
  そうた: 8,
  ゆうな: 24,
  ひかり: 29,
  たくみ: 15,
};

export interface KomaAvatarPeerHint {
  id?: string;
  name: string;
  doodleIdx?: number;
  avatarUrl?: string | null;
}

function hashKomaMemberDoodle(baseName: string): number {
  let hash = 0;
  for (let i = 0; i < baseName.length; i += 1) {
    hash = (hash * 31 + baseName.charCodeAt(i)) % 35;
  }
  return (hash + 35) % 35;
}

/** Resolve a consistent doodle index and optional custom photo URL for a KomaTomo member name. */
export function resolveKomaMemberAvatar(
  rawName: string,
  myName: string,
  myDoodleIdx: number,
  myAvatarUrl?: string | null,
  peerHints?: readonly KomaAvatarPeerHint[],
  directHint?: { id?: string; doodleIdx?: number; avatarUrl?: string | null }
): { baseName: string; doodleIdx: number; photoUrl: string | null } {
  const baseName = (rawName ?? '').split('（')[0].trim() || 'メンバー';
  const cleanMyName = (myName ?? '').trim();

  if (directHint?.id && peerHints?.length) {
    const matchedById = peerHints.find((peer) => peer.id === directHint.id);
    if (matchedById && (matchedById.avatarUrl || typeof matchedById.doodleIdx === 'number')) {
      return {
        baseName,
        doodleIdx: directHint.doodleIdx ?? matchedById.doodleIdx ?? hashKomaMemberDoodle(baseName),
        photoUrl: directHint.avatarUrl ?? matchedById.avatarUrl ?? null,
      };
    }
  }

  if (directHint && (directHint.avatarUrl || typeof directHint.doodleIdx === 'number')) {
    const fallbackDoodle =
      typeof directHint.doodleIdx === 'number'
        ? directHint.doodleIdx
        : Object.prototype.hasOwnProperty.call(KNOWN_KOMA_DOODLE_MAP, baseName)
          ? KNOWN_KOMA_DOODLE_MAP[baseName]
          : hashKomaMemberDoodle(baseName);
    return {
      baseName,
      doodleIdx: fallbackDoodle,
      photoUrl: directHint.avatarUrl ?? null,
    };
  }

  if (baseName === 'あなた' || (cleanMyName && baseName === cleanMyName)) {
    return { baseName, doodleIdx: myDoodleIdx, photoUrl: myAvatarUrl ?? null };
  }

  if (peerHints?.length) {
    const matchedByName = peerHints.find((peer) => {
      const cleanPeer = (peer.name ?? '').split('（')[0].trim();
      return cleanPeer && cleanPeer === baseName && (peer.avatarUrl || typeof peer.doodleIdx === 'number');
    });
    if (matchedByName) {
      const fallbackDoodle =
        typeof matchedByName.doodleIdx === 'number'
          ? matchedByName.doodleIdx
          : Object.prototype.hasOwnProperty.call(KNOWN_KOMA_DOODLE_MAP, baseName)
            ? KNOWN_KOMA_DOODLE_MAP[baseName]
            : hashKomaMemberDoodle(baseName);
      return {
        baseName,
        doodleIdx: fallbackDoodle,
        photoUrl: matchedByName.avatarUrl ?? null,
      };
    }
  }

  if (Object.prototype.hasOwnProperty.call(KNOWN_KOMA_DOODLE_MAP, baseName)) {
    return { baseName, doodleIdx: KNOWN_KOMA_DOODLE_MAP[baseName], photoUrl: null };
  }
  return { baseName, doodleIdx: hashKomaMemberDoodle(baseName), photoUrl: null };
}
