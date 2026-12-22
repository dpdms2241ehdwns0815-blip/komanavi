import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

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
      if (name.startsWith('@/')) {
        return new Proxy({}, { get: () => () => ({}) });
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    process: { env: {} },
    Blob,
    FileReader: undefined,
    URL: { createObjectURL: () => 'blob:unexpected-fallback' },
    ...globals,
  });
  return mod.exports;
}

test('chatMessageEnvelope encodes and decodes r2chat paths within maxEnvelopeLength 490 without losing metadata', () => {
  const envelope = loadTsModule('src/lib/chatMessageEnvelope.ts');
  const r2Path =
    'r2chat:chat/group_11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333-0123456789abcdef.webp';

  const encoded = envelope.encodeRemoteChatBody(
    '[写真] campus_note_photo_20261214.webp',
    {
      from: 'me',
      mediaType: 'image',
      mediaUrl: r2Path,
      fileName: 'campus_note_photo_20261214.webp',
      fileSize: 84210,
      mimeType: 'image/webp',
      replyToId: 'msg-parent-001',
      replyPreview: '前回の講義ノートを確認したいです。こちらが長めの返信プレビュー文です',
    },
    { maxEnvelopeLength: 490 }
  );

  assert.ok(encoded.startsWith('__KN_CHAT_V1__:'));
  assert.ok(encoded.length <= 490, `Expected <= 490 chars, got ${encoded.length}`);

  const decoded = envelope.decodeRemoteChatBody(encoded);
  assert.equal(decoded.extra.mediaType, 'image');
  assert.equal(decoded.extra.mediaUrl, r2Path);
  assert.equal(decoded.extra.fileName, 'campus_note_photo_20261214.webp');
  assert.equal(decoded.extra.fileSize, 84210);
  assert.equal(decoded.extra.mimeType, 'image/webp');
  assert.equal(decoded.extra.replyToId, 'msg-parent-001');
});

test('uploadChatMediaFile fails closed (never returns ok:true with blob URL) when R2/Storage upload fails', async () => {
  // 1) Upload fails when Supabase is not configured / user is unauthenticated
  const unconfigured = loadTsModule('src/lib/chatMediaService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: false, supabase: null },
    '@/lib/media/mediaUploadClient': {
      R2_CHAT_KEY_PREFIX: 'r2chat:',
      resolvePrivateChatMediaUrl: async () => null,
      uploadImageHybrid: async () => ({ ok: false, via: 'fallback-needed', error: 'WORKER_DOWN' }),
    },
  });
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
  const r1 = await unconfigured.uploadChatMediaFile({
    threadId: 'group_11111111-1111-4111-8111-111111111111',
    userId: 'user-1',
    file: blob,
    fileName: 'test.png',
    mimeType: 'image/png',
  });
  assert.equal(r1.ok, false);
  assert.equal(r1.previewUrl, '');

  // 2) Upload fails when Supabase storage returns an error or throws
  const failingStorageSupabase = {
    storage: {
      from: () => ({
        upload: async () => ({ error: { message: 'STORAGE_FORBIDDEN' } }),
        createSignedUrl: async () => ({ data: { signedUrl: 'https://should.not/run' } }),
      }),
    },
  };
  const storageErr = loadTsModule('src/lib/chatMediaService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: failingStorageSupabase },
    '@/lib/media/mediaUploadClient': {
      R2_CHAT_KEY_PREFIX: 'r2chat:',
      resolvePrivateChatMediaUrl: async () => null,
      uploadImageHybrid: async () => ({ ok: false, via: 'fallback-needed' }),
    },
  });
  const r2 = await storageErr.uploadChatMediaFile({
    threadId: 'thread-1',
    userId: 'user-1',
    file: blob,
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
  });
  assert.equal(r2.ok, false);
  assert.equal(r2.previewUrl, '');
  assert.equal(r2.path, undefined);

  // 3) Upload succeeds via R2 returning r2chat:<objectKey>
  const r2Success = loadTsModule('src/lib/chatMediaService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: failingStorageSupabase },
    '@/lib/media/mediaUploadClient': {
      R2_CHAT_KEY_PREFIX: 'r2chat:',
      resolvePrivateChatMediaUrl: async () => null,
      uploadImageHybrid: async () => ({
        ok: true,
        via: 'r2-worker',
        objectKey: 'chat/group_1/user-1/img.webp',
        processed: { blob: new Blob([new Uint8Array([1, 2])], { type: 'image/webp' }), contentType: 'image/webp', ext: 'webp' },
      }),
    },
  });
  const r3Progress = [];
  const r3 = await r2Success.uploadChatMediaFile({
    threadId: 'group_1',
    userId: 'user-1',
    file: blob,
    fileName: 'photo.jpg',
    mimeType: 'image/jpeg',
    onProgress: (pct) => r3Progress.push(pct),
  });
  assert.equal(r3.ok, true);
  assert.equal(r3.path, 'r2chat:chat/group_1/user-1/img.webp');
  assert.ok(r3Progress.includes(5) && r3Progress.includes(100));

  const uploadBubbleSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatUploadingPhotoBubble.tsx'), 'utf8');
  assert.ok(uploadBubbleSrc.includes('object-contain'));
  assert.ok(uploadBubbleSrc.includes('strokeDashoffset'));
  assert.ok(uploadBubbleSrc.includes('{pct}%'));
  assert.ok(uploadBubbleSrc.includes('ChatSentPhotoThumb'));
  assert.ok(uploadBubbleSrc.includes('getChatPhotoAspectSize'));
  assert.equal(/var\(--kn-[^)]+\)\/\d/.test(uploadBubbleSrc), false);

  const envelope = loadTsModule('src/lib/chatMessageEnvelope.ts');
  const encodedWithDims = envelope.encodeRemoteChatBody('[写真] test.jpg', {
    mediaType: 'image',
    mediaUrl: 'r2chat:chat/room/u/1.webp',
    mediaWidth: 1080,
    mediaHeight: 1920,
  });
  const decodedWithDims = envelope.decodeRemoteChatBody(encodedWithDims);
  assert.equal(decodedWithDims.extra.mediaWidth, 1080);
  assert.equal(decodedWithDims.extra.mediaHeight, 1920);
});

