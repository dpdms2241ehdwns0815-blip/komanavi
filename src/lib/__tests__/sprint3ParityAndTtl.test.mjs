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

const {
  parsePushNavigatePayload,
  setActiveForegroundChatRoom,
  setActiveForegroundKomaThread,
  setActiveForegroundGroupRoom,
  shouldSuppressForegroundBanner,
} = await import('../pushNavigation.ts');

const {
  buildStaticPoiBundleUrl,
  clearCampusBuildingCacheForTests,
  fetchStaticCampusPoiBundle,
  listCampusPlacesByCategory,
  prefetchCampusBuildings,
} = await import('../campusPlaceSearch.ts');

// ============================================================================
// Track 1: P0-06 iOS APNs HTTP/2 Push + Foreground Double Banner & Suppression + Badge Sync
// ============================================================================

test('[Sprint3 Track 1] send-push-notification routes raw 64-hex iOS APNs tokens directly via APNs HTTP/2 without FCM pruning', () => {
  const pushFnSrc = readRepoFile('supabase/functions/send-push-notification/index.ts');
  assert.ok(pushFnSrc.includes('function isRawApnsDeviceToken('));
  assert.ok(pushFnSrc.includes('async function sendApnsDirectPush('));
  assert.ok(pushFnSrc.includes('https://api.push.apple.com'));
  assert.ok(pushFnSrc.includes('https://api.sandbox.push.apple.com'));
  assert.ok(pushFnSrc.includes("errors.push('ios:APNS_UNCONFIGURED')"));
  assert.ok(pushFnSrc.includes('badge: badgeCount'));
  assert.ok(pushFnSrc.includes("'group_approved'"));
});

test('[Sprint3 Track 1] capacitor.config.ts suppresses duplicate iOS foreground alert banner and pushNavigation suppresses dm/koma_dm/group_chat', () => {
  const capCfg = readRepoFile('capacitor.config.ts');
  assert.ok(capCfg.includes("presentationOptions: ['badge', 'sound']"));
  assert.equal(capCfg.includes("'alert'"), false, 'iOS foreground alert must be disabled to prevent double banners');

  setActiveForegroundChatRoom('dm-1');
  assert.equal(shouldSuppressForegroundBanner(parsePushNavigatePayload({ type: 'dm', roomId: 'dm-1' })), true);
  assert.equal(shouldSuppressForegroundBanner(parsePushNavigatePayload({ type: 'dm', roomId: 'dm-2' })), false);
  setActiveForegroundChatRoom(null);

  setActiveForegroundKomaThread('koma-1');
  assert.equal(shouldSuppressForegroundBanner(parsePushNavigatePayload({ type: 'koma_dm', threadId: 'koma-1' })), true);
  assert.equal(shouldSuppressForegroundBanner(parsePushNavigatePayload({ type: 'koma_dm', threadId: 'koma-2' })), false);
  setActiveForegroundKomaThread(null);

  setActiveForegroundGroupRoom('grp-1');
  assert.equal(shouldSuppressForegroundBanner(parsePushNavigatePayload({ type: 'group_chat', groupId: 'grp-1' })), true);
  assert.equal(shouldSuppressForegroundBanner(parsePushNavigatePayload({ type: 'group_chat', groupId: 'grp-2' })), false);
  setActiveForegroundGroupRoom(null);

  const komaInboxSrc = readRepoFile('src/components/koma/useKomaTomoInboxState.ts');
  const groupUiSrc = readRepoFile('src/components/koma/CampusGroupsAndOpenChat.tsx');
  const pageSrc = readRepoFile('src/app/PageMainView.tsx');
  const profileMapActionsSrc = readRepoFile('src/hooks/useProfileAndMapActions.ts');
  assert.ok(komaInboxSrc.includes('setActiveForegroundKomaThread(activeKthId)'));
  assert.ok(groupUiSrc.includes('setActiveForegroundGroupRoom(activeRoomId)'));
  assert.ok(pageSrc.includes('useProfileAndMapActions('));
  assert.ok(profileMapActionsSrc.includes('syncNativeAppBadge(totalBadge)'));
});

// ============================================================================
// Track 2: iOS Native Plugins Parity (AppPermissions, FileSaver, MapPoiTap, NativeMapBounds)
// ============================================================================

test('[Sprint3 Track 2] iOS Swift parity plugins exist, register in AppDelegate.swift & Xcode project.pbxproj, and JS bridges support iOS without fake WKWebView saves', () => {
  const appDelegate = readRepoFile('ios/App/App/AppDelegate.swift');
  const pbxproj = readRepoFile('ios/App/App.xcodeproj/project.pbxproj');
  const appPermsSwift = readRepoFile('ios/App/App/AppPermissionsPlugin.swift');
  const fileSaverSwift = readRepoFile('ios/App/App/FileSaverPlugin.swift');
  const mapBoundsSwift = readRepoFile('ios/App/App/NativeMapBoundsPlugin.swift');
  const mapPoiSwift = readRepoFile('ios/App/App/MapPoiTapPlugin.swift');
  const nativePermsTs = readRepoFile('src/lib/nativePermissions.ts');
  const nativeFileSaverTs = readRepoFile('src/lib/nativeFileSaver.ts');

  for (const pluginClass of [
    'AppPermissionsPlugin',
    'FileSaverPlugin',
    'NativeMapBoundsPlugin',
    'MapPoiTapPlugin',
  ]) {
    assert.ok(appDelegate.includes(`bridge?.registerPluginInstance(${pluginClass}())`), `AppDelegate must register ${pluginClass}`);
    assert.ok(pbxproj.includes(`${pluginClass}.swift in Sources`), `project.pbxproj must compile ${pluginClass}.swift`);
  }

  assert.ok(appPermsSwift.includes('UIApplication.openSettingsURLString'));
  assert.ok(appPermsSwift.includes('setBadgeCount'));
  assert.ok(fileSaverSwift.includes('PHPhotoLibrary.shared().performChanges'));
  assert.ok(fileSaverSwift.includes('saveImageToPhotos'));
  assert.ok(mapBoundsSwift.includes('cameraTargetBounds'));
  assert.ok(mapBoundsSwift.includes('captureSnapshot'));
  assert.ok(mapPoiSwift.includes('didTapPOIWithPlaceID'));
  assert.ok(mapPoiSwift.includes('notifyListeners("onPoiClick"'));

  // openNativeAppSettings works across both Android & iOS
  assert.ok(nativePermsTs.includes("if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AppPermissions'))"));
  // nativeFileSaver never fakes success with <a download> on iOS WKWebView
  assert.ok(nativeFileSaverTs.includes('isNativeFileSaverAvailable()'));
  assert.ok(nativeFileSaverTs.includes('if (isIosNativeWebView()) return false;'));
});

