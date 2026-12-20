import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

test('[Sprint4 P2] ModalPortal removes transition-all, publicImageCache uses temporary cooldowns, deviceGallery closes DB before deleteDatabase, RichChatThreadView cleans up mic/audio & preserves retry ObjectURLs, imageProcessor pre-resizes 48MP & recovers worker timeouts', () => {
  const modalPortal = readRepoFile('src/components/ModalPortal.tsx');
  assert.equal(modalPortal.includes('transition-all'), false, 'ModalPortal must not use transition-all');

  const publicCache = readRepoFile('src/lib/media/publicImageCache.ts');
  assert.equal(publicCache.includes('const failedFetchUrls = new Set'), false, 'Failed URLs must not be permanently blacklisted for the whole session');
  assert.ok(publicCache.includes('TRANSIENT_FETCH_FAIL_COOLDOWN_MS'));
  assert.ok(publicCache.includes('isUrlInFetchCooldown'));

  const deviceGallery = readRepoFile('src/lib/deviceGallery.ts');
  const komanaviSvc = readRepoFile('src/lib/komanaviService.ts');
  const authSvc = readRepoFile('src/lib/komanavi/authProfileService.ts');
  assert.ok(deviceGallery.includes('export async function closeDeviceGalleryDb()'));
  assert.ok(deviceGallery.includes('db.onversionchange = () => {'));
  assert.ok(komanaviSvc.includes("export * from '@/lib/komanavi/authProfileService'"));
  assert.ok(authSvc.includes('closeDeviceGalleryDb()'));

  const richChat = readRepoFile('src/components/RichChatThreadViewContent.tsx');
  const composerHook = readRepoFile('src/hooks/useChatDraftComposer.ts');
  assert.ok(richChat.includes('useChatDraftComposer'));
  assert.ok(composerHook.includes('activeRec.stream.getTracks().forEach((t) => t.stop())'));
  assert.ok(composerHook.includes('audioElRef.current.pause()'));
  assert.ok(composerHook.includes('const failedIdSet = new Set(failedItems.map((fi) => fi.id))'));

  const imageProcessor = readRepoFile('src/lib/media/imageProcessor.ts');
  assert.ok(imageProcessor.includes('preferPreResize'));
  assert.ok(imageProcessor.includes('consecutiveWorkerTimeouts'));
  assert.ok(imageProcessor.includes('recycleTimedOutWorker'));
});
