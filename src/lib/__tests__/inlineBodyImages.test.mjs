import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  applyInlineImageInsertionToBody,
  formatInlineBodyPreviewText,
  hasInlineImageMarkers,
  moveInlineImageBlock,
  parseComposerBlocks,
  parseInlineBodySegments,
  remapInlineBodyMarkers,
  removeInlineImageBlock,
  reorderComposerBlocks,
  serializeComposerBlocks,
  stripInlineImageMarkers,
} from '../inlineBodyImages.ts';
import { validateCampusFeedPostDraft } from '../campusFeed.ts';
import { extractExternalMediaUrls } from '../boardMedia.ts';
import {
  deleteSavedBoardDraft,
  formatDraftSavedAtLabel,
  listSavedBoardDrafts,
  MAX_SAVED_BOARD_DRAFTS,
  saveBoardDraft,
} from '../boardDraftStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('parseInlineBodySegments interleaves text -> image -> text -> image and separates unplaced trailing images', () => {
  const imgs = [
    { url: 'https://cdn.example/1.webp' },
    { url: 'https://cdn.example/2.webp' },
    { url: 'https://cdn.example/3.webp' },
  ];

  // Full inline interleaving: text -> img1 -> text -> img2 -> text -> img3
  const fullBody = '1段落目\n[[img:1]]\n2段落目\n[[img:2]]\n3段落目\n[[img:3]]\n結び';
  const parsed = parseInlineBodySegments(fullBody, imgs);
  assert.equal(parsed.segments.length, 7);
  assert.deepEqual(
    parsed.segments.map((s) => (s.type === 'text' ? `T:${s.text}` : `I:${s.imageIndex}`)),
    ['T:1段落目', 'I:0', 'T:2段落目', 'I:1', 'T:3段落目', 'I:2', 'T:結び']
  );
  assert.equal(parsed.trailingImages.length, 0);

  // Partial inline: only img2 placed inline; img1 and img3 fall into trailingImages
  const partialParsed = parseInlineBodySegments('まえおき\n[[img:2]]\nあとがき', imgs);
  assert.deepEqual(
    partialParsed.segments.map((s) => (s.type === 'text' ? `T:${s.text}` : `I:${s.imageIndex}`)),
    ['T:まえおき', 'I:1', 'T:あとがき']
  );
  assert.deepEqual(
    partialParsed.trailingImages.map((t) => t.imageIndex),
    [0, 2]
  );

  // Legacy post without markers puts all images into trailingImages
  const legacyParsed = parseInlineBodySegments('通常の本文のみ', imgs);
  assert.equal(legacyParsed.segments.length, 1);
  assert.equal(legacyParsed.trailingImages.length, 3);
});

test('applyInlineImageInsertionToBody splits text at cursor and produces clean multi-image interleaved body', () => {
  // Insert first image at offset 5 inside "こんにちは！いい天気ですね"
  const afterFirst = applyInlineImageInsertionToBody({
    currentBody: 'こんにちは！いい天気ですね',
    prevKeys: [],
    nextKeys: ['k1'],
    insertedKeys: ['k1'],
    cursorSnapshot: { textBlockIndex: 0, cursorOffset: 6 },
  });
  assert.equal(hasInlineImageMarkers(afterFirst), true);
  assert.equal(afterFirst, 'こんにちは！\n[[img:1]]\nいい天気ですね');

  // Insert second image inside the second paragraph (textBlockIndex = 1, offset = 4)
  const afterSecond = applyInlineImageInsertionToBody({
    currentBody: afterFirst,
    prevKeys: ['k1'],
    nextKeys: ['k1', 'k2'],
    insertedKeys: ['k2'],
    cursorSnapshot: { textBlockIndex: 1, cursorOffset: 4 },
  });
  assert.equal(afterSecond, 'こんにちは！\n[[img:1]]\nいい天気\n[[img:2]]\nですね');
  assert.equal(formatInlineBodyPreviewText(afterSecond), 'こんにちは！\nいい天気\nですね');
});

