import {
  getUniversityCatalogAliasIds,
  getSupportedUniversity,
  normalizeUniversityCatalogId,
} from '@/data/universities';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import {
  createIndexedDbCatalogBackend,
  catalogCacheKey,
  getCatalogAcademicYear,
  saveLocalCatalogSnapshotToCache,
} from '@/lib/catalog/catalogCache';
import {
  fetchLiveV6CoursesByUniversity,
  mapLiveCoursesToCatalogItems,
} from '@/lib/komanaviService';
import type { CourseCategory, UniversityName } from '@/types/komanavi';
import {
  prepareCatalogIndex,
  type PreparedCatalogIndex,
} from './timetableMatcherCore';
import { cleanRoomLabel } from './cleanRoomLabel';

export * from './timetableMatcherCore';

function coerceCompactCachedRecordToCatalogItem(
  raw: Record<string, unknown>,
  universityName: string,
  universityId: string,
  idx: number
): CourseCatalogItem | null {
  const title = String(raw.t ?? raw.title ?? raw.name ?? '').trim();
  if (!title) return null;
  const code = String(raw.c ?? raw.courseCode ?? raw.course_code ?? raw.code ?? `${universityId.toUpperCase()}-${idx + 1}`).trim();
  const prof = String(raw.p ?? raw.professor ?? raw.professor_name ?? '担当教員').trim();
  const room = cleanRoomLabel(String(raw.r ?? raw.room ?? '')) || '未定';
  const credits = Number(raw.cr ?? raw.credits ?? 2);
  const day = Number(raw.d ?? raw.day ?? -1);
  const period = Number(raw.pe ?? raw.period ?? 0);
  const syllabusUrl =
    typeof (raw.u ?? raw.syllabusUrl ?? raw.syllabus_url) === 'string'
      ? String(raw.u ?? raw.syllabusUrl ?? raw.syllabus_url)
      : undefined;
  const catRaw = String(raw.cat ?? raw.category ?? '専門選択');
  const category: CourseCategory =
    catRaw === '教養' || catRaw === '外国語' || catRaw === '専門必修' || catRaw === '専門選択' || catRaw === '自由'
      ? catRaw
      : '専門選択';

  const campusRaw = String(raw.ca ?? raw.campus ?? raw.campusName ?? raw.campus_name ?? '').trim();
  const campusNameRaw =
    typeof (raw.campusName ?? raw.campus_name) === 'string'
      ? String(raw.campusName ?? raw.campus_name).trim()
      : undefined;

  return {
    universityId,
    universityName,
    courseCode: code,
    day,
    period,
    campus: campusRaw,
    ...(campusNameRaw ? { campusName: campusNameRaw } : {}),
    title,
    room,
    professor: prof,
    credits,
    category,
    syllabusUrl,
    evalBreakdown: String(raw.ev ?? raw.evalBreakdown ?? '公開シラバス基準'),
    examInfo: String(raw.ex ?? raw.examInfo ?? '試験・レポート'),
    tags: Array.isArray(raw.tg ?? raw.tags) ? ((raw.tg ?? raw.tags) as string[]) : ['#シラバス連携'],
    summary: {
      jp: `${universityName} ${title}（${prof}）のローカルカタログ連携講義です。`,
      en: `${universityName} ${title} (${prof})`,
    },
    sampleReview: IS_DEMO_SEED_ENABLED ? '在学生の講義評価を確認できます。' : '',
    overallRating: Number(raw.or ?? raw.overallRating ?? (IS_DEMO_SEED_ENABLED ? 4.2 : 0)) || 0,
    easinessRating: Number(raw.er ?? raw.easinessRating ?? (IS_DEMO_SEED_ENABLED ? 4.0 : 0)) || 0,
    fulfillmentRating: Number(raw.fr ?? raw.fulfillmentRating ?? (IS_DEMO_SEED_ENABLED ? 4.2 : 0)) || 0,
    workloadRating: Number(raw.wr ?? raw.workloadRating ?? (IS_DEMO_SEED_ENABLED ? 3.9 : 0)) || 0,
    attendancePolicy: '公開シラバス準拠',
    aiStudyTips: Array.isArray(raw.aiStudyTips) ? (raw.aiStudyTips as string[]) : [],
    lastAiSyncedAt: 'R2ローカルキャッシュ同期済',
    copyrightSafeNotice: '公開シラバス構造化データ',
    userReviews: [],
  };
}

const catalogSessionCache = new Map<
  string,
  {
    catalog: CourseCatalogItem[];
    catalogIndex: PreparedCatalogIndex;
    source: 'r2-indexeddb' | 'supabase-courses' | 'seed-catalog';
    loadedAt: number;
  }
>();

/**
 * Loads university syllabus catalog with deterministic priority:
 * 1) In-memory `catalogSessionCache` (with pre-computed `PreparedCatalogIndex`)
 * 2) R2-backed IndexedDB local catalog across canonical + alias IDs (0ms read)
 * 3) Passed in-memory / seed catalog filtered to university
 * 4) Lightweight Supabase `courses` fallback ONLY when local catalog is missing
 */
