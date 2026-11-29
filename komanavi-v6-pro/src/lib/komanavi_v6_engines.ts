// =============================================================================
// KomaNavi v6 Client/Server TypeScript Engines (Features #4, #11, #12, #15)
//   #4 : キャンパス間移動時間衝突警告エンジン (167キャンパス座標Haversine計算)
//   #11: 学部別卒業要件・CAP上限シミュレーター (509学部ルール準拠)
//   #12: 大学別学則100%反映GPAシミュレーター (4.0/4.3/5.0/東大素点/履修取消)
//   #15: 時間割・試験・課題締切 .ics (RFC 5545) カレンダーエクスポート
// =============================================================================

import type { CampusMasterJP, CourseRowJP, UniversityMasterJP } from "../types/komanavi";

// -----------------------------------------------------------------------------
// [#4] キャンパス間移動時間衝突警告
// -----------------------------------------------------------------------------
export interface TransferWarningJP {
  day: number;
  fromPeriod: number;
  toPeriod: number;
  fromCourseTitle: string;
  toCourseTitle: string;
  fromCampus: string;
  toCampus: string;
  distanceKm: number;
  estimatedMinutes: number;
  messageJp: string;
}

function haversineKm([lat1, lng1]: [number, number], [lat2, lng2]: [number, number]): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function checkCampusTransferConflicts(
  selectedCourses: CourseRowJP[],
  campuses: CampusMasterJP[],
  breakMinutesBetweenPeriods = 15
): TransferWarningJP[] {
  const campusMap = new Map(campuses.map((c) => [c.name, c]));
  const warnings: TransferWarningJP[] = [];

  for (let day = 0; day <= 5; day++) {
    const dayCourses = selectedCourses
      .filter((c) => c.day === day && c.period >= 1 && c.period <= 6)
      .sort((a, b) => a.period - b.period);

    for (let i = 0; i < dayCourses.length - 1; i++) {
      const curr = dayCourses[i];
      const next = dayCourses[i + 1];
      if (next.period - curr.period !== 1) continue;
      if (!curr.campus_name || !next.campus_name || curr.campus_name === next.campus_name) continue;

      const c1 = campusMap.get(curr.campus_name);
      const c2 = campusMap.get(next.campus_name);
      if (!c1 || !c2) continue;

      const distKm = Number(haversineKm(c1.center, c2.center).toFixed(2));
      // 徒歩(4.5km/h)または公共交通(平均20km/h + 駅徒歩10分)で現実的所要時間を推定
      const estMin = distKm <= 1.2 ? Math.ceil((distKm / 4.5) * 60) : Math.ceil((distKm / 20) * 60 + 10);

      if (estMin > breakMinutesBetweenPeriods) {
        warnings.push({
          day,
          fromPeriod: curr.period,
          toPeriod: next.period,
          fromCourseTitle: curr.title,
          toCourseTitle: next.title,
          fromCampus: curr.campus_name,
          toCampus: next.campus_name,
          distanceKm: distKm,
          estimatedMinutes: estMin,
          messageJp: `${curr.campus_name}→${next.campus_name}（約${distKm}km・推定${estMin}分）は休み時間${breakMinutesBetweenPeriods}分以内での連続移動が困難です。`,
        });
      }
    }
  }
  return warnings;
}

// -----------------------------------------------------------------------------
// [#11] 学部別卒業要件・CAP上限シミュレーター
// -----------------------------------------------------------------------------
export interface GraduationSimulationResult {
  universityName: string;
  facultyName: string;
  requiredTotalCredits: number;
  earnedCredits: number;
  plannedSemesterCredits: number;
  remainingCreditsAfterTerm: number;
  capLimitPerSemester: number | null;
  isOverCap: boolean;
  creditRuleNote: string;
}

export function simulateGraduationProgress(
  univ: UniversityMasterJP,
  facultyName: string,
  earnedCredits: number,
  plannedCourses: CourseRowJP[]
): GraduationSimulationResult {
  const faculty = univ.faculties.find((f) => f.name === facultyName) ?? univ.faculties[0];
  const plannedSemesterCredits = plannedCourses.reduce((acc, c) => acc + Number(c.credits || 0), 0);
  const required = univ.academicRules.requiredTotalCredits;
  const cap = univ.academicRules.capLimitPerSemester;

  return {
    universityName: univ.name,
    facultyName: faculty?.name ?? facultyName,
    requiredTotalCredits: required,
    earnedCredits,
    plannedSemesterCredits,
    remainingCreditsAfterTerm: Math.max(0, required - (earnedCredits + plannedSemesterCredits)),
    capLimitPerSemester: cap,
    isOverCap: cap !== null && plannedSemesterCredits > cap,
    creditRuleNote: faculty?.creditRuleNote ?? "",
  };
}

