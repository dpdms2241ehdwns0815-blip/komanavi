export type FleaPostStatus = '募集中' | '取引中' | '取引完了';

const COURSE_TAG_MARKER_RE = /(?:\r?\n)*\[講義:([^\]]{1,40})\]\s*$/;

export function sanitizeCourseTagLabel(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[\[\]\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function extractCourseTagFromBody(body: string): { cleanBody: string; courseTag?: string } {
  const source = body ?? '';
  const match = source.match(COURSE_TAG_MARKER_RE);
  if (!match) {
    return { cleanBody: source };
  }
  const tag = sanitizeCourseTagLabel(match[1]);
  const cleanBody = source.slice(0, match.index ?? source.length).trimEnd();
  return tag ? { cleanBody, courseTag: tag } : { cleanBody };
}

export function encodeCourseTagIntoBody(body: string, courseTag?: string | null): string {
  const { cleanBody } = extractCourseTagFromBody(body);
  const tag = sanitizeCourseTagLabel(courseTag);
  if (!tag) return cleanBody;
  return cleanBody ? `${cleanBody}\n\n[講義:${tag}]` : `[講義:${tag}]`;
}

export function normalizeFleaPostStatus(raw?: string | null): FleaPostStatus {
  if (raw === '取引完了' || raw === '手渡し完了') return '取引完了';
  if (raw === '取引中') return '取引中';
  return '募集中';
}

export function cycleFleaPostStatus(current?: string | null): FleaPostStatus {
  const normalized = normalizeFleaPostStatus(current);
  if (normalized === '募集中') return '取引中';
  if (normalized === '取引中') return '取引完了';
  return '募集中';
}
