import test from 'node:test';
import assert from 'node:assert/strict';

const {
  cycleFleaPostStatus,
  encodeCourseTagIntoBody,
  extractCourseTagFromBody,
  inferQuestionPostIntent,
  normalizeFleaPostStatus,
  toggleQuestionPostStatus,
} = await import('../boardPostMeta.ts');

const {
  encodeFeedFreePeriodTags,
  extractFeedFreePeriodFromTags,
  resolveCurrentFreePeriodSlot,
  validateCampusFeedPostDraft,
} = await import('../campusFeed.ts');

test('boardPostMeta encodes and extracts courseTag cleanly without polluting body display', () => {
  const encoded = encodeCourseTagIntoBody('中間テストの範囲どこまででしたか？', '憲法I');
  assert.ok(encoded.includes('[講義:憲法I]'));
  const extracted = extractCourseTagFromBody(encoded);
  assert.equal(extracted.cleanBody, '中間テストの範囲どこまででしたか？');
  assert.equal(extracted.courseTag, '憲法I');

  // Re-encoding replaces previous tag cleanly
  const reEncoded = encodeCourseTagIntoBody(encoded, '民法総則');
  const reExtracted = extractCourseTagFromBody(reEncoded);
  assert.equal(reExtracted.cleanBody, '中間テストの範囲どこまででしたか？');
  assert.equal(reExtracted.courseTag, '民法総則');
});

test('boardPostMeta normalizes legacy flea status and toggles question statuses deterministically', () => {
  assert.equal(normalizeFleaPostStatus('手渡し完了'), '取引完了');
  assert.equal(normalizeFleaPostStatus('取引完了'), '取引完了');
  assert.equal(normalizeFleaPostStatus('取引中'), '取引中');
  assert.equal(normalizeFleaPostStatus(undefined), '募集中');

  assert.equal(cycleFleaPostStatus('募集中'), '取引中');
  assert.equal(cycleFleaPostStatus('取引中'), '取引完了');
  assert.equal(cycleFleaPostStatus('取引完了'), '募集中');
  assert.equal(cycleFleaPostStatus('手渡し完了'), '募集中');

  assert.equal(toggleQuestionPostStatus('回答受付中'), '解決済み');
  assert.equal(toggleQuestionPostStatus('解決済み'), '回答受付中');

  assert.equal(inferQuestionPostIntent({ board: '履修・過去問', title: 'テスト' }), true);
  assert.equal(inferQuestionPostIntent({ board: 'フリマ・譲ります', title: '教科書売ります？' }), false);
  assert.equal(inferQuestionPostIntent({ board: '何でも板', title: '過去問ありますか？' }), true);
  assert.equal(inferQuestionPostIntent({ board: '何でも板', title: '今日の学食', courseTag: '憲法I' }), true);
});

test('resolveCurrentFreePeriodSlot detects JST free periods and respects multi-period spanPeriods', () => {
  const mondayPeriod2Jst = Date.parse('2026-12-14T11:00:00+09:00'); // 2026-12-14 is Monday
  const sundayPeriod2Jst = Date.parse('2026-12-13T11:00:00+09:00');

  const freeResult = resolveCurrentFreePeriodSlot({
    courses: [
      { day: 0, period: 1, spanPeriods: 1 },
      { day: 0, period: 3, spanPeriods: 1 },
    ],
    nowMs: mondayPeriod2Jst,
  });
  assert.deepEqual(freeResult, { dayIndex: 0, periodNum: 2, label: '2限空き' });

  const busyBySpan = resolveCurrentFreePeriodSlot({
    courses: [{ day: 0, period: 1, spanPeriods: 2 }],
    nowMs: mondayPeriod2Jst,
  });
  assert.equal(busyBySpan, null);

  const sundayResult = resolveCurrentFreePeriodSlot({
    courses: [],
    nowMs: sundayPeriod2Jst,
  });
  assert.equal(sundayResult, null);
});

test('campusFeed serializes freePeriodLabel in tags cleanly and enforces 140-char feed limit', () => {
  const encodedTags = encodeFeedFreePeriodTags(['カフェ', '衣笠'], '2限空き');
  const parsed = extractFeedFreePeriodFromTags(encodedTags);
  assert.equal(parsed.freePeriodLabel, '2限空き');
  assert.deepEqual(parsed.tags, ['カフェ', '衣笠']);

  const okShort = validateCampusFeedPostDraft({
    caption: '2限空きで中央図書館の1階にいます！',
    maxLength: 140,
  });
  assert.equal(okShort.ok, true);

  const over140 = validateCampusFeedPostDraft({
    caption: 'あ'.repeat(141),
    maxLength: 140,
  });
  assert.equal(over140.ok, false);
  assert.equal(over140.code, 'INVALID_CAPTION_LENGTH');
});
