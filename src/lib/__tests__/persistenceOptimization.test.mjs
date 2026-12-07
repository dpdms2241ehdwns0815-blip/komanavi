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
