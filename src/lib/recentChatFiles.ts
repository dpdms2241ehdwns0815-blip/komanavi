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

export function getFileExtensionBadge(filename: string): { label: string; bg: string; fg: string } {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return { label: 'PDF', bg: '#FEE2E2', fg: '#B91C1C' };
  if (['doc', 'docx'].includes(ext)) return { label: 'DOC', bg: '#DBEAFE', fg: '#1D4ED8' };
  if (['xls', 'xlsx', 'csv'].includes(ext)) return { label: 'XLS', bg: '#DCFCE7', fg: '#15803D' };
  if (['ppt', 'pptx'].includes(ext)) return { label: 'PPT', bg: '#FFEDD5', fg: '#C2410C' };
  if (['zip', 'rar', '7z'].includes(ext)) return { label: 'ZIP', bg: '#FEF3C7', fg: '#B45309' };
  if (['mp3', 'm4a', 'wav', 'webm', 'ogg'].includes(ext)) return { label: 'AUD', bg: '#EDE9FE', fg: '#6D28D9' };
  if (['png', 'jpg', 'jpeg', 'webp', 'heic'].includes(ext)) return { label: 'IMG', bg: '#E0F2FE', fg: '#0369A1' };
  return { label: ext ? ext.slice(0, 3).toUpperCase() : 'FILE', bg: '#F4F4F5', fg: '#3F3F46' };
}
