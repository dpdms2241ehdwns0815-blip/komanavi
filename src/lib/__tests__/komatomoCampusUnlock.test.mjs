import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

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

const {
  buildKomatomoUnlockFallback,
  clearKomatomoUnlockCache,
  evaluateKomatomoUnlockStatus,
  fetchKomatomoUnlockStatus,
  normalizeKomatomoUnlockRpcRow,
  resolveKomatomoUnlockAliases,
} = await import('../komatomoUnlockService.ts');

const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('evaluateKomatomoUnlockStatus enforces 49 locked vs 50 unlocked, permanent unlock, and force open', () => {
  const at49 = evaluateKomatomoUnlockStatus({
    universityId: 'utokyo',
    verifiedCount: 49,
    threshold: 50,
    unlockedAt: null,
    isForceOpen: false,
  });
  assert.equal(at49.universityId, 'utokyo');
  assert.equal(at49.isUnlocked, false);
  assert.equal(at49.remainingCount, 1);
  assert.equal(at49.progressPercent, 98);

  const at50 = evaluateKomatomoUnlockStatus({
    universityId: 'utokyo',
    verifiedCount: 50,
    threshold: 50,
    unlockedAt: null,
    isForceOpen: false,
  });
  assert.equal(at50.isUnlocked, true);
  assert.equal(at50.remainingCount, 0);
  assert.equal(at50.progressPercent, 100);

  // Permanent unlock: stays open even if verified count later drops back to 49
  const droppedTo49AfterUnlock = evaluateKomatomoUnlockStatus({
    universityId: 'utokyo',
    verifiedCount: 49,
    threshold: 50,
    unlockedAt: '2026-12-16T00:00:00Z',
    isForceOpen: false,
  });
  assert.equal(droppedTo49AfterUnlock.isUnlocked, true);
  assert.equal(droppedTo49AfterUnlock.remainingCount, 0);
  assert.equal(droppedTo49AfterUnlock.progressPercent, 100);

  // Force open: 0 members still unlocks immediately
  const forcedAt0 = evaluateKomatomoUnlockStatus({
    universityId: 'doshisha',
    verifiedCount: 0,
    threshold: 50,
    unlockedAt: null,
    isForceOpen: true,
  });
  assert.equal(forcedAt0.isUnlocked, true);
  assert.equal(forcedAt0.isForceOpen, true);
  assert.equal(forcedAt0.remainingCount, 0);
});

test('Ritsumeikan aliases (ritsumei / ritsumeikan / 立命館大学) unlock at 0 verified members', async () => {
  clearKomatomoUnlockCache();

  for (const input of ['ritsumei', 'ritsumeikan', '立命館大学']) {
    const aliasInfo = resolveKomatomoUnlockAliases(input);
    assert.equal(aliasInfo.canonicalId, 'ritsumei');
    assert.ok(aliasInfo.aliases.includes('ritsumei'));
    assert.ok(aliasInfo.aliases.includes('ritsumeikan'));

    const fallback = buildKomatomoUnlockFallback(input);
    assert.equal(fallback.universityId, 'ritsumei');
    assert.equal(fallback.verifiedCount, 0);
    assert.equal(fallback.isUnlocked, true);
    assert.equal(fallback.isForceOpen, true);

    const normalizedRpc = normalizeKomatomoUnlockRpcRow(
      {
        university_id: input === 'ritsumeikan' ? 'ritsumeikan' : 'ritsumei',
        verified_count: 0,
        threshold: 50,
        is_unlocked: true,
        is_force_open: true,
        unlocked_at: null,
      },
      input
    );
    assert.equal(normalizedRpc.universityId, 'ritsumei');
    assert.equal(normalizedRpc.isUnlocked, true);
    assert.equal(normalizedRpc.isForceOpen, true);

    const fetched = await fetchKomatomoUnlockStatus(input);
    assert.equal(fetched.universityId, 'ritsumei');
    assert.equal(fetched.isUnlocked, true);
    assert.equal(fetched.isForceOpen, true);
  }
});

test('SQL migration, UI gate component, and KomaTomoChapter preserve security and Tailwind v3 rules', () => {
  const migration = read('supabase/migrations/20261216010000_komatomo_campus_unlock.sql');
  const gate = read('src/components/koma/KomaTomoUnlockGate.tsx');
  const chapter = read('src/components/KomaTomoChapter.tsx') + '\n' + read('src/components/koma/KomaTomoChapterEntryViews.tsx');
  const boardParent = read('src/components/HomeBoardChapter.tsx') + read('src/components/home/HomeBoardChapterView.tsx');
  assert.match(boardParent, /<BoardOverlays\b/);
  const board = boardParent + '\n' + read('src/components/board/BoardOverlays.tsx') + '\n' + read('src/components/board/BoardPostDetailOverlay.tsx');

  // DB contracts: idempotent columns, permanent hub update, SECURITY DEFINER RPC, zero direct SELECT loosening
  assert.ok(migration.includes('komatomo_unlock_threshold integer not null default 50'));
  assert.ok(migration.includes('komatomo_unlocked_at timestamptz null'));
  assert.ok(migration.includes('komatomo_force_open boolean not null default false'));
  assert.match(migration, /where id in \('ritsumei', 'ritsumeikan'\)/);
  assert.ok(migration.includes('get_university_komatomo_unlock_status(p_university_id text)'));
  assert.ok(migration.includes('set search_path = public, auth, pg_temp'));
  assert.ok(migration.includes('grant execute on function public.get_university_komatomo_unlock_status(text) to anon, authenticated, service_role'));
  assert.equal(/create policy.*on public\.users.*using\s*\(\s*true/i.test(migration), false);

  // UI gate contracts
  assert.ok(gate.includes('同期にシェアしてあと1人集める'));
  assert.ok(gate.includes('.ac.jp認証して+1人カウントする'));
  assert.ok(gate.includes('https://komanavi.app'));
  assert.ok(gate.includes('kn-toss-btn-gradient'));
  assert.ok(chapter.includes('<KomaTomoUnlockGate'));
  assert.ok(chapter.includes('fetchKomatomoUnlockStatus'));

  // Immediate blocked-comment hiding in Board detail modal
  assert.ok(board.includes('unblockedComments'));

  // Zero invalid Tailwind v3 var opacity syntax
  for (const [name, src] of [
    ['KomaTomoUnlockGate.tsx', gate],
    ['KomaTomoChapter.tsx', chapter],
    ['HomeBoardChapter.tsx', board],
  ]) {
    assert.equal(/var\(--kn-[^)]+\)\//.test(src), false, `Invalid Tailwind var opacity syntax in ${name}`);
  }
});
