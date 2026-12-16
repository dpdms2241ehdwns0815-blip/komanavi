import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('Guest open board migration allows unlimited official board reads, nullable guest authors, and forbids guest Flea writes', () => {
  const sql = read('supabase/migrations/20261216040000_guest_open_board_and_anon_posting.sql');

  assert.match(sql, /alter table public\.posts alter column author_id drop not null/i);
  assert.match(sql, /alter table public\.post_comments alter column author_id drop not null/i);
  assert.match(sql, /alter table public\.media_assets alter column owner_id drop not null/i);
  assert.match(sql, /add column if not exists guest_device_hash text/i);
  assert.match(sql, /create or replace function public\.is_guest_writable_board/i);
  assert.match(sql, /フリマ\|譲ります\|譲渡/);
  assert.match(sql, /'unlimited', true/i);
  assert.match(sql, /grant execute on function public\.get_guest_board_list\(text, text, integer, integer, text\) to anon, authenticated, service_role/i);
});

test('guest-board-action Edge Function forces anonymous guest writes, blocks Flea Market, enforces rate limits & max 2 images', () => {
  const fnSrc = read('supabase/functions/guest-board-action/index.ts');

  assert.match(fnSrc, /const GUEST_MAX_IMAGES_PER_POST = 2;/);
  assert.match(fnSrc, /is_anonymous: true/);
  assert.match(fnSrc, /author_id: null/);
  assert.match(fnSrc, /GUEST_BOARD_FORBIDDEN/);
  assert.match(fnSrc, /guest_post:dev:/);
  assert.match(fnSrc, /guest_comment:dev:/);
  assert.match(fnSrc, /CONTENT_MODERATION_BLOCKED/);
  assert.match(fnSrc, /status: 'attached'/);
  assert.match(fnSrc, /status: 'deleted'/);
});

test('HomeBoardChapter locks guests to anonymous standard-only (max 2 images) while members choose anon or nickname', () => {
  const boardSrc = read('src/components/HomeBoardChapter.tsx');
  const serviceSrc = read('src/lib/guestBoardService.ts');
  const pageSrc = read('src/app/page.tsx');
  const legalSrc = read('src/data/legalDocuments.ts');

  assert.match(serviceSrc, /export const GUEST_BOARD_MAX_IMAGES = 2;/);
  assert.match(serviceSrc, /export function isGuestWritableBoardName/);
  assert.match(serviceSrc, /export async function createGuestBoardPost/);
  assert.match(serviceSrc, /export async function addGuestBoardComment/);

  assert.doesNotMatch(boardSrc, /匿名（ゲスト固定）/);
  assert.doesNotMatch(boardSrc, /在学生認証でニックネーム可/);
  assert.match(boardSrc, /\{!props\.isGuest && \(\s*<div className="space-y-1\.5 shrink-0">\s*<span[^>]*>投稿者名<\/span>/);
  assert.match(boardSrc, /uploadGuestBoardImage/);
  assert.match(boardSrc, /effectiveMaxBoardImages/);
  assert.match(boardSrc, /!props\.isGuest && \(/);

  assert.match(pageSrc, /createGuestBoardPost/);
  assert.match(pageSrc, /addGuestBoardComment/);
  assert.match(pageSrc, /deleteGuestBoardPost/);
  assert.match(pageSrc, /deleteGuestBoardComment/);

  assert.match(legalSrc, /一般公式掲示板の閲覧・匿名投稿・匿名コメント/);
  assert.match(legalSrc, /ニックネーム投稿、フリマ・譲渡掲示板への出品・取引トーク、ミニ板の開設/);

  for (const src of [boardSrc, serviceSrc, pageSrc, legalSrc]) {
    assert.doesNotMatch(src, /var\(--kn-[^)]+\)\/\d+/);
  }
});

test('Guest post detail opens immediately for QA demo/local posts and hydrates remote UUID posts asynchronously', () => {
  const boardSrc = read('src/components/HomeBoardChapter.tsx');
  const serviceSrc = read('src/lib/guestBoardService.ts');

  const openFnStart = boardSrc.indexOf('const openPostWithGuestMetering');
  const openFnEnd = boardSrc.indexOf('const openBoardRoom', openFnStart);
  const openFn = boardSrc.slice(openFnStart, openFnEnd);

  assert.match(openFn, /setDetailPostId\(p\.id\);[\s\S]*if \(p\.guestPreviewOnly !== true \|\| !isUuidPost\)/);
  assert.match(openFn, /normalizeUniversityCatalogId\(props\.uni\)/);
  assert.match(serviceSrc, /GUEST_POST_UUID_RE\.test\(postId\)/);
});
