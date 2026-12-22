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
      if (name.startsWith('./') || name.startsWith('../')) {
        const resolved = path.relative(repoRoot, path.resolve(path.dirname(fullPath), name));
        const withExt = resolved.endsWith('.ts') ? resolved : `${resolved}.ts`;
        return loadTsModule(withExt, imports, globals);
      }
      if (
        name === '@/lib/media/mediaUploadCore' ||
        name === '@/lib/media/mediaUploadTypes' ||
        name === '@/lib/media/mediaProcessing' ||
        name === '@/lib/media/imageEditorCanvas' ||
        name === '@/lib/media/imageFileSupport' ||
        name === '@/lib/campusGroups.constants'
      ) {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name.startsWith('@/')) {
        return new Proxy({}, { get: () => () => ({}) });
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    process: { env: globals.env ?? {} },
    setTimeout,
    clearTimeout,
    AbortController,
    Blob,
    URL,
    FormData,
    FileReader: class MockFileReader {
      readAsDataURL(blob) {
        Promise.resolve(blob.arrayBuffer()).then((buf) => {
          const base64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'image/webp'};base64,${base64}`;
          this.onload?.();
        });
      }
    },
    ...globals,
  });
  return mod.exports;
}

test('mergeClubExtras lets authoritative remote cover_image_url override stale GROUP_DEFAULT_COVER and supports explicit clear', () => {
  const campusGroupsMod = loadTsModule('src/lib/campusGroups.ts');
  const baseRoom = {
    id: '11111111-1111-4111-8111-111111111111',
    universityName: '立命館大学',
    category: '勉強・試験',
    title: 'テストグループ',
    description: 'テスト説明文です',
    campusSpot: '衣笠',
    scheduleLabel: '毎週水曜',
    genderPolicy: 'mixed_3plus',
    minMembers: 3,
    maxMembers: 10,
    coverImageUrl: 'https://cdn.example.com/covers/updated.webp',
    memberNames: ['テスト太郎'],
    hostName: 'テスト太郎',
    hostTrustTemp: 36.8,
    joined: true,
    isHost: true,
    autoArchiveAt: new Date(Date.now() + 86400_000).toISOString(),
    messages: [],
    createdAt: new Date().toISOString(),
  };

  // Legacy SVG override stored in extras must NOT hide the updated remote cover URL
  const withStaleOverride = campusGroupsMod.mergeClubExtras(baseRoom, {
    coverImageUrlOverride: 'data:image/svg+xml;charset=UTF-8,%3Csvg%3E%3C/svg%3E',
  });
  assert.equal(withStaleOverride.coverImageUrl, 'https://cdn.example.com/covers/updated.webp');

  // Explicit deletion ('') clears the cover to null
  const cleared = campusGroupsMod.mergeClubExtras(baseRoom, {
    coverImageUrlOverride: '',
  });
  assert.equal(cleared.coverImageUrl, null);

  // Local group without remote HTTP cover still respects local override
  const localRoom = { ...baseRoom, coverImageUrl: null };
  const withLocalOverride = campusGroupsMod.mergeClubExtras(localRoom, {
    coverImageUrlOverride: 'data:image/webp;base64,AAAA',
  });
  assert.equal(withLocalOverride.coverImageUrl, 'data:image/webp;base64,AAAA');
});

test('rotateEditorStateCw90 preserves crop & annotation coordinates across full 360-degree round trip', () => {
  const editorMod = loadTsModule('src/lib/media/imageEditorCanvas.ts', {
    '@/lib/media/imageProcessor': { markCanvasNormalizedBlob: () => {} },
  });

  const initial = {
    ...editorMod.createDefaultEditorState({ aspect: '1:1', maxSide: 800 }),
    crop: { x: 0.15, y: 0.2, w: 0.5, h: 0.4 },
    strokes: [{ id: 's1', color: '#EF4444', width: 0.014, points: [{ x: 0.25, y: 0.7 }] }],
    mosaics: [{ id: 'm1', brush: 0.075, points: [{ x: 0.8, y: 0.3 }] }],
    texts: [{ id: 't1', text: 'テスト', color: '#FFFFFF', x: 0.35, y: 0.65, scale: 1 }],
    stickers: [{ id: 'k1', emoji: '✨', x: 0.6, y: 0.25, scale: 1 }],
  };

  let cur = initial;
  for (let i = 0; i < 4; i += 1) {
    cur = editorMod.rotateEditorStateCw90(cur);
  }

  assert.equal(cur.rotationDeg, 0);
  assert.ok(Math.abs(cur.crop.x - initial.crop.x) < 1e-6);
  assert.ok(Math.abs(cur.crop.y - initial.crop.y) < 1e-6);
  assert.ok(Math.abs(cur.crop.w - initial.crop.w) < 1e-6);
  assert.ok(Math.abs(cur.crop.h - initial.crop.h) < 1e-6);
  assert.ok(Math.abs(cur.strokes[0].points[0].x - 0.25) < 1e-6);
  assert.ok(Math.abs(cur.strokes[0].points[0].y - 0.7) < 1e-6);
  assert.ok(Math.abs(cur.mosaics[0].points[0].x - 0.8) < 1e-6);
  assert.ok(Math.abs(cur.mosaics[0].points[0].y - 0.3) < 1e-6);
  assert.ok(Math.abs(cur.texts[0].x - 0.35) < 1e-6);
  assert.ok(Math.abs(cur.texts[0].y - 0.65) < 1e-6);
  assert.ok(Math.abs(cur.stickers[0].x - 0.6) < 1e-6);
  assert.ok(Math.abs(cur.stickers[0].y - 0.25) < 1e-6);
});

test('saveChatWallpaper evicts older room wallpapers when localStorage hits quota', () => {
  const store = new Map([
    ['komanavi_chat_wallpaper_v1_u1_roomA', 'data:image/webp;base64,OLD_A'],
    ['unrelated_key', 'keep_me'],
  ]);
  const quotaStorage = {
    get length() {
      return store.size;
    },
    key(i) {
      return Array.from(store.keys())[i] ?? null;
    },
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    removeItem(k) {
      store.delete(k);
    },
    setItem(k, v) {
      // Simulate quota full while old roomA wallpaper still occupies space
      if (store.has('komanavi_chat_wallpaper_v1_u1_roomA')) {
        throw new Error('QuotaExceededError');
      }
      store.set(k, v);
    },
  };

  const wallpaperMod = loadTsModule(
    'src/lib/chatWallpaper.ts',
    {
      '@/lib/media/mediaProcessing': { prepareEditedImageDataUrl: async () => '' },
    },
    { window: { localStorage: quotaStorage } }
  );

  const ok = wallpaperMod.saveChatWallpaper('u1', 'roomB', 'data:image/webp;base64,NEW_B');
  assert.equal(ok, true);
  assert.equal(store.has('komanavi_chat_wallpaper_v1_u1_roomA'), false);
  assert.equal(store.get('komanavi_chat_wallpaper_v1_u1_roomB'), 'data:image/webp;base64,NEW_B');
  assert.equal(store.get('unrelated_key'), 'keep_me');
});

test('prepareEditedImageDataUrl fast-paths pre-encoded WebP/JPEG within maxDirectBytes without re-encoding', async () => {
  let processorCalls = 0;
  const mediaProc = loadTsModule('src/lib/media/mediaProcessing.ts', {
    '@/lib/media/imageProcessor': {
      processImageForUpload: async () => {
        processorCalls += 1;
        return { blob: new Blob([new Uint8Array([9, 9])], { type: 'image/webp' }) };
      },
    },
  });

  const smallWebp = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
  const dataUrl = await mediaProc.prepareEditedImageDataUrl(smallWebp, {
    purpose: 'avatar',
    maxDirectBytes: 122_880,
  });
  assert.ok(dataUrl.startsWith('data:image/webp;base64,'));
  assert.equal(processorCalls, 0);

  // Larger PNG exceeds fast-path MIME/size and delegates to processImageForUpload
  const pngBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
  const processedUrl = await mediaProc.prepareEditedImageDataUrl(pngBlob, {
    purpose: 'avatar',
    maxDirectBytes: 122_880,
  });
  assert.ok(processedUrl.startsWith('data:image/webp;base64,'));
  assert.equal(processorCalls, 1);
});

test('uploadImageHybrid fails fast on worker 401/500 without retrying presign and short-circuits repeat 401 tokens', async () => {
  const requestedUrls = [];
  const sampleProcessed = {
    purpose: 'board',
    mode: 'standard',
    blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' }),
    thumbBlob: new Blob([new Uint8Array([1, 2])], { type: 'image/webp' }),
    contentType: 'image/webp',
    thumbContentType: 'image/webp',
    ext: 'webp',
    width: 800,
    height: 600,
    thumbWidth: 320,
    thumbHeight: 240,
    bytes: 4,
    thumbBytes: 2,
    sha256: 'a'.repeat(64),
    usedWorker: false,
    fellBackToJpeg: false,
  };

  let mockStatus = 401;
  let mockToken = 'dev-jwt-token-1';

  const coreMod = loadTsModule(
    'src/lib/media/mediaUploadCore.ts',
    {
      '@/lib/guestSession': { getOrCreateGuestDeviceId: () => 'guest-1' },
      '@/lib/supabase': {
        isSupabaseConfigured: true,
        supabase: {
          auth: {
            getSession: async () => ({
              data: { session: { access_token: mockToken, user: { id: 'u1' } } },
            }),
          },
          functions: {
            invoke: async () => ({ data: { ok: true, is_nsfw: false }, error: null }),
          },
        },
      },
      '@/lib/media/imageProcessor': {
        processImageForUpload: async () => sampleProcessed,
        uploadWithExponentialBackoff: async (op) => op(0),
      },
    },
    {
      env: {
        NEXT_PUBLIC_MEDIA_API_BASE_URL: 'https://worker.example.test',
        NEXT_PUBLIC_R2_PUBLIC_MEDIA_URL: 'https://cdn.example.test',
      },
      fetch: async (url) => {
        requestedUrls.push(String(url));
        return {
          status: mockStatus,
          ok: mockStatus >= 200 && mockStatus < 300,
          json: async () => ({ ok: false, error: `HTTP_${mockStatus}` }),
        };
      },
    }
  );

  // 1st upload with 401: hits /media/upload once, NEVER falls through to /media/presign
  const res401a = await coreMod.uploadImageHybrid({
    file: sampleProcessed.blob,
    purpose: 'board',
    preprocessed: sampleProcessed,
  });
  assert.equal(res401a.ok, false);
  assert.equal(res401a.via, 'fallback-needed');
  assert.deepEqual(requestedUrls, ['https://worker.example.test/media/upload']);

  // 2nd upload with same rejected token: short-circuits immediately with 0 network calls
  const res401b = await coreMod.uploadImageHybrid({
    file: sampleProcessed.blob,
    purpose: 'board',
    preprocessed: sampleProcessed,
  });
  assert.equal(res401b.ok, false);
  assert.equal(res401b.error, 'MEDIA_WORKER_AUTH_MISMATCH');
  assert.equal(requestedUrls.length, 1);

  // New token with 500 server error: hits /media/upload once and fails fast (never enters presign retry loop)
  mockToken = 'prod-jwt-token-2';
  mockStatus = 500;
  const res500 = await coreMod.uploadImageHybrid({
    file: sampleProcessed.blob,
    purpose: 'board',
    preprocessed: sampleProcessed,
  });
  assert.equal(res500.ok, false);
  assert.equal(res500.via, 'fallback-needed');
  assert.deepEqual(requestedUrls, [
    'https://worker.example.test/media/upload',
    'https://worker.example.test/media/upload',
  ]);
});
