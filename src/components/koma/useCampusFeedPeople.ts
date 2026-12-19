import { useMemo } from 'react';
import type { CampusFeedPost } from '@/lib/campusFeed';
import type { KomaAvatarPeerHint } from '@/components/koma/komaShared';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge } from '@/types/komanavi';

export interface KomaProfileTarget {
  userId: string;
  name: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  avatarUrl?: string | null;
  photos?: KomaPhotoItem[];
  gender?: string;
  showFaculty?: boolean;
  showGrade?: boolean;
  age?: string;
  birthplace?: string;
  bio: string;
  lifeStyle?: string;
  purposeBadge?: string;
  tags: string[];
  focusAreas?: string[];
  voiceIntroUrl?: string | null;
  voiceIntroDurationSec?: number;
  isMe: boolean;
}

interface UseCampusFeedPeopleOptions {
  posts: CampusFeedPost[];
  komaProfiles: KomaProfile[];
  blockedUserIds: string[];
  userId: string;
  searchQuery: string;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  myPhotos: KomaPhotoItem[];
  myGender: string;
  myShowFaculty: boolean;
  myShowGrade: boolean;
  myAge: string;
  myBirthplace: string;
  myLifeStyle: string;
  myPurposeBadge?: KomaPurposeBadge;
  myFocusAreas: string[];
  myVoiceIntro: { url: string; duration: number } | null;
}

