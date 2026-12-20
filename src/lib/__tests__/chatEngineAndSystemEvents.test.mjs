import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

registerHooks({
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

test('Structured chat system events encode/decode cleanly and obey Open Chat 500-char limit', async () => {
  const {
    buildChatSystemEventText,
    createSystemChatEvent,
    decodeRemoteChatBody,
    encodeRemoteChatBody,
  } = await import('../chatMessageEnvelope.ts');

  const joinEv = createSystemChatEvent({
    id: 'sys_join_1',
    kind: 'join',
    actorName: 'さくら',
    nowMs: Date.UTC(2026, 11, 10, 5, 0, 0),
  });
  assert.equal(joinEv.from, 'system');
  assert.equal(joinEv.text, 'さくらさんがグループに参加しました。');
  assert.equal(joinEv.createdAtIso, '2026-12-10T05:00:00.000Z');

  const encoded = encodeRemoteChatBody(
    joinEv.text,
    { from: 'system', sysKind: 'join', actorName: 'さくら' },
    { maxEnvelopeLength: 490 }
  );
  assert.ok(encoded.length <= 490);
  const decoded = decodeRemoteChatBody(encoded);
  assert.equal(decoded.text, 'さくらさんがグループに参加しました。');
  assert.equal(decoded.extra.from, 'system');
  assert.equal(decoded.extra.sysKind, 'join');
  assert.equal(decoded.extra.actorName, 'さくら');

  assert.equal(
    buildChatSystemEventText('leave', 'たくみ', 'dm'),
    'たくみさんがトークから退出しました。'
  );
  assert.equal(
    buildChatSystemEventText('leave', 'たくみ'),
    'たくみさんがグループから退出しました。'
  );

  // Bounded long replyPreview never blows past campus_group_messages 500-char limit
  const longReply = encodeRemoteChatBody(
    'テスト返信です！',
    { replyToId: '12345678-1234-4123-8123-1234567890ab', replyPreview: 'あ'.repeat(400) },
    { maxEnvelopeLength: 490 }
  );
  assert.ok(longReply.length <= 490);
  const decodedReply = decodeRemoteChatBody(longReply);
  assert.equal(decodedReply.text, 'テスト返信です！');
  assert.equal(decodedReply.extra.replyToId, '12345678-1234-4123-8123-1234567890ab');
});

test('chatEngine clusters 2-minute same-sender runs, dedupes system notices, reconciles optimistic msgs, and locates unread divider', async () => {
  const {
    computeMessageClusters,
    findChatSearchMatchIds,
    findFirstUnreadMessageId,
    generateClientMessageUuid,
    hasRecentSystemNotice,
    reconcileOptimisticChatMessages,
  } = await import('../chatEngine.ts');

  const uuid = generateClientMessageUuid();
  assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

  const baseMs = Date.UTC(2026, 11, 10, 12, 0, 0);
  const msgs = [
    { id: 's1', from: 'system', text: 'みおさんがグループに参加しました。', time: '12:00', createdAtIso: new Date(baseMs).toISOString() },
    { id: 'm1', from: 'them', senderName: 'みお', text: 'よろしく！', time: '12:01', createdAtIso: new Date(baseMs + 60_000).toISOString() },
    { id: 'm2', from: 'them', senderName: 'みお', text: '何時からですか？', time: '12:01', createdAtIso: new Date(baseMs + 95_000).toISOString() },
    { id: 'm3', from: 'them', senderName: 'みお', text: '遅れても大丈夫？', time: '12:10', createdAtIso: new Date(baseMs + 600_000).toISOString() },
    { id: 'm4', from: 'me', senderName: 'あなた', text: '大丈夫だよ！', time: '12:11', createdAtIso: new Date(baseMs + 660_000).toISOString(), deliveryStatus: 'sent' },
  ];

  const clusters = computeMessageClusters(msgs, { refNowMs: baseMs + 700_000 });
  assert.equal(clusters[0].isClusterStart, true);
  assert.equal(clusters[0].showTimestamp, false); // system pill
  assert.equal(clusters[1].showSenderHeader, true);
  assert.equal(clusters[1].showTimestamp, false); // continued in 2-min cluster
  assert.equal(clusters[2].showSenderHeader, false);
  assert.equal(clusters[2].showTimestamp, true); // cluster end before 10-min gap
  assert.equal(clusters[3].showSenderHeader, true);
  assert.equal(clusters[4].isClusterEnd, true);

  assert.equal(
    findFirstUnreadMessageId(msgs, { lastReadAtMs: baseMs + 120_000, readMsgCount: 3 }),
    'm3'
  );
  assert.deepEqual(findChatSearchMatchIds(msgs, '参加'), ['s1']);

  assert.equal(
    hasRecentSystemNotice(msgs, 'みおさんがグループに参加しました。', { refNowMs: baseMs + 30_000 }),
    true
  );
  assert.equal(
    hasRecentSystemNotice(msgs, 'れんさんがグループに参加しました。', { refNowMs: baseMs + 30_000 }),
    false
  );

  // Optimistic reconciliation: dedupes confirmed UUID + keeps sending/failed optimistic bubble
  const confirmedRemote = [
    { id: 'uuid-1', from: 'me', text: '送信完了', createdAtIso: new Date(baseMs + 1000).toISOString() },
  ];
  const localOptimistic = [
    { id: 'uuid-1', from: 'me', text: '送信完了', createdAtIso: new Date(baseMs + 1000).toISOString(), deliveryStatus: 'sending' },
    { id: 'uuid-2', from: 'me', text: 'リトライ待ち', createdAtIso: new Date(baseMs + 2000).toISOString(), deliveryStatus: 'failed' },
  ];
  const reconciled = reconcileOptimisticChatMessages(confirmedRemote, localOptimistic, {
    refNowMs: baseMs + 5000,
  });
  assert.deepEqual(
    reconciled.map((m) => ({ id: m.id, status: m.deliveryStatus })),
    [
      { id: 'uuid-1', status: 'sent' },
      { id: 'uuid-2', status: 'failed' },
    ]
  );
});

test('DM, KomaTomo, Open Chat, and Supabase SQL wire realtime, remote system events, and check fixes cleanly', () => {
  const openChatSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'),
    'utf8'
  );
  const groupActionHandlersSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/campusGroupActionHandlers.ts'),
    'utf8'
  );
  const openChatRoomHookSrc = fs.readFileSync(
    path.join(repoRoot, 'src/hooks/useCampusGroupRoom.ts'),
    'utf8'
  );
  assert.ok(openChatSrc.includes('useCampusGroupRoom'));
  assert.ok(openChatRoomHookSrc.includes('subscribeCampusGroupRealtime'));
  assert.ok(openChatSrc.includes('createCampusGroupActionHandlers'));
  assert.ok(openChatSrc.includes('handleLeaveRoom,'));
  assert.ok(groupActionHandlersSrc.includes('handleLeaveRoom,'));
  assert.ok(groupActionHandlersSrc.includes('sendCampusGroupSystemEvent'));
  assert.ok(openChatSrc.includes('reconcileOptimisticChatMessages'));
  assert.ok(openChatSrc.includes('computeMessageClusters'));
  assert.ok(openChatRoomHookSrc.includes('handleRetryOpenChatMessage'));

  const groupSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/campusGroupService.ts'), 'utf8');
  assert.ok(groupSvcSrc.includes('decodeRemoteChatBody'));
  assert.ok(groupSvcSrc.includes('sendCampusGroupSystemEvent'));

  const komanaviSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const workspaceSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/workspaceService.ts'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/workspaceAndRealtimeService.ts'), 'utf8');
  const dmChatSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/dmChatService.ts'), 'utf8');
  assert.ok(komanaviSvcSrc.includes("export * from '@/lib/komanavi/workspaceAndRealtimeService'"));
  const dmMessageRowSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/dmMessageRow.ts'), 'utf8');
  assert.ok(workspaceSvcSrc.includes('mapRemoteDmMessageRow(m, userId)'));
  assert.ok(dmMessageRowSrc.includes("decoded.extra.from === 'system'"));
  assert.ok(komanaviSvcSrc.includes("export * from '@/lib/komanavi/dmChatService'"));
  assert.ok(dmChatSvcSrc.includes("params.roomType === 'friend' ? 'dm' : 'circle'"));
  assert.ok(dmChatSvcSrc.includes('sendRemoteDmSystemEvent'));
  assert.ok(dmChatSvcSrc.includes('fetchRemoteDmRoomMessages'));
  assert.ok(workspaceSvcSrc.includes('acceptRemoteChatInvitation(inv.room_id)'));
  assert.ok(workspaceSvcSrc.includes("table: 'chat_invitations'"));
  assert.match(dmChatSvcSrc, /table: 'messages', filter: `room_id=eq\.\$\{roomId\}`/);

  const appSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const chatActionsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/hooks/useChatAndKomaActions.ts'),
    'utf8'
  );
  const extractedChatActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatActions.ts'), 'utf8');
  const chatMessagingSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatMessaging.ts'), 'utf8');
  const sessionSyncSrc = fs.readFileSync(
    path.join(repoRoot, 'src/hooks/useSupabaseSessionSync.ts'),
    'utf8'
  );
  assert.ok(appSrc.includes('useChatAndKomaActions('));
  assert.ok(chatActionsSrc.includes('useChatActions(params)'));
  assert.ok(extractedChatActionsSrc.includes('useChatMessaging(params)'));
  assert.ok(chatMessagingSrc.includes('subscribeRemoteDmRoomMessages(activeDmId'));
  assert.ok(sessionSyncSrc.includes('subscribeRemoteUpdates(uni, triggerDebouncedSync, sessionUserId'));
  assert.ok(chatMessagingSrc.includes("document.visibilityState === 'visible'"));

  const sqlSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261210010000_chat_realtime_and_system_events.sql'),
    'utf8'
  );
  assert.ok(sqlSrc.includes('campus_group_messages'));
  assert.ok(sqlSrc.includes('DROP CONSTRAINT IF EXISTS chat_rooms_circle_badge_check'));
});

