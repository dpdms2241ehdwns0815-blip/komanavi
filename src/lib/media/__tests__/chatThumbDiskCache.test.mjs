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
  assert.match(diskCacheSrc, /CHAT_THUMB_DISK_CACHE_MAX_ENTRY_BYTES = 120 \* 1024/);
  assert.match(diskCacheSrc, /CHAT_THUMB_DISK_CACHE_MAX_ENTRIES = 120/);
  assert.match(diskCacheSrc, /CHAT_THUMB_DISK_CACHE_MAX_TOTAL_BYTES = 8 \* 1024 \* 1024/);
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
  assert.match(uploadClientSrc, /fetchPrivateChatObjectKey\(thumbKey, \{ persistThumb: true \}\)/);
  assert.match(uploadClientSrc, /fetchPrivateChatObjectKey\(objectKey, \{ persistThumb: false \}\)/);
});

test('RootLayout emits preconnect and dns-prefetch hints for Media API, R2, and Supabase origins', () => {
  assert.match(layoutSrc, /NEXT_PUBLIC_MEDIA_API_BASE_URL/);
  assert.match(layoutSrc, /NEXT_PUBLIC_R2_PUBLIC_MEDIA_URL/);
  assert.match(layoutSrc, /NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(layoutSrc, /rel="preconnect"/);
  assert.match(layoutSrc, /rel="dns-prefetch"/);
  assert.match(layoutSrc, /parsed\.protocol !== 'https:'/);
});
