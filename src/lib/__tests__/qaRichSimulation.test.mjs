import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageMainViewSourceFiles, readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..', '..');

test('QA preservation helper isolates Release, Guest, and authenticated sessions from demo data', async () => {
  const {
    DEMO_POST_IDS,
    DEMO_DM_THREAD_IDS,
    DEMO_KOMA_THREAD_IDS,
    DEMO_FRIEND_NOTE_IDS,
    shouldUseDemoSeeds,
    shouldPreserveQaDemoData,
    mergeQaDemoById,
    filterOutDemoPosts,
    filterOutDemoDmThreads,
    filterOutDemoKomaThreads,
    filterOutDemoFriendNotes,
  } = await import('../../data/seedCore.ts');

  assert.equal(shouldUseDemoSeeds('00000000-0000-4000-8000-000000000001'), false);
  assert.equal(shouldPreserveQaDemoData(false, false), false, 'Release build never preserves demo data');
  assert.equal(shouldPreserveQaDemoData(true, true), false, 'Guest mode never shows demo data');
  assert.equal(shouldPreserveQaDemoData(true, false), true, 'Unauthenticated QA session can use demo data');
  assert.equal(
    shouldPreserveQaDemoData(true, false, '00000000-0000-4000-8000-000000000001'),
    false,
    'Authenticated sessions never preserve demo data'
  );

  // Expanded seed baseline verification + filter isolation in Release/Guest
  assert.ok(DEMO_POST_IDS.size >= 22, 'QA baseline covers 22+ demo board posts');
  assert.ok(DEMO_DM_THREAD_IDS.size >= 9, 'QA baseline covers 9+ demo DM threads; the official notice thread is real, not demo data');
  assert.ok(DEMO_KOMA_THREAD_IDS.size >= 5, 'QA baseline covers 5+ demo KomaTomo threads');
  assert.ok(DEMO_FRIEND_NOTE_IDS.size >= 10, 'QA baseline covers 10+ demo friend notes');

  const demoPosts = Array.from(DEMO_POST_IDS).map((id) => ({ id, title: `demo ${id}` }));
  const demoDms = Array.from(DEMO_DM_THREAD_IDS).map((id) => ({ id }));
  const demoKomas = Array.from(DEMO_KOMA_THREAD_IDS).map((id) => ({ id }));
  const demoNotes = Array.from(DEMO_FRIEND_NOTE_IDS).map((id) => ({ id }));

  assert.equal(filterOutDemoPosts(demoPosts).length, 0, 'all expanded demo posts strip cleanly');
  assert.equal(filterOutDemoDmThreads(demoDms).length, 0, 'all expanded demo DMs strip cleanly');
  assert.equal(filterOutDemoKomaThreads(demoKomas).length, 0, 'all expanded KomaTomo threads strip cleanly');
  assert.equal(filterOutDemoFriendNotes(demoNotes).length, 0, 'all expanded friend notes strip cleanly');

  const seedSrc = fs.readFileSync(path.join(repoRoot, 'src/data/seed.ts'), 'utf8');
  for (const postId of DEMO_POST_IDS) {
    assert.ok(seedSrc.includes(`id: '${postId}'`), `seed.ts contains ${postId}`);
  }
  for (const dmId of DEMO_DM_THREAD_IDS) {
    assert.ok(seedSrc.includes(`id: '${dmId}'`), `seed.ts contains ${dmId}`);
  }

  const realPost = { id: 'real-uuid-post-1', title: 'リアル投稿' };
  const merged = mergeQaDemoById([realPost, demoPosts[0]], demoPosts);
  assert.equal(merged[0].id, 'real-uuid-post-1');
  assert.equal(merged.length, demoPosts.length + 1, 'mergeQaDemoById deduplicates by id');
});

