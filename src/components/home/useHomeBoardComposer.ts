'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FLEA_MEETUP_SPOTS, OFFICIAL_BOARDS } from '@/data/constants';
import { getUniversityMeta } from '@/data/universities';
import { GUEST_BOARD_MAX_IMAGES } from '@/lib/guestBoardService';
import { useDraftText } from '@/hooks/useDraftText';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { readCachedJson, removeCachedStorageKey } from '@/lib/localJsonCache';
import {
  deleteSavedBoardDraft,
  listSavedBoardDrafts,
  saveBoardDraft,
  type SavedBoardDraft,
} from '@/lib/boardDraftStore';
import { applyInlineImageInsertionToBody, remapInlineBodyMarkers, stripInlineImageMarkers } from '@/lib/inlineBodyImages';
import {
  BOARD_MAX_EMBED_LINKS,
  BOARD_MAX_IMAGES,
  extractExternalMediaUrls,
  extractFirstExternalMediaUrl,
  resolveBoardPostEmbedUrls,
  sanitizeExternalMediaUrl,
  validateBoardImageFiles,
} from '@/lib/boardMedia';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import {
  confirmUploadedMediaAsset,
  markUploadedMediaAssetDeleted,
  moderatePublicImageUpload,
  NSFW_BLOCKED_MESSAGE_JA,
  uploadGuestBoardImage,
  uploadImageHybrid,
} from '@/lib/media/mediaUploadClient';
import type { BoardPostImage } from '@/types/komanavi';
import { sanitizeCourseTagLabel } from '@/lib/boardPostMeta';
import { canPostFleaMarket } from '@/lib/freshmanAdmission';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  normalizeFleaPrice,
  resolveDefaultMapCenterFromCampuses,
  type FleaSpotCoords,
} from '@/lib/fleaMeetupSpot';
import type { InlineBodyComposerHandle } from '@/components/InlineBodyComposer';
import type { HomeBoardChapterProps } from '../HomeBoardChapter';

