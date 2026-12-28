import { MIN_HOT_REQUIRED_LIKES } from '@/lib/campusGuideLogic';
import { CAMPUS_LIFE_IMAGES, GUIDE_PHOTOS } from '@/lib/guide/guideMediaAssets';
import type { PostGuideRichContent } from '@/types/komanavi';
import { buildUniversityLocalFacts, type GuideTemplateContext } from './shared';

export function buildHowtoGuideRich(ctx: GuideTemplateContext): PostGuideRichContent {
  const { meta, photos } = ctx;
  const local = buildUniversityLocalFacts(ctx);
  const [p0, p1, p2, p3, p4] = photos;

  return {
    universityName: meta.name,
    universityShortName: meta.shortName,
    heroImage: CAMPUS_LIFE_IMAGES.community,
    categoryLabel: 'コマナビの使い方',
    subtitle: `${meta.shortName}の時間割づくり・OCR一括取込・掲示板での質問まで、初日にそのまま使える手順と文例をまとめました。`,
    pointBox: {
      title: '今日やってみること',
      items: [`${meta.shortName}の授業を時間割に1コマ入れる（またはOCR取込）`, 'よく見る掲示板と学食・バス情報を見つける', '学部・学年・キャンパスなど質問に必要な条件を整理する'],
    },
    sections: [
      {
        id: 'setup_steps',
        heading: '最初に使う機能を設定する',
        photo: p1 || p0,
        timelineSteps: [
          { step: '1', title: '所属大学とキャンパスを合わせる', detail: 'ホームやマップで表示されるキャンパスが自分の通学先になっているか見直します。複数キャンパスの授業を取る場合は、場所を毎回シラバスで照合します。' },
          { step: '2', title: '時間割に授業を追加（OCR一括取込も可）', detail: local.howtoSearchExample },
          { step: '3', title: 'ホームのお知らせと掲示板を開く', detail: 'よく使う学食・バス・路線をフォローし、履修・過去問板や新入生板で自分の疑問に近い投稿を探します。' },
        ],
      },
      {
        id: 'board_and_hot',
        heading: '相談内容に合った掲示板を選ぶ',
        photo: p3 || p2 || GUIDE_PHOTOS.community,
        paragraphs: [
          `「話題」には同じ大学の投稿から反応が集まったものが載ります。通常投稿は共感${MIN_HOT_REQUIRED_LIKES}件以上が条件のひとつになり、反応の伸びをもとに掲載対象が決まります。`,
          'タイトルに困りごとを1点だけ書き、本文を「調べたこと」と「聞きたいこと」に分けると先輩からの返信が一気に集まりやすくなります。',
        ],
        summaryTable: [
          { label: '新入生板', value: `履修の始め方、ガイダンス、通学ルート\n例「${local.howtoQuestionExample.replace(/^「|」$/g, '')}」` },
          { label: '履修・過去問', value: '時間割、評価方法、授業の進み方\n例「火曜2限の〇〇は毎週どのくらい予習が必要ですか？」' },
          { label: '何でも板', value: '学食、空きコマ、住まい、日常の情報交換\n例「夕方も使える自習場所はありますか？」' },
        ],
        callout: {
          tone: 'tip',
          title: 'そのまま使える質問テンプレート',
          body: local.howtoQuestionExample + '\n\n［公式案内やシラバスで見た内容］までは分かりましたが、実際の混雑や体感を知りたいです。',
        },
      },
      {
        id: 'safety_manners',
        heading: '投稿する前に気をつけること',
        paragraphs: [
          '匿名を選んだ投稿でも、本文や添付画像に写った情報は他の人に見えます。学籍番号・本名・連絡先・住所のほか、履修画面スクショの氏名欄や通知バナーにも注意して切り抜きます。',
          '授業資料や試験問題の共有は教員や権利者の指示に従います。資料そのものを貼る代わりに、テスト対策で効いた勉強手順や出題傾向を自分の言葉で書くのが安全です。',
        ],
        checklist: {
          title: '投稿直前のチェック',
          items: ['タイトルから質問の対象が分かる', '添付画像から個人情報・不要な通知を外した', '伝聞と自分が見た事実を分けて書いた', '回答をもらったらお礼や結果を返信できる'],
        },
        callout: {
          tone: 'info',
          title: '表示や投稿で困ったとき',
          body: '通常投稿に問題があれば投稿メニューから通報・ブロックができます。公式ガイドを外したいときはメニューの非表示を使い、認証案内が出た場合は画面の案内に沿って手続きを進めます。',
        },
      },
      {
        id: 'board_examples',
        heading: '投稿例｜答えに必要な状況を添える',
        photo: p4 && p4.url !== p3?.url ? p4 : p2,
        subsections: [
          { id: 'example_class', heading: '履修・過去問板で授業について聞く', paragraphs: ['「春学期の火曜2限、〇〇を履修予定です。シラバスでは毎回の課題と期末レポートで評価されると読みました。課題の量を見積もりたいので、最近受講した方が普段どのくらい予習したか教えてください。」', '担当教員や開講形式が変わると前年度の経験がそのまま当てはまらないため、回答を受けたら自分の年度のシラバスと照合します。'] },
          { id: 'example_campus', heading: '何でも板で学食や自習場所を紹介する', paragraphs: ['「○○キャンパスの△△へ、木曜の13時ごろに行きました。当日は席が空いていて、支払いには交通系ICが使えました。2限直後の混み方や土曜の営業は未確認です。」', '利用した日時と店名を添えるだけで後から読む人の判断材料になり、公式リンクがあるとさらに親切です。'] },
        ],
      },
    ],
    faqs: [
      { q: '非表示にした公式ガイドを戻せますか？', a: 'HOT掲示板の下部に「非表示にした投稿を戻す」ボタンが出ます。押すと自分が非表示にした投稿を再表示できます。' },
      { q: '時間割に登録した授業が変更になりました。', a: '大学ポータルや教員の案内で確定内容を見たあと、コマナビの時間割に授業名・時限・教室の変更を反映します。' },
      { q: '科目や教室の情報が見つかりません。', a: '科目名の一部・担当教員・曜限を組み合わせて探します。出ない場合は公式シラバスで正式名称と教室を拾い、登録済み科目は大学側の履修結果と突き合わせます。' },
    ],
  };
}