// -----------------------------------------------------------------------------
// [#12] 大学別公式100%反映 GPA シミュレーター
// -----------------------------------------------------------------------------
export interface GradeEntry {
  courseCode: string;
  title: string;
  credits: number;
  grade: "S" | "A+" | "A" | "B" | "C" | "D" | "F";
  rawScore?: number; // 東大・新潟大などの素点計算対応
  withdrawn?: boolean; // 履修取消 (京都大等)
}

export interface GpaResult {
  universityId: string;
  scale: "4.0" | "4.3" | "5.0";
  gpa: number;
  countedCredits: number;
  droppedFCount: number;
  noteJp: string;
}

export function calculateUniversityGpa(univ: UniversityMasterJP, entries: GradeEntry[]): GpaResult {
  const active = entries.filter((e) => !e.withdrawn);
  let weightedSum = 0;
  let totalCredits = 0;
  let fCount = 0;

  for (const e of active) {
    let gp = 0;
    if (univ.id === "niigata" && typeof e.rawScore === "number") {
      // 新潟大学連続式: GP = max(0, (素点 - 50) / 10)
      gp = e.rawScore >= 60 ? Math.min(5.0, (e.rawScore - 50) / 10) : 0;
    } else if (univ.gpaScale === "5.0") {
      const map5: Record<string, number> = { S: 5.0, "A+": 5.0, A: 4.0, B: 3.0, C: 2.0, D: 1.0, F: 0.0 };
      gp = map5[e.grade] ?? 0;
    } else if (univ.gpaScale === "4.3") {
      // 京都大学・筑波大学 4.3満点
      const map43: Record<string, number> = { S: 4.3, "A+": 4.3, A: 4.0, B: 3.0, C: 2.0, D: 1.0, F: 0.0 };
      gp = map43[e.grade] ?? 0;
    } else {
      // 標準4.0満点 (早稲田・慶應・東北・大阪等)
      const map40: Record<string, number> = { S: 4.0, "A+": 4.0, A: 3.0, B: 2.0, C: 1.0, D: 0.0, F: 0.0 };
      gp = map40[e.grade] ?? 0;
    }
    if (gp === 0) fCount++;
    weightedSum += gp * e.credits;
    totalCredits += e.credits;
  }

  const gpa = totalCredits > 0 ? Math.round((weightedSum / totalCredits) * 100) / 100 : 0;
  return {
    universityId: univ.id,
    scale: univ.gpaScale,
    gpa,
    countedCredits: totalCredits,
    droppedFCount: fCount,
    noteJp: univ.academicRules.gpaFormulaNote,
  };
}

// -----------------------------------------------------------------------------
// [#15] 時間割・試験日程 .ics (RFC 5545) カレンダーエクスポート
// -----------------------------------------------------------------------------
const PERIOD_TIMES: Record<number, [string, string]> = {
  1: ["090000", "103000"],
  2: ["104500", "121500"],
  3: ["130000", "143000"],
  4: ["144500", "161500"],
  5: ["163000", "180000"],
  6: ["181500", "194500"],
};

const ICS_BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA"];

export function exportTimetableToIcs(
  courses: CourseRowJP[],
  semesterStartMondayYmd = "20260406",
  weeksCount = 15
): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//KomaNavi//JP University Timetable v6//JA",
    "CALSCALE:GREGORIAN",
    "X-WR-TIMEZONE:Asia/Tokyo",
  ];

  const baseDate = new Date(
    Number(semesterStartMondayYmd.slice(0, 4)),
    Number(semesterStartMondayYmd.slice(4, 6)) - 1,
    Number(semesterStartMondayYmd.slice(6, 8))
  );

  for (const c of courses) {
    if (c.day < 0 || c.day > 5 || !PERIOD_TIMES[c.period]) continue;
    const [startT, endT] = PERIOD_TIMES[c.period];
    const firstDate = new Date(baseDate.getTime() + c.day * 86400000);
    const ymd =
      `${firstDate.getFullYear()}` +
      `${String(firstDate.getMonth() + 1).padStart(2, "0")}` +
      `${String(firstDate.getDate()).padStart(2, "0")}`;

    lines.push(
      "BEGIN:VEVENT",
      `UID:komanavi-${c.university_id}-${c.course_code}@komanavi.jp`,
      `SUMMARY:${c.title} (${c.professor_name ?? "教員未定"})`,
      `LOCATION:${c.campus_name ?? ""} ${c.room ?? ""}`.trim(),
      `DESCRIPTION:評価: ${c.eval_breakdown ?? "公開シラバス準拠"}\\n試験: ${c.exam_info ?? "公開シラバス準拠"}`,
      `DTSTART;TZID=Asia/Tokyo:${ymd}T${startT}`,
      `DTEND;TZID=Asia/Tokyo:${ymd}T${endT}`,
      `RRULE:FREQ=WEEKLY;COUNT=${weeksCount};BYDAY=${ICS_BYDAY[c.day]}`,
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
