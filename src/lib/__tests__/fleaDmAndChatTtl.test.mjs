import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('SQL migration defines secure Flea DM RPC and 30-day chat message TTL purge RPC', () => {
  const sql = read('supabase/migrations/20261216020000_flea_dm_and_chat_ttl.sql');

  // 1) Flea Market DM RPC
  assert.match(sql, /create or replace function public\.create_or_get_flea_dm_room\(p_post_id uuid\)/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = public, pg_temp/i);
  assert.match(sql, /フリマ・譲ります/);
  assert.match(sql, /FLEA_SELF_POST/);
  assert.match(sql, /FLEA_POST_COMPLETED/);
  assert.match(sql, /FLEA_USER_BLOCKED/);
  assert.match(sql, /public\.user_blocks/i);
  assert.match(sql, /grant execute on function public\.create_or_get_flea_dm_room\(uuid\) to authenticated/i);

  // 2) Server chat TTL purge RPC (KakaoTalk-style 30d server expiry)
  assert.match(sql, /create or replace function public\.purge_expired_chat_messages\(p_retention_days integer default 30\)/i);
  assert.match(sql, /greatest\(7, coalesce\(p_retention_days, 30\)\)/i);
  assert.match(sql, /content_takedown_reports/i);
  assert.match(sql, /revoke all on function public\.purge_expired_chat_messages\(integer\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.purge_expired_chat_messages\(integer\) to service_role/i);
});

test('Local chat store increases per-room local history limit to 2000 and provides backup export/import', () => {
  const src = read('src/lib/localChatStore.ts');
  assert.match(src, /const MAX_IDB_MESSAGES_PER_ROOM = 2000;/);
  assert.match(src, /export async function exportLocalChatBackup/);
  assert.match(src, /export async function importLocalChatBackup/);
});

test('KakaoTalk-style expired chat media state is wired from client fetch 404 to bubble UI', () => {
  const clientSrc = read('src/lib/media/mediaUploadClient.ts');
  const hookSrc = read('src/hooks/useResolvedChatMediaUrls.ts');
  const bubbleSrc = read('src/components/chat/ChatUploadingPhotoBubble.tsx');
  const threadSrc = read('src/components/RichChatThreadView.tsx');

  assert.match(clientSrc, /export function isPrivateChatMediaExpired/);
  assert.match(clientSrc, /resp\.status === 404/);
  assert.match(hookSrc, /expiredMap/);
  assert.match(bubbleSrc, /保存期間が終了しました/);
  assert.match(threadSrc, /expired=\{Boolean\(mediaExpiredMap\[m\.mediaUrl\]\)\}/);
});

test('Flea Market post detail wires 出品者にメッセージする CTA to DM handler in HomeBoardChapter and page.tsx', () => {
  const boardSrc = read('src/components/HomeBoardChapter.tsx');
  const pageSrc = read('src/app/page.tsx');
  const serviceSrc = read('src/lib/komanaviService.ts');

  assert.match(serviceSrc, /export async function openOrCreateFleaMarketDmRemote/);
  assert.match(serviceSrc, /rpc\('create_or_get_flea_dm_room'/);
  assert.match(boardSrc, /onMessageFleaSeller\?:/);
  assert.match(boardSrc, /出品者にメッセージする/);
  assert.match(boardSrc, /取引完了済み/);

  // Ensure onMessageFleaSeller is wired exactly once in page.tsx (on HomeBoardChapter only)
  const matches = pageSrc.match(/onMessageFleaSeller=/g) ?? [];
  assert.equal(matches.length, 1);
});

test('Verbose explanatory UI copy and example placeholders are removed across components', () => {
  const boardSrc = read('src/components/HomeBoardChapter.tsx');
  const feedSrc = read('src/components/koma/CampusInstagramFeed.tsx');
  const clubSrc = read('src/components/koma/ClubDetailView.tsx');
  const groupSrc = read('src/components/koma/CampusGroupsAndOpenChat.tsx');
  const inboxSrc = read('src/components/koma/KomaInboxModal.tsx');

  assert.doesNotMatch(boardSrc, /スレッド固定の匿名IDでコメント/);
  assert.doesNotMatch(boardSrc, /最初のコメントを残してみましょう/);
  assert.doesNotMatch(boardSrc, /駅・路線を追加（例:/);
  assert.doesNotMatch(feedSrc, /この投稿に最初のコメントを残してみましょう/);
  assert.doesNotMatch(feedSrc, /書かずにそのまま送ることもできます/);
  assert.doesNotMatch(clubSrc, /空きコマや放課後に会いたい日時を「＋ 日程を作る」から提案できます/);
  assert.doesNotMatch(groupSrc, /選択肢 1（例:/);
  assert.doesNotMatch(inboxSrc, /届いたリクエストはここに表示されます/);
});

test('No Tailwind v3 var(--kn-*)/NN opacity syntax introduced in modified files', () => {
  const files = [
    'src/app/page.tsx',
    'src/components/HomeBoardChapter.tsx',
    'src/components/RichChatThreadView.tsx',
    'src/components/chat/ChatUploadingPhotoBubble.tsx',
    'src/components/chat/ChatInviteModal.tsx',
    'src/components/chat/TelegramAttachSheetModal.tsx',
    'src/components/koma/CampusInstagramFeed.tsx',
    'src/components/koma/CampusGroupsAndOpenChat.tsx',
    'src/components/koma/ClubDetailView.tsx',
    'src/components/koma/ClubManagerModal.tsx',
    'src/components/koma/KomaOnboardingWizard.tsx',
    'src/components/koma/KomaInboxModal.tsx',
    'src/components/koma/ScheduleFormFields.tsx',
    'src/components/koma/CircleBadgePicker.tsx',
    'src/components/timetable/CourseRoutinePanel.tsx',
    'src/components/CourseSearchSheet.tsx',
    'src/components/MiniBoardModals.tsx',
    'src/components/MyPageOverlay.tsx',
    'src/components/InitialSetupModal.tsx',
    'src/components/MapChapter.tsx',
    'src/components/MessagesChapter.tsx',
    'src/components/ReviewWriteModal.tsx',
    'src/components/ScheduleNoticeApplyModal.tsx',
    'src/components/TimetableChapter.tsx',
    'src/components/TimetableImportModal.tsx',
    'src/components/TutorAttachmentSheet.tsx',
    'src/components/LegalCenterModal.tsx',
  ];
  for (const rel of files) {
    const src = read(rel);
    assert.doesNotMatch(src, /var\(--kn-[^)]+\)\/\d+/, `Forbidden var(--kn-*)/NN in ${rel}`);
  }
});