test('Chat components store up.path (not up.previewUrl), HomeBoardChapter confirms after publish, and SQL guards are intact', () => {
  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatThreadOverlays.tsx'), 'utf8');
  const composerHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatDraftComposer.ts'), 'utf8');
  const attachSheetSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/TelegramAttachSheetModal.tsx'), 'utf8');
  const openChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const openChatRoomHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useCampusGroupRoom.ts'), 'utf8');
  const boardSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardSrc = boardSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/home/useHomeBoardComposer.ts'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardPostCreateOverlay.tsx'), 'utf8');
  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261214020000_fix_board_rls_rpc_blocks.sql'),
    'utf8'
  );

  // No chat attachment flow stores up.previewUrl into mediaUrl
  assert.equal(composerHookSrc.includes('mediaUrl: up.previewUrl'), false);
  assert.equal(attachSheetSrc.includes('mediaUrl: up.previewUrl'), false);
  assert.equal(openChatSrc.includes('up.previewUrl'), false);
  assert.ok(richChatSrc.includes('useChatDraftComposer'));
  assert.ok(composerHookSrc.includes('mediaUrl: up.path'));
  assert.ok(attachSheetSrc.includes('mediaUrl: up.path'));
  assert.ok(openChatSrc.includes('useCampusGroupRoom'));
  assert.ok(openChatRoomHookSrc.includes('mediaUrl = up.path'));

  // HomeBoardChapter confirms uploaded media strictly AFTER props.onCreatePost succeeds
  const fnStart = boardSrc.indexOf('const handlePublishComposePost = async () =>');
  const fnEnd = boardSrc.indexOf('setShowCompose(false);', fnStart);
  const publishFn = boardSrc.slice(fnStart, fnEnd);
  const createIdx = publishFn.indexOf('props.onCreatePost(');
  const abortIdx = publishFn.indexOf('if (!published)');
  const confirmIdx = publishFn.indexOf('confirmUploadedMediaAsset(');
  assert.ok(createIdx > 0 && abortIdx > createIdx && confirmIdx > abortIdx);

  // SQL migration has DROP FUNCTION IF EXISTS, trigger guard on posts, and AUTH_REQUIRED checks
  assert.ok(sql.includes('drop function if exists public.get_masked_board_posts(text, uuid, timestamptz, integer);'));
  assert.match(sql, /create trigger trg_guard_posts_author_update/i);
  assert.match(sql, /function public\.clear_my_user_blocks[\s\S]*?AUTH_REQUIRED/i);

  // Avatar compression enforces 800px / 120KB spec at capture time via shared prepareEditedImageDataUrl, account switch clears chat media caches, and staged retry UI exists
  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  const onboardingSrc = ['OnboardingView.tsx', 'OnboardingStepRenderer.tsx']
    .map((file) => fs.readFileSync(path.join(repoRoot, 'src/components', file), 'utf8'))
    .join('\n');
  const mediaProcessingSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/media/mediaProcessing.ts'), 'utf8');
  const syncSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useSupabaseSessionSync.ts'), 'utf8');
  assert.match(mediaProcessingSrc, /processImageForUpload\(file,\s*purpose,\s*'standard'\)/);
  assert.match(myPageSrc, /prepareEditedImageDataUrl\(file,\s*\{[\s\S]*?purpose:\s*'avatar'[\s\S]*?maxDirectBytes:\s*122_880/);
  assert.match(onboardingSrc, /prepareEditedImageDataUrl\(file,\s*\{[\s\S]*?purpose:\s*'avatar'[\s\S]*?maxDirectBytes:\s*122_880/);
  assert.ok(syncSrc.includes('clearPrivateChatMediaUrlCache()') && syncSrc.includes('clearRecentChatFiles()'));
  assert.ok(richChatSrc.includes('tgStagedUploadError') && attachSheetSrc.includes('stagedUploadError'));
});

test('Board bottom composer toolbar and Telegram 3-column chat gallery sheet UI contracts hold without var(--kn-*)/NN', () => {
  const boardSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardSrc = boardSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardPostCreateOverlay.tsx'), 'utf8');
  const gallerySrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/TelegramGalleryPanel.tsx'), 'utf8');
  const locationSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatLocationPicker.tsx'), 'utf8');
  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatThreadOverlays.tsx'), 'utf8');
  const attachSheetSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/TelegramAttachSheetModal.tsx'), 'utf8');

  // Board composer uses conditional inline strip + fixed bottom toolbar
  assert.ok(boardSrc.includes('aria-label="写真を選択"'));
  assert.ok(boardSrc.includes('aria-label="カメラで撮影"'));
  assert.ok(boardSrc.includes('aria-label="外部メディアリンク"'));
  assert.ok(boardSrc.includes('aria-label="画質切替"'));
  assert.ok(boardSrc.includes('aria-label="写真を追加"'));
  assert.ok(boardSrc.includes('effectiveMaxBoardImages'));
  assert.equal(boardSrc.includes('<span>写真を追加</span>'), false);

  // Telegram gallery uses shared 3-col square grid + tall portrait 1x2 camera + header アルバム + floating capsule dock + single caption bar on selection
  assert.ok(gallerySrc.includes('grid-cols-3 gap-[2px]'));
  assert.ok(gallerySrc.includes('gridAutoRows'));
  assert.ok(gallerySrc.includes('row-span-2'));
  assert.ok(gallerySrc.includes('aspect-square w-full'));
  assert.ok(gallerySrc.includes('bg-[#3182F6]'));
  assert.ok(gallerySrc.includes('キャプションを追加...'));
  assert.ok(gallerySrc.includes('export function TelegramAttachBottomDock'));
  assert.ok(gallerySrc.includes('export function TelegramAttachSheetHeader'));
  assert.equal(gallerySrc.includes('カメラ起動中'), false);
  assert.ok(locationSrc.includes('選択した位置を送信') && locationSrc.includes('tutorial-meetup-send-btn'));
  assert.ok(richChatSrc.includes('TelegramGalleryPanel') && attachSheetSrc.includes('TelegramGalleryPanel'));
  assert.ok(richChatSrc.includes('TelegramAttachBottomDock') && attachSheetSrc.includes('TelegramAttachBottomDock'));

  for (const [label, src] of [
    ['HomeBoardChapter.tsx', boardSrc],
    ['TelegramGalleryPanel.tsx', gallerySrc],
    ['ChatLocationPicker.tsx', locationSrc],
    ['RichChatThreadViewContent.tsx', richChatSrc],
    ['TelegramAttachSheetModal.tsx', attachSheetSrc],
  ]) {
    assert.equal(/var\(--kn-[^)]+\)\/\d/.test(src), false, `${label} must not use var(--kn-*)/NN modifiers`);
    assert.equal(src.includes('任意'), false, `${label} must not contain 任意 optional label`);
  }
});

test('Chat photo upload progress reaches 100% strictly after message delivery completes and swaps without disappearing', async () => {
  const mediaSvc = loadTsModule('src/lib/chatMediaService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: false, supabase: null },
    '@/lib/media/mediaUploadClient': {
      R2_CHAT_KEY_PREFIX: 'r2chat:',
      resolvePrivateChatMediaUrl: async () => null,
      uploadImageHybrid: async () => ({ ok: false, via: 'fallback-needed' }),
    },
  }, { setTimeout });

  // Upload phase never hits 100% prematurely
  assert.equal(mediaSvc.scaleChatUploadProgress(0), 0);
  assert.equal(mediaSvc.scaleChatUploadProgress(50), 44);
  assert.equal(mediaSvc.scaleChatUploadProgress(100), mediaSvc.CHAT_UPLOAD_PHASE_MAX_PCT);
  assert.ok(mediaSvc.scaleChatUploadProgress(100) < 100);

  // Success path: dispatching -> resolves true -> completed (100%) -> cleanup
  const events = [];
  let resolveSend;
  const pendingSend = new Promise((r) => {
    resolveSend = r;
  });
  const donePromise = mediaSvc.finalizeChatPhotoUploadProgress({
    sendPromise: pendingSend,
    onDispatching: () => events.push('dispatching'),
    onCompleted: () => events.push('completed_100'),
    onCleanup: () => events.push('cleanup'),
    lingerMs: 10,
  });
  assert.deepEqual(events, ['dispatching']);
  resolveSend(true);
  const okRes = await donePromise;
  assert.equal(okRes, true);
  assert.deepEqual(events, ['dispatching', 'completed_100', 'cleanup']);

  // Failure path: resolves false -> cleanup immediately without ever hitting 100%
  const failEvents = [];
  const failRes = await mediaSvc.finalizeChatPhotoUploadProgress({
    sendPromise: Promise.resolve(false),
    onDispatching: () => failEvents.push('dispatching'),
    onCompleted: () => failEvents.push('completed_100'),
    onCleanup: () => failEvents.push('cleanup'),
    lingerMs: 10,
  });
  assert.equal(failRes, false);
  assert.deepEqual(failEvents, ['dispatching', 'cleanup']);

  // UI wiring verification across DM / KomaTomo / OpenChat
  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadView.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatDraftComposer.ts'), 'utf8');
  const threadWindowSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useRichChatThreadWindow.ts'), 'utf8');
  const attachSheetSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/TelegramAttachSheetModal.tsx'), 'utf8');
  const openChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const openChatRoomViewSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupChatRoomView.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupChatMessageCanvas.tsx'), 'utf8');

  assert.ok(richChatSrc.includes('scaleChatUploadProgress') && richChatSrc.includes('finalizeChatPhotoUploadProgress'));
  assert.ok(richChatSrc.includes('useRichChatThreadWindow') && threadWindowSrc.includes('pendingUploadingMsgIds') && threadWindowSrc.includes('!pendingUploadingMsgIds.has(message.id)'));
  assert.ok(attachSheetSrc.includes('scaleChatUploadProgress') && attachSheetSrc.includes('finalizeChatPhotoUploadProgress'));
  assert.ok(openChatSrc.includes('<CampusGroupChatRoomView'));
  assert.ok(openChatRoomViewSrc.includes('pendingUploadMsgIds') && openChatRoomViewSrc.includes('!pendingUploadMsgIds.has(msg.id)'));
});

