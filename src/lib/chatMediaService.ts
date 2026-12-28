'use client';

import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  getCachedPrivateChatMediaUrlSync,
  getCachedSupabaseChatMediaUrlDisk,
  isGroupOpenChatThread,
  moderatePublicImageUpload,
  NSFW_BLOCKED_MESSAGE_JA,
  R2_CHAT_KEY_PREFIX,
  resolvePrivateChatMediaUrl,
  seedPrivateChatMediaCache,
  seedSupabaseChatMediaCache,
  SUPABASE_CHAT_KEY_PREFIX,
  uploadImageHybrid,
} from '@/lib/media/mediaUploadClient';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import type { ChatMediaType } from '@/types/komanavi';

export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024; // 25MB

export const CHAT_UPLOAD_PHASE_MAX_PCT = 88;
export const CHAT_DISPATCH_PHASE_PCT = 94;
export const CHAT_COMPLETE_LINGER_MS = 220;

/**
 * Maps storage/R2 upload progress (0..100) into the pre-dispatch range (0..88)
 * so the bubble never shows 100% until chat message delivery actually completes.
 */
export function scaleChatUploadProgress(uploadPct: number): number {
  const clamped = Math.max(0, Math.min(100, Math.round(uploadPct)));
  return Math.min(
    CHAT_UPLOAD_PHASE_MAX_PCT,
    Math.round((clamped * CHAT_UPLOAD_PHASE_MAX_PCT) / 100)
  );
}

/**
 * Coordinates the final sending leg after storage upload: advances progress to
 * dispatching (~94%), awaits message delivery, reveals 100% only upon completion,
 * lingers briefly so the ring transition finishes, then removes the uploading overlay.
 */
export async function finalizeChatPhotoUploadProgress(params: {
  sendPromise: Promise<boolean> | boolean | void;
  onDispatching: () => void;
  onCompleted: () => void;
  onCleanup: () => void;
  lingerMs?: number;
}): Promise<boolean> {
  params.onDispatching();
  let ok = true;
  try {
    const res = await params.sendPromise;
    ok = res !== false;
  } catch {
    ok = false;
  }
  if (!ok) {
    params.onCleanup();
    return false;
  }
  params.onCompleted();
  const waitMs = params.lingerMs ?? CHAT_COMPLETE_LINGER_MS;
  if (waitMs > 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
  }
  params.onCleanup();
  return true;
}

const CHAT_RASTER_IMAGE_ACCEPT =
  'image/*,.jpg,.jpeg,.jpe,.jfif,.pjpeg,.pjp,.png,.webp,.gif,.heic,.heif,.hif,.avif,.bmp,.ico,.tif,.tiff';
const CHAT_RASTER_IMAGE_EXTS = new Set([
  'jpg',
  'jpeg',
  'jpe',
  'jfif',
  'pjpeg',
  'pjp',
  'png',
  'webp',
  'gif',
  'avif',
  'heic',
  'heif',
  'hif',
  'bmp',
  'ico',
  'tif',
  'tiff',
]);
const CHAT_VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi', '3gp', 'ogv']);

export const CHAT_VISUAL_MEDIA_ACCEPT = `${CHAT_RASTER_IMAGE_ACCEPT},video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v`;

export const CHAT_ATTACHMENT_ACCEPT = [
  CHAT_RASTER_IMAGE_ACCEPT,
  'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v',
  'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,audio/webm,.mp3,.m4a,.aac,.wav,.ogg',
  'application/pdf',
  '.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.md,.json,.zip',
].join(',');

