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

export interface FeedComposerPhotoMeta {
  sizeBytes?: number;
  file?: File;
  status?: 'uploading' | 'ready' | 'error';
  progress?: number;
  error?: string;
  localPreviewUrl?: string;
}

const FEED_PENDING_KEY_PREFIX = 'feed_pending_';

function revokePreviewUrlSafe(url?: string) {
  if (!url || !url.startsWith('blob:')) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke errors
  }
}

interface CampusFeedComposerHandlersProps {
  createLiveCampusFeedPost: typeof import('@/lib/campusFeedService').createLiveCampusFeedPost;
  uploadCampusFeedImage: typeof import('@/lib/campusFeedService').uploadCampusFeedImage;
  newPhotos: string[];
  newPhotoMetaMap?: Record<string, FeedComposerPhotoMeta>;
  newPhotoMetaMapRef?: React.RefObject<Record<string, FeedComposerPhotoMeta>>;
  setNewPhotoMetaMap?: Setter<Record<string, FeedComposerPhotoMeta>>;
  setComposerError: Setter<string | null>;
  feedInlineComposerRef: React.RefObject<InlineBodyComposerHandle | null>;
  openImagePreview: ReturnType<typeof useImageUploadPreview>['openImagePreview'];
  setPhotosUploading: Setter<boolean>;
  activeFeedUploadsRef?: React.RefObject<number>;
  userId: string;
  isRemoteFeed: boolean;
  newPhotosRef: React.RefObject<string[]>;
  setNewPhotos: Setter<string[]>;
  setNewCaption: Setter<string>;
  onToast?: (msg: string) => void;
  publishingRef: React.RefObject<boolean>;
  newTagsText: string;
  newTitle?: string;
  setNewTitle?: Setter<string>;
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
  newPhotoMetaMap,
  newPhotoMetaMapRef,
  setNewPhotoMetaMap,
  setComposerError,
  feedInlineComposerRef,
  openImagePreview,
  setPhotosUploading,
  activeFeedUploadsRef,
  userId,
  isRemoteFeed,
  newPhotosRef,
  setNewPhotos,
  setNewCaption,
  onToast,
  publishingRef,
  newTagsText,
  newTitle = '',
  setNewTitle,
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
  const getMetaMap = (): Record<string, FeedComposerPhotoMeta> =>
    newPhotoMetaMapRef?.current ?? newPhotoMetaMap ?? {};

  const bumpActiveUploads = (delta: number) => {
    if (activeFeedUploadsRef) {
      const next = Math.max(0, activeFeedUploadsRef.current + delta);
      activeFeedUploadsRef.current = next;
      setPhotosUploading(next > 0);
      return;
    }
    setPhotosUploading(delta > 0);
  };

