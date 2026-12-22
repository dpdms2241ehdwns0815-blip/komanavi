export const HOUR_MS = 3_600_000;
export const DEFAULT_REPORT_THRESHOLD = 3;

export function timeDecay(ageHours: number, gravity: number, offsetHours = 2): number {
  return 1 / Math.pow(Math.max(0, ageHours) + offsetHours, gravity);
}

export function count(value?: number | null): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function logNorm(value: number): number {
  return Math.log1p(count(value));
}

export function timestamp(value?: string | null): number | undefined {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? ms : undefined;
}

export function normalizeMatch(value?: string | null): string {
  return value?.normalize('NFKC').trim().toLowerCase() ?? '';
}

export function matchesValue(left?: string | null, right?: string | null): boolean {
  const key = normalizeMatch(left);
  return Boolean(key && key !== '在学生' && key === normalizeMatch(right));
}

export function matchesYear(left?: string, right?: string): boolean {
  const year = (value?: string) => normalizeMatch(value).replace(/^(\d)[年回]生$/, '$1');
  return matchesValue(year(left), year(right));
}

export interface RankingSafetyOptions {
  blockedUserIds?: ReadonlySet<string>;
  excludedIds?: ReadonlySet<string>;
  reportThreshold?: number;
}

export function isRankable(item: {
  id: string;
  authorId?: string | null;
  reportsCount?: number;
  blinded?: boolean;
  deleted?: boolean;
  hidden?: boolean;
}, options: RankingSafetyOptions = {}): boolean {
  return !item.blinded && !item.deleted && !item.hidden
    && !options.excludedIds?.has(item.id)
    && !(item.authorId && options.blockedUserIds?.has(item.authorId))
    && count(item.reportsCount) < (options.reportThreshold ?? DEFAULT_REPORT_THRESHOLD);
}

type DiversityKey<T> = (item: T) => string | null | undefined;

/** Keep the score order except where an alternative can break a run of three. */
export function diversify<T>(items: readonly T[], keys: readonly DiversityKey<T>[], preceding: readonly T[] = []): T[] {
  const pending = [...items];
  const ranked = preceding.slice(-2);
  const offset = ranked.length;
  while (pending.length) {
    const last = ranked.at(-1);
    const previous = ranked.at(-2);
    const repeated = last !== undefined && previous !== undefined
      ? keys.map((key) => key(last) === key(previous) ? key(last) : undefined)
      : [];
    let index = 0;
    if (repeated.some(Boolean)) {
      index = pending.findIndex((item) => repeated.every((value, i) => !value || keys[i](item) !== value));
      if (index === -1) {
        index = pending.findIndex((item) => repeated.some((value, i) => Boolean(value) && keys[i](item) !== value));
      }
    }
    ranked.push(pending.splice(Math.max(0, index), 1)[0]);
  }
  return ranked.slice(offset);
}

export function normalizeSlotLabel(value: string): string {
  return normalizeMatch(value).replace(/曜日?|\s+/g, '');
}
