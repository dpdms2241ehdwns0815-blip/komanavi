const ROUTINE_CAMPUS_CONVENIENCE_PREFIX_RE =
  /^【(?:学食|生協食堂|図書館|開館時間|学生生活|キャンパス案内)】/;

const ROUTINE_SHUTTLE_OR_CALENDAR_PREFIX_RE =
  /^【(?:シャトルバス|連絡バス|学内バス|学年暦|学事予定)】/;

const URGENT_CONVENIENCE_OVERRIDE_RE =
  /(全学休講|授業中止|全線運休|運行見合わせ|緊急運休|臨時運休|気象警報|台風|避難指示)/;

const HARD_ACADEMIC_EMERGENCY_RE =
  /(休講|補講|教室変更|休校|全学休講|授業中止|授業休止|対面授業中止|気象警報|特別警報|暴風警報|大雨警報|大雪警報|暴風|台風|大雪|避難指示|避難勧告)/;

const PROMOTIONAL_OR_EVENT_RE =
  /(プレスリリース|研究成果|研究発表|共同研究|学術誌|論文掲載|シンポジウム|講演会|公開講座|公開授業|オープンキャンパス|進学説明会|展覧会|展示会|展示室|展示コーナー|企画展|コンサート|演奏会|学園祭|大学祭|体育祭|イベント|セミナー|クラウドファンディング|寄付金|募金|校友会|同窓会|広報誌|メディア掲載|テレビ出演|ラジオ出演|受賞|表彰|優勝|準優勝|選手権|大会結果|記念事業|創立記念|アンケート|意識調査|モニター募集|ボランティア募集|アルバイト募集|インターンシップ|就職説明会|採用説明会|キャリアガイダンス|卒業アルバム|生協共済|学生証再発行|駐車許可|駐輪|留学フェア|交流会|TOEIC団体|予防接種|キャンペーン)/;

const OFFICIAL_ACADEMIC_CHANNEL_RE =
  /(休講|補講|教室変更|授業(?:中止|休止)|休校|履修(?:登録|修正|変更|取消|確認|申告|申請)|科目登録|抽選登録|登録(?:期間|開始|締切|修正)|定期試験|期末試験|中間試験|追試|再試験|試験(?:日程|時間割|会場|実施)|成績(?:発表|公開|確認|評価)|GPA|単位(?:認定|修得)|卒業判定|進級判定|奨学金|奨学生|授業料(?:減免|免除)|修学支援|(?:気象|特別|暴風|大雨|大雪)?警報|暴風|台風|避難指示|避難勧告|オンライン授業(?:切替|変更|移行)?|感染症[^\n。]{0,24}(?:休講|休校|授業中止|閉鎖|オンライン))/;

const DIRECT_ACADEMIC_IMPACT_RE =
  /(履修(?:登録|修正|変更|取消|確認|申告|申請|案内)|科目登録|抽選登録|時間割変更|定期試験|期末試験|中間試験|追試|再試験|検定試験|試験(?:日程|時間割|会場|実施)|成績(?:発表|公開|確認|評価)|GPA|単位(?:認定|修得)|卒業判定|進級判定|奨学金|奨学生|授業料(?:減免|免除)|修学支援|地震|災害|避難|(?:学事日程|学年暦)(?:変更|訂正)|オンライン授業(?:切替|変更|移行)|(?:履修|試験|成績|奨学|授業料|減免|レポート)[^\n。]{0,18}(?:締切|提出期限|申請期限|期限))|感染症[^\n。]{0,18}(?:休講|休校|閉鎖|中止|オンライン)/;

/**
 * Returns true only for academic notices that directly affect student classes,
 * registration, exams, grades, scholarships, or campus closures/weather alerts.
 * University PR, research news, and general events stay in-app only without push/banner delivery.
 */
export function isAcademicNoticePushWorthy(title: string, detail?: string | null): boolean {
  const cleanTitle = (title ?? '').normalize('NFKC').trim();
  const cleanDetail = (detail ?? '').normalize('NFKC').trim();
  const combined = `${cleanTitle} ${cleanDetail}`.trim();
  if (!combined) return false;
  if (ROUTINE_CAMPUS_CONVENIENCE_PREFIX_RE.test(cleanTitle)) return false;
  if (ROUTINE_SHUTTLE_OR_CALENDAR_PREFIX_RE.test(cleanTitle)) {
    return URGENT_CONVENIENCE_OVERRIDE_RE.test(cleanTitle);
  }

  if (HARD_ACADEMIC_EMERGENCY_RE.test(cleanTitle) || HARD_ACADEMIC_EMERGENCY_RE.test(combined)) {
    return true;
  }

  if (PROMOTIONAL_OR_EVENT_RE.test(cleanTitle) || PROMOTIONAL_OR_EVENT_RE.test(combined)) {
    return false;
  }

  return DIRECT_ACADEMIC_IMPACT_RE.test(combined);
}

/**
 * Official registrar chat is intentionally narrower than the home university-news board:
 * only student-facing class, registration, exam, grade, scholarship, or campus-operation notices.
 */
export function isAcademicNoticeChannelRelevant(title: string, detail?: string | null): boolean {
  const cleanTitle = (title ?? '').normalize('NFKC').trim();
  const cleanDetail = (detail ?? '').normalize('NFKC').trim();
  const combined = `${cleanTitle} ${cleanDetail}`.trim();
  if (!combined || PROMOTIONAL_OR_EVENT_RE.test(combined)) return false;
  if (ROUTINE_CAMPUS_CONVENIENCE_PREFIX_RE.test(cleanTitle)) return false;
  if (ROUTINE_SHUTTLE_OR_CALENDAR_PREFIX_RE.test(cleanTitle) && !URGENT_CONVENIENCE_OVERRIDE_RE.test(cleanTitle)) {
    return false;
  }
  return OFFICIAL_ACADEMIC_CHANNEL_RE.test(combined);
}
