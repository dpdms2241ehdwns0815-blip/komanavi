import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSesSnsWebhookPayload, isSnsUrl } from '../src/sesWebhook.ts';
import { parseDeleteObjectsResult, deleteR2ObjectsViaS3 } from '../src/r2Presign.ts';
import { detectImageMime, validateUploadedObject } from '../src/uploadValidation.ts';
import { runWeeklyMediaCleanup } from '../src/cleanup.ts';
import { validatePresignPayload } from '../src/index.ts';
import { verifyTurnstileToken } from '../src/turnstile.ts';
import { signedEnvelope, certFetcher, testTopic } from './snsTestHelper.mjs';

test('SNS verifies RSA signatures v1/v2, optional subject and confirmation; rejects tampering and missing topic', async () => {
  for (const version of ['1', '2']) {
    const envelope = signedEnvelope({ Subject: 'fixture' }, version);
    assert.equal((await parseSesSnsWebhookPayload(JSON.stringify(envelope), testTopic, certFetcher)).ok, true);
    envelope.Message = '{"tampered":true}';
    assert.equal((await parseSesSnsWebhookPayload(JSON.stringify(envelope), testTopic, certFetcher)).status, 403);
  }
  const confirm = signedEnvelope({ Type: 'SubscriptionConfirmation', Token: 'test-token', SubscribeURL: 'https://sns.ap-northeast-1.amazonaws.com/?Action=ConfirmSubscription' });
  assert.equal((await parseSesSnsWebhookPayload(JSON.stringify(confirm), testTopic, certFetcher)).kind, 'subscription_confirmation');
  for (const url of ['https://sns.evil.example/x.pem', 'http://sns.us-east-1.amazonaws.com/x.pem', 'https://sns.us-east-1.amazonaws.com.evil.example/x.pem', 'https://user@sns.us-east-1.amazonaws.com/x.pem']) {
    assert.equal(isSnsUrl(url), false);
    const envelope = signedEnvelope({ SigningCertURL: url });
    assert.equal((await parseSesSnsWebhookPayload(JSON.stringify(envelope), testTopic, () => assert.fail('unsafe fetch'))).ok, false);
  }
  assert.equal((await parseSesSnsWebhookPayload(JSON.stringify(signedEnvelope()), undefined, certFetcher)).status, 503);
  assert.equal((await parseSesSnsWebhookPayload(JSON.stringify({ Type: 'Notification', TopicArn: testTopic }), testTopic, certFetcher)).status, 403);
});

test('SNS persists only bounded diagnostic status and classification values', async () => {
  const raw = signedEnvelope({ Message: JSON.stringify({ notificationType: 'Bounce', bounce: {
    bounceType: 'Permanent', bounceSubType: 'sensitive arbitrary provider response',
    bouncedRecipients: [{ emailAddress: 'fixture@example.org', diagnosticCode: 'private diagnostic', status: '5.1.1' }],
  } }) });
  const result = await parseSesSnsWebhookPayload(JSON.stringify(raw), testTopic, certFetcher);
  assert.equal(result.ok, true);
  assert.equal(result.suppressions[0].diagnosticCode, '5.1.1');
  assert.equal(result.suppressions[0].subType, 'other');
});

const webp = new Uint8Array([82,73,70,70,4,0,0,0,87,69,66,80]);
test('upload verification checks actual metadata, declared size, magic bytes and cap', async () => {
  const object = { body: webp, size: webp.length, httpMetadata: { contentType: 'image/webp' } };
  assert.equal(await validateUploadedObject(object, 'image/webp', 12, 12), true);
  assert.equal(await validateUploadedObject(object, 'image/jpeg', 12, 12), false);
  assert.equal(await validateUploadedObject(object, 'image/webp', 13, 20), false);
  assert.equal(await validateUploadedObject(object, 'image/webp', 12, 11), false);
  assert.equal(await validateUploadedObject({ ...object, body: new Uint8Array(12) }, 'image/webp', 12, 12), false);
  assert.equal(await validateUploadedObject(null, 'image/webp', 12, 12), false);
  assert.equal(detectImageMime(new Uint8Array([255,216,255])), 'image/jpeg');
  assert.equal(detectImageMime(new Uint8Array([137,80,78,71,13,10,26,10])), 'image/png');
  assert.equal(detectImageMime(new Uint8Array([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0])), 'image/heic');
  let cancelled = false;
  const stream = new ReadableStream({ start(c) { c.enqueue(webp); }, cancel() { cancelled = true; } });
  assert.equal(await validateUploadedObject({ ...object, body: stream }, 'image/webp', 12, 12), true);
  assert.equal(cancelled, true);
});

