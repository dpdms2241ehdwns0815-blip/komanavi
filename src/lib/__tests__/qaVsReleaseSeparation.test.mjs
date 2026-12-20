import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

const resolveAliasHook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    const base = path.join(repoRoot, 'src', specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  filterOutDemoPosts,
  getInitialBoardDirectory,
  getInitialDemoCampusData,
  getInitialDemoDmThreads,
  getInitialDemoFriendNotes,
  getInitialDemoKomaProfiles,
  getInitialDemoKomaThreads,
  getInitialDemoNotifications,
  getInitialDemoPlans,
  getInitialDemoPosts,
  getInitialGraduationSettings,
} = await import('../../data/seed.ts');
const { filterOutDemoPlans } = await import('../../data/seedCore.ts');
const { loadCampusFeedPosts, buildDefaultCampusFeedPosts } = await import('../campusFeed.ts');
const {
  CAMPUS_GROUP_CATEGORIES, GROUP_TOPICS, groupTopic,
  buildDefaultCampusGroups,
  formatLastConversationLabel,
  isDemoCampusGroupId,
} = await import('../campusGroups.ts');
const {
  DEFAULT_RECENT_FALLBACK_BOARDS,
  recordRecentBoardVisit,
  removeRecentBoardEntry,
  resolveFavoriteBoardItems,
  resolveOfficialBoardDirectoryItems,
  resolveRecentBoardItems,
  togglePinnedRecentBoard,
} = await import('../recentBoardPrefs.ts');
const {
  generateQaBoardComment,
  generateQaDmReply,
  generateQaFeedComment,
  generateQaGroupMemberReply,
  generateQaKomaReply,
} = await import('../qaLiveSimulation.ts');
const { detectCommunitySafetyViolation } = await import('../communitySafety.ts');

test.after(() => {
  resolveAliasHook.deregister();
});

test('Release mode (allowDemo=false) yields zero fake posts, friends, DMs, feed posts, map pins, or demo plans', () => {
  assert.deepEqual(getInitialDemoPosts(false), []);
  assert.deepEqual(getInitialDemoFriendNotes(false), []);
  assert.deepEqual(getInitialDemoDmThreads(false), []);
  assert.deepEqual(getInitialDemoKomaProfiles(false), []);
  assert.deepEqual(getInitialDemoKomaThreads(false), []);
  assert.deepEqual(getInitialDemoPlans(false), { A: [], B: [], C: [] });
  assert.deepEqual(loadCampusFeedPosts('立命館大学', false), []);

  const releaseBoards = getInitialBoardDirectory(false);
  assert.equal(releaseBoards.length, 10);
  assert.equal(releaseBoards.some((b) => b.minor), false, 'Release must start with zero fake minor boards');
  assert.equal(releaseBoards.some((b) => b.fav), false, 'Release must start with zero pre-favorited boards');

  const releaseGrad = getInitialGraduationSettings(false);
  assert.equal(releaseGrad.priorGpa, 0);
  assert.equal(Object.values(releaseGrad.earnedByCategory).reduce((a, b) => a + b, 0), 0);

  const mockBoards = getInitialBoardDirectory(true);
  assert.equal(mockBoards.some((b) => b.minor), true, 'Mockup keeps sample minor boards');
  assert.equal(mockBoards.some((b) => b.fav), true, 'Mockup keeps sample favorite boards');

  const releaseCampus = getInitialDemoCampusData(false);
  for (const campus of Object.values(releaseCampus)) {
    assert.equal(campus.pins.length, 0);
  }

  const releaseNotifs = getInitialDemoNotifications(false);
  assert.equal(releaseNotifs.some((n) => n.id.includes('demo')), false);

  assert.equal(
    filterOutDemoPosts([
      {
        id: 'qa_pulse_post_0',
        board: '何でも板',
        author: '匿名',
        anon: true,
        time: 'たった今',
        title: 't',
        body: 'b',
        likes: 1,
        liked: false,
        reports: 0,
        reportedByMe: false,
        blinded: false,
        hidden: false,
        comments: [],
      },
    ]).length,
    0
  );
});

