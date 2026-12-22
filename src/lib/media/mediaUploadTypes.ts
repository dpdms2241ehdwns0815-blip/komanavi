'use client';

import type { ProcessedImageResult } from '@/lib/media/imageProcessor';
export const MEDIA_API_BASE = (process.env.NEXT_PUBLIC_MEDIA_API_BASE_URL ?? '').replace(/\/+$/, '');

export const R2_PUBLIC_MEDIA_BASE = (process.env.NEXT_PUBLIC_R2_PUBLIC_MEDIA_URL ?? '').replace(/\/+$/, '');

export const R2_CHAT_KEY_PREFIX = 'r2chat:';

export interface HybridUploadOutcome {
  ok: boolean;
  via: 'r2-worker' | 'fallback-needed';
  nsfwBlocked?: boolean;
  assetId?: string;
  deduplicated?: boolean;
  publicUrl?: string;
  thumbUrl?: string;
  objectKey?: string;
  thumbKey?: string;
  bucketKind?: 'public' | 'chat_private';
  processed?: ProcessedImageResult;
  error?: string;
}

export const NSFW_BLOCKED_MESSAGE_JA =
  '性的な表現・露出を含む不適切な画像が検出されたためアップロードできません。';

export const MODERATION_UNAVAILABLE_MESSAGE_JA =
  '画像の安全性チェックに失敗しました。通信環境を確認して再試行してください。';

export interface PresignResponse {
  ok: boolean;
  deduplicated?: boolean;
  moderationChecked?: boolean;
  is_nsfw?: boolean;
  assetId?: string;
  bucketKind?: 'public' | 'chat_private';
  objectKey?: string;
  thumbKey?: string;
  uploadUrl?: string;
  thumbUploadUrl?: string;
  publicUrl?: string;
  thumbUrl?: string;
  error?: string;
}

export const GUEST_BOARD_MAIN_CAP_BYTES = 163_840;

export const GUEST_BOARD_THUMB_CAP_BYTES = 32_768;

export const MAX_PRIVATE_CHAT_BLOB_CACHE = 600;

export const SUPABASE_CHAT_KEY_PREFIX = 'sbchat:';

export const SUPABASE_CHAT_DISK_PREFIX = 'sbchat/';
