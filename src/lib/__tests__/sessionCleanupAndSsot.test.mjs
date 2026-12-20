import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readPageMainViewSource } from './pageMainViewSource.mjs';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

function loadTsModule(relPath, mocks = {}) {
  const absPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(absPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: absPath,
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', transpiled.outputText);
  fn(
    (spec) => {
      if (spec in mocks) return mocks[spec];
      if (spec.startsWith('@/')) {
        const mapped = path.join(ROOT, 'src', spec.slice(2));
        if (fs.existsSync(`${mapped}.ts`)) return loadTsModule(`src/${spec.slice(2)}.ts`, mocks);
      }
      return require(spec);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

test('Patch 1: runAccountExitCleanup purges storage, chat caches, IndexedDB, widget snapshot, and React state', async () => {
  const calls = [];
  const removedKeys = [];
  const cleanupMod = loadTsModule('src/lib/sessionCleanup.ts', {
    '@/lib/chatMediaService': { clearChatMediaSignedUrlCache: () => calls.push('defaultSigned') },
    '@/lib/komanaviService': {
      clearDeviceIndexedDbCaches: async () => { calls.push('defaultIdb'); },
      clearPersistedState: () => calls.push('defaultPersisted'),
    },
    '@/lib/media/mediaUploadClient': { clearPrivateChatMediaUrlCache: () => calls.push('defaultBlob') },
    '@/lib/native': { clearTimetableWidgetSnapshot: async () => { calls.push('defaultWidget'); } },
    '@/lib/recentChatFiles': { clearRecentChatFiles: () => calls.push('defaultRecent') },
  });

  await cleanupMod.runAccountExitCleanup({
    prevUserId: 'user-abc-123',
    reason: 'logout',
    onResetState: () => calls.push('resetState'),
    deps: {
      clearPersistedState: () => calls.push('clearPersistedState'),
      clearPrivateChatMediaUrlCache: () => calls.push('clearPrivateChatMediaUrlCache'),
      clearChatMediaSignedUrlCache: () => calls.push('clearChatMediaSignedUrlCache'),
      clearRecentChatFiles: () => calls.push('clearRecentChatFiles'),
      clearDeviceIndexedDbCaches: async () => { calls.push('clearDeviceIndexedDbCaches'); },
      clearTimetableWidgetSnapshot: async () => { calls.push('clearTimetableWidgetSnapshot'); },
      removeStorageItem: (k) => removedKeys.push(k),
    },
  });

  assert.equal(calls[0], 'resetState');
  assert.ok(calls.includes('clearPersistedState'));
  assert.ok(calls.includes('clearPrivateChatMediaUrlCache'));
  assert.ok(calls.includes('clearChatMediaSignedUrlCache'));
  assert.ok(calls.includes('clearRecentChatFiles'));
  assert.ok(calls.includes('clearDeviceIndexedDbCaches'));
  assert.ok(calls.includes('clearTimetableWidgetSnapshot'));
  assert.ok(removedKeys.includes('kn.location.optIn.user-abc-123'));
  assert.ok(removedKeys.includes('komanavi_widget_timetable_snapshot_v1'));

  // Verify all 3 exit paths (logout, delete_account, session_expired) and IndexedDB thumb store are wired
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(ROOT, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const cleanupHookSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useAccountCleanup.ts'), 'utf8');
  const syncSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useSupabaseSessionSync.ts'), 'utf8');
  const serviceSrc = fs.readFileSync(path.join(ROOT, 'src/lib/komanaviService.ts'), 'utf8');
  const authSrc = fs.readFileSync(path.join(ROOT, 'src/lib/komanavi/authProfileService.ts'), 'utf8');
  assert.ok(pageSrc.includes('useAccountSessionBootstrap('));
  assert.ok(fs.readFileSync(path.join(ROOT, 'src/hooks/useAccountSessionBootstrap.ts'), 'utf8').includes('useAccountCleanup('));
  assert.match(cleanupHookSrc, /reason:\s*'logout'/);
  assert.match(cleanupHookSrc, /reason:\s*'delete_account'/);
  assert.match(syncSrc, /reason:\s*'session_expired'/);
  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/authProfileService'/);
  assert.match(authSrc, /komanavi_chat_thumb_cache_v1/);
});

test('Patch 2: SSOT merge preserves fresher avatarUrl/showGender, enforces blockedAuthors, and blocks demo seeds in sessions', () => {
  const mergeMod = loadTsModule('src/lib/socialStateMerge.ts', {
    '@/data/seedCore': {
      filterOutDemoKomaProfiles: (list) => list.filter((p) => !String(p.id).startsWith('kp_')),
      filterOutDemoPosts: (list) => list.filter((p) => !String(p.id).startsWith('p_demo_')),
      mergeQaDemoById: (live, demo) => {
        const ids = new Set(live.map((x) => x.id));
        return [...live, ...demo.filter((d) => !ids.has(d.id))];
      },
    },
  });

  // 1) Remote/live authoritative blockedAuthors merges cleanly and clears on empty authoritative sync
  const blocked1 = mergeMod.mergeBlockedAuthorsState({
    incoming: ['u_bad', '  u_bad  ', ''],
    previous: ['u_old'],
    source: 'remote',
    authoritative: true,
  });
  assert.deepEqual(blocked1, ['u_bad']);

  const blockedCleared = mergeMod.mergeBlockedAuthorsState({
    incoming: [],
    previous: ['u_bad'],
    source: 'live',
    authoritative: true,
  });
  assert.deepEqual(blockedCleared, []);

  // 2) Sequential remote -> live -> stale local snapshot never clobbers avatarUrl or showGender
  const remoteProfile = {
    id: 'u_alice',
    name: 'Alice',
    avatarUrl: 'https://cdn.example/alice-v2.webp',
    showGender: false,
    photos: [{ id: 'ph1', url: 'https://cdn.example/alice-v2.webp' }],
  };
  const blockedProfile = {
    id: 'u_bad',
    name: 'BadUser',
    avatarUrl: 'https://cdn.example/bad.webp',
    showGender: false,
    photos: [],
  };
  const demoProfile = {
    id: 'kp_demo_1',
    name: 'Demo',
    showGender: true,
    photos: [],
  };

  const afterRemote = mergeMod.mergeKomaProfilesState({
    incoming: [remoteProfile, blockedProfile, demoProfile],
    previous: [],
    source: 'remote',
    hasSession: true,
    allowDemoSeed: true,
    blockedAuthors: blocked1,
    demoSeed: [demoProfile],
  });
  assert.equal(afterRemote.length, 1);
  assert.equal(afterRemote[0].id, 'u_alice');
  assert.equal(afterRemote[0].avatarUrl, 'https://cdn.example/alice-v2.webp');
  assert.equal(afterRemote[0].showGender, false);

  // Stale local snapshot arrives after remote: must NOT overwrite avatarUrl or showGender
  const afterStaleLocal = mergeMod.mergeKomaProfilesState({
    incoming: [
      {
        id: 'u_alice',
        name: 'Alice Old',
        avatarUrl: 'https://cdn.example/alice-v1.webp',
        showGender: true,
        photos: [],
      },
    ],
    previous: afterRemote,
    source: 'local',
    hasSession: true,
    allowDemoSeed: false,
    blockedAuthors: blocked1,
  });
  assert.equal(afterStaleLocal[0].avatarUrl, 'https://cdn.example/alice-v2.webp');
  assert.equal(afterStaleLocal[0].showGender, false);

  // 3) Board posts filter blocked authors & blocked comments and strip demo posts in authenticated session
  const mergedPosts = mergeMod.mergeBoardPostsState({
    incoming: [
      {
        id: 'post_1',
        authorId: 'u_alice',
        author: 'Alice',
        comments: [
          { id: 'c1', authorId: 'u_bad', author: 'BadUser', body: 'spam' },
          { id: 'c2', authorId: 'u_ok', author: 'OkUser', body: 'nice' },
        ],
      },
      { id: 'post_2', authorId: 'u_bad', author: 'BadUser', comments: [] },
      { id: 'p_demo_1', author: 'Demo', comments: [] },
    ],
    previous: [],
    source: 'live',
    hasSession: true,
    allowDemoSeed: true,
    blockedAuthors: ['u_bad'],
    demoSeed: [{ id: 'p_demo_1', author: 'Demo', comments: [] }],
  });
  assert.equal(mergedPosts.length, 1);
  assert.equal(mergedPosts[0].id, 'post_1');
  assert.equal(mergedPosts[0].comments.length, 1);
  assert.equal(mergedPosts[0].comments[0].id, 'c2');
});
