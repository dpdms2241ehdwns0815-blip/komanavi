'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  CAMPUS_FEED_CATEGORIES,
  ICEBREAKER_PURPOSE_TAGS,
  MAX_DAILY_ICEBREAKERS,
  checkCampusFeedSafety,
  loadCampusFeedPosts,
  loadIcebreakerRequests,
  saveCampusFeedPosts,
  saveIcebreakerRequests,
  validateCampusFeedPostDraft,
  validateIcebreakerRequest,
  type CampusFeedCategory,
  type CampusFeedPost,
  type CampusIcebreakerRequest,
  type IcebreakerPurposeTag,
  type PhotoFilterPreset,
} from '@/lib/campusFeed';
import { loadCampusGroups, type CampusGroupRoom } from '@/lib/campusGroups';
import { hapticLight } from '@/lib/haptics';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { AppIcon, KOMA_PURPOSE_ICON_MAP, type AppIconName } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar } from '@/components/UserAvatar';
import { ModalPortal } from '@/components/ModalPortal';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import { ExpandableBioText } from '@/components/koma/ExpandableBioText';
import type { KomaPurposeBadge, UniversityName } from '@/types/komanavi';

interface CampusInstagramFeedProps {
  uni: UniversityName;
  userId: string;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  myBio?: string;
  myLifeStyle?: string;
  myPurposeBadge?: KomaPurposeBadge;
  myFocusAreas?: string[];
  myInterestTags?: string[];
  externalOpenMyProfileSignal?: number;
  externalOpenComposerSignal?: number;
  externalCloseModalsSignal?: number;
  onConsumedExternalProfile?: () => void;
  onConsumedExternalComposer?: () => void;
  onOpenProfileSettings?: () => void;
  onOpenLinkedGroup?: (groupId: string) => void;
  onStartPurposeChat?: (peerId: string, peerName: string, purpose: IcebreakerPurposeTag, introMessage: string) => void;
  onToast?: (msg: string) => void;
}

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const FILTER_CSS: Record<PhotoFilterPreset, string> = {
  none: '',
  mono: 'grayscale contrast-110',
  film: 'sepia-[.22] contrast-[1.04] brightness-[1.02]',
  vivid: 'saturate-125 contrast-105',
};

