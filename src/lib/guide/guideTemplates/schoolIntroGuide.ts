import type { PostGuideRichContent } from '@/types/komanavi';
import { buildUniversityLocalFacts, type GuideTemplateContext } from './shared';

export function buildSchoolIntroGuideRich(ctx: GuideTemplateContext): PostGuideRichContent {
  const {
    meta,
    assignedCampus,
    faculties,
    visual,
    symbolProfile,
    primaryCampus,
    campusNamesList,
    photos,
    officialSite,
    academicCalendar,
    accessLink,
  } = ctx;
  const local = buildUniversityLocalFacts(ctx);
  const [p0, p1, p2, p3, p4] = photos;
  const historicEmblem = symbolProfile.historicEmblem;
  const campusRoutePhoto = symbolProfile.featuredGatePhoto ?? p1;
  const campusOrientationPhoto = symbolProfile.featuredGatePhoto ? p1 : p3;
  const campusFacultiesPhoto = p2 && p2.url !== campusRoutePhoto?.url ? p2 : p4;
  const campusContactsPhoto = p4 && p4.url !== campusFacultiesPhoto?.url ? p4 : undefined;

  return {
    universityName: meta.name,
    universityShortName: meta.shortName,
    heroImage: p0,
    categoryLabel: '入学準備・大学案内',
    subtitle: `${meta.name}で迎える新学期。自分が通うキャンパス、当日の持ち物、教室までの経路、最初の2週間の手続きをまとめました。`,
    pointBox: {
      title: '入学前にそろえる3つの情報',
      items: [
        '所属学部が指定するガイダンスの日時・会場・持ち物',
        '自宅から教室の入口までの経路と、遅れたときの予備ルート',
        '大学アカウントの初期設定期限と履修登録の日程',
      ],
    },
    sections: [
      {
        id: 'about_university',
        heading: `${meta.name}の基本情報`,
        photo: historicEmblem,
        paragraphs: [
          visual?.summary ?? `${meta.name}は${meta.region}に拠点を置く大学です。所属学部や学年によって通うキャンパスが変わる場合があります。`,
          `${symbolProfile.symbolLandmark}は、${meta.shortName}を知る手がかりになる場所のひとつです。${symbolProfile.campusVibe}`,
          local.schoolIntroFocus,
        ],
        summaryTable: [
          { label: '大学名', value: `${meta.name}（${meta.shortName}）` },
          { label: '主なキャンパス', value: campusNamesList },
          ...(primaryCampus ? [{ label: assignedCampus === primaryCampus.name ? '選択中のキャンパス' : '代表キャンパス', value: `${primaryCampus.name}・最寄り ${primaryCampus.station}` }] : []),
          { label: '理念・標語', value: symbolProfile.motto },
        ],
        links: [
          officialSite,
          ...(historicEmblem?.originLink ? [historicEmblem.originLink] : []),
        ],
      },
      {
        id: 'campuses_detail',
        heading: 'キャンパス別の駅と通学ルート',
        paragraphs: [
          '案内に大学名しか書かれていなければ、建物名をキャンパスマップで先に拾います。同じ学部でも、式典・語学・体育・サークル活動の会場は普段の講義棟と別になることがよくあります。',
          '経路検索では、到着地点に「駅名」ではなく授業を受ける「建物名」を入れます。ホームからバス停までの徒歩、降車後の坂道、建物内で教室を探す時間まで実測しておくのが失敗しないコツです。',
        ],
        highlights: ['建物名をキャンパスマップ', '授業を受ける「建物名」'],
        photo: campusRoutePhoto,
        subsections: meta.campuses.map((campus, idx) => {
          const stations = (campus.nearbyStations ?? []).join('、') || campus.station;
          const lines = (campus.railLines ?? []).join('、');
          return {
            id: `campus_${idx}`,
            heading: `${campus.name}キャンパス${assignedCampus === campus.name ? '（選択中）' : ''}`,
            paragraphs: [
              `最寄り駅・停留所の候補は${stations}です。${lines ? `路線の目安は${lines}です。` : ''}出入口やバス乗り場番号は公式のアクセス案内で照合しておきます。`,
            ],
          };
        }),
        callout: {
          tone: 'tip',
          title: '通学メモの記入例',
          body: '月曜1限　9:00開始\n教室前に着く時刻　8:45\n正門から教室まで　徒歩8分\n\n乗り換えを1本逃したときの便と、雨の日に使う入口もセットで書いておきます。',
        },
        links: [accessLink],
      },
      {
        id: 'faculties_overview',
        heading: '所属学部の案内で見落とさない項目',
        photo: campusFacultiesPhoto,
        paragraphs: [
          '所属名が確定したら、入学年度に対応する履修要項をPDFのまま端末へ保存します。同じ科目名でも、学科・クラスにより曜日や担当教員が変わることが多いためです。',
          '下の一覧はアプリで参照できる学部・学域です。改組前後の名称差は、入学書類に印字された正式名称と照合します。',
        ],
        chips: faculties,
        bullets: [
          { title: '出席するガイダンス', detail: '学部説明、語学のクラス分け、健康診断など、予約・提出が必要なものから順にカレンダーへ入れます。' },
          { title: 'アクセスするシステム', detail: '学内ポータル、大学メール、授業支援システムをそれぞれ開き、スマホと普段使うPCの両方でログインを試しておきます。' },
          { title: '提出物と初回授業', detail: '必要書類の提出先、学生証を受け取る場所、教科書購入の案内を保存し、初回授業の教室変更も前日に見直します。' },
        ],
      },
      {
        id: 'first_two_weeks',
        heading: '入学前から授業開始2週目までの動き方',
        photo: campusOrientationPhoto,
        timelineSteps: [
          { step: '1', title: '入学前｜案内と締切を保存する', detail: 'ガイダンス資料を端末に保存し、日時・会場・持ち物を予定に入れます。地下や混雑で通信が詰まる場面に備え、地図の入口と建物名もメモに残します。' },
          { step: '2', title: '初登校｜よく使う建物を歩いてみる', detail: '教室間、学食、図書館、学生窓口への動線を1周します。学生証や学内Wi-Fiに不具合がある場合は、その日のうちに情報窓口と受付時間を控えておきます。' },
          { step: '3', title: '授業の初週｜変更と登録状況を照合', detail: '教員の案内から課題、教科書、欠席時の連絡先を拾います。抽選結果や登録漏れがないか大学のポータル画面で見直します。' },
          { step: '4', title: '2週目｜移動と生活の予定を調整', detail: '連続授業に間に合うか、昼食時間が取れるかを実測し、修正期間内に履修を微調整します。慣れるまでは予定を詰めすぎないのが継続のコツです。' },
        ],
        checklist: {
          title: '初登校前のチェック',
          items: ['会場のキャンパス名・建物名・集合時刻を控えた', '必要な書類や身分証をバッグに入れた', '大学メールと学内ポータルにログインできた', '登録締切と担当窓口の受付時間をメモした'],
        },
        links: [academicCalendar],
      },
      {
        id: 'campus_contacts',
        heading: '困ったときに連絡する窓口',
        photo: campusContactsPhoto,
        paragraphs: [
          '連絡先を探すときは、まず所属学部名で検索します。大学代表の窓口につながった場合は、所属学部と手続きの名前を最初に伝えると担当部署までスムーズに案内されます。',
          '問い合わせメールには、予定や書類の正式名称、案内の発行日、今の状況を添えます。締切が迫っているときは、その日時を件名か1行目に入れます。',
          '学籍番号などを求められたら、SNSや外部フォームではなく大学指定の窓口・公式フォームのみを使います。',
        ],
        summaryTable: [
          { label: '履修・授業・成績', value: '所属学部の教務。科目名、科目コード、学期と、止まっている手続きを伝える' },
          { label: '学生証・奨学金', value: '学生支援の窓口。申請書類、対象要件、提出方法と受付時間を照合する' },
          { label: '大学メール・Wi-Fi', value: '情報システムの窓口。使った端末、ログイン先、表示されたエラー文をそのまま伝える' },
          { label: '健康や授業上の配慮', value: '保健・学生相談・修学支援の窓口。予約方法と授業担当者への連絡手順を聞く' },
        ],
        callout: {
          tone: 'tip',
          title: 'ガイダンス会場の問い合わせ例',
          body: '件名　4月○日の新入生ガイダンス会場について\n\n○○学部に入学予定です。入学案内では○○棟、学部サイトでは△△棟と記載されています。\n○月○日○時のガイダンスの集合場所を教えていただけますか。',
        },
        links: [officialSite],
      },
    ],
    faqs: [
      { q: '入学書類と地図でキャンパス名が違います。', a: '建物名、所在地、案内の発行日を並べて照合します。判断できなければ、該当する案内名と学部・学年を添えてガイダンス担当窓口に聞くと早いです。' },
      { q: '教科書は入学前に買ったほうがいいですか？', a: '事前購入が明記されている科目だけ先に用意します。指定が曖昧なら初回の案内で版・ISBN・オンライン教材コードの有無を聞いてから買うと買い直しを防げます。' },
      { q: '通学定期はどの路線で買えばいいですか？', a: '普段通うキャンパスが決まったら、大学の通学証明ルールと交通事業者の指定経路に沿った区間を選びます。運賃だけでなく乗り換え、雨の日の徒歩、帰宅時の便数も並べて決めるのが定番です。' },
    ],
  };
}
