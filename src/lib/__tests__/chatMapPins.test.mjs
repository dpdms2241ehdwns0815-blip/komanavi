import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chatMapPinId,
  consumePendingChatMapPinFocus,
  getVisibleCampusPins,
  peekPendingChatMapPinFocus,
  requestFocusChatMapPin,
} from '../chatMapPins.ts';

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

test('chat map focus queue stores and consumes the requested pin and campus', () => {
  requestFocusChatMapPin({ pinId: savedPin.id, campus: '衣笠' });
  assert.deepEqual(peekPendingChatMapPinFocus(), { pinId: savedPin.id, campus: '衣笠' });
  assert.equal(consumePendingChatMapPinFocus('mp_promoted_other'), null);
  assert.deepEqual(consumePendingChatMapPinFocus(savedPin.id), { pinId: savedPin.id, campus: '衣笠' });
  assert.equal(peekPendingChatMapPinFocus(), null);
});
