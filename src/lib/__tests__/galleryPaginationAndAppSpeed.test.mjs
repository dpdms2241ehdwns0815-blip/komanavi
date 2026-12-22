import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(repoRoot, relPath), 'utf8');

test('Android DeviceGalleryPlugin supports full-library offset pagination, parallel thumbnails, LRU cache, and Android 14 partial-access flag', () => {
  const pluginSrc = readRepoFile('android/app/src/main/java/jp/komanavi/app/DeviceGalleryPlugin.java');

  assert.ok(pluginSrc.includes('Executors.newFixedThreadPool(THUMB_THREADS)'));
  assert.ok(pluginSrc.includes('new LruCache<String, String>(THUMB_CACHE_MAX_BYTES)'));
  assert.ok(pluginSrc.includes('call.getInt("offset", 0)'));
  assert.ok(pluginSrc.includes('cursor.moveToPosition(offset)'));
  assert.ok(pluginSrc.includes('res.put("hasMore", hasMore)'));
  assert.ok(pluginSrc.includes('res.put("totalCount", totalCount)'));
  assert.ok(pluginSrc.includes('res.put("nextOffset", nextOffset)'));
  assert.ok(pluginSrc.includes('res.put("partialAccess", partialAccess)'));
  assert.ok(pluginSrc.includes('isPartialMediaAccess()'));
});

test('Gallery hook, panel, and all chat/tutor attach callers wire infinite pagination, partial access banner, and O(1) tile selection', () => {
  const galleryLibSrc = readRepoFile('src/lib/deviceGallery.ts');
  const previewHookSrc = readRepoFile('src/hooks/useGalleryPreview.ts');
  const panelSrc = readRepoFile('src/components/chat/TelegramGalleryPanel.tsx');
  const overlaysSrc = readRepoFile('src/components/chat/ChatThreadOverlays.tsx');
  const attachSheetSrc = readRepoFile('src/components/chat/TelegramAttachSheetModal.tsx');
  const tutorSheetSrc = readRepoFile('src/components/TutorAttachmentSheet.tsx');

  assert.ok(galleryLibSrc.includes('offset = 0'));
  assert.ok(galleryLibSrc.includes('DeviceGallery.getRecentPhotos({ limit: safeLimit, offset: safeOffset })'));
  assert.ok(galleryLibSrc.includes('readPcDirectoryPhotosPage'));

  assert.ok(previewHookSrc.includes('INITIAL_GALLERY_PAGE_SIZE = 24'));
  assert.ok(previewHookSrc.includes('NEXT_GALLERY_PAGE_SIZE = 36'));
  assert.ok(previewHookSrc.includes('loadMoreGalleryPhotos'));
  assert.ok(previewHookSrc.includes('hasMoreGallery'));
  assert.ok(previewHookSrc.includes('partialGalleryAccess'));
  assert.ok(previewHookSrc.includes('width: { ideal: 480 }'));

  assert.ok(panelSrc.includes('stagedIndexMap'));
  assert.ok(panelSrc.includes('new IntersectionObserver('));
  assert.ok(panelSrc.includes('handleGalleryScroll'));
  assert.ok(panelSrc.includes("contentVisibility: 'auto'"));
  assert.ok(panelSrc.includes('すべての写真を表示'));
  assert.ok(panelSrc.includes('さらに読み込む'));

  for (const [name, src] of [
    ['ChatThreadOverlays.tsx', overlaysSrc],
    ['TelegramAttachSheetModal.tsx', attachSheetSrc],
    ['TutorAttachmentSheet.tsx', tutorSheetSrc],
  ]) {
    assert.ok(src.includes('onLoadMoreGallery='), `${name} must wire onLoadMoreGallery`);
    assert.ok(src.includes('hasMoreGallery='), `${name} must wire hasMoreGallery`);
    assert.ok(src.includes('partialGalleryAccess='), `${name} must wire partialGalleryAccess`);
  }
});

test('App-wide loading & frame-rate optimizations eliminate serial waterfalls, boot stalls, duplicate syncs, and off-screen tick storms', () => {
  const workspaceSvcSrc = readRepoFile('src/lib/komanavi/workspaceService.ts');
  const komaSyncSrc = readRepoFile('src/hooks/useKomaSync.ts');
  const sessionSyncSrc = readRepoFile('src/hooks/useSupabaseSessionSync.ts');
  const shellPrefsSrc = readRepoFile('src/hooks/useAppShellPreferences.ts');
  const floatingDateSrc = readRepoFile('src/lib/useChatFloatingDate.ts');
  const viewportSrc = readRepoFile('src/components/HomeChapterViewport.tsx');
  const workspaceSyncSrc = readRepoFile('src/hooks/useWorkspaceSync.ts');
  const globalsCss = readRepoFile('src/app/globals.css');

  // Parallelized workspaceService stages
  assert.ok(workspaceSvcSrc.includes('const [extendedUserRes, pendingInvitations] = await Promise.all(['));
  assert.ok(
    workspaceSvcSrc.includes('const [rawComments, timetableItemsData, msgsRes, roomMembersRes, peerStatesRes] = await Promise.all([')
  );
  assert.ok(workspaceSvcSrc.includes('const combinedProfileIds = Array.from(new Set([...authorIds, ...memberUserIds]))'));

  // Parallelized notifications/status note in useKomaSync
  assert.ok(
    komaSyncSrc.includes('const [remote, remoteBlockedIds, remoteIncomingIce, remoteInAppNotifs, remoteMyNote] = await Promise.all([')
  );

  // Non-blocking boot & deduped sync & 20s focus cooldown
  assert.ok(sessionSyncSrc.includes('triggerBootSyncOnce'));
  assert.equal(sessionSyncSrc.includes('await syncFromSupabaseRef.current('), false);
  assert.ok(sessionSyncSrc.includes('now - lastResumeSyncAt < 20_000'));
  assert.ok(shellPrefsSrc.includes('setAuthBootSettled(true), 450'));

  // Shared pausable clock bus
  assert.ok(floatingDateSrc.includes('sharedClockBuckets'));
  assert.ok(floatingDateSrc.includes('useChatClockTick(intervalMs = 10_000, enabled = true)'));

  // Lazy chapter mounting + memoized chapter props + idle persistence + CSS off-screen animation pause
  assert.ok(viewportSrc.includes('const [mountedMask, setMountedMask] = useState<number>'));
  assert.ok(viewportSrc.includes('const myCourseNames = useMemo('));
  assert.ok(viewportSrc.includes('const myFreeSlotLabels = useMemo('));
  assert.ok(viewportSrc.includes('const messagesSwipeEdges = useMemo('));
  assert.ok(workspaceSyncSrc.includes('requestIdleCallback'));
  assert.ok(globalsCss.includes('.komanavi-chapter-slide[data-chapter-active="false"] *'));
});