test('KakaoTalk chat parity: 6-photo bundled envelope stays <=490 chars, single album bubble, sequential room creation, and chronological order', () => {
  const envelope = loadTsModule('src/lib/chatMessageEnvelope.ts');
  const threadSort = loadTsModule('src/lib/threadSort.ts');

  const prefix = 'r2chat:chat/group_11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/';
  const sixUrls = Array.from({ length: 6 }, (_, i) => `${prefix}33333333-3333-4333-8333-33333333333${i}-0123456789abcdef.webp`);
  const encodedAlbum = envelope.encodeRemoteChatBody(
    '[写真 6枚]',
    {
      mediaType: 'image',
      mediaUrl: sixUrls[0],
      mediaUrls: sixUrls,
      mediaWidth: 1200,
      mediaHeight: 900,
      fileName: 'photo_1.webp',
      fileSize: 540000,
      mimeType: 'image/webp',
    },
    { maxEnvelopeLength: 490 }
  );
  assert.ok(encodedAlbum.startsWith('__KN_CHAT_V1__:'), 'Bundled 6-photo album must stay encoded as envelope');
  assert.ok(encodedAlbum.length <= 490, `Expected <= 490 chars for 6-photo album, got ${encodedAlbum.length}`);
  const decodedAlbum = envelope.decodeRemoteChatBody(encodedAlbum);
  assert.deepEqual([...decodedAlbum.extra.mediaUrls], sixUrls);
  assert.equal(decodedAlbum.extra.mediaUrl, sixUrls[0]);
  assert.equal(decodedAlbum.extra.mediaType, 'image');

  // Creation system notice must always precede equal-timestamp user messages
  const sameIso = '2026-12-15T00:10:00.000Z';
  const sorted = threadSort.sortMessagesChronologically([
    { id: 'u1', from: 'me', text: '最初のメッセージ', createdAtIso: sameIso },
    { id: 's1', from: 'system', sysKind: 'create', text: 'グループを作成しました。', createdAtIso: sameIso },
  ]);
  assert.equal(sorted[0].id, 's1');
  assert.equal(sorted[1].id, 'u1');

  // Verify sequential room creation (no Promise.all race), single album upload bubble, IME guard, and stable thread key
  const serviceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const dmChatSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/dmChatService.ts'), 'utf8');
  assert.ok(serviceSrc.includes("export * from '@/lib/komanavi/dmChatService'"));
  const createRoomStart = dmChatSvcSrc.indexOf('export async function createRemoteChatRoom(');
  const createRoomEnd = dmChatSvcSrc.indexOf('export async function openOrCreateFleaMarketDmRemote(', createRoomStart);
  const createRoomFn = dmChatSvcSrc.slice(createRoomStart, createRoomEnd);
  assert.equal(createRoomFn.includes('Promise.all(initialSendTasks)'), false);
  const sysSendIdx = createRoomFn.indexOf('params.initialSystemText?.trim()');
  const msgSendIdx = createRoomFn.indexOf('const hasInitialMessage');
  assert.ok(sysSendIdx > 0 && msgSendIdx > sysSendIdx);

  const uploadBubbleSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatUploadingPhotoBubble.tsx'), 'utf8');
  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadView.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatDraftComposer.ts'), 'utf8');
  const richChatComposerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/RichChatComposer.tsx'), 'utf8');
  const messagesSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'), 'utf8');
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');

  assert.ok(uploadBubbleSrc.includes('previewUrls?: string[]'));
  assert.ok(richChatComposerSrc.includes('!e.nativeEvent.isComposing'));
  assert.ok(richChatSrc.includes('onEnsureThreadId'));
  assert.ok(messagesSrc.includes('activeThread?.clientTempId || draftThread?.draftKey || currentView.id'));
  assert.equal(pageSrc.includes('さんとのトークに参加しました。'), false);
});

