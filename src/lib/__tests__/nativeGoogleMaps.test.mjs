import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  acquireNativeMapTransparency,
  buildNativeGoogleMapCreateConfig,
  buildNativeMapSnapshotKey,
  canUseNativeGoogleMaps,
  clearNativeMapSnapshotsForTests,
  clearNativeMapTransparencyForTests,
  computeAllowedPanRadiusMeters,
  computeCampusFitZoom,
  computeNormalizedChapterMapRect,
  getCachedNativeMapSnapshot,
  getNativeMapChapterSliding,
  getNativeMapTransparencyState,
  hasRectChangedSignificantly,
  isNativeMapModalActive,
  isRectSettledOnScreen,
  isValidGoogleMapsApiKey,
  releaseNativeMapTransparency,
  resolveNativeGoogleMapsApiKey,
  setCachedNativeMapSnapshot,
  setNativeMapChapterSliding,
  subscribeNativeMapChapterSliding,
  subscribeNativeMapModalActive,
  waitForNativeChapterSlideIdle,
} from '../nativeGoogleMaps.ts';
import { clampCoordinateToRadius, computeRadiusBoundingBox, distanceMetersBetween } from '../geo.ts';
import {
  classifyOsmPoiTags,
  clearCampusBuildingCacheForTests,
  findCachedCampusBuildingAt,
  inferPoiCategoryFromName,
  listCampusPlacesByCategory,
  matchNearestBuildingPoi,
  normalizeGooglePoiName,
  parseOverpassBuildingPois,
  searchCampusNearbyPlaces,
  searchCachedCampusPois,
  seedCampusBuildingCacheForTests,
} from '../campusPlaceSearch.ts';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
} from '../externalMapLinks.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

function readMapChapterSource() {
  const chapter = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8');
  const chapterView = fs.readFileSync(path.join(repoRoot, 'src/components/map/MapChapterView.tsx'), 'utf8');
  const canvas = fs.readFileSync(path.join(repoRoot, 'src/components/map/MapCanvas.tsx'), 'utf8');
  assert.ok(chapter.includes('<MapChapterView') && chapterView.includes('<MapCanvas'), 'MapChapter must render MapCanvas through MapChapterView');
  return `${chapter}\n${chapterView}\n${canvas}`;
}

test('isValidGoogleMapsApiKey rejects empty and placeholder keys and accepts real-length keys', () => {
  assert.equal(isValidGoogleMapsApiKey(''), false);
  assert.equal(isValidGoogleMapsApiKey('   '), false);
  assert.equal(isValidGoogleMapsApiKey(undefined), false);
  assert.equal(isValidGoogleMapsApiKey('YOUR_GOOGLE_MAPS_KEY'), false);
  assert.equal(isValidGoogleMapsApiKey('REPLACE_WITH_KEY_123456'), false);
  assert.equal(isValidGoogleMapsApiKey('<API_KEY>'), false);
  assert.equal(isValidGoogleMapsApiKey('short_key'), false);
  assert.equal(isValidGoogleMapsApiKey('AIzaSyA1234567890abcdef1234567890'), true);
});

test('canUseNativeGoogleMaps safely falls back to OSM on web or when API key is missing', () => {
  const validEnv = {
    NEXT_PUBLIC_GOOGLE_MAPS_ANDROID_KEY: 'AIzaSyAndroidKey0123456789abcdef',
    NEXT_PUBLIC_GOOGLE_MAPS_IOS_KEY: 'AIzaSyIosKey0123456789abcdef1234',
  };

  // Web browser must always fall back to OSM even with a valid key
  assert.equal(canUseNativeGoogleMaps({ isNative: false, platform: 'web', env: validEnv }), false);

  // Native with empty/placeholder key must safely fall back to OSM
  assert.equal(
    canUseNativeGoogleMaps({
      isNative: true,
      platform: 'android',
      env: { NEXT_PUBLIC_GOOGLE_MAPS_ANDROID_KEY: '' },
    }),
    false
  );
  assert.equal(
    canUseNativeGoogleMaps({
      isNative: true,
      platform: 'ios',
      env: { NEXT_PUBLIC_GOOGLE_MAPS_IOS_KEY: 'YOUR_IOS_MAPS_KEY' },
    }),
    false
  );

  // Native Android/iOS with valid key enables native Google Maps SDK
  assert.equal(canUseNativeGoogleMaps({ isNative: true, platform: 'android', env: validEnv }), true);
  assert.equal(canUseNativeGoogleMaps({ isNative: true, platform: 'ios', env: validEnv }), true);
  assert.equal(
    resolveNativeGoogleMapsApiKey('android', validEnv),
    'AIzaSyAndroidKey0123456789abcdef'
  );
  assert.equal(
    resolveNativeGoogleMapsApiKey('ios', validEnv),
    'AIzaSyIosKey0123456789abcdef1234'
  );
});

test('buildNativeGoogleMapCreateConfig omits Map ID to stay on unlimited free native Maps SDK tier', () => {
  const config = buildNativeGoogleMapCreateConfig({
    center: [35.0324, 135.7243],
    zoom: 16,
    width: 360.4,
    height: 512.7,
    x: 0,
    y: 112.2,
  });

  assert.deepEqual(config, {
    center: { lat: 35.0324, lng: 135.7243 },
    zoom: 16,
    width: 360,
    height: 513,
    x: 0,
    y: 112,
    androidLiteMode: false,
  });
  assert.equal('mapId' in config, false);
  assert.equal('androidMapId' in config, false);
  assert.equal('iOSMapId' in config, false);
});

