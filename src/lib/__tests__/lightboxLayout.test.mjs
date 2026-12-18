import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

test('ZoomablePhotoStage / PhotoStageSurface stretches vertically and anchors its transform layer', () => {
  const stageSrc = readRepoFile('src/components/ZoomablePhotoStage.tsx');

  assert.match(
    stageSrc,
    /className=\{`relative flex-1 self-stretch h-full min-h-0 w-full flex flex-col items-center justify-center overflow-hidden/,
    'PhotoStageSurface root must include self-stretch, h-full, min-h-0, and flex-col'
  );

  assert.match(
    stageSrc,
    /className=\{`absolute inset-0 flex items-center justify-center \$\{contentClassName\}`\}/,
    'PhotoStageSurface inner transform wrapper must use absolute inset-0 so child images always have definite height'
  );
});

test('PhotoLightbox is the single unified viewer using PhotoStageSurface and CachedNativeImg', () => {
  const unifiedSrc = readRepoFile('src/components/PhotoLightbox.tsx');

  assert.ok(
    unifiedSrc.includes('<PhotoStageSurface'),
    'PhotoLightbox must render PhotoStageSurface as its zoom/gesture stage'
  );
  assert.ok(
    unifiedSrc.includes('<CachedNativeImg'),
    'PhotoLightbox must render CachedNativeImg for images'
  );
  assert.equal(
    unifiedSrc.includes('<CachedNextImage'),
    false,
    'PhotoLightbox must never use position-absolute Next/Image fill inside flex lightbox stages'
  );
  assert.match(
    unifiedSrc,
    /className=\{`max-w-full max-h-full w-auto h-auto object-contain pointer-events-none select-none/,
    'PhotoLightbox image must constrain both max-w-full and max-h-full with w-auto h-auto object-contain'
  );
  assert.ok(
    unifiedSrc.includes('z-[80]'),
    'PhotoLightbox must stack at z-[80] above z-50/z-[60] sheets and modals'
  );
});

test('All 5 lightbox surfaces route through the unified PhotoLightbox component', () => {
  const chatLightboxSrc = readRepoFile('src/components/chat/ChatPhotoLightbox.tsx');
  const avatarLightboxSrc = readRepoFile('src/components/koma/KomaAvatarLightbox.tsx');
  const boardMediaSrc = readRepoFile('src/components/BoardMediaComponents.tsx');
  const myPageSrc = readRepoFile('src/components/MyPageOverlay.tsx');
  const feedSrc = readRepoFile('src/components/koma/CampusInstagramFeed.tsx');
  const feedOverlaySrc = readRepoFile('src/components/koma/CampusInstagramFeedOverlays.tsx');
  const feedAndOverlaySrc = `${feedSrc}${feedOverlaySrc}`;

  for (const [name, src] of [
    ['ChatPhotoLightbox', chatLightboxSrc],
    ['KomaAvatarLightbox', avatarLightboxSrc],
    ['BoardMediaComponents', boardMediaSrc],
    ['MyPageOverlay', myPageSrc],
    ['CampusInstagramFeed', feedAndOverlaySrc],
  ]) {
    assert.ok(
      src.includes('<PhotoLightbox'),
      `${name} must delegate fullscreen viewing to <PhotoLightbox>`
    );
    assert.equal(
      src.includes('<CachedNextImage') && name !== 'CampusInstagramFeed',
      false,
      `${name} must not render <CachedNextImage fill> inside a lightbox`
    );
  }

  assert.equal(
    feedSrc.includes('Fullscreen Image Lightbox') && feedSrc.includes('<ZoomablePhotoStage'),
    false,
    'CampusInstagramFeed must not maintain a duplicate inline ZoomablePhotoStage lightbox'
  );
  assert.equal(
    myPageSrc.includes('<ZoomablePhotoStage'),
    false,
    'MyPageOverlay must not maintain a duplicate inline ZoomablePhotoStage lightbox'
  );
});
