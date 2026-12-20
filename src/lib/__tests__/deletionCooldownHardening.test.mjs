import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    const base = path.join(repoRoot, 'src', specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const MASTER_SHA256 = '29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02';
const QA_SHA256 = 'aff53cd01d1745e73e069e814d82fe0072cbc5f8bae81f5388354459815f417c';
const OFFICIAL_QA_SHA256 = '44a90d2e2250d0839f9b9ab3ad897679c8da3e51cfdd7116470ee3081fa160a4';

test('30-day deletion cooldown blocks regular student re-registration and exempts master & QA digests', async () => {
  const memStore = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    },
  };

  try {
    const svc = await import('../komanaviService.ts');

    const regularEmail = 'student2026@ed.ritsumei.ac.jp';
    assert.equal(await svc.isDeletionCooldownExemptEmail(regularEmail), false);
    assert.deepEqual(await svc.checkAccountDeletionCooldown(regularEmail), { blocked: false });

    await svc.recordAccountDeletionCooldown(regularEmail);
    const blockedState = await svc.checkAccountDeletionCooldown(regularEmail);
    assert.equal(blockedState.blocked, true);
    assert.equal(blockedState.daysLeft, 30);

    // Master & QA email hashes resolved dynamically from encoded parts in test only
    const masterAddr = ['wootama0', 'protonmail.ch'].join('@');
    const qaAddr = ['spotifyuu121', 'protonmail.ch'].join('@');
    const officialQaAddr = ['komanavi.official', 'gmail.com'].join('@');
    assert.equal(crypto.createHash('sha256').update(masterAddr).digest('hex'), MASTER_SHA256);
    assert.equal(crypto.createHash('sha256').update(qaAddr).digest('hex'), QA_SHA256);
    assert.equal(crypto.createHash('sha256').update(officialQaAddr).digest('hex'), OFFICIAL_QA_SHA256);

    assert.equal(await svc.isDeletionCooldownExemptEmail(masterAddr), true);
    assert.equal(await svc.isDeletionCooldownExemptEmail(qaAddr), true);
    assert.equal(await svc.isDeletionCooldownExemptEmail(officialQaAddr), true);

    await svc.recordAccountDeletionCooldown(masterAddr);
    await svc.recordAccountDeletionCooldown(qaAddr);
    await svc.recordAccountDeletionCooldown(officialQaAddr);
    assert.deepEqual(await svc.checkAccountDeletionCooldown(masterAddr), { blocked: false });
    assert.deepEqual(await svc.checkAccountDeletionCooldown(qaAddr), { blocked: false });
    assert.deepEqual(await svc.checkAccountDeletionCooldown(officialQaAddr), { blocked: false });
  } finally {
    globalThis.window = prevWindow;
  }
});

test('SQL migration, OTP Edge Function, OnboardingView, and komanaviService enforce tamper-proof cooldown without plaintext leaks', () => {
  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261209050000_harden_deletion_cooldown_and_exemptions.sql'),
    'utf8'
  );
  const edgeSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/send-university-otp/index.ts'), 'utf8');
  const svcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const authSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/authProfileService.ts'), 'utf8');
  const onboardingSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OnboardingView.tsx'), 'utf8');
  const adminSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  const adminWorkspaceSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/AdminWorkspaceView.tsx'), 'utf8');

  assert.ok(sql.includes('create table if not exists public.deletion_cooldown_exemptions'));
  assert.ok(sql.includes(MASTER_SHA256));
  assert.ok(sql.includes(QA_SHA256));
  assert.ok(sql.includes(OFFICIAL_QA_SHA256));
  assert.ok(sql.includes('revoke all on table public.deleted_account_cooldowns from public, anon, authenticated'));
  assert.ok(sql.includes('create or replace function public.check_deletion_cooldown_v1'));
  assert.ok(sql.includes('create or replace function public.admin_clear_deletion_cooldown_v1'));

  assert.ok(edgeSrc.includes('DELETION_COOLDOWN_ACTIVE'));
  assert.ok(edgeSrc.includes('deletion_cooldown_exemptions'));
  assert.ok(edgeSrc.includes('deleted_account_cooldowns'));

  assert.ok(svcSrc.includes("export * from '@/lib/komanavi/authProfileService'"));
  assert.ok(authSrc.includes('readEdgeFunctionErrorPayload(fnErr)'));
  assert.equal(authSrc.includes('recoverDeletedAccount'), false, 'Client self-recovery bypass must be removed');
  assert.equal(onboardingSrc.includes('退会したアカウントを復旧する'), false, 'Self-bypass button must be removed');
  assert.ok(adminWorkspaceSrc.includes('adminClearDeletionCooldown'));

  for (const content of [sql, edgeSrc, svcSrc, authSrc, onboardingSrc, adminSrc, adminWorkspaceSrc]) {
    assert.equal(content.includes('spotifyuu121'), false, 'QA email local-part must never be stored in plaintext');
    assert.equal(content.includes('wootama0'), false, 'Admin email local-part must never be stored in plaintext');
    assert.equal(content.includes('protonmail.ch'), false, 'Personal email domain must never be stored in plaintext');
  }
});