function KomaEditorialVisual({
  post,
  slideIdx,
  onChangeSlide,
  onDoubleTapSave,
}: {
  post: CampusFeedPost;
  slideIdx: number;
  onChangeSlide: (nextIdx: number) => void;
  onDoubleTapSave: () => void;
}) {
  const photos = post.photoUrls && post.photoUrls.length > 0 ? post.photoUrls : post.photoUrl ? [post.photoUrl] : [];
  const filterCls = FILTER_CSS[post.filterPreset ?? 'none'];

  if (photos.length > 0) {
    const safeIdx = Math.max(0, Math.min(photos.length - 1, slideIdx));
    return (
      <div
        onDoubleClick={onDoubleTapSave}
        className="relative w-full aspect-[4/3] rounded-2xl border border-[#E4E4E7] bg-[#F4F4F5] overflow-hidden select-none"
      >
        <Image
          src={photos[safeIdx]}
          alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
          fill
          sizes="(min-width: 640px) 430px, 100vw"
          className={`object-cover transition-[filter,transform,opacity] ${filterCls}`}
        />
        {photos.length > 1 && (
          <>
            <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-[#111111]/80 text-[#FFFFFF] font-num text-[9.5px] font-bold">
              {safeIdx + 1} / {photos.length}
            </span>
            {safeIdx > 0 && (
              <button
                type="button"
                aria-label="前の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx - 1);
                }}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FFFFFF]/90 text-[#111111] font-bold text-[13px] shadow"
              >
                ‹
              </button>
            )}
            {safeIdx < photos.length - 1 && (
              <button
                type="button"
                aria-label="次の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx + 1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FFFFFF]/90 text-[#111111] font-bold text-[13px] shadow"
              >
                ›
              </button>
            )}
            <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1">
              {photos.map((_, idx) => (
                <span
                  key={idx}
                  className={`w-1.5 h-1.5 rounded-full ${idx === safeIdx ? 'bg-[#FFFFFF]' : 'bg-[#FFFFFF]/45'}`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  // Signature KomaNavi Editorial Monochrome Scene Card with custom Vector Artwork
  const sceneThemes: Record<
    NonNullable<CampusFeedPost['photoScene']>,
    { gradient: string; icon: AppIconName; label: string }
  > = {
    campus_coffee: { gradient: 'from-[#FAF9F6] via-[#F0EDE6] to-[#E6E1D8]', icon: 'coffee', label: 'CAFE & BREAK' },
    library_desk: { gradient: 'from-[#FAFAFA] via-[#EFEFF1] to-[#E4E4E7]', icon: 'book', label: 'STUDY & SEMINAR' },
    sunset_walk: { gradient: 'from-[#F1F5F9] via-[#F7ECE6] to-[#EAEAEA]', icon: 'sunset', label: 'CAMPUS SNAP' },
    studio_camera: { gradient: 'from-[#FAFAFA] via-[#ECECEE] to-[#DFDFE3]', icon: 'briefcase', label: 'CAREER & PREP' },
    circle_stage: { gradient: 'from-[#F8F8F8] via-[#EDEDEE] to-[#E2E2E5]', icon: 'music', label: 'CLUB & CIRCLE' },
  };
  const theme = sceneThemes[post.photoScene ?? 'campus_coffee'];

  return (
    <div
      onDoubleClick={onDoubleTapSave}
      className={`relative w-full aspect-[16/10] rounded-2xl border border-[#E4E4E7] bg-gradient-to-br ${theme.gradient} flex flex-col items-center justify-center px-5 py-4 text-center select-none ${filterCls}`}
    >
      <div className="w-14 h-14 rounded-2xl bg-[#FFFFFF]/95 border border-[#E4E4E7] shadow-xs flex items-center justify-center text-[#111111] mb-2">
        <AppIcon name={theme.icon} className="w-7 h-7" />
      </div>
      <div className="text-[9.5px] font-bold tracking-[0.16em] text-[#71717A]">{theme.label}</div>
      {post.spotLabel && (
        <span className="mt-2 px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] inline-flex items-center gap-1">
          <AppIcon name="pin" className="w-3 h-3" />
          <span>{post.spotLabel}</span>
        </span>
      )}
    </div>
  );
}

interface KomaProfileTarget {
  userId: string;
  name: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  avatarUrl?: string | null;
  bio: string;
  lifeStyle?: string;
  purposeBadge?: string;
  tags: string[];
  isMe: boolean;
}

export function CampusInstagramFeed({
  uni,
  userId,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx = 0,
  myAvatarUrl = null,
  myBio = '',
  myLifeStyle = '',
  myPurposeBadge,
  myFocusAreas = [],
  myInterestTags = [],
  externalOpenMyProfileSignal = 0,
  externalOpenComposerSignal = 0,
  externalCloseModalsSignal = 0,
  onConsumedExternalProfile,
  onConsumedExternalComposer,
  onOpenProfileSettings,
  onOpenLinkedGroup,
  onStartPurposeChat,
  onToast,
}: CampusInstagramFeedProps) {
  const [posts, setPosts] = useState<CampusFeedPost[]>(() => loadCampusFeedPosts(uni));
  const [groupsForLink, setGroupsForLink] = useState<CampusGroupRoom[]>(() => loadCampusGroups(uni));
  const [requests, setRequests] = useState<CampusIcebreakerRequest[]>(() => loadIcebreakerRequests(userId));

  const [catFilter, setCatFilter] = useState<'すべて' | '保存済み' | CampusFeedCategory>('すべて');
  const feedRef = useRef<HTMLDivElement>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  useEffect(() => {
    const scroller = feedRef.current?.closest('[data-campus-feed-scroll]');
    if (!scroller) return;
    let anchor = scroller.scrollTop;
    const onScroll = () => {
      const position = scroller.scrollTop;
      if (position <= 8) {
        setToolsHidden(false);
        anchor = position;
      } else if (Math.abs(position - anchor) >= 20) {
        setToolsHidden(position > anchor);
        anchor = position;
      }
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [activeSpotFilter, setActiveSpotFilter] = useState<string | null>(null);
  const [slideIndices, setSlideIndices] = useState<Record<string, number>>({});
  const [postMenuId, setPostMenuId] = useState<string | null>(null);
  const chipDrag = useHorizontalDragScroll();
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  // Composer Modal (Backdrop close + top-right X button only; zero top-left Cancel / top-right Share)
  const [composerOpen, setComposerOpen] = useState(false);
  const [newCategory, setNewCategory] = useState<CampusFeedCategory>('日常・スナップ');
  const [newCaption, setNewCaption] = useState('');
  const [newSpot, setNewSpot] = useState('');
  const [newTagsText, setNewTagsText] = useState('');
  const [newLinkedGroupId, setNewLinkedGroupId] = useState('');
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [newFilter, setNewFilter] = useState<PhotoFilterPreset>('none');
  const [composerError, setComposerError] = useState<string | null>(null);

  // Instagram-Style Comment Modal Sheet
  const [commentSheetPostId, setCommentSheetPostId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const commentSwipe = useSwipeToClose({ onClose: () => setCommentSheetPostId(null) });

  // KomaTomo Editorial Profile Sheet
  const [profileTarget, setProfileTarget] = useState<KomaProfileTarget | null>(null);
  const [profileTab, setProfileTab] = useState<'grid' | 'saved'>('grid');
  const [focusedGridPost, setFocusedGridPost] = useState<CampusFeedPost | null>(null);

  // 1-Shot Purpose-Tagged Talk Request Modal — STRICTLY starts empty ('')!
  const [icebreakerTarget, setIcebreakerTarget] = useState<{ authorId: string; authorName: string } | null>(null);
  const [icePurpose, setIcePurpose] = useState<IcebreakerPurposeTag | ''>('');
  const [iceMessage, setIceMessage] = useState('');
  const [iceError, setIceError] = useState<string | null>(null);

  useEffect(() => {
    setPosts(loadCampusFeedPosts(uni));
    setGroupsForLink(loadCampusGroups(uni));
  }, [uni]);

  useEffect(() => {
    setRequests(loadIcebreakerRequests(userId));
  }, [userId]);

  const openMyProfile = () => {
    setProfileTab('grid');
    setProfileTarget({
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl,
      bio: myBio || 'キャンパスライフの日常や授業メモをシェアしています。',
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: [...myFocusAreas.slice(0, 3), ...myInterestTags.slice(0, 5)],
      isMe: true,
    });
  };

  useEffect(() => {
    if (externalOpenMyProfileSignal > 0) {
      openMyProfile();
      onConsumedExternalProfile?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenMyProfileSignal]);

  useEffect(() => {
    if (externalOpenComposerSignal > 0) {
      setComposerError(null);
      setComposerOpen(true);
      onConsumedExternalComposer?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenComposerSignal]);

  useEffect(() => {
    if (externalCloseModalsSignal > 0) {
      setComposerOpen(false);
      setCommentSheetPostId(null);
      setProfileTarget(null);
      setFocusedGridPost(null);
      setIcebreakerTarget(null);
      setPendingConfirm(null);
    }
  }, [externalCloseModalsSignal]);

  useOverlayLock(composerOpen, () => setComposerOpen(false));
  useOverlayLock(Boolean(commentSheetPostId), () => setCommentSheetPostId(null));
  useOverlayLock(Boolean(profileTarget), () => setProfileTarget(null));
  useOverlayLock(Boolean(focusedGridPost), () => setFocusedGridPost(null));
  useOverlayLock(Boolean(icebreakerTarget), () => setIcebreakerTarget(null));

  const commentSheetPost = useMemo(
    () => (commentSheetPostId ? posts.find((p) => p.id === commentSheetPostId) ?? null : null),
    [posts, commentSheetPostId]
  );

  const todayKey = getTodayKey();
  const sentTodayCount = requests.filter((r) => r.createdDateKey === todayKey).length;

  const openTalkRequestModal = (authorId: string, authorName: string) => {
    setIcePurpose('');
    setIceMessage('');
    setIceError(null);
    setIcebreakerTarget({ authorId, authorName });
  };

  const openPeerProfile = (post: CampusFeedPost) => {
    if (post.authorId === userId) {
      openMyProfile();
      return;
    }
    setProfileTab('grid');
    setProfileTarget({
      userId: post.authorId,
      name: post.authorName,
      faculty: post.authorFaculty,
      year: post.authorYear,
      doodleIdx: post.authorDoodleIdx ?? 0,
      avatarUrl: post.authorAvatarUrl ?? null,
      bio: post.authorBio || `${post.authorFaculty} ${post.authorYear} · キャンパスで気軽に交流しましょう！`,
      lifeStyle: post.authorLifeStyle,
      tags: post.tags,
      isMe: false,
    });
  };

  const directoryPeople = useMemo<KomaProfileTarget[]>(() => {
    const map = new Map<string, KomaProfileTarget>();
    map.set(userId, {
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl,
      bio: myBio || 'キャンパスライフの日常や授業メモをシェアしています。',
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: [...myFocusAreas.slice(0, 3), ...myInterestTags.slice(0, 5)],
      isMe: true,
    });
    for (const p of posts) {
      if (!map.has(p.authorId)) {
        map.set(p.authorId, {
          userId: p.authorId,
          name: p.authorName,
          faculty: p.authorFaculty,
          year: p.authorYear,
          doodleIdx: p.authorDoodleIdx ?? 0,
          avatarUrl: p.authorAvatarUrl ?? null,
          bio: p.authorBio || `${p.authorFaculty} ${p.authorYear} · キャンパスで気軽に交流しましょう！`,
          lifeStyle: p.authorLifeStyle,
          tags: p.tags,
          isMe: p.authorId === userId,
        });
      }
    }
    return Array.from(map.values());
  }, [posts, userId, myName, myFaculty, myYear, myDoodleIdx, myAvatarUrl, myBio, myLifeStyle, myPurposeBadge, myFocusAreas, myInterestTags]);

  const matchedPeople = useMemo(() => {
    const raw = searchQuery.trim().toLowerCase();
    if (!raw) return [];
    return directoryPeople.filter(
      (person) =>
        person.name.toLowerCase().includes(raw) ||
        person.faculty.toLowerCase().includes(raw) ||
        person.bio.toLowerCase().includes(raw)
    );
  }, [directoryPeople, searchQuery]);

  const visiblePosts = useMemo(() => {
    let base = posts.filter((p) => !p.hiddenByMe && (p.reportCount ?? 0) < 3);
    if (catFilter === '保存済み') {
      base = base.filter((p) => p.bookmarked);
    } else if (catFilter !== 'すべて') {
      base = base.filter((p) => p.category === catFilter);
    }
    if (activeTagFilter) {
      base = base.filter((p) => p.tags.includes(activeTagFilter));
    }
    if (activeSpotFilter) {
      base = base.filter((p) => p.spotLabel === activeSpotFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (p) =>
          p.caption.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          p.authorFaculty.toLowerCase().includes(q) ||
          (p.spotLabel ?? '').toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return base;
  }, [posts, catFilter, activeTagFilter, activeSpotFilter, searchQuery]);

  const persistPosts = (next: CampusFeedPost[]) => {
    setPosts(next);
    saveCampusFeedPosts(uni, next);
  };

  const toggleBookmark = (postId: string, silent = false) => {
    void hapticLight();
    const next = posts.map((p) => {
      if (p.id !== postId) return p;
      const nextSaved = !p.bookmarked;
      if (!silent) {
        onToast?.(nextSaved ? 'コレクションに保存しました' : '保存を解除しました');
      }
      return { ...p, bookmarked: nextSaved };
    });
    persistPosts(next);
  };

  const handleHidePost = (postId: string) => {
    persistPosts(posts.map((p) => (p.id === postId ? { ...p, hiddenByMe: true } : p)));
    setPostMenuId(null);
    onToast?.('この投稿を非表示にしました');
  };

  const handleReportPost = (postId: string) => {
    persistPosts(
      posts.map((p) =>
        p.id === postId ? { ...p, hiddenByMe: true, reportCount: (p.reportCount ?? 0) + 1 } : p
      )
    );
    setPostMenuId(null);
    onToast?.('通報を受け付けました（累計3件で自動非表示となります）');
  };

  const handleComposerPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 4 - newPhotos.length));
    e.target.value = '';
    if (files.length === 0) return;
    const loaded: string[] = [];
    for (const file of files) {
      const url = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve(typeof ev.target?.result === 'string' ? ev.target.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
      if (url) loaded.push(url);
    }
    if (loaded.length > 0) {
      setComposerError(null);
      setNewPhotos((prev) => [...prev, ...loaded].slice(0, 4));
    }
  };

  const handlePublishPost = () => {
    const parsedTags = newTagsText
      .split(/[,、\s#]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .slice(0, 6);

    const check = validateCampusFeedPostDraft({
      caption: newCaption,
      hasPhoto: newPhotos.length > 0,
      category: newCategory,
      tags: parsedTags,
    });
    if (!check.ok) {
      setComposerError(check.error);
      return;
    }

    const linkedRoom = newLinkedGroupId
      ? groupsForLink.find((g) => g.id === newLinkedGroupId) ?? null
      : null;

    const created: CampusFeedPost = {
      id: `feed_${Date.now()}`,
      universityName: uni,
      authorId: userId,
      authorName: myName.trim() || 'あなた',
      authorFaculty: myFaculty || '在学生',
      authorYear: myYear || '',
      authorDoodleIdx: myDoodleIdx,
      authorAvatarUrl: myAvatarUrl ?? undefined,
      authorBio: myBio,
      authorLifeStyle: myLifeStyle,
      authorTemp: 36.8,
      category: newCategory,
      caption: newCaption.trim(),
      photoUrl: newPhotos[0],
      photoUrls: newPhotos.length > 0 ? newPhotos : undefined,
      filterPreset: newFilter,
      photoScene:
        newCategory === '勉強・ゼミ'
          ? 'library_desk'
          : newCategory === '就活・資格'
            ? 'studio_camera'
            : newCategory === 'サークル・趣味'
              ? 'circle_stage'
              : newCategory === '日常・スナップ'
                ? 'sunset_walk'
                : 'campus_coffee',
      spotLabel: newSpot.trim() || undefined,
      linkedGroupId: linkedRoom?.id,
      linkedGroupTitle: linkedRoom?.title,
      tags: parsedTags.length > 0 ? parsedTags : [newCategory],
      createdAt: 'たった今',
      comments: [],
    };

    persistPosts([created, ...posts]);
    setComposerOpen(false);
    setNewCaption('');
    setNewSpot('');
    setNewTagsText('');
    setNewLinkedGroupId('');
    setNewPhotos([]);
    setNewFilter('none');
    setComposerError(null);
    onToast?.('キャンパスフィードに投稿しました');
  };

  const handleAddComment = (postId: string) => {
    const text = commentDraft.trim();
    if (!text) return;
    const safety = checkCampusFeedSafety(text);
    if (!safety.ok) {
      onToast?.(safety.error);
      return;
    }
    void hapticLight();
    const next = posts.map((p) =>
      p.id === postId
        ? {
            ...p,
            comments: [
              ...p.comments,
              {
                id: `fc_${Date.now()}`,
                authorName: myName.trim() || 'あなた',
                authorMeta: `${myFaculty ? myFaculty.slice(0, 4) : '在学生'}${myYear ? myYear.slice(0, 2) : ''}`,
                text,
                time: 'たった今',
              },
            ],
          }
        : p
    );
    persistPosts(next);
    setCommentDraft('');
  };

  const handleSendIcebreaker = () => {
    if (!icebreakerTarget) return;
    const check = validateIcebreakerRequest({
      targetAuthorId: icebreakerTarget.authorId,
      purpose: icePurpose,
      message: iceMessage,
      existingRequests: requests,
      todayDateKey: todayKey,
    });
    if (!check.ok) {
      setIceError(check.error);
      return;
    }

    const chosenPurpose = icePurpose as IcebreakerPurposeTag;
    const recipient = icebreakerTarget;
    const body = iceMessage.trim();
    setPendingConfirm({
      title: `${recipient.authorName}さんにトークリクエストを送りますか？`,
      message: `目的「${chosenPurpose}」として1通目のリクエストを送信します（承認まで追加送信不可）。`,
      confirmLabel: 'リクエストを送信する',
      onConfirm: () => {
        setPendingConfirm(null);
        const req: CampusIcebreakerRequest = {
          id: `ice_${Date.now()}`,
          targetAuthorId: recipient.authorId,
          targetAuthorName: recipient.authorName,
          purpose: chosenPurpose,
          message: body,
          status: 'pending',
          createdDateKey: todayKey,
          createdAt: new Date().toISOString(),
        };
        const nextReqs = [req, ...requests];
        setRequests(nextReqs);
        saveIcebreakerRequests(userId, nextReqs);
        onStartPurposeChat?.(recipient.authorId, recipient.authorName, chosenPurpose, body);
        onToast?.(`${recipient.authorName}さんへ「${chosenPurpose}」トークリクエストを送りました`);
        setIcebreakerTarget(null);
        setIcePurpose('');
        setIceMessage('');
        setIceError(null);
      },
    });
  };

  const profileGridPosts = useMemo(() => {
    if (!profileTarget) return [];
    if (profileTarget.isMe && profileTab === 'saved') {
      return posts.filter((p) => p.bookmarked && !p.hiddenByMe);
    }
    return posts.filter((p) => p.authorId === profileTarget.userId && !p.hiddenByMe);
  }, [posts, profileTarget, profileTab]);

  return (
    <div ref={feedRef} className="pb-8 bg-[#FAFAFA] min-h-full">
      {/* Sticky KomaTomo Search, Post & Filter Bar (Opaque layer strictly above scrolled feed cards) */}
      <div className={`sticky top-0 z-30 bg-white border-b border-[#E4E4E7] px-3.5 py-2.5 space-y-2 transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${toolsHidden ? "-translate-y-full" : ""}`}>
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={openMyProfile}
            aria-label="マイプロフィール"
            className="p-0.5 rounded-full border border-[#111111] shrink-0 smooth-tap"
          >
            <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8" />
          </button>
          <div className="flex-1 min-w-0 relative flex items-center">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[#71717A] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="投稿・ユーザー・タグ・スポットを検索..."
              className="w-full pl-8 pr-7 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] text-[11px] text-[#111111] placeholder:text-[#71717A] outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索クリア"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 w-4 h-4 rounded-full bg-[#E4E4E7] text-[#111111] text-[9px] flex items-center justify-center"
              >
                ✕
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setComposerError(null);
              setComposerOpen(true);
            }}
            className="px-2.5 sm:px-3 py-2 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold whitespace-nowrap shrink-0 smooth-tap"
          >
            ＋ 投稿
          </button>
          <button
            type="button"
            onClick={() => setCatFilter(catFilter === '保存済み' ? 'すべて' : '保存済み')}
            aria-label="保存済み投稿"
            className={`w-8 h-8 rounded-2xl border flex items-center justify-center shrink-0 smooth-tap ${
              catFilter === '保存済み'
                ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
            }`}
          >
            <AppIcon name="bookmark" className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Category + Active Tag / Spot Filter Pills (Smooth horizontal swipe & drag scroll) */}
        <div
          {...chipDrag.handlers}
          className="w-full min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x select-none cursor-grab active:cursor-grabbing py-0.5"
        >
          {activeSpotFilter && (
            <button
              type="button"
              onClick={() => setActiveSpotFilter(null)}
              className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              <AppIcon name="pin" className="w-2.5 h-2.5" />
              <span>{activeSpotFilter} ✕</span>
            </button>
          )}
          {activeTagFilter && (
            <button
              type="button"
              onClick={() => setActiveTagFilter(null)}
              className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shrink-0"
            >
              #{activeTagFilter} ✕
            </button>
          )}
          {(['すべて', ...CAMPUS_FEED_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap shrink-0 smooth-tap ${
                catFilter === cat
                  ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                  : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Signature KomaTomo Editorial Feed Cards (Isolated stacking context below sticky bar) */}
      <div className="relative z-0 isolate px-3.5 pt-3 space-y-3.5">
        {searchQuery.trim().length > 0 && matchedPeople.length > 0 && (
          <div className="p-3 rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2 anim-fade">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#111111]">
                ユーザー検索結果 ({matchedPeople.length})
              </span>
              <span className="text-[9.5px] text-[#71717A]">タップでプロフィールを開く</span>
            </div>
            <div className="space-y-1.5">
              {matchedPeople.slice(0, 5).map((person) => (
                <button
                  key={person.userId}
                  type="button"
                  onClick={() => {
                    setProfileTab('grid');
                    setProfileTarget(person);
                  }}
                  className="w-full p-2 rounded-2xl bg-[#FAFAFA] hover:bg-[#F4F4F5] border border-[#E4E4E7] flex items-center justify-between gap-2 text-left transition smooth-tap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      doodleIdx={person.doodleIdx}
                      customPhotoUrl={person.avatarUrl}
                      sizeClass="w-9 h-9 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12px] font-bold text-[#111111] truncate">{person.name}</span>
                      </div>
                      <div className="text-[10px] text-[#71717A] truncate">
                        {person.faculty} {person.year}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10.5px] font-bold text-[#111111] shrink-0">表示 ›</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {visiblePosts.length === 0 ? (
          <div className="py-14 px-6 text-center rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] mx-auto flex items-center justify-center text-[#111111]">
              <AppIcon name="camera" className="w-5 h-5" />
            </div>
            <div className="text-[13px] font-bold text-[#111111]">該当する投稿がありません</div>
            <p className="text-[11px] text-[#71717A]">
              ＋ 投稿から写真をシェアできます。
            </p>
          </div>
        ) : (
          visiblePosts.map((post) => {
            const isMine = post.authorId === userId;
            const pendingReq = requests.find(
              (r) => r.targetAuthorId === post.authorId && r.status === 'pending'
            );
            const curSlide = slideIndices[post.id] ?? 0;

            return (
              <article
                key={post.id}
                className="rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] p-3.5 space-y-2.5 shadow-[0_2px_10px_rgba(17,17,17,0.03)] relative komanavi-feed-item"
              >
                {/* KomaTomo Author & Campus Context Row */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openPeerProfile(post)}
                    className="flex items-center gap-2.5 min-w-0 text-left smooth-tap"
                  >
                    <UserAvatar
                      doodleIdx={post.authorDoodleIdx ?? 0}
                      customPhotoUrl={post.authorAvatarUrl ?? null}
                      sizeClass="w-9 h-9"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-bold text-[#111111] truncate">
                          {post.authorName}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#71717A] truncate">
                        {post.authorFaculty} {post.authorYear} · {post.createdAt}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[9.5px] font-bold text-[#111111]">
                      {post.category}
                    </span>
                    <button
                      type="button"
                      aria-label="投稿メニュー"
                      onClick={() => setPostMenuId(postMenuId === post.id ? null : post.id)}
                      className="w-7 h-7 rounded-full hover:bg-[#F4F4F5] text-[#71717A] text-[12px] font-bold"
                    >
                      •••
                    </button>
                  </div>
                </div>

                {/* Inline Post Safety Menu (Roadmap #24) */}
                {postMenuId === post.id && (
                  <div className="p-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-end gap-2 text-[10.5px] anim-fade">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          title: 'この投稿を非表示にしますか？',
                          message: 'あなたのキャンパスフィードからこの投稿を非表示にします。',
                          confirmLabel: '非表示にする',
                          onConfirm: () => {
                            setPendingConfirm(null);
                            handleHidePost(post.id);
                          },
                        })
                      }
                      className="px-2.5 py-1 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] font-semibold text-[#52525B]"
                    >
                      非表示にする
                    </button>
                    {!isMine && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: 'この投稿を通報しますか？',
                            message: '規約違反の報告を送信します（累計3件で自動非表示になります）。',
                            confirmLabel: '通報する',
                            danger: true,
                            onConfirm: () => {
                              setPendingConfirm(null);
                              handleReportPost(post.id);
                            },
                          })
                        }
                        className="px-2.5 py-1 rounded-xl bg-[#FEF2F2] border border-[#FECACA] font-bold text-[#B91C1C]"
                      >
                        不適切な投稿を通報
                      </button>
                    )}
                  </div>
                )}

                {/* Editorial Photo Frame */}
                <KomaEditorialVisual
                  post={post}
                  slideIdx={curSlide}
                  onChangeSlide={(next) => setSlideIndices((prev) => ({ ...prev, [post.id]: next }))}
                  onDoubleTapSave={() => {
                    if (!post.bookmarked) toggleBookmark(post.id);
                  }}
                />

                {/* Caption + Clickable Spot & Hashtags */}
                <div className="space-y-1.5">
                  <p className="text-[12px] text-[#111111] leading-relaxed whitespace-pre-wrap">
                    {post.caption}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {post.spotLabel && (
                      <button
                        type="button"
                        onClick={() => setActiveSpotFilter(post.spotLabel ?? null)}
                        className="px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[9.5px] font-semibold text-[#111111] inline-flex items-center gap-1"
                      >
                        <AppIcon name="pin" className="w-2.5 h-2.5" />
                        <span>{post.spotLabel}</span>
                      </button>
                    )}
                    {post.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setActiveTagFilter(tag)}
                        className="px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[9.5px] font-semibold text-[#52525B]"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Linked 3+ Campus Group Banner (Roadmap #1) */}
                {post.linkedGroupId && post.linkedGroupTitle && (
                  <button
                    type="button"
                    onClick={() => onOpenLinkedGroup?.(post.linkedGroupId!)}
                    className="w-full px-3 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] flex items-center justify-between gap-2 text-left transition smooth-tap"
                  >
                    <div className="min-w-0">
                      <div className="text-[9.5px] font-bold text-[#111111] inline-flex items-center gap-1">
                        <AppIcon name="users" className="w-3 h-3" />
                        <span>紐づけ募集・オープンチャット</span>
                      </div>
                      <div className="text-[11px] font-bold text-[#111111] truncate">{post.linkedGroupTitle}</div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold shrink-0">
                      募集を見る ›
                    </span>
                  </button>
                )}

                {/* KomaTomo Pill Action Bar */}
                <div className="pt-2 border-t border-[#F4F4F5] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCommentDraft('');
                        setCommentSheetPostId(post.id);
                      }}
                      className="px-2.5 py-1.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111] inline-flex items-center gap-1 smooth-tap"
                    >
                      <AppIcon name="message" className="w-3.5 h-3.5" />
                      <span>コメント{post.comments.length > 0 ? ` ${post.comments.length}` : ''}</span>
                    </button>

                    {!isMine && (
                      <button
                        type="button"
                        disabled={Boolean(pendingReq)}
                        onClick={() => openTalkRequestModal(post.authorId, post.authorName)}
                        className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold border inline-flex items-center gap-1 smooth-tap ${
                          pendingReq
                            ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                            : 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        }`}
                      >
                        {!pendingReq && <AppIcon name="mail" className="w-3 h-3" />}
                        <span>{pendingReq ? 'リクエスト済' : 'トークリクエスト'}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleBookmark(post.id)}
                    aria-label="保存"
                    className={`px-2.5 py-1.5 rounded-full border text-[10.5px] font-bold inline-flex items-center gap-1 smooth-tap ${
                      post.bookmarked
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                    }`}
                  >
                    <AppIcon name="bookmark" className="w-3 h-3" />
                    <span>{post.bookmarked ? '保存済' : '保存'}</span>
                  </button>
                </div>

                {/* Instagram-style compact comment preview trigger opening the full comment sheet */}
                {post.comments.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCommentDraft('');
                      setCommentSheetPostId(post.id);
                    }}
                    className="w-full text-left text-[11px] text-[#71717A] hover:text-[#111111] transition pt-0.5"
                  >
                    コメント {post.comments.length}件をすべて見る
                  </button>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* New Post Composer Modal: Backdrop Tap -> Close, Top-Right X Button ONLY (No Cancel/Share in Header) */}
      {composerOpen && (
        <ModalPortal>
          <div
            onClick={() => setComposerOpen(false)}
            className="absolute inset-0 z-50 bg-[#111111]/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl p-4 space-y-3 border border-[#E4E4E7] max-h-[88%] overflow-y-auto no-scrollbar anim-up"
            >
              <div className="flex items-center justify-between border-b border-[#F4F4F5] pb-2.5">
                <div className="w-7" />
                <h3 className="text-[14.5px] font-bold text-[#111111]">新規投稿</h3>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => setComposerOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[12px] font-bold flex items-center justify-center smooth-tap"
                >
                  ✕
                </button>
              </div>

              {/* Photo Picker + EXIF Auto-Strip Notice (Roadmap #23) */}
              <div className="space-y-2">
                {newPhotos.length > 0 ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-4 gap-2">
                      {newPhotos.map((src, i) => (
                        <div key={i} className="relative aspect-square rounded-xl overflow-hidden border border-[#E4E4E7]">
                          <Image src={src} alt="" fill sizes="100px" className={`object-cover ${FILTER_CSS[newFilter]}`} />
                          <button
                            type="button"
                            onClick={() => setNewPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#111111]/80 text-[#FFFFFF] text-[10px]"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                      {newPhotos.length < 4 && (
                        <label className="aspect-square rounded-xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] flex flex-col items-center justify-center text-[18px] text-[#71717A] cursor-pointer">
                          +
                          <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleComposerPhotos(e)} />
                        </label>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(
                        [
                          { id: 'none', label: 'オリジナル' },
                          { id: 'film', label: 'フィルム風' },
                          { id: 'mono', label: 'モノクロ' },
                          { id: 'vivid', label: '鮮やか' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setNewFilter(f.id)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                            newFilter === f.id
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <label className="block py-5 px-4 rounded-2xl border-[1.5px] border-dashed border-[#D4D4D8] bg-[#FAFAFA] text-center cursor-pointer hover:border-[#111111] transition">
                    <div className="w-10 h-10 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] mx-auto mb-1.5 flex items-center justify-center text-[#111111]">
                      <AppIcon name="camera" className="w-5 h-5" />
                    </div>
                    <div className="text-[12px] font-bold text-[#111111]">日常写真を選択（最大4枚）</div>
                    <div className="text-[10px] text-[#71717A] mt-0.5 inline-flex items-center justify-center gap-1">
                      <AppIcon name="lock" className="w-3 h-3" />
                      <span>EXIF位置情報（GPS）はアップロード時に自動削除されます</span>
                    </div>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleComposerPhotos(e)} />
                  </label>
                )}
              </div>

              <textarea
                rows={3}
                maxLength={500}
                value={newCaption}
                onChange={(e) => {
                  setComposerError(null);
                  setNewCaption(e.target.value);
                }}
                placeholder="キャプションを入力...（ひとこと日常スナップでもOK！）"
                className="w-full bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] rounded-2xl p-3 text-[12px] outline-none resize-none"
              />

              <div className="flex flex-wrap gap-1.5">
                {CAMPUS_FEED_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setNewCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                      newCategory === cat
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={newSpot}
                  onChange={(e) => setNewSpot(e.target.value)}
                  placeholder="場所（例：生協カフェ）"
                  className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] outline-none"
                />
                <input
                  type="text"
                  maxLength={60}
                  value={newTagsText}
                  onChange={(e) => setNewTagsText(e.target.value)}
                  placeholder="#タグ（例：日常 ランチ 軽音）"
                  className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] outline-none"
                />
              </div>

              {/* Optional 3+ Group Link (Roadmap #1) */}
              {groupsForLink.length > 0 && (
                <select
                  value={newLinkedGroupId}
                  onChange={(e) => setNewLinkedGroupId(e.target.value)}
                  className="w-full bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-3 py-2 text-[11px] font-semibold text-[#111111] outline-none"
                >
                  <option value="">募集・オープンチャットを紐づける（選択なし）</option>
                  {groupsForLink.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.category} · {g.title}
                    </option>
                  ))}
                </select>
              )}

              {composerError && (
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-bold text-[#B91C1C]">
                  {composerError}
                </div>
              )}

              <button
                type="button"
                onClick={handlePublishPost}
                className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
              >
                フィードに投稿する
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Instagram x BeReal x Setlog Editorial Profile Sheet */}
      {profileTarget && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col overflow-hidden anim-slide">
            <div className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between shrink-0 bg-[#FFFFFF]">
              <button
                type="button"
                onClick={() => setProfileTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] font-bold text-[14px] flex items-center justify-center"
              >
                ‹
              </button>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[14px] font-bold text-[#111111] truncate">
                  {profileTarget.name}
                </span>
                <span className="px-1.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[8.5px] font-bold text-[#047857] shrink-0">
                  .ac.jp
                </span>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setProfileTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] font-bold text-[12px] flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
              <div className="p-4 space-y-3 bg-[#FAF9F6] border-b border-[#E4E4E7]">
                {/* Profile Avatar & Stats */}
                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    <div className="p-0.5 rounded-full border-2 border-[#111111] bg-[#FFFFFF]">
                      <UserAvatar
                        doodleIdx={profileTarget.doodleIdx}
                        customPhotoUrl={profileTarget.avatarUrl}
                        sizeClass="w-[68px] h-[68px]"
                      />
                    </div>
                  </div>

                  <div className="flex-1 grid grid-cols-3 gap-1.5 text-center bg-[#FFFFFF] border border-[#E4E4E7] rounded-2xl py-2.5 px-1">
                    <div>
                      <div className="font-num text-[15px] font-extrabold text-[#111111]">
                        {posts.filter((p) => p.authorId === profileTarget.userId && !p.hiddenByMe).length}
                      </div>
                      <div className="text-[9.5px] text-[#71717A]">投稿</div>
                    </div>
                    <div>
                      <div className="font-num text-[15px] font-extrabold text-[#111111]">
                        {profileTarget.tags.length}
                      </div>
                      <div className="text-[9.5px] text-[#71717A]">関心タグ</div>
                    </div>
                    <div>
                      <div className="text-[11px] font-extrabold text-[#111111] truncate px-1 leading-[22px]">
                        {profileTarget.purposeBadge || '学内交流'}
                      </div>
                      <div className="text-[9.5px] text-[#71717A]">目的</div>
                    </div>
                  </div>
                </div>

                {/* Setlog Archival Info & Identity */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[15px] font-extrabold text-[#111111] tracking-tight">
                      {profileTarget.name}
                    </span>
                    <span className="text-[11px] font-semibold text-[#52525B]">
                      {profileTarget.faculty} {profileTarget.year}
                    </span>
                  </div>

                  {/* Metadata Cards */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="p-2.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                      <div className="text-[9px] font-bold text-[#71717A]">スタイル</div>
                      <div className="text-[11px] font-bold text-[#111111] truncate mt-0.5">
                        {profileTarget.lifeStyle || 'マイペース交流'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                      <div className="text-[9px] font-bold text-[#71717A]">所属大学</div>
                      <div className="text-[11px] font-bold text-[#111111] truncate mt-0.5">
                        {uni}
                      </div>
                    </div>
                  </div>

                  {/* 150-Char Bio with Read More */}
                  <div className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                    <div className="text-[9px] font-bold text-[#71717A] mb-1">自己紹介</div>
                    <ExpandableBioText
                      text={profileTarget.bio}
                      maxChars={150}
                      className="text-[11.5px] text-[#27272A] leading-[1.65] whitespace-pre-wrap"
                    />
                  </div>

                  {profileTarget.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {profileTarget.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#52525B]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {profileTarget.isMe ? (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTarget(null);
                        onOpenProfileSettings?.();
                      }}
                      className="py-2 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-[11.5px] font-bold text-[#111111]"
                    >
                      プロフィールを編集
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTarget(null);
                        setComposerOpen(true);
                      }}
                      className="py-2 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold"
                    >
                      ＋ 新規写真投稿
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const t = profileTarget;
                      setProfileTarget(null);
                      openTalkRequestModal(t.userId, t.name);
                    }}
                    className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <AppIcon name="mail" className="w-3.5 h-3.5" />
                    <span>目的タグ付きトークリクエストを送る</span>
                  </button>
                )}
              </div>

              {/* Grid / Saved Tabs */}
              <div className="grid grid-cols-2 border-b border-[#E4E4E7] text-center bg-[#FFFFFF]">
                <button
                  type="button"
                  onClick={() => setProfileTab('grid')}
                  className={`py-2.5 text-[11px] font-bold border-b-2 ${
                    profileTab === 'grid'
                      ? 'border-[#111111] text-[#111111]'
                      : 'border-transparent text-[#71717A]'
                  }`}
                >
                  投稿一覧
                </button>
                {profileTarget.isMe ? (
                  <button
                    type="button"
                    onClick={() => setProfileTab('saved')}
                    className={`py-2.5 text-[11px] font-bold border-b-2 inline-flex items-center justify-center gap-1 ${
                      profileTab === 'saved'
                        ? 'border-[#111111] text-[#111111]'
                        : 'border-transparent text-[#71717A]'
                    }`}
                  >
                    <AppIcon name="bookmark" className="w-3 h-3" />
                    <span>保存済み</span>
                  </button>
                ) : (
                  <div className="py-2.5 text-[11px] text-[#A1A1AA]">学内公開</div>
                )}
              </div>

              {/* KomaNavi Editorial 3x3 Photo Grid */}
              <div className="p-2.5">
                {profileGridPosts.length === 0 ? (
                  <div className="py-12 text-center text-[11.5px] text-[#71717A]">
                    まだ表示できる投稿がありません
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {profileGridPosts.map((gp) => {
                      const thumb = gp.photoUrls?.[0] ?? gp.photoUrl;
                      return (
                        <button
                          key={gp.id}
                          type="button"
                          onClick={() => setFocusedGridPost(gp)}
                          className="aspect-square rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] overflow-hidden relative"
                        >
                          {thumb ? (
                            <Image
                              src={thumb}
                              alt=""
                              fill
                              sizes="(min-width: 640px) 185px, 50vw"
                              className={`object-cover ${FILTER_CSS[gp.filterPreset ?? 'none']}`}
                            />
                          ) : (
                            <div className="w-full h-full p-2 flex flex-col items-center justify-center text-center bg-[#FAFAFA]">
                              <AppIcon name="camera" className="w-4 h-4 text-[#71717A] mb-1" />
                              <span className="text-[9px] font-bold text-[#27272A] line-clamp-3 leading-tight">
                                {gp.caption}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Grid Post Quick Viewer */}
      {focusedGridPost && (
        <ModalPortal>
          <div
            onClick={() => setFocusedGridPost(null)}
            className="absolute inset-0 z-[55] bg-[#111111]/55 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] bg-[#FFFFFF] rounded-3xl overflow-hidden border border-[#E4E4E7] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-[#111111]">{focusedGridPost.authorName}の投稿</span>
                <button
                  type="button"
                  onClick={() => setFocusedGridPost(null)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[12px] font-bold"
                >
                  ✕
                </button>
              </div>
              <KomaEditorialVisual
                post={focusedGridPost}
                slideIdx={0}
                onChangeSlide={() => undefined}
                onDoubleTapSave={() => toggleBookmark(focusedGridPost.id)}
              />
              <p className="text-[12px] text-[#27272A] leading-relaxed">{focusedGridPost.caption}</p>
              <div className="text-[10px] text-[#71717A]">{focusedGridPost.createdAt}</div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Purpose-Tagged 1-Shot Talk Request Modal */}
      {icebreakerTarget && (
        <ModalPortal>
          <div
            onClick={() => setIcebreakerTarget(null)}
            className="absolute inset-0 z-[60] bg-[#111111]/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl p-4 space-y-3 border border-[#E4E4E7]"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[14px] font-bold text-[#111111]">
                    {icebreakerTarget.authorName}さんへトークリクエスト
                  </h3>
                  <p className="text-[10px] text-[#71717A]">
                    承認まで1通のみ送信可能 · 本日残り {Math.max(0, MAX_DAILY_ICEBREAKERS - sentTodayCount)}/{MAX_DAILY_ICEBREAKERS}回
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIcebreakerTarget(null)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#111111] text-[12px] font-bold"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#111111]">目的タグを選択（必須）</span>
                  {!icePurpose && <span className="text-[10px] font-semibold text-[#71717A]">未選択</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ICEBREAKER_PURPOSE_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setIceError(null);
                        setIcePurpose(tag);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border inline-flex items-center gap-1 smooth-tap ${
                        icePurpose === tag
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      <AppIcon name={KOMA_PURPOSE_ICON_MAP[tag] ?? 'target'} className="w-3 h-3" />
                      <span>{tag}</span>
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={3}
                maxLength={180}
                value={iceMessage}
                onChange={(e) => {
                  setIceError(null);
                  setIceMessage(e.target.value);
                }}
                placeholder="例：投稿見ました！同じく憲法のレポート進めているので情報交換しませんか？"
                className="w-full bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] rounded-2xl p-3 text-[12px] outline-none resize-none"
              />

              {iceError && (
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-bold text-[#B91C1C]">
                  {iceError}
                </div>
              )}

              <button
                type="button"
                onClick={handleSendIcebreaker}
                className={`w-full py-2.5 rounded-2xl text-[12.5px] font-bold smooth-tap ${
                  icePurpose && iceMessage.trim().length >= 4
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                目的タグ付きで1通リクエストを送る
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Instagram-Style Dedicated Comment Sheet Modal */}
      {commentSheetPost && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div
              onClick={() => setCommentSheetPostId(null)}
              className="absolute inset-0 bg-[#111111]/45 anim-fade"
            />
            <div
              ref={commentSwipe.sheetRef}
              {...commentSwipe.sheetHandlers}
              className="relative w-full max-w-[430px] h-[74dvh] sm:h-[620px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up shadow-2xl"
            >
              <div
                {...commentSwipe.handleHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab bg-[#FFFFFF]"
              >
                <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-2.5" />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-7" />
                  <h3 className="text-[14px] font-bold text-[#111111]">
                    コメント {commentSheetPost.comments.length > 0 ? `(${commentSheetPost.comments.length})` : ''}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setCommentSheetPostId(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] text-[12px] font-bold flex items-center justify-center smooth-tap"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Post Mini Context Header */}
              <div className="px-4 py-2.5 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center gap-2.5 shrink-0">
                <UserAvatar
                  doodleIdx={commentSheetPost.authorDoodleIdx}
                  customPhotoUrl={commentSheetPost.authorAvatarUrl}
                  sizeClass="w-8 h-8 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold text-[#111111] truncate">
                    {commentSheetPost.authorName}
                    <span className="font-normal text-[#71717A] ml-1.5">{commentSheetPost.createdAt}</span>
                  </div>
                  <p className="text-[11px] text-[#52525B] truncate">{commentSheetPost.caption}</p>
                </div>
              </div>

              {/* Scrollable Comment Stream */}
              <div
                ref={commentSwipe.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3 space-y-3 bg-[#FFFFFF]"
              >
                {commentSheetPost.comments.length === 0 ? (
                  <div className="py-16 text-center space-y-1.5">
                    <div className="text-[13px] font-bold text-[#111111]">まだコメントはありません</div>
                    <p className="text-[11px] text-[#71717A]">この投稿に最初のコメントを残してみましょう。</p>
                  </div>
                ) : (
                  commentSheetPost.comments.map((c) => (
                    <div key={c.id} className="flex items-start gap-2.5">
                      <UserAvatar doodleIdx={commentSheetPost.authorDoodleIdx} sizeClass="w-7 h-7 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11.5px] font-bold text-[#111111] truncate">{c.authorName}</span>
                          <span className="text-[9.5px] text-[#71717A] shrink-0">{c.authorMeta}</span>
                          <span className="text-[9.5px] text-[#A1A1AA] ml-auto shrink-0">{c.time}</span>
                        </div>
                        <p className="text-[12px] text-[#27272A] leading-relaxed break-words mt-0.5">{c.text}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Instagram-style Bottom Comment Composer */}
              <div className="px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-3 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-2 shrink-0">
                <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
                <div className="flex-1 flex items-center gap-1.5 bg-[#F4F4F5] border border-[#E4E4E7] focus-within:bg-[#FFFFFF] focus-within:border-[#111111] rounded-full px-3 py-1.5">
                  <input
                    type="text"
                    maxLength={140}
                    autoFocus
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && commentDraft.trim()) {
                        e.preventDefault();
                        handleAddComment(commentSheetPost.id);
                      }
                    }}
                    placeholder={`${commentSheetPost.authorName}さんへコメントを追加...`}
                    className="flex-1 min-w-0 bg-transparent text-[12px] text-[#111111] placeholder:text-[#71717A] outline-none"
                  />
                  <button
                    type="button"
                    disabled={!commentDraft.trim()}
                    onClick={() => handleAddComment(commentSheetPost.id)}
                    className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 disabled:opacity-35 smooth-tap"
                  >
                    投稿
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.onConfirm}
        />
      )}
    </div>
  );
}