test('native map transparency ref-counting isolates chapter vs modal modes and restores cleanly', () => {
  clearNativeMapTransparencyForTests();
  assert.deepEqual(getNativeMapTransparencyState(), {
    active: false,
    mode: null,
    ownerCount: 0,
  });

  acquireNativeMapTransparency('map-chapter', 'chapter');
  assert.deepEqual(getNativeMapTransparencyState(), {
    active: true,
    mode: 'chapter',
    ownerCount: 1,
  });

  acquireNativeMapTransparency('spot-picker', 'modal');
  assert.deepEqual(getNativeMapTransparencyState(), {
    active: true,
    mode: 'modal',
    ownerCount: 2,
  });

  releaseNativeMapTransparency('spot-picker');
  assert.deepEqual(getNativeMapTransparencyState(), {
    active: true,
    mode: 'chapter',
    ownerCount: 1,
  });

  releaseNativeMapTransparency('map-chapter');
  assert.deepEqual(getNativeMapTransparencyState(), {
    active: false,
    mode: null,
    ownerCount: 0,
  });
});

test('native Google Maps wiring enforces fixed viewport, touch toggle, PNG marker renderer, and native config placeholders', () => {
  const adapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/NativeGoogleMapSurface.tsx'), 'utf8');
  const modalsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/KomaNaviSpotMapModals.tsx'), 'utf8');
  const mapChapterSrc = readMapChapterSource();
  const globalsCss = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  const gradleProps = fs.readFileSync(path.join(repoRoot, 'android/gradle.properties'), 'utf8');
  const buildGradle = fs.readFileSync(path.join(repoRoot, 'android/app/build.gradle'), 'utf8');
  const manifestXml = fs.readFileSync(path.join(repoRoot, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  const infoPlist = fs.readFileSync(path.join(repoRoot, 'ios/App/App/Info.plist'), 'utf8');

  // Anti-jank: fixed viewport + disableScrolling + enableTouch/disableTouch + PNG marker rendering
  assert.ok(adapterSrc.includes("await import('@capacitor/google-maps')"));
  assert.ok(adapterSrc.includes('map.disableScrolling()'));
  assert.ok(adapterSrc.includes('map.disableTouch()'));
  assert.ok(adapterSrc.includes('map.enableTouch()'));
  assert.ok(adapterSrc.includes('renderFriendPinPngDataUrl'));
  assert.ok(!adapterSrc.includes('androidMapId'));
  assert.ok(!adapterSrc.includes('iOSMapId'));

  // Fixed fullscreen modals with fixed center crosshair pin and free external directions preserved
  assert.ok(modalsSrc.includes('fixed inset-0 z-[110] flex flex-col'));
  assert.ok(modalsSrc.includes('hidePickerMarker'));
  assert.ok(modalsSrc.includes('onCenterChange={handleCenterChanged}'));
  assert.ok(modalsSrc.includes('buildGoogleMapsDirectionsUrl'));
  assert.ok(!modalsSrc.includes('useExpandableSheet'));

  // MapChapter isolates active tab, disables touch under overlays, and guards chapter swipe
  assert.ok(mapChapterSrc.includes('active={props.isActive !== false}'));
  assert.ok(mapChapterSrc.includes('touchDisabled={isMapOverlayOpen}'));
  assert.ok(mapChapterSrc.includes('data-no-chapter-swipe="strict"'));

  // Scoped transparency CSS
  assert.ok(globalsCss.includes('html.kn-native-map-active'));
  assert.ok(globalsCss.includes('capacitor-google-map'));

  // Native API key placeholders
  assert.ok(gradleProps.includes('KOMANAVI_GOOGLE_MAPS_API_KEY='));
  assert.ok(buildGradle.includes('googleMapsApiKey'));
  assert.ok(manifestXml.includes('com.google.android.geo.API_KEY'));
  assert.ok(infoPlist.includes('<key>GMSApiKey</key>'));

  // Zero Tailwind v3 invalid CSS variable opacity modifiers
  const invalidVarOpacity = /var\(--kn-[^)]+\)\//;
  assert.equal(invalidVarOpacity.test(adapterSrc), false);
  assert.equal(invalidVarOpacity.test(modalsSrc), false);
  assert.equal(invalidVarOpacity.test(mapChapterSrc), false);

  // Off-screen chapter slide guard + Android MapView resume hook + Release R8 keep rules
  assert.ok(adapterSrc.includes('waitForStableOnScreenBounds'));
  assert.ok(adapterSrc.includes('updateMapBounds'));
  const mainActivitySrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  const proguardSrc = fs.readFileSync(path.join(repoRoot, 'android/app/proguard-rules.pro'), 'utf8');
  assert.ok(mainActivitySrc.includes('attachNativeGoogleMapResumeHook'));
  assert.ok(mainActivitySrc.includes('com.google.android.gms.maps.MapView'));
  assert.ok(proguardSrc.includes('-keep class com.capacitorjs.plugins.**'));
  assert.ok(proguardSrc.includes('com.google.android.gms.maps.MapView'));
});

test('isRectSettledOnScreen rejects off-screen chapter slide rects and accepts settled viewport bounds', () => {
  // Mid-slide horizontal chapter transition (off-screen to the right)
  assert.equal(
    isRectSettledOnScreen({ left: 1080, top: 180, right: 1440, bottom: 720, width: 360, height: 540 }, 360, 800),
    false
  );
  // Partially sliding in from right
  assert.equal(
    isRectSettledOnScreen({ left: 120, top: 180, right: 480, bottom: 720, width: 360, height: 540 }, 360, 800),
    false
  );
  // Zero / collapsed container
  assert.equal(
    isRectSettledOnScreen({ left: 0, top: 180, right: 0, bottom: 180, width: 0, height: 0 }, 360, 800),
    false
  );
  // Settled on-screen chapter map viewport
  assert.equal(
    isRectSettledOnScreen({ left: 0, top: 180, right: 360, bottom: 720, width: 360, height: 540 }, 360, 800),
    true
  );
});

test('clampCoordinateToRadius and computeRadiusBoundingBox strictly enforce campus N-meter pan limits', () => {
  const center = [35.0324, 135.7243];
  const inside = clampCoordinateToRadius(center, [35.0342, 135.7251], 500);
  assert.equal(inside.clamped, false);
  assert.ok(inside.distanceMeters <= 500);

  // 2km north of campus must be clamped right onto the 500m perimeter
  const farNorth = clampCoordinateToRadius(center, [35.0504, 135.7243], 500);
  assert.equal(farNorth.clamped, true);
  assert.ok(Math.abs(distanceMetersBetween(center, [farNorth.lat, farNorth.lng]) - 500) <= 2);

  const bbox = computeRadiusBoundingBox(center, 1000);
  assert.ok(bbox.north > center[0] && bbox.south < center[0]);
  assert.ok(bbox.east > center[1] && bbox.west < center[1]);
});

test('parseOverpassBuildingPois and matchNearestBuildingPoi snap map taps onto specific buildings over outer campus polygon', () => {
  const pois = parseOverpassBuildingPois([
    {
      type: 'way',
      id: 1,
      center: { lat: 35.0324, lon: 135.7243 },
      bounds: { minlat: 35.029, minlon: 135.72, maxlat: 35.036, maxlon: 135.729 },
      tags: { amenity: 'university', name: '立命館大学 衣笠キャンパス' },
    },
    {
      type: 'way',
      id: 2,
      center: { lat: 35.0328, lon: 135.7248 },
      bounds: { minlat: 35.0325, minlon: 135.7244, maxlat: 35.0331, maxlon: 135.7252 },
      tags: { building: 'university', name: '存心館' },
    },
    {
      type: 'node',
      id: 3,
      lat: 35.0335,
      lon: 135.7249,
      tags: { amenity: 'library', name: '平井嘉一郎記念図書館' },
    },
  ]);

  // Tap inside 存心館 building footprint snaps directly to 存心館
  const hitBuilding = matchNearestBuildingPoi(35.0327, 135.7246, pois, 55);
  assert.ok(hitBuilding);
  assert.equal(hitBuilding.name, '存心館');
  assert.equal(hitBuilding.categoryLabel, '校舎・建物');
  assert.equal(hitBuilding.snappedToBuilding, true);
  assert.equal(hitBuilding.lat, 35.0328);
  assert.equal(hitBuilding.lng, 135.7248);

  // Tap near library node snaps to 平井嘉一郎記念図書館
  clearCampusBuildingCacheForTests();
  seedCampusBuildingCacheForTests([35.0324, 135.7243], 1000, pois);
  const hitLib = findCachedCampusBuildingAt(35.03355, 135.72495, [35.0324, 135.7243], 55);
  assert.ok(hitLib);
  assert.equal(hitLib.name, '平井嘉一郎記念図書館');
  assert.equal(hitLib.categoryLabel, '図書館');
  clearCampusBuildingCacheForTests();
});

test('CampusMapAdapter enforces native minZoom and radius clamping and MapChapter snaps tapped spots to buildings', () => {
  const adapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/NativeGoogleMapSurface.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/LeafletMapSurface.tsx'), 'utf8');
  const mapChapterSrc = readMapChapterSource();

  assert.ok(adapterSrc.includes('nativeMinZoomRef'));
  assert.ok(adapterSrc.includes('clampCoordinateToRadius'));
  assert.ok(adapterSrc.includes('maxBoundsViscosity: isFreeZoom ? 0 : 1.0'));
  assert.ok(adapterSrc.includes('bounceAtZoomLimits: !isFreeZoom'));
  assert.ok(adapterSrc.includes('inertia: true'));
  assert.ok(adapterSrc.includes('Math.max(12, fitZoom - ELASTIC_MIN_ZOOM_GIVE)'));
  assert.ok(adapterSrc.includes('computeAllowedPanRadiusMeters'));
  assert.ok(adapterSrc.includes('pickerLabel'));

  // Tight framing & zoom-aware dynamic pan clamping math
  const fit500 = computeCampusFitZoom(35.0324, 500, 360, 560);
  const fit1000 = computeCampusFitZoom(35.0324, 1000, 360, 560);
  assert.ok(fit500 > fit1000 && fit500 >= 15.2 && fit1000 >= 14.2);
  assert.equal(computeAllowedPanRadiusMeters(1000, fit1000, fit1000), 0);
  assert.equal(computeAllowedPanRadiusMeters(1000, fit1000 - 0.1, fit1000), 0);
  const panAtPlus1 = computeAllowedPanRadiusMeters(1000, fit1000 + 1, fit1000);
  const panAtPlus3 = computeAllowedPanRadiusMeters(1000, fit1000 + 3, fit1000);
  assert.ok(panAtPlus1 > 400 && panAtPlus1 < 550);
  assert.ok(panAtPlus3 > 750 && panAtPlus3 <= 820);

  assert.ok(mapChapterSrc.includes('prefetchCampusBuildings'));
  assert.ok(mapChapterSrc.includes('findCachedCampusBuildingAt'));
  assert.ok(mapChapterSrc.includes('resolveTappedMapSpot'));
  assert.ok(mapChapterSrc.includes('pickerLabel={selectedMapPoint?.placeName || null}'));
  assert.ok(mapChapterSrc.includes('CAMPUS_QUICK_CATEGORIES'));
  assert.ok(mapChapterSrc.includes('handleRunCampusSearch'));
  assert.ok(mapChapterSrc.includes('handleLocateMeOrCampus'));
});

test('searchCampusNearbyPlaces sorts nearest places first with soft viewbox bias and merges campus building cache', async () => {
  const center = [35.0324, 135.7243];
  clearCampusBuildingCacheForTests();
  seedCampusBuildingCacheForTests(center, 1200, [
    {
      id: 'way_10',
      name: 'ファミリーマート 立命館衣笠店',
      categoryLabel: 'コンビニ',
      priority: 90,
      lat: 35.0329,
      lng: 135.7245,
    },
    {
      id: 'way_11',
      name: '平井嘉一郎記念図書館',
      categoryLabel: '図書館',
      priority: 92,
      lat: 35.0332,
      lng: 135.7248,
    },
  ]);

  const localHits = searchCachedCampusPois('ファミリーマート', center, { maxRadiusMeters: 500 });
  assert.equal(localHits.length, 1);
  assert.equal(localHits[0].name, 'ファミリーマート 立命館衣笠店');
  assert.ok(localHits[0].distanceMeters < 100);

  const catHits = await listCampusPlacesByCategory('library', center, 500);
  assert.equal(catHits.length, 1);
  assert.equal(catHits[0].name, '平井嘉一郎記念図書館');

  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  globalThis.fetch = async (input) => {
    capturedUrl = String(input);
    return new Response(
      JSON.stringify([
        {
          place_id: 201,
          name: 'ファミリーマート 渋谷駅前店',
          display_name: 'ファミリーマート 渋谷駅前店, 渋谷区, 東京都',
          category: 'shop',
          type: 'convenience',
          lat: '35.6580',
          lon: '139.7016',
        },
        {
          place_id: 202,
          name: 'ファミリーマート 北野白梅町店',
          display_name: 'ファミリーマート 北野白梅町店, 京都市北区, 京都府',
          category: 'shop',
          type: 'convenience',
          lat: '35.0273',
          lon: '135.7310',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
  try {
    const res = await searchCampusNearbyPlaces('ファミリーマート', center);
    assert.ok(capturedUrl.includes('viewbox='));
    assert.equal(capturedUrl.includes('bounded=1'), false);
    assert.equal(res.length, 3);
    // Must be sorted strictly closest-first: Campus -> Kitano -> Shibuya
    assert.equal(res[0].name, 'ファミリーマート 立命館衣笠店');
    assert.equal(res[1].name, 'ファミリーマート 北野白梅町店');
    assert.equal(res[2].name, 'ファミリーマート 渋谷駅前店');
    assert.ok(res[0].distanceMeters < res[1].distanceMeters);
    assert.ok(res[1].distanceMeters < res[2].distanceMeters);
  } finally {
    globalThis.fetch = originalFetch;
    clearCampusBuildingCacheForTests();
  }
});

test('direct Google Maps POI tap helpers normalize multi-line names, infer categories, classify landmarks, and preserve placeId in links', () => {
  assert.equal(normalizeGooglePoiName('金閣寺\n鹿苑寺'), '金閣寺 鹿苑寺');
  assert.equal(normalizeGooglePoiName('  금각사  '), '금각사');
  assert.equal(normalizeGooglePoiName(''), '');

  assert.equal(inferPoiCategoryFromName('金閣寺'), '名所・寺社');
  assert.equal(inferPoiCategoryFromName('금각사'), '名所・寺社');
  assert.equal(inferPoiCategoryFromName('龍安寺'), '名所・寺社');
  assert.equal(inferPoiCategoryFromName('北野白梅町駅'), '駅');
  assert.equal(inferPoiCategoryFromName('セブン-イレブン 衣笠店'), 'コンビニ');
  assert.equal(inferPoiCategoryFromName('スターバックス 京都'), '食堂・カフェ');
  assert.equal(inferPoiCategoryFromName('平井嘉一郎記念図書館'), '図書館');

  assert.deepEqual(classifyOsmPoiTags({ amenity: 'place_of_worship' }), {
    categoryLabel: '名所・寺社',
    priority: 90,
  });
  assert.deepEqual(classifyOsmPoiTags({ historic: 'monument' }), {
    categoryLabel: '名所・寺社',
    priority: 90,
  });
  assert.deepEqual(classifyOsmPoiTags({ tourism: 'attraction' }), {
    categoryLabel: '名所・施設',
    priority: 88,
  });

  const dirUrl = buildGoogleMapsDirectionsUrl({
    lat: 35.03937,
    lng: 135.729243,
    label: '金閣寺',
    placeId: 'ChIJvUbrwCCoAWARX2QiHCsn5A4',
  });
  assert.ok(dirUrl.includes('destination_place_id=ChIJvUbrwCCoAWARX2QiHCsn5A4'));
  assert.ok(dirUrl.includes('destination=35.03937%2C135.729243'));

  const searchUrl = buildGoogleMapsSearchUrl({
    lat: 35.03937,
    lng: 135.729243,
    label: '金閣寺',
    placeId: 'ChIJvUbrwCCoAWARX2QiHCsn5A4',
  });
  assert.ok(searchUrl.includes('query_place_id=ChIJvUbrwCCoAWARX2QiHCsn5A4'));
});

test('Android MapPoiTapPlugin and JS map surfaces wire built-in Google POI click directly end-to-end', () => {
  const poiPluginSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MapPoiTapPlugin.java'),
    'utf8'
  );
  const mainActivitySrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  const adapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/NativeGoogleMapSurface.tsx'), 'utf8');
  const mapChapterSrc = readMapChapterSource();
  const chatPickerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatLocationPicker.tsx'), 'utf8');
  const spotModalsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/KomaNaviSpotMapModals.tsx'), 'utf8');

  assert.ok(poiPluginSrc.includes('@CapacitorPlugin(name = "MapPoiTap")'));
  assert.ok(poiPluginSrc.includes('setOnPoiClickListener'));
  assert.ok(poiPluginSrc.includes('notifyListeners("onPoiClick"'));
  assert.ok(poiPluginSrc.includes('getMapAsync'));

  assert.ok(mainActivitySrc.includes('this.initialPlugins.add(MapPoiTapPlugin.class);'));

  assert.ok(adapterSrc.includes("registerPlugin<MapPoiTapPluginBridge>('MapPoiTap')"));
  assert.ok(adapterSrc.includes("MapPoiTap.addListener('onPoiClick'"));
  assert.ok(adapterSrc.includes('MapPoiTap.attachPoiListener'));

  assert.ok(mapChapterSrc.includes('onPoiClick={(poi) =>'));
  assert.ok(mapChapterSrc.includes('normalizeGooglePoiName(poi.name)'));
  assert.ok(chatPickerSrc.includes('onPoiClick='));
  assert.ok(spotModalsSrc.includes('onPoiClick='));
});

test('Android NativeMapTouchGuard prevents WebView touch freeze and unlocks reliable MapChapter edge swipes', () => {
  const touchGuardSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapTouchGuard.java'),
    'utf8'
  );
  const boundsPluginSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapBoundsPlugin.java'),
    'utf8'
  );
  const mainActivitySrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  const adapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/NativeGoogleMapSurface.tsx'), 'utf8');
  const mapChapterSrc = readMapChapterSource();
  const swipeHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChapterSwipe.ts'), 'utf8');
  const modalPortalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ModalPortal.tsx'), 'utf8');

  // NativeMainThread-only touch guard with ACTION_DOWN single-decision lock, 120ms fail-open timeout, and edge rail bypass
  assert.ok(touchGuardSrc.includes('HIT_TEST_TIMEOUT_MS = 120L'));
  assert.ok(touchGuardSrc.includes('webView.evaluateJavascript'));
  assert.ok(touchGuardSrc.includes('setEdgeSwipeInsetDp'));
  assert.ok(touchGuardSrc.includes('resetActiveGesture'));
  assert.ok(touchGuardSrc.includes('data-map-edge-swipe'));
  assert.ok(boundsPluginSrc.includes('NativeMapTouchGuard.setEdgeSwipeInsetDp'));
  assert.ok(boundsPluginSrc.includes('NativeMapTouchGuard.clearMapConfig'));
  assert.ok(mainActivitySrc.includes('NativeMapTouchGuard.install(getBridge(), webView)'));
  assert.ok(mainActivitySrc.includes('NativeMapTouchGuard.resetActiveGesture()'));

  // CampusMapAdapter disables touch before destroy, explicitly re-enables on mount, and guards visibilitychange
  assert.ok(adapterSrc.includes('await map.disableTouch().catch(() => {});'));
  assert.ok(adapterSrc.includes('await map.enableTouch().catch(() => {});'));
  assert.ok(adapterSrc.includes('void mapToDestroy.disableTouch().catch(() => {});'));
  assert.ok(adapterSrc.includes("edgeSwipeInsetDp: transparencyMode === 'chapter' ? 44 : 0"));
  assert.ok(adapterSrc.includes("document.addEventListener('visibilitychange', syncTouch)"));

  // MapChapter subscribes to global overlays (ModalPortal + useOverlayLock) and widens edge swipe rails to 44px
  assert.ok(mapChapterSrc.includes('subscribeOverlayChange'));
  assert.ok(mapChapterSrc.includes('globalOverlayActive'));
  assert.ok(mapChapterSrc.includes('w-11 z-[415] bg-black/[0.001]'));
  assert.ok(modalPortalSrc.includes('notifyOverlayDomChange'));

  // useChapterSwipe uses time-bounded click suppression, resets on blur/visibilitychange/overlayBlocked, and responsive mapEdge thresholds
  assert.ok(swipeHookSrc.includes('suppressClickUntilRef'));
  assert.ok(!swipeHookSrc.includes('didSwipeDragRef'));
  assert.ok(swipeHookSrc.includes("window.addEventListener('blur', handleInterrupt)"));
  assert.ok(swipeHookSrc.includes('st.mapEdge ? Math.max(56, frameW * 0.17)'));
  assert.ok(swipeHookSrc.includes('st.mapEdge ? 24 : 20'));
});

test('listCampusPlacesByCategory and campus-scoped searchCampusNearbyPlaces fall back to Nominatim bounded=1 when Overpass fails', async () => {
  const komaba = [35.6605, 139.6851];
  clearCampusBuildingCacheForTests();
  const originalFetch = globalThis.fetch;
  const nominatimUrls = [];

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('overpass')) {
      return new Response('<html>406 Not Acceptable</html>', { status: 406 });
    }
    nominatimUrls.push(url);
    return new Response(
      JSON.stringify([
        {
          place_id: 901,
          name: 'イタリアントマト',
          display_name: 'イタリアントマト, 駒場三丁目, 目黒区, 東京都',
          category: 'amenity',
          type: 'cafe',
          lat: '35.6594',
          lon: '139.6863',
        },
        {
          place_id: 902,
          name: 'Far Away Cafe',
          display_name: 'Far Away Cafe, Manila, Philippines',
          category: 'amenity',
          type: 'cafe',
          lat: '14.5995',
          lon: '120.9842',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const catResults = await listCampusPlacesByCategory('cafeteria', komaba, 500);
    assert.ok(catResults.length >= 1);
    assert.equal(catResults[0].name, 'イタリアントマト');
    assert.ok(catResults.every((r) => r.distanceMeters <= 500));
    assert.ok(nominatimUrls.some((u) => u.includes('bounded=1')));

    nominatimUrls.length = 0;
    const scopedSearch = await searchCampusNearbyPlaces('カフェ', komaba, { maxRadiusMeters: 500 });
    assert.equal(scopedSearch.length, 1);
    assert.equal(scopedSearch[0].name, 'イタリアントマト');
    assert.ok(nominatimUrls.every((u) => u.includes('bounded=1')));
  } finally {
    globalThis.fetch = originalFetch;
    clearCampusBuildingCacheForTests();
  }
});

test('native map snapshot cache and chapter slide bus coordinate clean chapter transitions', async () => {
  clearNativeMapSnapshotsForTests();
  setNativeMapChapterSliding(false);

  const keyA = buildNativeMapSnapshotKey([35.03241, 135.72432], 500);
  const keyB = buildNativeMapSnapshotKey([34.98111, 135.96321], 1000);
  assert.equal(keyA, '35.0324:135.7243:500');
  assert.equal(getCachedNativeMapSnapshot(keyA), '');

  setCachedNativeMapSnapshot(keyA, 'data:image/jpeg;base64,AAA=');
  assert.equal(getCachedNativeMapSnapshot(keyA), 'data:image/jpeg;base64,AAA=');
  assert.equal(getCachedNativeMapSnapshot(keyB, false), '');
  assert.equal(getCachedNativeMapSnapshot(keyB, true), 'data:image/jpeg;base64,AAA=');

  // Ignores non-data-image URLs
  setCachedNativeMapSnapshot(keyB, 'https://example.com/not-data.jpg');
  assert.equal(getCachedNativeMapSnapshot(keyB, false), '');

  const events = [];
  const unsubscribe = subscribeNativeMapChapterSliding((sliding) => {
    events.push(sliding);
  });
  setNativeMapChapterSliding(true);
  assert.equal(getNativeMapChapterSliding(), true);

  let idleResolved = false;
  const idlePromise = waitForNativeChapterSlideIdle(250).then(() => {
    idleResolved = true;
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(idleResolved, false);

  setNativeMapChapterSliding(false);
  await idlePromise;
  assert.equal(idleResolved, true);
  assert.deepEqual(events, [true, false]);

  unsubscribe();
  clearNativeMapSnapshotsForTests();
});

test('native Android snapshot bridge, proguard keep rules, swipe hook, and CampusMapAdapter snapshot overlay are wired', () => {
  const boundsPluginSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapBoundsPlugin.java'),
    'utf8'
  );
  const touchGuardSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapTouchGuard.java'),
    'utf8'
  );
  const proguardSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/proguard-rules.pro'),
    'utf8'
  );
  const swipeHookSrc = fs.readFileSync(
    path.join(repoRoot, 'src/hooks/useChapterSwipe.ts'),
    'utf8'
  );
  const adapterSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'),
    'utf8'
  ) + fs.readFileSync(path.join(repoRoot, 'src/components/map/NativeGoogleMapSurface.tsx'), 'utf8');

  // Android native plugin exposes visibility toggle, warm pause/resume, instant spring-back, snappy zoom, and snapshot capture
  assert.ok(boundsPluginSrc.includes('public void setMapVisible(PluginCall call)'));
  assert.ok(boundsPluginSrc.includes('public void waitForMapLoaded(PluginCall call)'));
  assert.ok(boundsPluginSrc.includes('public void captureSnapshot(PluginCall call)'));
  assert.ok(boundsPluginSrc.includes('public void zoomBySnappy(PluginCall call)'));
  assert.ok(boundsPluginSrc.includes('public static void onGestureReleased('));
  assert.ok(boundsPluginSrc.includes('setTiltGesturesEnabled(false)'));
  assert.ok(boundsPluginSrc.includes('setRotateGesturesEnabled(false)'));
  assert.ok(boundsPluginSrc.includes('googleMap.snapshot('));
  assert.ok(boundsPluginSrc.includes('setOnMapLoadedCallback'));

  // MainActivity pre-warms Google Maps LATEST renderer on app start
  const mainActivitySrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivitySrc.includes('MapsInitializer.initialize('));
  assert.ok(mainActivitySrc.includes('MapsInitializer.Renderer.LATEST'));

  // Touch guard skips hidden native map views and triggers instant native spring-back on ACTION_UP
  assert.ok(touchGuardSrc.includes('container.getVisibility() != View.VISIBLE'));
  assert.ok(touchGuardSrc.includes('targetMapView.isShown()'));
  assert.ok(touchGuardSrc.includes('NativeMapBoundsPlugin.onGestureReleased('));
  assert.ok(touchGuardSrc.includes('NativeMapBoundsPlugin.onGestureStarted('));

  // ProGuard keeps GoogleMap snapshot & map-loaded callback interfaces
  assert.ok(proguardSrc.includes('GoogleMap$SnapshotReadyCallback'));
  assert.ok(proguardSrc.includes('GoogleMap$OnMapLoadedCallback'));

  // Chapter swipe hook drives zero-rerender bus; CampusMapAdapter waits for idle, hides MapView, and overlays snapshot img
  assert.ok(swipeHookSrc.includes('setNativeMapChapterSliding'));
  assert.ok(swipeHookSrc.includes('beginChapterSlide('));
  assert.ok(adapterSrc.includes('subscribeNativeMapChapterSliding'));
  assert.ok(adapterSrc.includes('subscribeNativeMapModalActive'));
  assert.ok(adapterSrc.includes('waitForNativeChapterSlideIdle'));
  assert.ok(adapterSrc.includes('waitForNativeMapLoaded'));
  assert.ok(adapterSrc.includes('setNativeMapVisible'));
  assert.ok(adapterSrc.includes('captureNativeMapSnapshot'));
  assert.ok(adapterSrc.includes('showSnapshotCover'));
});

test('chat attachments keep a clipped map while standalone meetup modals support native transparency', () => {
  clearNativeMapTransparencyForTests();
  const modalEvents = [];
  const unsubscribe = subscribeNativeMapModalActive((active) => modalEvents.push(active));
  try {
    assert.equal(isNativeMapModalActive(), false);
    acquireNativeMapTransparency('chapter_1', 'chapter');
    assert.equal(isNativeMapModalActive(), false);
    assert.deepEqual(modalEvents, []);

    acquireNativeMapTransparency('chat_modal_1', 'modal');
    assert.equal(isNativeMapModalActive(), true);
    assert.deepEqual(modalEvents, [true]);

    releaseNativeMapTransparency('chat_modal_1');
    assert.equal(isNativeMapModalActive(), false);
    assert.deepEqual(modalEvents, [true, false]);
  } finally {
    unsubscribe();
    clearNativeMapTransparencyForTests();
  }

  const locationPickerSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/chat/ChatLocationPicker.tsx'),
    'utf8'
  );
  const chatOverlaysSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/chat/ChatThreadOverlays.tsx'),
    'utf8'
  );
  const tgAttachSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/chat/TelegramAttachSheetModal.tsx'),
    'utf8'
  );
  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  const touchGuardSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapTouchGuard.java'),
    'utf8'
  );

  // ChatLocationPicker keeps mapSeedCenterRef stable across GPS resolve, sizes map with absolute inset-0, and reports engine
  assert.ok(locationPickerSrc.includes('mapSeedCenterRef'));
  assert.ok(locationPickerSrc.includes('onEngineChange={handleEngineChange}'));
  assert.ok(locationPickerSrc.includes('className="absolute inset-0"'));
  assert.ok(locationPickerSrc.includes("isNativeMap ? '!bg-transparent' : ''"));

  assert.ok(locationPickerSrc.includes('resolveConfiguredMapProvider()'));
  assert.ok(locationPickerSrc.includes("const provider: MapProvider = 'osm';"));
  assert.ok(locationPickerSrc.includes('provider={provider}'));
  assert.ok(locationPickerSrc.includes('data-native-map-sheet'));
  assert.ok(chatOverlaysSrc.includes('isNativeLocationAttach'));
  assert.ok(tgAttachSrc.includes('isNativeLocationAttach'));
  assert.ok(chatOverlaysSrc.includes('data-native-map-scope'));
  assert.ok(tgAttachSrc.includes('data-native-map-scope'));
  assert.ok(chatOverlaysSrc.includes('isNativeMapPicker'));
  assert.ok(chatOverlaysSrc.includes('isNativeMeetupViewer'));
  assert.ok(tgAttachSrc.includes("getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[70]')"));

  // globals.css makes .kn-location transparent in native modal mode and layers map tools/results above Leaflet panes
  assert.ok(cssSrc.includes('html.kn-native-map-active[data-native-map-mode="modal"] .kn-location'));
  assert.ok(cssSrc.includes('.kn-map-tools { position:absolute; right:10px; top:10px; z-index:410;'));
  assert.ok(cssSrc.includes('.kn-map-results { position:absolute; inset:0 0 auto; z-index:425;'));

  // NativeMapTouchGuard permits touches on <capacitor-google-map> inside [data-native-map-modal="true"] modals
  assert.ok(touchGuardSrc.includes('data-native-map-modal=\\"true\\"'));
});

