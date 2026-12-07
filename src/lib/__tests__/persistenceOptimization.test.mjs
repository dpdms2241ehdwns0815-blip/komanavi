import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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
  resetLocalJsonCacheForTests,
  writeCachedJson,
} = await import('../localJsonCache.ts');
const { sliceProgressiveWindow } = await import('../../hooks/useProgressiveList.ts');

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
  assert.equal(pkg.dependencies?.['@fontsource/noto-serif-jp'], undefined);

  const layoutSrc = fs.readFileSync(path.join(repoRoot, 'src/app/layout.tsx'), 'utf8');
  assert.equal(layoutSrc.includes('@fontsource/noto-serif-jp'), false);

  const pageSrc = fs.readFileSync(path.join(repoRoot, 'src/app/page.tsx'), 'utf8');
  assert.match(pageSrc, /flushPendingPersistedState/);
  assert.match(pageSrc, /addEventListener\('pagehide'/);
  assert.match(pageSrc, /addEventListener\('visibilitychange'/);
  assert.match(pageSrc, /window\.setTimeout\(\(\) => \{\s*flushPendingPersistedState\(\);\s*\}, 500\)/);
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
