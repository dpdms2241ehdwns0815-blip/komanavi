import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFeedPopularScore, sortFeedByPopular, sortFeedByRecommended } from '../ranking/feedRanking.ts';
import { computeGroupPopularScore, sortGroupsByPopular, sortGroupsByRecommended } from '../ranking/groupRanking.ts';
import { computeHotScore, countBoardActiveUsers, evaluateBoardPopularPost, evaluateGlobalHotPromotion, recordHotPromotions, sortBoardPopularPosts, sortGlobalHotPosts } from '../ranking/boardHotRanking.ts';
import { diversify, HOUR_MS, timeDecay } from '../ranking/scoringUtils.ts';

const now = Date.parse('2026-12-22T03:00:00Z');
const date = (hours) => new Date(now + hours * HOUR_MS).toISOString();
const ids = (items) => items.map((item) => item.id ?? item.group.id);

function feed(id, overrides = {}) {
  return { id, authorId: id, authorFaculty: '', authorYear: '', tags: [], comments: [], createdAtIso: date(-4), ...overrides };
}

function group(id, overrides = {}) {
  return {
    id, hostUserId: id, title: id, campusSpot: '', scheduleLabel: '', genderPolicy: 'mixed_3plus',
    maxMembers: 8, memberNames: ['host'], category: '勉強・試験', autoArchiveHours: 0,
    messages: [], createdAt: date(-5), ...overrides,
  };
}

function post(id, overrides = {}) {
  return { id, authorId: id, board: '何でも板', likes: 5, comments: [], createdAtIso: date(-3), ...overrides };
}

test('feed popular decays with age, adds velocity through hour six, and puts fresh ties first', () => {
  const fresh = feed('fresh', { likeCount: 3, createdAtIso: date(-6) });
  const older = feed('older', { likeCount: 3, createdAtIso: date(-6.01) });
  assert.equal(computeFeedPopularScore(fresh, now), 6.5 * 1.15 * timeDecay(6, 1.35));
  assert.equal(computeFeedPopularScore(older, now), 6.5 * timeDecay(6.01, 1.35));
  const stale = feed('stale', { likeCount: 50, createdAtIso: date(-120) });
  assert.deepEqual(ids(sortFeedByPopular([stale, older, fresh], now)), ['fresh', 'older', 'stale']);
  const sameScore = computeFeedPopularScore(feed('stamp'), now);
  const olderViews = Math.expm1((sameScore / timeDecay(8, 1.35) - 0.5) / 0.6);
  assert.deepEqual(ids(sortFeedByPopular([feed('tie', { createdAtIso: date(-8), views: olderViews }), feed('stamp')], now)), ['stamp', 'tie']);
});

test('feed recommendations use follow, faculty, year, free slots, interests and seen history', () => {
  const plain = feed('plain');
  const follow = feed('follow');
  const faculty = feed('faculty', { authorFaculty: '法学部', authorYear: '２回生' });
  const slot = feed('slot', { freePeriodLabel: '3限空き', tags: ['珈琲'] });
  const combined = feed('combined', { authorFaculty: '法学部', authorYear: '2年生', freePeriodLabel: '3限空き' });
  const context = {
    followingIds: new Set(['follow', 'combined']), faculty: '法学部', year: '2年生',
    weeklyFreeSlotLabels: ['月曜 1限', '火曜 3限'], interestTags: ['珈琲'],
  };
  assert.deepEqual(ids(sortFeedByRecommended([plain, follow, faculty, slot, combined], now, context)), ['combined', 'slot', 'faculty', 'follow', 'plain']);
  assert.deepEqual(ids(sortFeedByRecommended([slot, follow], now, { ...context, seenPostIds: new Set(['slot']) })), ['follow', 'slot']);
  assert.deepEqual(ids(sortFeedByRecommended([plain, slot], now, { currentFreePeriodLabel: '3限空き' })), ['slot', 'plain']);
});

test('feed cold start blends popularity and freshness without generating rows', () => {
  const fresh = feed('fresh', { createdAtIso: date(0) });
  const engaged = feed('engaged', { likeCount: 12, createdAtIso: date(-3) });
  const old = feed('old', { likeCount: 20, createdAtIso: date(-100) });
  const candidates = [old, engaged, fresh];
  const order = ['engaged', 'fresh', 'old'];
  assert.deepEqual(ids(sortFeedByRecommended(candidates, now)), order);
  assert.deepEqual(ids(sortFeedByRecommended(candidates, now, { isGuest: true, followingIds: new Set(['old']) })), order);
  assert.deepEqual(sortFeedByRecommended([], now), []);
});

test('feed ranks only safe posts and interleaves repeated authors when another author is available', () => {
  const strong = [feed('one', { likeCount: 12, authorId: 'same' }), feed('two', { likeCount: 11, authorId: 'same' }), feed('three', { likeCount: 10, authorId: 'same' })];
  const candidates = [...strong, feed('other'), feed('blocked', { likeCount: 100 }), feed('reported', { reportCount: 3 }), feed('blinded', { blinded: true }), feed('deleted', { deleted: true })];
  assert.deepEqual(ids(sortFeedByPopular(candidates, now, { blockedUserIds: new Set(['blocked']) })), ['one', 'two', 'other', 'three']);
});

