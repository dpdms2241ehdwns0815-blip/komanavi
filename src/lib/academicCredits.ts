import type {
  GpaScaleId,
  GradeLabel,
  GraduationSettings,
  SemesterArchiveRecord,
  TimetableCourse,
} from '../types/komanavi';

const GPA_SCALE_TABLE: Record<GpaScaleId, { max: number; points: Partial<Record<GradeLabel, number | null>> }> = {
  '5.0': {
    max: 5.0,
    points: { 'A+': 5.0, A: 4.0, B: 3.0, C: 2.0, F: 0.0, P: null },
  },
  '4.3': {
    max: 4.3,
    points: { S: 4.3, A: 4.0, B: 3.0, C: 2.0, F: 0.0, P: null },
  },
  '4.0': {
    max: 4.0,
    points: { S: 4.0, A: 3.0, B: 2.0, C: 1.0, F: 0.0, P: null },
  },
};

function resolveEffectiveGrade(course: Pick<TimetableCourse, 'grade' | 'actualGrade'>): GradeLabel {
  return course.actualGrade ?? course.grade;
}

function resolveGradePoints(grade: GradeLabel, scale: GpaScaleId, passFail?: boolean): number | null {
  if (passFail || grade === 'P') return null;
  const spec = GPA_SCALE_TABLE[scale] ?? GPA_SCALE_TABLE['4.0'];
  const direct = spec.points[grade];
  if (direct !== undefined) return direct;
  if (grade === 'A+' || grade === 'S') return spec.max;
  if (grade === 'D') return 1.0;
  return 0.0;
}

export interface TermAcademicSummary {
  registeredCredits: number;
  passedCredits: number;
  failedCredits: number;
  gpaCredits: number;
  gpaWeighted: number;
  termGpa: number;
  confirmedCount: number;
}

export interface CumulativeAcademicSummary {
  term: TermAcademicSummary;
  baseEarnedCredits: number;
  archivedEarnedCredits: number;
  /** Total earned credits before current unarchived term (or including current term if already archived) */
  earnedTotal: number;
  /** True when semesterArchives already contains a snapshot for currentSemesterCode */
  currentSemesterArchived: boolean;
  /** Projected total credits toward graduation (zero double-counting when current semester is archived) */
  projectedTotal: number;
  requiredCredits: number;
  remainingAfterTerm: number;
  progressPct: number;
  /** Effective prior GPA weighted across pre-app earned credits and prior archived semesters */
  effectivePriorGpa: number;
  /** Effective prior GPA credit weight */
  effectivePriorGpaCredits: number;
  /** Overall projected cumulative GPA */
  cumulativeGpa: number;
  /** Required GPA this term to hit settings.targetGpa (null when no GPA-bearing courses exist this term) */
  neededTermGpa: number | null;
}

export function formatSemesterCodeLabel(semesterCode: string): string {
  const clean = (semesterCode || '').trim();
  const m = clean.match(/^(\d{4})-(spring|fall)$/i);
  if (!m) return clean || '今期';
  const year = m[1];
  const season = m[2].toLowerCase() === 'spring' ? '春学期' : '秋学期';
  return `${year}年度 ${season}`;
}

export function isSameSemesterArchive(
  record: Pick<SemesterArchiveRecord, 'semesterCode' | 'semesterLabel'>,
  semesterCodeOrLabel: string
): boolean {
  const targetRaw = (semesterCodeOrLabel || '').trim().toLowerCase();
  if (!targetRaw) return false;
  const targetLabel = formatSemesterCodeLabel(semesterCodeOrLabel).trim().toLowerCase();
  const recCode = (record.semesterCode || '').trim().toLowerCase();
  const recLabel = (record.semesterLabel || '').trim().toLowerCase();
  return (
    (recCode.length > 0 && recCode === targetRaw) ||
    recLabel === targetRaw ||
    recLabel === targetLabel
  );
}

