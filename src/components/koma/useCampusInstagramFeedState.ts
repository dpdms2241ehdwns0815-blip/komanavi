import { useEffect, useMemo, useRef, useState } from 'react';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import {
  FEED_FILTERS,
  type FeedFilter,
  isDemoFeedEnabled,
  loadCampusFeedPosts,
  loadIcebreakerRequests,
  saveCampusFeedPosts,
  type CampusFeedPost,
  type CampusIcebreakerRequest,
} from '@/lib/campusFeed';
import { QA_PULSE_FEED_TEMPLATES, generateQaFeedComment } from '@/lib/qaLiveSimulation';
import { mergeQaDemoById } from '@/data/seedCore';
import { applyPersonalFeedPrefs, campusFeedError, fetchLiveCampusFeedPosts, loadPersonalFeedPrefs } from '@/lib/campusFeedService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useCampusFeedPeople } from '@/components/koma/useCampusFeedPeople';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge, UniversityName } from '@/types/komanavi';

interface UseCampusInstagramFeedStateOptions {
  catFilter: FeedFilter;
  setCatFilter: (filter: FeedFilter) => void;
  isActive: boolean;
  uni: UniversityName;
  userId: string;
  isGuest: boolean;
  onRegisterRefresh?: (fn: (() => Promise<void>) | null) => void;
  searchOpen: boolean;
  resetSignal: number;
  komaProfiles: KomaProfile[];
  blockedUserIds: string[];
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

export function useCampusInstagramFeedState({
  catFilter,
  setCatFilter,
  isActive,
  uni,
  userId,
  isGuest,
  onRegisterRefresh,
  searchOpen,
  resetSignal,
  komaProfiles,
  blockedUserIds,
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
  myLifeStyle,
  myPurposeBadge,
  myFocusAreas,
  myVoiceIntro,
}: UseCampusInstagramFeedStateOptions) {
  const prevFeedCatRef = useRef(catFilter);
  const [feedCatAnimClass, setFeedCatAnimClass] = useState<'koma-subtab-enter-right' | 'koma-subtab-enter-left' | ''>('');
  useEffect(() => {
    if (prevFeedCatRef.current !== catFilter) {
      const prevIdx = FEED_FILTERS.indexOf(prevFeedCatRef.current as typeof FEED_FILTERS[number]);
      const nextIdx = FEED_FILTERS.indexOf(catFilter as typeof FEED_FILTERS[number]);
      setFeedCatAnimClass(
        nextIdx !== -1 && prevIdx !== -1 && nextIdx < prevIdx
          ? 'koma-subtab-enter-left'
          : 'koma-subtab-enter-right'
      );
      prevFeedCatRef.current = catFilter;
    }
  }, [catFilter]);
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId);
  const isRemoteFeed = Boolean(isSupabaseConfigured && supabase && isUuid);
  const allowLocalDemoFeed = isDemoFeedEnabled();
  const preserveQaDemoFeed = allowLocalDemoFeed && !isGuest;
  const [posts, setPosts] = useState<CampusFeedPost[]>(() =>
    preserveQaDemoFeed ? loadCampusFeedPosts(uni, true) : isRemoteFeed ? [] : loadCampusFeedPosts(uni, false)
  );
  const [feedLoaded, setFeedLoaded] = useState<boolean>(() => !isRemoteFeed || preserveQaDemoFeed);
  const showFeedSkeleton = useDelayedLoading(Boolean(isRemoteFeed && !feedLoaded));
  const [feedError, setFeedError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishingRef = useRef(false);
  const [requests, setRequests] = useState<CampusIcebreakerRequest[]>(() => loadIcebreakerRequests(userId));
  const onRegisterRefreshRef = useRef(onRegisterRefresh);
  onRegisterRefreshRef.current = onRegisterRefresh;

  const replyMapKey = `komanavi_feed_reply_links_v1_${userId}`;
  const loadReplyMap = (): Record<string, { parentCommentId: string; replyToAuthorName: string }> => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(replyMapKey);
      return raw ? (JSON.parse(raw) as Record<string, { parentCommentId: string; replyToAuthorName: string }>) : {};
    } catch {
      return {};
    }
  };
  const saveReplyLink = (commentId: string, parentCommentId: string, replyToAuthorName: string) => {
    if (typeof window === 'undefined') return;
    try {
      const cur = loadReplyMap();
      cur[commentId] = { parentCommentId, replyToAuthorName };
      window.localStorage.setItem(replyMapKey, JSON.stringify(cur));
    } catch {
      // ignore storage quota errors
    }
  };

  const hydrateCommentsWithReplies = (comments: CampusFeedPost['comments']): CampusFeedPost['comments'] => {
    const map = loadReplyMap();
    return comments.map((c) => {
      if (c.parentCommentId) return c;
      const saved = map[c.id];
      return saved ? { ...c, ...saved } : c;
    });
  };

  const loadFeedPosts = async (signal?: AbortSignal) => {
    if (!isRemoteFeed) {
      setPosts(loadCampusFeedPosts(uni, preserveQaDemoFeed));
      setFeedError(null);
      setFeedLoaded(true);
      return;
    }
    try {
      const remote = await fetchLiveCampusFeedPosts(uni, 60, signal);
      if (signal?.aborted) return;
      const prefs = loadPersonalFeedPrefs(userId);
      const merged = applyPersonalFeedPrefs(remote, prefs).map((p) => ({
        ...p,
        comments: hydrateCommentsWithReplies(p.comments),
      }));
      if (preserveQaDemoFeed) {
        const localDemo = loadCampusFeedPosts(uni, true);
        setPosts(mergeQaDemoById(merged, localDemo));
      } else {
        setPosts(merged);
      }
      setFeedError(null);
    } catch (error) {
      if (!signal?.aborted) {
        if (preserveQaDemoFeed) {
          setPosts((prev) => (prev.length > 0 ? prev : loadCampusFeedPosts(uni, true)));
        }
        setFeedError(campusFeedError(error));
      }
    } finally {
      if (!signal?.aborted) {
        setFeedLoaded(true);
      }
    }
  };

  useEffect(() => {
    if (!preserveQaDemoFeed || typeof window === 'undefined') return;
    const onFeedPulse = (ev: Event) => {
      const detail = (ev as CustomEvent<{ type?: 'new_post' | 'new_comment'; templateIdx?: number }>).detail;
      const idx = typeof detail?.templateIdx === 'number' ? detail.templateIdx : 0;
      const tpl = QA_PULSE_FEED_TEMPLATES[idx % QA_PULSE_FEED_TEMPLATES.length];
      if (!tpl) return;
      if (detail?.type === 'new_post') {
        setPosts((prev) => {
          if (prev.slice(0, 6).some((p) => p.caption === tpl.caption)) return prev;
          const nextPost: CampusFeedPost = {
            id: `feed_qa_${Date.now()}`,
            universityName: uni,
            authorId: tpl.author.id,
            authorName: tpl.author.name,
            authorFaculty: tpl.author.faculty,
            authorYear: tpl.author.grade,
            authorDoodleIdx: tpl.author.doodleIdx,
            authorBio: `${tpl.author.campusSpot}によくいます`,
            authorLifeStyle: '空きコマカフェ・もくもく派',
            authorTemp: 37.2,
            category: tpl.category,
            caption: tpl.caption,
            photoScene: tpl.photoScene,
            spotLabel: tpl.spotLabel,
            tags: tpl.tags,
            createdAt: 'たった今',
            createdAtIso: new Date().toISOString(),
            comments: [],
          };
          const updated = [nextPost, ...prev];
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      } else {
        setPosts((prev) => {
          if (prev.length === 0) return prev;
          const pickIdx = Math.floor(Math.random() * Math.min(prev.length, 6));
          const target = prev[pickIdx];
          if (!target) return prev;
          const sim = generateQaFeedComment(
            target.caption,
            target.authorId === userId,
            target.authorName,
            target.comments
          );
          const updated = prev.map((p, i) =>
            i === pickIdx
              ? {
                  ...p,
                  comments: [
                    ...p.comments,
                    {
                      id: `fc_qa_pulse_${Date.now()}`,
                      authorName: sim.authorName,
                      authorMeta: sim.authorMeta,
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                    },
                  ],
                }
              : p
          );
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      }
    };
    window.addEventListener('komanavi-qa-feed-pulse', onFeedPulse as EventListener);
    return () => window.removeEventListener('komanavi-qa-feed-pulse', onFeedPulse as EventListener);
  }, [preserveQaDemoFeed, uni, userId]);

  const manualRefreshRef = useRef<() => Promise<void>>(async () => {});
  manualRefreshRef.current = async () => {
    setRequests(loadIcebreakerRequests(userId));
    await loadFeedPosts();
  };
  useEffect(() => {
    onRegisterRefreshRef.current?.(() => manualRefreshRef.current());
    return () => {
      onRegisterRefreshRef.current?.(null);
    };
  }, []);

  const feedRef = useRef<HTMLDivElement>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  useEffect(() => {
    const scroller = feedRef.current?.closest('[data-campus-feed-scroll]');
    if (!scroller) return;
    let anchor = scroller.scrollTop;
    let hidden = false;
    const updateHidden = (next: boolean) => {
      if (next === hidden) return;
      hidden = next;
      setToolsHidden(next);
    };
    const onScroll = () => {
      if (!isActiveRef.current) return;
      const position = scroller.scrollTop;
      if (position <= 8) {
        updateHidden(false);
        anchor = position;
      } else if (Math.abs(position - anchor) >= 20) {
        updateHidden(position > anchor);
        anchor = position;
      }
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const { buildPeerProfileTarget, directoryPeople, matchedPeople, blockedUserSet, blockedAuthorNames, knownFollowUsers, feedPeerHints } = useCampusFeedPeople({
    posts, komaProfiles, blockedUserIds, userId, searchQuery, myName, myFaculty, myYear, myDoodleIdx, myAvatarUrl, myPhotos, myGender,
    myShowFaculty, myShowGrade, myAge, myBirthplace, myLifeStyle, myPurposeBadge, myFocusAreas, myVoiceIntro,
  });
  useEffect(() => { if (!searchOpen) setSearchQuery(''); }, [searchOpen]);
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [activeSpotFilter, setActiveSpotFilter] = useState<string | null>(null);
  useEffect(() => {
    if (!resetSignal) return;
    setSearchQuery('');
    setActiveTagFilter(null);
    setActiveSpotFilter(null);
  }, [resetSignal]);
  const [slideIndices, setSlideIndices] = useState<Record<string, number>>({});
  const topicDrag = useHorizontalDragScroll();
  const [postMenuId, setPostMenuId] = useState<string | null>(null);
  useDismissOnOutside(Boolean(postMenuId), () => setPostMenuId(null), {
    ignoreSelectors: ['[data-feed-menu]'],
    dismissOnScroll: true,
  });
  const resetFeedPosition = () => {
    setPostMenuId(null);
    feedRef.current?.closest('[data-campus-feed-scroll]')?.scrollTo({ top: 0 });
  };
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  return {
    feedCatAnimClass,
    isUuid,
    isRemoteFeed,
    preserveQaDemoFeed,
    posts,
    setPosts,
    feedLoaded,
    setFeedLoaded,
    showFeedSkeleton,
    feedError,
    setFeedError,
    publishing,
    setPublishing,
    publishingRef,
    requests,
    setRequests,
    saveReplyLink,
    loadFeedPosts,
    feedRef,
    toolsHidden,
    searchQuery,
    setSearchQuery,
    buildPeerProfileTarget,
    directoryPeople,
    matchedPeople,
    blockedUserSet,
    blockedAuthorNames,
    knownFollowUsers,
    feedPeerHints,
    activeTagFilter,
    setActiveTagFilter,
    activeSpotFilter,
    setActiveSpotFilter,
    slideIndices,
    setSlideIndices,
    topicDrag,
    postMenuId,
    setPostMenuId,
    resetFeedPosition,
    pendingConfirm,
    setPendingConfirm,
  };
}
