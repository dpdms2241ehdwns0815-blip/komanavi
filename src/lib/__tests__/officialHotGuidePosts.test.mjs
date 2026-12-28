import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluateGlobalHotPromotion, sortGlobalHotPosts } from '../ranking/boardHotRanking.ts';

import {
  buildGuideChecklistKey,
  buildGuideCorrectionMailtoUrl,
  buildGuideCorrectionSubject,
  GUIDE_BOOKMARKS_STORAGE_KEY,
  GUIDE_CHECKLIST_KEY_PREFIX,
  GUIDE_HELPFUL_KEY_PREFIX,
  selectRelatedGuides,
} from '../guide/guideLocalState.ts';
import {
  attachGuideMetadata,
  countGuideReadableCharacters,
  formatGuideReadingTimeLabel,
  formatGuideUpdatedLabel,
  getOfficialPostBadgeLabel,
  GUIDE_CHARS_PER_MINUTE,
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
  const mediaAssetsSrc = readFileSync(new URL('../guide/guideMediaAssets.ts', import.meta.url), 'utf8');
  const schoolIntroSrc = readFileSync(new URL('../guide/guideTemplates/schoolIntroGuide.ts', import.meta.url), 'utf8');
  const rishuSrc = readFileSync(new URL('../guide/guideTemplates/rishuTextbookGuide.ts', import.meta.url), 'utf8');
  const campusLifeSrc = readFileSync(new URL('../guide/guideTemplates/campusLifeGuide.ts', import.meta.url), 'utf8');
  const howtoSrc = readFileSync(new URL('../guide/guideTemplates/howtoGuide.ts', import.meta.url), 'utf8');
  const housingSrc = readFileSync(new URL('../guide/guideTemplates/housingGuide.ts', import.meta.url), 'utf8');
  const combinedGuideSrc = [guidePostsSrc, mediaAssetsSrc, schoolIntroSrc, rishuSrc, campusLifeSrc, howtoSrc, housingSrc].join('\n');

  assert.doesNotMatch(richSrc, /OfficialGuideEmblemBadge/);
  assert.doesNotMatch(combinedGuideSrc, /KomaNavi/);
  assert.match(schoolIntroSrc, /heroImage:\s*p0,/);
  assert.match(rishuSrc, /heroImage:\s*GUIDE_PHOTOS\.courses,/);
  assert.match(campusLifeSrc, /heroImage:\s*GUIDE_PHOTOS\.cafeteria,/);
  assert.match(howtoSrc, /heroImage:\s*CAMPUS_LIFE_IMAGES\.community,/);
  assert.match(housingSrc, /photo:\s*GUIDE_PHOTOS\.housingViewing,/);
  assert.match(housingSrc, /photo:\s*GUIDE_PHOTOS\.housing,/);
  assert.match(housingSrc, /id:\s*'housing_dormitory'/);
  assert.match(housingSrc, /学生寮・提携寮の選び方と注意点/);
  assert.match(mediaAssetsSrc, /photos\?\.filter\(\(photo\) => photo\.useInGuide\)/);
  for (const filename of [
    'course-planning-students',
    'cafeteria-lunch-students',
    'student-library-portrait',
    'student-library-portrait-thumb',
    'housing-moving-room',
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

test('7. Bundle boundary keeps light board/safety callers off campusGuidePosts', () => {
  const lightCallers = [
    '../../components/HomeBoardChapter.tsx',
    '../../components/HomeBoardPostCard.tsx',
    '../../components/board/BoardOverlays.tsx',
    '../../hooks/useSafetyActions.ts',
  ];
  for (const rel of lightCallers) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from\s+['"]@\/lib\/campusGuidePosts['"]/, `${rel} must import campusGuideLogic instead`);
    assert.match(src, /from\s+['"]@\/lib\/campusGuideLogic['"]/, `${rel} must import from campusGuideLogic`);
  }
  const logicSrc = readFileSync(new URL('../campusGuideLogic.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(logicSrc, /universityGuideVisuals/);
  assert.doesNotMatch(logicSrc, /campusGuidePosts/);
});

test('8. Auto metadata helpers populate updatedLabel and readingTimeLabel on all 5 starter guides', () => {
  assert.equal(GUIDE_CHARS_PER_MINUTE, 500);
  assert.equal(formatGuideUpdatedLabel('2026-12'), '最終確認 2026年12月');
  assert.equal(formatGuideUpdatedLabel('2026-04-01'), '最終確認 2026年4月');
  assert.throws(() => formatGuideUpdatedLabel('invalid'));

  const sampleGuide = {
    universityName: 'テスト大学',
    universityShortName: 'テスト大',
    categoryLabel: '入学準備',
    subtitle: 'あ'.repeat(100),
    sections: [
      {
        id: 's1',
        heading: '見出し',
        paragraphs: ['い'.repeat(450)],
        bullets: [{ title: '点', detail: 'う'.repeat(100) }],
      },
    ],
    faqs: [{ q: '質問', a: 'え'.repeat(50) }],
  };
  assert.ok(countGuideReadableCharacters(sampleGuide) > 500);
  assert.equal(formatGuideReadingTimeLabel(sampleGuide), '読了目安 2分');

  const shortGuide = {
    universityName: 'テスト大学',
    universityShortName: 'テスト大',
    categoryLabel: '入学準備',
    subtitle: '短い案内',
    sections: [],
  };
  assert.equal(formatGuideReadingTimeLabel(shortGuide), '読了目安 1分');

  const enriched = attachGuideMetadata(sampleGuide, '2026-12');
  assert.equal(enriched.updatedLabel, '最終確認 2026年12月');
  assert.equal(enriched.readingTimeLabel, '読了目安 2分');

  const guidePostsSrc = readFileSync(new URL('../campusGuidePosts.ts', import.meta.url), 'utf8');
  const wrappedMatches = guidePostsSrc.match(/const\s+(?:intro|rishu|life|howto|housing)Rich\s*=\s*attachGuideMetadata\(/g) ?? [];
  assert.equal(wrappedMatches.length, 5);
  for (const key of ['school_intro', 'rishu_textbook', 'campus_life', 'howto', 'housing']) {
    assert.match(guidePostsSrc, new RegExp(`GUIDE_LAST_VERIFIED_AT\\.${key}\\b`));
  }
});

test('9. Removes university hardcoding, enforces CSS tokens/700 weight, portrait ratio, and 360px card balance', () => {
  const guidePostsSrc = readFileSync(new URL('../campusGuidePosts.ts', import.meta.url), 'utf8');
  const profilesSrc = readFileSync(new URL('../guide/universitySymbolProfiles.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(guidePostsSrc, /\bisRitsumeikan\b/);
  assert.doesNotMatch(guidePostsSrc, /meta\.id\s*===\s*['"]ritsumei['"]/);
  assert.match(profilesSrc, /historicEmblem\?: UniversityHistoricEmblem/);
  assert.match(profilesSrc, /featuredGatePhoto\?: PostGuideImageAsset/);

  const cssSrc = readFileSync(
    new URL('../../components/board/OfficialGuideRichContent.module.css', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /#[0-9a-fA-F]{3,8}\b/, 'Hardcoded HEX colors are forbidden in guide CSS');
  assert.doesNotMatch(cssSrc, /font-weight:\s*750/, 'font-weight: 750 must be normalized to 700');
  assert.doesNotMatch(cssSrc, /color:\s*white\b/, 'Use --kn-guide-editorial-ink token instead of white');
  assert.match(cssSrc, /\.photo\.portrait/);
  assert.match(cssSrc, /var\(--kn-guide-heading-surface\)/);
  assert.match(cssSrc, /var\(--kn-guide-tip-border\)/);

  const richSrc = readFileSync(
    new URL('../../components/board/OfficialGuideRichContent.tsx', import.meta.url),
    'utf8'
  );
  assert.match(richSrc, /asset\.aspect === 'portrait'/);
  assert.match(richSrc, /styles\.portrait/);

  const cardSrc = readFileSync(new URL('../../components/HomeBoardPostCard.tsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /line-clamp-2[\s\S]{0,120}guideRich\?\.subtitle/);
  assert.match(cardSrc, /p\.guideRich\?\.categoryLabel/);
  assert.match(cardSrc, /p\.guideRich\?\.readingTimeLabel/);
});

test('10. Phase 2 enforces 100% structured CC attribution, zero bare Wikimedia credits, zero date-pinned URLs, and standard caption link', () => {
  const visuals = JSON.parse(
    readFileSync(new URL('../../data/universityGuideVisuals.json', import.meta.url), 'utf8')
  );
  const usedPhotos = Object.values(visuals).flatMap((entry) =>
    (entry.photos ?? []).filter((photo) => photo.useInGuide)
  );
  assert.ok(usedPhotos.length >= 200, `Expected >= 200 verified real campus photos, got ${usedPhotos.length}`);
  for (const photo of usedPhotos) {
    assert.ok(typeof photo.sourceUrl === 'string' && /^https:\/\//.test(photo.sourceUrl), `Missing sourceUrl: ${photo.url}`);
    assert.ok(typeof photo.author === 'string' && photo.author.trim().length > 0, `Missing author: ${photo.url}`);
    assert.ok(typeof photo.license === 'string' && photo.license.trim().length > 0, `Missing license: ${photo.url}`);
    assert.ok(typeof photo.alt === 'string' && photo.alt.trim().length > 0, `Missing alt: ${photo.url}`);
    assert.ok(typeof photo.fetchedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(photo.fetchedAt), `Missing fetchedAt: ${photo.url}`);
    assert.notEqual(String(photo.credit ?? '').trim(), 'Wikimedia Commons', `Bare Wikimedia Commons credit: ${photo.url}`);
    assert.doesNotMatch(`${photo.author} ${photo.credit}`, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, `Email-shaped author breaks release build scanner: ${photo.url}`);
  }

  const guidePostsSrc = readFileSync(new URL('../campusGuidePosts.ts', import.meta.url), 'utf8');
  const mediaAssetsSrc = readFileSync(new URL('../guide/guideMediaAssets.ts', import.meta.url), 'utf8');
  const housingSrc = readFileSync(new URL('../guide/guideTemplates/housingGuide.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(guidePostsSrc + housingSrc, /\d{8}_\d+\.html/, 'Date-pinned news URLs must be replaced with evergreen portals');
  assert.match(mediaAssetsSrc, /author:\s*photo\.author/);
  assert.match(mediaAssetsSrc, /license:\s*photo\.license/);
  assert.match(mediaAssetsSrc, /fetchedAt:\s*photo\.fetchedAt/);

  const richSrc = readFileSync(
    new URL('../../components/board/OfficialGuideRichContent.tsx', import.meta.url),
    'utf8'
  );
  assert.match(richSrc, /styles\.meta/, 'Simplified category meta pill must remain rendered');
  assert.match(richSrc, /\{guideRich\.categoryLabel\}/, 'Meta pill should show only the concise category label');
  assert.match(richSrc, /asset\.author && asset\.license/);
  assert.match(richSrc, /asset\.sourceUrl/);
  assert.match(richSrc, /rel="noopener noreferrer"/);
});

test('11. Phase 3 enforces 55/55 profiles, 55/55 hero rights, 55 shards, zero Pexels, zero AI phrases, and image fallback UI', () => {
  const visuals = JSON.parse(
    readFileSync(new URL('../../data/universityGuideVisuals.json', import.meta.url), 'utf8')
  );
  const universityIds = Object.keys(visuals).sort();
  assert.equal(universityIds.length, 55);

  // 1) 55/55 heroImage rights + 55/55 JSON shards
  for (const id of universityIds) {
    const entry = visuals[id];
    const hero = entry.heroImage;
    assert.ok(hero?.url?.startsWith('https://'), `Missing hero URL: ${id}`);
    assert.ok(typeof hero.author === 'string' && hero.author.trim().length > 0, `Missing hero author: ${id}`);
    assert.ok(typeof hero.license === 'string' && hero.license.trim().length > 0, `Missing hero license: ${id}`);
    assert.ok(typeof hero.sourceUrl === 'string' && /^https:\/\//.test(hero.sourceUrl), `Missing hero sourceUrl: ${id}`);
    assert.ok(typeof hero.alt === 'string' && hero.alt.trim().length > 0, `Missing hero alt: ${id}`);
    assert.ok(typeof hero.fetchedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hero.fetchedAt), `Missing hero fetchedAt: ${id}`);
    assert.notEqual(String(hero.credit ?? '').trim(), 'Wikimedia Commons', `Bare Wikimedia credit on hero: ${id}`);

    const shard = JSON.parse(
      readFileSync(new URL(`../../data/guideVisuals/${id}.json`, import.meta.url), 'utf8')
    );
    assert.equal(shard.id, id);
    assert.equal(shard.heroImage.url, hero.url);
  }

  // 2) 55/55 UNIVERSITY_SYMBOL_PROFILES with all 4 required fields
  const profilesSrc = readFileSync(new URL('../guide/universitySymbolProfiles.ts', import.meta.url), 'utf8');
  for (const id of universityIds) {
    const match = profilesSrc.match(new RegExp(`^  ${id}: \\{([\\s\\S]*?)^  \\},`, 'm'));
    assert.ok(match, `Missing symbol profile for ${id}`);
    const block = match[1];
    for (const field of ['symbolLandmark', 'motto', 'campusVibe', 'studentTip']) {
      assert.match(block, new RegExp(`\\b${field}:\\s*(?:\\n\\s*)?'[^']+'`), `Missing ${field} for ${id}`);
    }
  }

  // 3) Zero textbook AI phrases across guide modules & zero Pexels inside university visual JSON
  const guideModuleFiles = [
    '../campusGuidePosts.ts',
    '../guide/universitySymbolProfiles.ts',
    '../guide/guideMediaAssets.ts',
    '../guide/guideTemplates/shared.ts',
    '../guide/guideTemplates/schoolIntroGuide.ts',
    '../guide/guideTemplates/rishuTextbookGuide.ts',
    '../guide/guideTemplates/campusLifeGuide.ts',
    '../guide/guideTemplates/howtoGuide.ts',
    '../guide/guideTemplates/housingGuide.ts',
  ];
  for (const rel of guideModuleFiles) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /確認しましょう|比較しましょう/, `Textbook AI phrase found in ${rel}`);
  }
  assert.doesNotMatch(JSON.stringify(visuals), /pexels/i);

  // 4) Image onError fallback UI contract
  const richSrc = readFileSync(
    new URL('../../components/board/OfficialGuideRichContent.tsx', import.meta.url),
    'utf8'
  );
  const cssSrc = readFileSync(
    new URL('../../components/board/OfficialGuideRichContent.module.css', import.meta.url),
    'utf8'
  );
  assert.match(richSrc, /data-official-guide-image-fallback="true"/);
  assert.match(richSrc, /styles\.imageFallback/);
  assert.match(cssSrc, /\.imageFallback/);
  assert.doesNotMatch(cssSrc, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(cssSrc, /font-weight:\s*750/);
});

test('12. Phase 4 enforces interactive checklist, feedback/correction loop, bookmarks, related 2 guides, anonymous analytics, and CSS hygiene', () => {
  // 1) Pure local state helper contracts
  assert.equal(GUIDE_CHECKLIST_KEY_PREFIX, 'kn_guide_checklist_v1');
  assert.equal(GUIDE_HELPFUL_KEY_PREFIX, 'kn_guide_helpful_v1');
  assert.equal(GUIDE_BOOKMARKS_STORAGE_KEY, 'kn_guide_bookmarks_v1');
  assert.equal(buildGuideChecklistKey('p1', 's1'), 'kn_guide_checklist_v1:p1:s1');

  const subj = buildGuideCorrectionSubject('立命館大学', '入学準備ガイド');
  assert.equal(subj, '[ガイド修正提案] 立命館大学 - 入学準備ガイド');
  const mailto = buildGuideCorrectionMailtoUrl('立命館大学', '入学準備ガイド');
  assert.ok(mailto.startsWith('mailto:support@komanavi.app?subject='));
  assert.ok(mailto.includes(encodeURIComponent(subj)));

  const guides = [
    { id: 'official_guide_ritsumei_school_intro' },
    { id: 'official_guide_ritsumei_rishu_textbook' },
    { id: 'official_guide_ritsumei_campus_life' },
    { id: 'official_guide_ritsumei_howto' },
    { id: 'official_guide_ritsumei_housing' },
  ];
  assert.deepEqual(
    selectRelatedGuides(guides, 'official_guide_ritsumei_school_intro', 2).map((g) => g.id),
    ['official_guide_ritsumei_rishu_textbook', 'official_guide_ritsumei_campus_life']
  );
  assert.deepEqual(
    selectRelatedGuides(guides, 'official_guide_ritsumei_housing', 2).map((g) => g.id),
    ['official_guide_ritsumei_school_intro', 'official_guide_ritsumei_rishu_textbook']
  );

  // 2) UI wiring contracts
  const richSrc = readFileSync(
    new URL('../../components/board/OfficialGuideRichContent.tsx', import.meta.url),
    'utf8'
  );
  const detailSrc = readFileSync(
    new URL('../../components/board/BoardPostDetailOverlay.tsx', import.meta.url),
    'utf8'
  );
  assert.match(richSrc, /type="checkbox"/);
  assert.match(richSrc, /data-guide-checklist-progress="true"/);
  assert.match(richSrc, /完了/);
  assert.match(richSrc, /data-guide-helpful="true"/);
  assert.match(richSrc, /役に立った/);
  assert.match(richSrc, /data-guide-report-outdated="true"/);
  assert.match(richSrc, /情報が古い・修正を提案/);
  assert.match(richSrc, /data-guide-bookmark="true"/);
  assert.match(richSrc, /あとで読む/);
  assert.match(richSrc, /data-official-guide-related="true"/);
  assert.match(richSrc, /trackGuideEvent\('guide_open'/);
  assert.match(richSrc, /trackGuideEvent\('guide_helpful_toggle'/);
  assert.match(detailSrc, /selectRelatedGuides/);
  assert.match(detailSrc, /trackGuideEvent\('guide_cta_click'/);

  // 3) Zero-PII anonymous analytics contract
  const analyticsSrc = readFileSync(new URL('../guide/guideAnalytics.ts', import.meta.url), 'utf8');
  assert.match(analyticsSrc, /'guide_open'/);
  assert.match(analyticsSrc, /'guide_cta_click'/);
  assert.match(analyticsSrc, /'guide_helpful_toggle'/);
  assert.doesNotMatch(analyticsSrc, /\b(userId|email|authorId)\s*[:?]/);

  // 4) Final CSS hygiene check (HEX, 750 weight, Tailwind var opacity)
  const cssSrc = readFileSync(
    new URL('../../components/board/OfficialGuideRichContent.module.css', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(cssSrc, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(cssSrc, /font-weight:\s*750/);
  assert.doesNotMatch(cssSrc, /var\(--kn-[^)]+\)\/\d+/);
  assert.doesNotMatch(richSrc, /var\(--kn-[^)]+\)\/\d+/);
});
