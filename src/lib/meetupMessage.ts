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
