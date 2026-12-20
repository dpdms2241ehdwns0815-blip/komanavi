import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildExternalMapUrl,
  encodeFleaSpotFallback,
  formatCoordsSummary,
  formatFleaPriceLabel,
  formatWorldwideDistanceLabel,
  normalizeFleaPrice,
  normalizeWorldCoordinates,
  parseFleaSpotValue,
  resolveDefaultMapCenterFromCampuses,
} from '../fleaMeetupSpot.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('normalizeWorldCoordinates handles global coordinates and wraps antimeridian longitudes', () => {
  assert.deepEqual(normalizeWorldCoordinates(35.681236, 139.767125), {
    lat: 35.681236,
    lng: 139.767125,
  });
  assert.deepEqual(normalizeWorldCoordinates(40.758, -73.9855), {
    lat: 40.758,
    lng: -73.9855,
  });
  assert.deepEqual(normalizeWorldCoordinates(51.5074, -0.1278), {
    lat: 51.5074,
    lng: -0.1278,
  });
  assert.deepEqual(normalizeWorldCoordinates(-33.8688, 151.2093), {
    lat: -33.8688,
    lng: 151.2093,
  });
  // Wrapped longitude across +-180
  assert.deepEqual(normalizeWorldCoordinates(35.0, 195.0), {
    lat: 35,
    lng: -165,
  });
  assert.deepEqual(normalizeWorldCoordinates(35.0, -195.0), {
    lat: 35,
    lng: 165,
  });
  // Clamped latitude within WebMercator bounds
  assert.equal(normalizeWorldCoordinates(90, 0)?.lat, 85.0511);
  assert.equal(normalizeWorldCoordinates(Number.NaN, 135), null);
});

test('formatWorldwideDistanceLabel scales cleanly from campus meters to intercontinental km', () => {
  assert.equal(formatWorldwideDistanceLabel(320), '約320m');
  assert.equal(formatWorldwideDistanceLabel(12460), '約12.5km');
  assert.equal(formatWorldwideDistanceLabel(9560123), '約9,560km');
  assert.equal(formatWorldwideDistanceLabel(-1), '');
});

test('encodeFleaSpotFallback and parseFleaSpotValue preserve worldwide coordinates across DB and legacy text', () => {
  const encoded = encodeFleaSpotFallback("King's Cross Station", { lat: 51.5308, lng: -0.1238 });
  assert.equal(encoded, "[FLEA_SPOT|King's Cross Station|51.530800|-0.123800]");

  const parsedFromFallback = parseFleaSpotValue(encoded);
  assert.equal(parsedFromFallback.label, "King's Cross Station");
  assert.deepEqual(parsedFromFallback.coords, { lat: 51.5308, lng: -0.1238 });

  const parsedFromColumns = parseFleaSpotValue('Times Square', 40.758, -73.9855);
  assert.equal(parsedFromColumns.label, 'Times Square');
  assert.deepEqual(parsedFromColumns.coords, { lat: 40.758, lng: -73.9855 });

  const parsedLegacy = parseFleaSpotValue('正門前');
  assert.equal(parsedLegacy.label, '正門前');
  assert.equal(parsedLegacy.coords, null);

  assert.equal(formatCoordsSummary(parsedFromColumns.coords), '40.75800, -73.98550');
});

test('normalizeFleaPrice, formatFleaPriceLabel, and flea spot fallback preserve price with or without coordinates', () => {
  assert.equal(normalizeFleaPrice(''), null);
  assert.equal(normalizeFleaPrice('０'), 0);
  assert.equal(normalizeFleaPrice('¥1,500'), 1500);
  assert.equal(normalizeFleaPrice('１２００円'), 1200);
  assert.equal(normalizeFleaPrice(2500000), 999999);
  assert.equal(formatFleaPriceLabel(0), '無料');
  assert.equal(formatFleaPriceLabel(0, { detail: true }), '無料（¥0）');
  assert.equal(formatFleaPriceLabel(1500), '¥1,500');
  assert.equal(formatFleaPriceLabel(null), null);

  const encodedNoCoords = encodeFleaSpotFallback('正門前', null, 1000);
  assert.equal(encodedNoCoords, '[FLEA_SPOT|正門前|||p=1000]');
  assert.deepEqual(parseFleaSpotValue(encodedNoCoords), {
    label: '正門前',
    coords: null,
    price: 1000,
  });

  const encodedWithCoordsAndFree = encodeFleaSpotFallback('図書館1F', { lat: 35.0324, lng: 135.7243 }, 0);
  assert.equal(encodedWithCoordsAndFree, '[FLEA_SPOT|図書館1F|35.032400|135.724300|p=0]');
  assert.deepEqual(parseFleaSpotValue(encodedWithCoordsAndFree), {
    label: '図書館1F',
    coords: { lat: 35.0324, lng: 135.7243 },
    price: 0,
  });

  // Explicit DB column price overrides fallback
  assert.equal(parseFleaSpotValue('正門前', null, null, 2000).price, 2000);
});

