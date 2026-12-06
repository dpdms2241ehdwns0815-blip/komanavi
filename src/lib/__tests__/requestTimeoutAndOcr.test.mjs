import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { withRequestTimeout } from '../requestTimeout.ts';

test('timeout aborts the actual request and preserves caller cancellation', async () => {
  const parent = new AbortController();
  const waitForAbort = (signal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });
  await assert.rejects(withRequestTimeout(5, waitForAbort), { name: 'TimeoutError' });
  const pending = withRequestTimeout(500, waitForAbort, parent.signal);
  parent.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(await withRequestTimeout(20, async () => 'ok'), 'ok');
});

test('OCR keeps a rejected personal key off the server and requires explicit sample mode', async () => {
  const fakeAi = 'data:text/javascript,export async function extractTimetableWithByokVision() { return {ok:false,error:"Personal key rejected"}; }';
  const fakeSupabase = 'data:text/javascript,export const isSupabaseConfigured=true; export let calls=0; export const supabase={functions:{async invoke(){calls++;return {data:{ok:false,error:"Quota exhausted"},error:null};}}};';
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@/lib/aiClient') return nextResolve(fakeAi, context);
      if (specifier === '@/lib/supabase') return nextResolve(fakeSupabase, context);
      if (specifier === '@/lib/requestTimeout') return nextResolve(new URL('../requestTimeout.ts', import.meta.url).href, context);
      return nextResolve(specifier, context);
    },
  });
  try {
    const { extractTimetableFromDataUrl } = await import('../timetableParser.ts');
    const state = await import(fakeSupabase);
    const image = 'data:image/png;base64,AAAA';
    const personal = await extractTimetableFromDataUrl(image, { provider: 'gemini', apiKey: 'fixture' });
    assert.equal(personal.error, 'Personal key rejected');
    assert.equal(state.calls, 0);
    const practice = await extractTimetableFromDataUrl(image, undefined, { sample: true });
    assert.equal(practice.source, 'sample-vision');
    assert.equal(state.calls, 0);
    const server = await extractTimetableFromDataUrl(image);
    assert.equal(server.error, 'Quota exhausted');
    assert.equal(state.calls, 1);
  } finally {
    hooks.deregister();
  }
});

test('admin OCR submission review tab and RLS migration enforce master-only status review', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const adminSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261206030000_stage_timetable_ocr_submissions.sql'),
    'utf8'
  );

  assert.ok(adminSrc.includes("'ocr_review'"));
  assert.ok(adminSrc.includes("from('timetable_ocr_submissions')"));
  assert.ok(adminSrc.includes("handleOcrDecision(row.id, 'accepted')"));
  assert.ok(adminSrc.includes("handleOcrDecision(row.id, 'rejected')"));

  assert.ok(migrationSql.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(migrationSql.includes('GRANT SELECT, UPDATE (status) ON public.timetable_ocr_submissions TO authenticated'));
  assert.ok(migrationSql.includes('timetable_ocr_submissions_master_read'));
  assert.ok(migrationSql.includes('timetable_ocr_submissions_master_update'));
});