export function computeTermAcademicSummary(
  courses: TimetableCourse[],
  gpaScale: GpaScaleId
): TermAcademicSummary {
  let registeredCredits = 0;
  let passedCredits = 0;
  let failedCredits = 0;
  let gpaCredits = 0;
  let gpaWeighted = 0;
  let confirmedCount = 0;

  for (const c of courses) {
    const cr = Math.max(0, Number(c.credits) || 2);
    registeredCredits += cr;
    const effectiveGrade = resolveEffectiveGrade(c);
    if (c.actualGrade) confirmedCount += 1;

    if (effectiveGrade === 'F' && !c.passFail) {
      failedCredits += cr;
    } else {
      passedCredits += cr;
    }

    const pts = resolveGradePoints(effectiveGrade, gpaScale, c.passFail);
    if (pts !== null) {
      gpaCredits += cr;
      gpaWeighted += cr * pts;
    }
  }

  const termGpa = gpaCredits > 0 ? gpaWeighted / gpaCredits : 0;
  return {
    registeredCredits,
    passedCredits,
    failedCredits,
    gpaCredits,
    gpaWeighted,
    termGpa,
    confirmedCount,
  };
}

export function buildSemesterArchiveSnapshot(params: {
  semesterCode: string;
  semesterLabel?: string;
  courses: TimetableCourse[];
  gpaScale: GpaScaleId;
  nowIso?: string;
}): SemesterArchiveRecord {
  const summary = computeTermAcademicSummary(params.courses, params.gpaScale);
  const label = (params.semesterLabel || formatSemesterCodeLabel(params.semesterCode)).trim();
  return {
    id: `arch_${params.semesterCode || Date.now()}`,
    semesterCode: params.semesterCode,
    semesterLabel: label,
    savedAt: params.nowIso ?? new Date().toISOString(),
    courses: params.courses.map((c) => ({ ...c })),
    earnedCredits: summary.passedCredits,
    gpaCredits: summary.gpaCredits,
    termGpa: Math.round(summary.termGpa * 100) / 100,
    gpaScale: params.gpaScale,
  };
}

export function upsertSemesterArchive(
  archives: SemesterArchiveRecord[],
  record: SemesterArchiveRecord
): SemesterArchiveRecord[] {
  const key = record.semesterCode || record.semesterLabel;
  const idx = archives.findIndex((item) => isSameSemesterArchive(item, key));
  if (idx >= 0) {
    const next = [...archives];
    next[idx] = { ...record, id: archives[idx].id || record.id };
    return next;
  }
  return [record, ...archives];
}

export function resolveAutoSemesterRollover(params: {
  lastActiveSemester?: string;
  currentSemesterCode: string;
  activeCourses: TimetableCourse[];
  semesterArchives: SemesterArchiveRecord[];
  gpaScale: GpaScaleId;
  nowIso?: string;
}): {
  shouldUpdateLastSemester: boolean;
  nextLastSemester: string;
  nextArchives: SemesterArchiveRecord[] | null;
  rolledOverLabel: string | null;
} {
  const current = (params.currentSemesterCode || '').trim();
  const prev = (params.lastActiveSemester || '').trim();
  if (!current) {
    return {
      shouldUpdateLastSemester: false,
      nextLastSemester: prev,
      nextArchives: null,
      rolledOverLabel: null,
    };
  }
  if (!prev) {
    return {
      shouldUpdateLastSemester: true,
      nextLastSemester: current,
      nextArchives: null,
      rolledOverLabel: null,
    };
  }
  if (prev === current) {
    return {
      shouldUpdateLastSemester: false,
      nextLastSemester: current,
      nextArchives: null,
      rolledOverLabel: null,
    };
  }
  // Semester transitioned: automatically snapshot previous semester's credits if courses exist and not yet archived
  if (
    params.activeCourses.length > 0 &&
    !params.semesterArchives.some((a) => isSameSemesterArchive(a, prev))
  ) {
    const snapshot = buildSemesterArchiveSnapshot({
      semesterCode: prev,
      courses: params.activeCourses,
      gpaScale: params.gpaScale,
      nowIso: params.nowIso,
    });
    return {
      shouldUpdateLastSemester: true,
      nextLastSemester: current,
      nextArchives: upsertSemesterArchive(params.semesterArchives, snapshot),
      rolledOverLabel: snapshot.semesterLabel,
    };
  }
  return {
    shouldUpdateLastSemester: true,
    nextLastSemester: current,
    nextArchives: null,
    rolledOverLabel: null,
  };
}

