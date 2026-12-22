import { GUEST_TUTORIAL_STEP_META } from '@/data/tutorialStepMeta';

export interface TutorialSubAction {
  targetId: string;
  /** Multi-beat dialogue shown 1-2 lines at a time with left-to-right wipe before tapping target */
  dialogueLines?: string[];
  prompt: string;
  tapLabel: string;
}

export interface TutorialSequentialPopupCard {
  badge: string;
  heading: string;
  detail: string;
}

export interface TutorialStepDef {
  id: string;
  chapterIdx: number;
  chapterTag: string;
  targetId: string;
  tag: string;
  title: string;
  speech: string;
  speechAfter?: string;
  explainLines?: string[];
  mode: 'chain' | 'action';
  keepOverlayOnAdvance?: boolean;
  needsRecovery?: boolean;
  whatIsIt: string;
  subActions: TutorialSubAction[];
  sequentialPopups?: TutorialSequentialPopupCard[];
}

export const INTERACTIVE_TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    id: 'course_search',
    chapterIdx: 1,
    chapterTag: '講義検索',
    targetId: 'tutorial-course-search-btn',
    tag: '講義検索',
    title: '① 講義を探す',
    speech: '科目名や先生の名前で、シラバスとレビューをすぐ探せます。',
    speechAfter: '講義の詳細が開きました。評価の比率やレビューを見比べて、そのまま時間割に追加できます。',
    explainLines: [
      '成績の評価比率や先輩レビューの傾向を、\n開くだけですぐ見比べられます。',
      '「出席重視」「テストなし」などの特徴を見ながら、\nそのまま時間割に登録できますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: 'シラバスとレビューを見比べて、時間割にそのまま登録できます。',
    subActions: [
      {
        targetId: 'tutorial-course-search-btn',
        dialogueLines: [
          'まずは講義探しから始めますね。\n右上の「講義検索」をタップ。',
        ],
        prompt: '右上の「講義検索」をタップします',
        tapLabel: '「講義検索」をタップ',
      },
      {
        targetId: 'tutorial-course-card',
        dialogueLines: [
          '評価順に講義が並んでいます。\n上のカードを1つタップ。',
        ],
        prompt: '上の講義カードをタップします',
        tapLabel: '講義カードをタップ',
      },
    ],
  },
  {
    id: 'timetable_import',
    chapterIdx: 1,
    chapterTag: '時間割取込',
    targetId: 'tutorial-timetable-import',
    tag: '時間割取込',
    title: '② 時間割を取り込む',
    speech: 'スクショやPDFから、1〜14限の時間割をまとめて登録できます。',
    speechAfter: 'サンプルから5科目を読み取って、時間割に登録しました。',
    explainLines: [
      '大学ポータルのスクショやPDFを選ぶと、\n曜日・時限・教室まで自動で入ります。',
      'あとから科目ごとに編集・削除できて、\nガイドが終わると元の時間割に戻ります。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '履修表のスクショやPDFから、1〜14限の時間割を一括で登録できます。',
    subActions: [
      {
        targetId: 'tutorial-timetable-import',
        prompt: '右上の「管理」をタップします',
        tapLabel: '管理',
      },
      {
        targetId: 'tutorial-tools-import-btn',
        prompt: '「時間割AI自動取込」をタップします',
        tapLabel: '時間割AI自動取込',
      },
      {
        targetId: 'tutorial-import-sample-btn',
        prompt: '「サンプルで試す」をタップします',
        tapLabel: 'サンプルで試す',
      },
      {
        targetId: 'tutorial-import-sample-read',
        prompt: 'サンプルを読み取ります',
        tapLabel: '読み取る',
      },
      {
        targetId: 'tutorial-import-apply-btn',
        prompt: '時間割に登録します',
        tapLabel: '時間割に登録',
      },
    ],
    sequentialPopups: [
      {
        badge: '時間割ツール',
        heading: 'カレンダー出力 (.ics) ・画像シェア',
        detail: '同じ「管理 ▾」から、.ics カレンダー連携や時間割・GPAカード (.PNG) の保存ができます。',
      },
    ],
  },
  {
    id: 'timetable_course',
    chapterIdx: 1,
    chapterTag: '講義詳細',
    targetId: 'tutorial-timetable-course',
    tag: '講義詳細',
    title: '③ 講義の詳細を見る',
    speech: 'コマをタップすると、出欠や課題、試験対策がすぐ開きます。',
    mode: 'chain',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '出欠・課題の期限、試験対策、教授評価をまとめて確認できます。',
    subActions: [
      {
        targetId: 'tutorial-timetable-course',
        dialogueLines: [
          '登録したコマから出欠・課題・試験対策が開きます。\n光っている講義をタップしてみてください。',
        ],
        prompt: '光っている講義コマをタップします',
        tapLabel: '講義コマをタップ',
      },
    ],
  },
  {
    id: 'timetable_attendance',
    chapterIdx: 1,
    chapterTag: '出欠・課題',
    targetId: 'tutorial-attendance-plus',
    tag: '出欠・課題',
    title: '④ 出欠と課題を記録する',
    speech: '出席・遅刻・欠席と課題の締切を授業ごとに管理できます。',
    speechAfter: '欠席カウントを更新しました。上のタブは左右スワイプでも切り替えられます。',
    explainLines: [
      '遅刻3回＝欠席1回換算で、\n残りの欠席可能数がひと目で分かります。',
      '講義詳細は「管理・AI対策・レビュー」の3タブ構成。\n画面の左右スワイプでもサクッと切り替えられますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '出席・遅刻・欠席と課題の締切を授業ごとに記録できます。',
    subActions: [
      {
        targetId: 'tutorial-attendance-plus',
        dialogueLines: [
          '「管理」タブで出欠や課題の締切を記録できます。\n欠席の横の「＋」をタップ。',
        ],
        prompt: '欠席の「＋」をタップします',
        tapLabel: '欠席の「＋」をタップ',
      },
    ],
  },
  {
    id: 'past_exam_ai',
    chapterIdx: 1,
    chapterTag: '試験対策',
    targetId: 'tutorial-detail-tab-ai',
    tag: '試験対策',
    title: '⑤ AI対策を見る',
    speech: '「AI対策」タブで、試験対策8項目とAIチューターをまとめて使えます。',
    speechAfter: '8項目すべてが開きました。出題形式や持込条件を確認でき、今期の受講生メモも反映されます。',
    explainLines: [
      '出題形式・論点・持込条件・時間配分を、\n試験前に見返しやすい8項目に整理しました。',
      '今期の受講生メモが3件以上集まると、\n最新の変更点もすぐ反映されますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: 'シラバスと受講生の声をもとに、試験形式や対策ポイントを8つに整理します。',
    subActions: [
      {
        targetId: 'tutorial-detail-tab-ai',
        dialogueLines: [
          '次は「AI対策」タブを見てみましょう。\n上の「AI対策」をタップ。',
        ],
        prompt: '「AI対策」タブをタップします',
        tapLabel: '「AI対策」タブをタップ',
      },
      {
        targetId: 'tutorial-past-exam-more',
        dialogueLines: [
          '「過去問傾向・AI試験対策」に論点がまとまっています。\n「もっと見る ∨」をタップ。',
        ],
        prompt: '「もっと見る ∨」をタップします',
        tapLabel: '「もっと見る ∨」をタップ',
      },
    ],
  },
  {
    id: 'my_ai_tutor',
    chapterIdx: 1,
    chapterTag: 'AIチューター',
    targetId: 'tutorial-ai-tutor-sample',
    tag: 'AIチューター',
    title: '⑥ AIチューターに聞く',
    speech: '授業の評価基準に合わせて、試験やレポートの相談ができます。',
    speechAfter: '回答を表示しました。APIキーなしでもChatGPT・Gemini等にそのまま開けます。',
    explainLines: [
      '講義の評価基準や試験の傾向に合わせて、\n対策の優先順位をわかりやすく答えます。',
      'APIキーがなくても、下のボタンからプロンプトをコピーして\nChatGPT・Gemini・Claude等へそのまま開けますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '評価基準や試験傾向に合わせて質問でき、自分のAIアプリにもそのまま送れます。',
    subActions: [
      {
        targetId: 'tutorial-ai-tutor-sample',
        dialogueLines: [
          '下の「マイAIチューター」で授業の質問ができます。\n「+ 試験対策の優先順位」をタップ。',
        ],
        prompt: '「+ 試験対策の優先順位」をタップします',
        tapLabel: '質問テンプレートをタップ',
      },
      {
        targetId: 'tutorial-ai-tutor-run',
        dialogueLines: [
          '質問文が入りましたね。\n「質問する」をタップしましょう。',
        ],
        prompt: '「質問する」をタップします',
        tapLabel: '「質問する」をタップ',
      },
    ],
    sequentialPopups: [
      {
        badge: '自分のAIアプリ・APIキー連携',
        heading: 'ChatGPT・Gemini等へのワンタップ送信 & 自分のAI APIキー連携',
        detail: 'APIキーなしでも「自分のAIアプリで聞く」から講義情報ごとコピーして開けます。マイページで自分のAI APIキーを登録すればアプリ内完結で回答できます。',
      },
    ],
  },
  {
    id: 'professor_pentagon',
    chapterIdx: 1,
    chapterTag: 'レビュー・教授評価',
    targetId: 'tutorial-detail-tab-reviews',
    tag: 'レビュー・教員評価',
    title: '⑦ レビューと教員評価を見る',
    speech: '「レビュー」タブで先輩の声と先生の5軸評価を確認できます。',
    speechAfter: '教授プロフィールを開きました。担当科目の傾向を比べられます。',
    explainLines: [
      '伝達力・対応・公平性・指導力・対策のしやすさを\n5項目の評価グラフで見比べられます。',
      '同じ先生が担当している他の講義や\n先輩レビューも「レビュー」タブにまとまっています。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '「レビュー」タブから先輩の評価や先生ごとの5軸チャートを確認できます。',
    subActions: [
      {
        targetId: 'tutorial-detail-tab-reviews',
        dialogueLines: [
          '次は「レビュー」タブへ移ります。\n上の「レビュー」をタップ。',
        ],
        prompt: '「レビュー」タブをタップします',
        tapLabel: '「レビュー」タブをタップ',
      },
      {
        targetId: 'tutorial-prof-profile-btn',
        dialogueLines: [
          '先生ごとの傾向もチェックできます。\n「教授プロフィール ›」をタップ。',
        ],
        prompt: '「教授プロフィール ›」をタップします',
        tapLabel: '「教授プロフィール ›」をタップ',
      },
      {
        targetId: 'tutorial-prof-style-tag',
        dialogueLines: [
          '学生が選んだ指導スタイルタグも\n確認・投票できます。1つタップ。',
        ],
        prompt: '指導スタイルタグをタップします',
        tapLabel: 'スタイルタグをタップ',
      },
    ],
  },
  {
    id: 'messages_meetup_pin',
    chapterIdx: 2,
    chapterTag: 'チャット・位置共有',
    targetId: 'tutorial-meetup-pin-btn',
    tag: 'メッセージ・位置共有',
    title: '⑧ 位置・写真・ファイルを送る',
    speech: 'トークのピンや添付から、位置・写真・ファイルをそのまま送れます。',
    speechAfter: '位置カードを送信しました。長押しでのリアクション・返信・上部固定も使えますよ。',
    explainLines: [
      '入力欄のピンから集合場所マップを送ったり、\nクリップから写真やプリント・ファイルもそのまま共有できます。',
      'メッセージ一覧では「すべて」で友だち・グループ・大学通知をまとめて確認でき、\n「未読」でまだ読んでいないトークだけに絞れます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: 'トークから集合場所のマップ、写真、ファイルをそのまま共有できます。',
    subActions: [
      {
        targetId: 'tutorial-meetup-pin-btn',
        dialogueLines: [
          'トークでは待ち合わせ場所やプリントも共有できます。\n入力欄左側のピンをタップ。',
        ],
        prompt: '入力欄のピンアイコンをタップします',
        tapLabel: 'ピンアイコンをタップ',
      },
      {
        targetId: 'tutorial-meetup-send-btn',
        dialogueLines: [
          '地図や場所名を選んで送れます。\n右下の「送信」をタップ。',
        ],
        prompt: '「送信」をタップして位置を送ります',
        tapLabel: '「送信」をタップ',
      },
    ],
    sequentialPopups: [
      {
        badge: '長押しメニュー・マイQR',
        heading: '長押しでお知らせ固定・マイQRで友だち追加',
        detail: '吹き出しを長押しするとリアクションや上部固定ができます。マイページの「マイQR」からすぐ友だち追加もできますよ。',
      },
    ],
  },
  {
    id: 'home_board_sort',
    chapterIdx: 0,
    chapterTag: '学内掲示板',
    targetId: 'tutorial-board-sort',
    tag: '掲示板',
    title: '⑨ 掲示板・授業タグを使う',
    speech: '8つの公式掲示板とミニ板で、授業の質問や取引ができます。',
    speechAfter: '人気順に並びました。よく使う板は「最近訪問」や「お気に入り」にまとまります。',
    explainLines: [
      '8つの公式掲示板と「#講義名」タグに加えて、\nホームでは登録キャンパスの学食・休講・交通遅延も確認できます。',
      'フリマは「募集中 → 取引中 → 取引完了」を切り替えられ、\nテーマごとの「ミニ板」も開設できますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '8つの公式掲示板とミニ板で、#講義名タグ付きの質問や取引ができます。',
    subActions: [
      {
        targetId: 'tutorial-board-sort',
        dialogueLines: [
          '「履修・過去問」板を開きました。\n右上の「人気」をタップして並び替えましょう。',
        ],
        prompt: '「人気」をタップします',
        tapLabel: '「人気」をタップ',
      },
    ],
  },
  {
    id: 'koma_community_entry',
    chapterIdx: 0,
    chapterTag: 'コマ友',
    targetId: 'tutorial-komatomo-entry',
    tag: 'コマ友',
    title: '⑩ コマ友を見る',
    speech: '募集や空きコマフィードで、同じ大学の学生とつながれます。',
    speechAfter: 'コマ友を開きました。ガイドは以上です。',
    explainLines: [
      '3名以上の募集グループや、140字の日常・\n「○限空き」フィードを学内メンバーと共有できます。',
      'ガイドは以上です！\nいつでもマイページの「使い方ガイド」から見返せますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '3名以上の募集グループと、空きコマ連携の140字フィードを使えます。',
    subActions: [
      {
        targetId: 'tutorial-komatomo-entry',
        dialogueLines: [
          '最後のステップです。\n「コマ友」タブをタップ。',
        ],
        prompt: '「コマ友」タブをタップします',
        tapLabel: '「コマ友」をタップ',
      },
    ],
  },
];

export const KOMA_POST_ONBOARDING_STEPS: TutorialStepDef[] = [
  {
    id: 'koma_tour_groups',
    chapterIdx: 4,
    chapterTag: 'グループチャット',
    targetId: 'tutorial-koma-tab-groups',
    tag: '3名以上ルール',
    title: '① 募集・グループを見る',
    speech: 'オープン募集は3名以上限定で、空きコマに合う募集から表示されます。',
    speechAfter: '今の空きコマに合う募集が上に並びます。下に引っ張ると最新の募集に更新されます。',
    explainLines: [
      'オープン募集はすべて3名以上限定です。\n単発の集まりだけでなく常設サークルにも対応しています。',
      'カバー画像やメンバーを見ながら参加でき、\n下に引っ張ると最新の募集に更新されます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: 'オープン募集は3名以上限定。空きコマに合う募集から見つかります。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-groups',
        dialogueLines: [
          'オープン募集は3名以上で\n募集・参加できます。',
          '「募集」タブをタップ。',
        ],
        prompt: '「募集」タブをタップします',
        tapLabel: '募集タブをタップ',
      },
    ],
  },
  {
    id: 'koma_tour_create',
    chapterIdx: 4,
    chapterTag: 'グループ作成',
    targetId: 'tutorial-koma-create-group',
    tag: '募集を作成',
    title: '② 募集・サークルを作る',
    speech: '「＋」や「募集を作成」から、勉強会や常設グループをいつでも作れます。',
    speechAfter: '作成画面が開きました。タイトル・場所・定員を選ぶだけですぐ公開できます。',
    explainLines: [
      '空きコマの勉強会や常設サークルを選んで、\nタイトルや場所を決めるだけですぐ募集できます。',
      '定員は3名以上か「無制限」から選べますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '3名以上または無制限の勉強会や常設グループを作れます。',
    subActions: [
      {
        targetId: 'tutorial-koma-create-group',
        dialogueLines: [
          '勉強会やカフェ会も募集できます。\n「＋」（募集を作成）をタップ。',
        ],
        prompt: '「＋」（募集を作成）をタップします',
        tapLabel: '募集を作成をタップ',
      },
    ],
  },
  {
    id: 'koma_tour_feed',
    chapterIdx: 4,
    chapterTag: 'フィード＆検索',
    targetId: 'tutorial-koma-tab-feed',
    tag: 'フィード・空きコマ',
    title: '③ 140字フィード・空きコマ連携',
    speech: '「すべて・おすすめ・フォロー中」で日常や空きコマを見られます。',
    speechAfter: 'タイトルなしで140字をすぐ投稿できて、自分の「○限空き」や参加中の募集カードも添えられます。',
    explainLines: [
      'タイトルなしで140字までさっと書けて、\n今の空きコマ（「○限空き」）も自動で付きます。',
      '参加中の「募集」カードを添えてシェアしたり、\n投稿上の「フォロー」ボタンからすぐ繋がれますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '140字テキストや写真、今の「○限空き」や募集カードを共有できます。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-feed',
        dialogueLines: [
          '空きコマのひとことや写真を\n「フィード」で共有できます。',
          '「フィード」タブをタップ。',
        ],
        prompt: '「フィード」タブをタップします',
        tapLabel: 'フィードタブをタップ',
      },
    ],
  },
  {
    id: 'koma_tour_profile',
    chapterIdx: 4,
    chapterTag: 'プロフィール',
    targetId: 'tutorial-koma-profile-btn',
    tag: 'マイプロフィール',
    title: '④ マイプロフィールを見る',
    speech: '「マイ」から自分のプロフィールをいつでも直せます。',
    speechAfter: '通知は右上メニューから、やり取りは「トーク」から開けますよ。',
    explainLines: [
      '自己紹介や興味タグ、自分の投稿を\nいつでも見返して編集できます。',
      '通知は右上のメニューから、メッセージは「トーク」から開けます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '自分の自己紹介や投稿一覧をまとめて確認・編集できます。',
    subActions: [
      {
        targetId: 'tutorial-koma-profile-btn',
        dialogueLines: [
          '自分のプロフィールを確認しましょう。\n「マイ」をタップ。',
        ],
        prompt: '「マイ」をタップします',
        tapLabel: '「マイ」をタップ',
      },
    ],
  },
];

interface GuestStepOverride {
  tag?: string;
  speech: string;
  speechAfter?: string;
  explainLines?: string[];
  whatIsIt?: string;
  keepOverlayOnAdvance?: boolean;
  subActions?: TutorialSubAction[];
  sequentialPopups?: TutorialSequentialPopupCard[];
}

const GUEST_STEP_OVERRIDES: Record<string, GuestStepOverride> = {
  course_search: {
    speech: '登録なしでもシラバスと先輩レビューを検索して、時間割に追加できます。',
    speechAfter: '講義詳細が開きました。評価基準やレビューを見比べて、そのまま時間割に追加できます。',
    whatIsIt: 'ゲストのままシラバス検索・レビュー閲覧・時間割登録まで試せます。',
    explainLines: [
      'ゲストのまま講義検索と時間割登録がすぐ使えます。',
      '.ac.jp認証で会員登録すると機種変更しても\n同じ時間割をクラウドから引き継げます。',
    ],
    subActions: [
      {
        targetId: 'tutorial-course-search-btn',
        dialogueLines: [
          '登録なしで講義検索が使えます。\n右上の「講義検索」をタップ。',
        ],
        prompt: '右上の「講義検索」をタップします',
        tapLabel: '「講義検索」をタップ',
      },
      {
        targetId: 'tutorial-course-card',
        dialogueLines: [
          'シラバスとレビューが並びます。\n上の講義カードを1つタップ。',
        ],
        prompt: '講義カードを1つタップします',
        tapLabel: '講義カードをタップ',
      },
    ],
  },
  timetable_import: {
    speech: 'スクショやPDFから時間割を自動登録できます（ゲスト1日5回・会員1日10回）。',
    speechAfter: 'サンプルの5科目を時間割に登録しました。ガイド終了後に元の状態へ戻ります。',
    whatIsIt: '履修画面のスクショやPDFから時間割を自動作成できます。',
    explainLines: [
      'AI時間割読取はゲスト1日5回、\n.ac.jp会員登録すると1日10回使えます。',
      '登録するとAI枠が増えるだけでなく、\n時間割や出欠データもクラウドに自動保存されます。',
    ],
    subActions: [
      {
        targetId: 'tutorial-timetable-import',
        dialogueLines: [
          'スクショやPDFで一括登録できます。\n右上の「管理」をタップ。',
        ],
        prompt: '右上の「管理」をタップします',
        tapLabel: '管理',
      },
      {
        targetId: 'tutorial-tools-import-btn',
        dialogueLines: [
          'メニューが開きました。\n「時間割AI自動取込」をタップ。',
        ],
        prompt: '「時間割AI自動取込」をタップします',
        tapLabel: '時間割AI自動取込',
      },
      {
        targetId: 'tutorial-import-sample-btn',
        dialogueLines: [
          '画像がなくても大丈夫です。\n「サンプルで試す」をタップ。',
        ],
        prompt: '「サンプルで試す」をタップします',
        tapLabel: 'サンプルで試す',
      },
      {
        targetId: 'tutorial-import-sample-read',
        prompt: 'サンプルを読み取ります',
        tapLabel: '読み取る',
      },
      {
        targetId: 'tutorial-import-apply-btn',
        dialogueLines: [
          '科目と教室を読み取りました。\n下のボタンから時間割に登録。',
        ],
        prompt: '時間割に登録します',
        tapLabel: '時間割に登録',
      },
    ],
    sequentialPopups: [],
  },
  timetable_course: {
    speech: '登録したコマをタップすると、出欠・課題・試験対策をまとめて確認できます。',
    whatIsIt: '時間割のコマから出欠・課題・試験対策へすぐアクセスできます。',
    subActions: [
      {
        targetId: 'tutorial-timetable-course',
        dialogueLines: [
          'コマをタップすると出欠や試験対策が開きます。\n光っている講義をタップ。',
        ],
        prompt: '光っている講義コマをタップします',
        tapLabel: '講義コマをタップ',
      },
    ],
  },
  timetable_attendance: {
    speech: '出欠カウントと課題の締切はゲストでも使え、登録後に引き継げます。',
    speechAfter: '欠席カウントを更新しました。試した数はガイド終了時に元へ戻ります。',
    whatIsIt: '出席・遅刻・欠席と課題の締切を授業ごとに記録できます。',
    explainLines: [
      '出欠カウントや課題の締切は端末に保存されます。',
      '.ac.jpで会員登録すると、\n記録した出欠や課題もクラウドへ引き継げます。',
    ],
    subActions: [
      {
        targetId: 'tutorial-attendance-plus',
        dialogueLines: [
          '出欠や課題の締切も記録できます。\n欠席の横の「＋」をタップ。',
        ],
        prompt: '欠席の「＋」をタップします',
        tapLabel: '欠席の「＋」をタップ',
      },
    ],
  },
  past_exam_ai: {
    speech: 'シラバスから試験対策を8項目に整理します（ゲスト1日5回・会員1日10回）。',
    speechAfter: '8項目すべてが開きました。出題形式や持込条件を確認できます。',
    whatIsIt: '講義ごとの試験形式・頻出論点・持込条件を8項目に整理します。',
    keepOverlayOnAdvance: false,
    explainLines: [
      '試験形式や重点ポイントを8項目で確認できます。\nAI分析はゲスト1日5回まで利用できます。',
      '同じタブの「マイAIチューター」から、\nChatGPT・Gemini等へプロンプトをそのまま送ることもできますよ。',
    ],
    subActions: [
      {
        targetId: 'tutorial-detail-tab-ai',
        dialogueLines: [
          '「AI対策」タブで試験対策を見られます。\n上の「AI対策」をタップ。',
        ],
        prompt: '「AI対策」タブをタップします',
        tapLabel: '「AI対策」タブをタップ',
      },
      {
        targetId: 'tutorial-past-exam-more',
        dialogueLines: [
          'この授業の試験対策が8項目あります。\n「もっと見る ∨」をタップ。',
        ],
        prompt: '「もっと見る ∨」をタップします',
        tapLabel: '「もっと見る ∨」をタップ',
      },
    ],
  },
  my_ai_tutor: {
    speech: 'AIチューターはゲストでも使え、会員登録すると1日10回になります。',
    explainLines: [
      'AIチューターで授業の疑問をそのまま質問できます。',
      '.ac.jp認証をすると1日10回に増えて、\n質問の履歴も引き継げます。',
    ],
  },
  home_board_sort: {
    tag: '学内掲示板',
    speech: 'ゲストでも一般公式掲示板を閲覧できます。投稿・コメントやフリマは.ac.jp認証後に使えます。',
    speechAfter: '人気順に並び替えました。大学ごとの授業情報が見られます。',
    whatIsIt: 'ゲストは一般公式掲示板を閲覧専用で体験でき、.ac.jp認証で投稿・コメント・フリマ・ミニ板が使えます。',
    explainLines: [
      '一般公式掲示板はゲストでも閲覧できます（閲覧専用）。',
      '.ac.jp認証をすると、投稿・コメント・\nフリマ・ミニ板作成が使えます。',
    ],
    subActions: [
      {
        targetId: 'tutorial-board-sort',
        dialogueLines: [
          '同じ大学の投稿を閲覧できます。\n右上の「人気」をタップ。',
        ],
        prompt: '右上の「人気」をタップします',
        tapLabel: '「人気」をタップ',
      },
    ],
  },
  koma_community_entry: {
    tag: 'コマ友（在学生限定）',
    speech: '同じ大学の在学生が集まる募集・フィード機能です（.ac.jp認証後に利用可能）。',
    speechAfter: 'コマ友の案内画面が開きました。ガイドは以上です。',
    whatIsIt: '.ac.jp在学生限定で、3名以上の募集グループや空きコマフィードを利用できます。',
    explainLines: [
      'コマ友は同じ大学の.ac.jp在学生限定で、\n3名以上の募集グループや140字フィードを使えます。',
      'ガイドは以上です。時間割と講義検索から使えます。',
    ],
    subActions: [
      {
        targetId: 'tutorial-komatomo-entry',
        dialogueLines: [
          '最後のステップです。\n「コマ友」をタップ。',
        ],
        prompt: '「コマ友」タブをタップします',
        tapLabel: '「コマ友」をタップ',
      },
    ],
  },
};

const GUEST_STEP_IDS = new Set(GUEST_TUTORIAL_STEP_META.map((s) => s.id));
const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'] as const;

export function getInteractiveTutorialSteps(isGuest: boolean): TutorialStepDef[] {
  if (!isGuest) return INTERACTIVE_TUTORIAL_STEPS;
  return INTERACTIVE_TUTORIAL_STEPS.filter((step) => GUEST_STEP_IDS.has(step.id)).map((step, idx) => {
    const ov = GUEST_STEP_OVERRIDES[step.id];
    const cleanTitle = step.title.replace(/^[①-⑩\d.]+\s*/, '');
    const numberedTitle = `${CIRCLED_NUMS[idx] ?? `${idx + 1}.`} ${cleanTitle}`;
    if (!ov) {
      return {
        ...step,
        title: numberedTitle,
      };
    }
    return {
      ...step,
      title: numberedTitle,
      tag: ov.tag ?? step.tag,
      speech: ov.speech,
      whatIsIt: ov.whatIsIt ?? step.whatIsIt,
      subActions: ov.subActions ?? step.subActions,
      keepOverlayOnAdvance: ov.keepOverlayOnAdvance ?? step.keepOverlayOnAdvance,
      ...(ov.speechAfter ? { speechAfter: ov.speechAfter } : {}),
      ...(ov.explainLines ? { explainLines: ov.explainLines } : {}),
      ...(ov.sequentialPopups !== undefined ? { sequentialPopups: ov.sequentialPopups } : {}),
    };
  });
}

export const TUTORIAL_CHAPTER_LABELS: Record<number, string> = {
  0: 'ホーム・掲示板',
  1: '時間割',
  2: 'トーク',
  3: 'マップ',
  4: 'コマ友',
};