test('resolveDefaultMapCenterFromCampuses selects explicit, assigned, first campus, or global fallback', () => {
  const campuses = [
    { code: 'kinugasa', name: '衣笠', center: [35.0324, 135.7243] },
    { code: 'bkc', name: 'BKC', center: [34.982, 135.963] },
  ];
  assert.deepEqual(resolveDefaultMapCenterFromCampuses(campuses, 'BKC', [35.7126, 139.7619]), [35.7126, 139.7619]);
  assert.deepEqual(resolveDefaultMapCenterFromCampuses(campuses, 'BKC'), [34.982, 135.963]);
  assert.deepEqual(resolveDefaultMapCenterFromCampuses(campuses, '未知'), [35.0324, 135.7243]);
  assert.deepEqual(resolveDefaultMapCenterFromCampuses([], undefined), [35.681236, 139.767125]);
});

test('buildExternalMapUrl generates valid worldwide Google Maps URL in Node/non-iOS runtime', () => {
  const url = buildExternalMapUrl(48.85837, 2.294481, 'Eiffel Tower');
  assert.equal(url, 'https://www.google.com/maps/search/?api=1&query=48.85837,2.294481');
});

test('HomeBoardChapter and KomaNaviSpotMapModals wire worldwide Furima map picker & viewer without invalid Tailwind syntax', () => {
  const boardSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardSrc = boardSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardPostCreateOverlay.tsx'), 'utf8');
  const modalsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/KomaNaviSpotMapModals.tsx'), 'utf8');
  const adapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/map/CampusMapAdapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/LeafletMapSurface.tsx'), 'utf8');
  const invalidVarOpacity = /var\(--kn-[^)]+\)\//;

  assert.ok(boardSrc.includes('KomaNaviSpotPickerModal'));
  assert.ok(boardSrc.includes('KomaNaviSpotViewerModal'));
  assert.ok(modalsSrc.includes('searchCampusNearbyPlaces'));
  assert.ok(modalsSrc.includes('reverseGeocodeWorldwide'));
  assert.ok(adapterSrc.includes('worldCopyJump'));

  // Picker/viewer must render as fixed fullscreen above fullscreen board compose (z-[110]) without drag-sheet resizing and pass radiusMeters={0}
  assert.ok(modalsSrc.includes('fixed inset-0 z-[110] flex flex-col'));
  assert.ok(!modalsSrc.includes('useExpandableSheet'));
  assert.ok(modalsSrc.includes('radiusMeters={0}'));
  assert.ok(!modalsSrc.includes('radiusMeters={1000}'));

  // CampusMapAdapter allows global zoom out and skips bounds/radius circle in freeZoom mode
  assert.ok(adapterSrc.includes('const minAllowedZoom = isFreeZoom ? 2 : startZoom;'));
  assert.ok(adapterSrc.includes('maxBounds: isFreeZoom ? undefined : campusBounds'));

  // Dedicated Flea composer places title, price, and description above handover spot row
  const fleaEditorIdx = boardSrc.indexOf('data-editor="flea"');
  const titleIdx = boardSrc.indexOf('aria-label="タイトル"', fleaEditorIdx);
  const priceIdx = boardSrc.indexOf('aria-label="価格"', fleaEditorIdx);
  const bodyIdx = boardSrc.indexOf('ariaLabel="本文"', fleaEditorIdx);
  const spotIdx = boardSrc.indexOf('手渡し場所', fleaEditorIdx);
  assert.ok(fleaEditorIdx > 0 && titleIdx > fleaEditorIdx && priceIdx > titleIdx && bodyIdx > priceIdx && spotIdx > bodyIdx);
  assert.ok(!boardSrc.includes('fleaSpotEditorOpen'));

  for (const [name, src] of [
    ['HomeBoardChapter.tsx', boardSrc],
    ['KomaNaviSpotMapModals.tsx', modalsSrc],
    ['CampusMapAdapter.tsx', adapterSrc],
  ]) {
    assert.equal(invalidVarOpacity.test(src), false, `Invalid Tailwind var opacity in ${name}`);
  }
});
