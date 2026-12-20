import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('isStandaloneEmojiMessage identifies 1-3 visual emojis and rejects numbers, URLs, and text', async () => {
  const { CHAT_EMOJI_PAGES, getStandaloneEmojiSizeClass, isStandaloneEmojiMessage } = await import(
    '../chatEmoji.ts'
  );

  // Single emojis (including ZWJ family, flag, skin tone, keycap, heart)
  assert.deepEqual(isStandaloneEmojiMessage('😂'), { isEmojiOnly: true, count: 1 });
  assert.deepEqual(isStandaloneEmojiMessage(' ❤️ '), { isEmojiOnly: true, count: 1 });
  assert.deepEqual(isStandaloneEmojiMessage('👨‍👩‍👧‍👦'), { isEmojiOnly: true, count: 1 });
  assert.deepEqual(isStandaloneEmojiMessage('🇯🇵'), { isEmojiOnly: true, count: 1 });
  assert.deepEqual(isStandaloneEmojiMessage('👍🏽'), { isEmojiOnly: true, count: 1 });
  assert.deepEqual(isStandaloneEmojiMessage('1️⃣'), { isEmojiOnly: true, count: 1 });
  assert.match(getStandaloneEmojiSizeClass(1), /text-\[42px\]/);

  // 2-3 standalone emojis
  assert.deepEqual(isStandaloneEmojiMessage('😂🔥'), { isEmojiOnly: true, count: 2 });
  assert.deepEqual(isStandaloneEmojiMessage('❤️ 👍 ✨'), { isEmojiOnly: true, count: 3 });
  assert.match(getStandaloneEmojiSizeClass(2), /text-\[34px\]/);
  assert.match(getStandaloneEmojiSizeClass(3), /text-\[34px\]/);

  // 4+ emojis fallback to normal bubble
  assert.equal(isStandaloneEmojiMessage('😂😂😂😂').isEmojiOnly, false);

  // Numbers, symbols, URLs, mixed text, multiline, empty must NOT be treated as emoji-only
  for (const nonEmoji of ['1', '123', '#', '*', '😂笑', 'https://example.com', '😂\n❤️', '', '   ', null, undefined]) {
    assert.equal(
      isStandaloneEmojiMessage(nonEmoji).isEmojiOnly,
      false,
      `Expected false for ${JSON.stringify(nonEmoji)}`
    );
  }

  // Swipeable emoji catalog contains multiple non-empty category pages
  assert.equal(CHAT_EMOJI_PAGES.length >= 5, true);
  for (const page of CHAT_EMOJI_PAGES) {
    assert.ok(page.label.length > 0);
    assert.ok(page.emojis.length >= 24);
  }
});

test('chat emoji picker and outside-dismiss contracts hold across DM, open chat, and inbox views', () => {
  const pickerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatEmojiPicker.tsx'), 'utf8');
  const dismissSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/useDismissOnOutside.ts'), 'utf8');
  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/hooks/useRichChatThreadReactions.ts'), 'utf8');
  const richChatComposerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/RichChatComposer.tsx'), 'utf8');
  const openChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const openChatComposerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/OpenChatComposer.tsx'), 'utf8');
  const openChatRoomViewSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupChatRoomView.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupChatMessageCanvas.tsx'), 'utf8');
  const inboxSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaInboxModal.tsx'), 'utf8');

  // Swipeable picker + immediate tap-to-send + outside dismiss + 120fps invariants
  assert.match(pickerSrc, /snap-x snap-mandatory/);
  assert.match(pickerSrc, /useDismissOnOutside\(open, onClose/);
  assert.match(pickerSrc, /onSelectEmoji\(em\);\s*onClose\(\);/);
  assert.doesNotMatch(pickerSrc, /transition-all|backdrop-blur/);

  // Dismiss hook listens in capture phase on pointerdown, keydown Escape, and optional scroll
  assert.match(dismissSrc, /addEventListener\('pointerdown', handlePointerDown, true\)/);
  assert.match(dismissSrc, /e\.key === 'Escape'/);
  assert.match(dismissSrc, /addEventListener\('scroll', handleScroll, (?:true|\{\s*capture:\s*true,\s*passive:\s*true\s*\})\)/);

  // RichChatThreadView: swipeable picker, spotDrawer outside-dismiss, longPressTriggeredRef, bubbleless jumbo emoji
  assert.match(richChatComposerSrc, /<ChatEmojiPicker/);
  assert.match(richChatSrc, /useDismissOnOutside\(spotDrawerOpen/);
  assert.match(richChatSrc, /useDismissOnOutside\(Boolean\(contextMenuMsgId\)/);
  assert.match(richChatSrc, /longPressTriggeredRef\.current = true/);
  assert.match(fs.readFileSync(path.join(repoRoot, 'src/components/RichChatMessageItem.tsx'), 'utf8'), /isStandaloneEmojiMessage\(m\.text\)/);

  // OpenChat: swipeable picker, context menu outside-dismiss + scroll click dismiss, bubbleless jumbo emoji
  assert.match(openChatSrc, /import \{ OpenChatComposer as OpenChatComposerContent \} from '\.\/OpenChatComposer'/);
  assert.match(openChatComposerSrc, /<ChatEmojiPicker/);
  assert.match(openChatSrc, /useDismissOnOutside\(\s*Boolean\(openChatContextMenuMsgId\)/);
  assert.match(openChatSrc, /<CampusGroupChatRoomView/);
  assert.match(openChatRoomViewSrc, /onClick=\{\(\) => setOpenChatContextMenuMsgId\(null\)\}/);
  assert.match(openChatRoomViewSrc, /isStandaloneEmojiMessage\(msg\.text\)/);

  // KomaInboxModal: request menu outside-dismiss
  assert.match(inboxSrc, /useDismissOnOutside\(Boolean\(openMenuReqId\)/);
});
