import assert from 'node:assert/strict';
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

function walkFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', 'out'].includes(entry.name)) continue;
      results.push(...walkFiles(full, exts));
    } else if (exts.includes(path.extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

test('client source contains zero hardcoded personal emails, zero OTP 202704 bypasses, and zero var(--kn-*)/NN patterns', () => {
  const srcFiles = walkFiles(path.join(repoRoot, 'src'), ['.ts', '.tsx']);
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(repoRoot, file);
    assert.equal(content.includes('wootama0'), false, `Personal email leaked in ${rel}`);
    assert.equal(content.includes('protonmail.ch'), false, `Personal protonmail leaked in ${rel}`);
    assert.equal(content.includes('MASTER_UNIVERSITY_EMAIL'), false, `MASTER_UNIVERSITY_EMAIL must be removed: ${rel}`);
    assert.equal(content.includes('EXPERIMENTAL_TEST_EMAIL'), false, `EXPERIMENTAL_TEST_EMAIL must be removed: ${rel}`);
    assert.equal(content.includes("'202704'"), false, `Hardcoded 202704 OTP bypass leaked in ${rel}`);
    assert.equal(/var\(--kn-[^)]+\)\/\d+/.test(content), false, `Forbidden var(--kn-*)/NN found in ${rel}`);
  }
});

test('send-university-otp fails closed on missing OTP_PEPPER and course-ai-tips bounds privileged quota', () => {
  const otpSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/send-university-otp/index.ts'), 'utf8');
  assert.equal(otpSrc.includes('komanavi-v11-otp'), false, 'Hardcoded OTP pepper fallback must be removed');
  assert.equal(otpSrc.includes('wootama0@protonmail.ch'), false, 'Hardcoded bypass email must be removed from OTP Edge Function');
  assert.ok(otpSrc.includes('OTP_PEPPER_MISSING'));

  const aiTipsSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/course-ai-tips/index.ts'), 'utf8');
  assert.equal(/if\s*\(isPrivileged\)\s*return\s+null;/.test(aiTipsSrc), false, 'Privileged AI calls must remain quota-bounded');
  assert.ok(aiTipsSrc.includes('effectiveGlobalCap'));
});

test('20261209010000 migration locks down public.users RLS and queues R2 media purges on account deletion', () => {
  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261209010000_lockdown_users_rls_and_media_purge.sql'),
    'utf8'
  );
  assert.ok(sql.includes('create policy "users_same_uni_read" on public.users'));
  assert.ok(sql.includes('id = (select auth.uid())'));
  assert.ok(sql.includes('create or replace function public.get_same_university_public_profiles'));
  assert.ok(sql.includes('create table if not exists public.media_purge_queue'));
  assert.ok(sql.includes('insert into public.media_purge_queue'));
  assert.ok(sql.includes('delete from auth.users where id = v_uid'));

  const komanaviSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const liveSocialSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveSocialService.ts'), 'utf8');
  assert.ok(komanaviSrc.includes('get_same_university_public_profiles'));
  assert.ok(liveSocialSrc.includes('get_same_university_public_profiles'));
  assert.ok(komanaviSrc.includes("koma-voice-intros"));
});

test('legal documents cover external transmission, tokushoho, OSS notices, 18+ unchecked consent, and monogram university badges', async () => {
  const { LEGAL_DOCUMENTS } = await import('../../data/legalDocuments.ts');
  assert.ok(LEGAL_DOCUMENTS.privacy.sections.some((s) => s.heading.includes('外部送信規律')));
  assert.ok(LEGAL_DOCUMENTS.terms.sections.some((s) => s.body.includes('support@komanavi.app')));
  assert.ok(LEGAL_DOCUMENTS.tokushoho.sections.length >= 3);
  assert.ok(LEGAL_DOCUMENTS.oss.sections.some((s) => s.body.includes('pdfjs-dist')));

  const onboardingSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OnboardingView.tsx'), 'utf8');
  assert.ok(onboardingSrc.includes('私は18歳以上であり、利用規約およびプライバシーポリシーに同意します'));
  assert.ok(onboardingSrc.includes('const [consentChecked, setConsentChecked] = useState(false)'));

  const uniSrc = fs.readFileSync(path.join(repoRoot, 'src/data/universities.ts'), 'utf8');
  const logoSrc = fs.readFileSync(path.join(repoRoot, 'src/components/UniversityLogo.tsx'), 'utf8');
  assert.equal(uniSrc.includes('/assets/universities/'), false, 'Third-party university emblem asset paths must be removed');
  assert.equal(logoSrc.includes('logoPath'), false, 'UniversityLogo must render original geometric monogram');
  assert.equal(fs.existsSync(path.join(repoRoot, 'public/assets/universities')), false, 'Unused public/assets/universities directory must be removed');
});

test('a11y contrast tokens meet WCAG AA and KomaInboxModal back button exposes aria-label', () => {
  const css = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  assert.ok(!css.includes('--kn-text-muted: #9CA3AF'), '--kn-text-muted contrast must be upgraded above 4.5:1');
  const inboxSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaInboxModal.tsx'), 'utf8');
  assert.ok(inboxSrc.includes('aria-label="戻る"'));
});