test('QA realistic human timing helpers scale naturally with text length and randomize cadence', async () => {
  const {
    computeReadDelayMs,
    computeTypingDelayMs,
    computeBoardReplyDelayMs,
    computeAmbientNextDelayMs,
  } = await import('../qaLiveSimulation.ts');

  const shortRead = computeReadDelayMs('うん', () => 0.5);
  const longRead = computeReadDelayMs('今日3限終わったあと、図書館2Fでレジュメ整理しつつお茶しませんか？', () => 0.5);
  assert.ok(shortRead >= 750 && shortRead <= 2600);
  assert.ok(longRead > shortRead, 'longer incoming messages take slightly longer to read');

  const shortType = computeTypingDelayMs('了解！', () => 0.5);
  const longType = computeTypingDelayMs('昨年の傾向だと配布プリントの太字部分と演習例題が中心でしたよ！', () => 0.5);
  assert.ok(shortType >= 950 && shortType <= 5200);
  assert.ok(longType > shortType, 'longer replies take proportionally longer to type');

  const boardDelay = computeBoardReplyDelayMs(() => 0.4);
  assert.ok(boardDelay >= 2400 && boardDelay <= 6800);

  const minNext = computeAmbientNextDelayMs(false, () => 0);
  const maxNext = computeAmbientNextDelayMs(false, () => 1);
  assert.ok(minNext >= 7200 && maxNext <= 19000 && maxNext > minNext);
  const burstNext = computeAmbientNextDelayMs(true, () => 0.5);
  assert.ok(burstNext < 6000);
});

test('QA context-aware generators avoid repeating recent chat replies and follow conversation context', async () => {
  const {
    generateQaDmReply,
    generateQaKomaReply,
    generateQaGroupMemberReply,
    generateQaBoardComment,
    generateQaFeedComment,
    pickQaGroupPulseMessage,
  } = await import('../qaLiveSimulation.ts');

  const firstLunch = generateQaDmReply('はるか', '今日のお昼ごはん何食べる？', '友だち', []);
  assert.ok(firstLunch.length > 0);
  const secondLunch = generateQaDmReply('はるか', '今日のお昼ごはん何食べる？', '友だち', [
    { from: 'them', text: firstLunch },
  ]);
  assert.notEqual(secondLunch, firstLunch, 'non-repeating history filter varies repeated topic replies');

  const photoReply = generateQaKomaReply('そうた', '', true);
  assert.ok(photoReply.includes('写真') || photoReply.includes('1枚'));

  const groupReply = generateQaGroupMemberReply(
    [
      { name: 'はるか', campusMeta: '法学部 3回生' },
      { name: 'けんた', campusMeta: '経済学部 2回生' },
    ],
    'あなた',
    '今日図書館どこ空いてますか？',
    [{ from: 'はるか', senderName: 'はるか', text: 'ナイス共有です！' }]
  );
  assert.equal(groupReply.senderName, 'けんた', 'avoids repeating the exact last speaker in group chats');

  const boardReply = generateQaBoardComment('憲法Ⅰ過去問', 'レジュメどこにありますか？', true, []);
  assert.equal(boardReply.isOp, false);
  assert.ok(boardReply.text.length > 0);

  const feedComment = generateQaFeedComment('生協カフェで作業中', true, 'あなた', []);
  assert.ok(feedComment.authorName && feedComment.text);

  const groupPulse = pickQaGroupPulseMessage('空きコマ図書館もくもく勉強会', [{ name: 'みお' }], 1, []);
  assert.ok(groupPulse.text.length > 0);
});

test('Static invariants: useQaAmbientSimulation stays light and zero var(--kn-*)/NN regressions', () => {
  const ambientSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useQaAmbientSimulation.ts'), 'utf8');
  assert.equal(ambientSrc.includes("from '@/data/seed'"), false);

  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadView.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/hooks/useRichChatThreadWindow.ts'), 'utf8');
  assert.ok(richChatSrc.includes('externalPartnerTyping'));
  assert.ok(richChatSrc.includes('lastOutgoingRead'));

  const touchedFiles = [
    ...pageMainViewSourceFiles,
    'src/components/RichChatThreadViewContent.tsx',
    'src/components/MessagesChapter.tsx',
    'src/components/KomaTomoChapter.tsx',
    'src/components/koma/CampusGroupsAndOpenChat.tsx',
    'src/components/koma/CampusInstagramFeed.tsx',
    'src/components/TutorialOverlay.tsx',
    'src/components/GuestEntryPopup.tsx',
  ];
  for (const rel of touchedFiles) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(/var\(--kn-[^)]+\)\/\d+/.test(content), false, `${rel} must not use Tailwind var(--kn-*)/NN`);
  }
});

