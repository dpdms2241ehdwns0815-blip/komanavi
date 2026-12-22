import { MIN_CAMPUS_GROUP_MEMBERS, type CampusGroupRoom, type ClubMeetupSchedule, type RankedCampusGroup } from '../campusGroups.constants.ts';
import {
  count, diversify, HOUR_MS, isRankable, logNorm, matchesValue, matchesYear,
  normalizeMatch, normalizeSlotLabel, timeDecay, timestamp, type RankingSafetyOptions,
} from './scoringUtils.ts';

const JST_OFFSET = 9 * HOUR_MS;
const WEEKDAYS = '日月火水木金土';
const CLOCK_RANGE = /(\d{1,2}:\d{2})(?:\s*[〜~]\s*(\d{1,2}:\d{2}))?/;

export interface GroupRankingContext extends RankingSafetyOptions {
  isGuest?: boolean;
  gender?: string;
  campus?: string;
  faculty?: string;
  year?: string;
  freeSlotLabels?: readonly string[];
  classHours?: ReadonlyArray<readonly [string, string]>;
  interestTags?: readonly string[];
  recentPurposeCategories?: ReadonlySet<string>;
  hostProfiles?: ReadonlyMap<string, { gender?: string; faculty?: string; year?: string }>;
}

export function isGroupRankable(room: CampusGroupRoom, context: GroupRankingContext = {}): boolean {
  if (!isRankable({
    id: room.id, authorId: room.hostUserId, reportsCount: room.reportCount, blinded: room.isBlinded, deleted: room.deleted,
  }, context)) return false;
  const minimum = room.genderPolicy === 'same_gender' ? 2 : MIN_CAMPUS_GROUP_MEMBERS;
  const hasCapacity = Boolean(room.isUnlimited) || room.maxMembers === 0 || room.maxMembers >= minimum;
  if (!hasCapacity || (room.minMembers ?? minimum) < minimum) return false;
  if (room.genderPolicy !== 'same_gender') return true;
  if (context.isGuest) return false;
  if (room.joined || room.isHost) return true;
  if (room.sameGenderEligible !== undefined) return room.sameGenderEligible;
  const hostGender = room.hostGender ?? context.hostProfiles?.get(room.hostUserId ?? '')?.gender;
  return (context.gender === '男性' || context.gender === '女性') && context.gender === hostGender;
}

export function isGroupRecruiting(room: CampusGroupRoom, nowMs: number): boolean {
  const archiveAt = timestamp(room.autoArchiveAt);
  const expires = archiveAt ?? (room.autoArchiveHours > 0 ? (timestamp(room.createdAt) ?? nowMs) + count(room.autoArchiveHours) * HOUR_MS : undefined);
  return !room.archived && !room.recruitmentClosed
    && !(expires !== undefined && nowMs >= expires)
    && (Boolean(room.isUnlimited) || room.maxMembers === 0 || room.memberNames.length < room.maxMembers);
}

export function computeGroupPopularScore(room: CampusGroupRoom, nowMs: number): number {
  const openedAt = timestamp(room.createdAt) ?? nowMs - 24 * HOUR_MS;
  const messageTimes = room.messages.filter((message) => message.msgType !== 'bot_welcome')
    .map((message) => timestamp(message.createdAtIso) ?? -Infinity)
    .filter((sentAt) => sentAt <= nowMs);
  const isRecent = (date: number) => date > nowMs - 24 * HOUR_MS && date <= nowMs;
  const localJoins = room.hasAuthoritativeMembership ? 0 : room.members?.filter((member) =>
    member.role !== 'manager' && isRecent(timestamp(member.joinedAt) ?? -Infinity)
  ).length ?? 0;
  const joins = room.recentJoins24h ?? localJoins;
  const messages = room.recentMessages24h ?? messageTimes.filter(isRecent).length;
  const lastActivity = Math.max(openedAt, timestamp(room.lastActivityAt) ?? -Infinity, ...messageTimes);
  const members = room.memberNames.length;
  const activity = count(joins) * 4 + count(messages) * 0.8 + members * 1.2 + count(room.interestCount) * 1.5;
  const ratio = !room.isUnlimited && room.maxMembers > 0 ? members / room.maxMembers : 0;
  const multiplier = !isGroupRecruiting(room, nowMs) ? 0.05 : ratio >= 0.5 ? 1.2 : 1;
  return (activity + 1) * multiplier * timeDecay((nowMs - lastActivity) / HOUR_MS, 1.1, 4);
}

