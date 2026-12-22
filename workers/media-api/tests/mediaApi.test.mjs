import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createMediaApiHandler, createSupabaseRestMediaStore, validatePresignPayload } from '../src/index.ts';
import { clearJwksCacheForTests } from '../src/jwks.ts';
import { UserUploadRateLimiter } from '../src/rateLimit.ts';
import { chunkKeysForDelete } from '../src/r2Presign.ts';
import { runWeeklyMediaCleanup } from '../src/cleanup.ts';

describe('shared media upload rate limiter', () => {
  it('uses atomic hourly and daily RPC buckets', async () => {
    const calls = [];
    const limiter = new UserUploadRateLimiter(async (...args) => {
      calls.push(args);
      return { allowed: true, count: calls.length };
    });
    const result = await limiter.checkAndConsume('user-uuid');
    assert.equal(result.allowed, true);
    assert.deepEqual(calls, [
      ['media_upload:user-uuid:hour', 30, 3600],
      ['media_upload:user-uuid:day', 100, 86400],
    ]);
  });

  it('fails closed when the rate limit RPC is unavailable', async () => {
    const limiter = new UserUploadRateLimiter(async () => {
      throw new Error('offline');
    });
    const result = await limiter.checkAndConsume('user-uuid');
    assert.equal(result.allowed, false);
    assert.equal(result.available, false);
  });
});

function toBase64Url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signEs256Jwt(privateKey, kid, payload) {
  const header = { alg: 'ES256', typ: 'JWT', kid };
  const h = toBase64Url(JSON.stringify(header));
  const p = toBase64Url(JSON.stringify(payload));
  const data = new TextEncoder().encode(`${h}.${p}`);
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    data
  );
  return `${h}.${p}.${toBase64Url(sig)}`;
}

const VALID_SHA256 = 'a'.repeat(64);
const ISSUER = 'https://test-proj.supabase.co/auth/v1';
const JWKS_URL = `${ISSUER}/.well-known/jwks.json`;

