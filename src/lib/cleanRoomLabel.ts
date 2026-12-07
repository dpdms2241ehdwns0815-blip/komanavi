/**
 * Strips leaked syllabus metadata (language, overview, evaluation, prerequisites, etc.)
 * from catalog/course room strings so only the concise classroom location is displayed.
 */
const SYLLABUS_LEAK_CUTOFF_RE =
  /(?:\s*(?:授業で利用する言語|授業言語|授業の概要と方法|授業の概要|授業の目的|授業方法|授業形態|講義概要|到達目標|開講区分|履修条件|履修上の注意|成績評価|教科書|参考文献|備考|担当教員|曜日・時限|単位数|配当年次|対象学部|使用言語)[\s：:].*|\s+(?:授業で利用する言語|授業言語|授業の概要と方法|授業の概要|授業の目的|授業方法|授業形態|講義概要|到達目標|開講区分|履修条件|履修上の注意|成績評価|教科書|参考文献|備考)\b.*)$/;

export function cleanRoomLabel(raw?: string | null): string {
  if (!raw) return '';
  let text = String(raw).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';

  // Remove trailing leaked syllabus descriptions
  text = text.replace(SYLLABUS_LEAK_CUTOFF_RE, '').trim();

  // Also trim after common inline separators if description phrases leaked mid-string
  const inlineMarkers = [
    '授業で利用する言語',
    '授業の概要と方法',
    '授業の概要',
    '講義概要',
    '授業方法',
    '成績評価',
    '履修上の注意',
  ];
  for (const marker of inlineMarkers) {
    const idx = text.indexOf(marker);
    if (idx > 0) {
      text = text.slice(0, idx).trim();
    } else if (idx === 0) {
      return '';
    }
  }

  return text.replace(/[·・/\s]+$/, '').trim();
}
