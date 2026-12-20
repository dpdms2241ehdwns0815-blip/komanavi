import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('localJsonCache removeCachedStorageKey cancels pending debounced draft writes', async () => {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    addEventListener: () => {},
  };

  try {
    const cache = await import('../localJsonCache.ts');
    cache.resetLocalJsonCacheForTests();

    const key = 'komanavi_dm_draft_local_dm_1';
    cache.writeCachedString(key, 'さっき送った内容', { debounceMs: 80 });
    assert.equal(cache.readCachedString(key, ''), 'さっき送った内容');

    // Sending cancels debounce and deletes cached draft immediately
    cache.removeCachedStorageKey(key);
    assert.equal(cache.readCachedString(key, ''), '');

    await new Promise((r) => setTimeout(r, 120));
    assert.equal(store.has(key), false);
    assert.equal(cache.readCachedString(key, ''), '');
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
});

test('DM composers and thread containers isolate drafts across partners and clear before thread creation', () => {
  const richSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const richComposerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/RichChatComposer.tsx'), 'utf8');
  const composerHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatDraftComposer.ts'), 'utf8');
  const msgSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'), 'utf8');
  const komaParent = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8');
  assert.match(komaParent, /<KomaTomoOverlays\b/);
  const komaSrc = komaParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaTomoOverlays.tsx'), 'utf8');

  // 1. Synchronous clear before onSendCleanText & key-change guard
  assert.match(richSrc, /useChatDraftComposer/);
  assert.match(composerHookSrc, /if \(loadedDraftKeyRef\.current !== draftStorageKey\) return;/);
  assert.match(richComposerSrc, /removeCachedStorageKey\(draftStorageKey\);\s*setText\(''\);\s*setEmojiOpen\(false\);\s*onSendCleanText\(clean\);/);

  // 2. Draft threads are partner-scoped (no shared 'draft_pending' key across recipients)
  assert.doesNotMatch(msgSrc, /id:\s*['"]draft_pending['"]/);
  assert.match(msgSrc, /id:\s*`draft_pending_/);

  // 3. RichChatThreadView instances are keyed by stable thread identity in both DM entry points
  assert.match(msgSrc, /<RichChatThreadView\s+key=\{activeThread\?\.clientTempId \|\| draftThread\?\.draftKey \|\| currentView\.id\}/);
  assert.match(komaSrc, /<RichChatThreadView\s+key=\{activeThread\.clientTempId \|\| activeThread\.id\}/);
});
