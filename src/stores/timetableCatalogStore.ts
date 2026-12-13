'use client';

import type { MapRadiusMeters } from '@/components/MapChapter';
import { ALL_INITIAL_COURSE_CATALOG, type CourseCatalogItem } from '@/data/courseCatalog';
import { IS_DEMO_SEED_ENABLED, getInitialGraduationSettings } from '@/data/seedCore';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { getUniversityMeta } from '@/data/universities';
import type {
  CampusMapData,
  CampusName,
  GraduationSettings,
  PlanCode,
  SemesterArchiveRecord,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';
import { createExternalStore, createFieldSetter, useStoreSnapshot } from './createExternalStore';

export function buildCampusDataForUniversity(
  uniName: UniversityName,
  includeDemoPins = false
): Record<CampusName, CampusMapData> {
  const meta = getUniversityMeta(uniName);
  const entries: Record<string, CampusMapData> = {};
  meta.campuses.forEach((c) => {
    entries[c.name] = {
      campusCode: c.code,
      station: c.station,
      nearbyStations: c.nearbyStations,
      railLines: c.railLines,
      roadMain: c.roadMain,
      roadSub: c.roadSub,
      riverName: c.riverName,
      center: c.center,
      boundary: c.boundary,
      pins: includeDemoPins
        ? [
            {
              id: `mp_${c.code}_1`,
              threadId: 'dm1',
              name: 'はるか',
              sub: '3回生',
              doodleIdx: 26,
              lat: c.center[0] + 0.0018,
              lng: c.center[1] - 0.0022,
              zoneLabel: 'キャンパス外周 500m圏内',
            },
            {
              id: `mp_${c.code}_2`,
              threadId: 'dm2',
              name: 'けんじ',
              sub: '3回生',
              doodleIdx: 27,
              lat: c.center[0] - 0.0021,
              lng: c.center[1] + 0.0024,
              zoneLabel: 'キャンパス外周 500m圏内',
            },
            {
              id: `mp_${c.code}_3`,
              threadId: 'dm4',
              name: 'みんそ',
              sub: '2回生',
              doodleIdx: 30,
              lat: c.center[0] + 0.0011,
              lng: c.center[1] + 0.0019,
              zoneLabel: 'キャンパス外周 500m圏内',
            },
          ]
        : [],
    };
  });
  return entries;
}

export interface TimetableCatalogState extends Record<string, unknown> {
  activePlan: PlanCode;
  plans: Record<PlanCode, TimetableCourse[]>;
  remotePlanIds: Partial<Record<PlanCode, string>>;
  graduationSettings: GraduationSettings;
  semesterArchives: SemesterArchiveRecord[];
  syllabusCourses: SyllabusCourseEntry[];
  courseCatalog: CourseCatalogItem[];
  catalogAvailability: { university: string; hasR2Catalog: boolean } | null;
  courseSearchOpen: boolean;
  searchTriggeredImportOpen: boolean;
  courseSearchQuery: string;
  courseSearchTargetCode: string | null;
  courseSearchTargetProfessor: string | null;
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  mapRadiusMeters: MapRadiusMeters;
}

export const timetableCatalogStore = createExternalStore<TimetableCatalogState>({
  activePlan: 'A',
  plans: { A: [], B: [], C: [] },
  remotePlanIds: {},
  graduationSettings: getInitialGraduationSettings(IS_DEMO_SEED_ENABLED),
  semesterArchives: [],
  syllabusCourses: IS_DEMO_SEED_ENABLED ? RITSUMEI_SYLLABUS : [],
  courseCatalog: ALL_INITIAL_COURSE_CATALOG,
  catalogAvailability: null,
  courseSearchOpen: false,
  searchTriggeredImportOpen: false,
  courseSearchQuery: '',
  courseSearchTargetCode: null,
  courseSearchTargetProfessor: null,
  selectedCampus: '衣笠',
  campusData: buildCampusDataForUniversity('立命館大学', IS_DEMO_SEED_ENABLED),
  mapRadiusMeters: 500,
});

const timetableCatalogActions = {
  setActivePlan: createFieldSetter(timetableCatalogStore, 'activePlan'),
  setPlans: createFieldSetter(timetableCatalogStore, 'plans'),
  setRemotePlanIds: createFieldSetter(timetableCatalogStore, 'remotePlanIds'),
  setGraduationSettings: createFieldSetter(timetableCatalogStore, 'graduationSettings'),
  setSemesterArchives: createFieldSetter(timetableCatalogStore, 'semesterArchives'),
  setSyllabusCourses: createFieldSetter(timetableCatalogStore, 'syllabusCourses'),
  setCourseCatalog: createFieldSetter(timetableCatalogStore, 'courseCatalog'),
  setCatalogAvailability: createFieldSetter(timetableCatalogStore, 'catalogAvailability'),
  setCourseSearchOpen: createFieldSetter(timetableCatalogStore, 'courseSearchOpen'),
  setSearchTriggeredImportOpen: createFieldSetter(timetableCatalogStore, 'searchTriggeredImportOpen'),
  setCourseSearchQuery: createFieldSetter(timetableCatalogStore, 'courseSearchQuery'),
  setCourseSearchTargetCode: createFieldSetter(timetableCatalogStore, 'courseSearchTargetCode'),
  setCourseSearchTargetProfessor: createFieldSetter(timetableCatalogStore, 'courseSearchTargetProfessor'),
  setSelectedCampus: createFieldSetter(timetableCatalogStore, 'selectedCampus'),
  setCampusData: createFieldSetter(timetableCatalogStore, 'campusData'),
  setMapRadiusMeters: createFieldSetter(timetableCatalogStore, 'mapRadiusMeters'),
};

export function useTimetableCatalogStore() {
  const state = useStoreSnapshot(timetableCatalogStore);
  return { ...state, ...timetableCatalogActions };
}