function scheduleDay(schedule: ClubMeetupSchedule, room: CampusGroupRoom): string | undefined {
  const month = Number(normalizeMatch(schedule.dateMonth).replace(/月$/, ''));
  const day = Number(normalizeMatch(schedule.dateDay).replace(/日$/, ''));
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const created = timestamp(schedule.createdAt) ?? timestamp(room.createdAt);
  if (created === undefined) return undefined;
  const createdJst = new Date(created + JST_OFFSET);
  const year = createdJst.getUTCFullYear() + Number(createdJst.getUTCMonth() === 11 && month === 1);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : undefined;
}

function datedEvent(day: string, timeLabel: string, ended: boolean) {
  const [, start, end] = normalizeMatch(timeLabel).match(CLOCK_RANGE) ?? [];
  const startsAt = timestamp(`${day}T${(start ?? '23:59').padStart(5, '0')}:00+09:00`);
  const endsAt = end ? timestamp(`${day}T${end.padStart(5, '0')}:00+09:00`) : undefined;
  return startsAt === undefined ? [] : [{ startsAt, endsAt: Math.max(startsAt, endsAt ?? startsAt), ended, hasTime: Boolean(start) }];
}

function scheduleDates(room: CampusGroupRoom) {
  const events = (room.schedules ?? []).flatMap((schedule) => {
    const day = scheduleDay(schedule, room);
    return day ? datedEvent(day, schedule.timeLabel, schedule.status === 'ended') : [];
  });
  const single = normalizeMatch(room.scheduleLabel).match(/^(\d{4})[/-](\d{2})[/-](\d{2})(?:\([日月火水木金土]\))?(.*)$/);
  if (single) {
    const [, year, month, day, time] = single;
    events.push(...datedEvent(`${year}-${month}-${day}`, time, false));
  }
  return events;
}

function recurringSlots(label: string, classHours: GroupRankingContext['classHours']): Set<string> {
  const schedule = normalizeSlotLabel(label);
  const periods = new Set<string>();
  for (const match of schedule.matchAll(/([日月火水木金土](?:[・、/][日月火水木金土])*)(\d{1,2})限/g)) {
    for (const day of match[1].match(/[日月火水木金土]/g) ?? []) periods.add(`${day}${match[2]}限`);
  }
  const weekly = schedule.match(/^毎(週([日月火水木金土・]+)|日)(\d{2}:\d{2})[〜~]?(\d{2}:\d{2})?/);
  if (weekly) {
    const [, , days = WEEKDAYS, time, endTime] = weekly;
    classHours?.forEach(([start, end], i) => {
      if (time < end && (endTime ? endTime > start : time >= start)) {
        for (const day of days.replaceAll('・', '')) periods.add(`${day}${i + 1}限`);
      }
    });
  }
  return periods;
}

function matchedFreeSlots(periods: Set<string>, upcoming: ReturnType<typeof scheduleDates>, context: GroupRankingContext): string[] {
  for (const event of upcoming) {
    if (!event.hasTime) continue;
    const date = new Date(event.startsAt + JST_OFFSET);
    const time = date.toISOString().slice(11, 16);
    const endTime = new Date(event.endsAt + JST_OFFSET).toISOString().slice(11, 16);
    context.classHours?.forEach(([start, end], i) => {
      if (time < end && (time === endTime ? time >= start : endTime > start)) periods.add(`${WEEKDAYS[date.getUTCDay()]}${i + 1}限`);
    });
  }
  return (context.freeSlotLabels ?? []).filter((label) => periods.has(normalizeSlotLabel(label)));
}

function matchedInterestTags(room: CampusGroupRoom, tags: readonly string[] = []): string[] {
  const searchable = normalizeMatch(`${room.title} ${room.description} ${room.category} ${room.purposeCategory ?? ''}`);
  return tags.filter((tag) => normalizeMatch(tag).split(/[・/\s]+/).some((word) => word.length >= 2 && searchable.includes(word)));
}

