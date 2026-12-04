import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectCommunitySafetyViolation,
  isProhibitedPurposeLabel,
} from '../communitySafety.ts';
import { verifyTurnstileToken } from '../../../workers/media-api/src/turnstile.ts';

describe('Phase A3 Community Safety & Non-Dating Compliance', () => {
  it('blocks compensated dating, sexual solicitation, and commercial scams', () => {
    const cases = [
      'パパ活してくれる人探してます',
      '援助交際・割り切り希望',
      '今夜ワンナイトしませんか',
      'スマホだけで月収50万円確実に稼げる副業です',
      '投資グループ招待します！',
    ];
    for (const txt of cases) {
      const res = detectCommunitySafetyViolation(txt);
      assert.equal(res.ok, false, `Expected block for: ${txt}`);
      assert.equal(res.severity, 'block');
    }
  });

  it('warns on premature external contact in early chat while allowing healthy campus study messages', () => {
    const early = detectCommunitySafetyViolation('よかったらLINE ID教えて！', { isEarlyChat: true });
    assert.equal(early.ok, false);
    assert.equal(early.severity, 'warn');
    assert.equal(early.category, 'external_contact');

    const okStudy = detectCommunitySafetyViolation(
      '水曜3限の空きコマに中央図書館で憲法の試験勉強しませんか？',
      { isEarlyChat: true }
    );
    assert.equal(okStudy.ok, true);
    assert.equal(okStudy.severity, 'none');
  });

  it('rejects romantic purpose labels and permits campus study/friend badges', () => {
    assert.equal(isProhibitedPurposeLabel('恋活・マッチング'), true);
    assert.equal(isProhibitedPurposeLabel('ゼミ・研究仲間'), false);
    assert.equal(isProhibitedPurposeLabel('テスト勉強仲間'), false);
    assert.equal(isProhibitedPurposeLabel('空きコマ雑談'), false);
  });

  it('verifies zero romantic badges and zero opposite-sex gender filter remain in source files', () => {
    const root = path.resolve(import.meta.dirname, '..', '..', '..');
    const constantsSrc = fs.readFileSync(path.join(root, 'src/data/constants.ts'), 'utf8');
    const typesSrc = fs.readFileSync(path.join(root, 'src/types/komanavi.ts'), 'utf8');
    const drawerSrc = fs.readFileSync(path.join(root, 'src/components/koma/KomaFilterDrawer.tsx'), 'utf8');
    const chapterSrc = fs.readFileSync(path.join(root, 'src/components/KomaTomoChapter.tsx'), 'utf8');

    assert.doesNotMatch(constantsSrc, /恋活・マッチング/);
    assert.doesNotMatch(typesSrc, /恋活・マッチング/);
    assert.doesNotMatch(drawerSrc, /filterGender/);
    assert.doesNotMatch(chapterSrc, /filterGender/);
  });
});

describe('Phase A3 Cloudflare Turnstile Server Verification', () => {
  it('bypasses safely only when TURNSTILE_SECRET_KEY is unset', async () => {
    const res = await verifyTurnstileToken({ token: '', secretKey: '' });
    assert.equal(res.ok, true);
    assert.equal(res.bypassed, true);
  });

  it('fails closed when secret is configured and token is missing', async () => {
    const res = await verifyTurnstileToken({ token: '', secretKey: 'secret_live_key' });
    assert.equal(res.ok, false);
    assert.equal(res.error, 'TURNSTILE_TOKEN_MISSING');
  });

  it('validates siteverify success, action match, and failure codes', async () => {
    const okRes = await verifyTurnstileToken({
      token: 'valid_token',
      secretKey: 'secret_live_key',
      expectedAction: 'auth_otp',
      fetcher: async () =>
        new Response(JSON.stringify({ success: true, action: 'auth_otp', hostname: 'komanavi.app' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.hostname, 'komanavi.app');

    const mismatchRes = await verifyTurnstileToken({
      token: 'valid_token',
      secretKey: 'secret_live_key',
      expectedAction: 'auth_otp',
      fetcher: async () =>
        new Response(JSON.stringify({ success: true, action: 'other_action' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(mismatchRes.ok, false);
    assert.equal(mismatchRes.error, 'TURNSTILE_ACTION_MISMATCH');

    const failRes = await verifyTurnstileToken({
      token: 'bad_token',
      secretKey: 'secret_live_key',
      fetcher: async () =>
        new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.error, 'invalid-input-response');
  });
});
