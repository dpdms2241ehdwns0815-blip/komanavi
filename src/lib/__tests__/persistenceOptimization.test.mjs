import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    const base = path.join(repoRoot, 'src', specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const { clearPersistedState, loadPersistedState, savePersistedState, scopedStateKey } = await import(
  '../komanaviService.ts'
);
const {
  flushCachedStorageWrites,
  invalidateCachedStoragePrefix,
  readCachedJson,
  readCachedString,
  removeCachedStorageKey,
  resetLocalJsonCacheForTests,
  writeCachedJson,
  writeCachedString,
} = await import('../localJsonCache.ts');
const { computeVirtualWindow, sliceProgressiveWindow } = await import('../../hooks/useProgressiveList.ts');
const { INTERACTIVE_TUTORIAL_STEP_META } = await import('../../data/tutorialStepMeta.ts');

test('savePersistedState writes full snapshot once per scoped key and loadPersistedState preserves boot & legacy fallback', () => {
  const backing = new Map();
  const setCalls = [];
  const fakeStorage = {
    get length() {
      return backing.size;
    },
    key(i) {
      return Array.from(backing.keys())[i] ?? null;
    },
    getItem(k) {
      return backing.has(k) ? backing.get(k) : null;
    },
    setItem(k, v) {
      setCalls.push([k, v]);
      backing.set(k, String(v));
    },
    removeItem(k) {
      backing.delete(k);
    },
  };

  const prevWindow = globalThis.window;
  globalThis.window = { localStorage: fakeStorage };
  try {
    clearPersistedState();
    const userScope = 'taro@ed.ritsumei.ac.jp';
    const expectedKey = scopedStateKey(userScope);
    const snap = { onboarded: true, nickname: 'たろう', uni: '立命館大学' };

    savePersistedState(snap, userScope);
    // 1st save writes scoped payload + active-scope pointer; never writes duplicate full payload to KOMANAVI STORAGE_KEY
    assert.equal(backing.get(expectedKey) !== undefined, true);
    assert.equal(backing.has('komanavi_state_v1'), false);

    setCalls.length = 0;
    savePersistedState({ ...snap, nickname: 'たろう2' }, userScope);
    // Subsequent save with same scope writes ONLY 1 setItem (the scoped key itself)
    assert.equal(setCalls.length, 1);
    assert.equal(setCalls[0][0], expectedKey);

    // Cold boot loadPersistedState() (no args) resolves active scoped key
    assert.equal(loadPersistedState()?.nickname, 'たろう2');
    assert.equal(loadPersistedState(userScope)?.nickname, 'たろう2');

    // Legacy user upgrading from shared STORAGE_KEY falls back cleanly
    clearPersistedState();
    fakeStorage.setItem('komanavi_state_v1', JSON.stringify({ onboarded: true, nickname: '旧ユーザー' }));
    assert.equal(loadPersistedState('new-uid')?.nickname, '旧ユーザー');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('font bundle removal and debounced flush contracts are wired cleanly', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies?.['@fontsource-variable/noto-sans-jp']);
  assert.ok(pkg.dependencies?.['@fontsource-variable/noto-serif-jp']);

  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  assert.ok(cssSrc.includes('@fontsource-variable/noto-sans-jp/wght.css'));
  assert.ok(cssSrc.includes('@fontsource-variable/noto-serif-jp/wght.css'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const workspaceSyncSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useWorkspaceSync.ts'), 'utf8');
  assert.match(pageSrc, /useWorkspaceSync\(/);
  assert.match(pageSrc, /flushPendingPersistedState/);
  assert.match(workspaceSyncSrc, /flushPendingPersistedState/);
  assert.match(workspaceSyncSrc, /addEventListener\('pagehide'/);
  assert.match(workspaceSyncSrc, /addEventListener\('visibilitychange'/);
  assert.match(workspaceSyncSrc, /persistTimerRef\.current = window\.setTimeout\(\(\) => \{[\s\S]*?reqIdle\([\s\S]*?flushPendingPersistedState\(\);[\s\S]*?2500[\s\S]*?\} else \{\s*flushPendingPersistedState\(\);\s*\}\s*\}, 1500\)/);
});

test('localJsonCache serves repeated reads from memory, flushes debounced writes, and invalidates by prefix', () => {
  const backing = new Map();
  let getCount = 0;
  let setCount = 0;
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem(k) {
        getCount += 1;
        return backing.has(k) ? backing.get(k) : null;
      },
      setItem(k, v) {
        setCount += 1;
        backing.set(k, String(v));
      },
      removeItem(k) {
        backing.delete(k);
      },
    },
    addEventListener() {},
  };
  try {
    resetLocalJsonCacheForTests();
    backing.set('komanavi_cache_probe', JSON.stringify({ count: 7 }));

    assert.deepEqual(readCachedJson('komanavi_cache_probe', { count: 0 }), { count: 7 });
    assert.deepEqual(readCachedJson('komanavi_cache_probe', { count: 0 }), { count: 7 });
    assert.equal(getCount, 1, 'second read must hit memory cache without calling localStorage.getItem');

    writeCachedJson('komanavi_cache_probe', { count: 8 }, { debounceMs: 500 });
    writeCachedJson('komanavi_cache_probe', { count: 9 }, { debounceMs: 500 });
    assert.equal(setCount, 0, 'debounced writes must not hit localStorage synchronously');
    assert.deepEqual(readCachedJson('komanavi_cache_probe', { count: 0 }), { count: 9 });

    flushCachedStorageWrites();
    assert.equal(setCount, 1, 'flush must coalesce rapid writes into a single setItem');
    assert.equal(JSON.parse(backing.get('komanavi_cache_probe')).count, 9);

    invalidateCachedStoragePrefix('komanavi_');
    backing.set('komanavi_cache_probe', JSON.stringify({ count: 99 }));
    assert.deepEqual(readCachedJson('komanavi_cache_probe', { count: 0 }), { count: 99 });

    // Stored "null" or mismatched JSON types must safely fall back when fallback is non-null object/array
    backing.set('komanavi_null_obj_probe', 'null');
    backing.set('komanavi_null_arr_probe', 'null');
    backing.set('komanavi_wrong_obj_probe', '[]');
    backing.set('komanavi_null_nullable_probe', 'null');
    assert.deepEqual(readCachedJson('komanavi_null_obj_probe', { pinned: [] }), { pinned: [] });
    assert.deepEqual(readCachedJson('komanavi_null_arr_probe', []), []);
    assert.deepEqual(readCachedJson('komanavi_wrong_obj_probe', {}), {});
    assert.equal(readCachedJson('komanavi_null_nullable_probe', null), null);

    // Missing key cached as sentinel serves each caller's own fallback type cleanly without re-reading storage
    const beforeMissingGets = getCount;
    assert.equal(readCachedJson('komanavi_missing_probe', null), null);
    assert.deepEqual(readCachedJson('komanavi_missing_probe', { pinned: [] }), { pinned: [] });
    assert.equal(getCount, beforeMissingGets + 1);
  } finally {
    resetLocalJsonCacheForTests();
    globalThis.window = prevWindow;
  }
});

test('sliceProgressiveWindow handles forward feeds and reverse chat histories accurately', () => {
  const items = Array.from({ length: 100 }, (_, i) => i + 1);

  const forward = sliceProgressiveWindow(items, 25, 'forward');
  assert.equal(forward.visibleItems.length, 25);
  assert.equal(forward.visibleItems[0], 1);
  assert.equal(forward.visibleItems[24], 25);
  assert.equal(forward.hiddenCount, 75);
  assert.equal(forward.hasMore, true);

  const reverse = sliceProgressiveWindow(items, 50, 'reverse');
  assert.equal(reverse.visibleItems.length, 50);
  assert.equal(reverse.visibleItems[0], 51);
  assert.equal(reverse.visibleItems[49], 100);
  assert.equal(reverse.hiddenCount, 50);
  assert.equal(reverse.hasMore, true);

  const small = sliceProgressiveWindow([1, 2, 3], 25, 'forward');
  assert.equal(small.hasMore, false);
  assert.equal(small.hiddenCount, 0);
});

test('all 5 chapter components use memoWithStableCallbacks and dead apple-splash assets are removed', () => {
  for (const file of [
    'src/components/HomeBoardChapter.tsx',
    'src/components/TimetableChapter.tsx',
    'src/components/MessagesChapter.tsx',
    'src/components/MapChapter.tsx',
    'src/components/KomaTomoChapter.tsx',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    assert.ok(src.includes('memoWithStableCallbacks('), `${file} must export memoWithStableCallbacks`);
  }

  const iconsDir = path.join(repoRoot, 'public/assets/icons');
  const splashFiles = fs.readdirSync(iconsDir).filter((f) => f.startsWith('apple-splash-'));
  assert.equal(splashFiles.length, 0, 'unreferenced apple-splash PNGs must remain removed');
});

test('localJsonCache cached string helpers serve memory hits and flush debounced writes', () => {
  const prevWindow = globalThis.window;
  const backing = new Map();
  let getCount = 0;
  let setCount = 0;
  globalThis.window = {
    localStorage: {
      getItem(k) {
        getCount += 1;
        return backing.has(k) ? backing.get(k) : null;
      },
      setItem(k, v) {
        setCount += 1;
        backing.set(k, String(v));
      },
      removeItem(k) {
        backing.delete(k);
      },
    },
    addEventListener() {},
  };
  try {
    resetLocalJsonCacheForTests();
    backing.set('komanavi_draft_key', 'hello draft');
    assert.equal(readCachedString('komanavi_draft_key'), 'hello draft');
    assert.equal(readCachedString('komanavi_draft_key'), 'hello draft');
    assert.equal(getCount, 1);

    writeCachedString('komanavi_draft_key', 'typing...', { debounceMs: 350 });
    writeCachedString('komanavi_draft_key', 'typing finished', { debounceMs: 350 });
    assert.equal(setCount, 0);
    assert.equal(readCachedString('komanavi_draft_key'), 'typing finished');

    flushCachedStorageWrites();
    assert.equal(setCount, 1);
    assert.equal(backing.get('komanavi_draft_key'), 'typing finished');

    removeCachedStorageKey('komanavi_draft_key');
    assert.equal(backing.has('komanavi_draft_key'), false);
    assert.equal(readCachedString('komanavi_draft_key', 'empty'), 'empty');
  } finally {
    resetLocalJsonCacheForTests();
    globalThis.window = prevWindow;
  }
});

test('computeVirtualWindow skips spacers below threshold and bounds DOM window for 500+ item lists', () => {
  const small = computeVirtualWindow({
    totalCount: 25,
    scrollTop: 500,
    viewportHeight: 800,
    minItemsToVirtualize: 35,
  });
  assert.equal(small.isVirtualized, false);
  assert.equal(small.startIndex, 0);
  assert.equal(small.endIndex, 25);

  const heights = Array.from({ length: 500 }, (_, i) => (i % 3 === 0 ? 120 : 80));
  const large = computeVirtualWindow({
    totalCount: 500,
    itemHeights: heights,
    scrollTop: 10000,
    viewportHeight: 800,
    overscanPx: 400,
    minItemsToVirtualize: 35,
  });
  assert.equal(large.isVirtualized, true);
  assert.ok(large.startIndex > 50, 'must unmount rows far above viewport');
  assert.ok(large.endIndex < 450, 'must unmount rows far below viewport');
  assert.ok(large.endIndex - large.startIndex < 40, 'mounted node count must stay strictly bounded');
  assert.ok(large.topSpacerPx > 0 && large.bottomSpacerPx > 0);
});

test('tutorialStepMeta stays 1:1 with tutorial definitions and lazy chunks isolate TutorialOverlay/seed/composers', () => {
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');
  assert.ok(!pageSrc.includes("from '@/data/seed'"), 'page.tsx must not statically import heavy seed arrays');
  assert.ok(pageSrc.includes('<AppOverlaysHost'), 'page.tsx must render the overlay host');
  assert.ok(overlaysSrc.includes("dynamic(() => import('@/components/TutorialOverlay')"), 'AppOverlaysHost must lazy-load TutorialOverlay via next/dynamic');

  const overlaySrc = fs.readFileSync(path.join(repoRoot, 'src/components/tutorial/TutorialStepDefinitions.ts'), 'utf8');
  const start = overlaySrc.indexOf('export const INTERACTIVE_TUTORIAL_STEPS');
  const end = overlaySrc.indexOf('export const KOMA_POST_ONBOARDING_STEPS');
  const sec = overlaySrc.slice(start, end);
  const overlayIds = Array.from(sec.matchAll(/\n  \{\r?\n    id: '([^']+)'/g), (m) => m[1]);
  assert.deepEqual(
    INTERACTIVE_TUTORIAL_STEP_META.map((s) => s.id),
    overlayIds,
    'INTERACTIVE_TUTORIAL_STEP_META ids must stay in exact 1:1 parity with TutorialStepDefinitions.ts'
  );

  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const richChatComposerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/RichChatComposer.tsx'), 'utf8');
  assert.ok(richChatSrc.includes("import { RichChatComposer } from '@/components/chat/RichChatComposer'"), 'RichChatThreadView must use the isolated composer');
  assert.ok(richChatComposerSrc.includes('export const RichChatComposer = React.memo('), 'RichChatThreadView composer must stay isolated');
  const groupChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const composerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/OpenChatComposer.tsx'), 'utf8');
  assert.ok(groupChatSrc.includes('const OpenChatComposer = React.memo('), 'OpenChat composer must stay isolated');
  assert.ok(composerSrc.includes('export function OpenChatComposer('), 'OpenChat composer implementation must stay isolated');
});

test('offline university catalog uses compressed .json.gz, no static seed leak in page hooks, and CSS skips GPU filter keyframes', async () => {
  const { gzipSync } = await import('node:zlib');
  const { parseMaybeGzipJson } = await import('../catalog/catalogCache.ts');

  const idxPath = path.join(repoRoot, 'public/data/universities/index.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  const entries = Object.values(idx.universities ?? {});
  assert.ok(entries.length >= 50, 'index.json must cover all universities');
  for (const entry of entries) {
    assert.ok(entry.file.endsWith('.json.gz'), `expected .json.gz in index.json: ${entry.file}`);
    const full = path.join(repoRoot, 'public', entry.file.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(full), true, `missing compressed catalog file: ${full}`);
  }

  const syncSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/universityDbSync.ts'), 'utf8');
  assert.ok(syncSrc.includes('parseMaybeGzipJson'), 'universityDbSync must decode .json.gz payloads');

  const gzBytes = gzipSync(Buffer.from(JSON.stringify({ universityId: 'ritsumei', courses: [{ code: 'CS1' }] })));
  const decoded = await parseMaybeGzipJson(new Response(gzBytes));
  assert.equal(decoded.universityId, 'ritsumei');
  assert.equal(decoded.courses[0].code, 'CS1');

  const qaHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useQaAmbientSimulation.ts'), 'utf8');
  assert.ok(!qaHookSrc.includes("from '@/data/seed'"), 'useQaAmbientSimulation must import seedCore, not heavy seed');

  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  assert.equal(cssSrc.includes('drop-shadow('), false, 'infinite twinkle animations must stay transform/opacity only');
  assert.ok(cssSrc.includes('.komanavi-chapter-slide'), 'chapter slides must define CSS layout/paint containment');
});
