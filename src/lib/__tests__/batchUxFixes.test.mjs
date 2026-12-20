import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readPageMainViewSource } from './pageMainViewSource.mjs';
import { getOnboardingUniversities } from '../../data/universities.ts';
import { filterOutDemoDmThreads } from '../../data/seedCore.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('tutorial exit returns to Home tab (chapter 0) for both completed and skipped flows', () => {
  const page = readPageMainViewSource() + read('src/components/home/HomePageContent.tsx');
  const tutorialFlow = read('src/components/useTutorialFlow.ts');
  assert.match(page, /endTutorialTour,\s*\} = useTutorialFlow\(/);
  const tourFn = tutorialFlow.match(/const endTutorialTour = \(completed: boolean\) => \{[\s\S]*?\n  \};/)?.[0] ?? '';
  assert.ok(tourFn.length > 0, 'Expected endTutorialTour function');
  assert.match(tourFn, /setTutorialSeen\(true\);\s*(?:\r?\n\s*)?switchChapter\(0\);/);
  assert.equal(tourFn.includes('switchChapter(1)'), false);
});

test('runtime chat hydration filters out seeded demo talks and QA ambient fake threads', () => {
  const page = readPageMainViewSource() + read('src/components/home/HomePageContent.tsx');
  const ambient = read('src/hooks/useQaAmbientSimulation.ts');
  assert.equal(page.includes('getInitialDemoDmThreads(true)'), false);
  assert.equal(ambient.includes('dm_ai_'), false);

  const filtered = filterOutDemoDmThreads([
    { id: 'official_notice', category: '公式・通知', name: '公式', sub: '', doodleIdx: 0, unread: false, time: '今', messages: [] },
    { id: 'dm1', category: '友だち', name: 'demo', sub: '', doodleIdx: 0, unread: false, time: '今', messages: [] },
    { id: 'dm_ai_123', category: '友だち', name: 'ai', sub: '', doodleIdx: 0, unread: false, time: '今', messages: [] },
    { id: 'dm_custom_999', category: '友だち', name: 'デモトーク（ガイド）', sub: '在学生 · ガイド体験用', profileId: 'demo_peer', doodleIdx: 0, unread: false, time: '今', messages: [] },
    { id: 'real-uuid', category: '友だち', name: 'real', sub: '', doodleIdx: 0, unread: false, time: '今', messages: [] },
  ]);
  assert.deepEqual(filtered.map((t) => t.id), ['official_notice', 'real-uuid']);
});

test('signup onboarding university list exposes all 55 supported universities without search', () => {
  const list = getOnboardingUniversities('');
  assert.equal(list.length, 55);
  assert.equal(new Set(list.map((u) => u.id)).size, 55);
});

test('Board & Feed support Block, Unblock, Hide Post, and preserve anonymous block metadata', () => {
  const boardParent = read('src/components/HomeBoardChapter.tsx') + read('src/components/home/HomeBoardChapterView.tsx');
  assert.match(boardParent, /<BoardOverlays\b/);
  const board = boardParent + '\n' + read('src/components/board/BoardOverlays.tsx');
  const feed = read('src/components/koma/CampusInstagramFeed.tsx') + '\n' + read('src/components/koma/CampusInstagramFeedOverlays.tsx') + '\n' + read('src/components/koma/InstagramFeedSearchOverlay.tsx');
  const koma = read('src/components/KomaTomoChapter.tsx') + '\n' + read('src/components/koma/KomaTomoCommunityView.tsx');

  // Card menu bugfix: passes { postId, authorId, isAnon }
  assert.match(board, /props\.onBlockAuthor\?\.\(p\.author,\s*\{\s*postId:\s*p\.id,\s*authorId:\s*p\.authorId,\s*isAnon:\s*p\.anon,?\s*\}\)/);
  assert.ok(board.includes('onUnblockAuthor'));
  assert.ok(board.includes('非表示にする'));
  assert.ok(board.includes('ブロック中の投稿者'));

  assert.ok(koma.includes('onBlockUser={props.onBlockProfile}'));
  assert.ok(koma.includes('onUnblockUser={props.onUnblockProfile}'));
  assert.ok(feed.includes('この投稿者をブロック'));
  assert.ok(feed.includes('ブロック中のユーザー'));
  assert.ok(feed.includes('ブロックを解除する'));
});

test('ChatInviteModal renders KakaoTalk two-step invite flow for MessagesChapter and RichChatThreadView', () => {
  const modal = read('src/components/chat/ChatInviteModal.tsx');
  const msg = read('src/components/MessagesChapter.tsx');
  const rich = read('src/components/RichChatThreadViewContent.tsx');
  const overlays = read('src/components/chat/ChatThreadOverlays.tsx');

  assert.ok(modal.includes('友だちを招待'));
  assert.ok(modal.includes('グループ設定'));
  assert.ok(modal.includes('グループ名'));
  assert.ok(modal.includes('#FEE500'));
  assert.ok(msg.includes('<ChatInviteModal'));
  assert.ok(rich.includes('<ChatThreadOverlays'));
  assert.ok(overlays.includes('<ChatInviteModal'));
});

test('MapChapter displays friend status message bubble, message button, and enables horizontal swipe on bottom overlays', () => {
  const chapter = read('src/components/MapChapter.tsx');
  const chapterView = read('src/components/map/MapChapterView.tsx');
  assert.ok(chapter.includes('<MapChapterView') && chapterView.includes('<MapCanvas'), 'MapChapter must render MapCanvas through MapChapterView');
  const map = `${chapter}\n${chapterView}\n${read('src/components/map/MapCanvas.tsx')}`;
  const page = readPageMainViewSource() + read('src/components/home/HomePageContent.tsx');

  assert.ok(page.includes('friendNotes: friendNotes,'));
  assert.ok(map.includes('pinStatusMessage'));
  assert.ok(map.includes('onSendMessageFromMap(activePin.threadId, activePin.name, activeKey)'));
  const allowCount = (map.match(/data-allow-chapter-swipe="true"/g) ?? []).length;
  assert.ok(allowCount >= 8, `Expected all bottom overlays/buttons to opt into chapter swipe, got ${allowCount}`);
  assert.equal(/var\(--kn-[^)]+\)\//.test(map), false);
});

test('decodeRemoteChatBody and normalizeStoredChatMessage decode legacy __KNM__ flea-market system envelopes', async () => {
  const { decodeRemoteChatBody, normalizeStoredChatMessage } = await import('../chatMessageEnvelope.ts');
  const { formatCompactPushPreview } = await import('../pushNavigation.ts');
  const raw = '__KNM__:{"t": "フリマ「ㄹ」についてトークを開始しました", "sys": "room_created"}';
  const decoded = decodeRemoteChatBody(raw);
  assert.equal(decoded.text, 'フリマ「ㄹ」についてトークを開始しました');
  assert.equal(decoded.extra.from, 'system');
  assert.equal(decoded.extra.sysKind, 'create');

  const normalized = normalizeStoredChatMessage({ id: 'm1', from: 'them', text: raw, time: 'たった今' });
  assert.equal(normalized.from, 'system');
  assert.equal(normalized.text, 'フリマ「ㄹ」についてトークを開始しました');

  const push = formatCompactPushPreview('フリマ', raw);
  assert.equal(push.body, 'フリマ「ㄹ」についてトークを開始しました');
});