export function inferChatMediaTypeFromFile(file: File): Exclude<ChatMediaType, 'text' | 'voice'> {
  const mime = (file.type || '').split(';', 1)[0].trim().toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (mime === 'image/svg+xml' || ext === 'svg' || ext === 'svgz') {
    return 'file';
  }
  if (mime.startsWith('video/') || CHAT_VIDEO_EXTS.has(ext)) {
    return 'video';
  }
  if (
    mime.startsWith('image/') ||
    ((!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream' || mime === 'application/image') &&
      CHAT_RASTER_IMAGE_EXTS.has(ext))
  ) {
    return 'image';
  }
  if (mime.startsWith('audio/') || ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'flac'].includes(ext)) {
    return 'audio';
  }
  return 'file';
}

async function blobToPersistentPreviewUrl(blob: Blob): Promise<string> {
  // For compressed images (<= 600KB), Data URL survives localStorage persistence & reload without breaking
  if (blob.type.startsWith('image/') && blob.size <= 600 * 1024 && typeof FileReader !== 'undefined') {
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    if (dataUrl) return dataUrl;
  }
  return URL.createObjectURL(blob);
}

export async function readLocalImageDimensions(
  file: Blob
): Promise<{ width: number; height: number } | null> {
  if (typeof window === 'undefined') return null;
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(file);
      const dims = bmp.width > 0 && bmp.height > 0 ? { width: bmp.width, height: bmp.height } : null;
      bmp.close();
      if (dims) return dims;
    }
  } catch {
    // Fallback to HTMLImageElement
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const objUrl = URL.createObjectURL(file);
  try {
    return await new Promise<{ width: number; height: number } | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null);
      };
      img.onerror = () => resolve(null);
      img.src = objUrl;
    });
  } finally {
    try {
      URL.revokeObjectURL(objUrl);
    } catch {
      // ignore
    }
  }
}

