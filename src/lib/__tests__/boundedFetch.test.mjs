import test from 'node:test';
import assert from 'node:assert/strict';
import { readBoundedBytes, isTrustedImageUrl, isPublicAddress } from '../../../supabase/functions/_shared/boundedFetch.ts';

test('stream byte limits work without content-length and cancel at the first excess chunk', async () => {
  let cancelled = false, pulls = 0;
  const body = new ReadableStream({ pull(c) { pulls++; c.enqueue(new Uint8Array(5)); }, cancel() { cancelled = true; } });
  await assert.rejects(readBoundedBytes(new Response(body), 9), /RESPONSE_TOO_LARGE/);
  assert.equal(cancelled, true);
  assert.ok(pulls <= 3);
  assert.equal((await readBoundedBytes(new Response(new Uint8Array(9)), 9)).length, 9);
  await assert.rejects(readBoundedBytes(new Response(new Uint8Array(10), { headers: { 'content-length': '10' } }), 9), /RESPONSE_TOO_LARGE/);
});

test('OCR accepts only exact configured HTTPS DNS hosts and rejects private/IP-literal URLs', () => {
  const allowed = ['media.komanavi.app'];
  assert.equal(isTrustedImageUrl('https://media.komanavi.app/fixture.webp', allowed), true);
  for (const url of ['http://media.komanavi.app/x', 'https://media.komanavi.app.evil.example/x',
    'https://127.1/x', 'https://[::1]/x', 'https://[::ffff:127.0.0.1]/x',
    'https://user:pass@media.komanavi.app/x', 'https://media.komanavi.app:444/x']) {
    assert.equal(isTrustedImageUrl(url, allowed), false);
  }
  assert.equal(isTrustedImageUrl('https://media.komanavi.app/x', []), false);
  for (const ip of ['127.0.0.2', '10.1.2.3', '172.31.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(ip), false);
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});
