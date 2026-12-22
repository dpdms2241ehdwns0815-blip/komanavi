import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  UNIVERSAL_IMAGE_ACCEPT,
  computeCropAndOutputMetrics,
  detectImageMimeFromBytes,
  formatImageByteSize,
  isSupportedImageLikeFile,
  verifyAndResolveImageBlob,
} from '../imageFileSupport.ts';
import { isSupportedImageLikeFile as isSupportedBoardImage, validateBoardImageFiles } from '../../boardMedia.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../../..');

test('Universal image detection supports all raster formats even with empty or octet-stream MIME', async () => {
  const acceptedSamples = [
    { name: 'photo.JPG', type: '' },
    { name: 'iphone.HEIC', type: 'application/octet-stream' },
    { name: 'live.heif', type: '' },
    { name: 'canon.HIF', type: 'binary/octet-stream' },
    { name: 'modern.avif', type: 'application/octet-stream' },
    { name: 'web.webp', type: '' },
    { name: 'meme.gif', type: '' },
    { name: 'scan.bmp', type: '' },
    { name: 'legacy.jfif', type: '' },
    { name: 'favicon.ico', type: '' },
    { name: 'print.tiff', type: 'application/octet-stream' },
    { name: 'screenshot.png', type: 'image/png' },
  ];

  for (const sample of acceptedSamples) {
    assert.equal(
      isSupportedImageLikeFile(sample),
      true,
      `Expected ${sample.name} (${sample.type}) to be accepted`
    );
    assert.equal(
      isSupportedBoardImage(sample),
      true,
      `Expected board media to accept ${sample.name} (${sample.type})`
    );
  }

  // Videos and SVGs remain strictly blocked
  assert.equal(isSupportedImageLikeFile({ name: 'clip.mp4', type: 'video/mp4' }), false);
  assert.equal(isSupportedImageLikeFile({ name: 'icon.svg', type: 'image/svg+xml' }), false);
  assert.equal(isSupportedImageLikeFile({ name: 'icon.svg', type: 'application/octet-stream' }), false);

  const boardRes = validateBoardImageFiles(
    [
      { name: 'shot.HEIC', type: 'application/octet-stream', size: 1024 },
      { name: 'note.jfif', type: '', size: 1024 },
    ],
    0
  );
  assert.equal(boardRes.accepted.length, 2);
  assert.equal(boardRes.errorMessage, null);

  // Magic-byte sniffing fallback when filename lacks extension and MIME is empty
  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  assert.equal(detectImageMimeFromBytes(pngHeader), 'image/png');
  const jpgHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
  assert.equal(detectImageMimeFromBytes(jpgHeader), 'image/jpeg');

  const sniffedBlob = new Blob([pngHeader], { type: '' });
  const verified = await verifyAndResolveImageBlob(sniffedBlob, 'content_uri_12345');
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.mime, 'image/png');
  }
});

test('computeCropAndOutputMetrics handles aspect ratios, rotation, zoom, pan, and maxSide scaling', () => {
  // 4000x2000 cropped to 1:1 with maxSide 800
  const sq = computeCropAndOutputMetrics({
    srcWidth: 4000,
    srcHeight: 2000,
    transform: {
      aspect: '1:1',
      maxSide: 800,
      quality: 0.84,
      zoom: 1,
      panX: 0,
      panY: 0,
      rotationDeg: 0,
    },
  });
  assert.equal(sq.cropWidth, 2000);
  assert.equal(sq.cropHeight, 2000);
  assert.equal(sq.cropX, 1000);
  assert.equal(sq.cropY, 0);
  assert.equal(sq.outWidth, 800);
  assert.equal(sq.outHeight, 800);

  // 90-deg rotation swaps dimensions and zoom=2 halves crop size
  const rotZoom = computeCropAndOutputMetrics({
    srcWidth: 4000,
    srcHeight: 2000,
    transform: {
      aspect: 'original',
      maxSide: 1280,
      quality: 0.84,
      zoom: 2,
      panX: 1,
      panY: -1,
      rotationDeg: 90,
    },
  });
  assert.equal(rotZoom.rotatedWidth, 2000);
  assert.equal(rotZoom.rotatedHeight, 4000);
  assert.equal(rotZoom.cropWidth, 1000);
  assert.equal(rotZoom.cropHeight, 2000);
  assert.equal(rotZoom.cropX, 0);
  assert.equal(rotZoom.cropY, 2000);
  assert.equal(rotZoom.outWidth, 640);
  assert.equal(rotZoom.outHeight, 1280);

  assert.equal(formatImageByteSize(512 * 1024), '512 KB');
  assert.ok(UNIVERSAL_IMAGE_ACCEPT.includes('.heic') && UNIVERSAL_IMAGE_ACCEPT.includes('.avif'));
});

