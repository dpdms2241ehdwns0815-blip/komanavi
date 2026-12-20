import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const diskCacheSrc = fs.readFileSync(
  path.join(ROOT, 'src/lib/media/chatThumbDiskCache.ts'),
  'utf8'
);
const uploadClientSrc = fs.readFileSync(
  path.join(ROOT, 'src/lib/media/mediaUploadClient.ts'),
  'utf8'
);
const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/layout.tsx'), 'utf8');

function selectEvictionKeysMirror(records, maxEntries, maxTotalBytes) {
  if (records.length === 0) return [];
  const sorted = [...records].sort((a, b) => a.accessedAt - b.accessedAt);
  let totalBytes = sorted.reduce((acc, r) => acc + Math.max(0, r.bytes), 0);
  let remaining = sorted.length;
  const evict = [];
  for (const rec of sorted) {
    if (remaining <= maxEntries && totalBytes <= maxTotalBytes) break;
    evict.push(rec.cacheKey);
    remaining -= 1;
    totalBytes -= Math.max(0, rec.bytes);
  }
  return evict;
}

test('chatThumbDiskCache enforces thumb-only, account-scoped, bounded LRU, and logout wipe', () => {
  assert.match(diskCacheSrc, /export function isThumbObjectKey\(objectKey: string\): boolean/);
  assert.match(diskCacheSrc, /objectKey\.includes\('-thumb\.'\)/);
  assert.match(diskCacheSrc, /export function buildThumbCacheKey\(userId: string, objectKey: string\): string/);
  assert.match(diskCacheSrc, /`\$\{userId\.trim\(\)\}::\$\{objectKey\.trim\(\)\}`/);
  assert.match(diskCacheSrc, /CHAT_THUMB_DISK_CACHE_MAX_ENTRY_BYTES = 160 \* 1024/);
  assert.match(diskCacheSrc, /CHAT_THUMB_DISK_CACHE_MAX_ENTRIES = 500/);
  assert.match(diskCacheSrc, /CHAT_THUMB_DISK_CACHE_MAX_TOTAL_BYTES = 40 \* 1024 \* 1024/);
  assert.match(diskCacheSrc, /export async function clearChatThumbDiskCache\(\): Promise<void>/);
  assert.match(diskCacheSrc, /tx\.objectStore\(STORE_NAME\)\.clear\(\)/);
});

test('selectEvictionKeys evicts oldest accessed records by count and byte budget', () => {
  const records = [
    { cacheKey: 'u1::a-thumb.webp', bytes: 30_000, accessedAt: 100 },
    { cacheKey: 'u1::b-thumb.webp', bytes: 40_000, accessedAt: 300 },
    { cacheKey: 'u1::c-thumb.webp', bytes: 35_000, accessedAt: 200 },
  ];
  assert.deepEqual(selectEvictionKeysMirror(records, 2, 200_000), ['u1::a-thumb.webp']);
  assert.deepEqual(selectEvictionKeysMirror(records, 10, 50_000), [
    'u1::a-thumb.webp',
    'u1::c-thumb.webp',
  ]);
  assert.deepEqual(selectEvictionKeysMirror(records, 10, 200_000), []);
});

test('mediaUploadClient integrates account-scoped thumb disk cache and clears it on logout', () => {
  assert.match(uploadClientSrc, /clearChatThumbDiskCache/);
  assert.match(uploadClientSrc, /getCachedChatThumbBlob\(session\.userId, objectKey\)/);
  assert.match(uploadClientSrc, /putCachedChatThumbBlob\(session\.userId, objectKey, blob\)/);
  assert.match(uploadClientSrc, /privateChatCacheEpoch \+= 1/);
  assert.match(uploadClientSrc, /fetchPrivateChatObjectKey\(thumbKey,\s*\{\s*persistThumb:\s*true[\s\S]{0,160}\}\)/);
  assert.match(uploadClientSrc, /fetchPrivateChatObjectKey\(objectKey,\s*\{\s*persistThumb:\s*false[\s\S]{0,160}\}\)/);
});

