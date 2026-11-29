import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { SyllabusCourseEntry } from '@/data/syllabus';
import type { GpaScaleId, UniversityName } from '@/types/komanavi';

export interface UniversityAcademicRulePatch {
  gpaScale?: GpaScaleId;
  requiredTotalCredits?: number;
  capLimit?: number;
  faculties?: string[];
}

export interface UniversityDatabaseJson {
  schemaVersion: string;
  updatedAt: string;
  sourcePolicy: string;
  universityRules?: Record<string, UniversityAcademicRulePatch>;
  courses?: CourseCatalogItem[];
}

/**
 * Automatically fetches `/data/university_db.json` (generated/updated by scheduled crawler + Gemini)
 * and safely merges copyright-compliant university rules & courses into the live client catalog.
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
}> {
  if (typeof window === 'undefined') {
    return { updatedAt: null, catalog: baseCatalog, syllabus: baseSyllabus, uniRule: null };
  }

  try {
    const resp = await fetch('/data/university_db.json', { cache: 'no-store' });
    if (!resp.ok) {
      return { updatedAt: null, catalog: baseCatalog, syllabus: baseSyllabus, uniRule: null };
    }
    const payload = (await resp.json()) as UniversityDatabaseJson;
    const incomingCourses = Array.isArray(payload.courses) ? payload.courses : [];

    // Deduplicate by courseCode so external JSON updates safely override or append courses
    const byCode = new Map<string, CourseCatalogItem>();
    for (const c of baseCatalog) byCode.set(c.courseCode, c);
    for (const c of incomingCourses) {
      if (c && c.courseCode && c.title && c.copyrightSafeNotice) {
        byCode.set(c.courseCode, c);
      }
    }
    const mergedCatalog = Array.from(byCode.values());

    // Merge uni-matched entries into quick-pick syllabus entries
    const sylByCode = new Map<string, SyllabusCourseEntry>();
    for (const s of baseSyllabus) sylByCode.set(s.courseCode, s);
    for (const c of mergedCatalog) {
      if (c.universityName === activeUni && !sylByCode.has(c.courseCode)) {
        sylByCode.set(c.courseCode, {
          courseCode: c.courseCode,
          day: c.day,
          period: c.period,
          campus: c.campus,
          title: c.title,
          room: c.room,
          professor: c.professor,
          credits: c.credits,
          evalBreakdown: c.evalBreakdown,
          examInfo: c.examInfo,
          tags: c.tags,
          summary: c.summary,
          sampleReview: c.sampleReview,
        });
      }
    }

    const uniRule = payload.universityRules?.[activeUni] ?? null;

    return {
      updatedAt: payload.updatedAt ?? null,
      catalog: mergedCatalog,
      syllabus: Array.from(sylByCode.values()),
      uniRule,
    };
  } catch {
    return { updatedAt: null, catalog: baseCatalog, syllabus: baseSyllabus, uniRule: null };
  }
}
