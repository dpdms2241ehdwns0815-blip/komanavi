import test from 'node:test';
import assert from 'node:assert/strict';
import { getInitialSetupDoneKey, isInitialSetupDone, markInitialSetupDone, clearInitialSetupDone } from '../initialSetupState.ts';

test('setup completion survives email-to-user-ID restoration without affecting other accounts', () => {
  const values = new Map();
  const previous = globalThis.window;
  globalThis.window = { localStorage: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } };
  try {
    // Legacy installs saved under an email before auth finished restoring.
    values.set(getInitialSetupDoneKey('student@example.ac.jp'), 'true');
    assert.equal(isInitialSetupDone('user-123', ['student@example.ac.jp']), true);
    assert.equal(isInitialSetupDone('user-123'), true);
    assert.equal(isInitialSetupDone('another-user', ['other@example.ac.jp']), false);
    clearInitialSetupDone('user-123', ['student@example.ac.jp']);
    assert.equal(isInitialSetupDone('user-123', ['student@example.ac.jp']), false);
    markInitialSetupDone('user-123', ['student@example.ac.jp']);
    assert.equal(isInitialSetupDone('student@example.ac.jp'), true);
    assert.equal(isInitialSetupDone('guest_device'), false);
    markInitialSetupDone('guest_device');
    assert.equal(isInitialSetupDone('guest_device'), true);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
