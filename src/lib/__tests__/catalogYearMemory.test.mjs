import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@/lib/komanaviService') return { url: 'batch1:offline-service', shortCircuit: true };
    let base;
    if (specifier.startsWith('@/')) base = path.join(root, 'src', specifier.slice(2));
    else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:') && !path.extname(specifier))
      base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    if (base) for (const candidate of [base, `${base}.ts`, `${base}.tsx`])
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return next(pathToFileURL(candidate).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'batch1:offline-service') return { format: 'module', shortCircuit: true,
      source: 'export async function fetchLiveV6CoursesByUniversity(){ return {courses:[]}; } export function mapLiveCoursesToCatalogItems(){return [];}' };
    return next(url, context);
  },
});
const { loadPrioritizedCatalogForUniversity } = await import('../timetableMatcher.ts');

test('OCR catalog session memory never returns the previous academic year', async () => {
  const courses = (year) => Array.from({ length: 8 }, (_, i) => ({
    universityId: 'ritsumei', universityName: '立命館大学', academicYear: String(year),
    courseCode: `C${i}`, title: `Course ${year} ${i}`, professor: 'Fixture',
    campus: 'Fixture', room: 'Fixture', day: 0, period: 1, credits: 2,
  }));
  const params = { universityName: '立命館大学' };
  const first = await loadPrioritizedCatalogForUniversity({ ...params, academicYear: 2026, existingCatalog: courses(2026) });
  assert.equal(first.catalog[0].academicYear, '2026');
  const second = await loadPrioritizedCatalogForUniversity({ ...params, academicYear: 2027, existingCatalog: courses(2027) });
  assert.equal(second.catalog[0].academicYear, '2027');
  assert.notEqual(second.perf.source_tier, 'memory');
  const again = await loadPrioritizedCatalogForUniversity({ ...params, academicYear: 2026, existingCatalog: [] });
  assert.equal(again.perf.source_tier, 'memory');
  assert.equal(again.catalog[0].academicYear, '2026');
});
