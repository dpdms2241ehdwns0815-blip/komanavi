'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FLEA_MEETUP_SPOTS, OFFICIAL_BOARDS } from '@/data/constants';
import { getUniversityMeta } from '@/data/universities';
import { GUEST_BOARD_MAX_IMAGES } from '@/lib/guestBoardService';
import { useDraftText } from '@/hooks/useDraftText';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { readCachedJson, removeCachedStorageKey } from '@/lib/localJsonCache';
import { applyInlineImageInsertionToBody, remapInlineBodyMarkers } from '@/lib/inlineBodyImages';
import {
  BOARD_MAX_EMBED_LINKS,
  BOARD_MAX_IMAGES,
  extractExternalMediaUrls,
  extractFirstExternalMediaUrl,
  resolveBoardPostEmbedUrls,
  sanitizeExternalMediaUrl,
  validateBoardImageFiles,
} from '@/lib/boardMedia';
import { enqueueImageTask, type MediaQualityMode } from '@/lib/media/imageProcessor';
import {
  blobToDataUrl,
  confirmUploadedMediaAsset,
  markUploadedMediaAssetDeleted,
  uploadGuestBoardImage,
  uploadImageHybrid,
} from '@/lib/media/mediaUploadClient';
import type { BoardPostImage } from '@/types/komanavi';
import { sanitizeCourseTagLabel } from '@/lib/boardPostMeta';
import { canPostFleaMarket } from '@/lib/freshmanAdmission';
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
  const [lightboxState, setLightboxState] = useState<{ images: BoardPostImage[]; index: number } | null>(null);

  const effectiveMaxBoardImages = props.isGuest ? GUEST_BOARD_MAX_IMAGES : BOARD_MAX_IMAGES;

  const runSingleBoardImageUpload = async (localId: string, file: File, mode: MediaQualityMode) => {
    const safeMode: MediaQualityMode = props.isGuest ? 'standard' : mode;
    setComposeImages((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, status: 'uploading', error: undefined } : item
      )
    );
    try {
      const outcome = await enqueueImageTask(() =>
        props.isGuest
          ? uploadGuestBoardImage({ file })
          : uploadImageHybrid({
              file,
              purpose: 'board',
              mode: safeMode,
              deferConfirm: true,
            })
      );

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
            item.localId === localId ? { ...item, status: 'ready', result: uploaded, error: undefined } : item
          )
        );
        return;
      }

      // Safe fallback to compressed Data URL for authenticated members when R2 upload is unavailable
      // (NEVER fall back when NSFW moderation blocked the image)
      if (!props.isGuest && !outcome.nsfwBlocked && outcome.processed) {
        const [fullDataUrl, thumbDataUrl] = await Promise.all([
          blobToDataUrl(outcome.processed.blob),
          blobToDataUrl(outcome.processed.thumbBlob),
        ]);
        const fallbackImg: BoardPostImage = {
          url: fullDataUrl,
          thumbUrl: thumbDataUrl || fullDataUrl,
          width: outcome.processed.width || 1200,
          height: outcome.processed.height || 900,
          mode: safeMode,
        };
        setComposeImages((prev) =>
          prev.map((item) =>
            item.localId === localId ? { ...item, status: 'ready', result: fallbackImg, error: undefined } : item
          )
        );
        return;
      }

      if ((props.isGuest || outcome.nsfwBlocked) && outcome.error) {
        setComposeMediaNotice(outcome.error);
        props.onToast(outcome.error);
      }

      setComposeImages((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: 'error', error: outcome.error || '送信できませんでした' }
            : item
        )
      );
    } catch {
      setComposeImages((prev) =>
        prev.map((item) =>
          item.localId === localId ? { ...item, status: 'error', error: '送信できませんでした' } : item
        )
      );
    }
  };

  const handleSelectComposeImages = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      pendingInlineInsertTargetRef.current = null;
      return;
    }
    const files = Array.from(fileList);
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
    handleRemoveComposeImage,
    closeComposeWithCleanup,
    handlePublishComposePost,
  };
}
