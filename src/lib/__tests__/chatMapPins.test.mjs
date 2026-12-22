import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatMapPinId, getVisibleCampusPins } from '../chatMapPins.ts';

const savedPin = { id: chatMapPinId('peer') };
const legacySavedPin = { id: 'mp_promoted_previous' };
const demoPin = { id: 'mp_demo_1' };
const livePin = { id: 'live_peer' };

test('saved chat pins remain visible alongside real-time pins', () => {
  assert.deepEqual(
    getVisibleCampusPins([demoPin, savedPin, legacySavedPin], [livePin], false, true),
    [savedPin, legacySavedPin, livePin],
  );
});

test('sharing off keeps saved pins and hides live pins, while guests see neither', () => {
  assert.deepEqual(
    getVisibleCampusPins([savedPin, demoPin], [livePin], false, false),
    [savedPin],
  );
  assert.deepEqual(getVisibleCampusPins([savedPin], [livePin], true, true), []);
});
