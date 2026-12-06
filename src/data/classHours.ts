/* Published class hours. Academic exceptions such as exams use a separate schedule. */
const ritsumeikan95 = [
  ['09:00', '10:35'], ['10:45', '12:20'], ['13:10', '14:45'],
  ['14:55', '16:30'], ['16:40', '18:15'], ['18:25', '20:00'], ['20:10', '21:45'],
] as const;

const ritsumeikanSplit = [
  ['09:00', '09:50'], ['09:50', '10:35'], ['10:45', '11:35'], ['11:35', '12:20'],
  ['13:10', '14:00'], ['14:00', '14:45'], ['14:55', '15:45'], ['15:45', '16:30'],
  ['16:40', '17:30'], ['17:30', '18:15'], ['18:25', '19:15'], ['19:15', '20:00'],
  ['20:10', '21:00'], ['21:00', '21:45'],
] as const;

const wasedaCommerce = [
  ['08:50', '10:30'], ['10:40', '12:20'], ['13:10', '14:50'], ['15:05', '16:45'],
  ['17:00', '18:40'], ['18:55', '20:35'], ['20:45', '21:35'],
] as const;

type ClassHours = readonly (readonly [start: string, end: string])[];

const undergraduateHours: Partial<Record<string, ClassHours>> = {
  // https://www.doshisha.ac.jp/students/class_times/
  '同志社大学': [
    ['09:00', '10:30'], ['10:45', '12:15'], ['13:10', '14:40'],
    ['14:55', '16:25'], ['16:40', '18:10'], ['18:25', '19:55'], ['20:10', '21:40'],
  ],
  // https://www.kansai-u.ac.jp/kancan/studentlife/calendar.html
  '関西大学': [
    ['09:00', '10:30'], ['10:40', '12:10'], ['13:00', '14:30'],
    ['14:40', '16:10'], ['16:20', '17:50'], ['18:00', '19:30'], ['19:40', '21:10'],
  ],
  // https://www.kwansei.ac.jp/campuslife/timetable.html
  '関西学院大学': [
    ['09:00', '10:30'], ['11:00', '12:30'], ['13:30', '15:00'], ['15:10', '16:40'], ['16:50', '18:20'],
  ],
  // https://www.chuo-u.ac.jp/campuslife/regulation/class_exam/
  '中央大学': [
    ['09:00', '10:40'], ['10:50', '12:30'], ['13:20', '15:00'],
    ['15:10', '16:50'], ['17:00', '18:40'], ['18:50', '20:30'],
  ],
};

export function getClassHours(university: string, faculty = ''): ClassHours | undefined {
  if (university === '立命館大学') {
    // https://www.ritsumei.ac.jp/pathways-future/course/calendar.html/
    if (/^(理工|生命科学|薬|情報理工)(学部)?$/.test(faculty)) return ritsumeikanSplit;
    if (/^(法|産業社会|国際関係|文|映像|経営|政策科学|総合心理|経済|スポーツ健康科学|食マネジメント|グローバル教養|デザイン・アート)(学部)?$/.test(faculty)) {
      return ritsumeikan95;
    }
  }
  if (university === '早稲田大学' && /^(商|商学部)$/.test(faculty)) {
    // https://www.waseda.jp/fcom/soc/assets/uploads/2026/02/soc_bulletin_2026.pdf#page=27
    return wasedaCommerce;
  }
  if (university === '慶應義塾大学' && /^(総合政策|環境情報)(学部)?$/.test(faculty)) {
    // https://www.students.keio.ac.jp/com/class/registration/bell-schedule.html
    return [
      ['09:25', '10:55'], ['11:10', '12:40'], ['13:00', '14:30'], ['14:45', '16:15'],
      ['16:30', '18:00'], ['18:10', '19:40'], ['19:50', '21:20'],
    ];
  }
  if (university === '明治大学' && /^(文|経営)(学部)?$/.test(faculty)) {
    // https://www.meiji.ac.jp/humanity/curriculum/class.html
    // https://www.meiji.ac.jp/keiei/curriculum/time_schedule.html
    return [
      ['09:00', '10:40'], ['10:50', '12:30'], ['13:30', '15:10'],
      ['15:20', '17:00'], ['17:10', '18:50'], ['19:00', '20:40'],
    ];
  }
  return Object.hasOwn(undergraduateHours, university) ? undergraduateHours[university] : undefined;
}
