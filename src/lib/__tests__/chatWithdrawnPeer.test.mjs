import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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

test('Client services map missing/withdrawn peers to 退会済みユーザー instead of 学生 and persist room deletions remotely', () => {
  const komanaviSvc = read('src/lib/komanaviService.ts');
  const liveSocialSvc = read('src/lib/liveSocialService.ts');
  const pageSrc = read('src/app/page.tsx');
  const messagesSrc = read('src/components/MessagesChapter.tsx');
  const komaChapterSrc = read('src/components/KomaTomoChapter.tsx');
  const komaInboxSrc = read('src/components/koma/KomaInboxModal.tsx');

  // Never show mysterious '学生' fallback on missing KomaTomo chat peer or orphaned status notes
  assert.doesNotMatch(liveSocialSvc, /name:\s*peer\?\.name\s*\?\?\s*'学生'/);
  assert.doesNotMatch(liveSocialSvc, /name:\s*u\?\.nickname\s*\?\?\s*'学生'/);
  assert.match(liveSocialSvc, /peerWithdrawn:\s*true/);
  assert.match(liveSocialSvc, /export async function deleteRemoteKomaThread/);

  // DM room fetch checks peer_withdrawn / RPC peer states / missing profile fallback
  assert.match(komanaviSvc, /get_my_dm_room_peer_states/);
  assert.match(komanaviSvc, /isWithdrawnDm/);
  assert.match(komanaviSvc, /退会済みユーザー/);

  // KakaoTalk read-only UI and composer block in both DM and KomaTomo rooms
  assert.match(messagesSrc, /退会したユーザーとはメッセージのやり取りができません/);
  assert.match(komaChapterSrc, /退会したユーザーとはメッセージのやり取りができません/);
  assert.match(komaInboxSrc, /kth\.peerWithdrawn/);

  // Permanent DB deletion on room delete so rooms never resurrect after APK reinstall
  const onDeleteBlock = pageSrc.slice(
    pageSrc.indexOf('onDeleteThread={(threadId) => {'),
    pageSrc.indexOf('onLeaveThread={(threadId) => {')
  );
  assert.match(onDeleteBlock, /leaveRemoteChatRoom\(resolvedThreadId, sessionUserId\)/);
  assert.match(komaChapterSrc, /deleteRemoteKomaThread\(kthId, props\.userId\)/);
});
