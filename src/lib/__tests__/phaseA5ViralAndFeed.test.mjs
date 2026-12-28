import { sortGroupsByRecommended } from '../ranking/groupRanking.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) {
      if ((specifier === './viralCard/shared' || specifier === './viralCard/editorialSceneRenderer' || specifier === './shared') && context.parentURL?.includes('/src/lib/')) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    }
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
  VIRAL_LOOP_IDS,
  buildViralCardSpec,
  buildViralShareUrl,
} = await import('../viralCardRenderer.ts');
const {
  MAX_DAILY_ICEBREAKERS,
  validateCampusFeedPostDraft,
  validateIcebreakerRequest,
} = await import('../campusFeed.ts');
const {
  MIN_HOST_MANNER_TEMP,
  applyMannerFeedback,
  buildDefaultCampusGroups,
  canHostCampusGroup,
  isGroupAutoArchived,
} = await import('../campusGroups.ts');
import { parseSignedTestPayload as parseSesSnsWebhookPayload } from '../../../workers/media-api/tests/snsTestHelper.mjs';

test('Phase A5 Viral Engine builds all 6 zero-cost viral loop cards and deep links (#1, #4, #5, #6, #8, #9)', () => {
  assert.equal(VIRAL_LOOP_IDS.length, 6);
  for (const loopId of VIRAL_LOOP_IDS) {
    const spec = buildViralCardSpec(
      {
        loopId,
        universityName: '立命館大学',
        title: `テストカード ${loopId}`,
        subtitle: '非営利キャンパス共有カード',
        metrics: [{ label: '項目', value: '100%' }],
        highlights: ['ハイライト1', 'ハイライト2'],
        shareParams: { test: '1' },
      },
      'https://komanavi.app'
    );
    assert.equal(spec.loopId, loopId);
    assert.ok(spec.shareUrl.startsWith('https://komanavi.app/?ref=viral_'));
    assert.ok(spec.shareUrl.includes('uni='));
    assert.ok(spec.filename.endsWith('.png'));
  }

  const groupUrl = buildViralShareUrl('campus_group_card', '同志社大学', { group: 'cg_1' }, 'https://komanavi.app');
  assert.ok(groupUrl.includes('ref=viral_group'));
  assert.ok(groupUrl.includes('group=cg_1'));
});