export async function loadPrioritizedCatalogForUniversity(params: {
  universityName: UniversityName;
  existingCatalog: CourseCatalogItem[];
  forceRefresh?: boolean;
  academicYear?: number;
}): Promise<{
  catalog: CourseCatalogItem[];
  catalogIndex: PreparedCatalogIndex;
  source: 'r2-indexeddb' | 'supabase-courses' | 'seed-catalog';
  perf?: { catalog_load_ms: number; source_tier: 'memory' | 'indexeddb' | 'supabase' | 'seed'; course_count: number };
}> {
  const { existingCatalog, forceRefresh } = params;
  const loadStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const university = getSupportedUniversity(params.universityName);
  if (!university) {
    return { catalog: [], catalogIndex: prepareCatalogIndex([]), source: 'seed-catalog' };
  }
  const { id: uniId, name: universityName } = university;
  const academicYear = params.academicYear ?? getCatalogAcademicYear();
  const cacheKey = catalogCacheKey(uniId, academicYear);
  const aliasIds = getUniversityCatalogAliasIds(uniId);
  const aliasSet = new Set(aliasIds.map((id) => id.toLowerCase()));

  const cachedHit = !forceRefresh ? catalogSessionCache.get(cacheKey) : undefined;
  if (cachedHit && cachedHit.catalog.length > 0 && Date.now() - cachedHit.loadedAt < 60_000) {
    const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - loadStartMs).toFixed(2));
    return {
      catalog: cachedHit.catalog,
      catalogIndex: cachedHit.catalogIndex,
      source: cachedHit.source,
      perf: { catalog_load_ms: ms, source_tier: 'memory', course_count: cachedHit.catalog.length },
    };
  }

  const merged = new Map<string, CourseCatalogItem>();
  let source: 'r2-indexeddb' | 'supabase-courses' | 'seed-catalog' = 'seed-catalog';
  let tier: 'memory' | 'indexeddb' | 'supabase' | 'seed' = 'seed';

  try {
    const backend = createIndexedDbCatalogBackend();
    const cachedRecords = await Promise.all(aliasIds.map((id) => backend.get(id, academicYear).catch(() => null)));
    for (const cached of cachedRecords) {
      if (cached?.universityName === universityName && cached.academicYear === academicYear && Array.isArray(cached.courses) && cached.courses.length > 0) {
        cached.courses.forEach((raw, idx) => {
          const rowId = raw.universityId ?? raw.university_id;
          if (typeof rowId === 'string' && !aliasSet.has(rowId.toLowerCase())) return;
          if (raw.universityName != null && raw.universityName !== universityName) return;
          const item = coerceCompactCachedRecordToCatalogItem(raw, universityName, uniId, idx);
          if (item) {
            item.academicYear = String(academicYear);
            merged.set(`${item.courseCode}|${item.title}|${item.professor}`, item);
          }
        });
      }
    }
    if (merged.size > 0) {
      source = 'r2-indexeddb';
      tier = 'indexeddb';
    }
  } catch {
    // IndexedDB unavailable
  }

  for (const item of existingCatalog) {
    if (item.academicYear && !item.academicYear.startsWith(String(academicYear))) continue;
    const itemUniId = normalizeUniversityCatalogId(item.universityId ?? item.universityName ?? '');
    if (item.universityName === universityName || aliasSet.has(itemUniId.toLowerCase())) {
      const k = `${item.courseCode}|${item.title}|${item.professor}`;
      if (!merged.has(k)) merged.set(k, item);
    }
  }

  if (source !== 'r2-indexeddb' && merged.size < 8) {
    try {
      const currentYear = String(academicYear);
      const live = await fetchLiveV6CoursesByUniversity(uniId, {
        lightweight: true,
        academicYear: currentYear,
      });
      if (live.courses.length > 0) {
        const mapped = mapLiveCoursesToCatalogItems(live.courses, universityName);
        for (const item of mapped) {
          merged.set(`${item.courseCode}|${item.title}|${item.professor}`, item);
        }
        source = 'supabase-courses';
        tier = 'supabase';
        void saveLocalCatalogSnapshotToCache({
          uniId,
          academicYear,
          universityName,
          updatedAt: new Date().toISOString(),
          courses: live.courses as unknown as Record<string, unknown>[],
        }).catch(() => {});
      }
    } catch {
      // Keep cached/seed fallback
    }
  }

  const list = Array.from(merged.values());
  const catalogIndex = prepareCatalogIndex(list);
  const loadMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - loadStartMs).toFixed(2));
  const result = { catalog: list, catalogIndex, source };
  catalogSessionCache.set(cacheKey, { ...result, loadedAt: Date.now() });
  return {
    ...result,
    perf: { catalog_load_ms: loadMs, source_tier: tier, course_count: list.length },
  };
}
