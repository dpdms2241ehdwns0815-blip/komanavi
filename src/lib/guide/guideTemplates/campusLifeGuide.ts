import { CAMPUS_LIFE_IMAGES, GUIDE_PHOTOS } from '@/lib/guide/guideMediaAssets';
import type { PostGuideRichContent } from '@/types/komanavi';
import { buildUniversityLocalFacts, type GuideTemplateContext } from './shared';

export function buildCampusLifeGuideRich(ctx: GuideTemplateContext): PostGuideRichContent {
  const { meta, convenience, photos, academicCalendar, accessLink, officialSite } = ctx;
  const local = buildUniversityLocalFacts(ctx);
  const [, p1, p2, p3, p4] = photos;

  return {
    universityName: meta.name,
    universityShortName: meta.shortName,
    heroImage: GUIDE_PHOTOS.cafeteria,
    categoryLabel: '学食・通学・図書館',
    subtitle: `${meta.name}の学食（${convenience.cafeteriaLabel}）、${convenience.shuttleLabel}、図書館の使い分けを場面別にまとめました。`,
    pointBox: {
      title: '普段から控えておくと助かるもの',
      items: ['普段使う食堂の営業時間と、閉店時の食事場所', 'キャンパスまでの第一経路・予備経路・帰りの最終便', '所属キャンパスの図書館カレンダーと、授業変更の確認先'],
    },
    sections: [
      {
        id: 'cafeteria_guide',
        heading: '昼休みを使い切らない学食の選び方',
        photo: p3 || p1 || CAMPUS_LIFE_IMAGES.lunch,
        paragraphs: [
          local.cafeteriaLocalNote,
          '講義が早く終わる曜日に複数店舗を一度回っておき、食堂から次の教室まで何分かかるか体で覚えておくと午後の遅刻を防げます。間が短い日は売店や持参食に切り替え、飲食可エリアと決済手段も事前に把握しておきます。',
        ],
        checklist: {
          title: '食堂へ向かう前のチェック',
          items: ['利用する店舗と営業日が合っている', '授業期間と休業期間の営業時間の違いを把握した', '次の教室までの移動時間を見込んだ', '使える決済手段と売り切れ時の代わりがある'],
        },
        links: [{ label: convenience.cafeteriaLabel, description: '利用する店舗の営業案内やメニューを探す', url: convenience.cafeteriaUrl }],
      },
      {
        id: 'transit_shuttle',
        heading: '電車・バスが遅れたときの動き方',
        photo: p1 && p1.url !== p3?.url ? p1 : p4,
        paragraphs: [
          local.transitLocalNote,
          '連絡バスは行き先や時間帯で乗り場が分かれるケースもあるため、停留所名と地図上のピンをセットで保存しておきます。通常授業と試験では遅刻・追試の扱いが異なるため、乱れが出た日は真っ先に大学側のお知らせを開きます。',
        ],
        timelineSteps: [
          { step: '1', title: '運休区間・代替経路を調べる', detail: '公式の運行情報で影響区間と再開見込みを拾います。バス時刻表の平日・土休日・授業期間限定便の見間違いに注意します。' },
          { step: '2', title: '大学の連絡を見て、必要なら早めに一報入れる', detail: 'ポータルや授業ページで当日の扱いを読み、所定の連絡先へ授業名・到着見込み・現在地を簡潔に送ります。' },
          { step: '3', title: '必要な記録を残す', detail: '遅延証明書など指定された資料を保存し、提出先・提出期限・補講や追試の案内まで追い切ります。' },
        ],
        links: [accessLink],
      },
      {
        id: 'calendar_library',
        heading: '学年暦と図書館を課題計画に組み込む',
        paragraphs: [
          '学年暦は所属学部・課程と対象年度を合わせたうえで、祝日授業・曜日振替・補講・試験日程を別々にカレンダーへ置きます。個別試験の日時が発表されたら期間枠から正式日時へ上書きします。',
          '図書館は入館・貸出・自習席の予約条件を最初に見ておきます。必要な本は蔵書検索で所蔵館・配架場所・請求記号をメモしてから棚へ行くと一気に時短でき、別キャンパス所蔵本は取り寄せ可否と受取館を控えます。',
        ],
        callout: {
          tone: 'tip',
          title: 'レポート前の空きコマ活用例',
          body: '最初の30分　書誌情報と請求記号を控える\n残りの時間　目次と課題に関係する章を読み込む\n\n電子資料を学外から開く場合は、大学認証の接続手順も早めに試しておきます。',
        },
        links: [
          academicCalendar,
          ...(convenience.libraryUrl ? [{ label: `${meta.name}の図書館案内`, description: '開館日、蔵書検索、学外利用の方法を確認する', url: convenience.libraryUrl }] : []),
          officialSite,
        ],
      },
      {
        id: 'free_period',
        heading: '空きコマに使う場所を2か所キープする',
        photo: p2 || p4,
        paragraphs: [
          '試験前に図書館が満席でも困らないよう、用途別に2か所の居場所を作っておくと1日の移動ロスが減ります。初めての場所では電源・Wi-Fiに加え、途中退席・飲食・通話のルールを最初に押さえておきます。',
        ],
        summaryTable: [
          { label: '短い空き時間', value: '次の教室から近い席でメール返信、課題提出、資料ダウンロードまで済ませる' },
          { label: '長めの空きコマ', value: '図書館や学習スペースで文献を読む。移動時間を差し引いて切り上げ時刻を決める' },
          { label: 'オンライン授業', value: '通話可否、Wi-Fi、電源を押さえ、イヤホンと充電ケーブルを常備する' },
          { label: 'グループ課題', value: '予約条件とホワイトボード・モニターの有無を先に押さえる' },
        ],
      },
    ],
    faqs: [
      { q: 'コマナビのお知らせと大学の案内が食い違います。', a: '案内の更新日と対象キャンパス・授業を照合し、手続きは大学の最新案内に合わせます。営業や運行は店舗・交通事業者の公式発表が優先です。' },
      { q: '雨の日にバスで遅れそうなとき、何を伝えますか？', a: '授業名・時限・遅延している区間・到着見込みの4点を指定手段で送ります。試験時は教員に加えて教務窓口の指示を最優先にします。' },
      { q: 'キャンパスの便利な場所を投稿してもいいですか？', a: 'キャンパス名・利用した曜日と時間帯・学生証や予約の要否を書くと後輩が一目で活用できます。写真の背景に人の顔や学生証番号が写っていないか見直してから投稿します。' },
    ],
  };
}
