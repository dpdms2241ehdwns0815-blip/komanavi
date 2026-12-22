import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

const {
  ENGAGEMENT_MILESTONES,
  isEngagementMilestone,
} = await import('../pushMilestones.ts');
const {
  consumePendingPushNavigation,
  formatCompactPushPreview,
  formatSocialChatPushPreview,
  parsePushNavigatePayload,
  queuePendingPushNavigation,
  resolveTargetChapterForPush,
  setActiveForegroundChatRoom,
  shouldSuppressForegroundBanner,
} = await import('../pushNavigation.ts');

test('1. parsePushNavigatePayload preserves all deep-link identifiers and resolves target chapters', () => {
  const postPayload = parsePushNavigatePayload(
    {
      type: 'post_comment',
      targetTab: '0',
      postId: '11111111-1111-4111-8111-111111111111',
    },
    '履修相談',
    'コメント: 私も同じ授業です！'
  );
  assert.equal(postPayload.postId, '11111111-1111-4111-8111-111111111111');
  assert.equal(resolveTargetChapterForPush(postPayload), 0);

  const dmPayload = parsePushNavigatePayload({
    type: 'dm',
    roomId: '22222222-2222-4222-8222-222222222222',
  });
  assert.equal(dmPayload.roomId, '22222222-2222-4222-8222-222222222222');
  assert.equal(resolveTargetChapterForPush(dmPayload), 2);

  const komaDmPayload = parsePushNavigatePayload({
    type: 'koma_dm',
    threadId: '33333333-3333-4333-8333-333333333333',
    profileId: '44444444-4444-4444-8444-444444444444',
  });
  assert.equal(komaDmPayload.threadId, '33333333-3333-4333-8333-333333333333');
  assert.equal(resolveTargetChapterForPush(komaDmPayload), 4);

  const feedCommentPayload = parsePushNavigatePayload({
    type: 'feed_comment',
    postId: '55555555-5555-4555-8555-555555555555',
  });
  assert.equal(feedCommentPayload.postId, '55555555-5555-4555-8555-555555555555');
  assert.equal(resolveTargetChapterForPush(feedCommentPayload), 4);

  const cancelPayload = parsePushNavigatePayload({ type: 'cancel_notice' });
  assert.equal(resolveTargetChapterForPush(cancelPayload), 1);

  const reminderPayload = parsePushNavigatePayload({ type: 'task_reminder', taskId: 't1' });
  assert.equal(resolveTargetChapterForPush(reminderPayload), 1);
});

test('2. Cold-start queue buffers navigation taps and active-room suppression silences duplicate DM banners', () => {
  consumePendingPushNavigation();
  const cold = parsePushNavigatePayload({
    type: 'dm',
    targetTab: '2',
    roomId: 'room-cold-1',
  });
  queuePendingPushNavigation(cold);
  const drained = consumePendingPushNavigation();
  assert.equal(drained?.roomId, 'room-cold-1');
  assert.equal(consumePendingPushNavigation(), null);

  setActiveForegroundChatRoom('room-cold-1');
  assert.equal(shouldSuppressForegroundBanner(cold), true);
  assert.equal(
    shouldSuppressForegroundBanner(
      parsePushNavigatePayload({ type: 'dm', roomId: 'room-other-2' })
    ),
    false
  );
  setActiveForegroundChatRoom(null);

  const compact = formatCompactPushPreview('   はやと  \n ', '   今どこ？   ');
  assert.equal(compact.title, 'はやと');
  assert.equal(compact.body, '今どこ？');
});

test('3. Push listeners wire LocalNotifications taps, Instagram copy, collapse tags, and monochrome Android icon', () => {
  const pushSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveLocationAndPush.ts'), 'utf8');
  assert.ok(
    pushSrc.includes('localNotificationActionPerformed'),
    'Must bind localNotificationActionPerformed for foreground/local taps'
  );
  assert.ok(pushSrc.includes('pushNotificationActionPerformed'));
  assert.ok(pushSrc.includes('queuePendingPushNavigation'));

  const socialPushSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/dispatch-social-push/index.ts'),
    'utf8'
  );
  assert.equal(socialPushSrc.includes('さんからメッセージ'), false, 'Verbose old DM push title must be removed');
  assert.equal(socialPushSrc.includes('🔥'), false, 'Tacky fire emoji push prefix must be removed');
  assert.ok(socialPushSrc.includes('ENGAGEMENT_MILESTONES'));
  assert.ok(socialPushSrc.includes('post:${postId}:comment:${totalComments}'));
  assert.ok(socialPushSrc.includes('post:${postId}:like:${totalLikes}'));
  assert.ok(socialPushSrc.includes('feed:${postId}:comment:${totalFeedComments}'));

  assert.deepEqual(ENGAGEMENT_MILESTONES, [5, 10, 25, 50, 100, 250, 500, 1000]);
  assert.equal(isEngagementMilestone(1), false);
  assert.equal(isEngagementMilestone(5), true);
  assert.equal(isEngagementMilestone(10), true);
  assert.equal(isEngagementMilestone(12), false);

  const sendPushSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/send-push-notification/index.ts'),
    'utf8'
  );
  assert.ok(sendPushSrc.includes('buildAndroidCollapseTag'));
  assert.ok(sendPushSrc.includes('ic_stat_komanavi'));

  assert.equal(
    fs.existsSync(path.join(repoRoot, 'android/app/src/main/res/drawable/ic_stat_komanavi.xml')),
    true
  );
});