test('moveInlineImageBlock, removeInlineImageBlock, and remapInlineBodyMarkers preserve ordering consistency', () => {
  const keys = ['a', 'b'];
  const initial = '上の文\n[[img:1]]\n真ん中\n[[img:2]]\n下の文';
  const blocks = parseComposerBlocks(initial, keys);

  // Move img 1 down past "真ん中"
  const moved = moveInlineImageBlock(blocks, 'a', 'down');
  const serializedMoved = serializeComposerBlocks(moved, keys);
  assert.equal(serializedMoved, '上の文\n真ん中\n[[img:1]]\n[[img:2]]\n下の文');

  // Removing image 'a' merges surrounding text blocks and remaps remaining key 'b' to [[img:1]]
  const afterRemove = removeInlineImageBlock(blocks, 'a');
  const serializedRemoved = serializeComposerBlocks(afterRemove, ['b']);
  assert.equal(serializedRemoved, '上の文\n真ん中\n[[img:1]]\n下の文');

  // Direct remap utility when removing first key from thumbnail bar
  const remapped = remapInlineBodyMarkers(initial, ['a', 'b'], ['b']);
  assert.equal(remapped, '上の文\n真ん中\n[[img:1]]\n下の文');

  // General drag-reorder (text <-> image swapping in both directions, matching drag handle UX)
  const photoFirstBlocks = parseComposerBlocks('[[img:1]]\nㅇㅇ', ['a']);
  const textIdx = photoFirstBlocks.findIndex((b) => b.kind === 'text' && b.value === 'ㅇㅇ');
  const imgIdx = photoFirstBlocks.findIndex((b) => b.kind === 'image' && b.imageKey === 'a');
  assert.ok(textIdx > imgIdx);
  const textMovedAbove = reorderComposerBlocks(photoFirstBlocks, textIdx, imgIdx);
  assert.equal(serializeComposerBlocks(textMovedAbove, ['a']), 'ㅇㅇ\n[[img:1]]');

  const imgMovedBackAbove = reorderComposerBlocks(textMovedAbove, 1, 0);
  assert.equal(serializeComposerBlocks(imgMovedBackAbove, ['a']), '[[img:1]]\nㅇㅇ');
});

test('Feed validation and URL extraction handle inline markers cleanly', () => {
  const bodyWith140CharsAndImages = `${'あ'.repeat(69)}\n[[img:1]]\n${'い'.repeat(70)}\n[[img:2]]`;
  const resOk = validateCampusFeedPostDraft({
    caption: bodyWith140CharsAndImages,
    hasPhoto: true,
    maxLength: 140,
  });
  assert.equal(resOk.ok, true);
  assert.equal(stripInlineImageMarkers(bodyWith140CharsAndImages).length, 140);

  const resOver140 = validateCampusFeedPostDraft({
    caption: `${'あ'.repeat(71)}\n[[img:1]]\n${'い'.repeat(70)}`,
    hasPhoto: true,
    maxLength: 140,
  });
  assert.equal(resOver140.ok, false);

  const urls = extractExternalMediaUrls('動画はこちら https://youtu.be/dQw4w9WgXcQ\n[[img:1]]\nおすすめ！');
  assert.deepEqual(urls, ['https://youtu.be/dQw4w9WgXcQ']);
});

test('HomeBoardChapter and CampusInstagramFeed integrate InlineBodyComposer and InlineRichBody cleanly', () => {
  const homeSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/useHomeBoardComposer.ts'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardPostCreateOverlay.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardPostDetailOverlay.tsx'), 'utf8');
  const feedSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeed.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramPostItem.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/InstagramFeedItem.tsx'), 'utf8');
  const composerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/InlineBodyComposer.tsx'), 'utf8');
  const richBodySrc = fs.readFileSync(path.join(repoRoot, 'src/components/InlineRichBody.tsx'), 'utf8');

  assert.ok(homeSrc.includes('InlineBodyComposer'));
  assert.ok(homeSrc.includes('InlineRichBody'));
  assert.ok(homeSrc.includes('boardInlineComposerRef'));
  assert.ok(homeSrc.includes('fleaInlineComposerRef'));
  assert.ok(homeSrc.includes('formatInlineBodyPreviewText'));

  assert.ok(feedSrc.includes('InlineBodyComposer'));
  assert.ok(feedSrc.includes('InlineRichBody'));
  assert.ok(feedSrc.includes('feedInlineComposerRef'));
  assert.ok(feedSrc.includes('formatInlineBodyPreviewText'));

  for (const src of [composerSrc, richBodySrc]) {
    assert.equal(src.includes('transition-' + 'all'), false);
    assert.equal(src.includes('backdrop-' + 'blur'), false);
    assert.equal(/var\(--kn-[^)]+\)\//.test(src), false);
  }
});

