import type React from 'react';
import type { InlineBodyComposerHandle } from '@/components/InlineBodyComposer';
import type { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { applyInlineImageInsertionToBody } from '@/lib/inlineBodyImages';
import {
  resolveCurrentFreePeriodSlot,
  saveCampusFeedPosts,
  validateCampusFeedPostDraft,
  type CampusFeedCategory,
  type CampusFeedPost,
  type PhotoFilterPreset,
} from '@/lib/campusFeed';
import { campusFeedError } from '@/lib/campusFeedService';
import { computeBoardReplyDelayMs, generateQaFeedComment } from '@/lib/qaLiveSimulation';
import type { UniversityName } from '@/types/komanavi';

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;
type SharedGroupDraft = { id: string; title: string; category: string } | null;

interface CampusFeedComposerHandlersProps {
  createLiveCampusFeedPost: typeof import('@/lib/campusFeedService').createLiveCampusFeedPost;
  uploadCampusFeedImage: typeof import('@/lib/campusFeedService').uploadCampusFeedImage;
  newPhotos: string[];
  setComposerError: Setter<string | null>;
  feedInlineComposerRef: React.RefObject<InlineBodyComposerHandle | null>;
  openImagePreview: ReturnType<typeof useImageUploadPreview>['openImagePreview'];
  setPhotosUploading: Setter<boolean>;
  userId: string;
  isRemoteFeed: boolean;
  newPhotosRef: React.RefObject<string[]>;
  setNewPhotos: Setter<string[]>;
  setNewCaption: Setter<string>;
  onToast?: (msg: string) => void;
  publishingRef: React.RefObject<boolean>;
  newTagsText: string;
  newCaption: string;
  newCategory: CampusFeedCategory;
  sharedGroupDraft: SharedGroupDraft;
  currentFreePeriod: ReturnType<typeof resolveCurrentFreePeriodSlot>;
  shareFreePeriod: boolean;
  newSpot: string;
  newFilter: PhotoFilterPreset;
  uni: UniversityName;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  myLifeStyle: string;
  setPosts: Setter<CampusFeedPost[]>;
  setComposerOpen: Setter<boolean>;
  setComposeTool: Setter<'spot' | 'tags' | 'group' | null>;
  setNewSpot: Setter<string>;
  setNewTagsText: Setter<string>;
  setSharedGroupDraft: Setter<SharedGroupDraft>;
  setShareFreePeriod: Setter<boolean>;
  setNewFilter: Setter<PhotoFilterPreset>;
  setPublishing: Setter<boolean>;
  persistPosts: (next: CampusFeedPost[]) => void;
  posts: CampusFeedPost[];
  preserveQaDemoFeed: boolean;
}

export function createCampusFeedComposerHandlers({
  createLiveCampusFeedPost,
  uploadCampusFeedImage,
  newPhotos,
  setComposerError,
  feedInlineComposerRef,
  openImagePreview,
  setPhotosUploading,
  userId,
  isRemoteFeed,
  newPhotosRef,
  setNewPhotos,
  setNewCaption,
  onToast,
  publishingRef,
  newTagsText,
  newCaption,
  newCategory,
  sharedGroupDraft,
  currentFreePeriod,
  shareFreePeriod,
  newSpot,
  newFilter,
  uni,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx,
  myAvatarUrl,
  myLifeStyle,
  setPosts,
  setComposerOpen,
  setComposeTool,
  setNewSpot,
  setNewTagsText,
  setSharedGroupDraft,
  setShareFreePeriod,
  setNewFilter,
  setPublishing,
  persistPosts,
  posts,
  preserveQaDemoFeed,
}: CampusFeedComposerHandlersProps) {
  const handleComposerPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 4 - newPhotos.length));
    e.target.value = '';
    if (files.length === 0) return;
    setComposerError(null);
    const cursorSnapshot = feedInlineComposerRef.current?.getCursorSnapshot() ?? null;
    void openImagePreview(
      files,
      async (editedFiles) => {
        setPhotosUploading(true);
        setComposerError(null);
        try {
          const results = await Promise.all(
            editedFiles.map((file) =>
              uploadCampusFeedImage(file, userId, isRemoteFeed, {
                label: '写真',
                pathPrefix: 'feed_photo',
              })
            )
          );
          const loaded: string[] = [];
          let firstError: string | null = null;
          for (const res of results) {
            if (res.ok) loaded.push(res.url);
            else if (!firstError) firstError = res.error;
          }
          if (loaded.length > 0) {
            const prevPhotos = newPhotosRef.current;
            const nextPhotos = [...prevPhotos, ...loaded].slice(0, 4);
            const insertedKeys = nextPhotos.slice(prevPhotos.length);
            setNewPhotos(nextPhotos);
            if (insertedKeys.length > 0) {
              setNewCaption((prevCaption) =>
                applyInlineImageInsertionToBody({
                  currentBody: prevCaption,
                  prevKeys: prevPhotos,
                  nextKeys: nextPhotos,
                  insertedKeys,
                  cursorSnapshot,
                })
              );
            }
          }
          if (firstError) {
            setComposerError(firstError);
            onToast?.(firstError);
          }
        } finally {
          setPhotosUploading(false);
        }
      },
      {
        title: '写真の調整',
        defaultAspect: 'original',
        defaultMaxSide: 1600,
      }
    );
  };

  const handlePublishPost = async () => {
    if (publishingRef.current) return;
    const parsedTags = newTagsText
      .split(/[,、\s#]+/)
      .map((t) => t.trim())
      .filter((t, i, values) => t.length >= 2 && values.indexOf(t) === i)
      .slice(0, 6);

    const captionText = newCaption.trim();
    const check = validateCampusFeedPostDraft({
      caption: captionText,
      hasPhoto: newPhotos.length > 0,
      category: newCategory,
      tags: parsedTags,
      maxLength: 140,
    });
    if (!check.ok) {
      setComposerError(check.error);
      return;
    }

    const linkedRoom = sharedGroupDraft;
    const activeFreePeriodLabel = currentFreePeriod && shareFreePeriod ? currentFreePeriod.label : undefined;

    const resolvedScene: CampusFeedPost['photoScene'] = 'sunset_walk';

    const resolvedTags = Array.from(new Set(parsedTags));

    if (isRemoteFeed) {
      const draftCaption = newCaption;
      const draftSpot = newSpot;
      const draftTagsText = newTagsText;
      const draftPhotos = [...newPhotos];
      const draftFilter = newFilter;
      const draftShareFreePeriod = shareFreePeriod;
      const tempPostId = `feed_temp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const optimisticPost: CampusFeedPost = {
        id: tempPostId,
        universityName: uni,
        authorId: userId,
        authorName: myName.trim() || 'あなた',
        authorFaculty: myFaculty || '在学生',
        authorYear: myYear || '',
        authorDoodleIdx: myDoodleIdx,
        authorAvatarUrl: myAvatarUrl ?? undefined,
        authorBio: '',
        authorLifeStyle: myLifeStyle,
        authorTemp: 36.8,
        category: newCategory,
        caption: captionText,
        photoUrl: draftPhotos[0],
        photoUrls: draftPhotos.length > 0 ? draftPhotos : undefined,
        filterPreset: draftFilter,
        photoScene: resolvedScene,
        spotLabel: draftSpot.trim() || undefined,
        ...(activeFreePeriodLabel ? { freePeriodLabel: activeFreePeriodLabel } : {}),
        linkedGroupId: linkedRoom?.id,
        linkedGroupTitle: linkedRoom?.title,
        tags: resolvedTags,
        createdAt: 'たった今',
        createdAtIso: new Date().toISOString(),
        comments: [],
      };
      setPosts((prev) => [optimisticPost, ...prev]);
      setComposerOpen(false); setComposeTool(null);
      setNewCaption('');
      setNewSpot('');
      setNewTagsText('');
      setSharedGroupDraft(null);
      setShareFreePeriod(true);
      setNewPhotos([]);
      setNewFilter('none');
      setComposerError(null);
      publishingRef.current = true;
      setPublishing(true);
      void createLiveCampusFeedPost(uni, {
        category: newCategory,
        caption: captionText,
        photoUrls: draftPhotos,
        filterPreset: draftFilter,
        photoScene: resolvedScene,
        spotLabel: draftSpot.trim() || undefined,
        ...(activeFreePeriodLabel ? { freePeriodLabel: activeFreePeriodLabel } : {}),
        linkedGroupId: linkedRoom?.id,
        tags: resolvedTags,
      })
        .then((created) => {
          setPosts((prev) => {
            const withoutTempOrDup = prev.filter((p) => p.id !== tempPostId && p.id !== created.id);
            return [created, ...withoutTempOrDup];
          });
        })
        .catch((error) => {
          setPosts((prev) => prev.filter((p) => p.id !== tempPostId));
          setNewCaption(draftCaption);
          setNewSpot(draftSpot);
          setNewTagsText(draftTagsText);
          setSharedGroupDraft(linkedRoom);
          setShareFreePeriod(draftShareFreePeriod);
          setNewPhotos(draftPhotos);
          setNewFilter(draftFilter);
          setComposerError(campusFeedError(error));
          onToast?.(campusFeedError(error));
        })
        .finally(() => {
          publishingRef.current = false;
          setPublishing(false);
        });
      return;
    }

    const created: CampusFeedPost = {
      id: `feed_${Date.now()}`,
      universityName: uni,
      authorId: userId,
      authorName: myName.trim() || 'あなた',
      authorFaculty: myFaculty || '在学生',
      authorYear: myYear || '',
      authorDoodleIdx: myDoodleIdx,
      authorAvatarUrl: myAvatarUrl ?? undefined,
      authorBio: '',
      authorLifeStyle: myLifeStyle,
      authorTemp: 36.8,
      category: newCategory,
      caption: captionText,
      photoUrl: newPhotos[0],
      photoUrls: newPhotos.length > 0 ? newPhotos : undefined,
      filterPreset: newFilter,
      photoScene: resolvedScene,
      spotLabel: newSpot.trim() || undefined,
      ...(activeFreePeriodLabel ? { freePeriodLabel: activeFreePeriodLabel } : {}),
      linkedGroupId: linkedRoom?.id,
      linkedGroupTitle: linkedRoom?.title,
      tags: resolvedTags,
      createdAt: 'たった今',
      createdAtIso: new Date().toISOString(),
      comments: [],
    };

    persistPosts([created, ...posts]);
    setComposerOpen(false); setComposeTool(null);
    setNewCaption('');
    setNewSpot('');
    setNewTagsText('');
    setSharedGroupDraft(null);
    setShareFreePeriod(true);
    setNewPhotos([]);
    setNewFilter('none');
    setComposerError(null);

    if (preserveQaDemoFeed) {
      window.setTimeout(() => {
        const sim = generateQaFeedComment(created.caption, true, created.authorName, created.comments);
        setPosts((prev) => {
          const updated = prev.map((p) =>
            p.id === created.id
              ? {
                  ...p,
                  comments: [
                    ...p.comments,
                    {
                      id: `fc_qa_${Date.now()}`,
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
      }, computeBoardReplyDelayMs());
    }
  };

  return { handleComposerPhotos, handlePublishPost };
}