test('map FPS optimizations and full-bleed floating chrome stay intact across native and Leaflet maps', () => {
  const touchGuardSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapTouchGuard.java'),
    'utf8'
  );
  const nativeSurfaceSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/map/NativeGoogleMapSurface.tsx'),
    'utf8'
  );
  const leafletSurfaceSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/map/LeafletMapSurface.tsx'),
    'utf8'
  );
  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  const mapCanvasSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/map/MapCanvas.tsx'),
    'utf8'
  );
  const mapChapterViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/map/MapChapterView.tsx'),
    'utf8'
  );

  // NativeMapTouchGuard caches reflection handles and gesture bounds so 60-120Hz ACTION_MOVE avoids reflection stalls
  assert.ok(touchGuardSrc.includes('cachedGetMapBoundsMethod'));
  assert.ok(touchGuardSrc.includes('lockedMapBounds'));
  assert.ok(touchGuardSrc.includes('isLockedMapStillInteractive'));

  // NativeGoogleMapSurface throttles GPU snapshot capture and never captures on every onCameraIdle
  assert.ok(nativeSurfaceSrc.includes('lastSnapshotMetaRef'));
  assert.ok(nativeSurfaceSrc.includes('18_000'));
  assert.ok(nativeSurfaceSrc.includes('nativeGestureActiveRef.current'));
  assert.ok(
    !nativeSurfaceSrc.includes('scheduleSnapshotCapture(180)'),
    'onCameraIdle must not trigger per-pan glReadPixels snapshot stalls'
  );

  // Leaflet batches tile requests until panning settles and avoids per-tile CSS filters.
  assert.ok(leafletSurfaceSrc.includes('preferCanvas: true'));
  assert.ok(leafletSurfaceSrc.includes('keepBuffer: 2'));
  assert.ok(leafletSurfaceSrc.includes('updateWhenIdle: true'));
  assert.ok(!cssSrc.includes('.komanavi-leaflet .leaflet-tile-pane {\n  filter:'));
  assert.ok(cssSrc.includes('html.kn-native-map-active .komanavi-marquee-loop'));

  // Full-bleed map frame floats search + quick categories inside MapCanvas and uses single-row floating bottom docks
  assert.ok(mapCanvasSrc.includes('top-3 inset-x-3 z-[425]'));
  assert.ok(mapCanvasSrc.includes('rounded-full bg-white shadow-[0_4px_16px_rgba(25,31,40,0.12)]'));
  assert.ok(mapCanvasSrc.includes('handleSelectQuickCategory'));
  assert.ok(mapChapterViewSrc.includes('handleSelectQuickCategory,'));
});