test('QA mode (allowDemo=true) provides expanded mock data across all chapters', () => {
  assert.ok(getInitialDemoPosts(true).length >= 16);
  assert.ok(getInitialDemoFriendNotes(true).length >= 7);
  assert.ok(getInitialDemoDmThreads(true).length >= 8);
  assert.ok(getInitialDemoKomaProfiles(true).length >= 9);
  assert.ok(getInitialDemoKomaThreads(true).length >= 3);
  assert.ok(getInitialDemoPlans(true).A.length >= 6);
  assert.ok(buildDefaultCampusFeedPosts('立命館大学').length >= 8);
  assert.ok(buildDefaultCampusGroups('立命館大学').length >= 6);
  assert.ok(getInitialDemoNotifications(true).length >= 3);
});

test('QA live simulation generates safe, contextual Japanese replies across DM, KomaTomo, Board, Feed, and Groups', () => {
  const dmReply = generateQaDmReply('はるか', '3限空きコマにカフェ行かない？', '友だち');
  assert.ok(dmReply.length > 0);
  assert.equal(detectCommunitySafetyViolation(dmReply).ok, true);

  const komaReply = generateQaKomaReply('そうた', '空きコマに一緒にテスト勉強しましょう！', false);
  assert.ok(komaReply.length > 0);
  assert.equal(detectCommunitySafetyViolation(komaReply).ok, true);

  const groupReply = generateQaGroupMemberReply(
    [{ name: 'はるか', campusMeta: '法学部 3回生' }, { name: 'けんた', campusMeta: '経済学部 2回生' }],
    'あなた',
    '参加しました！次の時間と場所いつですか？'
  );
  assert.ok(groupReply.text.length > 0);
  assert.ok(groupReply.senderName);
  assert.equal(detectCommunitySafetyViolation(groupReply.text).ok, true);

  const boardReply = generateQaBoardComment('憲法Ⅰの過去問について', '過去問の傾向教えてください', true);
  assert.ok(boardReply.text.length > 0);
  assert.equal(boardReply.isOp, false);

  const feedReply = generateQaFeedComment('生協カフェで作業中', true, 'あなた');
  assert.ok(feedReply.text.length > 0);
  assert.equal(detectCommunitySafetyViolation(feedReply.text).ok, true);
});

