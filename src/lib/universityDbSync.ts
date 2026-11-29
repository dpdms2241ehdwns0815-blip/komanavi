import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { SyllabusCourseEntry } from '@/data/syllabus';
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

async function fetchUniversityIndex(): Promise<UniversityIndexManifest | null> {
  if (cachedIndexManifest) return cachedIndexManifest;
  try {
    const resp = await fetch('/data/universities/index.json', { cache: 'no-store' });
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
  syllabus: SyllabusCourseEntry[];
  uniRule: UniversityAcademicRulePatch | null;
  professors: UniversityProfessorRecord[];
  campuses: UniversityCampusRecord[];
}> {
  const ownBaseCatalog = baseCatalog.filter((c) => c.universityName === activeUni);
  const ownBaseSyllabus = activeUni === '立命館大学' ? baseSyllabus : [];

  if (typeof window === 'undefined') {
    return {
      updatedAt: null,
      catalog: ownBaseCatalog,
      syllabus: ownBaseSyllabus,
      uniRule: null,
      professors: [],
      campuses: [],
    };
  }

  try {
    const index = await fetchUniversityIndex();
    const uniEntry = index?.universities?.[activeUni];
    const targetUrl = uniEntry?.file ?? '/data/university_db.json';
    const resp = await fetch(targetUrl, { cache: 'no-store' });
    if (!resp.ok) {
      return {
        updatedAt: null,
        catalog: ownBaseCatalog,
        syllabus: ownBaseSyllabus,
        uniRule: null,
        professors: [],
        campuses: [],
      };
    }

    const payload = (await resp.json()) as UniversityDatabaseJson;
    const incomingCourses = Array.isArray(payload.courses)
      ? payload.courses.filter((c) => c && c.courseCode && c.title && c.universityName === activeUni)
      : [];

    // Strict per-university isolation: merge only courses belonging to activeUni
    const byCode = new Map<string, CourseCatalogItem>();
    for (const c of ownBaseCatalog) byCode.set(c.courseCode, c);
    for (const c of incomingCourses) {
      byCode.set(c.courseCode, {
        ...c,
        universityName: activeUni,
      });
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
      syllabus: Array.from(sylByCode.values()),
      uniRule,
      professors: Array.isArray(payload.professors) ? payload.professors : [],
      campuses: Array.isArray(payload.campuses) ? payload.campuses : [],
    };
  } catch {
    return {
      updatedAt: null,
      catalog: ownBaseCatalog,
      syllabus: ownBaseSyllabus,
      uniRule: null,
      professors: [],
      campuses: [],
    };
  }
}
