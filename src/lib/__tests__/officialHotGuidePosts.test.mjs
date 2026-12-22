import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluateGlobalHotPromotion, sortGlobalHotPosts } from '../ranking/boardHotRanking.ts';

import {
  getOfficialPostBadgeLabel,
  isHotPinnedActive,
  isOfficialGuidePostId,
  isOfficialProtectedPost,
  MIN_HOT_REQUIRED_LIKES,
  OFFICIAL_GUIDE_ID_PREFIX,
} from '../campusGuideLogic.ts';

function makePost(overrides = {}) {
  return {
    id: 'p_user_1',
    board: '何でも板',
    author: '匿名',
    anon: true,
    time: '5分前',
    createdMinutesAgo: 5,
    title: 'テスト投稿',
    body: '本文テスト',
    likes: 0,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [],
    ...overrides,
  };
}

function makeGuide(idx, badge = '公式ガイド') {
  return makePost({
    id: `${OFFICIAL_GUIDE_ID_PREFIX}ritsumei_${idx}`,
    board: '新入生板',
    author: 'コマナビ',
    anon: false,
    isOfficial: true,
    isAutoGuide: true,
    officialBadge: badge,
    title: `ガイド ${idx}`,
  });
}

test('1. Enforces strict HOT threshold floor of 5 likes (no launch relaxation)', () => {
  assert.equal(MIN_HOT_REQUIRED_LIKES, 5);
  assert.equal(evaluateGlobalHotPromotion(makePost({ likes: 4 }), 0).isHotPromoted, false);
  assert.equal(evaluateGlobalHotPromotion(makePost({ likes: 5 }), 0).isHotPromoted, true);
});

test('2. Official post identification & badge resolution protect official and auto-guide posts', () => {
  const autoGuide = makeGuide(1, '学校紹介');
  const dbOfficial = makePost({
    id: '11111111-1111-4111-8111-111111111111',
    isOfficial: true,
    officialBadge: '公式ガイド',
  });
  const regularPost = makePost();

  assert.equal(isOfficialGuidePostId(autoGuide.id), true);
  assert.equal(isOfficialGuidePostId(dbOfficial.id), false);
  assert.equal(isOfficialProtectedPost(autoGuide), true);
  assert.equal(isOfficialProtectedPost(dbOfficial), true);
  assert.equal(isOfficialProtectedPost(regularPost), false);
  assert.equal(getOfficialPostBadgeLabel(autoGuide), '学校紹介');
  assert.equal(getOfficialPostBadgeLabel(dbOfficial), '公式ガイド');
  assert.equal(getOfficialPostBadgeLabel(regularPost), null);
});

test('3. HOT feed stays empty until a real post qualifies', () => {
  const nowMs = Date.parse('2026-12-21T12:00:00Z');
  const excludePost = (post) => post.isAutoGuide || post.officialBadge === '運営お知らせ';
  const lowLikes = makePost({ id: 'u_low', likes: 4 });
  const pinnedNotice = makePost({ id: 'notice', isOfficial: true, officialBadge: '運営お知らせ', likes: 10, hotPinned: true });
  const guide = makeGuide(1);
  const options = () => ({ excludePost });
  assert.deepEqual(sortGlobalHotPosts([lowLikes, pinnedNotice, guide], nowMs, options), []);
  const realPost = makePost({ id: 'u_hot', likes: 5 });
  assert.deepEqual(sortGlobalHotPosts([lowLikes, pinnedNotice, realPost, guide], nowMs, options), [realPost]);
});

test('4. Expired hotPinUntil deactivates HOT pin cleanly', () => {
  const nowMs = Date.parse('2026-12-21T12:00:00Z');
  assert.equal(isHotPinnedActive({ hotPinned: true, hotPinUntil: null }, nowMs), true);
  assert.equal(isHotPinnedActive({ hotPinned: true, hotPinUntil: '2026-12-25T00:00:00Z' }, nowMs), true);
  assert.equal(isHotPinnedActive({ hotPinned: true, hotPinUntil: '2026-12-20T00:00:00Z' }, nowMs), false);
  assert.equal(isHotPinnedActive({ hotPinned: false, hotPinUntil: '2026-12-25T00:00:00Z' }, nowMs), false);
});

