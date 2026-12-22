import type { CourseCatalogItem } from '@/data/courseCatalog';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import type { SyllabusCourseEntry } from '@/data/syllabus';
import { getSupportedUniversity } from '@/data/universities';
import {
  getCatalogAcademicYear,
  parseMaybeGzipJson,
  saveLocalCatalogSnapshotToCache,
  syncUniversityCatalogFromR2,
} from '@/lib/catalog/catalogCache';
import { resolveCourseFacultyName } from '@/lib/catalog/courseSearchEngine';
import type { GpaScaleId, UniversityName } from '@/types/komanavi';

export interface UniversityAcademicRulePatch {
  gpaScale?: GpaScaleId;
  requiredTotalCredits?: number;
  capLimit?: number;
  gpaFormulaNote?: string;
  faculties?: string[];
}

export interface UniversityProfessorRecord {
  name: string;
  faculty: string;
  specialty?: string;
}

export interface UniversityCampusRecord {
  code?: string;
  name: string;
  station?: string;
  lat?: number;
  lng?: number;
  radiusMeters?: number;
}

export interface UniversityDatabaseJson {
  schemaVersion: string;
  updatedAt: string;
  sourcePolicy: string;
  universityId?: string;
  universityName?: string;
  shortName?: string;
  domain?: string;
  syllabusPublicUrl?: string;
  universityRules?: Record<string, UniversityAcademicRulePatch>;
  campuses?: UniversityCampusRecord[];
  professors?: UniversityProfessorRecord[];
  courses?: CourseCatalogItem[];
}

interface UniversityIndexManifest {
  schemaVersion: string;
  totalUniversities: number;
  universities: Record<
    string,
    {
      id: string;
      shortName: string;
      domain: string;
      file: string;
      courseCount: number;
      professorCount: number;
      facultyCount: number;
    }
  >;
}