test('Guest tutorial curation, pastel badges, matte-black CTAs, and post-tutorial popup contracts', async () => {
  const { GUEST_TUTORIAL_STEP_META, INTERACTIVE_TUTORIAL_STEP_META } = await import('../../data/tutorialStepMeta.ts');
  assert.equal(GUEST_TUTORIAL_STEP_META.length, 7);
  assert.equal(INTERACTIVE_TUTORIAL_STEP_META.length, 10);
  assert.equal(
    GUEST_TUTORIAL_STEP_META.some((step) => step.id === 'messages_meetup_pin'),
    false,
    'guest tutorial must not include member-only DM composer step'
  );
  const guestPastExamStep = GUEST_TUTORIAL_STEP_META.find((step) => step.id === 'past_exam_ai');
  assert.equal(
    guestPastExamStep?.keepOverlayOnAdvance,
    false,
    'guest past_exam_ai must close the course sheet before advancing to home_board_sort'
  );

  const tutorialSrc = fs.readFileSync(path.join(repoRoot, 'src/components/TutorialOverlay.tsx'), 'utf8');
  const navigationSrc = fs.readFileSync(path.join(repoRoot, 'src/components/TutorialNavigationControls.tsx'), 'utf8');
  assert.ok(tutorialSrc.includes('crayon-yellow-badge'), 'matches app board crayon-yellow-badge style');
  assert.ok(navigationSrc.includes('bg-[var(--kn-brand)]'), 'matte-black start/CTA token');
  assert.ok(tutorialSrc.includes('getAnimations') && tutorialSrc.includes('readyForTargetTap'), 'waits for entrance animations before locking spotlight');

  const popupSrc = fs.readFileSync(path.join(repoRoot, 'src/components/GuestEntryPopup.tsx'), 'utf8');
  assert.ok(popupSrc.includes('z-[85]'), 'renders above tutorial HUD and backdrops');
  assert.ok(popupSrc.includes('anim-pop-burst'), 'uses center pop burst motion');
  assert.ok(popupSrc.includes("{isEntry ? '大学を選ぶ' : '会員登録'}"), 'uses current entry and post-tutorial headlines');
  assert.equal(popupSrc.includes('本当にゲストのまま続けますか'), false, 'removes old wordy headline');
  assert.equal(/transition-all/.test(popupSrc), false, 'no transition-all on GuestEntryPopup');

  const authGateSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AuthGateSheet.tsx'), 'utf8');
  const komaSrc = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaTomoChapterEntryViews.tsx'), 'utf8');
  const msgSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8');
  assert.ok(authGateSrc.includes('bg-[var(--kn-brand)]'), 'AuthGateSheet register button uses the brand token');
  assert.ok(msgSrc.includes('bg-[var(--kn-brand)]'), 'Messages guest lock CTA uses the brand token');
  assert.ok(komaSrc.includes('bg-[var(--kn-brand)]') && komaSrc.includes('大学メイト'), 'KomaTomo guest CTA uses the brand token and remains labeled 大学メイト');
  assert.equal(komaSrc.includes('同性空きコマメイト'), false, 'removes 同性空きコマメイト from KomaTomoChapter');
  assert.equal(tutorialSrc.includes('同性空きコマメイト'), false, 'removes 同性空きコマメイト from TutorialOverlay');

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');
  const authHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useAuthSession.ts'), 'utf8');
  const enterGuestStart = authHookSrc.indexOf('const handleEnterGuest = useCallback(');
  const enterGuestSlice = authHookSrc.slice(enterGuestStart, enterGuestStart + 2500);
  assert.ok(
    pageSrc.includes('<AppOverlaysHost') && overlaysSrc.includes('onEnterGuest={handleEnterGuest}') &&
      enterGuestStart >= 0 &&
      enterGuestSlice.includes("const guestNickname = 'ゲストユーザー';") &&
      enterGuestSlice.includes('p.setNickname(guestNickname);') &&
      enterGuestSlice.includes('nickname: guestNickname,'),
    'onEnterGuest sets guest nickname explicitly to ゲストユーザー without inheriting prior account nickname'
  );
  const cleanupHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useAccountCleanup.ts'), 'utf8');
  assert.ok(
    overlaysSrc.includes('onLogout={handleLogout}') &&
      /const handleLogout = useCallback\(\(\) => \{[\s\S]{0,1200}setNickname\(''\);/.test(cleanupHookSrc),
    'onLogout resets nickname so prior account nickname never leaks into guest sessions'
  );
});