test('group popular prioritizes recent activity and keeps even highly active full groups below recruiting rooms', () => {
  const quiet = group('quiet', { createdAt: date(-128), memberNames: ['host', 'member'] });
  const active = group('active', { ...quiet, id: 'active', recentJoins24h: 2, recentMessages24h: 16, lastActivityAt: date(-1) });
  const full = group('full', { maxMembers: 3, memberNames: ['a', 'b', 'c'], recentMessages24h: 200_000 });
  assert.ok(computeGroupPopularScore(active, now) > computeGroupPopularScore(quiet, now));
  assert.equal(computeGroupPopularScore(full, now), (1 + 3 * 1.2 + 200_000 * 0.8) * 0.05 * timeDecay(5, 1.1, 4));
  assert.deepEqual(ids(sortGroupsByPopular([full, quiet, active], now)), ['active', 'quiet', 'full']);
});

test('group recommendations match campus, weekly/dated availability, and filter ineligible groups', () => {
  const campus = group('campus', { campusSpot: '衣笠キャンパス' });
  const weekly = group('weekly', { scheduleLabel: '毎週 火・木 13:00〜14:00' });
  const dated = group('dated', { scheduleLabel: '2026/12/22（火） 13:00〜14:00' });
  const expired = group('expired', { scheduleLabel: '2026/12/21（月） 13:00〜14:00', campus: '衣笠' });
  const blocked = group('blocked', { lastActivityAt: date(0), recentMessages24h: 10000 });
  const gender = group('gender', { genderPolicy: 'same_gender', sameGenderEligible: false });
  const smallMixed = group('small', { maxMembers: 2 });
  const groups = [campus, weekly, dated, expired, blocked, gender, smallMixed];
  const context = {
    campus: '衣笠', freeSlotLabels: ['火曜 3限'], blockedUserIds: new Set(['blocked']),
    classHours: [['09:00', '10:30'], ['10:40', '12:10'], ['13:00', '14:30']],
  };
  const ranked = sortGroupsByRecommended(groups, now, context);
  assert.deepEqual(ids(ranked), ['dated', 'weekly', 'campus', 'expired']);
  assert.deepEqual(ranked[0].matchedFreeSlots, ['火曜 3限']);
  assert.deepEqual(ids(sortGroupsByRecommended([campus, dated], now, { isGuest: true })), ['dated', 'campus']);
});

test('board popularity begins at three likes or equivalent weighted engagement, ahead of the independent five-like HOT gate', () => {
  const three = post('three', { likes: 3 });
  const two = post('two', { likes: 2 });
  const discussed = post('discussion', { likes: 0, commentCount: 3, bookmarks: 1 });
  const options = { boardActiveUsers: 1 };
  assert.equal(evaluateBoardPopularPost(three, now, options).isBoardPopular, true);
  assert.equal(evaluateBoardPopularPost(two, now, options).isBoardPopular, false);
  assert.equal(evaluateBoardPopularPost(discussed, now, options).isBoardPopular, true);
  assert.equal(computeHotScore(discussed, now), (3 * 1.5 + 1.2) * timeDecay(3, 1.45));
  assert.equal(evaluateGlobalHotPromotion(post('four', { likes: 4 }), now, options).reason, 'insufficient_likes');
  assert.deepEqual(evaluateGlobalHotPromotion(post('five'), now, options), {
    isBoardPopular: true, isHotPromoted: true, hotScore: 5 * timeDecay(3, 1.45), requiredLikes: 5, reason: 'promoted',
  });
  const stale = post('stale', { createdAtIso: date(-15 * 24) });
  assert.deepEqual(ids(sortBoardPopularPosts([three, stale], now)), ['three']);
  assert.deepEqual(ids(sortBoardPopularPosts([three, stale], now, { popularWindowHours: 'all' })), ['three', 'stale']);
});

test('HOT adjusts to active board size and enforces rate, safety, and board exclusions', () => {
  const options = { boardActiveUsers: 400, universityBaseLikes: 10 };
  assert.equal(evaluateGlobalHotPromotion(post('large'), now, options).requiredLikes, 17);
  assert.equal(evaluateGlobalHotPromotion(post('max'), now, { ...options, boardActiveUsers: 2000 }).requiredLikes, 18);
  assert.equal(evaluateGlobalHotPromotion(post('views', { views: 167 }), now).reason, 'low_engagement_rate');
  assert.equal(evaluateGlobalHotPromotion(post('views', { likes: 6, views: 200 }), now).isHotPromoted, true);
  assert.equal(evaluateGlobalHotPromotion(post('views', { views: 29 }), now).isHotPromoted, true);
  const unsafe = [post('reported', { reports: 3 }), post('blind', { blinded: true }), post('deleted', { deleted: true }), post('blocked')];
  assert.deepEqual(sortGlobalHotPosts(unsafe, now, () => ({ blockedUserIds: new Set(['blocked']) })), []);
  assert.equal(evaluateGlobalHotPromotion(post('market', { board: 'フリマ・譲ります' }), now, {
    excludeBoardTypes: new Set(['フリマ・譲ります']),
  }).reason, 'excluded');
});