export function useHomeBoardComposer(props: HomeBoardChapterProps, boardDraftScope: string) {
  const [showCompose, setShowCompose] = useState(false);
  const [composeBoard, setComposeBoard] = useState<string>(OFFICIAL_BOARDS[0]);
  const [composeAnon, setComposeAnon] = useState(true);
  const [composeCourseTag, setComposeCourseTag] = useState<string>('');
  const [composeFleaSpot, setComposeFleaSpot] = useState<string>(FLEA_MEETUP_SPOTS[0]);
  const [composeFleaCoords, setComposeFleaCoords] = useState<FleaSpotCoords | null>(null);
  const [composeFleaPriceInput, setComposeFleaPriceInput] = useState<string>('');
  const [fleaPickerOpen, setFleaPickerOpen] = useState(false);
  const [viewingFleaSpot, setViewingFleaSpot] = useState<{ label: string; coords: FleaSpotCoords | null } | null>(null);
  const fleaPresetDrag = useHorizontalDragScroll();
  const propMapLat = props.mapCenter?.[0];
  const propMapLng = props.mapCenter?.[1];
  const defaultMapCenter = useMemo<[number, number]>(
    () =>
      resolveDefaultMapCenterFromCampuses(
        getUniversityMeta(props.uni).campuses,
        props.assignedCampus,
        typeof propMapLat === 'number' && typeof propMapLng === 'number'
          ? [propMapLat, propMapLng]
          : undefined
      ),
    [props.uni, props.assignedCampus, propMapLat, propMapLng]
  );
  const draftKey = boardDraftScope + '.' + composeBoard;
  const [composeTitle, setComposeTitle] = useDraftText(draftKey + '.title');
  const [composeBody, setComposeBody] = useDraftText(draftKey + '.body');
  const [composeHdMode, setComposeHdMode] = useState(false);
  const myCourseTagOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of props.myCourses ?? []) {
      const label = sanitizeCourseTagLabel(c.name);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      list.push(label);
    }
    return list;
  }, [props.myCourses]);
  const [composeEmbedUrl, setComposeEmbedUrl] = useDraftText(draftKey + '.link');
  const [composeBodyIncludeTrailing, setComposeBodyIncludeTrailing] = useState(false);
  const [committedDedicatedUrl, setCommittedDedicatedUrl] = useState('');
  const bodyPastePendingRef = useRef(false);
  const dedicatedPastePendingRef = useRef(false);
  const autoSyncedBodyUrlRef = useRef<string | null>(null);
  const suppressedBodyUrlRef = useRef<string | null>(null);
  const [composeMediaNotice, setComposeMediaNotice] = useState<string | null>(null);

  const detectedBodyUrls = useMemo(
    () =>
      extractExternalMediaUrls(composeBody, {
        onlyCompleted: !composeBodyIncludeTrailing,
        maxCount: BOARD_MAX_EMBED_LINKS,
      }),
    [composeBody, composeBodyIncludeTrailing]
  );
  const primaryBodyUrl = detectedBodyUrls[0] ?? null;

  useEffect(() => {
    if (!showCompose) return;
    setCommittedDedicatedUrl(sanitizeExternalMediaUrl(composeEmbedUrl) ?? '');
    if (composeBody.trim()) {
      setComposeBodyIncludeTrailing(true);
    }
    // Sync initial draft state once when composer opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCompose]);

  useEffect(() => {
    if (primaryBodyUrl && suppressedBodyUrlRef.current && suppressedBodyUrlRef.current !== primaryBodyUrl) {
      suppressedBodyUrlRef.current = null;
    }
    if (!primaryBodyUrl) {
      suppressedBodyUrlRef.current = null;
    }
    const currentEmbed = composeEmbedUrl.trim();
    const wasAutoSynced =
      Boolean(autoSyncedBodyUrlRef.current) && currentEmbed === autoSyncedBodyUrlRef.current;

    if (!currentEmbed || wasAutoSynced) {
      if (primaryBodyUrl && primaryBodyUrl !== suppressedBodyUrlRef.current) {
        if (currentEmbed !== primaryBodyUrl) {
          setComposeEmbedUrl(primaryBodyUrl);
          setCommittedDedicatedUrl(primaryBodyUrl);
        }
        autoSyncedBodyUrlRef.current = primaryBodyUrl;
      } else if (wasAutoSynced) {
        setComposeEmbedUrl('');
        setCommittedDedicatedUrl('');
        autoSyncedBodyUrlRef.current = null;
      }
    }
  }, [primaryBodyUrl, composeEmbedUrl, setComposeEmbedUrl]);

  useEffect(() => {
    const trimmed = composeEmbedUrl.trim();
    if (!trimmed) {
      setCommittedDedicatedUrl('');
      return;
    }
    const sanitized = sanitizeExternalMediaUrl(trimmed);
    if (!sanitized) {
      setCommittedDedicatedUrl('');
      return;
    }
    if (sanitized === committedDedicatedUrl) return;
    const timer = window.setTimeout(() => {
      setCommittedDedicatedUrl(sanitized);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [composeEmbedUrl, committedDedicatedUrl]);

  const composePreviewUrls = useMemo(() => {
    const bodyList = detectedBodyUrls.filter((u) => u !== suppressedBodyUrlRef.current);
    return resolveBoardPostEmbedUrls(
      committedDedicatedUrl || null,
      bodyList.join(' '),
      BOARD_MAX_EMBED_LINKS
    );
  }, [committedDedicatedUrl, detectedBodyUrls]);
  const [composeSubmitting, setComposeSubmitting] = useState(false);
  const [composeImages, setComposeImages] = useState<
    Array<{
      localId: string;
      file: File;
      previewUrl: string;
      mode: MediaQualityMode;
      status: 'uploading' | 'ready' | 'error';
      progress?: number;
      uploadedBytes?: number;
      error?: string;
      result?: BoardPostImage;
    }>
  >([]);
  const composeImagesRef = useRef(composeImages);
  composeImagesRef.current = composeImages;
  const composeImageInputRef = useRef<HTMLInputElement | null>(null);
  const composeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const composeEmbedInputRef = useRef<HTMLInputElement | null>(null);
  const boardInlineComposerRef = useRef<InlineBodyComposerHandle | null>(null);
  const fleaInlineComposerRef = useRef<InlineBodyComposerHandle | null>(null);
  const pendingInlineInsertTargetRef = useRef<'board' | 'flea' | null>(null);
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => {
    setComposeMediaNotice(msg);
    props.onToast(msg);
  });
  const [composeLinkOpen, setComposeLinkOpen] = useState(false);
  const [savedDrafts, setSavedDrafts] = useState<SavedBoardDraft[]>(() =>
    listSavedBoardDrafts(boardDraftScope)
  );
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [lightboxState, setLightboxState] = useState<{ images: BoardPostImage[]; index: number } | null>(null);

  useEffect(() => {
    if (!showCompose) return;
    setSavedDrafts(listSavedBoardDrafts(boardDraftScope));
  }, [showCompose, boardDraftScope]);

  const handleSaveNamedDraft = (): boolean => {
    const { saved, drafts } = saveBoardDraft({
      scope: boardDraftScope,
      draftId: activeDraftId,
      board: composeBoard,
      title: composeTitle,
      body: stripInlineImageMarkers(composeBody),
      courseTag: composeCourseTag,
      embedUrl: composeEmbedUrl,
      anon: composeAnon,
    });
    setSavedDrafts(drafts);
    if (!saved) {
      props.onToast('保存する内容を入力してください');
      return false;
    }
    setActiveDraftId(saved.id);
    if (composeImagesRef.current.length > 0) {
      props.onToast('下書きを保存しました（写真は再選択が必要です）');
    } else {
      props.onToast('下書きを保存しました');
    }
    return true;
  };

  const handleLoadNamedDraft = (draft: SavedBoardDraft) => {
    const cleanBody = stripInlineImageMarkers(draft.body);
    if (draft.board !== composeBoard) {
      // Pre-populate the target board's useDraftText storage keys before switching composeBoard,
      // so useDraftText hydrates the loaded draft instead of overwriting it or corrupting the old board.
      const targetDraftKey = boardDraftScope + '.' + draft.board;
      try {
        if (typeof window !== 'undefined') {
          if (draft.title) window.localStorage.setItem(targetDraftKey + '.title', draft.title);
          else window.localStorage.removeItem(targetDraftKey + '.title');
          if (cleanBody) window.localStorage.setItem(targetDraftKey + '.body', cleanBody);
          else window.localStorage.removeItem(targetDraftKey + '.body');
          if (draft.embedUrl) window.localStorage.setItem(targetDraftKey + '.link', draft.embedUrl);
          else window.localStorage.removeItem(targetDraftKey + '.link');
        }
      } catch {
        // Ignore restricted storage environments
      }
      setComposeBoard(draft.board);
    } else {
      setComposeTitle(draft.title);
      setComposeBody(cleanBody);
      setComposeEmbedUrl(draft.embedUrl);
    }
    setComposeCourseTag(draft.courseTag);
    setCommittedDedicatedUrl(sanitizeExternalMediaUrl(draft.embedUrl) ?? '');
    setComposeLinkOpen(Boolean(draft.embedUrl && draft.embedUrl.trim().length > 0));
    if (!props.isGuest) setComposeAnon(draft.anon);
    setActiveDraftId(draft.id);
    props.onToast('下書きを読み込みました');
  };

  const handleDeleteNamedDraft = (draftId: string) => {
    const next = deleteSavedBoardDraft(boardDraftScope, draftId);
    setSavedDrafts(next);
    if (activeDraftId === draftId) setActiveDraftId(null);
  };

  const effectiveMaxBoardImages = props.isGuest ? GUEST_BOARD_MAX_IMAGES : BOARD_MAX_IMAGES;

  const runSingleBoardImageUpload = async (localId: string, file: File, mode: MediaQualityMode) => {
    const safeMode: MediaQualityMode = props.isGuest ? 'standard' : mode;
    let lastReportedPct = 10;
    const handleProgress = (pct: number) => {
      const clamped = Math.max(10, Math.min(100, Math.round(pct)));
      if (clamped < 100 && clamped - lastReportedPct < 2) return;
      lastReportedPct = clamped;
      setComposeImages((prev) =>
        prev.map((item) =>
          item.localId === localId && item.status === 'uploading'
            ? { ...item, progress: clamped }
            : item
        )
      );
    };
    setComposeImages((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? { ...item, mode: safeMode, status: 'uploading', progress: 10, error: undefined }
          : item
      )
    );
    const trickleTimer =
      typeof window !== 'undefined'
        ? window.setInterval(() => {
            if (lastReportedPct >= 88) return;
            const step = lastReportedPct < 45 ? 6 : lastReportedPct < 72 ? 4 : 2;
            handleProgress(Math.min(88, lastReportedPct + step));
          }, 200)
        : null;
    try {
      // Do NOT wrap network upload in `enqueueImageTask`: `processImageForUpload` already
      // acquires the decode/encode semaphore internally. Nesting `enqueueImageTask` deadlocks
      // permanently on <=3GB RAM devices (limit=1) or when uploading 2+ images in parallel.
      const outcome = await (props.isGuest
        ? uploadGuestBoardImage({ file, onProgress: handleProgress })
        : uploadImageHybrid({
            file,
            purpose: 'board',
            mode: safeMode,
            deferConfirm: true,
            hasFallback: Boolean(isSupabaseConfigured && supabase && props.userId),
            onProgress: handleProgress,
          }));

      // Guard if user already removed this thumbnail or closed compose during upload
      const stillPresent = composeImagesRef.current.some((item) => item.localId === localId);
      if (!stillPresent) {
        if (!props.isGuest && outcome.ok && outcome.assetId && !outcome.deduplicated) {
          void markUploadedMediaAssetDeleted(outcome.assetId);
        }
        return;
      }

      if (outcome.ok && outcome.publicUrl) {
        const uploaded: BoardPostImage = {
          ...(outcome.assetId ? { assetId: outcome.assetId } : {}),
          url: outcome.publicUrl,
          thumbUrl: outcome.thumbUrl || outcome.publicUrl,
          width: outcome.processed?.width || 1200,
          height: outcome.processed?.height || 900,
          mode: safeMode,
          ...(outcome.objectKey ? { objectKey: outcome.objectKey } : {}),
          ...(outcome.thumbKey ? { thumbKey: outcome.thumbKey } : {}),
        };
        setComposeImages((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  mode: safeMode,
                  status: 'ready',
                  progress: 100,
                  uploadedBytes: outcome.processed?.bytes,
                  result: uploaded,
                  error: undefined,
                }
              : item
          )
        );
        return;
      }

      // Safe fallback to Supabase Storage (`post-images`) for authenticated members when R2 worker is unavailable.
      // MUST pass NSFW moderation first; NEVER store inline `data:image/...` URLs in `public.posts`.
      if (!props.isGuest && !outcome.nsfwBlocked && outcome.processed) {
        const mod = await moderatePublicImageUpload({
          purpose: 'board',
          blob: outcome.processed.blob,
          contentType: outcome.processed.contentType,
        });
        if (!mod.ok) {
          const msg = mod.error || (mod.isNsfw ? NSFW_BLOCKED_MESSAGE_JA : '画像の安全性チェックに失敗しました。通信環境を確認して再試行してください。');
          setComposeMediaNotice(msg);
          props.onToast(msg);
          setComposeImages((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? { ...item, status: 'error', progress: 0, error: msg }
                : item
            )
          );
          return;
        }
        let publicUrl = '';
        let thumbPublicUrl = '';
        if (isSupabaseConfigured && supabase && props.userId) {
          const ext = outcome.processed.ext || 'webp';
          const contentType = outcome.processed.contentType || 'image/webp';
          const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const mainPath = `${props.userId}/board_${stamp}.${ext}`;
          const { error: mainErr } = await supabase.storage
            .from('post-images')
            .upload(mainPath, outcome.processed.blob, { upsert: true, contentType });
          if (!mainErr) {
            publicUrl = supabase.storage.from('post-images').getPublicUrl(mainPath).data?.publicUrl ?? '';
            if (publicUrl && outcome.processed.thumbBlob) {
              const thumbPath = `${props.userId}/board_${stamp}_thumb.${ext}`;
              const { error: thumbErr } = await supabase.storage
                .from('post-images')
                .upload(thumbPath, outcome.processed.thumbBlob, { upsert: true, contentType });
              if (!thumbErr) {
                thumbPublicUrl = supabase.storage.from('post-images').getPublicUrl(thumbPath).data?.publicUrl ?? '';
              }
            }
          }
        }
        if (publicUrl) {
          const fallbackImg: BoardPostImage = {
            url: publicUrl,
            thumbUrl: thumbPublicUrl || publicUrl,
            width: outcome.processed.width || 1200,
            height: outcome.processed.height || 900,
            mode: safeMode,
          };
          setComposeImages((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    mode: safeMode,
                    status: 'ready',
                    progress: 100,
                    uploadedBytes: outcome.processed?.bytes,
                    result: fallbackImg,
                    error: undefined,
                  }
                : item
            )
          );
          return;
        }
      }

      if ((props.isGuest || outcome.nsfwBlocked) && outcome.error) {
        setComposeMediaNotice(outcome.error);
        props.onToast(outcome.error);
      }

      setComposeImages((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: 'error', progress: 0, error: outcome.error || '送信できませんでした' }
            : item
        )
      );
    } catch {
      setComposeImages((prev) =>
        prev.map((item) =>
          item.localId === localId ? { ...item, status: 'error', progress: 0, error: '送信できませんでした' } : item
        )
      );
    } finally {
      if (trickleTimer !== null) {
        window.clearInterval(trickleTimer);
      }
    }
  };

  const handleSelectComposeImageFiles = (files: File[]) => {
    if (files.length === 0) {
      pendingInlineInsertTargetRef.current = null;
      return;
    }
    const validation = validateBoardImageFiles(files, composeImagesRef.current.length, effectiveMaxBoardImages);
    if (validation.errorMessage) {
      setComposeMediaNotice(validation.errorMessage);
      props.onToast(validation.errorMessage);
    } else {
      setComposeMediaNotice(null);
    }
    if (validation.accepted.length === 0) {
      pendingInlineInsertTargetRef.current = null;
      return;
    }

    const insertTarget =
      pendingInlineInsertTargetRef.current ??
      (composeBoard === 'フリマ・譲ります' ? null : 'board');
    pendingInlineInsertTargetRef.current = null;
    const inlineCursorSnapshot =
      insertTarget === 'flea'
        ? fleaInlineComposerRef.current?.getCursorSnapshot()
        : insertTarget === 'board'
          ? boardInlineComposerRef.current?.getCursorSnapshot()
          : null;

    const qualityMode: MediaQualityMode = props.isGuest ? 'standard' : composeHdMode ? 'hd' : 'standard';
    void openImagePreview(
      validation.accepted,
      async (editedFiles) => {
        const queued = editedFiles.map((file, idx) => ({
          localId: `bimg_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          file,
          previewUrl: URL.createObjectURL(file),
          mode: qualityMode,
          status: 'uploading' as const,
          progress: 10,
        }));
        const prevKeys = composeImagesRef.current.map((item) => item.localId);
        const nextList = [...composeImagesRef.current, ...queued];
        const nextKeys = nextList.map((item) => item.localId);
        setComposeImages(nextList);

        const keys = queued.map((item) => item.localId);
        if (insertTarget === 'flea' || insertTarget === 'board') {
          setComposeBody((prevBody) =>
            applyInlineImageInsertionToBody({
              currentBody: prevBody,
              prevKeys,
              nextKeys,
              insertedKeys: keys,
              cursorSnapshot: inlineCursorSnapshot,
            })
          );
        }

        // Run concurrently; imageProcessor queue safely caps heavy Canvas/Worker encoding on low-RAM devices
        await Promise.all(queued.map((item) => runSingleBoardImageUpload(item.localId, item.file, item.mode)));
      },
      {
        title: '写真の調整',
        defaultAspect: 'original',
        defaultMaxSide: qualityMode === 'hd' ? 1920 : 1280,
        maxSideCap: props.isGuest ? 1280 : undefined,
      }
    );
  };

  const handleSelectComposeImages = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      pendingInlineInsertTargetRef.current = null;
      return;
    }
    handleSelectComposeImageFiles(Array.from(fileList));
  };

  const handleToggleComposeImageQuality = (localId: string) => {
    if (props.isGuest) return;
    const target = composeImagesRef.current.find((item) => item.localId === localId);
    if (!target || target.status === 'uploading') return;
    const nextMode: MediaQualityMode = target.mode === 'hd' ? 'standard' : 'hd';
    if (target.result?.assetId) {
      void markUploadedMediaAssetDeleted(target.result.assetId);
    }
    setComposeImages((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? { ...item, mode: nextMode, status: 'uploading', progress: 10, uploadedBytes: undefined, result: undefined, error: undefined }
          : item
      )
    );
    void runSingleBoardImageUpload(localId, target.file, nextMode);
  };

  const handleRetryAllFailedImages = () => {
    const failed = composeImagesRef.current.filter((item) => item.status === 'error');
    if (failed.length === 0) return;
    setComposeMediaNotice(null);
    void Promise.all(failed.map((item) => runSingleBoardImageUpload(item.localId, item.file, item.mode)));
  };

  const handleRemoveComposeImage = (localId: string) => {
    const current = composeImagesRef.current;
    const prevKeys = current.map((item) => item.localId);
    const nextList = current.filter((item) => item.localId !== localId);
    const nextKeys = nextList.map((item) => item.localId);
    const target = current.find((item) => item.localId === localId);
    if (target) {
      if (target.result?.assetId) {
        void markUploadedMediaAssetDeleted(target.result.assetId);
      }
      try {
        URL.revokeObjectURL(target.previewUrl);
      } catch {
        // Ignore revoke failures
      }
    }
    setComposeImages(nextList);
    setComposeBody((prevBody) => remapInlineBodyMarkers(prevBody, prevKeys, nextKeys));
  };

  const handleReeditComposeImage = (localId: string) => {
    const target = composeImagesRef.current.find((item) => item.localId === localId);
    if (!target) return;
    const qualityMode: MediaQualityMode = props.isGuest ? 'standard' : target.mode;
    void openImagePreview(
      target.file,
      async (editedFiles) => {
        const nextFile = editedFiles[0];
        if (!nextFile) return;
        const prevItem = composeImagesRef.current.find((item) => item.localId === localId);
        if (!prevItem) return;
        if (prevItem.result?.assetId) {
          void markUploadedMediaAssetDeleted(prevItem.result.assetId);
        }
        try {
          URL.revokeObjectURL(prevItem.previewUrl);
        } catch {
          // Ignore revoke failures
        }
        const nextPreviewUrl = URL.createObjectURL(nextFile);
        setComposeImages((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  file: nextFile,
                  previewUrl: nextPreviewUrl,
                  status: 'uploading' as const,
                  progress: 10,
                  error: undefined,
                  result: undefined,
                }
              : item
          )
        );
        await runSingleBoardImageUpload(localId, nextFile, qualityMode);
      },
      {
        title: '写真の調整',
        defaultAspect: 'original',
        defaultMaxSide: qualityMode === 'hd' ? 1920 : 1280,
        maxSideCap: props.isGuest ? 1280 : undefined,
        confirmLabel: '適用',
      }
    );
  };

  const closeComposeWithCleanup = () => {
    if (composeSubmitting) return;
    const current = composeImagesRef.current;
    for (const item of current) {
      if (item.result?.assetId) {
        void markUploadedMediaAssetDeleted(item.result.assetId);
      }
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // Ignore revoke failures
      }
    }
    if (current.length > 0) {
      setComposeBody((prev) => stripInlineImageMarkers(prev));
    }
    setComposeImages([]);
    setComposeMediaNotice(null);
    setComposeLinkOpen(false);
    setComposeSubmitting(false);
    setShowCompose(false);
  };

  const handlePublishComposePost = async () => {
    if (composeSubmitting) return;
    if (!composeTitle.trim() || !composeBody.trim()) {
      props.onToast('タイトルと本文を入力してください');
      return;
    }
    if (composeImages.some((item) => item.status === 'uploading')) {
      props.onToast('画像の読み込みが終わるまでお待ちください');
      return;
    }
    if (composeImages.some((item) => item.status === 'error')) {
      props.onToast('読み込めなかった画像を再試行するか削除してください');
      return;
    }

    const rawEmbed = composeEmbedUrl.trim();
    let finalEmbedUrl: string | null = null;
    if (rawEmbed) {
      const sanitized = sanitizeExternalMediaUrl(rawEmbed);
      if (!sanitized) {
        setComposeMediaNotice('https:// から始まるURLを入力してください');
        props.onToast('https:// から始まるURLを入力してください');
        return;
      }
      finalEmbedUrl = sanitized;
    } else {
      const bodyCandidate = extractFirstExternalMediaUrl(composeBody);
      finalEmbedUrl =
        bodyCandidate && bodyCandidate !== suppressedBodyUrlRef.current ? bodyCandidate : null;
    }

    const readyImages = composeImages
      .map((item) => item.result)
      .filter((img): img is BoardPostImage => Boolean(img));

    if (!props.isGuest && props.provisionalReadOnly) {
      props.onOpenAcJpUpgrade?.(
        '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
      );
      return;
    }
    if (!props.isGuest && composeBoard === 'フリマ・譲ります' && !canPostFleaMarket(props.verificationTier)) {
      props.onOpenAcJpUpgrade?.(
        'フリマ・譲渡掲示板への出品は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
      );
      return;
    }

    setComposeSubmitting(true);
    try {
      const cleanCourseTag = sanitizeCourseTagLabel(composeCourseTag);
      const effectiveAnon = props.isGuest ? true : composeAnon;
      const parsedFleaPrice =
        composeBoard === 'フリマ・譲ります' ? normalizeFleaPrice(composeFleaPriceInput) : null;
      const published = await props.onCreatePost(
        composeBoard,
        effectiveAnon,
        composeTitle.trim(),
        composeBody.trim(),
        composeBoard === 'フリマ・譲ります' ? (composeFleaSpot.trim() || '正門前') : undefined,
        readyImages.length > 0 || finalEmbedUrl || cleanCourseTag || parsedFleaPrice !== null
          ? {
              ...(readyImages.length > 0 ? { images: readyImages } : {}),
              ...(finalEmbedUrl ? { embedUrl: finalEmbedUrl } : {}),
              ...(cleanCourseTag ? { courseTag: cleanCourseTag } : {}),
              ...(parsedFleaPrice !== null ? { fleaPrice: parsedFleaPrice } : {}),
            }
          : undefined,
        composeBoard === 'フリマ・譲ります' ? composeFleaCoords : undefined
      );

      if (!published) {
        setComposeMediaNotice('投稿できませんでした。もう一度試してください');
        return;
      }

      // Transition R2 media_assets from pending -> attached strictly AFTER DB post save succeeds
      // (For guest posts, guest-board-action Edge Function confirms guest assets server-side.)
      const assetIds = readyImages
        .map((img) => img.assetId)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      if (!props.isGuest && assetIds.length > 0) {
        void Promise.allSettled(assetIds.map((assetId) => confirmUploadedMediaAsset(assetId)));
      }
      for (const item of composeImages) {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // Ignore revoke failures
        }
      }
      if (activeDraftId) {
        setSavedDrafts(deleteSavedBoardDraft(boardDraftScope, activeDraftId));
        setActiveDraftId(null);
      }
      setComposeImages([]);
      setComposeEmbedUrl('');
      setCommittedDedicatedUrl('');
      setComposeBodyIncludeTrailing(false);
      autoSyncedBodyUrlRef.current = null;
      suppressedBodyUrlRef.current = null;
      setComposeMediaNotice(null);
      setComposeLinkOpen(false);
      setComposeHdMode(false);
      setComposeTitle('');
      setComposeBody('');
      setComposeCourseTag('');
      setComposeFleaSpot(FLEA_MEETUP_SPOTS[0]);
      setComposeFleaCoords(null);
      setComposeFleaPriceInput('');

      setShowCompose(false);
    } catch {
      setComposeMediaNotice('投稿できませんでした。もう一度試してください');
    } finally {
      setComposeSubmitting(false);
    }
  };

  useEffect(() => {
    const legacyKey = 'komanavi_board_draft_v1_' + (props.userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
    const saved = readCachedJson<{ title?: string; body?: string; board?: string } | null>(legacyKey, null);
    if (!saved || saved.board !== composeBoard) return;
    if (saved.title) setComposeTitle(value => value || saved.title!);
    if (saved.body) setComposeBody(value => value || saved.body!);
    removeCachedStorageKey(legacyKey);
  }, [composeBoard, props.userId, setComposeTitle, setComposeBody]);

  return {
    showCompose,
    setShowCompose,
    composeBoard,
    setComposeBoard,
    composeAnon,
    setComposeAnon,
    composeCourseTag,
    setComposeCourseTag,
    composeFleaSpot,
    setComposeFleaSpot,
    composeFleaCoords,
    setComposeFleaCoords,
    composeFleaPriceInput,
    setComposeFleaPriceInput,
    fleaPickerOpen,
    setFleaPickerOpen,
    viewingFleaSpot,
    setViewingFleaSpot,
    fleaPresetDrag,
    defaultMapCenter,
    composeTitle,
    setComposeTitle,
    composeBody,
    setComposeBody,
    composeHdMode,
    setComposeHdMode,
    myCourseTagOptions,
    composeEmbedUrl,
    setComposeEmbedUrl,
    composeBodyIncludeTrailing,
    setComposeBodyIncludeTrailing,
    committedDedicatedUrl,
    setCommittedDedicatedUrl,
    bodyPastePendingRef,
    dedicatedPastePendingRef,
    autoSyncedBodyUrlRef,
    suppressedBodyUrlRef,
    composeMediaNotice,
    setComposeMediaNotice,
    primaryBodyUrl,
    composePreviewUrls,
    composeSubmitting,
    composeImages,
    composeImageInputRef,
    composeCameraInputRef,
    composeEmbedInputRef,
    boardInlineComposerRef,
    fleaInlineComposerRef,
    pendingInlineInsertTargetRef,
    imagePreviewTask,
    closeImagePreview,
    confirmImagePreview,
    composeLinkOpen,
    setComposeLinkOpen,
    lightboxState,
    setLightboxState,
    effectiveMaxBoardImages,
    runSingleBoardImageUpload,
    handleSelectComposeImages,
    handleSelectComposeImageFiles,
    handleToggleComposeImageQuality,
    handleRetryAllFailedImages,
    handleRemoveComposeImage,
    handleReeditComposeImage,
    savedDrafts,
    activeDraftId,
    handleSaveNamedDraft,
    handleLoadNamedDraft,
    handleDeleteNamedDraft,
    closeComposeWithCleanup,
    handlePublishComposePost,
  };
}
