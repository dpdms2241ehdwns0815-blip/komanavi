import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const rootDir = process.cwd();
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('Guest read-only board migrations forbid Flea Market reads and block all guest writes', () => {
  const baseSql = read('supabase/migrations/20261216040000_guest_open_board_and_anon_posting.sql');
  const readOnlySql = read('supabase/migrations/20261216110000_guest_read_only_boards.sql');

  assert.match(baseSql, /grant execute on function public\.get_guest_board_list\(text, text, integer, integer, text\) to anon, authenticated, service_role/i);
  assert.match(readOnlySql, /create or replace function public\.is_guest_public_board/i);
  assert.match(readOnlySql, /フリマ\|譲ります\|譲渡/);
  assert.match(readOnlySql, /create or replace function public\.is_guest_writable_board[\s\S]*?select false;/i);
});

test('guest-board-action Edge Function rejects guest create_post and add_comment with 403 GUEST_READ_ONLY', () => {
  const fnSrc = read('supabase/functions/guest-board-action/index.ts');

  assert.match(fnSrc, /action === 'create_post' \|\| action === 'add_comment'/);
  assert.match(fnSrc, /GUEST_READ_ONLY/);
  assert.match(fnSrc, /403/);
  // Still allows legacy self-deletion matching deviceHash
  assert.match(fnSrc, /action === 'delete_post'/);
  assert.match(fnSrc, /action === 'delete_comment'/);
});

test('Client board, tutorial, and legal docs enforce guest read-only general official boards', () => {
  const boardSrcParent = read('src/components/HomeBoardChapter.tsx') + read('src/components/home/HomeBoardChapterView.tsx');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardSrc = boardSrcParent + '\n' + read('src/components/board/BoardOverlays.tsx') + '\n' + read('src/components/board/BoardPostDetailOverlay.tsx');
  const serviceSrc = read('src/lib/guestBoardService.ts');
  const pageSrc = readPageMainViewSource() + read('src/components/home/HomePageContent.tsx');
  const tutorialSrc = read('src/components/TutorialOverlay.tsx') + '\n' + read('src/components/tutorial/TutorialStepDefinitions.ts');
  const entrySrc = read('src/components/GuestEntryPopup.tsx');
  const legalSrc = read('src/data/legalDocuments.ts');

  assert.match(serviceSrc, /export function isGuestReadableBoardName/);
  assert.match(serviceSrc, /export function isGuestWritableBoardName[\s\S]*?return false;/);
  assert.match(serviceSrc, /export async function createGuestBoardPost[\s\S]*?ok: false/);
  assert.match(serviceSrc, /export async function addGuestBoardComment[\s\S]*?ok: false/);

  assert.match(boardSrc, /isGuestReadableBoardName/);
  assert.match(boardSrc, /コメントには在学生認証が必要です/);

  // Page handlers block unauthenticated guest board writes at entry (wired via useBoardAndSafetyActions)
  const boardHookSrc = read('src/hooks/useBoardAndSafetyActions.ts');
  assert.ok(pageSrc.includes('onAddComment: handleAddComment,'));
  assert.ok(pageSrc.includes('onCreatePost: handleCreatePost,'));

  const onAddCommentBlock = boardHookSrc.slice(
    boardHookSrc.indexOf('const handleAddComment = useCallback('),
    boardHookSrc.indexOf('const handleCreatePost = useCallback(')
  );
  assert.match(onAddCommentBlock, /if \(!p\.sessionUserId && p\.isGuest\)\s*\{[\s\S]*?requireAuthGate/);
  assert.doesNotMatch(onAddCommentBlock, /addGuestBoardComment/);

  const createStart = boardHookSrc.indexOf('const handleCreatePost = useCallback(');
  assert.ok(createStart > 0);
  const createEnd = boardHookSrc.indexOf('const handleHidePost = useCallback(', createStart + 20);
  const onCreatePostBlock = boardHookSrc.slice(createStart, createEnd > createStart ? createEnd : createStart + 1500);
  assert.match(onCreatePostBlock, /if \(!p\.sessionUserId && p\.isGuest\)\s*\{[\s\S]*?requireAuthGate[\s\S]*?return false/);
  assert.doesNotMatch(onCreatePostBlock, /createGuestBoardPost/);

  // Guest tutorial and legal docs describe read-only guest experience accurately
  assert.match(tutorialSrc, /閲覧専用/);
  assert.match(entrySrc, /掲示板の投稿・フリマ・コマ友の利用/);
  assert.match(legalSrc, /一般公式掲示板の閲覧（閲覧専用）/);

  for (const src of [boardSrc, serviceSrc, pageSrc, tutorialSrc, entrySrc, legalSrc]) {
    assert.doesNotMatch(src, /var\(--kn-[^)]+\)\/\d+/);
  }
});

test('Guest post detail opens immediately for readable boards and gates Flea Market reads', () => {
  const boardSrcParent = read('src/components/HomeBoardChapter.tsx') + read('src/components/home/HomeBoardChapterView.tsx');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardSrc = boardSrcParent + '\n' + read('src/components/board/BoardOverlays.tsx');
  const serviceSrc = read('src/lib/guestBoardService.ts');

  const openFnStart = boardSrc.indexOf('const openPostWithGuestMetering');
  const openFnEnd = boardSrc.indexOf('const openBoardRoom', openFnStart);
  const openFn = boardSrc.slice(openFnStart, openFnEnd);

  assert.match(openFn, /props\.isGuest && !isGuestReadableBoardName\(p\.board\)/);
  assert.match(openFn, /setDetailPostId\(p\.id\);[\s\S]*if \(p\.guestPreviewOnly !== true \|\| !isUuidPost\)/);
  assert.match(openFn, /normalizeUniversityCatalogId\(props\.uni\)/);
  assert.match(serviceSrc, /GUEST_POST_UUID_RE\.test\(postId\)/);
});
