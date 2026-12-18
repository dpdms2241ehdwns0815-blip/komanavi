import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';

const repoRoot = process.cwd();

function loadTsModule(relativePath, imports = {}, globals = {}) {
  const fullPath = path.join(repoRoot, relativePath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (name in imports) return imports[name];
      if (name === '@/lib/komanavi/authProfileService' || name === '@/lib/komanavi/shared') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/timetableCourseService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/boardCommunityService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/dmChatService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/komanavi/workspaceAndRealtimeService') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/media/mediaUploadTypes') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name === '@/lib/media/mediaUploadCore') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name.startsWith('@/')) {
        return new Proxy({}, { get: () => () => ({}) });
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    process: { env: {} },
    setTimeout,
    clearTimeout,
    Blob,
    URL,
    ...globals,
  });
  return mod.exports;
}

test('resolvePrivateChatMediaUrl caches per key and clearPrivateChatMediaUrlCache revokes blobs on account switch', async () => {
  let token = 'jwt-user-a';
  let blobCounter = 0;
  const revoked = [];
  const fetchCalls = [];

  const client = loadTsModule(
    'src/lib/media/mediaUploadClient.ts',
    {
      '@/lib/supabase': {
        isSupabaseConfigured: true,
        supabase: {
          auth: {
            getSession: async () => ({ data: { session: { access_token: token } } }),
          },
        },
      },
      '@/lib/media/imageProcessor': {
        processImageForUpload: async () => {
          throw new Error('not used');
        },
        uploadWithExponentialBackoff: async (op) => op(0),
      },
    },
    {
      process: {
        env: {
          NEXT_PUBLIC_MEDIA_API_BASE_URL: 'https://media.komanavi.app/',
        },
      },
      URL: {
        createObjectURL: () => `blob:chat-${++blobCounter}`,
        revokeObjectURL: (u) => revoked.push(u),
      },
      fetch: async (url, init) => {
        fetchCalls.push({ url, auth: init?.headers?.Authorization, method: init?.method, body: init?.body });
        return {
          ok: true,
          status: 200,
          blob: async () => new Blob(['img'], { type: 'image/webp' }),
        };
      },
    }
  );

  const key = 'r2chat:chat/group_111/user_a/photo.webp';
  const first = await client.resolvePrivateChatMediaUrl(key);
  const second = await client.resolvePrivateChatMediaUrl(key);
  assert.equal(first, 'blob:chat-1');
  assert.equal(second, 'blob:chat-1');
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].auth, 'Bearer jwt-user-a');
  assert.ok(fetchCalls[0].url.includes('/media/chat/chat%2Fgroup_111%2Fuser_a%2Fphoto.webp'));

  // Account switch revokes cached blob URLs and forces re-fetch with new JWT
  client.clearPrivateChatMediaUrlCache();
  assert.deepEqual(revoked, ['blob:chat-1']);

  token = 'jwt-user-b';
  const third = await client.resolvePrivateChatMediaUrl(key);
  assert.equal(third, 'blob:chat-2');
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[1].auth, 'Bearer jwt-user-b');

  // confirmUploadedMediaAsset and markUploadedMediaAssetDeleted call worker endpoints
  const confirmed = await client.confirmUploadedMediaAsset('asset_123');
  const deleted = await client.markUploadedMediaAssetDeleted('asset_123');
  assert.equal(confirmed, true);
  assert.equal(deleted, true);
  assert.equal(fetchCalls[2].url, 'https://media.komanavi.app/media/confirm');
  assert.equal(fetchCalls[2].body, JSON.stringify({ assetId: 'asset_123' }));
  assert.equal(fetchCalls[3].url, 'https://media.komanavi.app/media/delete');
  assert.equal(fetchCalls[3].body, JSON.stringify({ assetId: 'asset_123' }));
});

