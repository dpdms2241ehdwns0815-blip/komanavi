import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hasHeicMagicBytes, isHeicBlobOrFile } from '../media/heicConverter.ts';
import { detectImageMime } from '../../../workers/media-api/src/uploadValidation.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

function makeFtypBox(majorBrand, compatibleBrands = []) {
  const bytes = new Uint8Array(Math.max(16, 16 + compatibleBrands.length * 4));
  // Size = 24 (big endian)
  bytes[3] = bytes.length;
  bytes.set([0x66, 0x74, 0x79, 0x70], 4); // 'ftyp'
  for (let i = 0; i < 4; i += 1) {
    bytes[8 + i] = majorBrand.charCodeAt(i);
  }
  compatibleBrands.forEach((brand, idx) => {
    const offset = 16 + idx * 4;
    for (let i = 0; i < 4; i += 1) {
      bytes[offset + i] = brand.charCodeAt(i);
    }
  });
  return bytes;
}

test('HEIC detection handles heic/mif1/msf1/heif containers cleanly', async () => {
  const heicBytes = makeFtypBox('heic');
  const mif1HeicBytes = makeFtypBox('mif1', ['heic']);
  const msf1HeifBytes = makeFtypBox('msf1', ['heif']);
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);

  assert.equal(hasHeicMagicBytes(heicBytes), true);
  assert.equal(hasHeicMagicBytes(mif1HeicBytes), true);
  assert.equal(hasHeicMagicBytes(msf1HeifBytes), true);
  assert.equal(hasHeicMagicBytes(jpegBytes), false);

  assert.equal(detectImageMime(heicBytes), 'image/heic');
  assert.equal(detectImageMime(mif1HeicBytes), 'image/heic');
  assert.equal(detectImageMime(msf1HeifBytes), 'image/heic');

  assert.equal(await isHeicBlobOrFile(new Blob([jpegBytes], { type: 'image/heic' })), true);
  assert.equal(await isHeicBlobOrFile(new Blob([jpegBytes], { type: '' }), 'IMG_0012.HEIC'), true);
  assert.equal(await isHeicBlobOrFile(new Blob([mif1HeicBytes], { type: 'application/octet-stream' }), 'photo.bin'), true);
  assert.equal(await isHeicBlobOrFile(new Blob([jpegBytes], { type: 'image/jpeg' }), 'photo.jpg'), false);
});

test('imageProcessor preserves worker across per-file decode failures and supports HEIC fallback', () => {
  const processorSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/media/imageProcessor.ts'), 'utf8');
  assert.match(processorSrc, /normalizeImageBlobForBrowser/);

  // Only timeout should call disableWorker inside encodeWithWorker, not single !ev.data.ok
  const onMsgMatch = processorSrc.match(/const onMsg = [\s\S]*?return;\s*\}/);
  assert.ok(onMsgMatch, 'encodeWithWorker onMsg handler must exist');
  assert.equal(onMsgMatch[0].includes('disableWorker()'), false);
});

test('Android DeviceGalleryPlugin transcodes HEIC/HEIF photos natively via ImageDecoder', () => {
  const pluginSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/DeviceGalleryPlugin.java'),
    'utf8'
  );
  assert.ok(pluginSrc.includes('ImageDecoder.createSource'));
  assert.ok(pluginSrc.includes('lowerMime.contains("heic")'));
  assert.ok(pluginSrc.includes('Bitmap.CompressFormat.JPEG'));
});

test('useProgressiveList caches heights by item key instead of resetting on items.length changes', () => {
  const hookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useProgressiveList.ts'), 'utf8');
  assert.ok(hookSrc.includes('measuredHeightsByKeyRef'));
  assert.ok(hookSrc.includes('getItemKey'));
  assert.equal(hookSrc.includes('new Array(items.length).fill(0)'), false);
});