test('5. UI & DB migration contracts enforce official badges, report/block hiding, CTAs, and admin RPCs', () => {
  const cardSrc = readFileSync(new URL('../../components/HomeBoardPostCard.tsx', import.meta.url), 'utf8');
  const overlaysSrc = readFileSync(new URL('../../components/board/BoardOverlays.tsx', import.meta.url), 'utf8');
  const detailSrc = readFileSync(new URL('../../components/board/BoardPostDetailOverlay.tsx', import.meta.url), 'utf8');
  const richSrc = readFileSync(new URL('../../components/board/OfficialGuideRichContent.tsx', import.meta.url), 'utf8');
  const safetySrc = readFileSync(new URL('../../hooks/useSafetyActions.ts', import.meta.url), 'utf8');
  const adminSrc = readFileSync(new URL('../../app/admin/AdminContentSection.tsx', import.meta.url), 'utf8');
  const sqlSrc = readFileSync(
    new URL('../../../supabase/migrations/20261221020000_official_hot_guide_posts.sql', import.meta.url),
    'utf8'
  );

  assert.match(cardSrc, /data-official-badge=\{officialBadge\}/);
  assert.match(cardSrc, /OfficialGuideCardHero/);
  assert.match(overlaysSrc, /isOfficialGuide\s*\?\s*\[\]/);
  assert.match(detailSrc, /data-official-guide-ctas="true"/);
  assert.match(detailSrc, /OfficialGuideRichContent/);
  assert.match(detailSrc, /onOpenCourseSearch/);
  assert.match(detailSrc, /openGuideComposeBoard/);
  assert.match(richSrc, /data-official-guide-toc="true"/);
  assert.match(richSrc, /data-official-guide-faq="true"/);
  assert.match(richSrc, /<mark/);
  assert.match(richSrc, /focus-visible:ring-2/);
  assert.match(safetySrc, /isOfficialProtectedPost/);
  assert.match(adminSrc, /admin_create_official_post|handleCreateOfficialPost/);
  assert.match(sqlSrc, /admin_create_official_post/);
  assert.match(sqlSrc, /admin_update_post_official_pin/);
  assert.match(sqlSrc, /CANNOT_REPORT_OFFICIAL_POST/);
  assert.match(sqlSrc, /CANNOT_BLOCK_OFFICIAL_POST/);
});

test('6. Guide covers use approved campus photos or local editorial assets', () => {
  const visuals = JSON.parse(
    readFileSync(new URL('../../data/universityGuideVisuals.json', import.meta.url), 'utf8')
  );
  const richSrc = readFileSync(new URL('../../components/board/OfficialGuideRichContent.tsx', import.meta.url), 'utf8');
  const guidePostsSrc = readFileSync(new URL('../campusGuidePosts.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(richSrc, /OfficialGuideEmblemBadge/);
  assert.doesNotMatch(guidePostsSrc, /KomaNavi/);
  assert.match(guidePostsSrc, /heroImage:\s*p0,/);
  assert.match(guidePostsSrc, /heroImage:\s*GUIDE_PHOTOS\.courses,/);
  assert.match(guidePostsSrc, /heroImage:\s*GUIDE_PHOTOS\.cafeteria,/);
  assert.match(guidePostsSrc, /heroImage:\s*CAMPUS_LIFE_IMAGES\.community,/);
  assert.match(guidePostsSrc, /photo:\s*GUIDE_PHOTOS\.housingViewing,/);
  assert.match(guidePostsSrc, /photo:\s*GUIDE_PHOTOS\.housing,/);
  assert.match(guidePostsSrc, /id:\s*'housing_dormitory'/);
  assert.match(guidePostsSrc, /学生寮・提携寮の選び方と注意点/);
  assert.match(guidePostsSrc, /photos\?\.filter\(\(photo\) => photo\.useInGuide\)/);
  for (const filename of [
    'course-planning-students', 'cafeteria-lunch-students', 'student-library-portrait', 'student-library-portrait-thumb',
  ]) {
    const photo = readFileSync(new URL(`../../../public/assets/guides/${filename}.webp`, import.meta.url));
    assert.equal(photo.toString('ascii', 8, 12), 'WEBP');
  }
  assert.match(guidePostsSrc, /author:\s*'コマナビ'/);

  const entries = Object.values(visuals);
  assert.equal(entries.length, 55);
  for (const item of entries) {
    assert.ok(item.heroImage?.url?.startsWith('https://'), `Missing heroImage for ${item.id}`);
    assert.ok(item.heroImage.thumbUrl?.startsWith('https://'), `Missing thumbnail for ${item.id}`);
    assert.ok(
      item.photos?.some((photo) => photo.useInGuide && photo.url !== item.heroImage.url),
      `Missing a separate campus photo for ${item.id}`
    );
    for (const photo of item.photos?.filter((entry) => entry.useInGuide) ?? []) {
      assert.ok(photo.url.startsWith('https://') && photo.alt, `Invalid campus photo for ${item.id}`);
    }
    assert.ok(typeof item.summary === 'string' && item.summary.length > 10, `Missing summary for ${item.id}`);
  }
  const ritsumeikanPhotos = visuals.ritsumei.photos.filter((photo) => photo.useInGuide);
  assert.equal(ritsumeikanPhotos.length, 4);
  assert.ok(ritsumeikanPhotos.every((photo) => photo.sourceUrl?.startsWith('https://commons.wikimedia.org/')));
});
