import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const rootDir = process.cwd();
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('Withdrawn chat peer SQL migration flags DM rooms on account deletion, backfills orphans, and blocks inserts', () => {
  const sql = read('supabase/migrations/20261216090000_withdrawn_chat_peer_handling.sql');

  assert.match(sql, /add column if not exists peer_withdrawn boolean not null default false/i);
  assert.match(sql, /create or replace function public\.get_my_dm_room_peer_states\(p_room_ids uuid\[\]\)/i);
  assert.match(sql, /create or replace function public\.delete_my_account_immediately_v10/i);
  assert.match(sql, /peer_withdrawn = true/);
  assert.match(sql, /退会済みユーザー/);
  assert.match(sql, /create trigger trg_guard_messages_withdrawn_dm/i);
  assert.match(sql, /create trigger trg_guard_komatomo_messages_withdrawn_peer/i);
  assert.match(sql, /CHAT_PEER_WITHDRAWN/);
});

test('KakaoTalk DM auto-reinvite migration preserves peer identity on leave and repairs false withdrawals', () => {
  const sql = read('supabase/migrations/20261216100000_kakao_dm_reinvite_and_banner_fix.sql');

  assert.match(sql, /add column if not exists dm_user_a uuid references public\.users\(id\) on delete set null/i);
  assert.match(sql, /add column if not exists dm_user_b uuid references public\.users\(id\) on delete set null/i);
  assert.match(sql, /create table if not exists public\.chat_dm_clear_states/i);
  assert.match(sql, /create or replace function public\.sync_dm_room_participants\(p_room_id uuid\)/i);
  assert.match(sql, /create or replace function public\.leave_chat_room_clean\(p_room_id uuid\)/i);
  assert.match(sql, /create or replace function public\.open_or_rejoin_dm_room\(/i);
  assert.match(sql, /create or replace function public\.after_dm_message_auto_reinvite\(\)/i);
  assert.match(sql, /create trigger trg_messages_after_dm_auto_reinvite/i);
  assert.match(sql, /create trigger trg_users_before_delete_mark_dm_withdrawn/i);
  assert.match(sql, /rp\.known_peer_id is null\s+and rp\.stored_withdrawn/i);
  assert.match(sql, /peer_withdrawn = false/);
});

test('Client services map missing/withdrawn peers to 退会済みユーザー and preserve KakaoTalk auto-reinvite', () => {
  const komanaviSvc = read('src/lib/komanaviService.ts');
  const workspaceSvc = read('src/lib/komanavi/workspaceService.ts');
  const dmChatSvc = read('src/lib/komanavi/dmChatService.ts');
  const liveSocialSvc = read('src/lib/liveSocialService.ts');
  const pageSrc = readPageMainViewSource() + read('src/components/home/HomePageContent.tsx');
  const messagesSrc = read('src/components/MessagesChapter.tsx') + read('src/components/chat/MessagesThreadModal.tsx');
  const komaParentSrc = read('src/components/KomaTomoChapter.tsx');
  assert.match(komaParentSrc, /<KomaTomoOverlays\b/);
  const komaChapterSrc = komaParentSrc + '\n' + read('src/components/koma/KomaTomoOverlays.tsx');
  const komaInboxSrc = read('src/components/koma/KomaInboxModal.tsx');

  // Never show mysterious '学生' fallback on missing KomaTomo chat peer or orphaned status notes
  assert.doesNotMatch(liveSocialSvc, /name:\s*peer\?\.name\s*\?\?\s*'学生'/);
  assert.doesNotMatch(liveSocialSvc, /name:\s*u\?\.nickname\s*\?\?\s*'学生'/);
  assert.match(liveSocialSvc, /peerWithdrawn:\s*true/);
  assert.match(liveSocialSvc, /export async function deleteRemoteKomaThread/);

  // DM room fetch checks RPC peer states, honors peer_left_room without falsely flipping withdrawn, and clears pre-leave history
  assert.match(workspaceSvc, /get_my_dm_room_peer_states/);
  assert.match(komanaviSvc, /export \* from '@\/lib\/komanavi\/dmChatService'/);
  assert.match(dmChatSvc, /open_or_rejoin_dm_room/);
  assert.match(dmChatSvc, /leave_chat_room_clean/);
  assert.match(workspaceSvc, /history_cleared_at/);
  assert.match(workspaceSvc, /isWithdrawnDm/);
  assert.match(workspaceSvc, /退会済みユーザー/);

  // KakaoTalk read-only UI and composer block in both DM and KomaTomo rooms
  assert.match(messagesSrc, /退会したユーザーとはメッセージのやり取りができません/);
  assert.match(komaChapterSrc, /退会したユーザーとはメッセージのやり取りができません/);
  assert.match(komaInboxSrc, /kth\.peerWithdrawn/);

  const chatParentSrc = read('src/hooks/useChatAndKomaActions.ts');
  const chatActionsSrc = read('src/hooks/useChatActions.ts');
  assert.match(chatParentSrc, /useChatActions\(params\)/);
  // 1:1 DMs delete silently without posting a group-leave system banner to the peer
  assert.match(messagesSrc, /activeThread && activeThread\.category === 'サークル'/);
  assert.ok(pageSrc.includes('onLeaveThread: handleLeaveDmThread,'));
  assert.ok(pageSrc.includes('onDeleteThread: handleDeleteDmThread,'));
  const onLeaveBlock = chatActionsSrc.slice(
    chatActionsSrc.indexOf('const handleLeaveDmThread = useCallback('),
    chatActionsSrc.indexOf('const handleRenameDmThread = useCallback(')
  );
  assert.match(onLeaveBlock, /isGroupCircle = target\.category === 'サークル'/);

  // Permanent DB deletion on room delete so rooms stay cleared until peer sends a new message
  const onDeleteBlock = chatActionsSrc.slice(
    chatActionsSrc.indexOf('const handleDeleteDmThread = useCallback('),
    chatActionsSrc.indexOf('const handleLeaveDmThread = useCallback(')
  );
  assert.match(onDeleteBlock, /leaveRemoteChatRoom\(resolvedThreadId, curSessionUserId\)/);
  assert.match(komaChapterSrc, /deleteRemoteKomaThread\(kthId, props\.userId\)/);
});

test('dedupeOneTimeSystemMessages eliminates duplicate room-creation banners while preferring server UUID rows', async () => {
  const { dedupeOneTimeSystemMessages } = await import('../localChatMerge.ts');

  const dbUuid = '11111111-1111-4111-8111-111111111111';
  const deduplicatedFlea = dedupeOneTimeSystemMessages([
    {
      id: 'flea_sys_1797200000000',
      from: 'system',
      systemKind: 'room_created',
      text: 'フリマ「教科書セット」についてトークを開始しました',
    },
    {
      id: dbUuid,
      from: 'system',
      systemKind: 'room_created',
      text: 'フリマ「教科書セット」についてトークを開始しました',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      from: 'me',
      text: 'こんにちは！購入希望です',
    },
  ]);

  assert.equal(deduplicatedFlea.length, 2);
  assert.equal(deduplicatedFlea[0].id, dbUuid);

  const deduplicatedCreate = dedupeOneTimeSystemMessages([
    {
      id: 'sys_create_local',
      from: 'system',
      sysKind: 'create',
      text: 'たくみさんが「ゼミ連絡」を作成しました。',
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      from: 'system',
      sysKind: 'create',
      text: 'たくみさんが「ゼミ連絡」を作成しました。',
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      from: 'system',
      sysKind: 'schedule',
      text: '予定「第1回ミーティング」を作成しました（5月12日(火) 18:00）',
    },
    {
      id: '55555555-5555-4555-8555-555555555555',
      from: 'system',
      sysKind: 'schedule',
      text: '予定「第2回ミーティング」を作成しました（5月19日(火) 18:00）',
    },
  ]);

  assert.equal(deduplicatedCreate.length, 3);
  assert.equal(deduplicatedCreate[0].id, '33333333-3333-4333-8333-333333333333');
});

test('Deleted DM threads stay hidden until a newer incoming message arrives (KakaoTalk auto-reinvite)', async () => {
  const ts = Date.now();
  const roomA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const srcUnread = read('src/lib/unreadState.ts');
  assert.match(srcUnread, /export function shouldKeepDeletedThreadHidden/);
  assert.match(srcUnread, /export function addDeletedThreadPref/);
  assert.match(srcUnread, /export function removeDeletedThreadPrefs/);

  // Validate pure TS execution with Node strip-types where local imports resolve
  const { mergeCachedMessageList } = await import('../localChatMerge.ts');
  const merged = mergeCachedMessageList(
    [
      {
        id: 'flea_sys_1',
        from: 'system',
        systemKind: 'room_created',
        text: 'フリマ「テスト」についてトークを開始しました',
        createdAtIso: new Date(ts - 2000).toISOString(),
      },
    ],
    [
      {
        id: roomA,
        from: 'system',
        systemKind: 'room_created',
        text: 'フリマ「テスト」についてトークを開始しました',
        createdAtIso: new Date(ts - 1000).toISOString(),
      },
    ]
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, roomA);
});
