import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  openExternalMapUrl,
} from '../externalMapLinks.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('buildGoogleMapsDirectionsUrl prioritizes valid coordinates and defaults travelmode to walking', () => {
  const urlStr = buildGoogleMapsDirectionsUrl({
    lat: 35.6601234,
    lng: 139.6852346,
    label: '東京大学 駒場キャンパス',
  });
  assert.ok(urlStr.startsWith('https://www.google.com/maps/dir/?api=1'));
  const parsed = new URL(urlStr);
  assert.equal(parsed.searchParams.get('api'), '1');
  assert.equal(parsed.searchParams.get('destination'), '35.660123,139.685235');
  assert.equal(parsed.searchParams.get('travelmode'), 'walking');
});

test('buildGoogleMapsDirectionsUrl encodes place name fallback and supports transit travelmode', () => {
  const label = '駒場東大前駅 東口';
  const urlStr = buildGoogleMapsDirectionsUrl({
    label,
    travelMode: 'transit',
  });
  assert.equal(
    urlStr,
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(label)}&travelmode=transit`
  );
  const parsed = new URL(urlStr);
  assert.equal(parsed.searchParams.get('api'), '1');
  assert.equal(parsed.searchParams.get('destination'), label);
  assert.equal(parsed.searchParams.get('travelmode'), 'transit');
});

test('buildGoogleMapsDirectionsUrl falls back to label when coordinates are invalid and returns empty when empty', () => {
  const urlWithBadCoords = buildGoogleMapsDirectionsUrl({
    lat: Number.NaN,
    lng: 139.7,
    label: '本郷三丁目駅',
  });
  const parsed = new URL(urlWithBadCoords);
  assert.equal(parsed.searchParams.get('destination'), '本郷三丁目駅');
  assert.equal(parsed.searchParams.get('travelmode'), 'walking');

  assert.equal(buildGoogleMapsDirectionsUrl({ lat: 95, lng: 139.7 }), '');
  assert.equal(buildGoogleMapsDirectionsUrl({ label: '   ' }), '');
});

test('buildGoogleMapsSearchUrl generates free official search/pin URLs for coords and text queries', () => {
  const coordSearch = buildGoogleMapsSearchUrl({
    lat: 35.712678,
    lng: 139.761989,
    query: '東京大学 赤門',
  });
  assert.equal(
    coordSearch,
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('35.712678,139.761989')}`
  );

  const textSearch = buildGoogleMapsSearchUrl({
    query: '渋谷駅 ハチ公口',
  });
  assert.equal(
    textSearch,
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('渋谷駅 ハチ公口')}`
  );
  assert.equal(buildGoogleMapsSearchUrl({}), '');
});

test('openExternalMapUrl opens only valid https URLs with noopener,noreferrer without mutating location.href', () => {
  const calls = [];
  const originalWindow = globalThis.window;
  const fakeLocation = { href: 'https://www.komanavi.app/map' };
  globalThis.window = {
    location: fakeLocation,
    open(url, target, features) {
      calls.push({ url, target, features });
      return null;
    },
  };

  try {
    assert.equal(openExternalMapUrl(''), false);
    assert.equal(openExternalMapUrl('javascript:alert(1)'), false);
    assert.equal(openExternalMapUrl('http://example.com'), false);

    const targetUrl = 'https://www.google.com/maps/dir/?api=1&destination=35.660123%2C139.685235&travelmode=walking';
    assert.equal(openExternalMapUrl(targetUrl), true);
    assert.deepEqual(calls, [
      {
        url: targetUrl,
        target: '_blank',
        features: 'noopener,noreferrer',
      },
    ]);
    assert.equal(fakeLocation.href, 'https://www.komanavi.app/map');
  } finally {
    globalThis.window = originalWindow;
  }
});

test('MapChapter, KomaNaviSpotMapModals, and RichChatThreadView wire externalMapLinks cleanly', () => {
  const chapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8');
  const chapterViewSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/MapChapterView.tsx'), 'utf8');
  assert.ok(chapterSrc.includes('<MapChapterView') && chapterViewSrc.includes('<MapCanvas'), 'MapChapter must render MapCanvas through MapChapterView');
  const mapSrc = `${chapterSrc}\n${chapterViewSrc}\n${fs.readFileSync(path.join(repoRoot, 'src/components/map/MapCanvas.tsx'), 'utf8')}`;
  const modalsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/KomaNaviSpotMapModals.tsx'), 'utf8');
  const chatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const chatOverlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatThreadOverlays.tsx'), 'utf8');
  const invalidVarOpacity = /var\(--kn-[^)]+\)\//;

  assert.ok(mapSrc.includes('buildGoogleMapsDirectionsUrl'));
  assert.ok(mapSrc.includes('openExternalMapUrl'));
  assert.ok(mapSrc.includes('Google マップで経路案内'));
  assert.ok(modalsSrc.includes('buildGoogleMapsDirectionsUrl'));
  assert.ok(modalsSrc.includes('経路案内'));
  assert.ok(chatSrc.includes('<ChatThreadOverlays'));
  assert.ok(chatOverlaysSrc.includes('buildGoogleMapsDirectionsUrl'));
  assert.ok(chatOverlaysSrc.includes('地図アプリで開く'));
  assert.equal(invalidVarOpacity.test(mapSrc), false, 'Invalid Tailwind var opacity in MapChapter.tsx');
  assert.equal(invalidVarOpacity.test(modalsSrc), false, 'Invalid Tailwind var opacity in KomaNaviSpotMapModals.tsx');
});