test('recentChatFiles strips blob URLs, deduplicates entries, and clears storage on clearRecentChatFiles', () => {
  const storage = new Map();
  const mockLocalStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };

  const recent = loadTsModule(
    'src/lib/recentChatFiles.ts',
    {
      '@/lib/localJsonCache': {
        readCachedJson: (key, fallback) => {
          const raw = mockLocalStorage.getItem(key);
          return raw ? JSON.parse(raw) : fallback;
        },
        writeCachedJson: (key, value) => {
          mockLocalStorage.setItem(key, JSON.stringify(value));
        },
      },
    },
    {
      window: { localStorage: mockLocalStorage },
    }
  );

  recent.recordRecentChatFile({
    name: 'unsafe.png',
    size: 100,
    mimeType: 'image/png',
    mediaType: 'image',
    mediaUrl: 'blob:https://localhost/fake-temp',
  });
  recent.recordRecentChatFile({
    name: 'lecture.pdf',
    size: 2048,
    mimeType: 'application/pdf',
    mediaType: 'file',
    mediaUrl: 'r2chat:chat/room1/uid1/lecture.pdf',
  });
  recent.recordRecentChatFile({
    name: 'lecture.pdf',
    size: 2048,
    mimeType: 'application/pdf',
    mediaType: 'file',
    mediaUrl: 'r2chat:chat/room1/uid1/lecture_v2.pdf',
  });

  const list = recent.loadRecentChatFiles();
  assert.equal(list.length, 2);
  assert.equal(list[0].mediaUrl, 'r2chat:chat/room1/uid1/lecture_v2.pdf');
  assert.equal(list[1].mediaUrl, undefined, 'blob: URLs must never be persisted');

  recent.clearRecentChatFiles();
  assert.equal(recent.loadRecentChatFiles().length, 0);
  assert.equal(storage.has('komanavi_recent_chat_files_v1'), false);
});

test('subscribeRemoteUpdates and subscribeRemoteDmRoomMessages allocate unique sequential channel names', () => {
  const createdChannels = [];
  const removedChannels = [];
  const makeChannelObj = (name) => {
    const ch = {
      name,
      on() {
        return ch;
      },
      subscribe() {
        return ch;
      },
    };
    return ch;
  };

  const service = loadTsModule(
    'src/lib/komanaviService.ts',
    {
      '@/lib/supabase': {
        isSupabaseConfigured: true,
        supabase: {
          channel: (name) => {
            const ch = makeChannelObj(name);
            createdChannels.push(name);
            return ch;
          },
          removeChannel: (ch) => {
            removedChannels.push(ch.name);
          },
        },
      },
      '@/data/universities': {
        getSupportedUniversity: () => ({ id: 'ritsumei', name: '立命館大学' }),
        isAllowedAcademicEmailDomain: () => true,
        normalizeUniversityCatalogId: (id) => String(id || 'ritsumei'),
      },
      '@/data/constants': { OFFICIAL_BOARDS: [] },
      '@/data/seed': { RITSUMEI_SYLLABUS: [] },
      '@/config/appMode': { getCurrentSemester: () => '2026-fall', IS_DEMO_SEED_ENABLED: false },
    },
    { window: undefined }
  );

  const u1 = service.subscribeRemoteUpdates('立命館大学', () => {}, '11111111-1111-4111-8111-111111111111');
  const u2 = service.subscribeRemoteUpdates('立命館大学', () => {}, '11111111-1111-4111-8111-111111111111');
  const d1 = service.subscribeRemoteDmRoomMessages('22222222-2222-4222-8222-222222222222', () => {});
  const d2 = service.subscribeRemoteDmRoomMessages('22222222-2222-4222-8222-222222222222', () => {});

  assert.equal(createdChannels.length, 4);
  assert.equal(new Set(createdChannels).size, 4, 'Concurrent/repeated subscriptions must never share a channel name');
  u1();
  u2();
  d1();
  d2();
  assert.deepEqual(removedChannels, createdChannels);
});