test('Chat scroll, camera capture, and anti-flicker contracts hold across DM and OpenChat', () => {
  const richChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const threadWindowSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useRichChatThreadWindow.ts'), 'utf8');
  const composerHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatDraftComposer.ts'), 'utf8');
  const openChatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const openChatTimelineSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/useCampusGroupOpenChatTimeline.ts'),
    'utf8'
  );
  const openChatViewStateSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/useCampusGroupOpenChatViewState.ts'),
    'utf8'
  );
  const attachSheetSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/TelegramAttachSheetModal.tsx'), 'utf8');
  const tutorSheetSrc = fs.readFileSync(path.join(repoRoot, 'src/components/TutorAttachmentSheet.tsx'), 'utf8');
  const previewHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useGalleryPreview.ts'), 'utf8');
  const uploadBubbleSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatUploadingPhotoBubble.tsx'), 'utf8');

  // Camera + HEIC unification + Android Camera2 contention & sync gesture guards + direct camera send + failure recovery
  assert.ok(richChatSrc.includes('useChatDraftComposer'));
  assert.ok(composerHookSrc.includes('triggerGalleryCameraCapture'));
  assert.ok(composerHookSrc.includes('prepareStagedChatPhoto'));
  assert.ok(composerHookSrc.includes('pauseCameraPreview'));
  assert.ok(composerHookSrc.includes('sendTgPhotoBatch'));
  assert.ok(composerHookSrc.includes('notifyChatToast'));
  assert.ok(composerHookSrc.includes('setTgStagedPhotos(failedItems)'));
  assert.ok(attachSheetSrc.includes('triggerGalleryCameraCapture'));
  assert.ok(attachSheetSrc.includes('prepareStagedChatPhoto'));
  assert.ok(attachSheetSrc.includes('pauseCameraPreview'));
  assert.ok(attachSheetSrc.includes('sendPhotoBatch'));
  assert.ok(tutorSheetSrc.includes('triggerGalleryCameraCapture'));
  assert.ok(tutorSheetSrc.includes('pauseCameraPreview'));
  assert.ok(previewHookSrc.includes('nativeGallerySettled'));
  assert.ok(previewHookSrc.includes('Camera.checkPermissions'));
  assert.ok(previewHookSrc.includes('openPreferredCameraStream'));
  assert.equal(/ref=\{tgNativeCamInputRef\}[^>]*CHAT_VISUAL_MEDIA_ACCEPT/.test(richChatSrc), false);
  assert.equal(/ref=\{nativeCamInputRef\}[^>]*CHAT_VISUAL_MEDIA_ACCEPT/.test(tutorSheetSrc), false);
  const messagesSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'), 'utf8');
  assert.ok(messagesSrc.includes('onToast={props.onToast}'));

  // Keyboard resize scroll must NEVER hijack when user scrolled up
  assert.ok(
    richChatSrc.includes('if (userScrolledUpRef.current || !isNearBottomRef.current) return;') ||
      (threadWindowSrc.includes('shouldRepinChatToBottom') && threadWindowSrc.includes('userScrolledUp: userScrolledUpRef.current'))
  );
  assert.ok(openChatViewStateSrc.includes('useCampusGroupOpenChatTimeline'));
  assert.ok(
    openChatTimelineSrc.includes('if (openChatUserScrolledUpRef.current || !isOpenChatNearBottomRef.current) return;') ||
      (openChatTimelineSrc.includes('shouldRepinChatToBottom') && openChatTimelineSrc.includes('userScrolledUp: openChatUserScrolledUpRef.current'))
  );

  // Smooth scroll-to-bottom guard + key-based virtualization
  assert.ok(richChatSrc.includes('programmaticScrollBottomUntilRef'));
  assert.ok(openChatSrc.includes('openChatProgrammaticScrollUntilRef'));
  assert.ok(richChatSrc.includes('useRichChatThreadWindow') && threadWindowSrc.includes('getItemKey: (m) => m.id'));

  // Zero flicker classes on chat media bubbles/tiles and zero Tailwind var(--kn-*)/NN syntax
  assert.equal(richChatSrc.includes('kn-media-reveal'), false);
  assert.equal(openChatSrc.includes('kn-media-reveal'), false);
  assert.equal(richChatSrc.includes('kn-media-shimmer'), false);
  assert.equal(openChatSrc.includes('kn-media-shimmer'), false);
  assert.equal(uploadBubbleSrc.includes('kn-bubble-enter'), false);
  assert.equal(/var\(--kn-[^)]+\)\/\d/.test(richChatSrc), false);
  assert.equal(/var\(--kn-[^)]+\)\/\d/.test(openChatSrc), false);
  assert.equal(/var\(--kn-[^)]+\)\/\d/.test(attachSheetSrc), false);
});
