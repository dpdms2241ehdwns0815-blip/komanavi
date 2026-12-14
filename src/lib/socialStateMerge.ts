/**
 * Single Source of Truth (SSOT) state normalization & merge helpers (Patch 2).
 *
 * Unifies all 4 ingestion paths (`remote` workspace, `live` social/realtime,
 * `local` persisted snapshot, and non-authenticated `demo` seed) for:
 *   1) `blockedAuthors`
 *   2) `komaProfiles`
 *   3) `posts`
 *
 * Invariants:
 * - Source priority: `live` (3) >= `remote` (2) > `local` (1) > `demo` (0).
 * - Fresher remote/live public profile fields (`name`, `avatarUrl`, `photos`,
 *   `showGender`) are never overwritten by stale local snapshots or demo seeds.
 * - `blockedAuthors` consistently filters posts, post comments, and KomaTomo profiles.
 * - Authenticated sessions (`hasSession === true`) never receive demo seed records.
 */

import {
  filterOutDemoKomaProfiles,
  filterOutDemoPosts,
  mergeQaDemoById,
} from '@/data/seedCore';
import type { KomaProfile, PostItem } from '@/types/komanavi';

export type SocialStateSource = 'live' | 'remote' | 'local' | 'demo';

const SOURCE_PRIORITY: Record<SocialStateSource, number> = {
  demo: 0,
  local: 1,
  remote: 2,
  live: 3,
};

function normalizeNonEmptyStrings(list?: ReadonlyArray<string> | null): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function mergeBlockedAuthorsState(params: {
  incoming?: ReadonlyArray<string> | null;
  previous?: ReadonlyArray<string> | null;
  source: SocialStateSource;
  authoritative?: boolean;
}): string[] {
  const cleanIncoming = normalizeNonEmptyStrings(params.incoming);
  const cleanPrev = normalizeNonEmptyStrings(params.previous);
  if (params.authoritative && (params.source === 'remote' || params.source === 'live')) {
    return cleanIncoming;
  }
  if (cleanIncoming.length === 0) return cleanPrev;
  if (cleanPrev.length === 0) return cleanIncoming;
  return normalizeNonEmptyStrings([...cleanPrev, ...cleanIncoming]);
}

function pickPreferredAvatar(primary?: string | null, fallback?: string | null): string | undefined {
  const p = typeof primary === 'string' ? primary.trim() : '';
  if (p) return p;
  const f = typeof fallback === 'string' ? fallback.trim() : '';
  return f || undefined;
}

function mergeSingleKomaProfile(
  existing: KomaProfile | undefined,
  incoming: KomaProfile,
  source: SocialStateSource
): KomaProfile {
  if (!existing) return incoming;
  const incomingWins = SOURCE_PRIORITY[source] >= SOURCE_PRIORITY.remote;
  const primary = incomingWins ? incoming : existing;
  const secondary = incomingWins ? existing : incoming;

  const mergedPhotos =
    Array.isArray(primary.photos) && primary.photos.length > 0
      ? primary.photos
      : Array.isArray(secondary.photos) && secondary.photos.length > 0
        ? secondary.photos
        : [];

  const mergedName = (primary.name || '').trim() ? primary.name : secondary.name;
  const mergedShowGender =
    typeof primary.showGender === 'boolean'
      ? primary.showGender
      : typeof secondary.showGender === 'boolean'
        ? secondary.showGender
        : false;

  return {
    ...secondary,
    ...primary,
    name: mergedName,
    avatarUrl: pickPreferredAvatar(primary.avatarUrl, secondary.avatarUrl),
    photos: mergedPhotos,
    showGender: mergedShowGender,
  };
}

