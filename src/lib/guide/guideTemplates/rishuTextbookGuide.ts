import { CAMPUS_LIFE_IMAGES, GUIDE_PHOTOS } from '@/lib/guide/guideMediaAssets';
import type { PostGuideRichContent } from '@/types/komanavi';
import { buildUniversityLocalFacts, type GuideTemplateContext } from './shared';

export function buildRishuTextbookGuideRich(ctx: GuideTemplateContext): PostGuideRichContent {
  const { meta, capDefault, photos, academicCalendar, officialSite } = ctx;
  const local = buildUniversityLocalFacts(ctx);
  const [, p1, p2, p3, p4] = photos;

  return {
    universityName: meta.name,
    universityShortName: meta.shortName,
    heroImage: GUIDE_PHOTOS.courses,
    categoryLabel: '履修登録・時間割',
    subtitle: `${meta.shortName}のCAP目安（半期${capDefault}単位前後）を踏まえ、必修から時間割を組み抽選落ちの代替案まで残す実践手順です。`,
    pointBox: {
      title: '最初に開くページ',
      items: ['入学年度に対応する履修要項・卒業要件表', '時間割・シラバスと、所属学部の登録スケジュール', '大学の履修登録システムと、登録結果の照会画面'],
    },
    sections: [
      {
        id: 'cap_basics',
        heading: '卒業要件と登録上限（CAP）を先に押さえる',
        paragraphs: [
          '履修要項の卒業要件表を手元に置き、「必修」「選択必修」「専門」「共通・教養」の欄ごとに必要数・修得済み・今学期の予定を並べると不足区分が一目で分かります。',
          'CAPは登録できる単位の上限です。学期・年度のどちらで数えるか、集中講義や再履修を含むかは所属学部のルールで変わるため、配当年次・前提科目・進級要件と合わせて印をつけておきます。',
        ],
        highlights: ['CAP', '配当年次'],
        summaryTable: [
          { label: `${meta.shortName}のCAP目安`, value: `半期 ${capDefault}単位前後（学部・学年で特例あり）` },
          { label: '必修・選択必修', value: '科目コード、指定クラス、開講学期、落としたときに次に取れる時期を控える' },
          { label: '区分別の単位', value: '区分ごとに「必要数 − 修得済み数」を計算し、今学期に埋める欄を決める' },
          { label: '締切の種類', value: '先行登録、抽選結果発表、通常登録、修正・取消、最終確定を別々に記録する' },
        ],
        callout: {
          tone: 'info',
          title: `${meta.shortName}での履修ローカル注意点`,
          body: local.rishuLocalNote,
        },
      },
      {
        id: 'five_steps',
        heading: '続けられる時間割を組む5ステップ',
        photo: p2 || p1 || CAMPUS_LIFE_IMAGES.courses,
        subsections: [
          { id: 'step_required', heading: '1. 必修・指定クラスを先に置く', paragraphs: ['指定された科目・クラスと自動登録の有無を見ます。似た科目名は科目コードで照合し、語学・実験・実習のように連続時限を使う科目はまとめて押さえます。'] },
          { id: 'step_rhythm', heading: '2. 教室間の移動と生活時間を測る', paragraphs: ['登校時刻から逆算して起床・出発時刻を決めます。昼休みをまたぐ日は食事時間を、別キャンパスへ移動する日は乗り場までの徒歩と待ち時間を空けておきます。'] },
          {
            id: 'step_eval',
            heading: '3. 試験・レポート・予習の負荷を分散する',
            paragraphs: [
              'シラバスで評価配分、出席条件、授業外学習、グループ課題の有無を拾います。',
              '中間試験、期末試験、課題の締切をカレンダーに並べてみると、期末試験が少なくても毎週の課題が同じ週に集中している偏りに気づけます。',
            ],
          },
          { id: 'step_syllabus', heading: '4. 登録条件と受講形式を照合する', paragraphs: ['対面、同時配信、オンデマンドを区別し、オンデマンド科目も視聴・課題の期限を時間割の枠に入れます。定員・先着・抽選・他学部履修の可否はシラバスと専用案内の両方を照合します。'] },
          { id: 'step_backup', heading: '5. 抽選落ちに備えて同区分の代替案を2つ残す', paragraphs: ['本命科目が外れたときに同じ単位区分を埋められる候補を2つ控え、科目コード・曜日時限・申込期限をメモします。コマナビの時間割で別案を見比べておくと当落発表日に慌てません。'] },
        ],
      },
      {
        id: 'rishu_checklist',
        heading: '大学のポータルで申請・確定する',
        photo: p3 || p4,
        paragraphs: [
          '下書きができたら、大学が指定する履修システムで申請を完了させます。授業支援システムのコース参加やコマナビへの時間割登録だけでは履修が成立しないため、必ず大学側の「確定」ステータスまで見届けます。',
          '申請直後に登録内容の控え（PDFやスクショ）を保存し、結果公開日に再ログインして確定科目・抽選待ち・エラー科目を1件ずつ照合します。',
          'ガイダンスの指示と結果が食い違うときは、修正期限を待たずに教務窓口へ連絡すると間に合います。',
        ],
        highlights: ['結果公開日', '修正期限'],
        checklist: {
          title: '登録結果の照合リスト',
          items: ['必修の科目コードとクラスが指示どおり', '区分別の単位数、時限重複、所属学部のCAPをクリア', '抽選の当落を見て、落選時は代替科目を申請済み', '登録エラーが0件で、必要科目の確定表示あり', '修正・取消期限と、手続後の再確認日を記録済み'],
        },
        callout: {
          tone: 'tip',
          title: '教務への問い合わせ例',
          body: `○○学部1年です。前期の科目［コード］を申請しましたが、履修結果に未登録と表示されています。\n\n［日時］に申請した際の画面が手元にあります。修正期間中の手続きと提出先を教えていただけますか。`,
        },
        links: [academicCalendar, officialSite],
      },
      {
        id: 'rishu_recovery',
        heading: '登録後に予定が変わったとき・よくある失敗',
        paragraphs: [
          '時間割が確定したら各科目の初回案内から、初回課題の締切、欠席時の連絡方法、教室変更の掲示先を控えます。課題提出後は授業ページの「提出済み」表示まで見届けます。',
          '履修を外したいときは、取消期間と手続き方法に沿います。取消した科目が必修や前提科目だと、次に取れるのが翌年度になるケースもあるため進級・資格要件に響く科目は申請前に教務へ相談するのが安全です。',
        ],
        bullets: [
          { title: '同じ時限に授業が重なった', detail: '代替クラスの対象学年・空席・申請期限を洗い出し、変更できたら登録結果画面と授業ページの両方に反映されたか照合する。' },
          { title: '定員や条件で登録できない', detail: 'エラー文をそのまま控え、所属・科目コード・登録日時を添えて教務へ連絡する。抽選科目は代替案の締切も同時に追う。' },
          { title: '登録結果とアプリの時間割が違う', detail: '差分のある科目だけを拾い、大学側で確定した科目・時限へ更新する。前後の教室移動に無理がないかも見直す。' },
        ],
      },
    ],
    faqs: [
      { q: '抽選に落ちた科目へ出席すれば単位が取れますか？', a: '追加募集や再登録の案内を追い、登録確定が出るまでは別案も並行して残します。出席だけで正式な履修が成立するかは所属窓口のルールに従います。' },
      { q: 'GPAを試算するときは何を用意しますか？', a: '科目ごとの単位数、評価区分ごとのポイント、不可・取消・認定科目が計算対象に入るかを履修要項で拾います。コマナビの試算と公式成績表は用途を分けて使います。' },
      { q: '初回の授業が登録結果の公開より早いときは？', a: 'シラバスや担当教員の案内を見て、登録予定者・抽選待ちの学生がどこで初回を受けるかを把握します。配布資料と初回課題の受け取り方も初回に聞いておくと抜けません。' },
    ],
  };
}
