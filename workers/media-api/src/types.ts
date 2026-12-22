export type MediaPurpose = 'avatar' | 'board' | 'chat' | 'course_note';
export type MediaQualityMode = 'standard' | 'hd';
export type BucketKind = 'public' | 'chat_private';

export interface R2ObjectLike {
  body: ReadableStream | ArrayBuffer | Uint8Array | null;
  httpMetadata?: { contentType?: string; cacheControl?: string };
  size?: number;
  etag?: string;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  head?(key: string): Promise<{ size?: number; etag?: string } | null>;
  put?(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface MediaApiEnv {
  SUPABASE_URL: string;
  SUPABASE_JWKS_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_JWT_ISSUER?: string;
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_BUCKET_MEDIA: string;
  R2_BUCKET_CHAT_PRIVATE: string;
  CHAT_MEDIA_TTL_DAYS?: string;
  R2_PUBLIC_MEDIA_URL?: string;
  ALLOWED_ORIGINS?: string;
  SES_SNS_TOPIC_ARN?: string;
  INTERNAL_CRON_SECRET?: string;
  MODERATE_IMAGE_URL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  CRON_ALERT_WEBHOOK_URL?: string;
  R2_MEDIA?: R2BucketLike;
  R2_CHAT_PRIVATE?: R2BucketLike;
}

export interface PresignRequestBody {
  purpose: MediaPurpose;
  mode: MediaQualityMode;
  contentType: string;
  bytes: number;
  sha256: string;
  width?: number;
  height?: number;
  thumbBytes?: number;
  thumbWidth?: number;
  thumbHeight?: number;
  thumbContentType?: string;
  threadId?: string;
}

export interface MediaAssetRow {
  id: string;
  owner_id: string | null;
  guest_device_hash?: string | null;
  purpose: MediaPurpose;
  mode: MediaQualityMode;
  bucket_kind: BucketKind;
  object_key: string;
  thumb_key: string | null;
  sha256: string;
  bytes: number;
  content_type?: string | null;
  thumb_content_type?: string | null;
  thumb_bytes?: number | null;
  width: number | null;
  height: number | null;
  status: 'pending' | 'attached' | 'deleted' | 'purged';
  thread_id: string | null;
  created_at: string;
}

export interface MediaPurgeQueueRow {
  id: string;
  object_key: string;
  thumb_key: string | null;
  bucket_type: BucketKind;
  storage_bucket?: string | null;
  created_at: string;
}
