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
  DEFAULT_PUBLIC_APP_URL,
  resolvePublicAppOrigin,
  buildFriendInviteUrl,
  parseFriendInvitePayload,
} = await import('../appUrl.ts');
const { searchCampusNearbyPlaces } = await import('../campusPlaceSearch.ts');
const { formatNoticeRowToMessage } = await import('../universityNoticeService.ts');
const { getJstDayKey, isSameJstDay, composeEffectiveNotices } = await import('../noticeEngine.ts');
const { mergeClubExtras } = await import('../campusGroups.ts');

test.after(() => {
  resolveAliasHook.deregister();
});

test('1. QR URL resolver blocks localhost/capacitor origins and parses invites accurately', () => {
  assert.equal(resolvePublicAppOrigin('http://localhost:3000'), DEFAULT_PUBLIC_APP_URL);
  assert.equal(resolvePublicAppOrigin('https://localhost'), DEFAULT_PUBLIC_APP_URL);
  assert.equal(resolvePublicAppOrigin('capacitor://localhost'), DEFAULT_PUBLIC_APP_URL);
  assert.equal(resolvePublicAppOrigin('http://127.0.0.1:3000'), DEFAULT_PUBLIC_APP_URL);
  assert.equal(resolvePublicAppOrigin('https://www.komanavi.app/'), 'https://www.komanavi.app');

  const qrUrl = buildFriendInviteUrl({
    name: 'さくら',
    doodleIdx: 12,
    faculty: '情報理工学部',
    uni: '立命館大学',
    uid: 'user-123',
  });
  assert.ok(qrUrl.startsWith('https://komanavi.app/?add_friend='));
  assert.equal(qrUrl.includes('localhost'), false);

  const parsed = parseFriendInvitePayload(qrUrl);
  assert.equal(parsed?.name, 'さくら');
  assert.equal(parsed?.doodleIdx, 12);
  assert.equal(parsed?.faculty, '情報理工学部');
  assert.equal(parsed?.uni, '立命館大学');
  assert.equal(parsed?.uid, 'user-123');

  const schemeParsed = parseFriendInvitePayload('komanavi://invite?add_friend=%E3%82%8C%E3%82%93|5|%E6%B3%95%E5%AD%A6%E9%83%A8|%E7%AB%8B%E5%91%BD%E9%A4%A8%E5%A4%A7%E5%AD%A6');
  assert.equal(schemeParsed?.name, 'れん');
  assert.equal(schemeParsed?.doodleIdx, 5);
});

