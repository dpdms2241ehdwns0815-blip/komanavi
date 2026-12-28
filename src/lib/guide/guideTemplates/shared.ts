import type { CampusConvenienceSource } from '@/data/campusConvenienceSources';
import type { UniversityVisualRecord } from '@/data/guideVisuals';
import type { getUniversityMeta } from '@/data/universities';

type UniversityMeta = ReturnType<typeof getUniversityMeta>;
import type { UniversitySymbolProfile } from '@/lib/guide/universitySymbolProfiles';
import type { PostGuideImageAsset } from '@/types/komanavi';

export const GUIDE_LAST_VERIFIED_AT = {
  school_intro: '2026-12',
  rishu_textbook: '2026-12',
  campus_life: '2026-12',
  howto: '2026-12',
  housing: '2026-12',
} as const;

export interface GuideLinkItem {
  label: string;
  description: string;
  url: string;
}

export interface GuideTemplateContext {
  meta: UniversityMeta;
  assignedCampus?: string;
  faculties: string[];
  convenience: CampusConvenienceSource;
  capDefault: number;
  visual?: UniversityVisualRecord;
  symbolProfile: UniversitySymbolProfile;
  primaryCampus?: UniversityMeta['campuses'][number];
  campusNamesList: string;
  photos: PostGuideImageAsset[];
  officialSite: GuideLinkItem;
  academicCalendar: GuideLinkItem;
  accessLink: GuideLinkItem;
  gradeWord: string;
}

export interface GuideLocalFactBlock {
  schoolIntroFocus: string;
  rishuLocalNote: string;
  cafeteriaLocalNote: string;
  transitLocalNote: string;
  housingLocalNote: string;
  howtoSearchExample: string;
  howtoQuestionExample: string;
}

export function buildUniversityLocalFacts(ctx: GuideTemplateContext): GuideLocalFactBlock {
  const { meta, primaryCampus, convenience, capDefault, symbolProfile, gradeWord } = ctx;
  const station = primaryCampus?.station ?? '最寄り駅';
  const lines = (primaryCampus?.railLines ?? []).slice(0, 2).join('・');
  const campusLabel = primaryCampus ? `${primaryCampus.name}キャンパス` : '所属キャンパス';
  const cafeteriaOps = convenience.cafeteriaEngine === 'west2'
    ? '大学生協運営（混雑・営業時間・メニューを公式案内で事前確認可能）'
    : '大学・委託事業者運営（学期中と休業期で営業店舗や時間が大きく変動）';

  return {
    schoolIntroFocus: `${meta.shortName}では${meta.campuses.length > 1 ? `全${meta.campuses.length}拠点（${ctx.campusNamesList}）に学部が分かれるため、` : `${campusLabel}を中心に、`}${symbolProfile.symbolLandmark}を起点に主要講義棟・窓口・図書館の位置関係を初週に歩いて押さえておくと迷いません。`,
    rishuLocalNote: `${meta.shortName}の履修上限（CAP）の目安は半期${capDefault}単位前後です。${symbolProfile.studentTip}`,
    cafeteriaLocalNote: `${meta.shortName}の食堂案内先は「${convenience.cafeteriaLabel}」です。${cafeteriaOps}。昼休み開始直後の12:10〜12:35は最混雑帯になりやすいため、2限空きや13時以降のシフト利用で待ち時間を大幅に削れます。`,
    transitLocalNote: `${campusLabel}への起点は${station}${lines ? `（${lines}）` : ''}です。${convenience.shuttleLabel}（${convenience.shuttleSummary}）の平日・土曜・休業期ダイヤは必ず分けて控えます。`,
    housingLocalNote: `${campusLabel}を基準に、${station}から1〜2駅圏またはバス直通エリアを第一候補に置くと朝の遅延リスクと定期代の両方を抑えやすいです。${meta.campuses.length > 1 ? '進級で別キャンパスへ移る学部は、2年目の住み替えや更新料・短期解約条項まで契約前に計算します。' : '駅徒歩だけでなく、雨天時の駐輪・夜道の街灯・スーパーまでの距離も現地で実測します。'}`,
    howtoSearchExample: `時間割検索で「${meta.shortName}」のシラバス科目名または曜日・時限を入れて1コマ登録し、履修PDF・スクショがある場合はOCR一括取込で下書きを一気に作成できます。`,
    howtoQuestionExample: `「${meta.shortName} ${campusLabel} ${gradeWord}です。${station}から1限に間に合うバス・電車の現実的な乗継タイミングを教えてください。」`,
  };
}
