import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  buildCourseSearchIndex,
  normalizeJapaneseSearchText,
  queryCourseSearchIndex,
} from '../courseSearchEngine.ts';
import {
  decideCatalogSyncAction,
  catalogCacheKey,
  syncUniversityCatalogFromR2,
} from '../catalogCache.ts';

function createMemoryBackend() {
  const map = new Map();
  return {
    map,
    async get(key, year) {
      return map.get(`${key}:${year}`) ?? null;
    },
    async set(rec) {
      map.set(`${rec.uniId}:${rec.academicYear}`, rec);
    },
    async delete(key, year) {
      map.delete(`${key}:${year}`);
    },
  };
}

describe('Phase A2 Offline Search Engine (Japanese NFKC/Kana + 10k Benchmark)', () => {
  it('normalizes full-width/half-width and folds Katakana to Hiragana interchangeably', () => {
    assert.equal(normalizeJapaneseSearchText('データサイエンス基礎'), normalizeJapaneseSearchText('でーたさいえんす基礎'));
    assert.equal(normalizeJapaneseSearchText('ﾃﾞｰﾀｻｲｴﾝｽ'), normalizeJapaneseSearchText('データサイエンス'));
    assert.equal(normalizeJapaneseSearchText('ＥＮＧＬＩＳＨ　１０１'), 'english 101');
  });

  it('ranks exact code > title prefix > professor and enforces v10/tag filters', () => {
    const sample = [
      {
        courseCode: 'LAW101',
        title: '憲法Ⅰ',
        professor: '高橋 誠',
        room: '以学館1号',
        campus: '衣笠',
        day: 1,
        period: 2,
        credits: 2,
        category: '専門必修',
        evalBreakdown: '期末試験80%・小テスト20%',
        examInfo: '筆記（六法持込可）',
        tags: ['#六法持込可'],
        overallRating: 4.4,
        easinessRating: 3.5,
        fulfillmentRating: 4.8,
        reviewCount: 12,
      },
      {
        courseCode: 'DS201',
        title: 'データサイエンス入門',
        professor: '佐々木 美咲',
        room: 'オンライン',
        campus: 'OIC',
        day: 2,
        period: 3,
        credits: 2,
        category: '教養',
        evalBreakdown: 'レポート100%',
        examInfo: 'テストなし・最終レポート',
        tags: ['#楽単傾向', '#テストなし', '#オンライン'],
        overallRating: 4.7,
        easinessRating: 4.8,
        fulfillmentRating: 4.5,
        reviewCount: 30,
      },
      {
        courseCode: 'ECO102',
        title: '現代データ経済論',
        professor: '高橋 健',
        room: '2号館201',
        campus: '衣笠',
        day: 3,
        period: 1,
        credits: 2,
        category: '専門選択',
        evalBreakdown: '期末試験70%・出席30%',
        examInfo: '筆記試験',
        tags: ['#出席重視'],
        overallRating: 4.1,
        easinessRating: 3.8,
        fulfillmentRating: 4.2,
        reviewCount: 8,
      },
    ];

    const idx = buildCourseSearchIndex('ritsumei', sample, 'v1');

    // Hiragana query matches Katakana title ("でーた" -> "データサイエンス入門" prefix beats substring)
    const rKana = queryCourseSearchIndex(idx, { query: 'でーた' });
    assert.equal(rKana.totalMatched, 2);
    assert.equal(rKana.hits[0].courseCode, 'DS201');

    // Exact course code beats everything
    const rCode = queryCourseSearchIndex(idx, { query: 'law101' });
    assert.equal(rCode.totalMatched, 1);
    assert.equal(rCode.hits[0].courseCode, 'LAW101');

    // Multi-term AND query across title + professor
    const rAnd = queryCourseSearchIndex(idx, { query: '憲法 高橋' });
    assert.equal(rAnd.totalMatched, 1);
    assert.equal(rAnd.hits[0].courseCode, 'LAW101');

    // v10 quick filters
    assert.deepEqual(
      queryCourseSearchIndex(idx, { v10Filter: 'no_exam' }).hits.map((h) => h.courseCode),
      ['DS201']
    );
    assert.deepEqual(
      queryCourseSearchIndex(idx, { v10Filter: 'online' }).hits.map((h) => h.courseCode),
      ['DS201']
    );
    assert.deepEqual(
      queryCourseSearchIndex(idx, { tagFilter: '#六法持込可' }).hits.map((h) => h.courseCode),
      ['LAW101']
    );
  });

  it('searches 10,000 courses in < 15ms via inverted bigram index', () => {
    const bigCatalog = Array.from({ length: 10_000 }, (_, i) => ({
      courseCode: `UNI-${String(i).padStart(5, '0')}`,
      title: i === 7777 ? '量子アルゴリズム特論' : `一般教養講義パターン${i % 400}`,
      professor: i === 7777 ? '中島 悠真' : `担当教員${i % 500}`,
      room: `${(i % 9) + 1}号館${100 + (i % 50)}`,
      campus: 'メイン',
      day: i % 5,
      period: (i % 5) + 1,
      credits: 2,
      category: '専門選択',
      evalBreakdown: '期末試験60%・レポート40%',
      examInfo: i % 4 === 0 ? 'テストなし' : '筆記試験',
      tags: i % 4 === 0 ? ['#楽単傾向', '#テストなし'] : ['#標準構成'],
      overallRating: 3.5 + (i % 15) * 0.1,
      easinessRating: 3.2 + (i % 18) * 0.1,
      fulfillmentRating: 3.6 + (i % 14) * 0.1,
      reviewCount: i % 25,
    }));

    const idx = buildCourseSearchIndex('utokyo', bigCatalog, 'v-10k');
    const res = queryCourseSearchIndex(idx, { query: '量子 あるごりずむ' });
    assert.equal(res.totalMatched, 1);
    assert.equal(res.hits[0].courseCode, 'UNI-07777');
    assert.ok(res.tookMs < 15, `Expected 10k query < 15ms, got ${res.tookMs}ms`);
  });
});