export function sortGroupsByPopular(rooms: readonly CampusGroupRoom[], nowMs: number, context: GroupRankingContext = {}): RankedCampusGroup[] {
  return rankGroups(rooms, nowMs, context, 'popular');
}

export function sortGroupsByRecommended(rooms: readonly CampusGroupRoom[], nowMs: number, context: GroupRankingContext = {}): RankedCampusGroup[] {
  return rankGroups(rooms, nowMs, context, 'recommended');
}

export function sortGroupsByLatest(rooms: readonly CampusGroupRoom[], nowMs: number, context: GroupRankingContext = {}): RankedCampusGroup[] {
  return rankGroups(rooms, nowMs, context, 'latest');
}

function rankGroups(rooms: readonly CampusGroupRoom[], nowMs: number, context: GroupRankingContext, mode: 'popular' | 'recommended' | 'latest'): RankedCampusGroup[] {
  const hasFaculty = Boolean(normalizeMatch(context.faculty) && normalizeMatch(context.faculty) !== '在学生');
  const personalized = !context.isGuest && Boolean(context.freeSlotLabels?.length || context.campus || hasFaculty
    || context.year || context.interestTags?.length || context.recentPurposeCategories?.size);
  const items = rooms.filter((room) => isGroupRankable(room, context)).map((group) => {
    const popular = computeGroupPopularScore(group, nowMs);
    const created = timestamp(group.createdAt) ?? 0;
    const dates = scheduleDates(group);
    const upcoming = dates.filter(({ endsAt, ended }) => !ended && endsAt >= nowMs);
    const imminent = upcoming.some(({ startsAt }) => startsAt - nowMs <= 48 * HOUR_MS);
    const recurring = recurringSlots(group.scheduleLabel, context.classHours);
    const hasRecurringSchedule = recurring.size > 0 || /^毎[日週]/.test(normalizeMatch(group.scheduleLabel));
    const past = dates.length > 0 && upcoming.length === 0 && !hasRecurringSchedule;
    const recruiting = isGroupRecruiting(group, nowMs) && (mode !== 'recommended' || !past);
    const freeSlots = personalized ? matchedFreeSlots(recurring, upcoming, context) : [];
    const tags = personalized ? matchedInterestTags(group, context.interestTags) : [];
    const host = context.hostProfiles?.get(group.hostUserId ?? '');
    const campus = normalizeMatch(context.campus).replace(/キャンパス$/, '');
    const campusMatch = campus && (matchesValue(campus, normalizeMatch(group.campus).replace(/キャンパス$/, ''))
      || normalizeMatch(group.campusSpot).includes(campus));
    const interestsMatch = tags.length || context.recentPurposeCategories?.has(group.purposeCategory ?? group.category);
    const personalScore = (freeSlots.length ? 4 : 0) + (campusMatch ? 2.5 : 0)
      + (matchesValue(context.faculty, group.hostFaculty ?? host?.faculty) ? 1.8 : 0)
      + (matchesYear(context.year, group.hostYear ?? host?.year) ? 1 : 0) + (interestsMatch ? 2 : 0);
    let score = mode === 'latest' ? created : popular;
    if (mode === 'recommended' && personalized) {
      score = (personalScore + (imminent ? 1.5 : 0) + logNorm(popular) * 1.5) * (recruiting ? 1 : 0.05);
    }
    return { group, matchedFreeSlots: freeSlots, matchedTags: tags, score, recruiting, imminent, created };
  });
  items.sort((a, b) => {
    if (mode === 'latest') return b.created - a.created || a.group.id.localeCompare(b.group.id);
    return Number(b.recruiting) - Number(a.recruiting)
      || (mode === 'recommended' && !personalized ? Number(b.imminent) - Number(a.imminent) : 0)
      || b.score - a.score || b.created - a.created || a.group.id.localeCompare(b.group.id);
  });
  const byHost = (item: typeof items[number]) => item.group.hostUserId || item.group.hostName;
  if (mode === 'latest') return items;
  const open = diversify(items.filter((item) => item.recruiting), [byHost]);
  const closed = diversify(items.filter((item) => !item.recruiting), [byHost], open);
  return [...open, ...closed];
}