test('4. Push token registration syncs permPush, falls back to OS permission, avoids double foreground banners, and fixes koma_match race', () => {
  const pushSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveLocationAndPush.ts'), 'utf8');
  assert.ok(pushSrc.includes('cachedNativePushToken'), 'Must cache native push token for preference/user re-sync');
  assert.ok(pushSrc.includes('unregisterNativePushToken'), 'Must clean up device push token on sign-out');
  assert.ok(pushSrc.includes('dm_enabled: pushEnabled'), 'syncPushPreferences must propagate pushEnabled OFF/ON to dm_enabled');
  assert.ok(pushSrc.includes('if (!isAppHidden && typeof window !== \'undefined\')'), 'Active foreground push must show single in-app banner without duplicate local banner');

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const chatActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatAndKomaActions.ts'), 'utf8');
  const extractedChatActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatActions.ts'), 'utf8');
  const chatMessagingSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatMessaging.ts'), 'utf8');
  const profileMapActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useProfileAndMapActions.ts'), 'utf8');
  assert.ok(pageSrc.includes('useChatAndKomaActions('));
  assert.ok(pageSrc.includes('useProfileAndMapActions('));
  assert.ok(chatActionsSrc.includes('applyPushNavigationRef'), 'Must keep window push listeners stably mounted across state updates');
  assert.ok(chatActionsSrc.includes('useChatActions(params)'));
  assert.ok(extractedChatActionsSrc.includes('useChatMessaging(params)'));
  assert.ok(chatMessagingSrc.includes('curPendingDmCreationRef.current.has(threadId)'), 'Must await pending room creation before syncing DM & push');
  assert.equal(
    profileMapActionsSrc.includes("if (states.push !== 'prompt') setPermPush(states.push === 'granted')"),
    false,
    'MyPage OS permission sync must never re-enable an explicitly disabled push toggle'
  );
  assert.ok(
    profileMapActionsSrc.includes("if (states.push === 'denied' && !pushToggleBusyRef.current) setPermPush(false)"),
    'MyPage OS permission sync should turn OFF permPush only when OS permission is denied'
  );
  assert.equal(
    /resolveNativePushPermissionGranted\(\)\.then\(\(osGranted\)\s*=>\s*\{[\s\S]{0,160}setPermPush\(true\)/.test(profileMapActionsSrc),
    false,
    'OS permission check must never force permPush back to true when user toggled push OFF'
  );

  const komaSrc = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8');
  assert.ok(komaSrc.includes('onRemoteThreadReady'), 'koma_match push must wait for thread/status persistence');
  assert.ok(komaSrc.includes('[externalOpenKomaTarget, isMessagingApproved, props.threads]'), 'KomaTomo deep-link must wait until approval & threads settle');

  const sendPushSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/send-push-notification/index.ts'),
    'utf8'
  );
  assert.equal(sendPushSrc.includes('tag: collapseTag'), false, 'Must omit Android notification.tag so repeat messages still alert loudly');
  assert.ok(sendPushSrc.includes("lastErrCode === 'UNREGISTERED'"), 'Must prune dead/unregistered FCM tokens');
  assert.ok(sendPushSrc.includes('FCM_QA_SERVICE_ACCOUNT_JSON'), 'Must support QA Firebase project service account fallback');
  assert.ok(sendPushSrc.includes('SENDER_ID_MISMATCH'), 'Must retry fallback Firebase project on SENDER_ID_MISMATCH');

  const dispatchSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/dispatch-social-push/index.ts'),
    'utf8'
  );
  assert.equal(dispatchSrc.includes('マッチ'), false, 'Social push copy must never use dating-app マッチ phrasing');
  assert.ok(
    dispatchSrc.includes("body: 'トークリクエストを承認しました'"),
    'Approved talk request push must state that the peer accepted the talk request without matching phrasing'
  );
  assert.ok(
    dispatchSrc.includes('sanitizeSocialPreview'),
    'dispatch-social-push must normalize photo filename placeholders to 写真'
  );
});

test('5. Photo push notifications show 写真 without filenames across DM, KomaTomo, and Group chats', () => {
  assert.equal(
    formatSocialChatPushPreview({
      text: '[写真] PXL_20261215_021548.jpg',
      mediaType: 'image',
      fileName: 'PXL_20261215_021548.jpg',
    }),
    '写真'
  );
  assert.equal(
    formatSocialChatPushPreview({
      text: '[写真 3枚]',
      mediaType: 'image',
      fileName: 'IMG_0001.png',
    }),
    '写真'
  );
  assert.equal(
    formatSocialChatPushPreview({
      text: '',
      mediaType: 'image',
      fileName: 'IMG_0001.png',
    }),
    '写真'
  );
  assert.equal(
    formatSocialChatPushPreview({
      text: '',
      msgType: 'onetime',
    }),
    '写真'
  );
  assert.equal(
    formatSocialChatPushPreview({
      text: '今ここに着いた！',
      mediaType: 'image',
      fileName: 'IMG_0001.png',
    }),
    '今ここに着いた！'
  );

  assert.equal(
    formatCompactPushPreview('はやと', '[写真] 1000012345.jpg').body,
    '写真'
  );
  assert.equal(
    formatCompactPushPreview('ゼミチャット', 'はやと: [写真] IMG_20261215.heic').body,
    'はやと: 写真'
  );
});

test('6. Talk-request acceptance copy has zero matching phrasing and live alerts strictly filter favorite transit', () => {
  const feedServiceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/campusFeedService.ts'), 'utf8');
  assert.ok(feedServiceSrc.includes("previewText: 'トークリクエストを承認しました'"));
  assert.equal(feedServiceSrc.includes('マッチ'), false);

  const liveAlertsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useLiveNoticeAlerts.ts'), 'utf8');
  assert.equal(
    liveAlertsSrc.includes("n.tag.includes('★') || doesTransitMatchKeywordList"),
    false,
    'useLiveNoticeAlerts must strictly verify favorite station/line match via doesTransitMatchKeywordList'
  );
});
