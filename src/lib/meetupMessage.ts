export const MEETUP_PRESET_SPOTS = [
  '中央図書館前',
  '正門前',
  '生協カフェ前',
  '学生会館ラウンジ',
  '芝生広場',
] as const;

export interface ParsedMeetupMessage {
  label: string;
  lat?: number;
  lng?: number;
}

export function buildMeetupText(label: string, coords?: [number, number] | null): string {
  const cleanLabel = label.trim().replace(/[|\[\]]/g, ' ').trim();
  if (coords && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
    return `[MEETUP|${cleanLabel}|${coords[0].toFixed(5)}|${coords[1].toFixed(5)}]`;
  }
  return `[MEETUP|${cleanLabel}]`;
}

export function parseMeetupText(text: string): ParsedMeetupMessage | null {
  if (!text.startsWith('[MEETUP|') || !text.endsWith(']')) return null;
  const parts = text.slice(8, -1).split('|');
  const label = (parts[0] ?? '').trim();
  if (!label) return null;
  const lat = parts[1] !== undefined ? Number(parts[1]) : NaN;
  const lng = parts[2] !== undefined ? Number(parts[2]) : NaN;
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { label, lat, lng };
  }
  return { label };
}

export function formatMeetupPreview(text: string): string {
  const meetup = parseMeetupText(text);
  if (meetup) {
    return `[場所] 待ち合わせ場所: ${meetup.label}`;
  }
  return text;
}

export type ChatListMediaIcon = 'camera' | 'video' | 'mic' | 'paperclip' | 'pin';

export interface ChatListMediaPreview {
  icon: ChatListMediaIcon;
  label: string;
  text: string;
}

/** Resolve a media icon and a single preview line for both inboxes. */
export function getChatListMediaPreview(msg?: {
  text?: string;
  type?: string;
  mediaType?: string;
  fileName?: string;
  voiceDurationSec?: number;
} | null): ChatListMediaPreview | null {
  if (!msg) return null;
  const trimmed = (msg.text ?? '').trim();
  const meetup = parseMeetupText(trimmed);

  if (meetup || msg.mediaType === 'location' || trimmed.startsWith('[位置情報]') || trimmed.startsWith('[場所]')) {
    const spotText = meetup
      ? meetup.label
      : trimmed.replace(/^\[(位置情報|場所)\]\s*(待ち合わせ場所:\s*)?/, '').trim() || '位置情報を共有しました';
    return { icon: 'pin', label: '位置情報', text: spotText };
  }

  const isPhotoPlaceholder = /^\[写真(?:\s+\d+枚)?\](?:\s+.*)?$/.test(trimmed);
  if (msg.type === 'onetime' || msg.mediaType === 'image' || isPhotoPlaceholder) {
    const labelText =
      trimmed && !isPhotoPlaceholder && !['メディアを送信しました', '写真を送信しました'].includes(trimmed)
        ? trimmed
        : '写真';
    return { icon: 'camera', label: '写真', text: labelText };
  }

  if (msg.mediaType === 'video' || trimmed.startsWith('[動画]')) {
    const labelText =
      trimmed && !trimmed.startsWith('[動画]') && !['メディアを送信しました', '動画を送信しました'].includes(trimmed)
        ? trimmed
        : '動画';
    return { icon: 'video', label: '動画', text: labelText };
  }

  if (msg.mediaType === 'audio' || trimmed.startsWith('[音声]') || trimmed.startsWith('[ボイス]')) {
    return {
      icon: 'mic',
      label: 'ボイス',
      text: msg.voiceDurationSec ? `ボイスメッセージ (${msg.voiceDurationSec}秒)` : '音声メッセージ',
    };
  }

  if (msg.mediaType === 'file' || trimmed.startsWith('[ファイル]')) {
    const fileLabel =
      msg.fileName || trimmed.replace(/^\[ファイル\]\s*/, '').trim() || 'ファイルを送信しました';
    return { icon: 'paperclip', label: 'ファイル', text: fileLabel };
  }

  return null;
}