test('Group management cover upload and app-wide preview modal wiring regressions stay fixed', () => {
  const groupsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const groupHandlersSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/campusGroupActionHandlers.ts'), 'utf8');
  const groupDetailSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupDetailModal.tsx'), 'utf8');
  const groupSrcCombined = `${groupsSrc}\n${groupHandlersSrc}\n${groupDetailSrc}`;
  const clubModalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/ClubManagerModal.tsx'), 'utf8');
  const groupSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/campusGroupService.ts'), 'utf8');
  const previewModalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ImageUploadPreviewModal.tsx'), 'utf8');

  // Critical bug fix: remote cover updates must use UUID check instead of active-room-only currentRemoteRoomId
  assert.ok(groupSrcCombined.includes("isRemoteGroupUuid(room.id)"));
  assert.equal(/handleUpdateRoomCover[\s\S]*currentRemoteRoomId === room\.id/.test(groupSrcCombined), false);
  assert.ok(groupSrcCombined.includes('ImageUploadPreviewModal'));
  assert.ok(clubModalSrc.includes('UNIVERSAL_IMAGE_ACCEPT'));
  assert.equal(clubModalSrc.includes('onUpdateCoverFile(null)'), false, 'Group cover image is mandatory and must not expose delete');
  assert.ok(clubModalSrc.includes('必須'));
  assert.ok(groupHandlersSrc.includes('グループの代表画像は必須です。'));
  assert.ok(groupsSrc.includes('useState<string | null>(null)'));
  assert.ok(clubModalSrc.includes('coverError'));

  // Group cover service validates via verifyAndResolveImageBlob (not rigid file.type check)
  assert.ok(groupSvcSrc.includes('verifyAndResolveImageBlob'));
  assert.equal(groupSvcSrc.includes("if (!file.type || !file.type.startsWith('image/'))"), false);

  // Preview modal respects styling hygiene (zero forbidden blur / legacy transition utility / var(--kn-*)/NN)
  assert.equal(previewModalSrc.includes('transition-' + 'all'), false);
  assert.equal(previewModalSrc.includes('backdrop-' + 'blur'), false);
  assert.equal(/var\(--kn-[^)]+\)\//.test(previewModalSrc), false);
});

test('Image apply pipeline avoids enqueueImageTask deadlock, bounds timeouts, and prevents stale coverImageUrlOverride', async () => {
  const boardComposerSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/home/useHomeBoardComposer.ts'),
    'utf8'
  );
  const processorSrc = fs.readFileSync(
    path.join(repoRoot, 'src/lib/media/imageProcessor.ts'),
    'utf8'
  );
  const uploadCoreSrc = fs.readFileSync(
    path.join(repoRoot, 'src/lib/media/mediaUploadCore.ts'),
    'utf8'
  );
  const campusGroupsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/lib/campusGroups.ts'),
    'utf8'
  );
  const creationHandlersSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/campusGroupCreationHandlers.ts'),
    'utf8'
  );

  // 1. Board image upload must NOT wrap uploadImageHybrid in enqueueImageTask (causes nested deadlock)
  assert.equal(boardComposerSrc.includes('enqueueImageTask('), false);

  // 2. Worker encoder attaches error listeners and fast-paths canvas-normalized blobs
  assert.ok(processorSrc.includes("worker.addEventListener('error', onErr)"));
  assert.ok(processorSrc.includes('markCanvasNormalizedBlob'));

  // 3. Network upload & moderation calls have bounded timeouts
  assert.ok(uploadCoreSrc.includes('xhr.timeout = MEDIA_UPLOAD_TIMEOUT_MS'));
  assert.ok(uploadCoreSrc.includes('MODERATION_TIMEOUT_MS'));

  // 4. Stale GROUP_DEFAULT_COVER override never hides updated remote cover_image_url
  assert.ok(creationHandlersSrc.includes('newCoverImageUrl !== GROUP_DEFAULT_COVER'));
  assert.ok(campusGroupsSrc.includes('hasAuthoritativeRemoteCover'));
});