test('2. Worldwide location search uses global Nominatim query without Kyoto campus fallback', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  globalThis.fetch = async (input) => {
    capturedUrl = String(input);
    return new Response(
      JSON.stringify([
        {
          place_id: 991,
          name: '서울숲',
          display_name: '서울숲, 성수동1가, 성동구, 서울특별시, 대한민국',
          lat: '37.5443878',
          lon: '127.0374424',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
  try {
    const res = await searchCampusNearbyPlaces('서울숲', [35.0324, 135.7243]);
    assert.ok(capturedUrl.includes('nominatim.openstreetmap.org/search'));
    assert.equal(capturedUrl.includes('bounded=1'), false, 'Worldwide search must not restrict to bounded=1');
    assert.equal(res.length, 1);
    assert.equal(res[0].name, '서울숲');
    assert.ok(Math.abs(res[0].lat - 37.5443878) < 0.001);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Offline/empty response must never fabricate a fake Kyoto pin named 서울숲
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  try {
    const offline = await searchCampusNearbyPlaces('서울숲', [35.0324, 135.7243]);
    assert.deepEqual(offline, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('3. DM academic notices emit a concise summary and URL while Home notices reset daily in JST', () => {
  const dmMsg = formatNoticeRowToMessage({
    id: 'row-1',
    course_title: '春学期 履修登録の確認と修正期間について',
    notice_type: 'academic',
    target_date: '2026-12-08',
    detail: '履修登録は4月1日から開始します。修正期限は4月10日です。',
    source_url: 'https://www.ritsumei.ac.jp/news/article/?id=999',
    created_at: '2026-12-08T09:00:00+09:00',
  });
  assert.equal(
    dmMsg.text,
    '【学事・教務通知】春学期 履修登録の確認と修正期間について\n履修登録は4月1日から開始します。\n修正期限は4月10日です。\nhttps://www.ritsumei.ac.jp/news/article/?id=999'
  );
  assert.equal(dmMsg.text.includes('履修登録は4月1日から開始します。'), true);

  const dec8MorningJstMs = Date.parse('2026-12-08T01:00:00+09:00'); // Dec 8 JST
  assert.equal(getJstDayKey(dec8MorningJstMs), '2026-12-08');
  assert.equal(isSameJstDay('2026-12-07T23:59:59+09:00', dec8MorningJstMs), false);
  assert.equal(isSameJstDay('2026-12-08T00:00:01+09:00', dec8MorningJstMs), true);

  const composed = composeEffectiveNotices({
    uni: '立命館大学',
    nowMs: dec8MorningJstMs,
    remoteNotices: [
      {
        id: 'uni-yesterday',
        important: false,
        tag: '大学お知らせ',
        title: '昨日の学事お知らせ',
        time: '昨日',
        detail: '昨日配信',
        category: 'university',
        publishedAtIso: '2026-12-07T18:00:00+09:00',
      },
      {
        id: 'uni-today',
        important: false,
        tag: '大学お知らせ',
        title: '本日の学事お知らせ',
        time: '今日',
        detail: '今日配信',
        category: 'university',
        publishedAtIso: '2026-12-08T00:15:00+09:00',
      },
    ],
    cancelNotices: [],
    enrolledCourses: [],
  });
  assert.equal(composed.some((n) => n.id === 'uni-yesterday'), false, 'Yesterday university notice must reset on new JST day');
  assert.equal(composed.some((n) => n.id === 'uni-today'), true);
});

test('4. Group join persistence preserves joinedOverride and onboarding/branding contracts match', () => {
  const baseRoom = {
    id: 'cg_test',
    universityName: '立命館大学',
    category: '勉強・試験',
    title: 'テスト',
    description: 'テスト',
    campusSpot: '図書館',
    scheduleLabel: '水2限',
    genderPolicy: 'mixed_3plus',
    minMembers: 3,
    maxMembers: 6,
    memberNames: ['さくら'],
    hostName: 'さくら',
    hostTrustTemp: 75,
    joined: false,
    messages: [],
    createdAt: '2026-12-08T00:00:00.000Z',
  };
  const joinedRoom = mergeClubExtras(baseRoom, { joinedOverride: true });
  assert.equal(joinedRoom.joined, true);
  const leftRoom = mergeClubExtras(joinedRoom, { joinedOverride: false });
  assert.equal(leftRoom.joined, false);

  const globalsCss = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  assert.ok(globalsCss.includes('.font-brand-serif {') && globalsCss.includes('font-family: inherit;'));

  const stylesXml = fs.readFileSync(path.join(repoRoot, 'android/app/src/main/res/values/styles.xml'), 'utf8');
  assert.ok(stylesXml.includes('@drawable/splash_empty'));

  const wizardSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaOnboardingWizard.tsx'), 'utf8');
  assert.ok(wizardSrc.includes('TOTAL_WIZARD_STEPS = 5'));
  assert.ok(wizardSrc.includes('<KomaOnboardingStepRenderer'));
  const stepRendererSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaOnboardingStepRenderer.tsx'), 'utf8');
  assert.ok(stepRendererSrc.includes('<KomaAgeWheelPicker'));

  // No window.location.origin leaks should remain in src/
  const walkTsFiles = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTsFiles(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const file of walkTsFiles(path.join(repoRoot, 'src'))) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(src.includes('window.location.origin'), false, `Unexpected window.location.origin in ${file}`);
  }
});

test('5. Chronological sorting, KomaTomo 3-day/1-month cooldowns, Release demo isolation, Support mailto & Tutorial parity', async () => {
  const {
    getLatestThreadMessage,
    getThreadLastMessageTimestamp,
    sortMessagesChronologically,
    sortThreadsPinnedFirstNewest,
  } = await import('../threadSort.ts');
  const sorted = sortMessagesChronologically([
    { id: 'm3', createdAtIso: '2026-12-08T12:00:00Z', time: '12:00' },
    { id: 'm1', createdAtIso: '2026-12-08T10:00:00Z', time: '10:00' },
    { id: 'm2', createdAtIso: '2026-12-08T11:00:00Z', time: '11:00' },
  ]);
  assert.deepEqual(sorted.map((m) => m.id), ['m1', 'm2', 'm3']);

  const latestOutOfOrder = getLatestThreadMessage([
    { id: 'm3', createdAtIso: '2026-12-08T12:00:00Z', time: '12:00' },
    { id: 'm1', createdAtIso: '2026-12-08T10:00:00Z', time: '10:00' },
    { id: 'm2', createdAtIso: '2026-12-08T11:00:00Z', time: '11:00' },
  ]);
  assert.equal(latestOutOfOrder?.id, 'm3');

  const staleThreadTs = getThreadLastMessageTimestamp({
    id: 'dm_stale',
    lastMessageAt: '2026-12-08T10:00:00Z',
    messages: [{ id: 'm_new', createdAtIso: '2026-12-08T13:00:00Z', time: '13:00' }],
  });
  assert.equal(staleThreadTs, Date.parse('2026-12-08T13:00:00Z'));

  const sortedThreads = sortThreadsPinnedFirstNewest(
    [
      { id: 'older', messages: [{ createdAtIso: '2026-12-08T09:00:00Z' }] },
      { id: 'newer', messages: [{ createdAtIso: '2026-12-08T13:00:00Z' }] },
    ],
    []
  );
  assert.deepEqual(sortedThreads.map((t) => t.id), ['newer', 'older']);

  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/hooks/useRichChatThreadWindow.ts'), 'utf8');
  assert.ok(richChatSrc.includes('scrollThreadToBottom'));
  assert.ok(richChatSrc.includes('useLayoutEffect'));
  assert.ok(richChatSrc.includes('prependAnchorRef'));

  const msgListSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesInboxList.tsx'), 'utf8');
  assert.ok(msgListSrc.includes('getLatestThreadMessage'));

  const {
    KOMA_REQUEST_VALID_MS,
    KOMA_REJECT_COOLDOWN_MS,
    getKomaRequestBlockStatus,
    isIncomingKomaRequestExpired,
  } = await import('../komaRequestCooldown.ts');
  assert.equal(KOMA_REQUEST_VALID_MS, 3 * 24 * 60 * 60 * 1000);
  assert.equal(KOMA_REJECT_COOLDOWN_MS, 30 * 24 * 60 * 60 * 1000);

  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  assert.equal(
    getKomaRequestBlockStatus({ peerA: { sentAtMs: now - 3_600_000 } }, 'peerA', now).reason,
    'sent_cooldown'
  );
  assert.equal(
    getKomaRequestBlockStatus({ peerA: { sentAtMs: now - KOMA_REQUEST_VALID_MS - 1000 } }, 'peerA', now).blocked,
    false
  );
  assert.equal(
    getKomaRequestBlockStatus({ peerB: { rejectedAtMs: now - 5 * 86_400_000 } }, 'peerB', now).reason,
    'rejected_cooldown'
  );
  assert.equal(
    getKomaRequestBlockStatus({ peerB: { rejectedAtMs: now - KOMA_REJECT_COOLDOWN_MS - 1000 } }, 'peerB', now).blocked,
    false
  );
  assert.equal(isIncomingKomaRequestExpired('2026-12-01T00:00:00Z', now), true);
  assert.equal(isIncomingKomaRequestExpired('2026-12-07T00:00:00Z', now), false);

  const { buildSupportMailtoHref, SUPPORT_REPORT_RECIPIENTS } = await import('../komanaviService.ts');
  assert.deepEqual(SUPPORT_REPORT_RECIPIENTS, ['support@komanavi.app']);
  const mailto = buildSupportMailtoHref('テスト件名', '本文テスト');
  assert.ok(mailto.startsWith('mailto:support@komanavi.app?'));
  assert.ok(mailto.includes('subject=') && mailto.includes('body='));

  const tutorialSrc = fs.readFileSync(path.join(repoRoot, 'src/components/TutorialOverlay.tsx'), 'utf8') + '\n' +
    fs.readFileSync(path.join(repoRoot, 'src/components/tutorial/TutorialStepDefinitions.ts'), 'utf8');
  assert.equal(tutorialSrc.includes('tutorial-meetup-open-map'), false, 'Stale meetup map drawer target must not linger in tutorial');
  assert.ok(tutorialSrc.includes('8つの公式掲示板'));
  assert.ok(tutorialSrc.includes('ミニ板'));
  assert.ok(tutorialSrc.includes('自分のAI APIキー'));
});
