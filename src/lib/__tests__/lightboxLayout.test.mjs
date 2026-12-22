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

test('PhotoLightbox toggles chrome on tap in all modes, supports swipe carousel animation, and profile view omits マイフォト chips', () => {
  const lightboxSrc = readRepoFile('src/components/PhotoLightbox.tsx');
  const zoomSrc = readRepoFile('src/hooks/usePhotoZoom.ts');
  const feedProfileSrc = readRepoFile('src/components/koma/InstagramFeedSearchOverlay.tsx');
  const profileEditSrc = readRepoFile('src/components/koma/KomaTomoProfileOverlay.tsx');
  const profileEditorSrc = readRepoFile('src/components/koma/useKomaTomoProfileEditor.ts');

  assert.equal(
    lightboxSrc.includes("if (chromeMode !== 'floating') return;"),
    false,
    'PhotoLightbox tap-to-toggle info must work in bar mode as well as floating mode'
  );
  assert.ok(
    lightboxSrc.includes('setChromeVisible((v) => !v)') &&
      lightboxSrc.includes('kn-photo-viewer-header absolute inset-x-0 top-0') &&
      lightboxSrc.includes('kn-photo-viewer-footer absolute inset-x-0 bottom-0'),
    'PhotoLightbox bar mode must float header/footer overlays that smoothly hide on tap'
  );
  assert.ok(
    lightboxSrc.includes('translate3d(calc(-100% - 16px), 0, 0)') &&
      lightboxSrc.includes('translate3d(calc(100% + 16px), 0, 0)') &&
      zoomSrc.includes('velocityX > 0.32'),
    'PhotoLightbox and usePhotoZoom must support smooth 3-slot swipe transitions with flick velocity'
  );
  assert.equal(
    feedProfileSrc.includes('photoCaptions'),
    false,
    'Profile card must not render マイフォト camera caption chips'
  );
  assert.equal(
    profileEditorSrc.includes("caption: 'マイフォト'"),
    false,
    'Uploading a profile photo must not auto-populate dummy マイフォト captions'
  );
  assert.ok(
    profileEditSrc.includes('min-h-[26px] px-2.5 py-1 rounded-full bg-[var(--kn-brand)]') &&
      profileEditSrc.includes('代表にする'),
    'Profile photo editor must render properly sized 代表 / 代表にする pills'
  );
});
