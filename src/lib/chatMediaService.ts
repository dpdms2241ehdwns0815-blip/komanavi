'use client';

import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024; // 10MB

export async function uploadChatMediaFile(params: {
  threadId: string;
  userId?: string | null;
  file: Blob;
  fileName: string;
  mimeType: string;
}): Promise<{ ok: boolean; path?: string; previewUrl: string; size: number; error?: string }> {
  if (params.file.size > MAX_CHAT_FILE_BYTES) {
    return {
      ok: false,
      previewUrl: '',
      size: params.file.size,
      error: 'ファイルサイズは10MB以下にしてください。',
    };
  }

  const localUrl = URL.createObjectURL(params.file);

  if (!isSupabaseConfigured || !supabase || !params.userId) {
    return { ok: true, previewUrl: localUrl, size: params.file.size };
  }

  try {
    const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${params.threadId}/${params.userId}/${Date.now()}_${safeName}`;
    const { error } = await supabase.storage
      .from('chat-media')
      .upload(storagePath, params.file, {
        contentType: params.mimeType || 'application/octet-stream',
        upsert: false,
      });

    if (error) {
      return { ok: true, previewUrl: localUrl, size: params.file.size };
    }

    const { data: signed } = await supabase.storage
      .from('chat-media')
      .createSignedUrl(storagePath, 3600);

    return {
      ok: true,
      path: storagePath,
      previewUrl: signed?.signedUrl || localUrl,
      size: params.file.size,
    };
  } catch {
    return { ok: true, previewUrl: localUrl, size: params.file.size };
  }
}

export async function getChatMediaSignedUrl(pathOrUrl: string): Promise<string> {
  if (!pathOrUrl) return '';
  if (pathOrUrl.startsWith('blob:') || pathOrUrl.startsWith('data:') || pathOrUrl.startsWith('http')) {
    return pathOrUrl;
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
