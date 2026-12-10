'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';
import { ALL_INITIAL_COURSE_CATALOG, type CourseCatalogItem } from '@/data/courseCatalog';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { getSemesterCapForStudent, getSupportedUniversity } from '@/data/universities';
import { buildCourseAiCacheKey, loadSavedCourseAiTipsCache } from '@/lib/aiClient';
import { fetchLiveV6CoursesByUniversity, mapLiveCoursesToCatalogItems } from '@/lib/komanaviService';
import { isSupabaseConfigured } from '@/lib/supabase';
import { loadAndMergeUniversityDatabase } from '@/lib/universityDbSync';
import type { GraduationSettings, UniversityName } from '@/types/komanavi';

interface UseUniversityCatalogLoaderOptions {
  uni: UniversityName;
  faculty: string;
  year: string;
  setCatalogAvailability: React.Dispatch<React.SetStateAction<{ university: string; hasR2Catalog: boolean } | null>>;
  setSyllabusCourses: React.Dispatch<React.SetStateAction<SyllabusCourseEntry[]>>;
  setGraduationSettings: React.Dispatch<React.SetStateAction<GraduationSettings>>;
  setCourseCatalog: React.Dispatch<React.SetStateAction<CourseCatalogItem[]>>;
}

/** Loads R2/static university course & syllabus catalogs, merges live Supabase courses, and hydrates AI tips cache. */
export function useUniversityCatalogLoader({
  uni,
  faculty,
  year,
  setCatalogAvailability,
  setSyllabusCourses,
  setGraduationSettings,
  setCourseCatalog,
}: UseUniversityCatalogLoaderOptions): void {
  const catalogStudentRef = useRef({ faculty, year });
  catalogStudentRef.current = { faculty, year };

  useEffect(() => {
    let cancelled = false;
    const university = getSupportedUniversity(uni);
    const activeSeedSyllabus = IS_DEMO_SEED_ENABLED && uni === '立命館大学' ? RITSUMEI_SYLLABUS : [];
    setSyllabusCourses(activeSeedSyllabus);
    const liveCatalog =
      isSupabaseConfigured && university ? fetchLiveV6CoursesByUniversity(university.id).catch(() => null) : null;

    void loadAndMergeUniversityDatabase(
      ALL_INITIAL_COURSE_CATALOG,
      activeSeedSyllabus,
      uni
    ).then(async (merged) => {
      if (cancelled) return;
      setCatalogAvailability({ university: uni, hasR2Catalog: merged.hasR2Catalog });
      let nextCatalog = merged.catalog;
      setSyllabusCourses(merged.syllabus);
      if (merged.uniRule) {
        const { faculty: activeFaculty, year: activeYear } = catalogStudentRef.current;
        const capSpec = getSemesterCapForStudent(uni, activeFaculty, activeYear);
        setGraduationSettings((prev) => ({
          ...prev,
          capLimit: capSpec.capLimit || merged.uniRule?.capLimit || prev.capLimit,
          requiredTotalCredits: merged.uniRule?.requiredTotalCredits ?? prev.requiredTotalCredits,
          gpaScale: merged.uniRule?.gpaScale ?? prev.gpaScale,
        }));
      }

      if (liveCatalog && university) {
        const activeRes = await liveCatalog;
        if (cancelled) return;
        const liveItems = activeRes ? mapLiveCoursesToCatalogItems(activeRes.courses, university.name) : [];
        if (liveItems.length > 0) {
          const byCode = new Map<string, CourseCatalogItem>();
          for (const item of nextCatalog) byCode.set(item.courseCode, item);
          for (const item of liveItems) byCode.set(item.courseCode, item);
          nextCatalog = Array.from(byCode.values());
        }
      }

      const cachedTipsMap = loadSavedCourseAiTipsCache();
      if (Object.keys(cachedTipsMap).length > 0) {
        nextCatalog = nextCatalog.map((item) => {
          const hit = cachedTipsMap[buildCourseAiCacheKey(item.universityName || uni, item.courseCode)];
          if (!hit || !Array.isArray(hit.aiStudyTips) || hit.aiStudyTips.length < 8) return item;
          return {
            ...item,
            aiStudyTips: hit.aiStudyTips,
            ...(hit.summaryJp ? { summary: { ...item.summary, jp: hit.summaryJp } } : {}),
            ...(hit.tags && hit.tags.length > 0 ? { tags: hit.tags } : {}),
            ...(hit.sampleReview ? { sampleReview: hit.sampleReview } : {}),
            copyrightSafeNotice: hit.attribution,
            lastAiSyncedAt: '保存済 · 8項目',
          };
        });
      }

      if (!cancelled) setCourseCatalog(nextCatalog);
    });

    return () => {
      cancelled = true;
    };
  }, [uni, setCatalogAvailability, setSyllabusCourses, setGraduationSettings, setCourseCatalog]);
}
