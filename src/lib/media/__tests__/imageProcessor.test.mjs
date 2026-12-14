import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MEDIA_TIER_SPEC,
  buildAdaptiveSchedule,
  computeScaledDimensions,
  computeSha256Hex,
  enqueueImageTask,
  isAllowedDedupScope,
  resolveTierSpec,
  uploadWithExponentialBackoff,
} from '../imageProcessor.ts';

describe('Phase A1 Client 2-Tier WebP Image Processor', () => {
  it('enforces exact tier byte caps and maxSide specs', () => {
    assert.equal(MEDIA_TIER_SPEC.avatar.allowHd, false);
    assert.equal(MEDIA_TIER_SPEC.avatar.standard.maxSide, 800);
    assert.equal(MEDIA_TIER_SPEC.avatar.standard.hardCapBytes, 122_880);
    assert.equal(MEDIA_TIER_SPEC.avatar.thumb.maxSide, 160);
    assert.equal(MEDIA_TIER_SPEC.avatar.thumb.hardCapBytes, 25_600);

    for (const [purpose, standardCap, thumbMaxSide, thumbCap] of [
      ['board', 409_600, 640, 98_304],
      ['chat', 409_600, 640, 98_304],
      ['course_note', 409_600, 640, 98_304],
    ]) {
      const policy = MEDIA_TIER_SPEC[purpose];
      assert.equal(policy.allowHd, true);
      assert.equal(policy.standard.maxSide, 1600);
      assert.equal(policy.standard.hardCapBytes, standardCap);
      assert.equal(policy.hd.maxSide, 2560);
      assert.equal(policy.hd.hardCapBytes, 1_572_864);
      assert.equal(policy.thumb.maxSide, thumbMaxSide);
      assert.equal(policy.thumb.hardCapBytes, thumbCap);
    }
  });

  it('rejects HD mode for avatar while allowing standard & HD for board/chat/course_note', () => {
    assert.throws(
      () => resolveTierSpec('avatar', 'hd'),
      /INVALID_MODE_FOR_PURPOSE:avatar:hd/
    );
    assert.equal(resolveTierSpec('avatar', 'standard').hardCapBytes, 122_880);
    assert.equal(resolveTierSpec('board', 'hd').hardCapBytes, 1_572_864);
    assert.equal(resolveTierSpec('chat', 'hd').maxSide, 2560);
    assert.equal(resolveTierSpec('course_note', 'standard').maxSide, 1600);
  });

  it('builds adaptive convergence schedule (-0.06 quality x3 then -15% maxSide x1)', () => {
    const steps = buildAdaptiveSchedule(MEDIA_TIER_SPEC.board.standard);
    assert.equal(steps.length, 5);
    assert.deepEqual(
      steps.map((s) => [s.maxSide, s.quality]),
      [
        [1600, 0.86],
        [1600, 0.8],
        [1600, 0.74],
        [1600, 0.68],
        [1360, 0.68],
      ]
    );
  });

  it('restricts SHA-256 deduplication scope strictly (never cross-user for chat/avatar)', () => {
    assert.equal(isAllowedDedupScope('avatar', true), true);
    assert.equal(isAllowedDedupScope('avatar', false), false);
    assert.equal(isAllowedDedupScope('chat', true), true);
    assert.equal(isAllowedDedupScope('chat', false), false);
    assert.equal(isAllowedDedupScope('board', false), true);
    assert.equal(isAllowedDedupScope('course_note', false), true);
  });

  it('computes scaled dimensions preserving aspect ratio without upscaling', () => {
    assert.deepEqual(computeScaledDimensions(4000, 3000, 1200), { width: 1200, height: 900 });
    assert.deepEqual(computeScaledDimensions(3000, 4000, 1920), { width: 1440, height: 1920 });
    assert.deepEqual(computeScaledDimensions(640, 480, 1200), { width: 640, height: 480 });
  });

  it('computes deterministic SHA-256 hex digest', async () => {
    const bytes = new TextEncoder().encode('komanavi-phase-a1');
    const hex = await computeSha256Hex(bytes);
    assert.match(hex, /^[a-f0-9]{64}$/);
    const hex2 = await computeSha256Hex(bytes);
    assert.equal(hex, hex2);
  });

  it('bounds concurrent image decoding tasks to prevent 48MP HEIC OOM', async () => {
    let active = 0;
    let peak = 0;
    const jobs = Array.from({ length: 6 }, (_, i) =>
      enqueueImageTask(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
        return i;
      })
    );
    const results = await Promise.all(jobs);
    assert.deepEqual(results, [0, 1, 2, 3, 4, 5]);
    assert.ok(peak <= 2, `Expected peak concurrency <= 2, got ${peak}`);
  });

  it('retries transient upload errors up to 2 times and aborts immediately on non-retryable errors', async () => {
    let attempts = 0;
    const okResult = await uploadWithExponentialBackoff(
      async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('NETWORK_TIMEOUT');
        return 'UPLOADED';
      },
      { maxRetries: 2, baseDelayMs: 5 }
    );
    assert.equal(okResult, 'UPLOADED');
    assert.equal(attempts, 3);

    let badAttempts = 0;
    await assert.rejects(
      () =>
        uploadWithExponentialBackoff(
          async () => {
            badAttempts += 1;
            const err = new Error('HTTP_400');
            err.nonRetryable = true;
            throw err;
          },
          {
            maxRetries: 2,
            baseDelayMs: 5,
            shouldRetry: (err) => !err?.nonRetryable,
          }
        ),
      /HTTP_400/
    );
    assert.equal(badAttempts, 1);
  });
});