test('Android Gradle configures separate qa (.qa) and prod productFlavors for simultaneous installation', () => {
  const gradle = fs.readFileSync(path.join(repoRoot, 'android/app/build.gradle'), 'utf8');
  assert.match(gradle, /flavorDimensions\s+"env"/);
  assert.match(gradle, /qa\s*\{[\s\S]*applicationIdSuffix\s+"\.qa"/);
  assert.match(gradle, /prod\s*\{/);

  const qaStrings = fs.readFileSync(path.join(repoRoot, 'android/app/src/qa/res/values/strings.xml'), 'utf8');
  assert.ok(qaStrings.includes('コマナビ QA'));
  assert.ok(qaStrings.includes('jp.komanavi.app.qa'));
});

test('formatLastConversationLabel formats just now, minutes, hours, and days ago conversation timestamps accurately', () => {
  const now = Date.parse('2026-12-07T12:00:00.000Z');
  assert.equal(
    formatLastConversationLabel(
      {
        createdAt: '2026-12-01T00:00:00.000Z',
        messages: [
          {
            id: 'm0',
            senderName: 'さくら',
            senderMeta: '',
            text: 'hi',
            time: '11:59',
            createdAtIso: '2026-12-07T11:59:30.000Z',
          },
        ],
      },
      now
    ),
    'たった今'
  );
  assert.equal(
    formatLastConversationLabel(
      {
        createdAt: '2026-12-01T00:00:00.000Z',
        messages: [
          {
            id: 'm1',
            senderName: 'はるか',
            senderMeta: '',
            text: 'hi',
            time: '11:48',
            createdAtIso: '2026-12-07T11:48:00.000Z',
          },
        ],
      },
      now
    ),
    '12分前'
  );
  assert.equal(
    formatLastConversationLabel(
      {
        createdAt: '2026-12-01T00:00:00.000Z',
        messages: [
          {
            id: 'm2',
            senderName: 'れん',
            senderMeta: '',
            text: 'hi',
            time: '09:00',
            createdAtIso: '2026-12-07T09:00:00.000Z',
          },
        ],
      },
      now
    ),
    '3時間前'
  );
  assert.equal(
    formatLastConversationLabel(
      {
        createdAt: '2026-12-01T00:00:00.000Z',
        messages: [
          {
            id: 'm3',
            senderName: 'けんた',
            senderMeta: '',
            text: 'hi',
            time: '昨日',
            createdAtIso: '2026-12-05T12:00:00.000Z',
          },
        ],
      },
      now
    ),
    '2日前'
  );
});

test('KomaTomo campus group categories include 交流 in types, UI labels, defaults, and SQL constraint', () => {
  assert.ok(CAMPUS_GROUP_CATEGORIES.includes('交流'));
  assert.ok(buildDefaultCampusGroups('立命館大学').some((g) => g.category === '交流'));

  const groupUi = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const groupCreateModal = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupCreateModal.tsx'), 'utf8');
  assert.ok(groupUi.includes("import { CampusGroupCreateModal } from './CampusGroupCreateModal'"));
  assert.ok(groupUi.includes('<CampusGroupCreateModal values={{'));
  assert.ok(groupCreateModal.includes('GROUP_TOPICS.map((category)'), 'Group creation uses the same topics as browsing');
  assert.equal(GROUP_TOPICS.length, 8);
  assert.ok(GROUP_TOPICS.includes('交流'));
  for (const category of CAMPUS_GROUP_CATEGORIES) {
    assert.ok(GROUP_TOPICS.includes(groupTopic(category)), 'Existing rooms retain a visible topic');
  }

  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207070000_add_koryu_campus_group_category.sql'),
    'utf8'
  );
  assert.ok(migrationSql.includes("'交流'"));
});

test('Recent board preferences support pinning to top and deleting from recent history', () => {
  const dir = [
    { id: 'b1', name: '何でも板', minor: false, fav: true },
    { id: 'b2', name: '新入生板', minor: false, fav: false },
    { id: 'b3', name: '履修・過去問', minor: false, fav: true },
    { id: 'b4', name: 'バイト・生活', minor: false, fav: false },
  ];

  let recent = ['何でも板', '新入生板', '履修・過去問'];
  let pinned = [];

  // Pin '履修・過去問' -> moves to first slot
  const pinRes = togglePinnedRecentBoard(pinned, recent, '履修・過去問');
  pinned = pinRes.nextPinned;
  recent = pinRes.nextRecent;
  assert.equal(pinRes.pinnedNow, true);
  assert.deepEqual(
    resolveRecentBoardItems(recent, pinned, dir).map((b) => b.name),
    ['履修・過去問', '何でも板', '新入生板']
  );

  // Visiting another board keeps pinned board at top
  recent = recordRecentBoardVisit(recent, 'バイト・生活');
  assert.deepEqual(
    resolveRecentBoardItems(recent, pinned, dir).map((b) => b.name),
    ['履修・過去問', 'バイト・生活', '何でも板', '新入生板']
  );

  // Unpin keeps board in recent list
  const unpinRes = togglePinnedRecentBoard(pinned, recent, '履修・過去問');
  pinned = unpinRes.nextPinned;
  recent = unpinRes.nextRecent;
  assert.equal(unpinRes.pinnedNow, false);
  assert.deepEqual(
    resolveRecentBoardItems(recent, pinned, dir).map((b) => b.name),
    ['バイト・生活', '何でも板', '新入生板', '履修・過去問']
  );

  // Deleting a pinned board removes it from both recent and pinned
  const pinAgain = togglePinnedRecentBoard(pinned, recent, '何でも板');
  const delRes = removeRecentBoardEntry(pinAgain.nextRecent, pinAgain.nextPinned, '何でも板');
  assert.equal(delRes.nextPinned.includes('何でも板'), false);
  assert.equal(delRes.nextRecent.includes('何でも板'), false);
});

test('resolveRecentBoardItems keeps visited official/mini boards even when boardDirectory omits rows', () => {
  const partialDir = [{ id: 'b1', name: '何でも板', minor: false, fav: false }];
  const recent = ['運営・要望', 'カフェ巡り部', '何でも板'];
  const resolved = resolveRecentBoardItems(recent, ['就活・院試'], partialDir, 10);

  assert.deepEqual(
    resolved.map((b) => ({ name: b.name, minor: b.minor })),
    [
      { name: '就活・院試', minor: false },
      { name: '運営・要望', minor: false },
      { name: 'カフェ巡り部', minor: true },
      { name: '何でも板', minor: false },
    ]
  );

  const qaDir = getInitialBoardDirectory(true);
  for (const officialName of ['何でも板', '新入生板', '履修・過去問', 'サークル・部活', 'フリマ・譲ります', '留学生板', '就活・院試', 'バイト・生活', '落とし物・情報', '運営・要望']) {
    assert.ok(qaDir.some((b) => b.name === officialName), `QA directory should include ${officialName}`);
  }
});

test('Home board layout swap: top 最近訪問 fallback + bottom 公式ボード / お気に入り helpers & contracts', () => {
  assert.deepEqual([...DEFAULT_RECENT_FALLBACK_BOARDS], ['話題', '何でも板', '新入生板', '履修・過去問']);

  const partialDir = [
    { id: 'b1', name: '何でも板', minor: false, fav: true },
    { id: 'b2', name: '就活・院試', minor: false, fav: true },
    { id: 'm1', name: 'カフェ巡り部', minor: true, fav: true },
    { id: 'f1', name: 'フリマ・譲ります', minor: false, fav: true },
  ];

  const officialNoFlea = resolveOfficialBoardDirectoryItems(partialDir, false);
  assert.equal(officialNoFlea.length, 7);
  assert.equal(officialNoFlea.some((b) => b.name === 'フリマ・譲ります'), false);
  assert.equal(officialNoFlea.some((b) => b.name === '落とし物・情報' || b.name === '運営・要望'), false);
  assert.equal(officialNoFlea.find((b) => b.name === '何でも板')?.fav, true);
  assert.equal(officialNoFlea.find((b) => b.name === '新入生板')?.id, 'official_新入生板');

  const officialWithFlea = resolveOfficialBoardDirectoryItems(partialDir, true);
  assert.equal(officialWithFlea.length, 8);
  assert.equal(officialWithFlea.some((b) => b.name === '落とし物・情報' || b.name === '運営・要望'), false);

  const manyFavs = Array.from({ length: 11 }, (_, idx) => ({
    id: `fav_${idx}`,
    name: idx === 10 ? '運営・要望' : `板${idx + 1}`,
    minor: idx >= 8 && idx < 10,
    fav: true,
  }));
  const cappedFavs = resolveFavoriteBoardItems(manyFavs, [], true, 8);
  assert.equal(cappedFavs.length, 8);
  assert.equal(cappedFavs.some((b) => b.name === '運営・要望'), false);

  const favsSorted = resolveFavoriteBoardItems(partialDir, ['カフェ巡り部', '就活・院試'], false);
  assert.deepEqual(
    favsSorted.map((b) => b.name),
    ['カフェ巡り部', '就活・院試', '何でも板']
  );

  const homeSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterMainView.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/useHomeBoardChapterOverlayState.ts'), 'utf8');
  const feedSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardFeedSection.tsx'), 'utf8');
  assert.ok(homeSrc.includes("useState<'official' | 'favorite'>('official')"));
  assert.ok(homeSrc.includes('DEFAULT_RECENT_FALLBACK_BOARDS'));
  assert.ok(homeSrc.includes('<HomeBoardFeedSection'));
  assert.ok(feedSrc.includes('公式ボード'));
  assert.ok(feedSrc.includes('お気に入り'));
  assert.ok(feedSrc.includes('+ ミニ板を作る'));
  assert.ok(feedSrc.includes('長押しで固定'));
  assert.ok(homeSrc.includes("b.fav ? 'text-[#FE9800]' : 'text-[var(--kn-text-muted)]'"));
  assert.equal(homeSrc.includes('最近訪問した掲示板はありません'), false);
  assert.equal(homeSrc.includes('ユーザー作成ミニ板'), false);
  assert.equal(homeSrc.includes('aria-label="ミニ板"'), false);
  const iconSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppIcon.tsx'), 'utf8');
  assert.match(iconSrc, /case 'boardM':[\s\S]*?<rect x="4" y="4" width="16" height="16" rx="4\.5" \/>/);
});

test('Full Release audit: zero demo plans, groups, unchosen tags, pre-favorited Supabase boards, or fake super-likes', () => {
  const sanitizedPlans = filterOutDemoPlans({
    A: [
      { id: 't1', day: 0, period: 1, name: '民法総則Ⅰ', room: '101', prof: '佐藤', credits: 2, colorIdx: 0, grade: 'A', absences: 0, examInfo: '', reviews: [] },
      { id: 'real_1', day: 0, period: 2, name: '実科目', room: '102', prof: '田中', credits: 2, colorIdx: 1, grade: 'A', absences: 0, examInfo: '', reviews: [] },
    ],
    B: [{ id: 'tb1', day: 0, period: 1, name: '情報社会論', room: '103', prof: '伊藤', credits: 2, colorIdx: 2, grade: 'A', absences: 0, examInfo: '', reviews: [] }],
    C: [{ id: 'tc1', day: 1, period: 3, name: 'メディア文化論', room: '104', prof: '渡辺', credits: 2, colorIdx: 3, grade: 'A', absences: 0, examInfo: '', reviews: [] }],
  });
  assert.deepEqual(sanitizedPlans.A.map((c) => c.id), ['real_1']);
  assert.equal(sanitizedPlans.B.length, 0);
  assert.equal(sanitizedPlans.C.length, 0);

  for (const g of buildDefaultCampusGroups('立命館大学')) {
    assert.equal(isDemoCampusGroupId(g.id), true);
  }
  assert.equal(isDemoCampusGroupId('real_group_uuid'), false);

  const userAccountSrc = fs.readFileSync(path.join(repoRoot, 'src/stores/userAccountStore.ts'), 'utf8');
  assert.ok(userAccountSrc.includes('IS_DEMO_SEED_ENABLED ? 650 : 0'));

  const timetableStoreSrc = fs.readFileSync(path.join(repoRoot, 'src/stores/timetableCatalogStore.ts'), 'utf8');
  assert.ok(timetableStoreSrc.includes('IS_DEMO_SEED_ENABLED ? RITSUMEI_SYLLABUS : []'));

  const komaProfileHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useKomaProfileState.ts'), 'utf8');
  assert.ok(komaProfileHookSrc.includes('IS_DEMO_SEED_ENABLED ? DEFAULT_KONOMI_CARDS : []'));

  const matcherSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/timetableMatcher.ts'), 'utf8');
  assert.ok(matcherSrc.includes("IS_DEMO_SEED_ENABLED ? '在学生の講義評価を確認できます。' : ''"));
  assert.ok(matcherSrc.includes('IS_DEMO_SEED_ENABLED ? 4.2 : 0'));

  const serviceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const workspaceSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/workspaceService.ts'), 'utf8');
  assert.ok(serviceSrc.includes("export * from '@/lib/komanavi/workspaceAndRealtimeService'"));
  assert.ok(workspaceSvcSrc.includes('fav: favEntry ? Boolean(favEntry.is_favorite) : false'));
  assert.equal(workspaceSvcSrc.includes('!b.is_minor && b.sort_order <= 3'), false);

  const homeBoardSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8');
  assert.equal(homeBoardSrc.includes('props.boardDirectory.slice(0, 4)'), false);

  const seedCoreSrc = fs.readFileSync(path.join(repoRoot, 'src/data/seedCore.ts'), 'utf8');
  assert.ok(seedCoreSrc.includes("process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED === 'true'"));
  assert.equal(seedCoreSrc.includes("NODE_ENV !== 'production'"), false);

  const campusFeedSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/campusFeed.ts'), 'utf8');
  assert.ok(campusFeedSrc.includes("process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED === 'true'"));
  assert.equal(campusFeedSrc.includes("NODE_ENV !== 'production'"), false);
});