// ============================================================================
// Track 3: R2 Static POI Bundle (Zero Parallel Nominatim/Overpass Storm)
// ============================================================================

test('[Sprint3 Track 3] campusPlaceSearch serves static R2 POI bundle in 1 GET with zero OSM calls and removes 12+ parallel Nominatim bursts', async () => {
  clearCampusBuildingCacheForTests();
  const url = buildStaticPoiBundleUrl('ritsumei', 'https://catalog.komanavi.app/');
  assert.equal(url, 'https://catalog.komanavi.app/poi/ritsumei.json');

  let fetchCalls = 0;
  const mockBundle = {
    schemaVersion: 1,
    universityId: 'ritsumei',
    generatedAt: '2026-12-17T00:00:00Z',
    campuses: {
      kinugasa: {
        campusCode: 'kinugasa',
        campusName: '衣笠キャンパス',
        center: [35.0323, 135.7241],
        radiusMeters: 1500,
        pois: [
          { id: 'w1', name: '以学館', categoryLabel: '校舎・建物', priority: 90, lat: 35.0324, lng: 135.7242 },
          { id: 'w2', name: '平井嘉一郎記念図書館', categoryLabel: '図書館', priority: 92, lat: 35.0321, lng: 135.7245 },
          { id: 'w3', name: '存心館食堂', categoryLabel: '食堂・カフェ', priority: 88, lat: 35.0326, lng: 135.7239 },
        ],
      },
    },
  };

  const loaded = await fetchStaticCampusPoiBundle('ritsumei', {
    r2BaseUrl: 'https://catalog.komanavi.app',
    fetcher: async (targetUrl) => {
      fetchCalls += 1;
      assert.equal(targetUrl, 'https://catalog.komanavi.app/poi/ritsumei.json');
      return new Response(JSON.stringify(mockBundle), { status: 200 });
    },
  });
  assert.equal(loaded, true);
  assert.equal(fetchCalls, 1);

  // Subsequent prefetch & category lookups resolve 100% locally with 0 additional fetches
  const buildings = await prefetchCampusBuildings([35.0323, 135.7241], 1000, { universityId: 'ritsumei' });
  assert.equal(buildings.length, 3);
  const libraries = await listCampusPlacesByCategory('library', [35.0323, 135.7241], 1000, { universityId: 'ritsumei' });
  assert.equal(libraries.length, 1);
  assert.equal(libraries[0].name, '平井嘉一郎記念図書館');
  assert.equal(fetchCalls, 1);

  const placeSearchSrc = readRepoFile('src/lib/campusPlaceSearch.ts');
  assert.equal(placeSearchSrc.includes('Promise.any('), false, 'Must not fan out Overpass endpoints with Promise.any');
  assert.equal(placeSearchSrc.includes('CATEGORY_NOMINATIM_QUERIES'), false, 'Must not fire parallel multi-query Nominatim bursts');
  assert.ok(placeSearchSrc.includes('scheduleThrottledNominatim'));

  const generatorPy = readRepoFile('scripts/generate_campus_poi_bundles.py');
  assert.ok(generatorPy.includes('universityCampusCatalog.json'));
  assert.ok(generatorPy.includes('--dry-run'));
});

// ============================================================================
// Track 4: 30-day TTL Completeness & Takedown Evidence Preservation
// ============================================================================

test('[Sprint3 Track 4] 30-day TTL migration covers campus_group_messages and worker protects content_takedown_reports with cron alert hooks', () => {
  const migrationSql = readRepoFile('supabase/migrations/20261217060000_sprint3_ttl_and_takedown_safety.sql');
  assert.ok(migrationSql.includes('public.purge_expired_chat_messages'));
  assert.ok(migrationSql.includes('public.campus_group_messages'));
  assert.ok(migrationSql.includes('public.content_takedown_reports'));
  assert.ok(migrationSql.includes('grant execute on function public.purge_expired_chat_messages(integer) to service_role'));

  const workerIdx = readRepoFile('workers/media-api/src/index.ts');
  const workerCleanup = readRepoFile('workers/media-api/src/cleanup.ts');
  assert.ok(workerIdx.includes('listPreservedTakedownTargetRefs'));
  assert.ok(workerIdx.includes('PURGE_EXPIRED_MESSAGES_RPC_FAILED'));
  assert.ok(workerIdx.includes('sendCronFailureAlert'));
  assert.ok(workerCleanup.includes('isAssetProtectedByTakedownReports'));
  assert.ok(workerCleanup.includes('TELEGRAM_BOT_TOKEN'));
});
