import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

import {
  BOARD_MAX_EMBED_LINKS,
  BOARD_MAX_IMAGES,
  extractExternalMediaUrls,
  extractFirstExternalMediaUrl,
  normalizeBoardPostImages,
  parseExternalMediaEmbed,
  resolveBoardPostEmbedUrls,
  sanitizeExternalMediaUrl,
  validateBoardImageFiles,
} from '../boardMedia.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('validateBoardImageFiles enforces max 4 images and blocks video/* and non-image files', () => {
  const videoRes = validateBoardImageFiles(
    [{ name: 'lecture.mp4', type: 'video/mp4', size: 1024 }],
    0
  );
  assert.equal(videoRes.accepted.length, 0);
  assert.equal(videoRes.rejectedVideoCount, 1);
  assert.ok(videoRes.errorMessage?.includes('YouTube'));

  const movRes = validateBoardImageFiles(
    [{ name: 'clip.MOV', type: '', size: 1024 }],
    0
  );
  assert.equal(movRes.accepted.length, 0);
  assert.equal(movRes.rejectedVideoCount, 1);

  const nonImageRes = validateBoardImageFiles(
    [
      { name: 'syllabus.pdf', type: 'application/pdf', size: 1024 },
      { name: 'xss.svg', type: 'image/svg+xml', size: 512 },
    ],
    0
  );
  assert.equal(nonImageRes.accepted.length, 0);
  assert.equal(nonImageRes.rejectedNonImageCount, 2);
  assert.ok(nonImageRes.errorMessage?.includes('PDF'));

  const fiveImages = [1, 2, 3, 4, 5].map((n) => ({
    name: `note_${n}.jpg`,
    type: 'image/jpeg',
    size: 50000,
  }));
  const limitRes = validateBoardImageFiles(fiveImages, 0);
  assert.equal(limitRes.accepted.length, BOARD_MAX_IMAGES);
  assert.equal(limitRes.truncatedByLimit, true);
  assert.ok(limitRes.errorMessage?.includes('4枚'));

  const appendRes = validateBoardImageFiles(
    [
      { name: 'a.png', type: 'image/png', size: 1000 },
      { name: 'b.webp', type: 'image/webp', size: 1000 },
    ],
    3
  );
  assert.equal(appendRes.accepted.length, 1);
  assert.equal(appendRes.truncatedByLimit, true);
});

test('sanitizeExternalMediaUrl strictly allows public https:// URLs and blocks XSS / http / data URIs', () => {
  assert.equal(sanitizeExternalMediaUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalMediaUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalMediaUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeExternalMediaUrl('http://youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(sanitizeExternalMediaUrl('https://localhost:3000/test'), null);
  assert.equal(sanitizeExternalMediaUrl('https://127.0.0.1/test'), null);
  assert.equal(sanitizeExternalMediaUrl('https://192.168.1.10/admin'), null);
  assert.equal(sanitizeExternalMediaUrl('https://10.0.0.1/internal'), null);
  assert.equal(sanitizeExternalMediaUrl('https://[::1]/loopback'), null);
  assert.equal(sanitizeExternalMediaUrl('https://user:pass@example.com/secret'), null);
  assert.equal(sanitizeExternalMediaUrl('not a url'), null);
  assert.equal(
    sanitizeExternalMediaUrl('  https://youtu.be/dQw4w9WgXcQ  '),
    'https://youtu.be/dQw4w9WgXcQ'
  );
});

test('parseExternalMediaEmbed parses YouTube (standard/Shorts/youtu.be), X, Instagram, and generic https links', () => {
  const ytWatch = parseExternalMediaEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12');
  assert.equal(ytWatch?.provider, 'youtube');
  assert.equal(ytWatch?.videoId, 'dQw4w9WgXcQ');
  assert.equal(ytWatch?.isShorts, false);
  assert.equal(ytWatch?.thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.ok(ytWatch?.embedIframeUrl?.startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'));

  const ytShorts = parseExternalMediaEmbed('https://youtube.com/shorts/abcdefghijk');
  assert.equal(ytShorts?.provider, 'youtube');
  assert.equal(ytShorts?.videoId, 'abcdefghijk');
  assert.equal(ytShorts?.isShorts, true);

  const ytShortLink = parseExternalMediaEmbed('https://youtu.be/1234567890A');
  assert.equal(ytShortLink?.provider, 'youtube');
  assert.equal(ytShortLink?.videoId, '1234567890A');

  const xLink = parseExternalMediaEmbed('https://x.com/komanavi_jp/status/123456789');
  assert.equal(xLink?.provider, 'x');
  assert.equal(xLink?.host, 'x.com');

  const mobileXLink = parseExternalMediaEmbed('https://mobile.x.com/komanavi_jp/status/123456789');
  assert.equal(mobileXLink?.provider, 'x');

  const igLink = parseExternalMediaEmbed('https://www.instagram.com/p/C123456789/');
  assert.equal(igLink?.provider, 'instagram');
  assert.equal(igLink?.host, 'instagram.com');

  const igShort = parseExternalMediaEmbed('https://instagr.am/p/C123456789/');
  assert.equal(igShort?.provider, 'instagram');

  const generic = parseExternalMediaEmbed('https://ritsumei.ac.jp/campus/news/');
  assert.equal(generic?.provider, 'link');
  assert.equal(generic?.host, 'ritsumei.ac.jp');
});

test('extractExternalMediaUrls enforces completion boundaries, deduplication, media priority, and cap', () => {
  // Mid-typing URL at end of string is ignored when onlyCompleted=true
  assert.deepEqual(
    extractExternalMediaUrls('おすすめ動画 https://youtu.be/dQw', { onlyCompleted: true }),
    []
  );
  // Once followed by space, newline, or closing punctuation, URL is extracted
  assert.deepEqual(
    extractExternalMediaUrls('おすすめ動画 https://youtu.be/dQw4w9WgXcQ ', { onlyCompleted: true }),
    ['https://youtu.be/dQw4w9WgXcQ']
  );
  assert.deepEqual(
    extractExternalMediaUrls('おすすめ動画 https://youtu.be/dQw4w9WgXcQ\n次の行', { onlyCompleted: true }),
    ['https://youtu.be/dQw4w9WgXcQ']
  );
  assert.deepEqual(
    extractExternalMediaUrls('（https://youtu.be/dQw4w9WgXcQ）', { onlyCompleted: true }),
    ['https://youtu.be/dQw4w9WgXcQ']
  );

  // Paste/blur (onlyCompleted=false) extracts trailing URL without needing space
  assert.deepEqual(
    extractExternalMediaUrls('https://youtu.be/dQw4w9WgXcQ', { onlyCompleted: false }),
    ['https://youtu.be/dQw4w9WgXcQ']
  );

  // Deduplicates same YouTube videoId across formats, prioritizes supported media over generic link, caps at BOARD_MAX_EMBED_LINKS
  const multi = extractExternalMediaUrls(
    '参考 https://example.org/syllabus https://youtu.be/dQw4w9WgXcQ https://www.youtube.com/watch?v=dQw4w9WgXcQ https://x.com/koma/status/1 https://instagram.com/p/abc ',
    { onlyCompleted: true }
  );
  assert.equal(multi.length, BOARD_MAX_EMBED_LINKS);
  assert.deepEqual(multi, [
    'https://youtu.be/dQw4w9WgXcQ',
    'https://x.com/koma/status/1',
  ]);
});

test('resolveBoardPostEmbedUrls merges dedicated embedUrl and body URLs without duplicates', () => {
  const merged = resolveBoardPostEmbedUrls(
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    '動画はこちら https://youtu.be/dQw4w9WgXcQ と https://x.com/koma/status/42',
    2
  );
  assert.deepEqual(merged, [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://x.com/koma/status/42',
  ]);
});

test('extractFirstExternalMediaUrl detects https URL in Japanese post body and ignores punctuation', () => {
  const url = extractFirstExternalMediaUrl('おすすめの講義動画です（https://youtu.be/dQw4w9WgXcQ）。ぜひ見てね！');
  assert.equal(url, 'https://youtu.be/dQw4w9WgXcQ');
  assert.equal(extractFirstExternalMediaUrl('リンクなしテキスト http://insecure.example.com'), null);
});

test('normalizeBoardPostImages filters unsafe URLs and caps at 4 images', () => {
  const res = normalizeBoardPostImages([
    { url: 'javascript:alert(1)', thumbUrl: 'https://cdn.example.com/t.webp', width: 100, height: 100 },
    { assetId: 'a1', url: 'https://cdn.example.com/1.webp', thumbUrl: 'https://cdn.example.com/1_t.webp', width: 1200, height: 900, mode: 'standard' },
    { assetId: 'a2', url: 'https://cdn.example.com/2.webp', thumbUrl: 'https://cdn.example.com/2_t.webp', width: 1920, height: 1080, mode: 'hd' },
    { assetId: 'a3', url: 'https://cdn.example.com/3.webp', thumbUrl: 'https://cdn.example.com/3_t.webp', width: 1200, height: 900 },
    { assetId: 'a4', url: 'https://cdn.example.com/4.webp', thumbUrl: 'https://cdn.example.com/4_t.webp', width: 1200, height: 900 },
    { assetId: 'a5', url: 'https://cdn.example.com/5.webp', thumbUrl: 'https://cdn.example.com/5_t.webp', width: 1200, height: 900 },
  ]);
  assert.equal(res.length, 4);
  assert.equal(res[0].assetId, 'a1');
  assert.equal(res[1].mode, 'hd');
});

test('Board media lifecycle & feed thumbnail optimization contracts hold', () => {
  const homeSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(homeSrcParent, /<BoardOverlays\b/);
  const homeSrc = homeSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/home/useHomeBoardComposer.ts'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardPostCreateOverlay.tsx'), 'utf8');
  const mediaCompSrc = fs.readFileSync(path.join(repoRoot, 'src/components/BoardMediaComponents.tsx'), 'utf8');
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const boardHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useBoardAndSafetyActions.ts'), 'utf8');

  assert.ok(homeSrc.includes('deferConfirm: true'), 'compose upload must defer confirm until publish');
  assert.ok(homeSrc.includes('confirmUploadedMediaAsset'), 'publish must transition pending -> attached');
  assert.ok(homeSrc.includes('markUploadedMediaAssetDeleted'), 'cancel/remove must mark pending assets deleted');
  assert.ok(pageSrc.includes('onDeletePost: handleDeletePost,'));
  assert.ok(boardHookSrc.includes('markUploadedMediaAssetDeleted'), 'post deletion must mark attached assets deleted');

  assert.ok(mediaCompSrc.includes('img.thumbUrl'), 'feed strip must load 320px thumbUrl');
  const feedStripSection = mediaCompSrc.slice(
    mediaCompSrc.indexOf('export function BoardFeedMediaStrip'),
    mediaCompSrc.indexOf('export function BoardDetailImageGallery')
  );
  assert.equal(feedStripSection.includes('src={img.url'), false, 'BoardFeedMediaStrip must load thumbUrl first, not full img.url');
  const detailGallerySection = mediaCompSrc.slice(
    mediaCompSrc.indexOf('export function BoardDetailImageGallery'),
    mediaCompSrc.indexOf('export function BoardExternalEmbedCard')
  );
  assert.ok(detailGallerySection.includes('src={img.url || img.thumbUrl}'), 'BoardDetailImageGallery must load full img.url');
  assert.ok(boardHookSrc.includes('assetIds: orphanAssetIds'), 'offline delete_post must retain assetIds for purge marking');
  assert.ok(mediaCompSrc.includes('loading="lazy"'), 'images must lazy-load');
  assert.ok(mediaCompSrc.includes('decoding="async"'), 'images must decode async');
  assert.ok(mediaCompSrc.includes('youtube-nocookie.com/embed/') === false || mediaCompSrc.includes('iframeActive'), 'YouTube iframe must use click-to-play Facade');
  assert.ok(mediaCompSrc.includes('setIframeActive(false)'), 'Facade must reset active iframe when URL changes');
  assert.ok(homeSrc.includes('onlyCompleted:') && homeSrc.includes('onPaste'), 'HomeBoardChapter must extract completed/pasted body URLs without mid-typing flicker');
  assert.ok(homeSrc.includes('BoardExternalEmbedList'), 'HomeBoardChapter must render capped external embed list');
  assert.ok(homeSrc.includes('accept="image/*"'), 'Board compose input must restrict direct file upload to images');
});

test('Batch 3 modified files contain zero invalid Tailwind v3 CSS variable opacity modifiers', () => {
  const files = [
    'src/components/koma/KomaOnboardingWizard.tsx',
    'src/components/KomaTomoChapter.tsx',
    'src/components/koma/CampusGroupsAndOpenChat.tsx',
    'src/components/koma/CampusInstagramFeed.tsx',
    'src/components/HomeBoardChapter.tsx',
    'src/components/BoardMediaComponents.tsx',
  ];
  const badOpRe = /var\(--kn-[^)]+\)\]\/\d+/g;
  for (const rel of files) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    const matches = src.match(badOpRe) || [];
    assert.equal(matches.length, 0, `${rel} must not use Tailwind v3 opacity modifier on --kn-* vars: ${matches.join(', ')}`);
  }
});