let cachedIndexManifest: UniversityIndexManifest | null = null;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 10_000): Promise<Response> {
  if (typeof AbortController !== 'function' || typeof setTimeout !== 'function') {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchUniversityIndex(): Promise<UniversityIndexManifest | null> {
  if (cachedIndexManifest) return cachedIndexManifest;
  try {
    const resp = await fetchWithTimeout('/data/universities/index.json', { cache: 'no-store' }, 8_000);
    if (!resp.ok) return null;
    cachedIndexManifest = (await resp.json()) as UniversityIndexManifest;
    return cachedIndexManifest;
  } catch {
    return null;
  }
}

/**
 * Loads ONLY the isolated per-university DB (`/data/universities/<uni_id>.json`) for `activeUni`.
 * Guarantees that academic rules, faculties, professors, campuses, and courses from other universities
 * are strictly excluded.
 */
export async function loadAndMergeUniversityDatabase(
  baseCatalog: CourseCatalogItem[],
  baseSyllabus: SyllabusCourseEntry[],
  activeUni: UniversityName
): Promise<{
  updatedAt: string | null;
  catalog: CourseCatalogItem[];
  hasR2Catalog: boolean;
  syllabus: SyllabusCourseEntry[];
  uniRule: UniversityAcademicRulePatch | null;
  professors: UniversityProfessorRecord[];
  campuses: UniversityCampusRecord[];
}> {
  const university = getSupportedUniversity(activeUni);
  activeUni = university?.name ?? activeUni;
  const ownBaseCatalog = university ? baseCatalog.filter((c) => c.universityName === activeUni) : [];
  const ownBaseSyllabus = activeUni === '立命館大学' ? baseSyllabus : [];
  const fallback = {
    updatedAt: null,
    catalog: ownBaseCatalog,
    hasR2Catalog: false,
    syllabus: ownBaseSyllabus,
    uniRule: null,
    professors: [],
    campuses: [],
  };

  if (!university || typeof window === 'undefined') {
    return fallback;
  }

  try {
    const uniId = university.id;

    // Phase A2: R2 Static Catalog SHA-256 Delta Sync + IndexedDB Offline Cache first
    const r2Sync = await syncUniversityCatalogFromR2<CourseCatalogItem>({
      uniId,
      universityName: activeUni,
      academicYear: getCatalogAcademicYear(),
    }).catch(() => ({ status: 'not-configured' as const, record: null }));

    const hasR2Catalog = r2Sync.record?.source === 'r2-static' && r2Sync.record.courses.length > 0;
    let payload: UniversityDatabaseJson | null = null;
    if (r2Sync.record && Array.isArray(r2Sync.record.courses) && r2Sync.record.courses.length > 0) {
      payload = {
        schemaVersion: 'r2-catalog-v2',
        updatedAt: r2Sync.record.updatedAt,
        sourcePolicy: r2Sync.record.source,
        universityId: uniId,
        universityName: activeUni,
        courses: r2Sync.record.courses,
        professors: r2Sync.record.professors,
        campuses: r2Sync.record.campuses,
        universityRules: r2Sync.record.uniRule
          ? { [activeUni]: r2Sync.record.uniRule as UniversityAcademicRulePatch }
          : undefined,
      };
    }

    // Also merge local static curated `/data/universities/{uniId}.json.gz` courses when available
    // so curated scheduled/campus courses remain searchable alongside R2 unrated bulk catalogs.
    let localCuratedCourses: CourseCatalogItem[] = [];
    try {
      const index = await fetchUniversityIndex();
      const uniEntry = index?.universities?.[activeUni];
      const targetUrl = uniEntry?.file ?? '/data/university_db.json';
      const resp = await fetchWithTimeout(targetUrl, { cache: 'no-store' }, 10_000);
      if (resp.ok) {
        const localPayload = await parseMaybeGzipJson<UniversityDatabaseJson>(resp);
        if (!localPayload.universityName || localPayload.universityName === activeUni) {
          localCuratedCourses = Array.isArray(localPayload.courses)
            ? localPayload.courses.filter((c) => c && c.courseCode && c.title && c.universityName === activeUni)
            : [];
          if (!payload) {
            payload = localPayload;
            if (localCuratedCourses.length > 0) {
              void saveLocalCatalogSnapshotToCache({
                uniId,
                universityName: activeUni,
                updatedAt: localPayload.updatedAt ?? new Date().toISOString(),
                courses: localCuratedCourses,
                professors: localPayload.universityName === activeUni ? localPayload.professors : undefined,
                campuses: localPayload.universityName === activeUni ? localPayload.campuses : undefined,
                uniRule: (localPayload.universityRules?.[activeUni] as Record<string, unknown> | undefined) ?? null,
              });
            }
          }
        }
      }
    } catch {
      // Ignore optional local static enrichment fetch errors
    }

    if (!payload) {
      return fallback;
    }

    const r2IncomingCourses = Array.isArray(payload.courses)
      ? payload.courses.filter((c) => c && c.courseCode && c.title && c.universityName === activeUni)
      : [];
    const incomingCourses =
      localCuratedCourses.length > 0 && payload !== null && hasR2Catalog
        ? [...localCuratedCourses, ...r2IncomingCourses]
        : r2IncomingCourses;
    const quarantineUnverifiedLocalCourses = hasR2Catalog || !IS_DEMO_SEED_ENABLED;
    const isUnverifiedPlaceholderProfessor = (course: CourseCatalogItem) =>
      /^(担当教員|担当教員未設定|未設定|不明)$/u.test(String(course.professor ?? '').trim());

    // Strict per-university isolation: merge only courses belonging to activeUni
    const sanitizeCatalogItem = (c: CourseCatalogItem): CourseCatalogItem => {
      const resolvedFaculty = resolveCourseFacultyName(c);
      if (IS_DEMO_SEED_ENABLED) {
        return { ...c, universityName: activeUni, ...(resolvedFaculty ? { facultyName: resolvedFaculty } : {}) };
      }
      const rawReviews = Array.isArray(c.userReviews) ? c.userReviews : [];
      const realReviews = rawReviews.filter(
        (r) => r && typeof r.id === 'string' && !r.id.startsWith('cr_')
      );
      return {
        ...c,
        universityName: activeUni,
        ...(resolvedFaculty ? { facultyName: resolvedFaculty } : {}),
        sampleReview: '',
        userReviews: realReviews,
        ...(realReviews.length === 0
          ? {
              overallRating: 0,
              easinessRating: 0,
              fulfillmentRating: 0,
              workloadRating: 0,
            }
          : {}),
      };
    };

    const byCode = new Map<string, CourseCatalogItem>();
    for (const c of ownBaseCatalog) {
      if (!quarantineUnverifiedLocalCourses || !isUnverifiedPlaceholderProfessor(c)) {
        byCode.set(c.courseCode, sanitizeCatalogItem(c));
      }
    }
    for (const c of incomingCourses) {
      if (quarantineUnverifiedLocalCourses && isUnverifiedPlaceholderProfessor(c) && (!hasR2Catalog || localCuratedCourses.includes(c))) continue;
      byCode.set(c.courseCode, sanitizeCatalogItem(c));
    }
    const isolatedCatalog = Array.from(byCode.values());

    // Build isolated syllabus quick-pick list strictly for activeUni
    const sylByCode = new Map<string, SyllabusCourseEntry>();
    for (const s of ownBaseSyllabus) sylByCode.set(s.courseCode, s);
    for (const c of isolatedCatalog) {
      if (!sylByCode.has(c.courseCode)) {
        sylByCode.set(c.courseCode, {
          courseCode: c.courseCode,
          day: c.day,
          period: c.period,
          campus: c.campusName ?? c.campus ?? '',
          title: c.title,
          professor: c.professor,
          room: c.room,
          credits: c.credits,
          evalBreakdown: c.evalBreakdown,
          examInfo: c.examInfo,
          tags: c.tags,
          summary: c.summary,
          sampleReview: c.sampleReview ?? '',
        });
      }
    }

    const uniRule = payload.universityRules?.[activeUni] ?? null;
    return {
      updatedAt: payload.updatedAt ?? null,
      catalog: isolatedCatalog,
      hasR2Catalog,
      syllabus: Array.from(sylByCode.values()),
      uniRule,
      professors: payload.universityName === activeUni && Array.isArray(payload.professors) ? payload.professors : [],
      campuses: payload.universityName === activeUni && Array.isArray(payload.campuses) ? payload.campuses : [],
    };
  } catch {
    return fallback;
  }
}