  const runSingleFeedPhotoUpload = async (slotKey: string, file: File): Promise<void> => {
    let lastReportedPct = 10;
    const handleProgress = (pct: number) => {
      const clamped = Math.max(10, Math.min(100, Math.round(pct)));
      if (clamped < 100 && clamped - lastReportedPct < 2) return;
      lastReportedPct = clamped;
      setNewPhotoMetaMap?.((prev) => {
        const current = prev[slotKey];
        if (!current || current.status !== 'uploading') return prev;
        return {
          ...prev,
          [slotKey]: { ...current, progress: clamped },
        };
      });
    };

    bumpActiveUploads(1);
    setNewPhotoMetaMap?.((prev) => {
      const existing = prev[slotKey];
      return {
        ...prev,
        [slotKey]: {
          ...existing,
          sizeBytes: file.size,
          file,
          status: 'uploading',
          progress: 10,
          error: undefined,
        },
      };
    });

    const trickleTimer =
      typeof window !== 'undefined'
        ? window.setInterval(() => {
            if (lastReportedPct >= 88) return;
            const step = lastReportedPct < 45 ? 6 : lastReportedPct < 72 ? 4 : 2;
            handleProgress(Math.min(88, lastReportedPct + step));
          }, 200)
        : null;

    try {
      const res = await uploadCampusFeedImage(file, userId, isRemoteFeed, {
        label: '写真',
        pathPrefix: 'feed_photo',
        onProgress: handleProgress,
      });

      const currentPhotos = newPhotosRef.current;
      const slotIndex = currentPhotos.indexOf(slotKey);
      if (slotIndex < 0) {
        revokePreviewUrlSafe(getMetaMap()[slotKey]?.localPreviewUrl);
        return;
      }

      if (res.ok) {
        const oldPreview = getMetaMap()[slotKey]?.localPreviewUrl;
        const nextPhotos = currentPhotos.map((key, idx) => (idx === slotIndex ? res.url : key));
        newPhotosRef.current = nextPhotos;
        setNewPhotos(nextPhotos);
        setNewPhotoMetaMap?.((prev) => {
          const next = { ...prev };
          const prevPreview = next[slotKey]?.localPreviewUrl ?? oldPreview;
          if (slotKey !== res.url) {
            delete next[slotKey];
          }
          next[res.url] = {
            sizeBytes: file.size,
            file,
            status: 'ready',
            progress: 100,
          };
          if (prevPreview && prevPreview !== res.url) {
            revokePreviewUrlSafe(prevPreview);
          }
          return next;
        });
        return;
      }

      setNewPhotoMetaMap?.((prev) => ({
        ...prev,
        [slotKey]: {
          ...prev[slotKey],
          sizeBytes: file.size,
          file,
          status: 'error',
          progress: 0,
          error: res.error,
        },
      }));
      setComposerError(res.error);
      onToast?.(res.error);
    } catch {
      const fallbackError = '写真のアップロードに失敗しました。通信環境を確認して再試行してください。';
      setNewPhotoMetaMap?.((prev) => ({
        ...prev,
        [slotKey]: {
          ...prev[slotKey],
          sizeBytes: file.size,
          file,
          status: 'error',
          progress: 0,
          error: fallbackError,
        },
      }));
      setComposerError(fallbackError);
      onToast?.(fallbackError);
    } finally {
      if (trickleTimer !== null) {
        window.clearInterval(trickleTimer);
      }
      bumpActiveUploads(-1);
    }
  };

