import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import manifest from '../../../data/univ_v2_55_manifest.json' with { type: 'json' };
import compatibility from '../../../scripts/komanavi_verified_urls_50.json' with { type: 'json' };
import {
  UNIVERSITIES,
  getOnboardingUniversities,
  getSupportedUniversity,
  getUniversityCatalogAliasIds,
  getUniversityMeta,
  matchesUniversityEmail,
  searchUniversities,
} from '../../data/universities.ts';
import { getCatalogAcademicYear, syncUniversityCatalogFromR2 } from '../catalog/catalogCache.ts';

const overseas = [
  'utokyo', 'kyoto', 'osaka', 'tohoku', 'nagoya', 'hokudai', 'isct', 'hitotsubashi', 'kobe',
  'chiba', 'hiroshima', 'okayama', 'kanazawa', 'niigata', 'shinshu', 'tufs',
  'tmu', 'sophia', 'meiji', 'aoyama', 'rikkyo', 'chuo', 'hosei', 'kansai', 'kwansei',
  'doshisha', 'ritsumeikan', 'icu', 'nihon', 'komazawa', 'senshu', 'kindai', 'ryukoku',
  'kyotosangyo', 'konan', 'meijigakuin', 'teikyo', 'fukuoka', 'chibatech',
  'gakushuin', 'kokugakuin', 'seikei', 'shibaura', 'meijo', 'chukyo', 'tohokugakuin', 'kagoshima', 'kyushu',
];
const jpOnly = ['ynu', 'ocha', 'waseda', 'tus', 'toyo', 'kumamoto'];
const blocked = ['keio', 'omu', 'tokai', 'kanagawa', 'kansaigaidai', 'dokkyo', 'nodai', 'saitama'];

test('the app, crawler compatibility file and SQL use the same 55 supported IDs', () => {
  assert.deepEqual(compatibility, manifest);
  assert.equal(UNIVERSITIES.length, 55);
  assert.equal(manifest.universities.filter((u) => u.track === 'track_a_overseas').length, 48);
  assert.equal(manifest.universities.filter((u) => u.track === 'track_b_jp_ip').length, 6);
  assert.equal(manifest.universities.filter((u) => u.track === 'tier0_csv').length, 1);
  assert.deepEqual(
    Object.groupBy(manifest.universities, (u) => u.track).track_a_overseas.map((u) => u.id),
    overseas
  );
  assert.deepEqual(manifest.universities.filter((u) => u.requires_jp_ip).map((u) => u.id).sort(), [...jpOnly].sort());
  assert.deepEqual(manifest.universities.filter((u) => !u.allows_auto_crawl).map((u) => u.id), ['tsukuba']);
  assert.deepEqual(manifest.permanently_excluded_univs, blocked);
  assert.deepEqual(new Set(UNIVERSITIES.map((u) => u.id)), new Set(manifest.universities.map((u) => u.db_id)));
  assert.equal(new Set(UNIVERSITIES.map((u) => u.domain)).size, 55);

  const sql = readFileSync(new URL('../../../supabase/migrations/20261206000000_align_55_universities.sql', import.meta.url), 'utf8');
  const rows = [...sql.matchAll(/^  \('([a-z]+)', '([^']+)', '[^']+', '([^']+)'/gm)];
  assert.deepEqual(rows.map((match) => match.slice(1)), manifest.universities.map((u) => [u.db_id, u.name, u.email_domain]));
});

test('onboarding defaults to all 55 supported universities and searches all 55', () => {
  const featured = getOnboardingUniversities('  ');
  assert.equal(featured.length, 55);
  assert.equal(new Set(featured.map((u) => u.id)).size, 55);
  assert.ok(featured.every((u) => getSupportedUniversity(u.id)));
  for (const school of UNIVERSITIES) {
    assert.ok(getOnboardingUniversities(school.name).includes(school));
  }
  assert.equal(featured.some((u) => u.id === 'kagoshima'), true);
  assert.equal(featured.some((u) => u.id === 'gakushuin'), true);
  assert.ok(getOnboardingUniversities('学習院大学').some((u) => u.id === 'gakushuin'));
  assert.deepEqual(getOnboardingUniversities('慶應義塾大学'), []);
});

test('permanently excluded universities stay out of picker, signup and catalog routing', async () => {
  for (const id of [...blocked, ...manifest.reserve_candidates]) {
    assert.equal(getSupportedUniversity(id), undefined);
    assert.deepEqual(getUniversityCatalogAliasIds(id), []);
    assert.equal(searchUniversities(id).some((u) => u.id === id), false);
    assert.ok(getUniversityMeta(id).campuses.length);
  }
  assert.deepEqual(searchUniversities('慶應義塾大学'), []);
  assert.equal(matchesUniversityEmail('student@keio.jp'), false);
  assert.equal(matchesUniversityEmail('student@omu.ac.jp'), false);
  assert.equal(matchesUniversityEmail('student@tokai.ac.jp'), false);
  const forbidden = () => assert.fail('unsupported university attempted I/O');
  const catalog = await syncUniversityCatalogFromR2({
    uniId: 'keio', universityName: '慶應義塾大学',
    backend: { get: forbidden, set: forbidden, delete: forbidden }, fetcher: forbidden,
  });
  assert.equal(catalog.record, null);
});

