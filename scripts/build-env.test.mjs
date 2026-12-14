import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { makeBuildEnvironment, validateBuildEnvironment } from './build-env.mjs';

const QA_ID = 'bfiwwfvzzgszeiimvnis';
const RELEASE_ID = 'omyigmzxoorbbqhhqlpp';

function createFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'komanavi-env-'));
  fs.writeFileSync(path.join(root, '.env.local'), 'NEXT_PUBLIC_APP_URL=https://example.invalid\n');
  fs.writeFileSync(path.join(root, '.env.development'), [
    `NEXT_PUBLIC_SUPABASE_URL=https://${QA_ID}.supabase.co`,
    `SUPABASE_URL=https://${QA_ID}.supabase.co`,
    'NEXT_PUBLIC_SUPABASE_ANON_KEY=fake-anon',
    'SUPABASE_SERVICE_ROLE_KEY=fake-service-role',
    'ALLOW_NON_AC_JP=true',
  ].join('\n'));
  fs.writeFileSync(path.join(root, '.env.production'), [
    `NEXT_PUBLIC_SUPABASE_URL=https://${RELEASE_ID}.supabase.co`,
    `SUPABASE_URL=https://${RELEASE_ID}.supabase.co`,
    'NEXT_PUBLIC_SUPABASE_ANON_KEY=fake-anon',
    'SUPABASE_SERVICE_ROLE_KEY=fake-service-role',
    'ALLOW_NON_AC_JP=false',
  ].join('\n'));
  return root;
}

test('build profiles force their own Supabase project and remove server secrets before Next', () => {
  const root = createFixture();
  try {
    const qa = makeBuildEnvironment('qa', { root, baseEnv: { NEXT_PUBLIC_ENABLE_DEMO_SEED: 'false' } });
    assert.equal(qa.env.NEXT_PUBLIC_SUPABASE_URL.includes(QA_ID), true);
    assert.equal(qa.env.NEXT_PUBLIC_ENABLE_DEMO_SEED, 'true');
    assert.equal(qa.env.ALLOW_NON_AC_JP, 'true');
    assert.equal(qa.env.NEXT_PUBLIC_ALLOW_NON_AC_JP, 'false');
    assert.equal(qa.env.SUPABASE_SERVICE_ROLE_KEY, '');
    assert.equal(qa.env.SUPABASE_URL.includes(QA_ID), true);

    const release = makeBuildEnvironment('release', { root, baseEnv: { NEXT_PUBLIC_ENABLE_DEMO_SEED: 'true' } });
    assert.equal(release.env.NEXT_PUBLIC_SUPABASE_URL.includes(RELEASE_ID), true);
    assert.equal(release.env.NEXT_PUBLIC_ENABLE_DEMO_SEED, 'false');
    assert.equal(release.env.ALLOW_NON_AC_JP, 'false');
    assert.equal(release.env.NEXT_PUBLIC_DISABLE_ADMIN, 'true');
    assert.equal(release.env.SUPABASE_SERVICE_ROLE_KEY, '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('.env.local Supabase overrides block the build before Next starts', () => {
  const root = createFixture();
  try {
    fs.appendFileSync(path.join(root, '.env.local'), '\nNEXT_PUBLIC_SUPABASE_URL=https://wrong.supabase.co\n');
    assert.throws(() => validateBuildEnvironment('qa', { root }), /Remove these Supabase settings from \.env\.local/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('release builds can use Cloudflare CI environment without local env files or service-role credentials', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'komanavi-ci-env-'));
  try {
    const release = makeBuildEnvironment('release', {
      root,
      baseEnv: {
        NEXT_PUBLIC_SUPABASE_URL: `https://${RELEASE_ID}.supabase.co`,
        SUPABASE_URL: `https://${RELEASE_ID}.supabase.co`,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-publishable-value',
        NEXT_PUBLIC_MEDIA_API_BASE_URL: 'https://media.example.invalid',
        SUPABASE_SERVICE_ROLE_KEY: 'test-only-service-credential',
      },
    });
    assert.equal(release.env.KOMANAVI_BUILD_PROFILE, 'release');
    assert.equal(release.env.NEXT_PUBLIC_SUPABASE_URL, `https://${RELEASE_ID}.supabase.co`);
    assert.equal(release.env.NEXT_PUBLIC_MEDIA_API_BASE_URL, 'https://media.example.invalid');
    assert.equal(release.env.SUPABASE_SERVICE_ROLE_KEY, '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('release strictly blocks NEXT_PUBLIC_ALLOW_NON_AC_JP=true while qa allows it without exposing it to the client', () => {
  const root = createFixture();
  try {
    fs.appendFileSync(path.join(root, '.env.development'), '\nNEXT_PUBLIC_ALLOW_NON_AC_JP=true\n');
    const qa = makeBuildEnvironment('qa', { root });
    assert.equal(qa.env.NEXT_PUBLIC_ALLOW_NON_AC_JP, 'false');
    assert.equal(qa.env.ALLOW_NON_AC_JP, 'true');

    fs.appendFileSync(path.join(root, '.env.production'), '\nNEXT_PUBLIC_ALLOW_NON_AC_JP=true\n');
    assert.throws(
      () => validateBuildEnvironment('release', { root }),
      /must not enable the client-side non-\.ac\.jp bypass/
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