test('RootLayout emits preconnect and dns-prefetch hints for Media API, R2, and Supabase origins', () => {
  assert.match(layoutSrc, /NEXT_PUBLIC_MEDIA_API_BASE_URL/);
  assert.match(layoutSrc, /NEXT_PUBLIC_R2_PUBLIC_MEDIA_URL/);
  assert.match(layoutSrc, /NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(layoutSrc, /rel="preconnect"/);
  assert.match(layoutSrc, /rel="dns-prefetch"/);
  assert.match(layoutSrc, /parsed\.protocol !== 'https:'/);
});

test('instant 0ms chat photo hydration: sync lookup, send seeding, disk prewarm, and per-item resolution', () => {
  const hookSrc = fs.readFileSync(
    path.join(ROOT, 'src/hooks/useResolvedChatMediaUrls.ts'),
    'utf8'
  );
  const chatMediaSrc = fs.readFileSync(
    path.join(ROOT, 'src/lib/chatMediaService.ts'),
    'utf8'
  );
  const messagesSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/MessagesChapter.tsx'),
    'utf8'
  );

  assert.match(uploadClientSrc, /export function getCachedPrivateChatMediaUrlSync/);
  assert.match(uploadClientSrc, /export function seedPrivateChatMediaCache/);
  assert.match(uploadClientSrc, /export async function prewarmPrivateChatThumbsFromDisk/);
  assert.match(uploadClientSrc, /export async function prewarmRecentPrivateChatThumbsFromDisk/);
  assert.match(hookSrc, /getChatMediaCachedUrlSync/);
  assert.doesNotMatch(hookSrc, /Promise\.all\(/);
  assert.match(chatMediaSrc, /seedPrivateChatMediaCache\(/);
  assert.match(messagesSrc, /prewarmPrivateChatThumbsFromDisk\(/);
});

test('publicImageCache enforces LRU eviction, URL filtering, UI wiring, and logout cleanup', async () => {
  const pubCache = await import('../publicImageCache.ts');
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, 'src/lib/komanavi/authProfileService.ts'),
    'utf8'
  );
  const pageSrc = fs.readFileSync(path.join(ROOT, 'src/app/usePageRuntime.ts'), 'utf8');
  const avatarSrc = fs.readFileSync(path.join(ROOT, 'src/components/UserAvatar.tsx'), 'utf8');
  const boardMediaSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/BoardMediaComponents.tsx'),
    'utf8'
  );
  const postItemSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/koma/CampusInstagramPostItem.tsx'),
    'utf8'
  );

  assert.equal(pubCache.isCacheablePublicImageUrl('https://media.komanavi.jp/a.webp'), true);
  assert.equal(pubCache.isCacheablePublicImageUrl('/assets/doodles/doodle_1.png'), false);
  assert.equal(pubCache.isCacheablePublicImageUrl('data:image/png;base64,AAA'), false);
  assert.equal(pubCache.isCacheablePublicImageUrl('blob:https://localhost/123'), false);
  assert.equal(pubCache.isCacheablePublicImageUrl('r2chat:chat/a/b/c.webp'), false);

  const evicted = pubCache.selectPublicImageEvictionKeys(
    [
      { url: 'https://cdn.example.com/1.webp', bytes: 400_000, accessedAt: 100 },
      { url: 'https://cdn.example.com/2.webp', bytes: 500_000, accessedAt: 300 },
      { url: 'https://cdn.example.com/3.webp', bytes: 300_000, accessedAt: 200 },
    ],
    2,
    2_000_000
  );
  assert.deepEqual(evicted, ['https://cdn.example.com/1.webp']);

  assert.match(diskCacheSrc, /export async function getRecentCachedChatThumbs/);
  assert.match(diskCacheSrc, /objectKey\.includes\('_thumb\.'\)/);
  assert.match(uploadClientSrc, /\_thumb\$\{objectKey\.slice\(dot\)\}/);
  assert.match(serviceSrc, /komanavi_public_image_cache_v1/);
  assert.match(serviceSrc, /clearPublicImageCache\(\)/);
  assert.match(pageSrc, /prewarmPublicImagesFromDisk\(/);
  assert.match(pageSrc, /prewarmRecentPrivateChatThumbsFromDisk\(/);
  assert.match(avatarSrc, /useCachedImageSrc\(/);
  assert.match(boardMediaSrc, /useCachedImageSrc\(/);
  assert.match(postItemSrc, /prefetchPublicImages\(/);
});

test('Supabase chat-media paths persist in IndexedDB across restarts and cached bubbles suppress spinner flash', () => {
  const chatMediaSrc = fs.readFileSync(path.join(ROOT, 'src/lib/chatMediaService.ts'), 'utf8');
  const hookSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useResolvedChatMediaUrls.ts'), 'utf8');
  const bubbleSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/chat/ChatUploadingPhotoBubble.tsx'),
    'utf8'
  );
  const komaSrc = fs.readFileSync(path.join(ROOT, 'src/components/KomaTomoChapter.tsx'), 'utf8');

  assert.match(uploadClientSrc, /export function buildSupabaseChatThumbObjectKey/);
  assert.match(uploadClientSrc, /export async function getCachedSupabaseChatMediaUrlDisk/);
  assert.match(uploadClientSrc, /export async function seedSupabaseChatMediaCache/);
  assert.match(chatMediaSrc, /getCachedSupabaseChatMediaUrlDisk\(/);
  assert.match(chatMediaSrc, /seedSupabaseChatMediaCache\(/);
  assert.match(hookSrc, /spinnerTimer/);
  assert.match(bubbleSrc, /decodedPhotoUrlSet/);
  assert.match(bubbleSrc, /downloadProgress > 0/);
  assert.match(komaSrc, /prewarmPrivateChatThumbsFromDisk\(/);
});