test('presign enforces exact Standard/HD/Thumbnail boundaries and main/thumb dimensions (640px non-avatar, 160px avatar)', () => {
  const base = { purpose: 'board', mode: 'standard', contentType: 'image/webp', sha256: 'a'.repeat(64) };
  for (const [mode, cap] of [['standard', 409600], ['hd', 1572864]]) {
    assert.equal(validatePresignPayload({ ...base, mode, bytes: cap, thumbBytes: 98304, thumbWidth: 640, thumbHeight: 480 }).ok, true);
    assert.equal(validatePresignPayload({ ...base, mode, bytes: cap + 1 }).ok, false);
    assert.equal(validatePresignPayload({ ...base, mode, bytes: cap, thumbBytes: 98305 }).ok, false);
  }
  assert.equal(validatePresignPayload({ ...base, bytes: 12, width: 1601 }).ok, false);
  assert.equal(validatePresignPayload({ ...base, bytes: 12, thumbBytes: 1024, thumbWidth: 640, thumbHeight: 640 }).ok, true);
  assert.equal(validatePresignPayload({ ...base, bytes: 12, thumbBytes: 1024, thumbWidth: 641, thumbHeight: 480 }).ok, false);
  assert.equal(validatePresignPayload({ ...base, purpose: 'chat', threadId: 'room_1', bytes: 12, thumbBytes: 1024, thumbWidth: 640, thumbHeight: 640 }).ok, true);
  assert.equal(validatePresignPayload({ ...base, purpose: 'course_note', bytes: 12, thumbBytes: 1024, thumbWidth: 640, thumbHeight: 640 }).ok, true);
  assert.equal(validatePresignPayload({ ...base, purpose: 'avatar', bytes: 12, thumbBytes: 1024, thumbWidth: 160, thumbHeight: 160 }).ok, true);
  assert.equal(validatePresignPayload({ ...base, purpose: 'avatar', bytes: 12, thumbBytes: 1024, thumbWidth: 161, thumbHeight: 160 }).ok, false);
});

test('DeleteObjects parses explicit success, errors, missing results and escaped keys', async () => {
  const xml = '<DeleteResult><Deleted><Key>a&amp;b</Key></Deleted><Error><Key>failed</Key><Code>AccessDenied</Code></Error></DeleteResult>';
  assert.deepEqual(parseDeleteObjectsResult(xml, ['a&b', 'failed', 'missing']), { deletedKeys: ['a&b'], failedKeys: ['failed', 'missing'] });
  const result = await deleteR2ObjectsViaS3({ accountId: 'fixture', accessKeyId: 'fixture', secretAccessKey: 'fixture', bucket: 'fixture', keys: ['a&b', 'failed'],
    fetcher: async (_url, options) => { assert.match(options.body, /<Quiet>false<\/Quiet>/); return new Response(xml); } });
  assert.equal(result.deletedCount, 1);
  assert.deepEqual(result.failedKeys, ['failed']);
});

test('cleanup leaves a partial object pair queued and completes only fully deleted rows', async () => {
  let purged = [], dequeued = [];
  const env = { R2_ACCOUNT_ID: 'fixture', R2_ACCESS_KEY_ID: 'fixture', R2_SECRET_ACCESS_KEY: 'fixture', R2_BUCKET_MEDIA: 'fixture' };
  const store = {
    listOrphanAndDeletedAssets: async () => [{ id: 'asset', bucket_kind: 'public', object_key: 'ok', thumb_key: null, created_at: '2026-01-01' }],
    listQueuedAccountPurges: async () => [{ id: 'partial', bucket_type: 'public', object_key: 'ok', thumb_key: 'failed', created_at: '2026-01-01' }],
    markAssetsPurged: async (ids) => { purged = ids; }, deleteQueuedAccountPurges: async (ids) => { dequeued = ids; },
  };
  const summary = await runWeeklyMediaCleanup(env, store, { fetcher: async () => new Response('<DeleteResult><Deleted><Key>ok</Key></Deleted><Error><Key>failed</Key></Error></DeleteResult>') });
  assert.deepEqual(purged, ['asset']); assert.deepEqual(dequeued, []);
  assert.equal(summary.failureCount, 1);
});

test('Worker Turnstile rejects missing action, wrong hostname and implicit bypass', async () => {
  assert.equal((await verifyTurnstileToken({})).ok, false);
  const base = { token: 'fixture', secretKey: 'fixture', expectedAction: 'upload', allowedHostnames: ['komanavi.app'] };
  for (const payload of [{ success: true, hostname: 'komanavi.app' }, { success: true, hostname: 'evil.example', action: 'upload' }]) {
    assert.equal((await verifyTurnstileToken({ ...base, fetcher: async () => Response.json(payload) })).ok, false);
  }
  assert.equal((await verifyTurnstileToken({ ...base, fetcher: async () => Response.json({ success: true, hostname: 'KOMANAVI.APP.', action: 'upload' }) })).ok, true);
});