export async function uploadChatMediaFile(params: {
  threadId: string;
  userId?: string | null;
  file: Blob;
  fileName: string;
  mimeType: string;
  qualityMode?: MediaQualityMode;
  onProgress?: (pct: number) => void;
}): Promise<{
  ok: boolean;
  path?: string;
  previewUrl: string;
  size: number;
  width?: number;
  height?: number;
  mimeType?: string;
  mode?: MediaQualityMode;
  error?: string;
}> {
  if (params.file.size > MAX_CHAT_FILE_BYTES) {
    return {
      ok: false,
      previewUrl: '',
      size: params.file.size,
      error: 'ファイルサイズは25MB以下にしてください。',
    };
  }

  params.onProgress?.(5);
  const isStaticRasterImage =
    (/^image\/(jpeg|jpg|jpe|png|webp|heic|heif|avif|bmp|tiff|x-icon)$/i.test(params.mimeType || '') &&
      params.mimeType?.toLowerCase() !== 'image/gif') ||
    (/\.(jpe?g|jpe|jfif|pjpeg|pjp|png|webp|heic|heif|hif|avif|bmp|ico|tiff?)$/i.test(params.fileName) &&
      !/\.gif$/i.test(params.fileName));

  let payloadBlob: Blob = params.file;
  let payloadMime = params.mimeType || 'application/octet-stream';
  let payloadName = params.fileName;
  let imgWidth: number | undefined;
  let imgHeight: number | undefined;
  const mode: MediaQualityMode = params.qualityMode ?? 'standard';
  let hybridError: string | undefined;

  if (isStaticRasterImage) {
    const cleanPayloadMime = (payloadMime || '').split(';', 1)[0].trim().toLowerCase();
    const alreadyBrowserSafe =
      cleanPayloadMime === 'image/webp' ||
      cleanPayloadMime === 'image/jpeg' ||
      cleanPayloadMime === 'image/png';
    if (typeof window !== 'undefined' && !alreadyBrowserSafe) {
      try {
        const { normalizeImageBlobForBrowser } = await import('@/lib/media/heicConverter');
        const normalized = await normalizeImageBlobForBrowser(payloadBlob, payloadName);
        if (normalized.converted) {
          payloadBlob = normalized.blob;
          payloadMime = normalized.blob.type || 'image/jpeg';
          payloadName = /\.[a-z0-9]+$/i.test(payloadName)
            ? payloadName.replace(/\.[^.]+$/, '.jpg')
            : `${payloadName || 'photo'}.jpg`;
        }
      } catch (err) {
        return {
          ok: false,
          previewUrl: '',
          size: payloadBlob.size,
          mimeType: payloadMime,
          mode,
          error: err instanceof Error && err.message ? 'この写真は読み込めませんでした。別の写真を選んでください' : '画像を読み込めませんでした',
        };
      }
    }
    try {
      const hybrid = await uploadImageHybrid({
        file: payloadBlob,
        purpose: 'chat',
        mode,
        threadId: params.threadId,
        hasFallback: Boolean(isSupabaseConfigured && supabase && params.userId),
        onProgress: params.onProgress,
      });

      if (hybrid.processed?.blob) {
        payloadBlob = hybrid.processed.blob;
        payloadMime = hybrid.processed.contentType;
        payloadName = params.fileName.replace(/\.[^.]+$/, '') + `.${hybrid.processed.ext}`;
        if (hybrid.processed.width > 0 && hybrid.processed.height > 0) {
          imgWidth = hybrid.processed.width;
          imgHeight = hybrid.processed.height;
        }
      }

      if (hybrid.ok && hybrid.objectKey) {
        if (typeof seedPrivateChatMediaCache === 'function') {
          seedPrivateChatMediaCache({
            objectKey: hybrid.objectKey,
            thumbKey: hybrid.thumbKey,
            blob: hybrid.processed?.blob,
            thumbBlob: hybrid.processed?.thumbBlob,
            userId: params.userId,
          });
        }
        params.onProgress?.(100);
        const localPreview = await blobToPersistentPreviewUrl(payloadBlob);
        return {
          ok: true,
          path: `${R2_CHAT_KEY_PREFIX}${hybrid.objectKey}`,
          previewUrl: localPreview,
          size: payloadBlob.size,
          width: imgWidth,
          height: imgHeight,
          mimeType: payloadMime,
          mode,
        };
      }
      if (hybrid.nsfwBlocked) {
        return {
          ok: false,
          previewUrl: '',
          size: payloadBlob.size,
          mimeType: payloadMime,
          mode,
          error: hybrid.error || NSFW_BLOCKED_MESSAGE_JA,
        };
      }
      if (hybrid.error) {
        hybridError = hybrid.error;
      }
    } catch {
      // Fallback to Supabase chat-media upload when configured
    }
  }

  if (!isSupabaseConfigured || !supabase || !params.userId) {
    return {
      ok: false,
      previewUrl: '',
      size: payloadBlob.size,
      mimeType: payloadMime,
      mode,
      error: hybridError || 'アップロードするにはログインおよび通信接続が必要です。',
    };
  }

  try {
    params.onProgress?.(65);
    const safeName = payloadName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${params.threadId}/${params.userId}/${Date.now()}_${safeName}`;
    const uploadPromise = supabase.storage
      .from('chat-media')
      .upload(storagePath, payloadBlob, {
        contentType: payloadMime,
        upsert: false,
      });
    const { error } =
      typeof setTimeout === 'function'
        ? await (() => {
            let uploadTimer: ReturnType<typeof setTimeout> | undefined;
            return Promise.race([
              uploadPromise,
              new Promise<{ error: { message: string } }>((resolve) => {
                uploadTimer = setTimeout(
                  () =>
                    resolve({
                      error: { message: 'アップロードがタイムアウトしました。通信環境を確認してください。' },
                    }),
                  15_000
                );
              }),
            ]).finally(() => {
              if (uploadTimer !== undefined && typeof clearTimeout === 'function') clearTimeout(uploadTimer);
            });
          })()
        : await uploadPromise;

    if (error) {
      return {
        ok: false,
        previewUrl: '',
        size: payloadBlob.size,
        mimeType: payloadMime,
        mode,
        error: error.message || hybridError || 'アップロードに失敗しました。通信状況を確認して再試行してください。',
      };
    }

    if (
      isStaticRasterImage &&
      typeof isGroupOpenChatThread === 'function' &&
      isGroupOpenChatThread(params.threadId) &&
      typeof moderatePublicImageUpload === 'function'
    ) {
      const mod = await moderatePublicImageUpload({
        purpose: 'chat',
        threadId: params.threadId,
        blob: payloadBlob,
        contentType: payloadMime,
        storageBucket: 'chat-media',
        storagePath,
      });
      if (!mod.ok) {
        await supabase.storage.from('chat-media').remove([storagePath]).catch(() => {});
        return {
          ok: false,
          previewUrl: '',
          size: payloadBlob.size,
          mimeType: payloadMime,
          mode,
          error: mod.error || NSFW_BLOCKED_MESSAGE_JA,
        };
      }
    }

    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      rememberSupabaseLocalBlobUrl(storagePath, URL.createObjectURL(payloadBlob));
    }
    if (payloadMime.startsWith('image/')) {
      void seedSupabaseChatMediaCache({
        storagePath,
        userId: params.userId,
        blob: payloadBlob,
      });
    }
    const signedPromise = supabase.storage
      .from('chat-media')
      .createSignedUrl(storagePath, 3600);
    const { data: signed } =
      typeof setTimeout === 'function'
        ? await (() => {
            let signedTimer: ReturnType<typeof setTimeout> | undefined;
            return Promise.race([
              signedPromise,
              new Promise<{ data: null }>((resolve) => {
                signedTimer = setTimeout(() => resolve({ data: null }), 8_000);
              }),
            ]).finally(() => {
              if (signedTimer !== undefined && typeof clearTimeout === 'function') clearTimeout(signedTimer);
            });
          })()
        : await signedPromise;
    if (signed?.signedUrl) {
      rememberSupabaseSignedUrl(storagePath, signed.signedUrl);
    }
    if ((!imgWidth || !imgHeight) && payloadMime.startsWith('image/')) {
      const dims = await readLocalImageDimensions(payloadBlob);
      if (dims) {
        imgWidth = dims.width;
        imgHeight = dims.height;
      }
    }
    params.onProgress?.(100);

    return {
      ok: true,
      path: storagePath,
      previewUrl: signed?.signedUrl || '',
      size: payloadBlob.size,
      width: imgWidth,
      height: imgHeight,
      mimeType: payloadMime,
      mode,
    };
  } catch {
    return {
      ok: false,
      previewUrl: '',
      size: payloadBlob.size,
      mimeType: payloadMime,
      mode,
      error: hybridError || 'アップロードに失敗しました。通信状況を確認して再試行してください。',
    };
  }
}

// Bounded cache for Supabase Storage `chat-media` signed URLs (45-min TTL)
// persisted lightly in sessionStorage so fallback/dev uploads hydrate at 0ms across remounts.
const MAX_SUPABASE_SIGNED_CACHE = 120;
const SUPABASE_SIGNED_TTL_MS = 45 * 60 * 1000;
const SUPABASE_SIGNED_SESSION_KEY = 'komanavi_sb_signed_v1';
const supabaseSignedUrlCache = new Map<string, { url: string; expiresAt: number }>();
const supabaseLocalBlobCache = new Map<string, string>();
const supabaseSignedInFlight = new Map<string, Promise<string>>();
let signedCacheHydrated = false;

function rememberSupabaseLocalBlobUrl(pathKey: string, blobUrl: string): void {
  if (!pathKey || !blobUrl) return;
  const prev = supabaseLocalBlobCache.get(pathKey);
  if (prev && prev !== blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(prev);
    } catch {
      // ignore
    }
  }
  if (supabaseLocalBlobCache.size >= MAX_SUPABASE_SIGNED_CACHE) {
    const oldestKey = supabaseLocalBlobCache.keys().next().value;
    if (oldestKey) {
      const oldestUrl = supabaseLocalBlobCache.get(oldestKey);
      supabaseLocalBlobCache.delete(oldestKey);
      if (oldestUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // ignore
        }
      }
    }
  }
  supabaseLocalBlobCache.set(pathKey, blobUrl);
}

function hydrateSupabaseSignedCacheOnce(): void {
  if (signedCacheHydrated || typeof window === 'undefined') return;
  signedCacheHydrated = true;
  try {
    const raw = window.sessionStorage.getItem(SUPABASE_SIGNED_SESSION_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { url: string; expiresAt: number }>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.url === 'string' && typeof v.expiresAt === 'number' && v.expiresAt > now) {
        supabaseSignedUrlCache.set(k, v);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function rememberSupabaseSignedUrl(pathKey: string, url: string): void {
  if (!pathKey || !url) return;
  hydrateSupabaseSignedCacheOnce();
  if (supabaseSignedUrlCache.size >= MAX_SUPABASE_SIGNED_CACHE) {
    const oldestKey = supabaseSignedUrlCache.keys().next().value;
    if (oldestKey) supabaseSignedUrlCache.delete(oldestKey);
  }
  supabaseSignedUrlCache.set(pathKey, { url, expiresAt: Date.now() + SUPABASE_SIGNED_TTL_MS });
  if (typeof window !== 'undefined') {
    try {
      const obj: Record<string, { url: string; expiresAt: number }> = {};
      supabaseSignedUrlCache.forEach((v, k) => { obj[k] = v; });
      window.sessionStorage.setItem(SUPABASE_SIGNED_SESSION_KEY, JSON.stringify(obj));
    } catch {
      // Ignore quota errors
    }
  }
}

function getCachedSupabaseSignedUrlSync(pathKey: string): string | null {
  hydrateSupabaseSignedCacheOnce();
  const hit = supabaseSignedUrlCache.get(pathKey);
  if (!hit) return null;
  if (Date.now() >= hit.expiresAt) {
    supabaseSignedUrlCache.delete(pathKey);
    return null;
  }
  return hit.url;
}

export function clearChatMediaSignedUrlCache(): void {
  supabaseSignedUrlCache.clear();
  supabaseSignedInFlight.clear();
  supabaseLocalBlobCache.forEach((url) => {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  });
  supabaseLocalBlobCache.clear();
}

export function getChatMediaCachedUrlSync(
  pathOrUrl: string,
  options?: { preferThumb?: boolean }
): string | null {
  if (!pathOrUrl) return null;
  if (pathOrUrl.startsWith('blob:') || pathOrUrl.startsWith('data:') || pathOrUrl.startsWith('http')) {
    return pathOrUrl;
  }
  if (
    (pathOrUrl.startsWith(R2_CHAT_KEY_PREFIX) || pathOrUrl.startsWith('chat/')) &&
    typeof getCachedPrivateChatMediaUrlSync === 'function'
  ) {
    return getCachedPrivateChatMediaUrlSync(pathOrUrl, options);
  }
  return (
    supabaseLocalBlobCache.get(pathOrUrl) ??
    getCachedPrivateChatMediaUrlSync(`${SUPABASE_CHAT_KEY_PREFIX}${pathOrUrl}`) ??
    getCachedSupabaseSignedUrlSync(pathOrUrl)
  );
}

export async function getChatMediaSignedUrl(
  pathOrUrl: string,
  options?: { preferThumb?: boolean; userId?: string | null; onProgress?: (pct: number) => void }
): Promise<string> {
  if (!pathOrUrl) return '';
  if (pathOrUrl.startsWith('blob:') || pathOrUrl.startsWith('data:') || pathOrUrl.startsWith('http')) {
    options?.onProgress?.(100);
    return pathOrUrl;
  }
  if (pathOrUrl.startsWith(R2_CHAT_KEY_PREFIX) || pathOrUrl.startsWith('chat/')) {
    const proxied = await resolvePrivateChatMediaUrl(pathOrUrl, options);
    return proxied ?? '';
  }
  const localBlob =
    supabaseLocalBlobCache.get(pathOrUrl) ??
    getCachedPrivateChatMediaUrlSync(`${SUPABASE_CHAT_KEY_PREFIX}${pathOrUrl}`);
  if (localBlob) {
    options?.onProgress?.(100);
    return localBlob;
  }
  const inflight = supabaseSignedInFlight.get(pathOrUrl);
  if (inflight) return inflight;

  const client = supabase;
  const task = (async (): Promise<string> => {
    try {
      const diskUrl = await getCachedSupabaseChatMediaUrlDisk(pathOrUrl, options?.userId);
      if (diskUrl) {
        rememberSupabaseLocalBlobUrl(pathOrUrl, diskUrl);
        options?.onProgress?.(100);
        return diskUrl;
      }
      if (!isSupabaseConfigured || !client) return pathOrUrl;

      let signedUrl = getCachedSupabaseSignedUrlSync(pathOrUrl);
      if (!signedUrl) {
        options?.onProgress?.(25);
        const signedReq = client.storage.from('chat-media').createSignedUrl(pathOrUrl, 3600);
        const { data } =
          typeof setTimeout === 'function'
            ? await (() => {
                let timer: ReturnType<typeof setTimeout> | undefined;
                return Promise.race([
                  signedReq,
                  new Promise<{ data: null }>((resolve) => {
                    timer = setTimeout(() => resolve({ data: null }), 8_000);
                  }),
                ]).finally(() => {
                  if (timer !== undefined && typeof clearTimeout === 'function') clearTimeout(timer);
                });
              })()
            : await signedReq;
        signedUrl = data?.signedUrl ?? null;
        if (signedUrl) {
          rememberSupabaseSignedUrl(pathOrUrl, signedUrl);
        }
      }
      if (!signedUrl) return pathOrUrl;

      if (typeof fetch === 'function') {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const fetchTimer =
          controller && typeof setTimeout === 'function'
            ? setTimeout(() => controller.abort(), 12_000)
            : undefined;
        try {
          options?.onProgress?.(45);
          const resp = await fetch(
            signedUrl,
            controller ? { method: 'GET', signal: controller.signal } : { method: 'GET' }
          );
          if (resp.ok) {
            const ctype = (resp.headers?.get?.('content-type') || '').toLowerCase();
            if (!ctype || ctype.startsWith('image/') || ctype.includes('octet-stream')) {
              const blob = await resp.blob();
              if (
                blob instanceof Blob &&
                blob.size > 0 &&
                (blob.type.startsWith('image/') || /\.(webp|jpe?g|png|avif)$/i.test(pathOrUrl))
              ) {
                const seededUrl = await seedSupabaseChatMediaCache({
                  storagePath: pathOrUrl,
                  userId: options?.userId,
                  blob,
                });
                const resolvedLocal = seededUrl || URL.createObjectURL(blob);
                rememberSupabaseLocalBlobUrl(pathOrUrl, resolvedLocal);
                options?.onProgress?.(100);
                return resolvedLocal;
              }
            }
          }
        } catch {
          // Fall back cleanly to signed URL
        } finally {
          if (fetchTimer !== undefined && typeof clearTimeout === 'function') clearTimeout(fetchTimer);
        }
      }
      options?.onProgress?.(100);
      return signedUrl;
    } catch {
      return pathOrUrl;
    }
  })();

  supabaseSignedInFlight.set(pathOrUrl, task);
  try {
    return await task;
  } finally {
    if (supabaseSignedInFlight.get(pathOrUrl) === task) {
      supabaseSignedInFlight.delete(pathOrUrl);
    }
  }
}

export function formatFileSizeLabel(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