test('boardDraftStore persists multiple drafts per scope, updates in place, caps at 10, and deletes cleanly', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
  };

  // Blank drafts are ignored
  const emptyRes = saveBoardDraft({
    scope: 'u1.ritsumei',
    board: '何でも板',
    title: '   ',
    body: '',
    anon: true,
    nowMs: 1000,
    storage,
  });
  assert.equal(emptyRes.saved, null);
  assert.equal(emptyRes.drafts.length, 0);

  // Save and update existing draft in place
  const first = saveBoardDraft({
    scope: 'u1.ritsumei',
    board: '新入生板',
    title: '履修相談',
    body: '1限のおすすめ教えて',
    anon: true,
    nowMs: 2000,
    storage,
  });
  assert.ok(first.saved);
  assert.equal(first.drafts.length, 1);

  const updated = saveBoardDraft({
    scope: 'u1.ritsumei',
    draftId: first.saved.id,
    board: '新入生板',
    title: '履修相談（更新）',
    body: '1限と2限のおすすめ教えて',
    anon: false,
    nowMs: 3000,
    storage,
  });
  assert.equal(updated.drafts.length, 1);
  assert.equal(updated.drafts[0].title, '履修相談（更新）');
  assert.equal(updated.drafts[0].anon, false);

  // Cap at MAX_SAVED_BOARD_DRAFTS (10)
  for (let i = 0; i < MAX_SAVED_BOARD_DRAFTS + 3; i += 1) {
    saveBoardDraft({
      scope: 'u1.ritsumei',
      board: '何でも板',
      title: `下書き ${i}`,
      body: '本文',
      anon: true,
      nowMs: 10_000 + i * 1000,
      storage,
    });
  }
  const listed = listSavedBoardDrafts('u1.ritsumei', storage);
  assert.equal(listed.length, MAX_SAVED_BOARD_DRAFTS);
  assert.equal(listed[0].title, `下書き ${MAX_SAVED_BOARD_DRAFTS + 2}`);

  // Delete removes only the target draft
  const afterDel = deleteSavedBoardDraft('u1.ritsumei', listed[0].id, storage);
  assert.equal(afterDel.length, MAX_SAVED_BOARD_DRAFTS - 1);

  // Relative timestamp formatter
  assert.equal(formatDraftSavedAtLabel(10_000, 30_000), 'たった今');
  assert.equal(formatDraftSavedAtLabel(10_000, 10_000 + 5 * 60_000), '5分前');
});

test('Regression guards: cross-board draft pre-write, NaN price guard, WebView compat, bus eviction & logout cleanup', () => {
  const composerHook = fs.readFileSync(
    path.join(repoRoot, 'src/components/home/useHomeBoardComposer.ts'),
    'utf8'
  );
  assert.ok(composerHook.includes("if (draft.board !== composeBoard)"));
  assert.ok(composerHook.includes("targetDraftKey + '.title'"));
  assert.ok(composerHook.includes('stripInlineImageMarkers(composeBody)'));
  assert.ok(composerHook.includes('setComposeBody((prev) => stripInlineImageMarkers(prev))'));

  const boardOverlay = fs.readFileSync(
    path.join(repoRoot, 'src/components/board/BoardPostCreateOverlay.tsx'),
    'utf8'
  );
  assert.ok(boardOverlay.includes('Number.isFinite(parsedDisplayPrice)'));

  const inlineUtil = fs.readFileSync(
    path.join(repoRoot, 'src/lib/inlineBodyImages.ts'),
    'utf8'
  );
  assert.equal(inlineUtil.includes('.findLast('), false, 'Avoid ES2023 findLast for older Android WebViews');

  const chatLayout = fs.readFileSync(
    path.join(repoRoot, 'src/components/RichChatThreadLayout.tsx'),
    'utf8'
  );
  assert.equal(chatLayout.includes('backdrop-blur'), false, 'RichChatThreadLayout must not use backdrop-blur');

  const busReminders = fs.readFileSync(
    path.join(repoRoot, 'src/lib/busDepartureReminders.ts'),
    'utf8'
  );
  assert.ok(busReminders.includes('export async function clearAllBusDepartureReminders'));
  assert.ok(busReminders.includes('const evicted = next.slice(0, next.length - MAX_DAILY_BUS_FOLLOWS)'));

  const authProfile = fs.readFileSync(
    path.join(repoRoot, 'src/lib/komanavi/authProfileService.ts'),
    'utf8'
  );
  const sessionCleanup = fs.readFileSync(
    path.join(repoRoot, 'src/lib/sessionCleanup.ts'),
    'utf8'
  );
  assert.ok(authProfile.includes("k.startsWith('kn.boardDrafts.v1:')"));
  assert.ok(sessionCleanup.includes('clearAllBusDepartureReminders()'));
});
