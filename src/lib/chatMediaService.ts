'use client';

import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  R2_CHAT_KEY_PREFIX,
  resolvePrivateChatMediaUrl,
  uploadImageHybrid,
} from '@/lib/media/mediaUploadClient';
import type { MediaQualityMode } from '@/lib/media/imageProcessor';
import type { ChatMediaType } from '@/types/komanavi';

export const MAX_CHAT_FILE_BYTES = 25 * 1024 * 1024; // 25MB

export const CHAT_VISUAL_MEDIA_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,video/mp4,video/webm,video/quicktime';

export const CHAT_ATTACHMENT_ACCEPT = [
  'image/*',
  'video/mp4,video/webm,video/quicktime',
  'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,audio/webm',
  'application/pdf',
  '.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.md,.json,.zip',
].join(',');

export function inferChatMediaTypeFromFile(file: File): Exclude<ChatMediaType, 'text' | 'voice'> {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'm4a', 'aac', 'wav', 'ogg'].includes(ext)) {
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

export async function uploadChatMediaFile(params: {
  threadId: string;
  userId?: string | null;
  file: Blob;
  fileName: string;
  mimeType: string;
  qualityMode?: MediaQualityMode;
}): Promise<{
  ok: boolean;
  path?: string;
  previewUrl: string;
  size: number;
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

  const isStaticRasterImage =
    /^image\/(jpeg|jpg|png|webp|heic|heif|avif|bmp)$/i.test(params.mimeType || '') ||
    (/\.(jpe?g|png|webp|heic|heif|avif)$/i.test(params.fileName) && !/\.gif$/i.test(params.fileName));

  let payloadBlob: Blob = params.file;
  let payloadMime = params.mimeType || 'application/octet-stream';
  let payloadName = params.fileName;
  const mode: MediaQualityMode = params.qualityMode ?? 'standard';
  let hybridError: string | undefined;

  if (isStaticRasterImage) {
    try {
      const hybrid = await uploadImageHybrid({
        file: params.file,
        purpose: 'chat',
        mode,
        threadId: params.threadId,
      });

      if (hybrid.processed?.blob) {
        payloadBlob = hybrid.processed.blob;
        payloadMime = hybrid.processed.contentType;
        payloadName = params.fileName.replace(/\.[^.]+$/, '') + `.${hybrid.processed.ext}`;
      }

      if (hybrid.ok && hybrid.objectKey) {
        const localPreview = await blobToPersistentPreviewUrl(payloadBlob);
        return {
          ok: true,
          path: `${R2_CHAT_KEY_PREFIX}${hybrid.objectKey}`,
          previewUrl: localPreview,
          size: payloadBlob.size,
          mimeType: payloadMime,
          mode,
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
    const safeName = payloadName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${params.threadId}/${params.userId}/${Date.now()}_${safeName}`;
    const { error } = await supabase.storage
      .from('chat-media')
      .upload(storagePath, payloadBlob, {
        contentType: payloadMime,
        upsert: false,
      });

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

    const { data: signed } = await supabase.storage
      .from('chat-media')
      .createSignedUrl(storagePath, 3600);

    return {
      ok: true,
      path: storagePath,
      previewUrl: signed?.signedUrl || '',
      size: payloadBlob.size,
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

export async function getChatMediaSignedUrl(
  pathOrUrl: string,
  options?: { preferThumb?: boolean }
): Promise<string> {
  if (!pathOrUrl) return '';
  if (pathOrUrl.startsWith('blob:') || pathOrUrl.startsWith('data:') || pathOrUrl.startsWith('http')) {
    return pathOrUrl;
  }
  if (pathOrUrl.startsWith(R2_CHAT_KEY_PREFIX) || pathOrUrl.startsWith('chat/')) {
    const proxied = await resolvePrivateChatMediaUrl(pathOrUrl, options);
    if (proxied) return proxied;
  }
  if (!isSupabaseConfigured || !supabase) return pathOrUrl;
  try {
    const { data } = await supabase.storage.from('chat-media').createSignedUrl(pathOrUrl, 3600);
    return data?.signedUrl || pathOrUrl;
  } catch {
    return pathOrUrl;
  }
}

export async function consumeChatMediaViewRemote(messageId: string): Promise<{
  allowed: boolean;
  viewCount?: number;
  maxViews?: number | null;
}> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)
  ) {
    return { allowed: true };
  }

  try {
    const { data, error } = await supabase.rpc('consume_chat_media_view_v10', {
      p_message_id: messageId,
    });
    if (error || !data || typeof data !== 'object') {
      return { allowed: true };
    }
    const row = data as { allowed?: boolean; view_count?: number; max_views?: number | null };
    return {
      allowed: row.allowed !== false,
      viewCount: row.view_count,
      maxViews: row.max_views,
    };
  } catch {
    return { allowed: true };
  }
}

export function formatFileSizeLabel(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
