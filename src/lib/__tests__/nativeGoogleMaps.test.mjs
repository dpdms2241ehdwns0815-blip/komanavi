import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  acquireNativeMapTransparency,
  buildNativeGoogleMapCreateConfig,
  canUseNativeGoogleMaps,
  clearNativeMapTransparencyForTests,
  getNativeMapTransparencyState,
  isRectSettledOnScreen,
  isValidGoogleMapsApiKey,
  releaseNativeMapTransparency,
  resolveNativeGoogleMapsApiKey,
} from '../nativeGoogleMaps.ts';
import { clampCoordinateToRadius, computeRadiusBoundingBox, distanceMetersBetween } from '../geo.ts';
import {
  clearCampusBuildingCacheForTests,
  findCachedCampusBuildingAt,
  listCampusPlacesByCategory,
  matchNearestBuildingPoi,
  parseOverpassBuildingPois,
  searchCampusNearbyPlaces,
  searchCachedCampusPois,
  seedCampusBuildingCacheForTests,
} from '../campusPlaceSearch.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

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
  const adapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'), 'utf8');
  const modalsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/KomaNaviSpotMapModals.tsx'), 'utf8');
  const mapChapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8');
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
  const adapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'), 'utf8');
  const mapChapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8');

  assert.ok(adapterSrc.includes('nativeMinZoomRef'));
  assert.ok(adapterSrc.includes('clampCoordinateToRadius'));
  assert.ok(adapterSrc.includes('maxBoundsViscosity: isFreeZoom ? 0 : 1.0'));
  assert.ok(adapterSrc.includes('pickerLabel'));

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