test('A delayed room snapshot keeps a newly confirmed outgoing message without reviving old history', async () => {
  const { reconcileOptimisticChatMessages } = await import('../chatEngine.ts');
  const now = Date.parse('2026-12-13T02:00:00Z');
  const sent = { id: 'recent', from: 'me', deliveryStatus: 'sent', createdAtIso: new Date(now - 1000).toISOString(), text: 'こんにちは' };
  const old = { ...sent, id: 'old', createdAtIso: new Date(now - 60000).toISOString() };
  assert.deepEqual(reconcileOptimisticChatMessages([], [old, sent], { refNowMs: now }), [sent]);
  assert.equal(reconcileOptimisticChatMessages([sent], [sent], { refNowMs: now }).length, 1);
});

test('Meetup picker follows the Japan calendar through New Year and leap day', async () => {
  const { calendarRange, meetupDate } = await import('../meetupDate.ts');
  const now = new Date('2026-12-31T14:59:59Z');
  assert.equal(calendarRange('1月', '1', now).value, '2027-01-01');
  assert.equal(meetupDate(new Date('2026-12-31T15:00:00Z')).weekday, '金');
  assert.equal(meetupDate(new Date('2028-02-28T15:00:00Z')).day, '29');
  assert.equal(calendarRange('2月', '29', new Date('2028-02-28T15:00:00Z')).max, '2029-02-28');
});

