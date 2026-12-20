import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('statusNoteTimer computes real-time 12h countdown, sub-minute formatting, and auto-expiration', async () => {
  const {
    STATUS_NOTE_DURATION_MINUTES,
    STATUS_NOTE_DURATION_MS,
    createStatusNoteExpiresAt,
    computeStatusNoteRemainingDetails,
    computeStatusNoteRemainingMinutes,
    formatStatusNoteRemainingLabel,
    resolveMyStatusNoteState,
    ensureFriendNotesExpiresAt,
    reconcileFriendNotesWithClock,
    getNextStatusNoteTickDelayMs,
  } = await import('../statusNoteTimer.ts');

  assert.equal(STATUS_NOTE_DURATION_MINUTES, 720);
  assert.equal(STATUS_NOTE_DURATION_MS, 12 * 3_600_000);

  const t0 = Date.UTC(2026, 11, 9, 10, 0, 0);
  const expiresAt = createStatusNoteExpiresAt(t0);
  assert.equal(Date.parse(expiresAt) - t0, STATUS_NOTE_DURATION_MS);

  // At creation: 720m (12h)
  assert.equal(computeStatusNoteRemainingMinutes(expiresAt, 0, t0), 720);
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0), '残り12h');
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0, { unitStyle: 'ja' }), '残り 12時間');

  // After 1 minute: 719m (11h59m) -> hours-only until 0h59m
  assert.equal(computeStatusNoteRemainingMinutes(expiresAt, 0, t0 + 60_000), 719);
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0 + 60_000), '残り11h');
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0 + 60_000, { unitStyle: 'ja' }), '残り 11時間');

  // At 1h00m (60m left): still hours-only (`1h` / `1時間`)
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0 + (720 - 60) * 60_000), '残り1h');
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0 + (720 - 60) * 60_000, { unitStyle: 'ja' }), '残り 1時間');

  // Starting from 0h59m (59m left) -> switches to minutes
  assert.equal(computeStatusNoteRemainingMinutes(expiresAt, 0, t0 + (720 - 59) * 60_000), 59);
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0 + (720 - 59) * 60_000), '残り59m');
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, t0 + (720 - 59) * 60_000, { unitStyle: 'ja' }), '残り 59分');

  // In final hour (9m left compact soon badge)
  assert.equal(computeStatusNoteRemainingMinutes(expiresAt, 0, t0 + (720 - 9) * 60_000), 9);
  assert.equal(
    formatStatusNoteRemainingLabel(expiresAt, 0, t0 + (720 - 9) * 60_000, { compactSoon: true }),
    '残9m'
  );

  // Inside final minute (42.4s left): shows seconds cleanly
  const lastMinuteMs = t0 + 720 * 60_000 - 42_400;
  const subMinDetails = computeStatusNoteRemainingDetails(expiresAt, 0, lastMinuteMs);
  assert.equal(subMinDetails.expired, false);
  assert.equal(subMinDetails.remainingMin, 1);
  assert.equal(subMinDetails.remainingSec, 42);
  assert.equal(formatStatusNoteRemainingLabel(expiresAt, 0, lastMinuteMs), '残り42s');
  assert.equal(
    formatStatusNoteRemainingLabel(expiresAt, 0, lastMinuteMs, { compactSoon: true }),
    '残42s'
  );
  assert.equal(
    formatStatusNoteRemainingLabel(expiresAt, 0, lastMinuteMs, { unitStyle: 'ja' }),
    '残り 42秒'
  );

  // At expiration (after 12h): clears myNote automatically
  const expiredState = resolveMyStatusNoteState(
    { myNote: '図書館2F', myNoteRemaining: 1, myNoteExpiresAt: expiresAt },
    t0 + 720 * 60_000
  );
  assert.deepEqual(expiredState, {
    myNote: '',
    myNoteRemaining: 0,
    myNoteExpiresAt: null,
  });

  // Legacy hydration without myNoteExpiresAt backfills a real deadline
  const legacyResolved = resolveMyStatusNoteState(
    { myNote: '3限空きコマ', myNoteRemaining: 54, myNoteExpiresAt: null },
    t0
  );
  assert.equal(legacyResolved.myNote, '3限空きコマ');
  assert.equal(legacyResolved.myNoteRemaining, 54);
  assert.equal(Date.parse(legacyResolved.myNoteExpiresAt) - t0, 54 * 60_000);

  // Friend notes countdown and drop expired entries
  const seeded = ensureFriendNotesExpiresAt(
    [
      { id: 'fn1', threadId: 'dm1', name: 'はるか', doodleIdx: 1, text: 'ランチ', remaining: 5, unread: true },
      { id: 'fn2', threadId: 'dm2', name: 'けんじ', doodleIdx: 2, text: '課題', remaining: 20, unread: false },
    ],
    t0
  );
  assert.equal(seeded.length, 2);
  assert.ok(seeded[0].expiresAt && seeded[1].expiresAt);

  const after6Min = reconcileFriendNotesWithClock(seeded, t0 + 6 * 60_000);
  assert.equal(after6Min.length, 1);
  assert.equal(after6Min[0].id, 'fn2');
  assert.equal(after6Min[0].remaining, 14);

  // Next tick delay aligns to the earliest upcoming minute boundary
  const delayAt20s = getNextStatusNoteTickDelayMs(expiresAt, after6Min, t0 + 20_000);
  assert.equal(delayAt20s, 40_050);

  const delayInFinalMinute = getNextStatusNoteTickDelayMs(expiresAt, [], t0 + 720 * 60_000 - 12_000);
  assert.equal(delayInFinalMinute, 12_050);
});

test('stored notes expire for compatibility without exposing status messages in the inbox or map', () => {
  const storeSrc = fs.readFileSync(path.join(repoRoot, 'src/stores/communityFeedStore.ts'), 'utf8');
  assert.ok(storeSrc.includes('myNoteExpiresAt'));
  assert.ok(storeSrc.includes('setMyNoteExpiresAt'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  assert.ok(pageSrc.includes('resolveMyStatusNoteState'));
  assert.ok(pageSrc.includes('reconcileFriendNotesWithClock'));
  assert.ok(pageSrc.includes('getNextStatusNoteTickDelayMs'));
  assert.ok(!pageSrc.includes('onUpdateMyNote='));

  const messagesSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8');
  assert.doesNotMatch(messagesSrc, /tutorial-my-note|hasSubMinuteNote|editingNote|activeViewingNote/);

  const mapSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8');
  assert.doesNotMatch(mapSrc, /findFriendMemoText|myStatusText/);

  const liveSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveSocialService.ts'), 'utf8');
  assert.ok(liveSrc.includes('fetchMyStatusNoteRemote'));
  assert.ok(liveSrc.includes('expiresAt: n.expires_at'));
});