test('Google Maps startup pre-warm, 0ms touch fast-path, camera-move detach, and overdraw guards are wired', () => {
  // Off-screen pre-warm rect (Map chapter at 3 * 360 = 1080) normalizes cleanly to x=0
  assert.deepEqual(
    computeNormalizedChapterMapRect(
      { left: 1080, top: 96, right: 1440, bottom: 720, width: 360, height: 624 },
      360,
      800
    ),
    { left: 0, top: 96, width: 360, height: 624 }
  );
  // Already settled on-screen rect keeps exact coordinates
  assert.deepEqual(
    computeNormalizedChapterMapRect(
      { left: 0, top: 96, right: 360, bottom: 720, width: 360, height: 624 },
      360,
      800
    ),
    { left: 0, top: 96, width: 360, height: 624 }
  );
  // Collapsed rect returns null
  assert.equal(
    computeNormalizedChapterMapRect(
      { left: 0, top: 96, right: 0, bottom: 96, width: 0, height: 0 },
      360,
      800
    ),
    null
  );

  // Redundant updateMapBounds guard ignores <= 2px jitter and catches real resizes
  assert.equal(
    hasRectChangedSignificantly(
      { left: 0, top: 96, width: 360, height: 624 },
      { left: 1, top: 97, width: 360, height: 623 },
      2
    ),
    false
  );
  assert.equal(
    hasRectChangedSignificantly(
      { left: 0, top: 96, width: 360, height: 624 },
      { left: 0, top: 96, width: 360, height: 590 },
      2
    ),
    true
  );

  const boundsPluginSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapBoundsPlugin.java'),
    'utf8'
  );
  const touchGuardSrc = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/NativeMapTouchGuard.java'),
    'utf8'
  );
  const nativeSurfaceSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/map/NativeGoogleMapSurface.tsx'),
    'utf8'
  );
  const viewportSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/HomeChapterViewport.tsx'),
    'utf8'
  );
  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');

  // Android native FPS & 0ms touch fast-path
  assert.ok(boundsPluginSrc.includes('googleMap.setOnCameraMoveListener(null);'));
  assert.ok(boundsPluginSrc.includes('public void setObstacleRects(PluginCall call)'));
  assert.ok(touchGuardSrc.includes('hitsAnyObstacle'));
  assert.ok(touchGuardSrc.includes('mapObstacleRectsCss'));

  // Background pre-warm, obstacle sync, bounds dedup, and inactive sibling chapter overdraw suppression
  assert.ok(nativeSurfaceSrc.includes('CHAPTER_MAP_PREWARM_DELAY_MS'));
  assert.ok(nativeSurfaceSrc.includes('setNativeMapObstacleRects'));
  assert.ok(nativeSurfaceSrc.includes('hasRectChangedSignificantly'));
  assert.ok(viewportSrc.includes('data-chapter-active={activeChapter === 3'));
  assert.ok(cssSrc.includes('data-native-map-sliding="true"'));
  assert.ok(cssSrc.includes('.komanavi-chapter-slide[data-chapter-active="false"]'));
});