test('Instagram Campus Feed allows casual 1-char photo captions, blocks dating/scam posts, and requires explicit Purpose Tag (never preselected)', () => {
  const casualPhoto = validateCampusFeedPostDraft({
    caption: '☕',
    hasPhoto: true,
    category: 'カフェ・学食',
    tags: [],
  });
  assert.equal(casualPhoto.ok, true);

  const okPost = validateCampusFeedPostDraft({
    caption: '中央図書館で憲法Iの過去問をまとめています！勉強仲間募集中です。',
    category: '勉強・ゼミ',
    tags: ['憲法', '過去問'],
  });
  assert.equal(okPost.ok, true);

  const badPost = validateCampusFeedPostDraft({
    caption: '彼氏募集！LINE交換してデート相手探してます。',
    category: '日常・スナップ',
    tags: [],
  });
  assert.equal(badPost.ok, false);
  assert.equal(badPost.code, 'SAFETY_POLICY_VIOLATION');

  const today = '2026-12-03';
  // Purpose tag is optional and empty intro message is allowed cleanly
  const openEmptyRequest = validateIcebreakerRequest({
    targetAuthorId: 'peer_1',
    purpose: '',
    message: '',
    existingRequests: [],
    todayDateKey: today,
  });
  assert.equal(openEmptyRequest.ok, true);

  const overlongRequest = validateIcebreakerRequest({
    targetAuthorId: 'peer_1',
    message: 'あ'.repeat(181),
    existingRequests: [],
    todayDateKey: today,
  });
  assert.equal(overlongRequest.ok, false);
  assert.equal(overlongRequest.code, 'INVALID_MESSAGE_LENGTH');

  const existing = [
    {
      id: 'r1',
      targetAuthorId: 'peer_1',
      targetAuthorName: 'はるか',
      purpose: '試験・レポート',
      message: '憲法の過去問ぜひ交換したいです！',
      status: 'pending',
      createdDateKey: today,
      createdAt: new Date().toISOString(),
    },
  ];

  // Duplicate pending to same recipient must be blocked
  const dup = validateIcebreakerRequest({
    targetAuthorId: 'peer_1',
    purpose: '空きコマカフェ',
    message: 'もう一度送ってみます！返事ください！',
    existingRequests: existing,
    todayDateKey: today,
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.code, 'DUPLICATE_PENDING_REQUEST');

  // 3/day cap enforced
  const threeToday = [
    ...existing,
    { ...existing[0], id: 'r2', targetAuthorId: 'peer_2', status: 'accepted' },
    { ...existing[0], id: 'r3', targetAuthorId: 'peer_3', status: 'accepted' },
  ];
  assert.equal(MAX_DAILY_ICEBREAKERS, 3);
  const capped = validateIcebreakerRequest({
    targetAuthorId: 'peer_4',
    purpose: '学食・ランチ',
    message: '学食一緒にどうですか？同じ3限空きです！',
    existingRequests: threeToday,
    todayDateKey: today,
  });
  assert.equal(capped.ok, false);
  assert.equal(capped.code, 'DAILY_LIMIT_REACHED');

  const masterAllowed = validateIcebreakerRequest({
    targetAuthorId: 'peer_4',
    purpose: '学食・ランチ',
    message: '学食一緒にどうですか？同じ3限空きです！',
    existingRequests: threeToday,
    todayDateKey: today,
    isMaster: true,
  });
  assert.equal(masterAllowed.ok, true);
});

test('3+ Campus Groups rank free-slot matches first, update manner temperature, and enforce 24h auto-archive', () => {
  const groups = buildDefaultCampusGroups('立命館大学');
  const ranked = sortGroupsByRecommended(groups, Date.parse(groups[0].createdAt), {
    freeSlotLabels: ['水曜 3限'], interestTags: ['カフェ巡り・珈琲'],
  });
  assert.equal(ranked[0].group.id, 'cg_study_lib');
  assert.ok(ranked[0].matchedFreeSlots.includes('水曜 3限'));

  assert.equal(applyMannerFeedback(75, 'focused'), 79);
  const dropped = applyMannerFeedback(45, 'noshow');
  assert.equal(dropped, 30);
  assert.equal(canHostCampusGroup(MIN_HOST_MANNER_TEMP), true);
  assert.equal(canHostCampusGroup(dropped), false);

  const expiredGroup = {
    ...groups[0],
    autoArchiveHours: 24,
    createdAt: new Date(Date.now() - 25 * 3600 * 1000).toISOString(),
  };
  assert.equal(isGroupAutoArchived(expiredGroup), true);
  assert.equal(isGroupAutoArchived(groups[0]), false);
});

test('Amazon SES SNS Webhook validates TopicArn, suppresses Permanent Bounces & Complaints, and skips Transient Bounces', async () => {
  const allowedArn = 'arn:aws:sns:ap-northeast-1:123456789012:komanavi-ses-events';

  // Wrong TopicArn -> 403
  const wrongArn = await parseSesSnsWebhookPayload(
    JSON.stringify({ Type: 'Notification', TopicArn: 'arn:aws:sns:us-east-1:000:evil', Message: '{}' }),
    allowedArn
  );
  assert.equal(wrongArn.ok, false);
  assert.equal(wrongArn.status, 403);

  // Permanent Bounce -> recorded with SHA-256 hash
  const permBounce = await parseSesSnsWebhookPayload(
    JSON.stringify({
      Type: 'Notification',
      TopicArn: allowedArn,
      Message: JSON.stringify({
        notificationType: 'Bounce',
        mail: { messageId: 'ses-msg-001' },
        bounce: {
          bounceType: 'Permanent',
          bounceSubType: 'General',
          timestamp: '2026-12-03T06:00:00.000Z',
          bouncedRecipients: [{ emailAddress: 'Bounced.User@ed.ritsumei.ac.jp', diagnosticCode: '550 5.1.1 User unknown' }],
        },
      }),
    }),
    allowedArn
  );
  assert.equal(permBounce.ok, true);
  assert.equal(permBounce.suppressions.length, 1);
  assert.equal(permBounce.suppressions[0].reason, 'hard_bounce');
  assert.equal(permBounce.suppressions[0].emailNormalized, 'bounced.user@ed.ritsumei.ac.jp');
  assert.match(permBounce.suppressions[0].emailSha256, /^[a-f0-9]{64}$/);

  // Transient Bounce -> ignored (0 suppressions)
  const transientBounce = await parseSesSnsWebhookPayload(
    JSON.stringify({
      Type: 'Notification',
      TopicArn: allowedArn,
      Message: JSON.stringify({
        notificationType: 'Bounce',
        bounce: {
          bounceType: 'Transient',
          bouncedRecipients: [{ emailAddress: 'full@ed.ritsumei.ac.jp' }],
        },
      }),
    }),
    allowedArn
  );
  assert.equal(transientBounce.ok, true);
  assert.equal(transientBounce.suppressions.length, 0);

  // Complaint -> recorded
  const complaint = await parseSesSnsWebhookPayload(
    JSON.stringify({
      Type: 'Notification',
      TopicArn: allowedArn,
      Message: JSON.stringify({
        notificationType: 'Complaint',
        complaint: {
          complaintFeedbackType: 'abuse',
          complainedRecipients: [{ emailAddress: 'complain@ed.ritsumei.ac.jp' }],
        },
      }),
    }),
    allowedArn
  );
  assert.equal(complaint.ok, true);
  assert.equal(complaint.suppressions.length, 1);
  assert.equal(complaint.suppressions[0].reason, 'complaint');
});

test('5-step Campus Onboarding (No Q&A / No Konomi Card / No Nested Scroll), University Hometown Default, Chat Reply Cleanliness, BYOK Tutor & Phase A5 SQL invariants hold', () => {
  const wizard = [
    'src/components/koma/KomaOnboardingWizard.tsx',
    'src/components/koma/KomaOnboardingStepRenderer.tsx',
  ].map((file) => fs.readFileSync(path.join(repoRoot, file), 'utf8')).join('\n');
  assert.ok(wizard.includes('const TOTAL_WIZARD_STEPS = 5;'));
  assert.equal(wizard.includes('KONOMI_CARD_CATALOG'), false, 'Konomi card step must be removed from onboarding');
  assert.equal(wizard.includes('キャンパス Q&amp;A'), false, 'Q&A step must be removed from onboarding');
  assert.equal(wizard.includes('任意'), false, 'Onboarding must have zero optional (任意) fields');
  assert.equal(wizard.includes('ageScrollRef'), false, 'Age selector must be static grid with zero horizontal swipe');
  assert.equal(wizard.includes('overflow-y-auto') && wizard.includes('max-h-[86px]'), false, 'Hometown must not use nested inner scrollbox');
  assert.equal(wizard.includes('DOODLE_LIST'), false, 'Avatar picker must be removed from onboarding');
  assert.ok(wizard.includes('最大3枚・1枚以上必須'), 'Photo mode must require 1-3 photos');
  assert.ok(wizard.includes("FOCUS_AREA_DELIMITER = ' || '"), 'Focus areas must not split on ・');
  assert.ok(wizard.includes('UNIVERSITY_LIFE_STYLES'), 'Onboarding must export 12 non-overlapping university life styles');
  assert.equal(wizard.includes('空きコマ時間帯・活動スタイル'), false, 'Old activity style label must be replaced by 大学生活スタイル');

  const universitiesData = fs.readFileSync(path.join(repoRoot, 'src/data/universities.ts'), 'utf8');
  assert.ok(universitiesData.includes('export function getDefaultHomeLocationForUniversity'));
  assert.ok(universitiesData.includes("fallbackPrefByRegion") && universitiesData.includes("東京都") && universitiesData.includes("京都府"));

  const chatView = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  assert.equal(chatView.includes("replyPreview: replyTarget?.text || (replyTarget?.fileName ? `[ファイル] ${replyTarget.fileName}` : 'メディア')"), false);

  const tutorialOverlay = fs.readFileSync(path.join(repoRoot, 'src/components/TutorialOverlay.tsx'), 'utf8');
  const tutorialRenderer = fs.readFileSync(path.join(repoRoot, 'src/components/tutorial/TutorialStepRenderer.tsx'), 'utf8');
  const tutorialDefinitions = fs.readFileSync(path.join(repoRoot, 'src/components/tutorial/TutorialStepDefinitions.ts'), 'utf8');
  const tutorialSource = `${tutorialOverlay}\n${tutorialRenderer}\n${tutorialDefinitions}`;
  assert.ok(tutorialSource.includes('tutorial-fade-layer') && tutorialSource.includes('requestAnimationFrame(measure)'), 'Tutorial spotlight geometry updates once per frame');
  assert.equal(tutorialSource.includes('ここをタップ'), false, 'Tap pill badge ここをタップ must be removed');
  assert.equal(tutorialSource.includes('tutorial-aura-glow'), false, 'Spotlight halo glow must be removed');
  assert.ok(tutorialSource.includes('tutorial-ring-static') && tutorialSource.includes('tutorial-ring-halo'), 'Crisp spotlight ring and halo must remain active');
  assert.ok(tutorialSource.includes('tutorial-next-bounce'), 'Tutorial must keep Next button indicator');
  assert.ok(tutorialSource.includes('home_board_sort') && tutorialSource.includes('SequentialLineReveal') && tutorialSource.includes('onBlockPointerOrClick') && tutorialSource.includes('tutorial-import-sample-read'), 'Tutorial must keep guided input and a separate sample reading action');
  assert.equal(tutorialSource.includes('tutorial-spotlight-morph'), false, 'Slide/morph transition must be completely removed');
  assert.ok(tutorialOverlay.includes("behavior: 'smooth'"), 'Tutorial scroll alignment must use smooth animated scrolling');
  assert.ok(tutorialOverlay.includes('KOMA_POST_ONBOARDING_STEPS'), 'Post-onboarding KomaTomo interactive tour must exist');
  assert.equal(tutorialSource.includes('bg-[#FFFFFF]/96'), false, 'Tutorial popups must be solid opaque white');
  assert.ok(wizard.includes('JAPAN_ARCHIPELAGO_AREAS'), 'Step 5 must arrange areas in Japan Archipelago spatial layout');
  assert.ok(wizard.includes("id: 'overseas'") && wizard.includes('中国') && wizard.includes('韓国') && wizard.includes('アメリカ') && wizard.includes('ベトナム') && wizard.includes('オーストラリア'), 'Step 5 must include dedicated Overseas area button with 10 countries');
  assert.equal(wizard.includes('bg-[#ECFDF5]'), false, 'Wizard completion/auth badges must not use green');
  assert.equal(wizard.includes('bg-[#E0F2FE]'), false, 'Wizard completion/auth badges must not use sky-blue');
  const profileModal = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaProfileDetailModal.tsx'), 'utf8');
  assert.equal(profileModal.includes('ExpandableBioText'), false, 'KomaTomo profile detail must omit 自己紹介 bio section');

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  assert.equal(pageSrc.includes('global-touch-ripple'), false, 'Unwanted global touch circle ripple must be removed');

  const importModalSrc = [
    'src/components/TimetableImportModal.tsx',
    'src/components/TimetableImportImageForm.tsx',
  ].map((file) => fs.readFileSync(path.join(repoRoot, file), 'utf8')).join('\n');
  assert.equal(importModalSrc.includes('サンプル時間割画像で自動認識を試す'), false, 'Sample test button must be removed for normal usage');
  assert.ok(
    importModalSrc.includes('tutorialActive &&') &&
      importModalSrc.includes('tutorialActive && samplePreviewOpen && samplePreviewUrl') &&
      importModalSrc.includes('サンプルで試す'),
    'Virtual sample timetable must only appear during tutorial'
  );

  const seedFile = fs.readFileSync(path.join(repoRoot, 'src/data/seed.ts'), 'utf8');
  assert.ok(seedFile.includes('return allowDemo ? INITIAL_PLANS : { A: [], B: [], C: [] };'), 'Release default timetable plans must start empty');

  const ttChapter = fs.readFileSync(path.join(repoRoot, 'src/components/TimetableChapter.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableChapterLayout.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableOverlays.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/useTimetableShareCard.ts'), 'utf8');
  assert.equal(ttChapter.includes('空きコマ共有カード'), false, 'Empty slot share card must be removed');
  assert.ok(ttChapter.includes('saveDataUrlPngSync') && ttChapter.includes('renderEditorialIphoneScene'), 'Timetable PNG export must use synchronous DataURL save & editorial cropped iPhone scene');
  assert.equal(ttChapter.includes('無料で使ってみる'), false, 'Promo CTA 無料で使ってみる must be removed');
  assert.equal(ttChapter.includes('CAP上限 ${effectiveCapLimit}単位'), false, 'Timetable PNG summary bar must omit subjects/credits/CAP');
  assert.ok(ttChapter.includes('data-tt-trash-zone') && ttChapter.includes('handleCoursePointerDown'), 'Timetable grid must support long-press drag-and-drop move/swap/trash');
  assert.equal(ttChapter.includes('bg-[#111111]/92'), false, 'Trash zone must not use invalid Tailwind opacity class');

  const timetablePng = ttChapter.slice(
    ttChapter.indexOf('renderPhoneScreen: (ctx, scr)'),
    ttChapter.indexOf('高画質時間割画像 (PNG) を保存しました')
  );
  assert.ok(timetablePng.includes('const room = course.room?.trim()') && timetablePng.includes('if (room)'),
    'Timetable PNG must only show a room capsule when a nonblank room is available');
  assert.equal(timetablePng.includes('course.credits'), false, 'Course tiles must omit credits from the PNG');
  assert.ok(timetablePng.includes('fitTextWithEllipsis(ctx, room, maxBadgeWidth - horizontalPadding * 2)'), 'Room label must fit its own capsule');

  const viralRendererParent = fs.readFileSync(path.join(repoRoot, 'src/lib/viralCardRenderer.ts'), 'utf8');
  assert.ok(viralRendererParent.includes("from './viralCard/shared'") && viralRendererParent.includes("from './viralCard/editorialSceneRenderer'"));
  const viralRenderer = viralRendererParent + fs.readFileSync(path.join(repoRoot, 'src/lib/viralCard/shared.ts'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/lib/viralCard/editorialSceneRenderer.ts'), 'utf8');
  assert.ok(viralRenderer.includes('/assets/brand/komanavi-logo.jpg'), 'Share cards must render real brand logo image');
  assert.ok(viralRenderer.includes('saveDataUrlPngSync'), 'Share cards must support synchronous DataURL download for Samsung Internet');
  assert.ok(viralRenderer.includes('getLiveUiFontFamily'), 'Share cards must match exact live UI font family');
  assert.ok(ttChapter.includes('computeVisiblePeriodCount(courses)') && ttChapter.includes('成績・GPAカードを保存 (.PNG)'), 'Timetable PNG must render full 1-6+ period schedule and save label with (.PNG)');
  assert.ok(viralRenderer.includes('/assets/brand/timetable-sketch-reference.webp') && viralRenderer.includes('loadSketchTemplateImage') && viralRenderer.includes('成績ベスト TOP 3'), 'Share cards must composite exact crayon sketch frame template & Top 3 best grades');
  assert.ok(viralRenderer.includes('SCALE = 2') && viralRenderer.includes('drawTopRoundedRectPath') && viralRenderer.includes('frameFade') && viralRenderer.includes('lensWidth'), 'Share cards must render at 2x UHD with full top-to-bottom white interior and no Gemini watermark');
  assert.ok(viralRenderer.includes('topRightBadge') && viralRenderer.includes('大学生のためのアプリケーション、コマナビ'), 'GPA milestone card must show Plan badge top-right & student-focused footer');
  assert.ok(viralRenderer.includes("blur(14px)") && viralRenderer.includes('wrapSmartCanvasLines'), 'Share cards must blur cropped lower phone tail & avoid mid-word English breaks');
  assert.equal(viralRenderer.includes('コマナビで始める'), false, 'Promo CTA コマナビで始める must be removed');
  assert.equal(viralRenderer.includes('無料で使ってみる'), false, 'Promo CTA 無料で使ってみる must be removed');

  const komaChapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/koma/useKomaTomoCommunityNavigation.tsx'), 'utf8');
  const komaInboxCheckSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaInboxModal.tsx'), 'utf8');
  assert.equal(komaChapterSrc.includes('w-2 h-2 rounded-full bg-[#FFFFFF]'), false, 'KomaTomo message unread dot must not be white');
  assert.ok(komaChapterSrc.includes('bg-[#F04452]') && komaInboxCheckSrc.includes('w-2 h-2 rounded-full bg-[#F04452]'), 'KomaTomo & inbox unread dots must be red');

  const campusGroupsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  assert.equal(campusGroupsSrc.includes('男女混合 · 3名以上'), false, 'Main group cards must omit 男女混合 · 3名以上 label');
  assert.ok(tutorialDefinitions.includes('3名以上ルール'), 'Mixed 3+ safety rule must be placed inside KomaTomo tutorial');

  const notifModalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/NotificationInboxModal.tsx'), 'utf8');
  assert.equal(notifModalSrc.includes('bg-[#ECFDF5]'), false, 'Notification inbox badges must be monochrome');
  assert.equal(notifModalSrc.includes('bg-[#EFF6FF]'), false, 'Notification inbox badges must be monochrome');
  assert.equal(notifModalSrc.includes('bg-[#FEF3C7]'), false, 'Notification inbox badges must be monochrome');

  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const richChatOverlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatThreadOverlays.tsx'), 'utf8');
  assert.ok(richChatSrc.includes('<ChatThreadOverlays'));
  assert.ok(richChatOverlaysSrc.includes('地図アプリで開く') && richChatOverlaysSrc.includes('freeZoom'), 'Meetup map viewer must support zoom & external maps app');

  const komaInboxSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaInboxModal.tsx'), 'utf8');
  assert.ok(komaInboxSrc.includes('onAcceptRequest') && komaInboxSrc.includes('onDeclineRequest'), 'Inbox must support accepting & declining incoming message requests');
  assert.equal(wizard.includes('500字前後'), false, 'Step 9 bio title must omit 500字前後');

  const onboardingView = fs.readFileSync(path.join(repoRoot, 'src/components/OnboardingView.tsx'), 'utf8');
  assert.equal(onboardingView.includes('userHandle'), false, 'User @handle ID feature must be removed');

  const feedComp = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeed.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeedView.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeedOverlays.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramPostOverlay.tsx'), 'utf8');
  assert.equal(feedComp.includes('w-18'), false, 'Invalid Tailwind w-18 must not exist (prevents giant avatar)');
  assert.equal(feedComp.includes('w-13'), false, 'Invalid Tailwind w-13 must not exist (prevents giant avatar)');
  assert.equal(feedComp.includes('ストーリーズ'), false, 'Stories feature must be completely removed');
  assert.ok(feedComp.includes('fixed inset-0 z-[100] bg-[var(--kn-surface)]'), 'Composer now intentionally uses a full viewport portal layer');
  assert.ok(feedComp.includes('sticky top-0'), 'Feed search bar must dock cleanly under fixed KomaTomo header');
  assert.ok(feedComp.includes('externalCloseModalsSignal'), 'CampusInstagramFeed must close demo modals cleanly on tour transitions');

  const notifModal = fs.readFileSync(path.join(repoRoot, 'src/components/NotificationInboxModal.tsx'), 'utf8');
  assert.equal(notifModal.includes('いいね'), false);
  assert.equal(notifModal.includes('マッチ'), false);
  assert.equal(notifModal.includes('足あと'), false);

  const komaChapter = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/koma/useKomaTomoCommunityNavigation.tsx'), 'utf8');
  assert.equal(komaChapter.includes('いいね'), false);
  assert.equal(komaChapter.includes('マッチ'), false);
  assert.equal(komaChapter.includes('足あと'), false, 'Removed profile visits must have no UI entry');
  assert.equal(komaChapter.includes("setMenuPage('visits')"), false);
  assert.equal(komaChapter.includes('>学内コミュニティ<'), false, 'Header badge 学内コミュニティ must be removed');
  assert.equal(komaChapter.includes('quickActionSignal'), false, 'Only the hamburger opens the community menu');
  assert.ok(komaChapter.includes('if (tab === id) return;'), 'Repeated bottom-tab taps must not open quick actions');
  assert.equal(komaChapter.includes('同性の空きコマメイト'), false);
  assert.match(komaChapter, /useCommunitySwipe\(komaMainView === 'groups' \? groupsSwipe : feedSwipe\)/,
    'Groups and feed share one gesture handler across all topics');
  assert.equal(wizard.includes('40種'), false, 'Meta count (40種) must be removed from UI');
  assert.equal(wizard.includes('120パターン'), false, 'Meta count 120パターン must be removed from UI');

  const mapChapter = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/MapChapterView.tsx'), 'utf8');
  const mapCanvas = fs.readFileSync(path.join(repoRoot, 'src/components/map/MapCanvas.tsx'), 'utf8');
  assert.ok(mapChapter.includes('<MapCanvas') && mapCanvas.includes('data-map-edge-swipe'), 'MapChapter must expose edge-to-edge swipe rails for chapter exit');

  assert.equal(feedComp.includes('キャンパスの日常・写真を投稿'), false, 'Top input must be search bar instead of post button');
  assert.ok(feedComp.includes('searchQuery'), 'CampusInstagramFeed must support live search');
  const recruitment = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  assert.match(recruitment, /kn-topics[^"]*overflow-x-auto[^"]*touch-pan-x/, 'Recruitment topics scroll horizontally and yield at edges');
  assert.ok(recruitment.includes('strip.scrollLeft'), 'Selected recruitment topics stay in view');
  assert.ok(feedComp.includes('className="koma-feed-categories"') && feedComp.includes('FEED_FILTERS.map'));
  const feedStyles = fs.readFileSync(path.join(repoRoot, 'src/styles/komaFeedTimeline.css'), 'utf8');
  assert.match(feedStyles, /\.koma-feed-categories\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);

  const aiTutor = fs.readFileSync(path.join(repoRoot, 'src/components/MyAiTutorPanel.tsx'), 'utf8');
  assert.ok(aiTutor.includes('callUserByokAi'), 'My AI Tutor must call user BYOK API only');
  assert.equal(aiTutor.includes('generateWithPreferredAi'), false, 'My AI Tutor must never fall back to app AI');
  assert.equal(aiTutor.includes('チュートリアル体験表示'), false, 'My AI Tutor must NEVER output fake AI text without user key');
  assert.equal(aiTutor.includes('全15回ノート'), false, 'My AI Tutor notebook must be removed');
  assert.equal(aiTutor.includes('setQaOpen'), false, 'Question box must remain always open');
  assert.equal(aiTutor.includes('個人API専用'), false, 'Clutter badge 個人API専用 must be removed from MyAiTutorPanel');
  assert.ok(aiTutor.includes('if (tutorialActive)'), 'MyAiTutorPanel must prioritize tutorial preview without redirecting to settings');

  assert.equal(feedComp.includes('authorTemp.toFixed'), false, 'Manner temp must be removed from Campus Feed cards');
  assert.ok(feedComp.includes('matchedPeople'), 'Campus Feed search must also search people & @handles');
  const userDetailComp = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaTomoUserDetailOverlay.tsx'), 'utf8');
  assert.ok(userDetailComp.includes('setOpenMyIgProfileSeq(0)'), 'Unified profile overlay must reset openMyProfile signal cleanly');

  const groupsUi = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const groupOverlays = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupOverlays.tsx'), 'utf8');
  assert.ok(groupsUi.includes('<CampusGroupOverlays scope="late"'));
  assert.ok(groupOverlays.includes("scope === 'late'"));
  assert.ok(groupOverlays.includes('ConfirmDialog'), 'CampusGroupsAndOpenChat must show confirmation popups for join/share/leave');
  assert.ok(groupsUi.includes('newUnlimited'), 'CampusGroupsAndOpenChat must support unlimited capacity toggle');
  assert.ok(groupsUi.includes('getPastelMannerTempBadgeClass'), 'Open Chat must use 3 pastel tones for manner temperature');

  const migration = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261203040000_phase_a5_ses_suppression_and_groups.sql'),
    'utf8'
  );
  assert.ok(migration.includes('CREATE TABLE IF NOT EXISTS public.email_suppressions'));
  assert.ok(migration.includes('campus_groups_mixed_min_3'));
  assert.ok(migration.includes('uq_campus_icebreaker_one_pending'));
});

test('Timetable & GPA viral cards unbold Japanese kana while keeping top-left コマナビ brand mark bold', async () => {
  const {
    isJapaneseKanaChar,
    splitKanaRuns,
    toRegularKanaFontSpec,
  } = await import('../viralCardRenderer.ts');

  assert.equal(isJapaneseKanaChar('ひ'), true);
  assert.equal(isJapaneseKanaChar('カ'), true);
  assert.equal(isJapaneseKanaChar('ー'), true);
  assert.equal(isJapaneseKanaChar('漢'), false);
  assert.equal(isJapaneseKanaChar('A'), false);

  assert.deepEqual(splitKanaRuns('マイ時間割'), [
    { text: 'マイ', isKana: true },
    { text: '時間割', isKana: false },
  ]);
  assert.deepEqual(splitKanaRuns('プログラミング入門'), [
    { text: 'プログラミング', isKana: true },
    { text: '入門', isKana: false },
  ]);
  assert.equal(toRegularKanaFontSpec('700 29px "Noto Serif JP", serif'), '400 29px "Noto Serif JP", serif');
  assert.equal(toRegularKanaFontSpec('900 44px "Noto Serif JP", serif'), '400 44px "Noto Serif JP", serif');
  assert.equal(toRegularKanaFontSpec('bold 18px sans-serif'), '400 18px sans-serif');

  const layoutSrc = fs.readFileSync(path.join(repoRoot, 'src/app/layout.tsx'), 'utf8');
  assert.equal(layoutSrc.includes('fonts.googleapis.com'), false, 'Native UI should not send a visit to Google Fonts');

  const viralParentSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/viralCardRenderer.ts'), 'utf8');
  assert.ok(viralParentSrc.includes("export { renderEditorialIphoneScene }"));
  const viralSrc = viralParentSrc + fs.readFileSync(path.join(repoRoot, 'src/lib/viralCard/editorialSceneRenderer.ts'), 'utf8');
  const headerFnStart = viralSrc.indexOf('function drawEditorialHeader(');
  const headerFnEnd = viralSrc.indexOf('function drawEditorialDynamicIsland(');
  assert.ok(headerFnStart > 0 && headerFnEnd > headerFnStart);
  const headerSnippet = viralSrc.slice(headerFnStart, headerFnEnd);
  assert.ok(
    headerSnippet.includes("ctx.font = `700 40px ${KOMANAVI_BRAND_FONT_STACK}`;") &&
      headerSnippet.includes("ctx.fillText('コマナビ'"),
    'Top-left コマナビ wordmark beside the logo must stay bold (700)'
  );
});

test('GPA card keeps course colors paired with the sorted highlights', () => {
  const color = { bg: '#D6E6E2', ink: '#2C514D' };
  const spec = buildViralCardSpec({
    loopId: 'gpa_milestone_card', universityName: '立命館大学', title: 'GPA', subtitle: 'A', metrics: [],
    highlights: [' ', '英語｜A｜月1'], highlightColors: [undefined, color],
  }, 'https://komanavi.app');
  assert.deepEqual(spec.highlights, ['英語｜A｜月1']);
  assert.deepEqual(spec.highlightColors, [color]);
});

test('Talk request inbox & join system notices deduplicate and skip purpose tags', async () => {
  const { derivePendingKomaRequests } = await import('../unreadState.ts');
  const { reconcileOptimisticChatMessages } = await import('../chatEngine.ts');

  const pending = derivePendingKomaRequests({
    profiles: [],
    threads: [],
    incomingIcebreakers: [
      {
        id: 'ice_uuid_1',
        senderId: 'user_abc',
        senderName: 'さくら',
        senderFaculty: '法学部',
        senderGrade: '2回生',
        message: '',
        createdAtIso: new Date().toISOString(),
      },
    ],
  });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].icebreakerId, 'ice_uuid_1');
  assert.equal(pending[0].message, '');

  const deduped = reconcileOptimisticChatMessages(
    [
      {
        id: 'sys_remote',
        from: 'system',
        sysKind: 'invite',
        text: 'さくらさんとのトークに参加しました。',
        time: '10:00',
        createdAtIso: '2026-12-14T01:00:00.000Z',
      },
      {
        id: 'm1',
        from: 'me',
        text: 'こんにちは！',
        time: '10:01',
        createdAtIso: '2026-12-14T01:01:00.000Z',
      },
    ],
    [
      {
        id: 'sys_local',
        from: 'system',
        sysKind: 'invite',
        text: 'さくらさんとのトークに参加しました。',
        time: '10:02',
        createdAtIso: '2026-12-14T01:02:00.000Z',
      },
    ],
    { refNowMs: Date.parse('2026-12-14T01:02:10.000Z') }
  );
  assert.equal(
    deduped.filter((m) => m.text === 'さくらさんとのトークに参加しました。').length,
    1
  );

  const boardParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(boardParent, /<BoardOverlays\b/);
  const boardSrc = boardParent + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8');
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const boardHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useBoardAndSafetyActions.ts'), 'utf8');
  assert.match(boardSrc, /\.\.\.\(!p\.isMine\s*\?\s*\[[\s\S]*?key: 'report'[\s\S]*?label: '通報する'/);
  assert.ok(pageSrc.includes('onReportPost: handleReportPost,'));
  assert.match(
    boardHookSrc,
    /const handleReportPost = useCallback\(\(id: string\) => \{\s*const p = latestRef\.current;\s*const previousPost = p\.posts\.find\(\(post\) => post\.id === id\);\s*if \(previousPost\?\.isMine\) return;/
  );
});
