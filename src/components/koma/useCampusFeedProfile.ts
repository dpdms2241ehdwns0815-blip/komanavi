import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FeedFilter, CampusFeedPost } from '@/lib/campusFeed';
import { fetchPublicUsersByIds } from '@/lib/komanaviService';
import { useCommunitySwipe } from '@/components/koma/useCommunitySwipe';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge } from '@/types/komanavi';
import type { KomaProfileTarget } from '@/components/koma/useCampusFeedPeople';

interface UseCampusFeedProfileOptions {
  savedSignal: number;
  profileSearchOpen: boolean;
  onSwipeToTalk: () => void;
  userId: string;
  isRemoteFeed: boolean;
  posts: CampusFeedPost[];
  komaProfiles: KomaProfile[];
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
  myBio: string;
  myLifeStyle: string;
  myPurposeBadge?: KomaPurposeBadge;
  myFocusAreas: string[];
  myVoiceIntro: { url: string; duration: number } | null;
  setCatFilter: (filter: FeedFilter) => void;
  setActiveTagFilter: (filter: string | null) => void;
  setActiveSpotFilter: (filter: string | null) => void;
  setCommentSheetPostId: (postId: string | null) => void;
  setDetailPostId: (postId: string | null) => void;
  buildPeerProfileTarget: (
    peerId: string,
    peerName: string,
    faculty: string,
    year: string,
    doodleIdx: number,
    avatarUrl?: string | null,
    lifeStyle?: string,
    tags?: string[],
    authorBio?: string
  ) => KomaProfileTarget;
}