test('chat message search normalizes NFKC width/case across rooms and preserves bottom-pin on image load', async () => {
  const { findChatSearchMatchIds, findGlobalMessageSearchHits } = await import('../chatEngine.ts');
  const baseMs = Date.UTC(2026, 11, 16, 10, 0, 0);
  const threads = [
    {
      id: 'dm-1',
      messages: [
        { id: 'sys-1', from: 'system', text: 'トークを開始しましたレポート', createdAtIso: new Date(baseMs).toISOString() },
        { id: 'a-1', from: 'them', senderName: 'さくら', text: '来週のレポート提出いつまで？', createdAtIso: new Date(baseMs + 60_000).toISOString() },
      ],
    },
    {
      id: 'dm-2',
      messages: [
        { id: 'b-1', from: 'me', text: 'Ａ棟前で待ち合わせしよう', locationLabel: '以学館前', createdAtIso: new Date(baseMs + 120_000).toISOString() },
        { id: 'b-2', from: 'them', senderName: 'れん', text: 'ﾚﾎﾟｰﾄ課題の資料送ったよ', fileName: 'report.pdf', createdAtIso: new Date(baseMs + 180_000).toISOString() },
      ],
    },
  ];

  // NFKC full-width/half-width matching & non-text location matching
  assert.deepEqual(findChatSearchMatchIds(threads[0].messages, 'ﾚﾎﾟｰﾄ'), ['sys-1', 'a-1']);
  assert.deepEqual(findChatSearchMatchIds(threads[1].messages, '以学館'), ['b-1']);

  // Global cross-thread hits exclude system messages and sort newest-first
  const hits = findGlobalMessageSearchHits(threads, 'レポート', { refNowMs: baseMs + 200_000 });
  assert.deepEqual(
    hits.map((h) => `${h.thread.id}:${h.messageId}`),
    ['dm-2:b-2', 'dm-1:a-1']
  );

  // Contracts: image/video load capture & user-gesture-gated bottom pinning + MessagesChapter jump wiring
  const richSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const msgSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'), 'utf8');
  assert.ok(richSrc.includes('entryPinToBottomRef'));
  assert.ok(richSrc.includes('lastUserScrollGestureAtRef'));
  assert.ok(richSrc.includes('onLoadCapture={() => {'));
  assert.ok(richSrc.includes('repinBottomIfPinned'));
  assert.ok(fs.readFileSync(path.join(repoRoot, 'src/components/RichChatMessageItem.tsx'), 'utf8').includes('renderHighlightedChatText'));
  assert.ok(msgSrc.includes('findGlobalMessageSearchHits') && msgSrc.includes('initialJumpMessageId={'));
});
