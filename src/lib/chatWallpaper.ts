'use client';

import { processImageForUpload } from '@/lib/media/imageProcessor';

export const CHAT_BACKGROUNDS = {
  grid: '方眼',
  sky: '空',
  mint: 'ミント',
  cream: 'クリーム',
  plain: '無地',
} as const;

export function backgroundName(value: string | null) {
  return value && Object.hasOwn(CHAT_BACKGROUNDS, value) ? CHAT_BACKGROUNDS[value as keyof typeof CHAT_BACKGROUNDS] : value ? '写真' : '方眼';
}

export function getChatWallpaperSystemColors(value: string | null): { topColor: string; bottomColor: string } {
  switch (value) {
    case 'sky':
      return { topColor: '#FFFFFF', bottomColor: '#E5F1FC' };
    case 'mint':
      return { topColor: '#FFFFFF', bottomColor: '#E3F3ED' };
    case 'cream':
      return { topColor: '#FFFFFF', bottomColor: '#FAF2E6' };
    case 'plain':
      return { topColor: '#FFFFFF', bottomColor: '#FFFFFF' };
    default:
      return { topColor: '#FFFFFF', bottomColor: '#F6F9FC' };
  }
}

const WALLPAPER_PREFIX = 'komanavi_chat_wallpaper_v1';

export function buildChatWallpaperStorageKey(userScope: string, roomId: string): string {
  const safeUser = (userScope || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeRoom = (roomId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${WALLPAPER_PREFIX}_${safeUser}_${safeRoom}`;
}

export function loadChatWallpaper(userScope: string, roomId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(buildChatWallpaperStorageKey(userScope, roomId));
    return val && (val.startsWith('data:image/') || Object.hasOwn(CHAT_BACKGROUNDS, val)) ? val : null;
  } catch {
    return null;
  }
}

export function saveChatWallpaper(userScope: string, roomId: string, dataUrl: string | null): boolean {
  if (typeof window === 'undefined') return false;
  const key = buildChatWallpaperStorageKey(userScope, roomId);
  try {
    if (!dataUrl) {
      window.localStorage.removeItem(key);
      return true;
    }
    window.localStorage.setItem(key, dataUrl);
    return true;
  } catch {
    return false;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('壁紙画像の読み込みに失敗しました'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Optimizes an uploaded user wallpaper image into a lightweight Data URL so
 * per-room chat backgrounds load instantaneously and fit safely in localStorage.
 */
export async function processChatWallpaperFile(file: File): Promise<string> {
  const compressed = await processImageForUpload(file, 'chat', 'standard');
  const dataUrl = await blobToDataUrl(compressed.blob);
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('画像ファイルを選択してください');
  }
  return dataUrl;
}