describe('Phase A1 Cloudflare Workers Media API & Cron', () => {
  let keyPair;
  let publicJwk;
  const kid = 'test-p256-key-1';

  before(async () => {
    clearJwksCacheForTests();
    keyPair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
    publicJwk.kid = kid;
    publicJwk.alg = 'ES256';
    publicJwk.use = 'sig';
  });

  function createHarness() {
    const assets = new Map();
    const privateObjects = new Map();
    const deletedPublicKeys = [];
    const deletedPrivateKeys = [];
    const threadMembers = new Map([
      ['thread_alpha', new Set(['user_1', 'user_2'])],
    ]);

    const env = {
      SUPABASE_URL: 'https://test-proj.supabase.co',
      SUPABASE_JWKS_URL: JWKS_URL,
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
      R2_ACCOUNT_ID: 'acc123456',
      R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
      R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
      R2_BUCKET_MEDIA: 'komanavi-media',
      R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
      R2_PUBLIC_MEDIA_URL: 'https://media.komanavi.test',
      ALLOWED_ORIGINS: 'http://localhost:3000',
      R2_MEDIA: {
        async get() {
          return null;
        },
        async delete(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          deletedPublicKeys.push(...list);
        },
      },
      R2_CHAT_PRIVATE: {
        async get(key) {
          return privateObjects.get(key) ?? null;
        },
        async delete(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          deletedPrivateKeys.push(...list);
        },
      },
    };

    const store = {
      async findReusableAsset({ ownerId, purpose, mode, sha256 }) {
        if (purpose === 'board' || purpose === 'course_note') return null;
        for (const a of assets.values()) {
          if (a.status !== 'attached') continue;
          if (a.sha256 !== sha256 || a.purpose !== purpose || a.mode !== mode) continue;
          if (a.owner_id === ownerId) {
            return a;
          }
        }
        return null;
      },
      async insertPendingAsset(row) {
        const id = crypto.randomUUID();
        const full = { ...row, id, created_at: new Date().toISOString() };
        assets.set(id, full);
        return full;
      },
      async confirmAsset(assetId, ownerId) {
        const a = assets.get(assetId);
        if (!a || a.owner_id !== ownerId || a.status !== 'pending') return false;
        a.status = 'attached';
        return true;
      },
      async getPendingAsset(assetId, ownerId) {
        const asset = assets.get(assetId);
        return asset?.owner_id === ownerId && asset.status === 'pending' ? asset : null;
      },
      async markAssetDeleted(assetId, ownerId) {
        const a = assets.get(assetId);
        if (!a || a.owner_id !== ownerId) return false;
        a.status = 'deleted';
        return true;
      },
      async isThreadParticipant(threadId, userId) {
        return threadMembers.get(threadId)?.has(userId) ?? false;
      },
      async listOrphanAndDeletedAssets(cutoffIso, limit) {
        return Array.from(assets.values())
          .filter(
            (a) =>
              a.status === 'deleted' ||
              (a.status === 'pending' && a.created_at < cutoffIso)
          )
          .slice(0, limit);
      },
      async markAssetsPurged(ids) {
        for (const id of ids) {
          const a = assets.get(id);
          if (a) a.status = 'purged';
        }
      },
    };

    const rateBuckets = new Map();
    const rateLimiter = new UserUploadRateLimiter(async (key, maxHits) => {
      const count = (rateBuckets.get(key) ?? 0) + 1;
      rateBuckets.set(key, count);
      return { allowed: count <= maxHits, count, retry_after_sec: 60 };
    });
    const fetcher = async (url) => {
      if (String(url) === JWKS_URL) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    };

    const worker = createMediaApiHandler({
      rateLimiter,
      fetcher,
      storeFactory: () => store,
    });

    return { env, store, worker, assets, privateObjects, deletedPublicKeys, deletedPrivateKeys, threadMembers };
  }

  it('confirms only validated R2 uploads and deletes mismatched main or thumbnail objects', async () => {
    const { env, worker, assets, privateObjects, deletedPrivateKeys } = createHarness();
    const token = await signEs256Jwt(keyPair.privateKey, kid, { sub: 'user_1', iss: ISSUER, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 300 });
    const webp = new Uint8Array([82,73,70,70,4,0,0,0,87,69,66,80]);
    const request = (id) => worker.fetch(new Request('https://worker.test/media/confirm', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ assetId: id }),
    }), env);
    for (const variant of ['valid', 'main', 'thumb', 'size', 'missing']) {
      const id = `asset_${variant}`;
      const main = `chat/thread_alpha/user_1/${id}.webp`, thumb = `${main}_thumb.webp`;
      assets.set(id, { id, owner_id: 'user_1', purpose: 'chat', mode: 'standard', bucket_kind: 'chat_private',
        object_key: main, thumb_key: thumb, bytes: 12, content_type: 'image/webp', thumb_bytes: 12, thumb_content_type: 'image/webp',
        thread_id: 'thread_alpha', status: 'pending' });
      const object = (valid) => ({ body: valid ? webp : new Uint8Array(12), size: 12, httpMetadata: { contentType: 'image/webp' } });
      if (variant !== 'missing') privateObjects.set(main, { ...object(variant !== 'main'), ...(variant === 'size' ? { size: 13 } : {}) });
      privateObjects.set(thumb, object(variant !== 'thumb'));
      const response = await request(id);
      assert.equal(response.status, variant === 'valid' ? 200 : 400);
      assert.equal(assets.get(id).status, variant === 'valid' ? 'attached' : 'deleted');
      if (variant !== 'valid') assert.ok(deletedPrivateKeys.includes(main) && deletedPrivateKeys.includes(thumb));
    }
    assert.equal((await request('unknown_asset')).status, 404);
  });

  it('verifies Supabase JWKS ECC P-256 JWTs and rejects expired/wrong-aud/tampered tokens', async () => {
    const { env, worker } = createHarness();
    const now = Math.floor(Date.now() / 1000);

    // Expired JWT -> 401
    const expiredJwt = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_1',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now - 120,
    });
    const r1 = await worker.fetch(
      new Request('https://worker.test/media/presign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${expiredJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    assert.equal(r1.status, 401);
    assert.equal((await r1.json()).error, 'JWT_EXPIRED');

    // Wrong audience -> 401
    const wrongAudJwt = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_1',
      iss: ISSUER,
      aud: 'anon',
      exp: now + 300,
    });
    const r2 = await worker.fetch(
      new Request('https://worker.test/media/presign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${wrongAudJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    assert.equal(r2.status, 401);
    assert.equal((await r2.json()).error, 'JWT_INVALID_AUDIENCE');

    // Tampered signature -> 401
    const validJwt = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_1',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });
    const tampered = `${validJwt.slice(0, -4)}AAAA`;
    const r3 = await worker.fetch(
      new Request('https://worker.test/media/presign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tampered}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env
    );
    assert.equal(r3.status, 401);
    assert.equal((await r3.json()).error, 'JWT_INVALID_SIGNATURE');
  });

  it('enforces avatar HD 400 rejection, strict byte caps, and generates SigV4 Presigned PUT (60s)', async () => {
    const { env, worker } = createHarness();
    const now = Math.floor(Date.now() / 1000);
    const jwt = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_1',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });

    const postPresign = (payload) =>
      worker.fetch(
        new Request('https://worker.test/media/presign', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        env
      );

    // avatar + hd -> 400
    const rAvatarHd = await postPresign({
      purpose: 'avatar',
      mode: 'hd',
      contentType: 'image/webp',
      bytes: 80_000,
      sha256: VALID_SHA256,
    });
    assert.equal(rAvatarHd.status, 400);
    assert.equal((await rAvatarHd.json()).error, 'AVATAR_HD_NOT_ALLOWED');

    // avatar > 122,880 B -> 400
    const rAvatarCap = await postPresign({
      purpose: 'avatar',
      mode: 'standard',
      contentType: 'image/webp',
      bytes: 122_881,
      sha256: VALID_SHA256,
    });
    assert.equal(rAvatarCap.status, 400);

    // board standard > 409,600 B -> 400
    const rStdCap = await postPresign({
      purpose: 'board',
      mode: 'standard',
      contentType: 'image/webp',
      bytes: 409_601,
      sha256: VALID_SHA256,
    });
    assert.equal(rStdCap.status, 400);

    // board hd > 1,572,864 B -> 400
    const rHdCap = await postPresign({
      purpose: 'board',
      mode: 'hd',
      contentType: 'image/webp',
      bytes: 1_572_865,
      sha256: VALID_SHA256,
    });
    assert.equal(rHdCap.status, 400);

    // Valid board HD upload -> 200 + SigV4 Presigned PUT (60s, content-length & content-type signed)
    const rOk = await postPresign({
      purpose: 'board',
      mode: 'hd',
      contentType: 'image/webp',
      bytes: 1_572_864,
      thumbBytes: 98_304,
      thumbContentType: 'image/webp',
      sha256: VALID_SHA256,
      width: 2560,
      height: 1440,
    });
    assert.equal(rOk.status, 200);
    const body = await rOk.json();
    assert.equal(body.ok, true);
    assert.equal(body.bucketKind, 'public');
    assert.match(body.objectKey, /^board\/\d{4}-\d{2}\/[0-9a-f-]+\.webp$/);
    assert.equal(body.cacheControl, 'public, max-age=31536000, immutable');

    const signedUrl = new URL(body.uploadUrl);
    assert.equal(signedUrl.searchParams.get('X-Amz-Expires'), '60');
    assert.equal(signedUrl.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
    const signedHeaders = signedUrl.searchParams.get('X-Amz-SignedHeaders') ?? '';
    assert.ok(signedHeaders.includes('content-length'));
    assert.ok(signedHeaders.includes('content-type'));
    assert.match(signedUrl.searchParams.get('X-Amz-Signature') ?? '', /^[a-f0-9]{64}$/);
  });

  it('enforces 30/hour rate limit returning HTTP 429 with Retry-After', async () => {
    const { env, worker } = createHarness();
    const now = Math.floor(Date.now() / 1000);
    const jwt = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_rate',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });

    for (let i = 0; i < 30; i++) {
      const resp = await worker.fetch(
        new Request('https://worker.test/media/presign', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            purpose: 'board',
            mode: 'standard',
            contentType: 'image/webp',
            bytes: 12_000,
            sha256: i.toString(16).padStart(64, '0'),
          }),
        }),
        env
      );
      assert.equal(resp.status, 200);
    }

    const r31 = await worker.fetch(
      new Request('https://worker.test/media/presign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purpose: 'board',
          mode: 'standard',
          contentType: 'image/webp',
          bytes: 12_000,
          sha256: 'f'.repeat(64),
        }),
      }),
      env
    );
    assert.equal(r31.status, 429);
    assert.ok(Number(r31.headers.get('Retry-After')) > 0);
  });

  it('isolates private chat media behind GET /media/chat/{key} with participant check & private, no-store', async () => {
    const { env, worker, privateObjects, threadMembers } = createHarness();
    const now = Math.floor(Date.now() / 1000);

    const jwtMember1 = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_1',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });
    const jwtMember2 = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_2',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });
    const jwtOutsider = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_outsider',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });

    const malformed = await worker.fetch(new Request('https://worker.test/media/chat/%E0', {
      headers: { Authorization: `Bearer ${jwtMember1}` },
    }), env);
    assert.equal(malformed.status, 400);

    // Presign chat photo as member 1
    const preResp = await worker.fetch(
      new Request('https://worker.test/media/presign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwtMember1}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purpose: 'chat',
          mode: 'standard',
          contentType: 'image/webp',
          bytes: 45_000,
          sha256: 'b'.repeat(64),
          threadId: 'thread_alpha',
        }),
      }),
      env
    );
    assert.equal(preResp.status, 200);
    const preBody = await preResp.json();
    assert.equal(preBody.bucketKind, 'chat_private');
    assert.equal(preBody.publicUrl, undefined);
    assert.match(preBody.objectKey, /^chat\/thread_alpha\/user_1\/[0-9a-f-]+-[0-9a-f]{16}\.webp$/);

    // Simulate uploaded object in R2_CHAT_PRIVATE
    privateObjects.set(preBody.objectKey, {
      body: new Uint8Array([0x52, 0x49, 0x46, 0x46]),
      httpMetadata: { contentType: 'image/webp' },
    });

    // Participant (user_2) -> 200 + private, no-store
    const okGet = await worker.fetch(
      new Request(`https://worker.test/media/chat/${encodeURIComponent(preBody.objectKey)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${jwtMember2}` },
      }),
      env
    );
    assert.equal(okGet.status, 200);
    assert.equal(okGet.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(okGet.headers.get('Content-Type'), 'image/webp');
    assert.equal((await okGet.arrayBuffer()).byteLength, 4);

    // The original uploader loses access immediately after leaving the room.
    threadMembers.get('thread_alpha')?.delete('user_1');
    const formerMemberGet = await worker.fetch(
      new Request(`https://worker.test/media/chat/${encodeURIComponent(preBody.objectKey)}`, {
        headers: { Authorization: `Bearer ${jwtMember1}` },
      }),
      env
    );
    assert.equal(formerMemberGet.status, 403);

    // Outsider (user_outsider) -> 403
    const forbiddenGet = await worker.fetch(
      new Request(`https://worker.test/media/chat/${encodeURIComponent(preBody.objectKey)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${jwtOutsider}` },
      }),
      env
    );
    assert.equal(forbiddenGet.status, 403);
    assert.equal((await forbiddenGet.json()).error, 'FORBIDDEN_CHAT_MEDIA');
  });

  it('purges >24h pending orphans and deleted objects via scheduled cleanup & chunks >1000 keys', async () => {
    const { env, store, assets, deletedPublicKeys, deletedPrivateKeys } = createHarness();
    const nowMs = Date.now();
    const oldIso = new Date(nowMs - 30 * 3_600_000).toISOString();
    const freshIso = new Date(nowMs - 2 * 3_600_000).toISOString();

    assets.set('a1', {
      id: 'a1',
      owner_id: 'u1',
      purpose: 'board',
      mode: 'standard',
      bucket_kind: 'public',
      object_key: 'board/2026-12/orphan.webp',
      thumb_key: 'board/2026-12/orphan_thumb.webp',
      sha256: '1'.repeat(64),
      bytes: 1000,
      width: 100,
      height: 100,
      status: 'pending',
      thread_id: null,
      created_at: oldIso,
    });
    assets.set('a2', {
      id: 'a2',
      owner_id: 'u1',
      purpose: 'chat',
      mode: 'standard',
      bucket_kind: 'chat_private',
      object_key: 'chat/t1/u1/deleted.webp',
      thumb_key: null,
      sha256: '2'.repeat(64),
      bytes: 1000,
      width: 100,
      height: 100,
      status: 'deleted',
      thread_id: 't1',
      created_at: freshIso,
    });
    assets.set('a3', {
      id: 'a3',
      owner_id: 'u1',
      purpose: 'board',
      mode: 'standard',
      bucket_kind: 'public',
      object_key: 'board/2026-12/recent_pending.webp',
      thumb_key: null,
      sha256: '3'.repeat(64),
      bytes: 1000,
      width: 100,
      height: 100,
      status: 'pending',
      thread_id: null,
      created_at: freshIso,
    });

    const summary = await runWeeklyMediaCleanup(env, store, { nowMs });
    assert.equal(summary.scanned, 2);
    assert.equal(summary.purgedIds, 2);
    assert.deepEqual(deletedPublicKeys, ['board/2026-12/orphan.webp', 'board/2026-12/orphan_thumb.webp']);
    assert.deepEqual(deletedPrivateKeys, ['chat/t1/u1/deleted.webp']);
    assert.equal(assets.get('a1').status, 'purged');
    assert.equal(assets.get('a2').status, 'purged');
    assert.equal(assets.get('a3').status, 'pending'); // fresh pending untouched!

    // Verify batch chunking at 1,000 keys limit
    const bigKeys = Array.from({ length: 1250 }, (_, i) => `board/2026-12/k${i}.webp`);
    const chunks = chunkKeysForDelete(bigKeys, 1000);
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].length, 1000);
    assert.equal(chunks[1].length, 250);
  });

  it('scheduled cleanup logs aggregate counts and last-success time without object paths', async () => {
    const { env } = createHarness();
    const worker = createMediaApiHandler({
      storeFactory: () => ({
        async listOrphanAndDeletedAssets() { return []; },
        async markAssetsPurged() {},
        async listQueuedAccountPurges() { return []; },
        async deleteQueuedAccountPurges() {},
      }),
    });
    const originalInfo = console.info;
    const logLines = [];
    console.info = (line) => logLines.push(String(line));
    try {
      await worker.scheduled({}, env);
    } finally {
      console.info = originalInfo;
    }
    const entry = JSON.parse(logLines[0]);
    assert.equal(entry.processedCount, 0);
    assert.equal(entry.successCount, 0);
    assert.equal(entry.failureCount, 0);
    assert.ok(Number.isFinite(Date.parse(entry.lastSuccessAt)));
    assert.equal(JSON.stringify(entry).includes('storage_path'), false);
    assert.equal(JSON.stringify(entry).includes('user-uuid'), false);
  });

  it('never binds R2_BUCKET_RAW (komanavi-raw-syllabi) in wrangler.toml', () => {
    const wranglerPath = path.resolve(import.meta.dirname, '..', 'wrangler.toml');
    const content = fs.readFileSync(wranglerPath, 'utf8');
    assert.doesNotMatch(content, /bucket_name\s*=\s*"komanavi-raw-syllabi"/);
    assert.match(content, /bucket_name\s*=\s*"komanavi-media"/);
    assert.match(content, /bucket_name\s*=\s*"komanavi-chat-private"/);
  });

  it('allows both canonical production web origins in Worker and local dev configuration', () => {
    const workerDir = path.resolve(import.meta.dirname, '..');
    const productionConfig = fs.readFileSync(path.join(workerDir, 'wrangler.toml'), 'utf8');
    const localExample = fs.readFileSync(path.join(workerDir, '.dev.vars.example'), 'utf8');
    for (const origin of ['https://komanavi.app', 'https://www.komanavi.app']) {
      assert.ok(productionConfig.includes(origin), `Missing ${origin} in Wrangler production configuration`);
      assert.ok(localExample.includes(origin), `Missing ${origin} in local dev vars example`);
    }
  });

  it('never shares board SHA-256 assetId across users or posts so deletion never removes another board image', async () => {
    const { env, worker, assets, deletedPublicKeys } = createHarness();
    const now = Math.floor(Date.now() / 1000);
    const jwtUser1 = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_1',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });
    const jwtUser2 = await signEs256Jwt(keyPair.privateKey, kid, {
      sub: 'user_2',
      iss: ISSUER,
      aud: 'authenticated',
      exp: now + 300,
    });

    const payload = {
      purpose: 'board',
      mode: 'standard',
      contentType: 'image/webp',
      bytes: 24_000,
      sha256: VALID_SHA256,
    };

    const presign1 = await worker.fetch(
      new Request('https://worker.test/media/presign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwtUser1}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      env
    );
    assert.equal(presign1.status, 200);
    const b1 = await presign1.json();
    assert.equal(b1.deduplicated, false);
    assets.get(b1.assetId).status = 'attached';

    // Another user uploading the identical SHA-256 gets a distinct assetId and objectKey
    const presign2 = await worker.fetch(
      new Request('https://worker.test/media/presign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwtUser2}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      env
    );
    assert.equal(presign2.status, 200);
    const b2 = await presign2.json();
    assert.equal(b2.deduplicated, false);
    assert.notEqual(b2.assetId, b1.assetId);
    assert.notEqual(b2.objectKey, b1.objectKey);
    assets.get(b2.assetId).status = 'attached';

    // Deleting user_1's board asset does not mark user_2's asset deleted or delete its objectKey
    const del1 = await worker.fetch(
      new Request('https://worker.test/media/delete', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwtUser1}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: b1.assetId }),
      }),
      env
    );
    assert.equal(del1.status, 200);
    await worker.scheduled({}, env);

    assert.equal(assets.get(b1.assetId).status, 'purged');
    assert.equal(assets.get(b2.assetId).status, 'attached');
    assert.ok(deletedPublicKeys.includes(b1.objectKey));
    assert.equal(deletedPublicKeys.includes(b2.objectKey), false);

    // Default PostgREST store also blocks cross-user / board asset reuse directly
    const restStore = createSupabaseRestMediaStore(
      { SUPABASE_URL: 'https://test-proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test' },
      async () => {
        throw new Error('Should not query media_assets for board dedup');
      }
    );
    assert.equal(
      await restStore.findReusableAsset({
        ownerId: 'user_2',
        purpose: 'board',
        mode: 'standard',
        sha256: VALID_SHA256,
      }),
      null
    );
  });
});

