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
  getInitialDemoCampusData,
  getInitialDemoDmThreads,
  getInitialDemoFriendNotes,
  getInitialDemoKomaProfiles,
  getInitialDemoKomaThreads,
  getInitialDemoNotifications,
  getInitialDemoPlans,
  getInitialDemoPosts,
} = await import('../../data/seed.ts');
const { loadCampusFeedPosts, buildDefaultCampusFeedPosts } = await import('../campusFeed.ts');
const { CAMPUS_GROUP_CATEGORIES, buildDefaultCampusGroups, formatLastConversationLabel } = await import('../campusGroups.ts');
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

test('formatLastConversationLabel formats minutes, hours, and days ago conversation timestamps accurately', () => {
  const now = Date.parse('2026-12-07T12:00:00.000Z');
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
  assert.ok(groupUi.includes("'交流': '交流'"));

  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207070000_add_koryu_campus_group_category.sql'),
    'utf8'
  );
  assert.ok(migrationSql.includes("'交流'"));
});