export function useCampusFeedPeople({
  posts, komaProfiles, blockedUserIds, userId, searchQuery,
  myName, myFaculty, myYear, myDoodleIdx, myAvatarUrl, myPhotos, myGender,
  myShowFaculty, myShowGrade, myAge, myBirthplace, myLifeStyle,
  myPurposeBadge, myFocusAreas, myVoiceIntro,
}: UseCampusFeedPeopleOptions) {
  const buildPeerProfileTarget = (
    peerId: string,
    peerName: string,
    faculty: string,
    year: string,
    doodleIdx: number,
    avatarUrl?: string | null,
    lifeStyle?: string,
    tags: string[] = [],
    authorBio?: string
  ): KomaProfileTarget => {
    const matched = komaProfiles.find((kp) => kp.id === peerId || kp.name.trim() === peerName.trim());
    const peerPhotos = matched?.photos ?? [];
    const primaryPhoto = matched?.avatarUrl ?? peerPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? avatarUrl ?? null;
    const focusAreas = (matched?.specs.holiday ?? '').split(/\s*\|\|\s*/)
      .map((s) => s.trim()).filter((s) => s.length >= 2 && s !== '非公開' && s !== '土日休み');
    return {
      userId: peerId, name: peerName, faculty: faculty || matched?.faculty || '?ⓨ???',
      year: year || (matched?.yearNum ? `${matched.yearNum}亮?` : ''),
      doodleIdx: matched?.doodleIdx ?? doodleIdx, avatarUrl: primaryPhoto, photos: peerPhotos,
      gender: matched?.gender, showFaculty: matched?.showFaculty ?? true, showGrade: matched?.showGrade ?? true,
      age: matched?.specs.age, birthplace: matched?.specs.birthplace,
      bio: authorBio?.trim() || matched?.specs.bio || '', lifeStyle: matched?.specs.meetPref || lifeStyle,
      purposeBadge: matched?.purposeBadge, tags, focusAreas,
      voiceIntroUrl: matched?.voiceIntroUrl ?? null, voiceIntroDurationSec: matched?.voiceIntroDurationSec,
      isMe: false,
    };
  };

  const directoryPeople = useMemo<KomaProfileTarget[]>(() => {
    const map = new Map<string, KomaProfileTarget>();
    map.set(userId, {
      userId, name: myName.trim() || '?귙겒??', faculty: myFaculty || '?ⓨ???', year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl ?? myPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? null,
      photos: myPhotos, gender: myGender, showFaculty: myShowFaculty, showGrade: myShowGrade,
      age: myAge, birthplace: myBirthplace, bio: '', lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge, tags: myFocusAreas.slice(0, 3), focusAreas: myFocusAreas,
      voiceIntroUrl: myVoiceIntro?.url ?? null, voiceIntroDurationSec: myVoiceIntro?.duration, isMe: true,
    });
    for (const p of posts) {
      if (!map.has(p.authorId)) map.set(p.authorId, buildPeerProfileTarget(
        p.authorId, p.authorName, p.authorFaculty, p.authorYear, p.authorDoodleIdx ?? 0,
        p.authorAvatarUrl ?? null, p.authorLifeStyle, p.tags, p.authorBio
      ));
    }
    return Array.from(map.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posts, userId, myName, myFaculty, myYear, myDoodleIdx, myAvatarUrl, myPhotos,
    myGender, myShowFaculty, myShowGrade, myAge, myBirthplace, myLifeStyle,
    myPurposeBadge, myFocusAreas, myVoiceIntro, komaProfiles]);

  const matchedPeople = useMemo(() => {
    const raw = searchQuery.trim().toLowerCase();
    if (!raw) return [];
    return directoryPeople.filter((person) => person.name.toLowerCase().includes(raw) ||
      person.faculty.toLowerCase().includes(raw) || person.bio.toLowerCase().includes(raw));
  }, [directoryPeople, searchQuery]);
  const blockedUserSet = useMemo(() => new Set(blockedUserIds), [blockedUserIds]);
  const blockedAuthorNames = useMemo(() => {
    const names = new Set<string>();
    for (const kp of komaProfiles) if (blockedUserSet.has(kp.id) && kp.name.trim()) names.add(kp.name.trim());
    for (const p of posts) if (blockedUserSet.has(p.authorId) && p.authorName.trim()) names.add(p.authorName.trim());
    return names;
  }, [blockedUserSet, komaProfiles, posts]);
  const knownFollowUsers = useMemo(() => {
    const byId = new Map<string, { id: string; nickname: string; avatarUrl?: string | null; doodleIdx?: number; faculty?: string; grade?: string }>();
    for (const kp of komaProfiles) {
      if (!kp.id) continue;
      byId.set(kp.id, { id: kp.id, nickname: kp.name, avatarUrl: kp.avatarUrl ?? null,
        doodleIdx: kp.doodleIdx, faculty: kp.faculty, grade: kp.ageOrYear });
    }
    for (const p of posts) {
      if (!p.authorId || byId.has(p.authorId)) continue;
      byId.set(p.authorId, { id: p.authorId, nickname: p.authorName, avatarUrl: p.authorAvatarUrl ?? null,
        doodleIdx: p.authorDoodleIdx, faculty: p.authorFaculty, grade: p.authorYear });
    }
    return Array.from(byId.values());
  }, [komaProfiles, posts]);
  const feedPeerHints = useMemo<KomaAvatarPeerHint[]>(() => {
    const hints: KomaAvatarPeerHint[] = [];
    for (const kp of komaProfiles) hints.push({ id: kp.id, name: kp.name, doodleIdx: kp.doodleIdx,
      avatarUrl: kp.avatarUrl ?? kp.photos.find((ph) => Boolean(ph.customUrl))?.customUrl ?? null });
    for (const p of posts) {
      if (p.authorAvatarUrl || typeof p.authorDoodleIdx === 'number') hints.push({
        id: p.authorId, name: p.authorName, doodleIdx: p.authorDoodleIdx, avatarUrl: p.authorAvatarUrl ?? null,
      });
      for (const c of p.comments) if (c.authorAvatarUrl || typeof c.authorDoodleIdx === 'number') hints.push({
        id: c.authorId, name: c.authorName, doodleIdx: c.authorDoodleIdx, avatarUrl: c.authorAvatarUrl ?? null,
      });
    }
    return hints;
  }, [komaProfiles, posts]);
  return { buildPeerProfileTarget, directoryPeople, matchedPeople, blockedUserSet,
    blockedAuthorNames, knownFollowUsers, feedPeerHints };
}