test('board activity uses distinct authors and commenters in the last seven days', () => {
  const activity = countBoardActiveUsers([
    post('first', { authorId: 'author', comments: [{ authorId: 'peer', createdAtIso: date(-170) }] }),
    post('repeat', { authorId: 'author' }),
    post('old', { createdAtIso: date(-170), comments: [{ authorId: 'author', createdAtIso: date(-20) }, { authorId: 'recent', createdAtIso: date(-20) }] }),
    post('blinded', { blinded: true }),
  ], now);
  assert.equal(activity.get('何でも板'), 2);
});

test('diversification breaks continuous author and board runs and HOT favors recent promotions', () => {
  assert.deepEqual(diversify(['a', 'a', 'a', 'b'], [(value) => value]), ['a', 'a', 'b', 'a']);
  const hot = [post('one', { likes: 12 }), post('two', { likes: 11 }), post('three', { likes: 10 }), post('other', { board: 'ミニ板' })];
  assert.deepEqual(ids(sortGlobalHotPosts(hot, now, () => ({}))), ['one', 'two', 'other', 'three']);
  const previouslyPromoted = post('older-promotion', { likes: 18, hotPromotedAt: date(-73) });
  const recentPromotion = post('recent-promotion', { createdAtIso: date(-100), hotPromotedAt: date(-2) });
  assert.deepEqual(ids(sortGlobalHotPosts([previouslyPromoted, recentPromotion], now, () => ({}))), ['recent-promotion', 'older-promotion']);
});

test('first observed HOT promotions retain their timestamp through a qualifying or disqualifying refresh', () => {
  const old = post('old', { createdAtIso: date(-80), likes: 4 });
  const fresh = post('fresh', { createdAtIso: date(-2) });
  const before = recordHotPromotions([old, fresh], {}, now, () => ({}));
  assert.deepEqual(before, { old: 0, fresh: now - 2 * HOUR_MS });
  const after = recordHotPromotions([{ ...old, likes: 5 }, fresh], before, now + HOUR_MS, () => ({}));
  assert.deepEqual(after, { old: now + HOUR_MS, fresh: now - 2 * HOUR_MS });
  assert.equal(recordHotPromotions([old, fresh], after, now + 2 * HOUR_MS, () => ({})), after);
});

test('group ranking handles fill-rate boost, unlimited capacity, autoArchiveAt, host diversity, and default faculty cold start', () => {
  const halfFull = group('half', { maxMembers: 4, memberNames: ['a', 'b'] });
  const lowFill = group('low', { maxMembers: 10, memberNames: ['a', 'b'] });
  assert.ok(computeGroupPopularScore(halfFull, now) > computeGroupPopularScore(lowFill, now));

  const unlimited = group('unlimited', { isUnlimited: true, maxMembers: 2, memberNames: ['a', 'b', 'c'] });
  const archivedByTimestamp = group('archived-ts', { autoArchiveHours: 0, autoArchiveAt: date(-1) });
  assert.deepEqual(ids(sortGroupsByPopular([archivedByTimestamp, unlimited], now)), ['unlimited', 'archived-ts']);

  const hostA1 = group('a1', { hostUserId: 'hostA', recentMessages24h: 30 });
  const hostA2 = group('a2', { hostUserId: 'hostA', recentMessages24h: 25 });
  const hostA3 = group('a3', { hostUserId: 'hostA', recentMessages24h: 20 });
  const hostB = group('b1', { hostUserId: 'hostB', recentMessages24h: 10 });
  assert.deepEqual(ids(sortGroupsByPopular([hostA1, hostA2, hostA3, hostB], now)), ['a1', 'a2', 'b1', 'a3']);

  const later = group('later', { recentMessages24h: 10 });
  const imminent = group('imminent', { scheduleLabel: '2026/12/22（火） 18:00〜19:00' });
  assert.deepEqual(ids(sortGroupsByRecommended([later, imminent], now, { faculty: '在学生' })), ['imminent', 'later']);
});

test('multi-key diversify breaks at least one streak when no candidate breaks all keys', () => {
  const items = [
    { id: '1', author: 'A', board: 'X' },
    { id: '2', author: 'A', board: 'X' },
    { id: '3', author: 'A', board: 'X' },
    { id: '4', author: 'B', board: 'X' },
  ];
  assert.deepEqual(
    diversify(items, [(x) => x.author, (x) => x.board]).map((x) => x.id),
    ['1', '2', '4', '3'],
  );
});