  const handleComposerPhotoFiles = (rawFiles: File[]) => {
    const remainingSlots = Math.max(0, 4 - newPhotosRef.current.length);
    const files = rawFiles.filter((f) => f.size > 0).slice(0, remainingSlots);
    if (files.length === 0) return;
    setComposerError(null);
    const cursorSnapshot = feedInlineComposerRef.current?.getCursorSnapshot() ?? null;
    void openImagePreview(
      files,
      async (editedFiles) => {
        const currentPhotos = newPhotosRef.current;
        const allowedFiles = editedFiles.slice(0, Math.max(0, 4 - currentPhotos.length));
        if (allowedFiles.length === 0) return;

        setComposerError(null);
        const queued = allowedFiles.map((file, idx) => {
          const slotKey = `${FEED_PENDING_KEY_PREFIX}${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
          const localPreviewUrl =
            typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
              ? URL.createObjectURL(file)
              : '';
          return { slotKey, file, localPreviewUrl };
        });

        const insertedKeys = queued.map((q) => q.slotKey);
        const nextPhotos = [...currentPhotos, ...insertedKeys].slice(0, 4);
        newPhotosRef.current = nextPhotos;
        setNewPhotos(nextPhotos);
        setNewPhotoMetaMap?.((prev) => {
          const next = { ...prev };
          for (const q of queued) {
            next[q.slotKey] = {
              sizeBytes: q.file.size,
              file: q.file,
              status: 'uploading',
              progress: 10,
              localPreviewUrl: q.localPreviewUrl || undefined,
            };
          }
          return next;
        });
        setNewCaption((prevCaption) =>
          applyInlineImageInsertionToBody({
            currentBody: prevCaption,
            prevKeys: currentPhotos,
            nextKeys: nextPhotos,
            insertedKeys,
            cursorSnapshot,
          })
        );

        await Promise.all(queued.map((q) => runSingleFeedPhotoUpload(q.slotKey, q.file)));
      },
      {
        title: '写真の調整',
        defaultAspect: 'original',
        defaultMaxSide: 1600,
      }
    );
  };

  const handleComposerPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    handleComposerPhotoFiles(files);
  };

  const handleRetryComposerPhoto = (targetKey: string) => {
    const meta = getMetaMap()[targetKey];
    if (!meta?.file || meta.status === 'uploading') return;
    setComposerError(null);
    void runSingleFeedPhotoUpload(targetKey, meta.file);
  };

  const handleRetryAllFailedFeedPhotos = () => {
    const metaMap = getMetaMap();
    const failed = newPhotosRef.current.filter((key) => metaMap[key]?.status === 'error' && metaMap[key]?.file);
    if (failed.length === 0) return;
    setComposerError(null);
    void Promise.all(
      failed.map((key) => {
        const f = metaMap[key]?.file;
        return f ? runSingleFeedPhotoUpload(key, f) : Promise.resolve();
      })
    );
  };

  const handlePublishPost = async () => {
    if (publishingRef.current) return;
    const metaMap = getMetaMap();
    if (newPhotos.some((key) => metaMap[key]?.status === 'uploading' || key.startsWith(FEED_PENDING_KEY_PREFIX) && metaMap[key]?.status !== 'error')) {
      const msg = '写真のアップロードが終わるまでお待ちください';
      setComposerError(msg);
      onToast?.(msg);
      return;
    }
    if (newPhotos.some((key) => metaMap[key]?.status === 'error' || key.startsWith(FEED_PENDING_KEY_PREFIX))) {
      const msg = '読み込めなかった写真を再試行するか削除してください';
      setComposerError(msg);
      onToast?.(msg);
      return;
    }
    const parsedTags = newTagsText
      .split(/[,、\s#]+/)
      .map((t) => t.trim())
      .filter((t, i, values) => t.length >= 2 && values.indexOf(t) === i)
      .slice(0, 6);

    const trimmedTitle = newTitle.trim();
    const trimmedBody = newCaption.trim();
    const captionText = trimmedTitle
      ? trimmedBody
        ? `${trimmedTitle}\n\n${trimmedBody}`
        : trimmedTitle
      : trimmedBody;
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
    const activeFreePeriodLabel: string | undefined = undefined;
    void currentFreePeriod;
    void shareFreePeriod;

    const resolvedScene: CampusFeedPost['photoScene'] = 'sunset_walk';

    const resolvedTags = Array.from(new Set(parsedTags));

    if (isRemoteFeed) {
      const draftTitle = newTitle;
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
      setNewTitle?.('');
      setNewCaption('');
      setNewSpot('');
      setNewTagsText('');
      setSharedGroupDraft(null);
      setShareFreePeriod(true);
      setNewPhotos([]);
      setNewPhotoMetaMap?.({});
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
          onToast?.('投稿しました');
        })
        .catch((error) => {
          setPosts((prev) => prev.filter((p) => p.id !== tempPostId));
          setNewTitle?.(draftTitle);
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
    setNewTitle?.('');
    setNewCaption('');
    setNewSpot('');
    setNewTagsText('');
    setSharedGroupDraft(null);
    setShareFreePeriod(true);
    setNewPhotos([]);
    setNewPhotoMetaMap?.({});
    setNewFilter('none');
    setComposerError(null);
    onToast?.('投稿しました');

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

  const handleReeditComposerPhoto = (targetUrl: string) => {
    const meta = getMetaMap()[targetUrl];
    if (!meta?.file || meta.status === 'uploading') return;
    setComposerError(null);
    void openImagePreview(
      [meta.file],
      async (editedFiles) => {
        const nextFile = editedFiles[0];
        if (!nextFile) return;
        const localPreviewUrl =
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(nextFile)
            : '';
        setNewPhotoMetaMap?.((prev) => ({
          ...prev,
          [targetUrl]: {
            ...prev[targetUrl],
            file: nextFile,
            sizeBytes: nextFile.size,
            status: 'uploading',
            progress: 10,
            error: undefined,
            localPreviewUrl: localPreviewUrl || prev[targetUrl]?.localPreviewUrl,
          },
        }));
        await runSingleFeedPhotoUpload(targetUrl, nextFile);
      },
      {
        title: '写真の調整',
        defaultAspect: 'original',
        defaultMaxSide: 1600,
      }
    );
  };

  return {
    handleComposerPhotos,
    handleComposerPhotoFiles,
    handleReeditComposerPhoto,
    handleRetryComposerPhoto,
    handleRetryAllFailedFeedPhotos,
    handlePublishPost,
  };
}