describe('Phase A2 R2 Static Catalog SHA-256 Delta Sync & Gzip Cache', () => {
  it('isolates academic years even with identical hashes, aliases and offline fallback', async () => {
    const backend = createMemoryBackend();
    const params = { uniId: 'ritsumeikan', universityName: '立命館大学', backend, r2CatalogBaseUrl: 'https://catalog.example.org' };
    const fetcher = async (url) => {
      const year = Number(/catalog\/(\d{4})\//.exec(url)?.[1]);
      if (url.endsWith('manifest.json')) return Response.json({ universities: {
        ritsumei: { sha256: 'same-hash', file: `catalog/${year}/courses.json` },
      } });
      return Response.json([{ code: String(year), title: `Year ${year}`, university_id: 'ritsumei' }]);
    };
    const first = await syncUniversityCatalogFromR2({ ...params, academicYear: 2026, fetcher });
    const second = await syncUniversityCatalogFromR2({ ...params, academicYear: 2027, fetcher });
    assert.equal(first.record.academicYear, 2026);
    assert.equal(second.record.academicYear, 2027);
    assert.equal(second.status, 'r2-updated');
    assert.equal(second.record.courses[0].courseCode, '2027');
    assert.ok(backend.map.has(catalogCacheKey('ritsumei', 2026)));
    assert.ok(backend.map.has(catalogCacheKey('ritsumei', 2027)));
    const offline = await syncUniversityCatalogFromR2({ ...params, academicYear: 2028, fetcher: async () => { throw new Error('offline'); } });
    assert.equal(offline.record, null);
    const hit = await syncUniversityCatalogFromR2({ ...params, academicYear: 2026, fetcher });
    assert.equal(hit.status, 'cache-hit-unchanged');
    // A legacy backend returning a different year is rejected before a hash comparison.
    const legacy = await syncUniversityCatalogFromR2({ ...params, academicYear: 2027,
      backend: { ...backend, get: async () => first.record }, fetcher: async () => { throw new Error('offline'); } });
    assert.equal(legacy.record, null);
  });
  it('decides skip-unchanged vs fetch-r2 vs fallback-local accurately', () => {
    assert.equal(
      decideCatalogSyncAction({
        cached: { sha256: 'abc' },
        manifestEntry: { id: 'ritsumei', sha256: 'abc', url: 'catalog/ritsumei.json' },
      }),
      'skip-unchanged'
    );
    assert.equal(
      decideCatalogSyncAction({
        cached: { sha256: 'abc' },
        manifestEntry: { id: 'ritsumei', sha256: 'def', url: 'catalog/ritsumei.json' },
      }),
      'fetch-r2'
    );
    assert.equal(
      decideCatalogSyncAction({ cached: null, manifestEntry: null }),
      'fallback-local'
    );
  });

  it('downloads initial catalog, skips unchanged SHA-256, decodes gzipped updates, and falls back offline', async () => {
    const backend = createMemoryBackend();
    const base = 'https://catalog.komanavi.test';
    let currentSha = 'sha_v1';
    let catalogFetches = 0;
    let offline = false;

    const fetcher = async (url) => {
      if (offline) throw new Error('OFFLINE');
      const u = String(url);
      if (u.endsWith('/catalog/manifest.json')) {
        return new Response(
          JSON.stringify({
            updatedAt: '2026-12-03T00:00:00Z',
            universities: {
              ritsumei: {
                id: 'ritsumei',
                sha256: currentSha,
                url: currentSha === 'sha_v2' ? 'catalog/ritsumei.json.gz' : 'catalog/ritsumei.json',
                gzipped: currentSha === 'sha_v2',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      catalogFetches += 1;
      if (u.endsWith('.json.gz')) {
        const gz = gzipSync(
          Buffer.from(
            JSON.stringify({
              updatedAt: '2026-12-03T02:00:00Z',
              courses: [{ courseCode: 'LAW202', title: '行政法', universityName: '立命館大学' }],
            })
          )
        );
        return new Response(gz, { status: 200, headers: { 'Content-Type': 'application/gzip' } });
      }

      return new Response(
        JSON.stringify({
          updatedAt: '2026-12-03T00:00:00Z',
          courses: [{ courseCode: 'LAW101', title: '憲法Ⅰ', universityName: '立命館大学' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"v1"' } }
      );
    };

    // 1) Initial sync -> fetches v1
    const r1 = await syncUniversityCatalogFromR2({
      uniId: 'ritsumei',
      universityName: '立命館大学',
      r2CatalogBaseUrl: base,
      backend,
      fetcher,
    });
    assert.equal(r1.status, 'r2-updated');
    assert.equal(r1.record?.courses.length, 1);
    assert.equal(catalogFetches, 1);

    // 2) Same SHA-256 -> zero catalog download!
    const r2 = await syncUniversityCatalogFromR2({
      uniId: 'ritsumei',
      universityName: '立命館大学',
      r2CatalogBaseUrl: base,
      backend,
      fetcher,
    });
    assert.equal(r2.status, 'cache-hit-unchanged');
    assert.equal(catalogFetches, 1);

    // 3) New SHA-256 with gzipped `.json.gz` -> streams & decompresses v2!
    currentSha = 'sha_v2';
    const r3 = await syncUniversityCatalogFromR2({
      uniId: 'ritsumei',
      universityName: '立命館大学',
      r2CatalogBaseUrl: base,
      backend,
      fetcher,
    });
    assert.equal(r3.status, 'r2-updated');
    assert.equal(r3.record?.courses[0].courseCode, 'LAW202');
    assert.equal(catalogFetches, 2);

    // 4) Offline -> returns cached v2 seamlessly!
    offline = true;
    const r4 = await syncUniversityCatalogFromR2({
      uniId: 'ritsumei',
      universityName: '立命館大学',
      r2CatalogBaseUrl: base,
      backend,
      fetcher,
    });
    assert.equal(r4.status, 'cache-offline-fallback');
    assert.equal(r4.record?.courses[0].courseCode, 'LAW202');
  });
});
