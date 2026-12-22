import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_VIEWPORT_MODE,
  TABLET_LANDSCAPE_MIN_PX,
  TABLET_PORTRAIT_MIN_PX,
  resolveViewportMode,
} from '../viewportMode.ts';

test('resolveViewportMode classifies mobile, tablet portrait, and tablet landscape breakpoints', () => {
  assert.equal(TABLET_PORTRAIT_MIN_PX, 768);
  assert.equal(TABLET_LANDSCAPE_MIN_PX, 1024);

  assert.deepEqual(resolveViewportMode(360), {
    isMobile: true,
    isTabletPortrait: false,
    isTabletLandscape: false,
    isTablet: false,
  });
  assert.deepEqual(resolveViewportMode(767), DEFAULT_VIEWPORT_MODE);

  assert.deepEqual(resolveViewportMode(768), {
    isMobile: false,
    isTabletPortrait: true,
    isTabletLandscape: false,
    isTablet: true,
  });
  assert.deepEqual(resolveViewportMode(1023), {
    isMobile: false,
    isTabletPortrait: true,
    isTabletLandscape: false,
    isTablet: true,
  });

  assert.deepEqual(resolveViewportMode(1024), {
    isMobile: false,
    isTabletPortrait: false,
    isTabletLandscape: true,
    isTablet: true,
  });
  assert.deepEqual(resolveViewportMode(1440), {
    isMobile: false,
    isTabletPortrait: false,
    isTabletLandscape: true,
    isTablet: true,
  });

  // Safe fallback for invalid widths during SSR/static export
  assert.deepEqual(resolveViewportMode(Number.NaN), DEFAULT_VIEWPORT_MODE);
  assert.deepEqual(resolveViewportMode(-100), DEFAULT_VIEWPORT_MODE);
});
