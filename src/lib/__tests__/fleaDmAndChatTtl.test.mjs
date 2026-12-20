import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pageMainViewSourceFiles, readPageMainViewSource } from './pageMainViewSource.mjs';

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
  const threadSrc = read('src/components/RichChatThreadViewContent.tsx') + read('src/components/RichChatMessageItem.tsx');

  assert.match(read('src/components/RichChatMessageList.tsx'), /<RichChatMessageItem/);
  assert.match(clientSrc, /export function isPrivateChatMediaExpired/);
  assert.match(clientSrc, /resp\.status === 404/);
  assert.match(hookSrc, /expiredMap/);
  assert.match(bubbleSrc, /保存期間が終了しました/);
  assert.match(threadSrc, /expired=\{Boolean\(mediaExpiredMap\[m\.mediaUrl\]\)\}/);
});

test('Flea Market post detail wires 出品者にメッセージする CTA to DM handler in HomeBoardChapter and page.tsx', () => {
  const boardSrcParent = read('src/components/HomeBoardChapter.tsx') + read('src/components/home/HomeBoardChapterView.tsx');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardSrc = boardSrcParent + '\n' + read('src/components/board/BoardOverlays.tsx') + '\n' + read('src/components/board/BoardPostDetailOverlay.tsx');
  const pageSrc = readPageMainViewSource() + read('src/components/home/HomePageContent.tsx');
  const serviceSrc = read('src/lib/komanaviService.ts');
  const workspaceSvcSrc = read('src/lib/komanavi/workspaceService.ts');
  const dmServiceSrc = read('src/lib/komanavi/dmChatService.ts');

  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/dmChatService'/);
  assert.match(dmServiceSrc, /export async function openOrCreateFleaMarketDmRemote/);
  assert.match(dmServiceSrc, /rpc\('create_or_get_flea_dm_room'/);
  assert.match(boardSrc, /onMessageFleaSeller\?:/);
  assert.match(boardSrc, /出品者にメッセージする/);
  assert.match(boardSrc, /取引完了済み/);

  // Ensure onMessageFleaSeller is wired exactly once in page.tsx (on HomeBoardChapter only)
  const matches = pageSrc.match(/onMessageFleaSeller: handleMessageFleaSeller,/g) ?? [];
  assert.equal(matches.length, 1);
});

test('Verbose explanatory UI copy and example placeholders are removed across components', () => {
  const boardSrcParent = read('src/components/HomeBoardChapter.tsx') + read('src/components/home/HomeBoardChapterView.tsx');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardSrc = boardSrcParent + '\n' + read('src/components/board/BoardOverlays.tsx');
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
    ...pageMainViewSourceFiles,
    'src/components/HomeBoardChapter.tsx',
    'src/components/RichChatThreadViewContent.tsx',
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

test('Anonymous Flea DM hardening prevents de-anonymizing seller across SQL RPC and workspace hydration', () => {
  const anonSql = read('supabase/migrations/20261216030000_flea_dm_anon_privacy_fix.sql');
  const serviceSrc = read('src/lib/komanaviService.ts');
  const workspaceSvcSrc = read('src/lib/komanavi/workspaceService.ts');

  assert.match(anonSql, /add column if not exists flea_post_id uuid/i);
  assert.match(anonSql, /add column if not exists is_anonymous_peer boolean/i);
  assert.match(anonSql, /v_out_seller_id := null;/i);
  assert.match(anonSql, /r\.flea_post_id = v_post\.id/i);
  assert.match(anonSql, /coalesce\(r\.is_anonymous_peer, false\) = false/i);

  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/workspaceAndRealtimeService'/);
  assert.match(workspaceSvcSrc, /is_anonymous_peer/);
  assert.match(workspaceSvcSrc, /anonymousPeerRoomIds/);
  assert.match(workspaceSvcSrc, /anon_peer_/);
});

test('Legal documents, iOS manifests, and public static legal routes reflect 30d TTL, 50-user unlock, 3+ rule, and anon Flea DM', () => {
  const legalSrc = read('src/data/legalDocuments.ts');
  const infoPlist = read('ios/App/App/Info.plist');
  const privacyManifest = read('ios/App/App/PrivacyInfo.xcprivacy');
  const privacyPage = read('src/app/privacy/page.tsx');
  const termsPage = read('src/app/terms/page.tsx');
  const deleteAccountPage = read('src/app/delete-account/page.tsx');

  // Legal docs
  assert.match(legalSrc, /送信から30日経過後にサーバーおよびR2ストレージから自動破棄/);
  assert.match(legalSrc, /基準50名等/);
  assert.match(legalSrc, /全グループ定員3名以上（2名募集不可）/);
  assert.match(legalSrc, /出品者にメッセージする/);
  assert.match(legalSrc, /フリマ出品者/);

  // iOS Info.plist & PrivacyInfo.xcprivacy
  assert.match(infoPlist, /掲示板・フィード・トークへの画像添付/);
  assert.match(infoPlist, /アプリ内プレビュー/);
  assert.match(infoPlist, /トーク・掲示板・フィードの画像を端末の写真ライブラリへ保存/);
  assert.doesNotMatch(privacyManifest, /NSPrivacyCollectedDataTypePurchaseHistory/);

  // Public static legal routes for Store submission (no var(--kn-*)/NN)
  for (const pageSrc of [privacyPage, termsPage, deleteAccountPage]) {
    assert.doesNotMatch(pageSrc, /var\(--kn-[^)]+\)\/\d+/);
    assert.match(pageSrc, /support@komanavi\.app/);
  }
  assert.match(privacyPage, /LEGAL_DOCUMENTS\.privacy/);
  assert.match(termsPage, /LEGAL_DOCUMENTS\.terms/);
  assert.match(deleteAccountPage, /アカウント・データ削除のご案内/);
});
