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
  isValidGoogleMapsApiKey,
  releaseNativeMapTransparency,
  resolveNativeGoogleMapsApiKey,
} from '../nativeGoogleMaps.ts';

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
});
