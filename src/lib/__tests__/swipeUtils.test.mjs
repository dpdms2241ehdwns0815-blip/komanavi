import test from 'node:test';
import assert from 'node:assert/strict';

const {
  classifySwipeLock,
  expandableDragY,
  resolveDefaultCloseThresholdPx,
  resolveExpandableSheetAction,
  resolveFullscreenDirectClosePx,
  shouldCloseSwipe,
  swipeVelocity,
} = await import('../swipeUtils.ts');

test('swipe lock keeps the original distance, direction, and edge boundaries', () => {
  assert.equal(classifySwipeLock(0, 11, true, false, 0), 'pending');
  assert.equal(classifySwipeLock(0, 12, true, false, 0), 'pulldown');
  assert.equal(classifySwipeLock(15, 10, true, true, 0), null);
  assert.equal(classifySwipeLock(16, 10, false, true, 43), 'edgeswipe');
  assert.equal(classifySwipeLock(16, 10, false, true, 44), null);
});

test('swipe close preserves strict distance and flick thresholds', () => {
  assert.equal(swipeVelocity(42, 100, 100), 42);
  assert.equal(shouldCloseSwipe('pulldown', true, false, 0, 80, 0, 1000, 80), false);
  assert.equal(shouldCloseSwipe('pulldown', true, false, 0, 81, 0, 1000, 80), true);
  assert.equal(shouldCloseSwipe('edgeswipe', true, false, 43, 0, 0, 100, 80), true);
  assert.equal(shouldCloseSwipe('edgeswipe', true, true, 100, 0, 0, 10, 80), false);
});

test('expandable sheet thresholds and damping preserve state transitions', () => {
  assert.equal(resolveDefaultCloseThresholdPx(0), 76);
  assert.equal(resolveDefaultCloseThresholdPx(200), 48);
  assert.equal(resolveFullscreenDirectClosePx(500), 240);
  assert.equal(resolveFullscreenDirectClosePx(800), 336);
  assert.equal(expandableDragY(-100, 80, 'default'), -84);
  assert.equal(expandableDragY(-100, 80, 'fullscreen'), 0);
  assert.equal(resolveExpandableSheetAction('default', -36, -36, 0, 76, 240), 'expand');
  assert.equal(resolveExpandableSheetAction('default', 76, 76, 0, 76, 240), 'close');
  assert.equal(resolveExpandableSheetAction('fullscreen', 56, 56, 0, 76, 240), 'collapse');
  assert.equal(resolveExpandableSheetAction('fullscreen', 240, 240, 0, 76, 240), 'close');
});