export function mergeKomaProfilesState(params: {
  incoming?: ReadonlyArray<KomaProfile> | null;
  previous?: ReadonlyArray<KomaProfile> | null;
  source: SocialStateSource;
  hasSession: boolean;
  allowDemoSeed?: boolean;
  blockedAuthors?: ReadonlyArray<string> | null;
  demoSeed?: ReadonlyArray<KomaProfile> | null;
}): KomaProfile[] {
  const blockedSet = new Set(normalizeNonEmptyStrings(params.blockedAuthors));
  const rawIncoming = Array.isArray(params.incoming) ? params.incoming : [];
  const rawPrevious = Array.isArray(params.previous) ? params.previous : [];

  const prevById = new Map<string, KomaProfile>();
  for (const p of rawPrevious) {
    if (p && typeof p.id === 'string' && p.id) {
      prevById.set(p.id, p);
    }
  }

  let base: KomaProfile[];
  if (params.source === 'remote' || params.source === 'live') {
    base = rawIncoming
      .filter((p): p is KomaProfile => Boolean(p && typeof p.id === 'string' && p.id))
      .map((p) => mergeSingleKomaProfile(prevById.get(p.id), p, params.source));
  } else if (params.source === 'local') {
    // Local snapshot never clobbers already-hydrated profiles with stale avatarUrl/showGender
    const mergedById = new Map<string, KomaProfile>(prevById);
    for (const p of rawIncoming) {
      if (!p || typeof p.id !== 'string' || !p.id) continue;
      mergedById.set(p.id, mergeSingleKomaProfile(mergedById.get(p.id), p, 'local'));
    }
    base = Array.from(mergedById.values());
  } else {
    base = rawIncoming.filter((p): p is KomaProfile => Boolean(p && typeof p.id === 'string' && p.id));
  }

  if (params.hasSession) {
    // Authenticated sessions must NEVER receive demo seed profiles
    base = filterOutDemoKomaProfiles(base);
  } else if (params.allowDemoSeed && Array.isArray(params.demoSeed) && params.demoSeed.length > 0) {
    base = mergeQaDemoById(base, [...params.demoSeed]);
  } else if (!params.allowDemoSeed) {
    base = filterOutDemoKomaProfiles(base);
  }

  if (blockedSet.size === 0) return base;
  return base.filter((p) => !blockedSet.has(p.id) && !blockedSet.has((p.name || '').trim()));
}

export function mergeBoardPostsState(params: {
  incoming?: ReadonlyArray<PostItem> | null;
  previous?: ReadonlyArray<PostItem> | null;
  source: SocialStateSource;
  hasSession: boolean;
  allowDemoSeed?: boolean;
  blockedAuthors?: ReadonlyArray<string> | null;
  demoSeed?: ReadonlyArray<PostItem> | null;
}): PostItem[] {
  const blockedSet = new Set(normalizeNonEmptyStrings(params.blockedAuthors));
  const rawIncoming = Array.isArray(params.incoming) ? params.incoming : [];
  const rawPrevious = Array.isArray(params.previous) ? params.previous : [];

  const dedupeById = (items: ReadonlyArray<PostItem>): PostItem[] => {
    const seen = new Set<string>();
    const out: PostItem[] = [];
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  };

  let base: PostItem[];
  if (params.source === 'remote' || params.source === 'live') {
    base = dedupeById(rawIncoming);
  } else if (params.source === 'local') {
    base = dedupeById(rawPrevious.length > 0 ? [...rawPrevious, ...rawIncoming] : rawIncoming);
  } else {
    base = dedupeById(rawIncoming);
  }

  if (params.hasSession) {
    // Authenticated sessions must NEVER receive demo seed posts
    base = filterOutDemoPosts(base);
  } else if (params.allowDemoSeed && Array.isArray(params.demoSeed) && params.demoSeed.length > 0) {
    base = mergeQaDemoById(base, [...params.demoSeed]);
  } else if (!params.allowDemoSeed) {
    base = filterOutDemoPosts(base);
  }

  if (blockedSet.size === 0) return base;
  return base
    .filter((post) => {
      if (post.authorId && blockedSet.has(post.authorId)) return false;
      if (post.author && blockedSet.has(post.author.trim())) return false;
      return true;
    })
    .map((post) => {
      if (!Array.isArray(post.comments) || post.comments.length === 0) return post;
      const filteredComments = post.comments.filter((c) => {
        const cid = (c as { authorId?: string }).authorId;
        if (cid && blockedSet.has(cid)) return false;
        if (c.author && blockedSet.has(c.author.trim())) return false;
        return true;
      });
      return filteredComments.length === post.comments.length
        ? post
        : { ...post, comments: filteredComments };
    });
}
