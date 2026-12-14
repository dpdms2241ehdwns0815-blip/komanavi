import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import type { ChatMediaType } from '@/types/komanavi';

export interface RecentChatFileRecord {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  mediaType: ChatMediaType;
  mediaUrl?: string;
  addedAtIso: string;
}

const RECENT_CHAT_FILES_KEY = 'komanavi_recent_chat_files_v1';
const MAX_RECENT_FILES = 18;

export function loadRecentChatFiles(): RecentChatFileRecord[] {
  const list = readCachedJson<RecentChatFileRecord[]>(RECENT_CHAT_FILES_KEY, []);
  return Array.isArray(list) ? list.filter((x) => Boolean(x && x.name)) : [];
}

export function recordRecentChatFile(entry: Omit<RecentChatFileRecord, 'id' | 'addedAtIso'>): void {
  const cleanName = entry.name.trim();
  if (!cleanName) return;
  const safeUrl =
    entry.mediaUrl && entry.mediaUrl.length <= 240_000 && !entry.mediaUrl.startsWith('blob:')
      ? entry.mediaUrl
      : undefined;
  const prev = loadRecentChatFiles();
  const filtered = prev.filter(
    (item) => !(item.name === cleanName && item.size === entry.size)
  );
  const next: RecentChatFileRecord[] = [
    {
      id: `rf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      size: entry.size,
      mimeType: entry.mimeType || 'application/octet-stream',
      mediaType: entry.mediaType,
      ...(safeUrl ? { mediaUrl: safeUrl } : {}),
      addedAtIso: new Date().toISOString(),
    },
    ...filtered,
  ].slice(0, MAX_RECENT_FILES);
  writeCachedJson(RECENT_CHAT_FILES_KEY, next, { debounceMs: 120 });
}

export function clearRecentChatFiles(): void {
  writeCachedJson(RECENT_CHAT_FILES_KEY, []);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(RECENT_CHAT_FILES_KEY);
    } catch {
      // Ignore storage failures
    }
  }
}

export function getFileExtensionBadge(filename: string): { label: string; bg: string; fg: string } {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return { label: 'PDF', bg: '#FFEEEE', fg: '#BC1B2A' };
  if (['doc', 'docx'].includes(ext)) return { label: 'DOC', bg: '#E8F3FF', fg: '#3182F6' };
  if (['xls', 'xlsx', 'csv'].includes(ext)) return { label: 'XLS', bg: '#F0FAF6', fg: '#027648' };
  if (['ppt', 'pptx'].includes(ext)) return { label: 'PPT', bg: '#FFF3E0', fg: '#4E5968' };
  if (['zip', 'rar', '7z'].includes(ext)) return { label: 'ZIP', bg: '#FFF9E7', fg: '#4E5968' };
  if (['mp3', 'm4a', 'wav', 'webm', 'ogg'].includes(ext)) return { label: 'AUD', bg: '#F9F0FC', fg: '#8222A2' };
  if (['png', 'jpg', 'jpeg', 'webp', 'heic'].includes(ext)) return { label: 'IMG', bg: '#E8F3FF', fg: '#3182F6' };
  return { label: ext ? ext.slice(0, 3).toUpperCase() : 'FILE', bg: '#F2F4F6', fg: '#333D4B' };
}