test('Gallery camera helper triggers synchronous file fallback on Web without live stream and releases Android Camera2 before native capture', async () => {
  const events = [];
  const webHelper = loadTsModule('src/lib/media/chatCameraHelper.ts', {
    '@capacitor/core': { Capacitor: { isNativePlatform: () => false } },
    '@capacitor/camera': {},
    '@/lib/chatMediaService': { readLocalImageDimensions: async () => ({ width: 100, height: 100 }) },
    '@/lib/media/heicConverter': { normalizeImageFileForBrowser: async (f) => f },
    '@/lib/nativePermissions': { requestRealOsPermission: async () => ({ granted: true }) },
  });

  // Web without ready stream must synchronously call nativeInput.click() inside the gesture
  webHelper.triggerGalleryCameraCapture({
    video: null,
    cameraReady: false,
    nativeInput: { click: () => events.push('sync-click') },
    onCaptured: () => events.push('captured'),
    onDeniedOrError: (msg) => events.push(`denied:${msg}`),
  });
  assert.deepEqual(events, ['sync-click']);

  // Native platform must pause/stop active preview stream BEFORE Camera.getPhoto and resume AFTER
  const nativeOrder = [];
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const nativeHelper = loadTsModule('src/lib/media/chatCameraHelper.ts', {
    '@capacitor/core': { Capacitor: { isNativePlatform: () => true } },
    '@capacitor/camera': {
      Camera: {
        getPhoto: async () => {
          nativeOrder.push('getPhoto');
          return { webPath: 'https://localhost/_capacitor_file_/cam.jpg', format: 'jpeg' };
        },
      },
      CameraResultType: { Uri: 'uri' },
      CameraSource: { Camera: 'CAMERA' },
    },
    '@/lib/chatMediaService': { readLocalImageDimensions: async () => ({ width: 800, height: 600 }) },
    '@/lib/media/heicConverter': { normalizeImageFileForBrowser: async (f) => f },
    '@/lib/nativePermissions': {
      requestRealOsPermission: async () => {
        nativeOrder.push('perm');
        return { granted: true };
      },
    },
  }, {
    File,
    fetch: async () => ({
      ok: true,
      blob: async () => new Blob([fakeJpeg], { type: 'image/jpeg' }),
    }),
  });

  const res = await nativeHelper.captureChatCameraPhoto(null, true, {
    onBeforeNativeCapture: async () => {
      nativeOrder.push('pause');
    },
    onAfterNativeCapture: () => {
      nativeOrder.push('resume');
    },
  });
  assert.equal(res.status, 'captured');
  assert.deepEqual(nativeOrder, ['perm', 'pause', 'getPhoto', 'resume']);

  // End-to-end camera upload -> Supabase chat-media fallback -> finalizeChatPhotoUploadProgress dispatch
  const insertedRows = [];
  const uploadedObjects = [];
  const storageSupabase = {
    storage: {
      from: () => ({
        upload: async (storagePath, payloadBlob, opts) => {
          uploadedObjects.push({ storagePath, size: payloadBlob.size, contentType: opts.contentType });
          return { error: null };
        },
        createSignedUrl: async (storagePath) => ({
          data: { signedUrl: `https://signed.example/${encodeURIComponent(storagePath)}` },
        }),
      }),
    },
  };
  const chatMedia = loadTsModule('src/lib/chatMediaService.ts', {
    '@/lib/supabase': { isSupabaseConfigured: true, supabase: storageSupabase },
    '@/lib/media/mediaUploadClient': {
      R2_CHAT_KEY_PREFIX: 'r2chat:',
      SUPABASE_CHAT_KEY_PREFIX: 'sbchat:',
      getCachedPrivateChatMediaUrlSync: () => null,
      getCachedSupabaseChatMediaUrlDisk: async () => null,
      resolvePrivateChatMediaUrl: async () => null,
      seedPrivateChatMediaCache: () => {},
      seedSupabaseChatMediaCache: async () => null,
      uploadImageHybrid: async () => ({ ok: false, via: 'fallback-needed' }),
    },
  });
  const roomUuid = '11111111-1111-4111-8111-111111111111';
  const userUuid = '22222222-2222-4222-8222-222222222222';
  const up = await chatMedia.uploadChatMediaFile({
    threadId: roomUuid,
    userId: userUuid,
    file: res.item.file,
    fileName: res.item.file.name,
    mimeType: res.item.file.type || 'image/jpeg',
    qualityMode: 'standard',
  });
  assert.equal(up.ok, true);
  assert.ok(up.path && up.path.startsWith(`${roomUuid}/${userUuid}/`));
  assert.equal(uploadedObjects.length, 1);

  const envelope = loadTsModule('src/lib/chatMessageEnvelope.ts');
  const encoded = envelope.encodeRemoteChatBody(`[写真] ${res.item.file.name}`, {
    from: 'me',
    mediaType: 'image',
    mediaUrl: up.path,
    fileName: res.item.file.name,
    fileSize: up.size,
    mimeType: up.mimeType,
  });
  const finalized = await chatMedia.finalizeChatPhotoUploadProgress({
    sendPromise: Promise.resolve().then(() => {
      insertedRows.push({ room_id: roomUuid, sender_id: userUuid, body: encoded });
      return true;
    }),
    onDispatching: () => {},
    onCompleted: () => {},
    onCleanup: () => {},
    lingerMs: 0,
  });
  assert.equal(finalized, true);
  assert.equal(insertedRows.length, 1);
  const decodedSent = envelope.decodeRemoteChatBody(insertedRows[0].body);
  assert.equal(decodedSent.extra.mediaType, 'image');
  assert.equal(decodedSent.extra.mediaUrl, up.path);
});