export function computeCumulativeAcademicSummary(params: {
  courses: TimetableCourse[];
  settings: GraduationSettings;
  semesterArchives: SemesterArchiveRecord[];
  currentSemesterCode: string;
}): CumulativeAcademicSummary {
  const { courses, settings, semesterArchives, currentSemesterCode } = params;
  const scaleSpec = GPA_SCALE_TABLE[settings.gpaScale] ?? GPA_SCALE_TABLE['4.0'];
  const clampGpa = (v: number) =>
    Math.round(Math.max(0, Math.min(scaleSpec.max, Number.isFinite(v) ? v : 0)) * 100) / 100;

  const safeBasePriorGpa = clampGpa(settings.priorGpa);
  const safeTargetGpa = clampGpa(settings.targetGpa);
  const requiredCredits = Math.max(60, Math.min(300, Math.round(settings.requiredTotalCredits || 124)));

  const term = computeTermAcademicSummary(courses, settings.gpaScale);
  const baseEarnedCredits = Math.max(
    0,
    Object.values(settings.earnedByCategory).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)
  );

  const currentSemesterArchived = semesterArchives.some((a) =>
    isSameSemesterArchive(a, currentSemesterCode)
  );

  let archivedEarnedCredits = 0;
  let priorArchivedGpaCredits = 0;
  let priorArchivedGpaWeighted = 0;
  let allArchivedGpaCredits = 0;
  let allArchivedGpaWeighted = 0;

  for (const rec of semesterArchives) {
    const earned = Math.max(0, Number(rec.earnedCredits) || 0);
    archivedEarnedCredits += earned;
    const gpaCr = Math.max(0, Number(rec.gpaCredits ?? rec.earnedCredits) || 0);
    const recGpa = clampGpa(rec.termGpa);
    allArchivedGpaCredits += gpaCr;
    allArchivedGpaWeighted += gpaCr * recGpa;

    if (!isSameSemesterArchive(rec, currentSemesterCode)) {
      priorArchivedGpaCredits += gpaCr;
      priorArchivedGpaWeighted += gpaCr * recGpa;
    }
  }

  const earnedTotal = baseEarnedCredits + archivedEarnedCredits;
  // Prevent double-counting when the current semester's courses are already archived
  const projectedTotal = currentSemesterArchived ? earnedTotal : earnedTotal + term.passedCredits;
  const remainingAfterTerm = Math.max(0, requiredCredits - projectedTotal);
  const progressPct = Math.min(100, Math.round((projectedTotal / Math.max(1, requiredCredits)) * 100));

  const effectivePriorGpaCredits = baseEarnedCredits + priorArchivedGpaCredits;
  const effectivePriorGpaWeighted = baseEarnedCredits * safeBasePriorGpa + priorArchivedGpaWeighted;
  const effectivePriorGpa =
    effectivePriorGpaCredits > 0 ? effectivePriorGpaWeighted / effectivePriorGpaCredits : 0;

  const totalGpaCredits = currentSemesterArchived
    ? baseEarnedCredits + allArchivedGpaCredits
    : effectivePriorGpaCredits + term.gpaCredits;
  const totalGpaWeighted = currentSemesterArchived
    ? baseEarnedCredits * safeBasePriorGpa + allArchivedGpaWeighted
    : effectivePriorGpaWeighted + term.gpaWeighted;
  const cumulativeGpa = totalGpaCredits > 0 ? totalGpaWeighted / totalGpaCredits : 0;

  const neededTermGpa =
    term.gpaCredits > 0
      ? (safeTargetGpa * (effectivePriorGpaCredits + term.gpaCredits) - effectivePriorGpaWeighted) /
        term.gpaCredits
      : null;

  return {
    term,
    baseEarnedCredits,
    archivedEarnedCredits,
    earnedTotal,
    currentSemesterArchived,
    projectedTotal,
    requiredCredits,
    remainingAfterTerm,
    progressPct,
    effectivePriorGpa,
    effectivePriorGpaCredits,
    cumulativeGpa,
    neededTermGpa,
  };
}