test('all eight additions have verified student domains, names, campuses and official syllabus links', () => {
  const expected = {
    gakushuin: ['gakushuin.ac.jp', null],
    kokugakuin: ['kokugakuin.ac.jp', '02:00-05:00'],
    seikei: ['cc.seikei.ac.jp', null],
    shibaura: ['shibaura-it.ac.jp', null],
    meijo: ['ccmailg.meijo-u.ac.jp', null],
    chukyo: ['m.chukyo-u.ac.jp', '03:00-06:00'],
    tohokugakuin: ['g.tohoku-gakuin.ac.jp', '02:00-07:00'],
    kagoshima: ['kadai.jp', null],
  };
  for (const [id, [domain, maintenance]] of Object.entries(expected)) {
    const row = manifest.universities.find((u) => u.id === id);
    const school = getSupportedUniversity(id);
    assert.equal(row.maintenance_window_jst, maintenance);
    assert.equal(row.region, school.region);
    assert.equal(school.domain, '@' + domain);
    assert.match(school.name, /大[学學]$/u);
    assert.match(school.nameEn, /University|Institute of Technology/);
    assert.equal(school.nameKo, undefined);
    assert.equal(new URL(school.syllabusUrl).protocol, 'https:');
    assert.ok(school.campusNames.length > 0);
    assert.equal(school.campuses[0].name, school.campusNames[0]);
    assert.equal(matchesUniversityEmail('student@' + domain.toUpperCase(), school.name), true);
    assert.equal(matchesUniversityEmail('student@' + domain + '.example.org', school.name), false);
    assert.ok(searchUniversities(school.nameEn).includes(school));
  }
  assert.equal(matchesUniversityEmail('student@cc.seikei.ac.jp', 'ritsumei'), false);
  assert.equal(getSupportedUniversity('ritsumeikan').id, 'ritsumei');
  assert.equal(getSupportedUniversity('kwansei').id, 'kwangaku');
  assert.equal(getSupportedUniversity('aoyama').id, 'aogaku');
});

test('missing or empty R2 catalogs for the additions and Track B yield the empty state', async () => {
  const ids = [...overseas.slice(-8), ...jpOnly];
  const base = 'https://catalog.example.org';
  for (const [idx, id] of ids.entries()) {
    const school = getSupportedUniversity(id);
    const result = await syncUniversityCatalogFromR2({
      uniId: id, universityName: school.name, academicYear: 2026, r2CatalogBaseUrl: base,
      backend: { get: async () => null, set: () => assert.fail('empty catalog cached'), delete: async () => {} },
      fetcher: async (url) => url.endsWith('manifest.json')
        ? Response.json({ universities: idx % 2 ? {} : { [id]: { file: 'catalog/2026/empty.json', sha256: 'empty' } } })
        : Response.json([]),
    });
    assert.equal(result.record, null, id);
    assert.equal(result.status, 'cache-offline-fallback', id);
  }
});

test('yearly R2 files preserve DB aliases and expose public metadata only', async () => {
  const urls = [];
  const result = await syncUniversityCatalogFromR2({
    uniId: 'aoyama', universityName: '青山学院大学', academicYear: 2026,
    r2CatalogBaseUrl: 'https://catalog.example.org',
    backend: { get: async () => null, set: async () => {}, delete: async () => {} },
    fetcher: async (url) => {
      urls.push(new URL(url).pathname);
      if (url.endsWith('manifest.json')) {
        return Response.json({ universities: { aogaku: { file: 'catalog/2026/aogaku.v1.json', sha256: 'abc' } } });
      }
      return Response.json([
        { university_id: 'aogaku', code: 'A001', title: '教養', professor: '担当教員', day_period: '火3', credits: 2,
          syllabus_url: 'https://syllabus.aoyama.ac.jp/example', ai_summary_tags: ['#分析'], raw_syllabus_text: 'private text' },
        { university_id: 'keio', code: 'K001', title: 'other university' },
      ]);
    },
  });
  assert.deepEqual(urls, ['/catalog/2026/manifest.json', '/catalog/2026/aogaku.v1.json']);
  assert.equal(result.record.uniId, 'aogaku');
  assert.equal(result.record.courses.length, 1);
  const [course] = result.record.courses;
  assert.equal(course.courseCode, 'A001');
  assert.deepEqual([course.day, course.period, course.credits], [1, 3, 2]);
  assert.deepEqual(course.tags, ['#分析']);
  assert.equal(course.syllabusUrl, 'https://syllabus.aoyama.ac.jp/example');
  assert.doesNotMatch(JSON.stringify(result.record), /raw_syllabus_text|private text/);
  assert.equal(getCatalogAcademicYear(new Date('2027-02-28T14:59:59Z')), 2026);
  assert.equal(getCatalogAcademicYear(new Date('2027-02-28T15:00:00Z')), 2027);
});