it('scopes chat deduplication to the uploader and target thread', async () => {
  const existing = { id: 'previous-upload', object_key: 'chat/thread_alpha/user_1/previous.webp' };
  const store = createSupabaseRestMediaStore({ SUPABASE_URL: 'https://test-proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test' }, async (url) => {
    const filters = new URL(url).searchParams;
    assert.equal(filters.get('owner_id'), 'eq.user_1');
    return Response.json(filters.get('thread_id') === 'eq.thread_alpha' ? [existing] : []);
  });
  const request = { ownerId: 'user_1', purpose: 'chat', mode: 'standard', sha256: VALID_SHA256 };
  assert.equal(await store.findReusableAsset({ ...request, threadId: 'thread_beta' }), null);
  assert.deepEqual(await store.findReusableAsset({ ...request, threadId: 'thread_alpha' }), existing);
  assert.equal(validatePresignPayload({ ...request, threadId: 'thread_alpha', contentType: 'image/webp', bytes: 5.5 }).ok, false);
});

it('purges media_purge_queue entries across public and private buckets and avoids wildcard CORS fallback', async () => {
  const deletedPublic = [];
  const deletedPrivate = [];
  const deletedQueueIds = [];
  const env = {
    SUPABASE_URL: 'https://test-proj.supabase.co',
    SUPABASE_JWKS_URL: JWKS_URL,
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
    R2_ACCOUNT_ID: 'acc123456',
    R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
    R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
    R2_BUCKET_MEDIA: 'komanavi-media',
    R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
    R2_MEDIA: { async get() { return null; }, async delete(keys) { deletedPublic.push(...keys); } },
    R2_CHAT_PRIVATE: { async get() { return null; }, async delete(keys) { deletedPrivate.push(...keys); } },
  };
  const store = {
    async listOrphanAndDeletedAssets() { return []; },
    async markAssetsPurged() {},
    async listQueuedAccountPurges() {
      return [
        { id: 'q1', object_key: 'avatar/u1/a.webp', thumb_key: 'avatar/u1/a_thumb.webp', bucket_type: 'public', created_at: '2026-12-09T00:00:00Z' },
        { id: 'q2', object_key: 'chat/t1/u1/c.webp', thumb_key: null, bucket_type: 'chat_private', created_at: '2026-12-09T00:00:00Z' },
        { id: 'q3', object_key: 'user_3/intro.m4a', thumb_key: null, bucket_type: 'public', storage_bucket: 'koma-voice-intros', created_at: '2026-12-09T00:00:00Z' },
      ];
    },
    async deleteQueuedAccountPurges(ids) {
      deletedQueueIds.push(...ids);
    },
  };
  const storageDeletes = [];
  const summary = await runWeeklyMediaCleanup(env, store, {
    fetcher: async (url, init) => {
      storageDeletes.push({ url, init });
      return Response.json({});
    },
  });
  assert.equal(summary.queuedPurgedIds, 3);
  assert.ok(summary.maxWaitMs >= 0);
  assert.ok(Number.isFinite(Date.parse(summary.lastSuccessAt)));
  assert.equal(summary.storageObjectsDeleted, 1);
  assert.equal(storageDeletes[0].url, 'https://test-proj.supabase.co/storage/v1/object/koma-voice-intros');
  assert.deepEqual(JSON.parse(storageDeletes[0].init.body), { prefixes: ['user_3/intro.m4a'] });
  assert.deepEqual(deletedPublic, ['avatar/u1/a.webp', 'avatar/u1/a_thumb.webp']);
  assert.deepEqual(deletedPrivate, ['chat/t1/u1/c.webp']);
  assert.deepEqual(deletedQueueIds, ['q1', 'q2', 'q3']);

  const worker = createMediaApiHandler({ storeFactory: () => store });
  const corsRes = await worker.fetch(new Request('https://worker.test/health', { headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(corsRes.headers.get('Access-Control-Allow-Origin'), 'capacitor://localhost');
});

it('keeps account media purge entries queued when storage deletion fails', async () => {
  let queueDeleteCalls = 0;
  const env = {
    SUPABASE_URL: 'https://test-proj.supabase.co',
    SUPABASE_JWKS_URL: JWKS_URL,
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
    R2_ACCOUNT_ID: 'acc123456',
    R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
    R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
    R2_BUCKET_MEDIA: 'komanavi-media',
    R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
    R2_MEDIA: { async get() { return null; }, async delete() { throw new Error('provider response contains no safe details'); } },
    R2_CHAT_PRIVATE: { async get() { return null; }, async delete() {} },
  };
  const store = {
    async listOrphanAndDeletedAssets() { return []; },
    async markAssetsPurged() {},
    async listQueuedAccountPurges() {
      return [{ id: 'queue-row', object_key: 'avatar/u1/photo.webp', thumb_key: null, bucket_type: 'public', created_at: '2026-12-11T00:00:00Z' }];
    },
    async deleteQueuedAccountPurges() { queueDeleteCalls += 1; },
  };

  await assert.rejects(
    () => runWeeklyMediaCleanup(env, store, { nowMs: Date.parse('2026-12-11T01:00:00Z') }),
    { message: 'MEDIA_PURGE_BATCH_FAILED' },
  );
  assert.equal(queueDeleteCalls, 0);
});

it('authorizes active campus group / open-chat members (group_ prefix and bare UUID) while returning 403 for outsiders, inactive/kicked, banned, and blocked users', async () => {
  clearJwksCacheForTests();
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  jwk.kid = 'group-test-key';
  jwk.alg = 'ES256';
  jwk.use = 'sig';

  const groupId = '11111111-1111-4111-8111-111111111111';
  const komaThreadId = '22222222-2222-4222-8222-222222222222';
  const activeMembers = new Set(['user_active', 'user_banned_in_extras']);
  const bannedUsers = new Set(['user_banned_in_extras']);
  const blockedPairs = new Set(['user_koma_a:user_koma_b']);

  const env = {
    SUPABASE_URL: 'https://test-proj.supabase.co',
    SUPABASE_JWKS_URL: JWKS_URL,
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
    R2_ACCOUNT_ID: 'acc123456',
    R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
    R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
    R2_BUCKET_MEDIA: 'komanavi-media',
    R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
    R2_MEDIA: { async get() { return null; }, async delete() {} },
    R2_CHAT_PRIVATE: {
      async get() {
        return { body: new Uint8Array([0x52, 0x49, 0x46, 0x46]), httpMetadata: { contentType: 'image/webp' } };
      },
      async delete() {},
    },
  };

  const mockFetcher = async (url) => {
    const raw = String(url);
    if (raw === JWKS_URL) {
      return Response.json({ keys: [jwk] });
    }
    const parsed = new URL(raw);
    const sp = parsed.searchParams;
    if (parsed.pathname.endsWith('/chat_members')) {
      return Response.json([]);
    }
    if (parsed.pathname.endsWith('/komatomo_threads')) {
      if (sp.get('id') === `eq.${komaThreadId}`) {
        return Response.json([{ id: komaThreadId, user_a: 'user_koma_a', user_b: 'user_koma_b' }]);
      }
      return Response.json([]);
    }
    if (parsed.pathname.endsWith('/user_blocks')) {
      assert.equal(sp.get('select'), 'blocker_id');
      return Response.json(blockedPairs.has('user_koma_a:user_koma_b') ? [{ blocker_id: 'user_koma_a' }] : []);
    }
    if (parsed.pathname.endsWith('/campus_group_members')) {
      const gid = sp.get('group_id')?.replace(/^eq\./, '');
      const uid = sp.get('user_id')?.replace(/^eq\./, '');
      assert.equal(sp.get('is_active'), 'eq.true');
      return Response.json(gid === groupId && activeMembers.has(uid) ? [{ user_id: uid }] : []);
    }
    if (parsed.pathname.endsWith('/campus_groups')) {
      const gid = sp.get('id')?.replace(/^eq\./, '');
      return Response.json(gid === groupId ? [{ id: groupId, extras: { bannedUserIds: [...bannedUsers] } }] : []);
    }
    if (parsed.pathname.endsWith('/rpc/check_rate_limit_v10')) {
      return Response.json({ allowed: true, count: 1 });
    }
    if (parsed.pathname.endsWith('/media_assets') && raw.includes('status=eq.attached')) {
      return Response.json([]);
    }
    if (parsed.pathname.endsWith('/media_assets')) {
      return Response.json([{
        id: 'asset_group_1',
        owner_id: 'user_active',
        purpose: 'chat',
        mode: 'standard',
        bucket_kind: 'chat_private',
        object_key: `chat/group_${groupId}/user_active/file.webp`,
        thumb_key: null,
        sha256: VALID_SHA256,
        bytes: 1024,
        status: 'pending',
        thread_id: `group_${groupId}`,
        created_at: new Date().toISOString(),
      }]);
    }
    throw new Error(`Unexpected fetch in group media test: ${raw}`);
  };

  const store = createSupabaseRestMediaStore(env, mockFetcher);
  assert.equal(await store.isThreadParticipant(`group_${groupId}`, 'user_active'), true);
  assert.equal(await store.isThreadParticipant(groupId, 'user_active'), true);
  assert.equal(await store.isThreadParticipant(`group_${groupId}`, 'user_outsider'), false);
  assert.equal(await store.isThreadParticipant(`group_${groupId}`, 'user_banned_in_extras'), false);
  assert.equal(await store.isThreadParticipant(komaThreadId, 'user_koma_b'), false);

  const worker = createMediaApiHandler({
    fetcher: mockFetcher,
    storeFactory: () => store,
  });
  const now = Math.floor(Date.now() / 1000);
  const sign = (sub) => signEs256Jwt(kp.privateKey, 'group-test-key', { sub, iss: ISSUER, aud: 'authenticated', exp: now + 300 });

  // Active open-chat member can presign and read private media
  const activeJwt = await sign('user_active');
  const presignOk = await worker.fetch(new Request('https://worker.test/media/presign', {
    method: 'POST',
    headers: { Authorization: `Bearer ${activeJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      purpose: 'chat',
      mode: 'standard',
      contentType: 'image/webp',
      bytes: 1024,
      sha256: VALID_SHA256,
      threadId: `group_${groupId}`,
    }),
  }), env);
  assert.equal(presignOk.status, 200);

  const getOk = await worker.fetch(new Request(`https://worker.test/media/chat/chat%2Fgroup_${groupId}%2Fuser_active%2Ffile.webp`, {
    headers: { Authorization: `Bearer ${activeJwt}` },
  }), env);
  assert.equal(getOk.status, 200);

  // Outsider, kicked (removed from activeMembers), and banned users receive 403
  for (const deniedUser of ['user_outsider', 'user_banned_in_extras']) {
    const deniedJwt = await sign(deniedUser);
    const deniedPresign = await worker.fetch(new Request('https://worker.test/media/presign', {
      method: 'POST',
      headers: { Authorization: `Bearer ${deniedJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        purpose: 'chat',
        mode: 'standard',
        contentType: 'image/webp',
        bytes: 1024,
        sha256: VALID_SHA256,
        threadId: `group_${groupId}`,
      }),
    }), env);
    assert.equal(deniedPresign.status, 403);
    assert.equal((await deniedPresign.json()).error, 'FORBIDDEN_THREAD');

    const deniedGet = await worker.fetch(new Request(`https://worker.test/media/chat/chat%2Fgroup_${groupId}%2Fuser_active%2Ffile.webp`, {
      headers: { Authorization: `Bearer ${deniedJwt}` },
    }), env);
    assert.equal(deniedGet.status, 403);
    assert.equal((await deniedGet.json()).error, 'FORBIDDEN_CHAT_MEDIA');
  }

  // Kicked/left user immediately gets 403 on subsequent fetch
  activeMembers.delete('user_active');
  const kickedGet = await worker.fetch(new Request(`https://worker.test/media/chat/chat%2Fgroup_${groupId}%2Fuser_active%2Ffile.webp`, {
    headers: { Authorization: `Bearer ${activeJwt}` },
  }), env);
  assert.equal(kickedGet.status, 403);
});

it('purges 30-day expired chat_private assets (KakaoTalk-style TTL) and invokes purgeExpiredServerMessages during cleanup', async () => {
  const deletedChatKeys = [];
  const markedPurgedIds = [];
  let capturedCutoffIso = null;
  let capturedRetentionDays = null;

  const env = {
    SUPABASE_URL: 'https://test-proj.supabase.co',
    SUPABASE_JWKS_URL: JWKS_URL,
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
    R2_ACCOUNT_ID: 'acc123456',
    R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
    R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
    R2_BUCKET_MEDIA: 'komanavi-media',
    R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
    CHAT_MEDIA_TTL_DAYS: '30',
    R2_MEDIA: { async get() { return null; }, async delete() {} },
    R2_CHAT_PRIVATE: {
      async get() { return null; },
      async delete(keys) {
        if (Array.isArray(keys)) deletedChatKeys.push(...keys);
        else deletedChatKeys.push(keys);
      },
    },
  };

  const store = {
    async listOrphanAndDeletedAssets() { return []; },
    async listExpiredChatAssets(cutoffIso) {
      capturedCutoffIso = cutoffIso;
      return [{
        id: 'chat_asset_expired_1',
        owner_id: 'u1',
        purpose: 'chat',
        mode: 'standard',
        bucket_kind: 'chat_private',
        object_key: 'chat/room1/u1/old.webp',
        thumb_key: 'chat/room1/u1/old_thumb.webp',
        sha256: VALID_SHA256,
        bytes: 1024,
        status: 'attached',
        thread_id: 'room1',
        created_at: '2026-11-01T00:00:00.000Z',
      }];
    },
    async markAssetsPurged(ids) {
      markedPurgedIds.push(...ids);
    },
    async listQueuedAccountPurges() { return []; },
    async deleteQueuedAccountPurges() {},
    async purgeExpiredServerMessages(days) {
      capturedRetentionDays = days;
      return 16;
    },
  };

  const nowMs = Date.parse('2026-12-31T00:00:00Z');
  const summary = await runWeeklyMediaCleanup(env, store, { nowMs });

  assert.equal(capturedCutoffIso, '2026-12-01T00:00:00.000Z');
  assert.equal(capturedRetentionDays, 30);
  assert.deepEqual(deletedChatKeys.sort(), ['chat/room1/u1/old.webp', 'chat/room1/u1/old_thumb.webp']);
  assert.deepEqual(markedPurgedIds, ['chat_asset_expired_1']);
  assert.equal(summary.expiredChatAssetsPurged, 1);
  assert.equal(summary.expiredMessagesPurged, 16);
  assert.equal(summary.privateKeysDeleted, 2);
});

it('rejects unauthenticated POST /media/guest-upload with 403 GUEST_UPLOAD_DISABLED without writing to R2', async () => {
  const uploadedKeys = [];
  let storeCalls = 0;

  const env = {
    SUPABASE_URL: 'https://test-proj.supabase.co',
    SUPABASE_JWKS_URL: JWKS_URL,
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
    R2_ACCOUNT_ID: 'acc123456',
    R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
    R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
    R2_BUCKET_MEDIA: 'komanavi-media',
    R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
    R2_PUBLIC_MEDIA_URL: 'https://media.komanavi.app',
    R2_MEDIA: {
      async get() { return null; },
      async put(key) { uploadedKeys.push(key); },
      async delete() {},
    },
    R2_CHAT_PRIVATE: { async get() { return null; }, async delete() {} },
  };

  const mockFetcher = async (url) => {
    throw new Error(`Unexpected fetch when guest-upload is disabled: ${url}`);
  };

  const store = {
    async findReusableAsset() { storeCalls += 1; return null; },
    async insertPendingAsset() { storeCalls += 1; throw new Error('must not insert'); },
    async confirmAsset() { return true; },
    async getPendingAsset() { return null; },
    async markAssetDeleted() { return true; },
    async isThreadParticipant() { return false; },
    async listOrphanAndDeletedAssets() { return []; },
    async markAssetsPurged() {},
  };

  const worker = createMediaApiHandler({ fetcher: mockFetcher, storeFactory: () => store });
  const validWebp = new Uint8Array(64);
  validWebp.set([0x52, 0x49, 0x46, 0x46, 0x38, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
  const fd = new FormData();
  fd.append('main', new Blob([validWebp], { type: 'image/webp' }), 'main.webp');
  fd.append('purpose', 'board');
  fd.append('mode', 'standard');
  fd.append('sha256', VALID_SHA256);

  const res = await worker.fetch(new Request('https://worker.test/media/guest-upload', {
    method: 'POST',
    headers: { 'X-Guest-Device-Id': 'guest-device-test-1234567890' },
    body: fd,
  }), env);
  assert.equal(res.status, 403);
  const json = await res.json();
  assert.equal(json.ok, false);
  assert.equal(json.code, 'GUEST_READ_ONLY');
  assert.equal(json.error, 'GUEST_UPLOAD_DISABLED');
  assert.equal(uploadedKeys.length, 0);
  assert.equal(storeCalls, 0);
});

describe('NSFW first-pass moderation & immediate /media/purge-now endpoint', () => {
  it('blocks NSFW public/group-openchat uploads immediately, strictly skips 1:1 DM scans, and enforces /media/purge-now secret', async () => {
    clearJwksCacheForTests();
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    jwk.kid = 'nsfw-test-kid';
    jwk.alg = 'ES256';
    jwk.use = 'sig';

    const jwt = await signEs256Jwt(kp.privateKey, jwk.kid, {
      sub: 'user_mod_1',
      iss: ISSUER,
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    const assets = new Map();
    const deletedPublicKeys = [];
    const deletedPrivateKeys = [];
    const putPublicKeys = [];
    const putPrivateKeys = [];
    const moderationCalls = [];
    const purgedIds = [];
    const publicObjects = new Map();

    let nextModerationDecision = { is_nsfw: false };

    const env = {
      SUPABASE_URL: 'https://test-proj.supabase.co',
      SUPABASE_JWKS_URL: JWKS_URL,
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
      INTERNAL_CRON_SECRET: 'cron-secret-test-999',
      MODERATE_IMAGE_URL: 'https://edge.test/functions/v1/moderate-image',
      R2_ACCOUNT_ID: 'acc123456',
      R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
      R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
      R2_BUCKET_MEDIA: 'komanavi-media',
      R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
      R2_PUBLIC_MEDIA_URL: 'https://media.komanavi.test',
      ALLOWED_ORIGINS: 'http://localhost:3000',
      R2_MEDIA: {
        async put(key, body) {
          putPublicKeys.push(key);
          const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
          publicObjects.set(key, { body: bytes, size: bytes.byteLength, httpMetadata: { contentType: 'image/webp' } });
        },
        async get(key) {
          return publicObjects.get(key) ?? null;
        },
        async delete(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          deletedPublicKeys.push(...list);
        },
      },
      R2_CHAT_PRIVATE: {
        async put(key) {
          putPrivateKeys.push(key);
        },
        async get() {
          return null;
        },
        async delete(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          deletedPrivateKeys.push(...list);
        },
      },
    };

    const store = {
      async findReusableAsset() {
        return null;
      },
      async insertPendingAsset(row) {
        const id = `asset_${assets.size + 1}`;
        const full = { ...row, id, created_at: new Date().toISOString() };
        assets.set(id, full);
        return full;
      },
      async confirmAsset(assetId, ownerId) {
        const a = assets.get(assetId);
        if (!a || a.owner_id !== ownerId || a.status !== 'pending') return false;
        a.status = 'attached';
        return true;
      },
      async getPendingAsset(assetId, ownerId) {
        const a = assets.get(assetId);
        return a?.owner_id === ownerId && a.status === 'pending' ? a : null;
      },
      async markAssetDeleted(assetId, ownerId) {
        const a = assets.get(assetId);
        if (!a || a.owner_id !== ownerId) return false;
        a.status = 'deleted';
        return true;
      },
      async isThreadParticipant(threadId, userId) {
        return userId === 'user_mod_1' && (threadId === 'dm_pair_1' || threadId === 'group_club_1');
      },
      async listOrphanAndDeletedAssets() {
        return Array.from(assets.values()).filter((a) => a.status === 'deleted');
      },
      async listExpiredChatAssets() {
        return [];
      },
      async purgeExpiredServerMessages() {
        return 0;
      },
      async markAssetsPurged(ids) {
        purgedIds.push(...ids);
        for (const id of ids) {
          const a = assets.get(id);
          if (a) a.status = 'purged';
        }
      },
      async listQueuedAccountPurges() {
        return [];
      },
      async deleteQueuedAccountPurges() {},
    };

    const fetcher = async (url, init) => {
      if (String(url) === JWKS_URL) {
        return new Response(JSON.stringify({ keys: [jwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (String(url) === env.MODERATE_IMAGE_URL) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        moderationCalls.push({
          purpose: body.purpose,
          threadId: body.threadId,
          objectKey: body.objectKey,
          secret: init?.headers?.['X-Internal-Secret'],
        });
        if (nextModerationDecision.is_nsfw) {
          return new Response(
            JSON.stringify({
              ok: false,
              is_nsfw: true,
              code: 'NSFW_IMAGE_BLOCKED',
              error: '不適切な画像（性的・露骨な表現）が検出されたためアップロードできません。',
            }),
            { status: 422, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true, is_nsfw: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch in NSFW test: ${url}`);
    };

    const worker = createMediaApiHandler({
      rateLimiter: new UserUploadRateLimiter(async () => ({ allowed: true, count: 1 })),
      fetcher,
      storeFactory: () => store,
    });

    const validWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const makeUploadForm = (purpose, threadId) => {
      const fd = new FormData();
      fd.append('main', new Blob([validWebp], { type: 'image/webp' }), 'main.webp');
      fd.append('purpose', purpose);
      fd.append('mode', 'standard');
      fd.append('sha256', VALID_SHA256);
      fd.append('width', '640');
      fd.append('height', '480');
      if (threadId) fd.append('threadId', threadId);
      return fd;
    };

    // 1) Board image flagged as NSFW -> 422, immediate R2 delete + deleted status
    nextModerationDecision = { is_nsfw: true };
    const boardNsfwRes = await worker.fetch(
      new Request('https://worker.test/media/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
        body: makeUploadForm('board'),
      }),
      env
    );
    assert.equal(boardNsfwRes.status, 422);
    const boardNsfwJson = await boardNsfwRes.json();
    assert.equal(boardNsfwJson.is_nsfw, true);
    assert.equal(boardNsfwJson.code, 'NSFW_IMAGE_BLOCKED');
    assert.equal(putPublicKeys.length, 1);
    assert.ok(deletedPublicKeys.includes(putPublicKeys[0]));
    assert.equal(assets.get('asset_1')?.status, 'deleted');
    assert.equal(moderationCalls.length, 1);
    assert.equal(moderationCalls[0].secret, 'cron-secret-test-999');

    // 2) 1:1 personal DM image (purpose='chat', threadId='dm_pair_1') MUST skip moderation completely
    nextModerationDecision = { is_nsfw: true }; // Even if model would flag, must NEVER be called for 1:1 DM
    const dmRes = await worker.fetch(
      new Request('https://worker.test/media/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
        body: makeUploadForm('chat', 'dm_pair_1'),
      }),
      env
    );
    assert.equal(dmRes.status, 200);
    const dmJson = await dmRes.json();
    assert.equal(dmJson.ok, true);
    assert.equal(dmJson.moderationChecked, false);
    assert.equal(moderationCalls.length, 1, '1:1 DM image must not invoke moderate-image');

    // 3) 3+ group openchat image (threadId='group_club_1') MUST run moderation and block NSFW
    nextModerationDecision = { is_nsfw: true };
    const groupRes = await worker.fetch(
      new Request('https://worker.test/media/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
        body: makeUploadForm('chat', 'group_club_1'),
      }),
      env
    );
    assert.equal(groupRes.status, 422);
    assert.equal(moderationCalls.length, 2);
    assert.equal(moderationCalls[1].threadId, 'group_club_1');
    assert.ok(deletedPrivateKeys.includes(putPrivateKeys[1]));

    // 4) POST /media/confirm also rejects pending NSFW board uploads and deletes R2 object
    const pendingKey = 'board/2026-12/pending_nsfw.webp';
    await env.R2_MEDIA.put(pendingKey, validWebp);
    assets.set('asset_confirm_nsfw', {
      id: 'asset_confirm_nsfw',
      owner_id: 'user_mod_1',
      purpose: 'board',
      mode: 'standard',
      bucket_kind: 'public',
      object_key: pendingKey,
      thumb_key: null,
      bytes: validWebp.byteLength,
      content_type: 'image/webp',
      status: 'pending',
      thread_id: null,
    });
    const confirmRes = await worker.fetch(
      new Request('https://worker.test/media/confirm', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: 'asset_confirm_nsfw' }),
      }),
      env
    );
    assert.equal(confirmRes.status, 422);
    assert.ok(deletedPublicKeys.includes(pendingKey));
    assert.equal(assets.get('asset_confirm_nsfw')?.status, 'deleted');

    // 5) POST /media/purge-now rejects missing/invalid secret (403) and runs purge with valid secret (200)
    const unauthPurge = await worker.fetch(
      new Request('https://worker.test/media/purge-now', { method: 'POST' }),
      env
    );
    assert.equal(unauthPurge.status, 403);

    const authPurge = await worker.fetch(
      new Request('https://worker.test/media/purge-now', {
        method: 'POST',
        headers: { 'X-Internal-Secret': 'cron-secret-test-999' },
      }),
      env
    );
    assert.equal(authPurge.status, 200);
    assert.ok(purgedIds.includes('asset_confirm_nsfw'));
  });

  it('reads ReadableStream R2 objects once in /media/confirm for validation + NSFW scan, enforces Content-Length on private chat, and fails closed when INTERNAL_CRON_SECRET is missing', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    jwk.kid = 'sprint1-p0-kid';
    jwk.alg = 'ES256';
    jwk.use = 'sig';
    clearJwksCacheForTests();

    const validWebp = new Uint8Array(128);
    validWebp.set([0x52, 0x49, 0x46, 0x46, 0x78, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
    for (let i = 12; i < validWebp.length; i++) validWebp[i] = (i * 7) & 0xff;

    const makeChunkedStream = (bytes) =>
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 32));
          controller.enqueue(bytes.subarray(32));
          controller.close();
        },
      });

    const assets = new Map();
    const deletedPublicKeys = [];
    const scannedPayloads = [];
    let forceNsfw = false;

    const baseEnv = {
      SUPABASE_URL: 'https://test-proj.supabase.co',
      SUPABASE_JWKS_URL: JWKS_URL,
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
      INTERNAL_CRON_SECRET: 'cron-secret-sprint1',
      R2_ACCOUNT_ID: 'acc123456',
      R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
      R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
      R2_BUCKET_MEDIA: 'komanavi-media',
      R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
      R2_PUBLIC_MEDIA_URL: 'https://media.komanavi.app',
      R2_MEDIA: {
        async get(key) {
          if (key === 'board/2026-12/stream_ok.webp' || key === 'board/2026-12/stream_nsfw.webp' || key === 'board/2026-12/stream_nosecret.webp') {
            return {
              body: makeChunkedStream(validWebp),
              size: validWebp.byteLength,
              httpMetadata: { contentType: 'image/webp' },
            };
          }
          return null;
        },
        async put() {},
        async delete(keys) {
          deletedPublicKeys.push(...(Array.isArray(keys) ? keys : [keys]));
        },
      },
      R2_CHAT_PRIVATE: {
        async get(key) {
          if (key === 'chat/koma_room_1/user_1/pic.webp') {
            return {
              body: makeChunkedStream(validWebp),
              size: validWebp.byteLength,
              httpMetadata: { contentType: 'image/webp' },
            };
          }
          return null;
        },
        async put() {},
        async delete() {},
      },
    };

    const store = {
      async findReusableAsset() { return null; },
      async insertPendingAsset(row) {
        const id = `ins_${assets.size + 1}`;
        const full = { ...row, id, created_at: new Date().toISOString() };
        assets.set(id, full);
        return full;
      },
      async getPendingAsset(id, ownerId) {
        const a = assets.get(id);
        return a && a.owner_id === ownerId && a.status === 'pending' ? a : null;
      },
      async confirmAsset(id, ownerId) {
        const a = assets.get(id);
        if (!a || a.owner_id !== ownerId || a.status !== 'pending') return false;
        a.status = 'attached';
        return true;
      },
      async markAssetDeleted(id, ownerId) {
        const a = assets.get(id);
        if (!a || a.owner_id !== ownerId) return false;
        a.status = 'deleted';
        return true;
      },
      async isThreadParticipant(threadId, userId) {
        return threadId === 'koma_room_1' && userId === 'user_1';
      },
      async listOrphanAndDeletedAssets() { return []; },
      async markAssetsPurged() {},
    };

    const fetcher = async (url, init) => {
      const s = String(url);
      if (s === JWKS_URL) return Response.json({ keys: [jwk] });
      if (s.includes('/rpc/check_rate_limit_v10')) return Response.json({ allowed: true, count: 1 });
      if (s.endsWith('/functions/v1/moderate-image')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        scannedPayloads.push(body);
        if (forceNsfw) {
          return Response.json({ ok: false, is_nsfw: true, code: 'NSFW_IMAGE_BLOCKED' }, { status: 422 });
        }
        return Response.json({ ok: true, is_nsfw: false }, { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${s}`);
    };

    const worker = createMediaApiHandler({ fetcher, storeFactory: () => store });
    const jwt = await signEs256Jwt(kp.privateKey, 'sprint1-p0-kid', {
      sub: 'user_1',
      iss: ISSUER,
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 300,
    });

    // 1) ReadableStream /media/confirm -> validates once & passes full 128-byte payload to moderate-image (200)
    assets.set('asset_stream_ok', {
      id: 'asset_stream_ok',
      owner_id: 'user_1',
      purpose: 'board',
      mode: 'standard',
      bucket_kind: 'public',
      object_key: 'board/2026-12/stream_ok.webp',
      thumb_key: null,
      bytes: validWebp.byteLength,
      content_type: 'image/webp',
      status: 'pending',
      thread_id: null,
    });
    const okConfirm = await worker.fetch(
      new Request('https://worker.test/media/confirm', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: 'asset_stream_ok' }),
      }),
      baseEnv
    );
    assert.equal(okConfirm.status, 200);
    assert.equal(assets.get('asset_stream_ok')?.status, 'attached');
    assert.equal(scannedPayloads.length, 1);
    const decoded = Uint8Array.from(atob(scannedPayloads[0].imageBase64), (c) => c.charCodeAt(0));
    assert.equal(decoded.byteLength, validWebp.byteLength);
    assert.deepEqual(decoded, validWebp);

    // 2) ReadableStream /media/confirm NSFW -> 422 and R2 deletion
    forceNsfw = true;
    assets.set('asset_stream_nsfw', {
      id: 'asset_stream_nsfw',
      owner_id: 'user_1',
      purpose: 'board',
      mode: 'standard',
      bucket_kind: 'public',
      object_key: 'board/2026-12/stream_nsfw.webp',
      thumb_key: null,
      bytes: validWebp.byteLength,
      content_type: 'image/webp',
      status: 'pending',
      thread_id: null,
    });
    const nsfwConfirm = await worker.fetch(
      new Request('https://worker.test/media/confirm', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: 'asset_stream_nsfw' }),
      }),
      baseEnv
    );
    assert.equal(nsfwConfirm.status, 422);
    assert.ok(deletedPublicKeys.includes('board/2026-12/stream_nsfw.webp'));

    // 3) Missing INTERNAL_CRON_SECRET fails closed (500) on /media/purge-now, /media/confirm, and /media/upload (board)
    const noSecretEnv = { ...baseEnv, INTERNAL_CRON_SECRET: '' };
    const purgeNoSecret = await worker.fetch(
      new Request('https://worker.test/media/purge-now', { method: 'POST' }),
      noSecretEnv
    );
    assert.equal(purgeNoSecret.status, 500);
    assert.equal((await purgeNoSecret.json()).error, 'INTERNAL_CRON_SECRET_MISSING');

    assets.set('asset_stream_nosecret', {
      id: 'asset_stream_nosecret',
      owner_id: 'user_1',
      purpose: 'board',
      mode: 'standard',
      bucket_kind: 'public',
      object_key: 'board/2026-12/stream_nosecret.webp',
      thumb_key: null,
      bytes: validWebp.byteLength,
      content_type: 'image/webp',
      status: 'pending',
      thread_id: null,
    });
    const confirmNoSecret = await worker.fetch(
      new Request('https://worker.test/media/confirm', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId: 'asset_stream_nosecret' }),
      }),
      noSecretEnv
    );
    assert.equal(confirmNoSecret.status, 500);
    assert.equal(assets.get('asset_stream_nosecret')?.status, 'deleted');
    assert.ok(deletedPublicKeys.includes('board/2026-12/stream_nosecret.webp'));

    const fd = new FormData();
    fd.append('main', new Blob([validWebp], { type: 'image/webp' }), 'main.webp');
    fd.append('purpose', 'board');
    fd.append('mode', 'standard');
    fd.append('sha256', VALID_SHA256);
    fd.append('width', '800');
    fd.append('height', '600');
    const uploadNoSecret = await worker.fetch(
      new Request('https://worker.test/media/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
        body: fd,
      }),
      noSecretEnv
    );
    assert.equal(uploadNoSecret.status, 500);

    // 4) GET /media/chat/{key} includes Content-Length header
    const chatGet = await worker.fetch(
      new Request('https://worker.test/media/chat/chat%2Fkoma_room_1%2Fuser_1%2Fpic.webp', {
        method: 'GET',
        headers: { Authorization: `Bearer ${jwt}` },
      }),
      baseEnv
    );
    assert.equal(chatGet.status, 200);
    assert.equal(chatGet.headers.get('Content-Length'), String(validWebp.byteLength));
  });

  it('Sprint 3: preserves takedown-reported room media during 30-day TTL purge and alerts Telegram/webhook on cron RPC failures', async () => {
    const protectedRoomId = 'aaaa1111-2222-4333-8444-555566667777';
    const normalGroupId = 'bbbb1111-2222-4333-8444-555566667777';
    const deletedChatKeys = [];
    const markedPurgedIds = [];
    const telegramPayloads = [];

    const env = {
      SUPABASE_URL: 'https://test-proj.supabase.co',
      SUPABASE_JWKS_URL: JWKS_URL,
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
      R2_ACCOUNT_ID: 'acc123456',
      R2_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
      R2_SECRET_ACCESS_KEY: 'SECRET_TEST_KEY',
      R2_BUCKET_MEDIA: 'komanavi-media',
      R2_BUCKET_CHAT_PRIVATE: 'komanavi-chat-private',
      CHAT_MEDIA_TTL_DAYS: '30',
      TELEGRAM_BOT_TOKEN: 'bot-test-token',
      TELEGRAM_CHAT_ID: '123456789',
      R2_MEDIA: { async get() { return null; }, async delete() {} },
      R2_CHAT_PRIVATE: {
        async get() { return null; },
        async delete(keys) {
          if (Array.isArray(keys)) deletedChatKeys.push(...keys);
          else deletedChatKeys.push(keys);
        },
      },
    };

    const mockFetcher = async (url, init) => {
      const raw = String(url);
      if (raw.startsWith('https://api.telegram.org/')) {
        telegramPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return Response.json({ ok: true });
      }
      if (raw.includes('/rest/v1/media_assets') && raw.includes('bucket_kind=eq.chat_private')) {
        return Response.json([
          {
            id: 'asset_held_by_takedown',
            owner_id: 'u1',
            purpose: 'chat',
            mode: 'standard',
            bucket_kind: 'chat_private',
            object_key: `chat/${protectedRoomId}/u1/evidence.webp`,
            thumb_key: `chat/${protectedRoomId}/u1/evidence-thumb.webp`,
            sha256: VALID_SHA256,
            bytes: 12000,
            status: 'attached',
            thread_id: protectedRoomId,
            created_at: '2026-10-01T00:00:00Z',
          },
          {
            id: 'asset_normal_expired',
            owner_id: 'u2',
            purpose: 'chat',
            mode: 'standard',
            bucket_kind: 'chat_private',
            object_key: `chat/group_${normalGroupId}/u2/old.webp`,
            thumb_key: null,
            sha256: VALID_SHA256,
            bytes: 8000,
            status: 'attached',
            thread_id: `group_${normalGroupId}`,
            created_at: '2026-10-01T00:00:00Z',
          },
        ]);
      }
      if (raw.includes('/rest/v1/content_takedown_reports')) {
        return Response.json([{ target_ref: `dm_room:${protectedRoomId}` }]);
      }
      if (raw.includes('/rest/v1/media_assets') && init?.method === 'PATCH') {
        markedPurgedIds.push(raw);
        return Response.json([]);
      }
      if (raw.includes('/rest/v1/media_assets')) {
        return Response.json([]);
      }
      if (raw.includes('/rest/v1/media_purge_queue')) {
        return Response.json([]);
      }
      if (raw.includes('/rest/v1/rpc/purge_expired_chat_messages')) {
        return new Response('RPC internal error', { status: 500 });
      }
      if (raw.includes('/rest/v1/rpc/enqueue_stale_freshman_admission_purges')) {
        return Response.json(0);
      }
      if (raw.includes('/rest/v1/rpc/expire_overdue_provisional_freshmen')) {
        return new Response('RPC failed', { status: 503 });
      }
      throw new Error(`Unexpected URL in Sprint 3 cron test: ${raw}`);
    };

    // 1) Store-level listExpiredChatAssets filters out takedown-protected room evidence
    const restStore = createSupabaseRestMediaStore(env, mockFetcher);
    const filteredExpired = await restStore.listExpiredChatAssets('2026-11-17T00:00:00Z', 100);
    assert.deepEqual(
      filteredExpired.map((r) => r.id),
      ['asset_normal_expired'],
      'Takedown-held room assets must never be returned for 30-day R2 deletion'
    );

    // 2) purgeExpiredServerMessages throws explicitly on non-2xx instead of returning 0 silently
    await assert.rejects(
      () => restStore.purgeExpiredServerMessages(30),
      /PURGE_EXPIRED_MESSAGES_RPC_FAILED:500/
    );

    // 3) scheduledHandler runs cleanup, preserves takedown evidence, logs RPC errors, and alerts Telegram
    const worker = createMediaApiHandler({ fetcher: mockFetcher });
    await worker.scheduled({}, env);

    assert.ok(deletedChatKeys.includes(`chat/group_${normalGroupId}/u2/old.webp`));
    assert.equal(deletedChatKeys.includes(`chat/${protectedRoomId}/u1/evidence.webp`), false);
    assert.equal(markedPurgedIds.length, 1);
    assert.equal(telegramPayloads.length, 1, 'Telegram alert must fire when cron RPC fails');
    assert.equal(telegramPayloads[0].chat_id, '123456789');
    assert.match(telegramPayloads[0].text, /expire_overdue_provisional_freshmen/);
    assert.match(telegramPayloads[0].text, /purge_expired_chat_messages/);
  });

  it('supports shared POST /media/chat with 24h CORS preflight cache, immediate revocation, and X-Media-Original-Missing hint', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    jwk.kid = 'post-chat-kid';
    jwk.alg = 'ES256';
    jwk.use = 'sig';
    clearJwksCacheForTests();
    const nowSec = Math.floor(Date.now() / 1000);
    const jwtA = await signEs256Jwt(kp.privateKey, jwk.kid, {
      sub: 'user_a',
      aud: 'authenticated',
      iss: 'https://test-proj.supabase.co/auth/v1',
      exp: nowSec + 3600,
    });
    const activeMembers = new Set(['user_a']);
    const r2Objects = new Map([
      ['chat/group_cors/user_a/live.webp', { body: new Uint8Array([1, 2, 3]), size: 3, httpMetadata: { contentType: 'image/webp' } }],
    ]);
    const worker = createMediaApiHandler({
      storeFactory: () => ({
        isThreadParticipant: async (_threadId, userId) => activeMembers.has(userId),
        listOrphanAndDeletedAssets: async () => [],
        markAssetsPurged: async () => {},
        findReusableAsset: async () => null,
        insertPendingAsset: async () => { throw new Error('unused'); },
        getPendingAsset: async () => null,
        confirmAsset: async () => null,
        markAssetDeleted: async () => false,
      }),
      fetcher: async (url) => {
        if (String(url) === JWKS_URL) return Response.json({ keys: [jwk] });
        throw new Error(`Unexpected fetch: ${url}`);
      },
    });
    const env = {
      SUPABASE_URL: 'https://test-proj.supabase.co',
      SUPABASE_JWKS_URL: JWKS_URL,
      SUPABASE_SERVICE_ROLE_KEY: 'svc',
      R2_ACCOUNT_ID: 'acc',
      R2_ACCESS_KEY_ID: 'ak',
      R2_SECRET_ACCESS_KEY: 'sk',
      R2_BUCKET_MEDIA: 'media',
      R2_BUCKET_CHAT_PRIVATE: 'chat',
      ALLOWED_ORIGINS: 'https://localhost',
      R2_CHAT_PRIVATE: {
        get: async (k) => r2Objects.get(k) ?? null,
        head: async (k) => (r2Objects.has(k) ? { size: r2Objects.get(k).size } : null),
        delete: async () => {},
      },
    };

    // 1) OPTIONS preflight exposes 86400s max-age & custom header
    const preflight = await worker.fetch(new Request('https://worker.test/media/chat', {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'Authorization, Content-Type' },
    }), env);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Max-Age'), '86400');
    assert.match(preflight.headers.get('Access-Control-Expose-Headers') || '', /X-Media-Original-Missing/);

    // 2) POST /media/chat streams existing object with private, no-store
    const okResp = await worker.fetch(new Request('https://worker.test/media/chat', {
      method: 'POST',
      headers: { Origin: 'https://localhost', Authorization: `Bearer ${jwtA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'chat/group_cors/user_a/live.webp' }),
    }), env);
    assert.equal(okResp.status, 200);
    assert.equal(okResp.headers.get('Cache-Control'), 'private, no-store');

    // 3) Missing thumb when original EXISTS omits X-Media-Original-Missing
    const missingThumbOnly = await worker.fetch(new Request('https://worker.test/media/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwtA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'chat/group_cors/user_a/live_thumb.webp' }),
    }), env);
    assert.equal(missingThumbOnly.status, 404);
    assert.equal(missingThumbOnly.headers.get('X-Media-Original-Missing'), null);

    // 4) Missing thumb when original is ALSO gone sets X-Media-Original-Missing: 1
    const missingBoth = await worker.fetch(new Request('https://worker.test/media/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwtA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'chat/group_cors/user_a/expired_thumb.webp' }),
    }), env);
    assert.equal(missingBoth.status, 404);
    assert.equal(missingBoth.headers.get('X-Media-Original-Missing'), '1');

    // 5) Invalid key returns 400 and kicked member immediately returns 403
    const badKey = await worker.fetch(new Request('https://worker.test/media/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwtA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'public/evil.webp' }),
    }), env);
    assert.equal(badKey.status, 400);

    activeMembers.delete('user_a');
    const kicked = await worker.fetch(new Request('https://worker.test/media/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwtA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'chat/group_cors/user_a/live.webp' }),
    }), env);
    assert.equal(kicked.status, 403);
  });
});