export function useCampusFeedProfile({
  savedSignal,
  profileSearchOpen,
  onSwipeToTalk,
  userId,
  isRemoteFeed,
  posts,
  komaProfiles,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx,
  myAvatarUrl,
  myPhotos,
  myGender,
  myShowFaculty,
  myShowGrade,
  myAge,
  myBirthplace,
  myBio,
  myLifeStyle,
  myPurposeBadge,
  myFocusAreas,
  myVoiceIntro,
  setCatFilter,
  setActiveTagFilter,
  setActiveSpotFilter,
  setCommentSheetPostId,
  setDetailPostId,
  buildPeerProfileTarget,
}: UseCampusFeedProfileOptions) {
  const [profileTarget, setProfileTarget] = useState<KomaProfileTarget | null>(null);
  const [profileAvatarPhotoIdx, setProfileAvatarPhotoIdx] = useState(0);
  const [profileVoicePlaying, setProfileVoicePlaying] = useState(false);
  const profileAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopProfileVoice = useCallback(() => {
    if (profileAudioRef.current) {
      profileAudioRef.current.pause();
      profileAudioRef.current = null;
    }
    setProfileVoicePlaying(false);
  }, []);

  useEffect(() => () => stopProfileVoice(), [stopProfileVoice]);

  const toggleProfileVoice = (url?: string | null) => {
    if (!url) return;
    if (profileVoicePlaying && profileAudioRef.current) {
      stopProfileVoice();
      return;
    }
    stopProfileVoice();
    const audio = new Audio(url);
    profileAudioRef.current = audio;
    audio.onended = () => {
      profileAudioRef.current = null;
      setProfileVoicePlaying(false);
    };
    audio.onerror = () => {
      profileAudioRef.current = null;
      setProfileVoicePlaying(false);
    };
    setProfileVoicePlaying(true);
    void audio.play().catch(() => {
      stopProfileVoice();
    });
  };

  const resolvedProfileTarget = useMemo<KomaProfileTarget | null>(() => {
    if (!profileTarget) return null;
    if (!profileTarget.isMe) return profileTarget;
    return {
      ...profileTarget,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl ?? myPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? null,
      photos: myPhotos,
      gender: myGender,
      showFaculty: myShowFaculty,
      showGrade: myShowGrade,
      age: myAge,
      birthplace: myBirthplace,
      bio: myBio.trim(),
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: myFocusAreas.slice(0, 3),
      focusAreas: myFocusAreas,
      voiceIntroUrl: myVoiceIntro?.url ?? null,
      voiceIntroDurationSec: myVoiceIntro?.duration,
    };
  }, [
    profileTarget,
    myName,
    myFaculty,
    myYear,
    myDoodleIdx,
    myAvatarUrl,
    myPhotos,
    myGender,
    myShowFaculty,
    myShowGrade,
    myAge,
    myBirthplace,
    myBio,
    myLifeStyle,
    myPurposeBadge,
    myFocusAreas,
    myVoiceIntro,
  ]);

  const [profileAvatarPreviewOpen, setProfileAvatarPreviewOpen] = useState(false);
  const handledSavedSignalRef = useRef(0);
  useEffect(() => {
    if (!savedSignal || handledSavedSignalRef.current === savedSignal) return;
    handledSavedSignalRef.current = savedSignal;
    setProfileTarget(null);
    setCatFilter('保存済み');
    setActiveTagFilter(null);
    setActiveSpotFilter(null);
  }, [savedSignal, setCatFilter, setActiveSpotFilter, setActiveTagFilter]);

  const myPageSwipe = useCommunitySwipe({
    disabled: !profileTarget?.isMe,
    right: () => {
      setProfileTarget(null);
      onSwipeToTalk();
    },
  });

  const [profileQuery, setProfileQuery] = useState('');
  useEffect(() => {
    if (!profileSearchOpen || !profileTarget) setProfileQuery('');
  }, [profileSearchOpen, profileTarget]);

  const [profileTab, setProfileTab] = useState<'grid' | 'saved'>('grid');

  const openMyProfile = () => {
    setProfileTab('grid');
    setProfileAvatarPhotoIdx(0);
    setProfileTarget({
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl ?? myPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? null,
      photos: myPhotos,
      gender: myGender,
      showFaculty: myShowFaculty,
      showGrade: myShowGrade,
      age: myAge,
      birthplace: myBirthplace,
      bio: myBio.trim(),
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: myFocusAreas.slice(0, 3),
      focusAreas: myFocusAreas,
      voiceIntroUrl: myVoiceIntro?.url ?? null,
      voiceIntroDurationSec: myVoiceIntro?.duration,
      isMe: true,
    });
  };

  const enrichPeerProfileTarget = (peerId: string) => {
    if (!isRemoteFeed || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(peerId)) return;
    void fetchPublicUsersByIds([peerId])
      .then((rows) => {
        const fetched = rows[0];
        if (!fetched) return;
        const nextDoodleIdx =
          typeof fetched.doodle_no === 'number' && Number.isFinite(fetched.doodle_no)
            ? Math.max(0, Math.min(34, Math.round(fetched.doodle_no) - 1))
            : undefined;
        setProfileTarget((prev) =>
          prev && prev.userId === peerId
            ? {
                ...prev,
                name: fetched.nickname || prev.name,
                faculty: fetched.faculty || prev.faculty,
                year: fetched.grade || prev.year,
                ...(typeof nextDoodleIdx === 'number' && !prev.avatarUrl ? { doodleIdx: nextDoodleIdx } : {}),
                avatarUrl: prev.avatarUrl || fetched.custom_photo_key || null,
              }
            : prev
        );
      })
      .catch(() => {
        // ignore optional profile enrichment failure
      });
  };

  const openPeerProfile = (post: CampusFeedPost) => {
    if (post.authorId === userId) {
      openMyProfile();
      return;
    }
    setProfileTab('grid');
    setProfileAvatarPhotoIdx(0);
    const target = buildPeerProfileTarget(
      post.authorId,
      post.authorName,
      post.authorFaculty,
      post.authorYear,
      post.authorDoodleIdx ?? 0,
      post.authorAvatarUrl ?? null,
      post.authorLifeStyle,
      post.tags,
      post.authorBio
    );
    const authorBio = post.authorBio;
    const matched = komaProfiles.find((kp) => kp.id === post.authorId || kp.name.trim() === post.authorName.trim());
    setProfileTarget({
      ...target,
      bio: authorBio?.trim() || matched?.specs.bio || '',
    });
    if (!target.avatarUrl || target.faculty === '在学生') {
      enrichPeerProfileTarget(post.authorId);
    }
  };

  const openCommenterProfile = (comment: CampusFeedPost['comments'][number]) => {
    const peerId = comment.authorId?.trim();
    if (peerId && peerId === userId) {
      openMyProfile();
      return;
    }
    if (!peerId && comment.authorName.trim() === myName.trim()) {
      openMyProfile();
      return;
    }
    const existingPost = posts.find(
      (p) => (peerId && p.authorId === peerId) || p.authorName.trim() === comment.authorName.trim()
    );
    if (existingPost) {
      setCommentSheetPostId(null);
      setDetailPostId(null);
      openPeerProfile(existingPost);
      return;
    }
    const targetId = peerId || comment.authorName;
    setCommentSheetPostId(null);
    setDetailPostId(null);
    setProfileTab('grid');
    setProfileAvatarPhotoIdx(0);
    const target = buildPeerProfileTarget(
      targetId,
      comment.authorName,
      comment.authorMeta || '在学生',
      '',
      comment.authorDoodleIdx ?? 0,
      comment.authorAvatarUrl ?? null
    );
    setProfileTarget(target);
    enrichPeerProfileTarget(targetId);
  };

  return {
    profileTarget,
    setProfileTarget,
    profileAvatarPhotoIdx,
    setProfileAvatarPhotoIdx,
    profileVoicePlaying,
    stopProfileVoice,
    toggleProfileVoice,
    resolvedProfileTarget,
    profileAvatarPreviewOpen,
    setProfileAvatarPreviewOpen,
    myPageSwipe,
    profileQuery,
    setProfileQuery,
    profileTab,
    setProfileTab,
    openMyProfile,
    openPeerProfile,
    openCommenterProfile,
  };
}
