'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { GUEST_TUTORIAL_STEP_META } from '@/data/tutorialStepMeta';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { getTutorialChapterDirection } from '@/lib/tutorialTransitionMachine';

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
          '最後のステップです。\n右下の「コマ友」タブをタップ。',
        ],
        prompt: '右下の「コマ友」をタップします',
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
    whatIsIt: 'オープン募集は3名以上限定。空きコマに合う募集から見つかります。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-groups',
        dialogueLines: [
          'オープン募集は3名以上で\n募集・参加できます。',
          '下の「募集」タブをタップ。',
        ],
        prompt: '下の「募集」タブをタップします',
        tapLabel: '募集タブをタップ',
      },
    ],
  },
  {
    id: 'koma_tour_create',
    chapterIdx: 4,
    chapterTag: 'グループ作成',
    targetId: 'tutorial-koma-create-group',
    tag: '新規グループチャット',
    title: '② 募集・サークルを作る',
    speech: '右下の「＋」から、勉強会や常設グループをいつでも作れます。',
    speechAfter: '作成画面が開きました。タイトル・場所・定員を選ぶだけですぐ公開できます。',
    explainLines: [
      '空きコマの勉強会や常設サークルを選んで、\nタイトルや場所を決めるだけですぐ募集できます。',
      '定員は3名以上か「無制限」から選べますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '3名以上または無制限の勉強会や常設グループを作れます。',
    subActions: [
      {
        targetId: 'tutorial-koma-create-group',
        dialogueLines: [
          '勉強会やカフェ会も募集できます。\n右下の「＋」をタップ。',
        ],
        prompt: '右下の「＋」をタップします',
        tapLabel: '右下の「＋」をタップ',
      },
    ],
  },
  {
    id: 'koma_tour_feed',
    chapterIdx: 4,
    chapterTag: 'フィード＆検索',
    targetId: 'tutorial-koma-tab-feed',
    tag: 'キャンパスフィード＆人検索',
    title: '③ 140字フィード・空きコマ連携',
    speech: '「すべて・おすすめ・フォロー中」で日常や空きコマを見られます。',
    speechAfter: 'タイトルなしで140字をすぐ投稿できて、自分の「○限空き」や参加中の募集カードも添えられます。',
    explainLines: [
      'タイトルなしで140字までさっと書けて、\n今の空きコマ（「○限空き」）も自動で付きます。',
      '参加中の「募集」カードを添えてシェアしたり、\n投稿上の「フォロー」ボタンからすぐ繋がれますよ。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '140字テキストや写真、今の「○限空き」や募集カードを共有できます。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-feed',
        dialogueLines: [
          '空きコマのひとことや写真を\n「フィード」で共有できます。',
          '下の「フィード」タブをタップ。',
        ],
        prompt: '下の「フィード」タブをタップします',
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
    speech: '右下の「マイ」から自分のプロフィールをいつでも直せます。',
    speechAfter: '通知は右上メニューから、やり取りは下の「トーク」から開けますよ。',
    explainLines: [
      '自己紹介や興味タグ、自分の投稿を\nいつでも見返して編集できます。',
      '通知は右上のメニューから、メッセージは下の「トーク」から開けます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '自分の自己紹介や投稿一覧をまとめて確認・編集できます。',
    subActions: [
      {
        targetId: 'tutorial-koma-profile-btn',
        dialogueLines: [
          '自分のプロフィールを確認しましょう。\n右下の「マイ」をタップ。',
        ],
        prompt: '右下の「マイ」をタップします',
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
          '最後のステップです。\n右下の「コマ友」をタップ。',
        ],
        prompt: '右下の「コマ友」タブをタップします',
        tapLabel: '「コマ友」タブをタップ',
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

/** Splits a 1-2 line beat and renders each line with staggered left-to-right wipe motion */
function SequentialLineReveal({
  text,
  revealKey,
  className = 'text-[12px] font-semibold text-ink-primary leading-[1.58]',
}: {
  text: string;
  revealKey: string;
  className?: string;
}) {
  const lines = useMemo(() => {
    const manual = text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (manual.length >= 2) return manual.slice(0, 3);
    const flat = manual[0] ?? text.trim();
    if (!flat) return [];
    // Split only at a real Japanese sentence boundary (`。`) when both halves are substantial
    // so words are never chopped mid-token and single-character orphans never occur.
    const periodIdx = flat.indexOf('。');
    if (periodIdx >= 7 && flat.length - (periodIdx + 1) >= 8) {
      return [flat.slice(0, periodIdx + 1).trim(), flat.slice(periodIdx + 1).trim()].filter(Boolean);
    }
    return [flat];
  }, [text]);

  return (
    <div key={revealKey} className="space-y-0.5 overflow-hidden">
      {lines.map((line, i) => (
        <span
          key={`${revealKey}:${i}`}
          className={`tutorial-line-wipe ${className}`}
          style={{
            animationDelay: `${i * 75}ms`,
            lineBreak: 'strict',
            wordBreak: 'normal',
            overflowWrap: 'break-word',
          }}
        >
          {line}
        </span>
      ))}
    </div>
  );
}

function prefetchTutorialSheets() {
  void import('@/components/CourseSearchSheet');
  void import('@/components/TimetableImportModal');
  void import('@/components/ProfessorProfileModal');
}

interface TutorialOverlayProps {
  nickname: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  completedIds?: string[];
  isGuest?: boolean;
  onStartLiveTour: (startStepIdx?: number) => void;
  onFinish: () => void;
}

function useTutorialPopOut() {
  const [exiting, setExiting] = useState(false);
  const [maskExiting, setMaskExiting] = useState(false);
  const nextRef = useRef<(() => void) | null>(null);
  const lockKeyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const finish = useCallback(() => {
    const next = nextRef.current;
    if (!next) return;
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setExiting(false);
    setMaskExiting(false);
    next();
  }, []);

  const cancel = useCallback(() => {
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setExiting(false);
    setMaskExiting(false);
  }, []);

  const popOut = useCallback(
    (
      next: () => void,
      opts?: { lockKey?: string; withMask?: boolean; force?: boolean }
    ) => {
      const key = opts?.lockKey ?? '__default__';
      if (nextRef.current) {
        // Prevent double-tap from firing transitions twice or swallowing in-flight step advances
        if (lockKeyRef.current === key || !opts?.force) return;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = null;
        nextRef.current = null;
        lockKeyRef.current = null;
        setExiting(false);
        setMaskExiting(false);
        next();
        return;
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        next();
        return;
      }
      nextRef.current = next;
      lockKeyRef.current = key;
      setExiting(true);
      setMaskExiting(opts?.withMask ?? true);
      timerRef.current = window.setTimeout(finish, 145);
    },
    [finish]
  );

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    nextRef.current = null;
    lockKeyRef.current = null;
  }, []);

  const onAnimationEnd = (event: React.AnimationEvent<HTMLElement>) => {
    if (event.target === event.currentTarget && event.animationName === 'tutorialCardPopOut') finish();
  };

  return { exiting, maskExiting, popOut, cancel, onAnimationEnd };
}

function useTutorialBeatPop() {
  const [beatExiting, setBeatExiting] = useState(false);
  const nextRef = useRef<(() => void) | null>(null);
  const lockKeyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const finishBeat = useCallback(() => {
    const next = nextRef.current;
    if (!next) return;
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setBeatExiting(false);
    next();
  }, []);

  const cancelBeatPop = useCallback(() => {
    nextRef.current = null;
    lockKeyRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setBeatExiting(false);
  }, []);

  const triggerBeatPop = useCallback(
    (next: () => void, lockKey?: string) => {
      const key = lockKey ?? '__beat__';
      if (nextRef.current) {
        // Ignore duplicate rapid taps while beat exit animation is already running
        return;
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        next();
        return;
      }
      nextRef.current = next;
      lockKeyRef.current = key;
      setBeatExiting(true);
      timerRef.current = window.setTimeout(finishBeat, 170);
    },
    [finishBeat]
  );

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    nextRef.current = null;
    lockKeyRef.current = null;
  }, []);

  const onBeatAnimationEnd = (event: React.AnimationEvent<HTMLElement>) => {
    if (event.target === event.currentTarget && event.animationName === 'tutorialBeatPopOut') finishBeat();
  };

  return { beatExiting, triggerBeatPop, cancelBeatPop, onBeatAnimationEnd };
}

export function TutorialOverlay({
  nickname,
  doodleIdx,
  customPhotoUrl,
  completedIds = [],
  isGuest = false,
  onStartLiveTour,
  onFinish,
}: TutorialOverlayProps) {
  const [selectedQuest, setSelectedQuest] = useState(0);
  const stepList = useMemo(() => getInteractiveTutorialSteps(isGuest), [isGuest]);
  const activeStep = stepList[selectedQuest] ?? stepList[0] ?? INTERACTIVE_TUTORIAL_STEPS[0];
  const { exiting, popOut, onAnimationEnd } = useTutorialPopOut();

  useEffect(() => {
    prefetchTutorialSheets();
  }, []);

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-center justify-center p-4" data-tutorial-hud="true">
        <div onClick={() => popOut(onFinish, { lockKey: 'intro:close' })} className={`absolute inset-0 bg-[#191F28]/45 ${exiting ? 'tutorial-mask-leave' : 'anim-fade'}`} />
        <div onAnimationEnd={onAnimationEnd} className={`relative w-full max-w-[390px] bg-[var(--kn-surface)] rounded-3xl border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] max-h-[88dvh] overflow-y-auto no-scrollbar ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}>
          <div className="flex items-center justify-between">
            <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag">
              {isGuest ? 'ゲスト向けガイド' : '使い方ガイド'} · 全{stepList.length}ステップ
            </span>
            <button
              type="button"
              onClick={() => popOut(onFinish, { lockKey: 'intro:close' })}
              className="px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
            >
              スキップ
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3 text-left p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)]">
            <UserAvatar doodleIdx={customPhotoUrl ? 0 : doodleIdx} sizeClass="w-12 h-12" />
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">
                {isGuest ? 'ゲストモード' : `${nickname.trim() || '学生'}さん`}
              </div>
              <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
                {`${stepList.length}ステップで操作を確認できます`}
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5 max-h-[176px] overflow-y-auto no-scrollbar pr-0.5">
              {stepList.map((step, i) => {
                const active = selectedQuest === i;
                const done = completedIds.includes(step.id);
                const spanFull = stepList.length % 2 === 1 && i === stepList.length - 1;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setSelectedQuest(i)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold text-left truncate flex items-center justify-between gap-1 transition-colors smooth-tap ${
                      spanFull ? 'col-span-2 ' : ''
                    }${
                      active
                        ? 'crayon-green-badge border-transparent'
                        : done
                          ? 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border-transparent text-[var(--kn-text-primary)]'
                          : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border-transparent text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    <span className="truncate">{i + 1}. {step.tag}</span>
                    {done && <span className="shrink-0">✓</span>}
                  </button>
                );
              })}
            </div>

            <div key={activeStep.id} className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] space-y-1.5 tutorial-beat-pop-in">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{activeStep.title}</span>
                <span className="px-2 py-0.5 kn-tag crayon-neutral-badge shrink-0">
                  {activeStep.chapterTag}
                </span>
              </div>
              <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55]">{activeStep.speech}</p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => popOut(onFinish, { lockKey: 'intro:close' })}
              className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
            >
              あとで
            </button>
            <button
              type="button"
              onClick={() => popOut(() => onStartLiveTour(selectedQuest), { lockKey: 'intro:start' })}
              className="flex-1 py-2.5 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap tutorial-next-bounce"
            >
              始める ›
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

interface TutorialLiveCoachHudProps {
  steps?: TutorialStepDef[];
  isGuest?: boolean;
  stepIdx: number;
  chapterIdx?: number;
  completedIds: string[];
  doodleIdx: number;
  customPhotoUrl: string | null;
  finishButtonLabel?: string;
  onPrev: () => void;
  onMarkStepCompleted: (stepId: string) => void;
  onCompleteStepAndNext: () => void;
  onRecoverStepContext?: (stepId: string, targetId?: string) => void;
  onSkip: () => void;
}

interface SpotlightBox {
  top: number;
  left: number;
  width: number;
  height: number;
  shellW: number;
  shellH: number;
  sheetTop?: number;
}

const TUTORIAL_CHAPTER_LABELS: Record<number, string> = {
  0: 'ホーム・掲示板',
  1: '時間割',
  2: 'トーク',
  3: 'マップ',
  4: 'コマ友',
};

export function TutorialLiveCoachHud({
  steps,
  isGuest = false,
  stepIdx,
  chapterIdx,
  doodleIdx,
  customPhotoUrl,
  finishButtonLabel = '完了して始める ✓',
  onPrev,
  onMarkStepCompleted,
  onCompleteStepAndNext,
  onRecoverStepContext,
  onSkip,
}: TutorialLiveCoachHudProps) {
  useOverlayLock(true, onSkip, { blockSwipe: false });
  const effectiveSteps = useMemo(
    () => steps ?? getInteractiveTutorialSteps(isGuest),
    [steps, isGuest]
  );
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];

  const [position, setPosition] = useState({ stepIdx, subIdx: 0 });
  const displayedSubIdx = position.stepIdx === stepIdx ? position.subIdx : 0;
  const [dialogueBeatIdx, setDialogueBeatIdx] = useState(0);
  const [explainBeatIdx, setExplainBeatIdx] = useState(0);
  const [box, setBox] = useState<SpotlightBox | null>(null);
  const boxRef = useRef<SpotlightBox | null>(null);
  boxRef.current = box;
  const [shellHeight, setShellHeight] = useState(0);
  const [hudMeasuredH, setHudMeasuredH] = useState(184);
  const hudCardRef = useRef<HTMLDivElement | null>(null);
  const [placementReady, setPlacementReady] = useState(false);
  const [isEmptyTimetableSlot, setIsEmptyTimetableSlot] = useState(false);
  const [phase, setPhase] = useState<'prompt' | 'explain_popup'>('prompt');
  const [popupSubIdx, setPopupSubIdx] = useState(0);
  const [peekScreen, setPeekScreen] = useState(false);
  const [tapBurst, setTapBurst] = useState<{ key: number; x: number; y: number } | null>(null);
  const { exiting, maskExiting, popOut, cancel: cancelPopOut, onAnimationEnd } = useTutorialPopOut();
  const { beatExiting, triggerBeatPop, cancelBeatPop, onBeatAnimationEnd } = useTutorialBeatPop();
  const autoRecoveredKeyRef = useRef<string | null>(null);
  const onRecoverRef = useRef(onRecoverStepContext);
  onRecoverRef.current = onRecoverStepContext;
  const previousChapterRef = useRef(chapterIdx);
  const [chapterEffect, setChapterEffect] = useState<{
    key: number;
    direction: 'forward' | 'back';
    label: string | null;
  } | null>(null);

  useEffect(() => {
    prefetchTutorialSheets();
  }, []);

  useLayoutEffect(() => {
    const el = hudCardRef.current;
    if (!el || el.offsetHeight <= 0) return;
    if (Math.abs(el.offsetHeight - hudMeasuredH) > 4) {
      setHudMeasuredH(el.offsetHeight);
    }
  }, [placementReady, phase, stepIdx, displayedSubIdx, dialogueBeatIdx, hudMeasuredH]);

  useLayoutEffect(() => {
    const direction = getTutorialChapterDirection(previousChapterRef.current, chapterIdx);
    previousChapterRef.current = chapterIdx;
    if (direction) {
      const label = chapterIdx !== undefined ? (TUTORIAL_CHAPTER_LABELS[chapterIdx] ?? null) : null;
      setChapterEffect((effect) => ({ key: (effect?.key ?? 0) + 1, direction, label }));
    }
  }, [chapterIdx]);

  useEffect(() => {
    if (!chapterEffect) return;
    const timer = window.setTimeout(() => setChapterEffect(null), 920);
    return () => window.clearTimeout(timer);
  }, [chapterEffect]);

  const step = effectiveSteps[stepIdx] ?? effectiveSteps[0] ?? INTERACTIVE_TUTORIAL_STEPS[0];
  const isLast = stepIdx >= effectiveSteps.length - 1;
  const currentSubAction = step.subActions[displayedSubIdx] ?? step.subActions[0];
  const activeTargetId = currentSubAction?.targetId ?? step.targetId;

  const tappedGuardRef = useRef(false);

  // Scroll-lock refs: prevent manual user scroll during prompt phase while allowing programmatic auto-scroll
  const scrollLockedRef = useRef(false);
  const lockedScrollerRef = useRef<HTMLElement | null>(null);
  const lockedScrollTopRef = useRef<number>(0);

  const onNextRef = useRef(onCompleteStepAndNext);
  const onMarkRef = useRef(onMarkStepCompleted);
  onNextRef.current = onCompleteStepAndNext;
  onMarkRef.current = onMarkStepCompleted;

  const dialogueBeats = useMemo(() => {
    const raw =
      currentSubAction?.dialogueLines && currentSubAction.dialogueLines.length > 0
        ? currentSubAction.dialogueLines
        : [currentSubAction?.prompt || step.speech];
    if (step.id === 'timetable_course' && isEmptyTimetableSlot) {
      return ['時間割の「＋」枠をタップして、\n講義を追加する画面を開いてみましょう。'];
    }
    return raw;
  }, [currentSubAction, step.id, step.speech, isEmptyTimetableSlot]);

  const activeDialogueBeat = dialogueBeats[Math.min(dialogueBeatIdx, dialogueBeats.length - 1)] ?? '';
  const hasMoreDialogueBeats = dialogueBeatIdx < dialogueBeats.length - 1;
  const readyForTargetTap = phase === 'prompt' && !hasMoreDialogueBeats && !exiting && placementReady;
  const sampleDialogStep = activeTargetId === 'tutorial-import-sample-read';

  const prevStepTargetKeyRef = useRef<string>('');

  useLayoutEffect(() => {
    const stepTargetKey = `${stepIdx}:${displayedSubIdx}:${activeTargetId}`;
    const stepTargetChanged = prevStepTargetKeyRef.current !== stepTargetKey;
    prevStepTargetKeyRef.current = stepTargetKey;

    if (stepTargetChanged) {
      // Clear previous scrim/spotlight immediately so every step & sub-action fades out cleanly and reveals fresh
      cancelPopOut();
      cancelBeatPop();
      setDialogueBeatIdx(0);
      setExplainBeatIdx(0);
      setPopupSubIdx(0);
      setPeekScreen(false);
      setPhase('prompt');
      setBox(null);
      setPlacementReady(false);
      setIsEmptyTimetableSlot(false);
      tappedGuardRef.current = false;
      window.dispatchEvent(
        new CustomEvent('komanavi-tutorial-subaction', {
          detail: { stepId: step.id, targetId: activeTargetId, subIdx: displayedSubIdx },
        })
      );
    }

    scrollLockedRef.current = false;
    lockedScrollerRef.current = null;

    const shell = document.getElementById('komanavi-modal-root')?.parentElement;
    if (!shell) return;
    const selector = `[data-tutorial-target="${activeTargetId}"]`;
    let frame = 0;
    let observedTarget: HTMLElement | null = null;
    let observedScroller: HTMLElement | null = null;
    let aligned = false;
    let smoothScrollUntilMs = 0;
    let smoothScrollStableFrames = 0;
    let previousRect: DOMRect | null = null;
    let motionStartedAt = 0;
    let stableFrames = 0;
    let missingStartedAt = 0;
    let animStartedAt = 0;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleMeasure);
    resize?.observe(shell);

    const measure = () => {
      frame = 0;
      const origin = shell.getBoundingClientRect();
      const shellW = shell.clientWidth;
      const shellH = shell.clientHeight;
      setShellHeight((prev) => (prev === shellH ? prev : shellH));
      const modalRoot = document.getElementById('komanavi-modal-root');
      const candidates = Array.from(shell.querySelectorAll<HTMLElement>(selector)).filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        if (rect.left >= origin.right || rect.right <= origin.left) return false;
        return getComputedStyle(element).visibility !== 'hidden';
      });
      const target =
        candidates
          .slice()
          .reverse()
          .find((el) => Boolean(modalRoot && modalRoot.contains(el))) ?? candidates[0];
      if (!target) {
        if (!missingStartedAt) missingStartedAt = performance.now();
        const missingElapsed = performance.now() - missingStartedAt;
        if (
          missingElapsed >= 850 &&
          step.needsRecovery &&
          onRecoverRef.current &&
          autoRecoveredKeyRef.current !== stepTargetKey
        ) {
          autoRecoveredKeyRef.current = stepTargetKey;
          onRecoverRef.current(step.id, activeTargetId);
        }
        if (missingElapsed < 1650) {
          scheduleMeasure();
          return;
        }
        setBox(null);
        setPlacementReady(true);
        return;
      }
      missingStartedAt = 0;

      let scroller = target.parentElement;
      while (scroller && scroller !== shell) {
        if (scroller.scrollHeight > scroller.clientHeight + 4 &&
            /^(auto|scroll)$/.test(getComputedStyle(scroller).overflowY)) break;
        scroller = scroller.parentElement;
      }
      if (scroller === shell) scroller = null;
      if (observedTarget !== target || observedScroller !== scroller) {
        resize?.disconnect();
        resize?.observe(shell);
        resize?.observe(target);
        if (scroller) resize?.observe(scroller);
        observedTarget = target;
        observedScroller = scroller;
        aligned = false;
        smoothScrollUntilMs = 0;
        previousRect = null;
        motionStartedAt = 0;
        stableFrames = 0;
      }

      const rect = target.getBoundingClientRect();
      const clip = scroller?.getBoundingClientRect() ?? origin;
      const needsScrollAlign =
        Boolean(scroller) && (rect.top < clip.top + 12 || rect.bottom > clip.bottom - 12);
      if (scroller && needsScrollAlign && (!aligned || !scrollLockedRef.current)) {
        scrollLockedRef.current = false;
        aligned = true;
        smoothScrollUntilMs = performance.now() + 420;
        smoothScrollStableFrames = 0;
        const targetTop = scroller.scrollTop + rect.top - clip.top - (clip.height - rect.height) / 2;
        scroller.scrollTo({
          top: Math.max(0, targetTop),
          behavior: 'smooth',
        });
        scheduleMeasure();
        return;
      }
      aligned = true;

      // Hold coordinate placement while smooth scroll settles, releasing immediately once stationary for 2 frames
      if (smoothScrollUntilMs > 0) {
        if (performance.now() < smoothScrollUntilMs) {
          const movedDuringScroll =
            previousRect !== null && Math.abs(rect.top - previousRect.top) >= 0.5;
          previousRect = rect;
          if (movedDuringScroll) {
            smoothScrollStableFrames = 0;
            scheduleMeasure();
            return;
          }
          smoothScrollStableFrames += 1;
          if (smoothScrollStableFrames < 2) {
            scheduleMeasure();
            return;
          }
        }
        smoothScrollUntilMs = 0;
        smoothScrollStableFrames = 0;
        previousRect = null;
        motionStartedAt = 0;
        stableFrames = 0;
      }

      // Hold placement while an entrance or chapter-slide animation is running on the target or its ancestors
      let entranceAnimating = false;
      let animCursor: HTMLElement | null = target;
      while (animCursor && animCursor !== shell) {
        const runningAnims = animCursor.getAnimations?.() ?? [];
        if (
          runningAnims.some((anim) => {
            if (anim.playState !== 'running') return false;
            const timing = anim.effect?.getComputedTiming();
            return timing?.iterations !== Infinity;
          })
        ) {
          entranceAnimating = true;
          break;
        }
        animCursor = animCursor.parentElement;
      }
      if (entranceAnimating) {
        if (!animStartedAt) animStartedAt = performance.now();
        if (performance.now() - animStartedAt < 260) {
          stableFrames = 0;
          scheduleMeasure();
          return;
        }
      }
      animStartedAt = 0;

      if (!waitRectStable(rect)) return;

      // Leave 8px inside container edges so outer spotlight outline & halo never clip (e.g. bottom nav in Step 10)
      const edgeInset = 8;
      const left = Math.max(origin.left + edgeInset, clip.left, rect.left - 2);
      const top = Math.max(origin.top + edgeInset, clip.top, rect.top - 2);
      const right = Math.min(origin.right - edgeInset, clip.right, rect.right + 2);
      const bottom = Math.min(origin.bottom - edgeInset, clip.bottom, rect.bottom + 2);
      if (right <= left || bottom <= top) {
        scrollLockedRef.current = false;
        setBox(null);
        setPlacementReady(true);
        return;
      }
      setIsEmptyTimetableSlot(target.dataset.tutorialEmptySlot === 'true');
      const sheetContainer = target.closest('.kn-expandable-sheet, [role="dialog"], .anim-up') as HTMLElement | null;
      const sheetRelTop = sheetContainer ? Math.round(sheetContainer.getBoundingClientRect().top - origin.top) : undefined;
      const next: SpotlightBox = {
        left: Math.round(left - origin.left - shell.clientLeft),
        top: Math.round(top - origin.top - shell.clientTop),
        width: Math.round(right - left),
        height: Math.round(bottom - top),
        shellW,
        shellH,
        sheetTop: sheetRelTop !== undefined && sheetRelTop > 120 ? sheetRelTop : undefined,
      };
      setBox((previous) => previous && previous.left === next.left && previous.top === next.top &&
        previous.width === next.width && previous.height === next.height &&
        previous.shellW === next.shellW && previous.shellH === next.shellH &&
        previous.sheetTop === next.sheetTop ? previous : next);
      setPlacementReady(true);
      lockedScrollerRef.current = scroller;
      lockedScrollTopRef.current = scroller?.scrollTop ?? 0;
      scrollLockedRef.current = true;
    };
    function scheduleMeasure() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    function waitRectStable(rect: DOMRect) {
      const delta = previousRect
        ? Math.max(
            Math.abs(rect.left - previousRect.left),
            Math.abs(rect.top - previousRect.top),
            Math.abs(rect.width - previousRect.width),
            Math.abs(rect.height - previousRect.height)
          )
        : 999;
      previousRect = rect;
      if (delta < 1) {
        stableFrames += 1;
        motionStartedAt = 0;
        if (stableFrames >= 1) return true;
      } else {
        stableFrames = 0;
        if (!motionStartedAt) motionStartedAt = performance.now();
        if (performance.now() - motionStartedAt >= 420) {
          motionStartedAt = 0;
          return true;
        }
      }
      scheduleMeasure();
      return false;
    }
    const updateOnShellChange = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest('#komanavi-tutorial-layer')) {
        scheduleMeasure();
      }
    };
    const updateOnScrollerMove = () => {
      if (!scrollLockedRef.current) scheduleMeasure();
    };
    const mutations = new MutationObserver((records) => {
      const affectsTarget = records.some(({ target }) =>
        target instanceof Element && !target.closest('#komanavi-tutorial-layer') &&
        (!observedTarget?.isConnected || target.contains(observedTarget) || observedScroller?.contains(target))
      );
      if (affectsTarget) scheduleMeasure();
    });
    mutations.observe(shell, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'disabled', 'data-tutorial-target'],
    });
    shell.addEventListener('animationend', updateOnShellChange);
    shell.addEventListener('transitionend', updateOnShellChange);
    shell.addEventListener('scroll', updateOnScrollerMove, { capture: true, passive: true });
    window.addEventListener('resize', scheduleMeasure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations.disconnect();
      shell.removeEventListener('animationend', updateOnShellChange);
      shell.removeEventListener('transitionend', updateOnShellChange);
      shell.removeEventListener('scroll', updateOnScrollerMove, true);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [stepIdx, displayedSubIdx, chapterIdx, activeTargetId, step.id, step.needsRecovery, cancelPopOut, cancelBeatPop]);

  // Strict Tutorial Input & Scroll Isolation Lock:
  // Blocks all wrong-button clicks & wheel/touch scrolling outside HUD + target while preserving touch tap jitter on the allowed target.
  useEffect(() => {
    const canTapTarget = phase === 'prompt' && !hasMoreDialogueBeats;
    const isInsideHudOrAllowedTarget = (node: EventTarget | null) => {
      const el = node as HTMLElement | null;
      if (!el || typeof el.closest !== 'function') return false;
      if (el.closest('[data-tutorial-hud="true"]')) return true;
      if (el.closest('[aria-labelledby="guest-entry-popup-title"]')) return true;
      if (canTapTarget && activeTargetId === 'tutorial-import-sample-read' && el.closest('[data-tutorial-sample-back]')) {
        return true;
      }
      if (canTapTarget && el.closest(`[data-tutorial-target="${activeTargetId}"]`)) {
        return true;
      }
      return false;
    };

    const onBlockPointerOrClick = (ev: Event) => {
      if (isInsideHudOrAllowedTarget(ev.target)) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof (ev as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation === 'function') {
        (ev as Event & { stopImmediatePropagation: () => void }).stopImmediatePropagation();
      }
    };

    const onBlockWheelOrTouchMove = (ev: Event) => {
      const el = ev.target as HTMLElement | null;
      if (el && typeof el.closest === 'function') {
        if (el.closest('[data-tutorial-hud="true"]')) return;
        if (ev.type === 'touchmove' && canTapTarget && el.closest(`[data-tutorial-target="${activeTargetId}"]`)) {
          return;
        }
      }
      ev.preventDefault();
      ev.stopPropagation();
    };

    const onLockScrollPosition = (ev: Event) => {
      if (!scrollLockedRef.current) return;
      const scroller = lockedScrollerRef.current;
      if (scroller && ev.target === scroller && Math.abs(scroller.scrollTop - lockedScrollTopRef.current) > 1) {
        scroller.scrollTop = lockedScrollTopRef.current;
      }
    };

    const onBlockScrollKeys = (ev: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(ev.key)) {
        const el = ev.target as HTMLElement | null;
        if (el?.closest('[data-tutorial-hud="true"]')) return;
        ev.preventDefault();
        ev.stopPropagation();
      }
    };

    document.addEventListener('pointerdown', onBlockPointerOrClick, true);
    document.addEventListener('mousedown', onBlockPointerOrClick, true);
    document.addEventListener('touchstart', onBlockPointerOrClick, { capture: true, passive: false });
    document.addEventListener('click', onBlockPointerOrClick, true);
    document.addEventListener('wheel', onBlockWheelOrTouchMove, { capture: true, passive: false });
    document.addEventListener('touchmove', onBlockWheelOrTouchMove, { capture: true, passive: false });
    document.addEventListener('scroll', onLockScrollPosition, { capture: true, passive: true });
    document.addEventListener('keydown', onBlockScrollKeys, true);

    return () => {
      document.removeEventListener('pointerdown', onBlockPointerOrClick, true);
      document.removeEventListener('mousedown', onBlockPointerOrClick, true);
      document.removeEventListener('touchstart', onBlockPointerOrClick, true);
      document.removeEventListener('click', onBlockPointerOrClick, true);
      document.removeEventListener('wheel', onBlockWheelOrTouchMove, true);
      document.removeEventListener('touchmove', onBlockWheelOrTouchMove, true);
      document.removeEventListener('scroll', onLockScrollPosition, true);
      document.removeEventListener('keydown', onBlockScrollKeys, true);
    };
  }, [activeTargetId, phase, hasMoreDialogueBeats]);

  useEffect(() => {
    let advanceFrame: number | null = null;
    let safetyResetTimer: number | null = null;
    const clearPending = () => {
      if (advanceFrame !== null) {
        window.cancelAnimationFrame(advanceFrame);
        advanceFrame = null;
      }
      if (safetyResetTimer !== null) {
        window.clearTimeout(safetyResetTimer);
        safetyResetTimer = null;
      }
    };
    const clearSafetyTimer = () => {
      if (safetyResetTimer !== null) {
        window.clearTimeout(safetyResetTimer);
        safetyResetTimer = null;
      }
    };
    const finish = () => {
      tappedGuardRef.current = true;
      onMarkRef.current(step.id);
      if (step.mode === 'chain') {
        onNextRef.current();
      } else {
        cancelPopOut();
        setPhase('explain_popup');
      }
    };
    const advanceStepAction = () => {
      clearSafetyTimer();
      if (displayedSubIdx + 1 < step.subActions.length) {
        setPosition({ stepIdx, subIdx: displayedSubIdx + 1 });
      } else {
        finish();
      }
    };
    const onSampleReadDone = () => {
      if (activeTargetId === 'tutorial-import-sample-read' && !tappedGuardRef.current) {
        tappedGuardRef.current = true;
        popOut(advanceStepAction, { lockKey: `sample-read:${step.id}`, force: true });
      }
    };
    const onSampleApplied = () => {
      if (activeTargetId === 'tutorial-import-apply-btn' && !tappedGuardRef.current) {
        tappedGuardRef.current = true;
        popOut(finish, { lockKey: `sample-apply:${step.id}`, force: true });
      }
    };
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || phase !== 'prompt' || hasMoreDialogueBeats || tappedGuardRef.current) return;
      if (sampleDialogStep && event.target.closest('[data-tutorial-sample-back]')) {
        window.dispatchEvent(new Event('komanavi-tutorial-sample-back'));
        setPosition({ stepIdx, subIdx: Math.max(0, displayedSubIdx - 1) });
        return;
      }
      if (
        activeTargetId === 'tutorial-import-apply-btn' ||
        activeTargetId === 'tutorial-import-sample-read' ||
        !event.target.closest(`[data-tutorial-target="${activeTargetId}"]`)
      ) {
        return;
      }

      tappedGuardRef.current = true;
      const curBox = boxRef.current;
      if (curBox) {
        setTapBurst({
          key: Date.now(),
          x: curBox.left + curBox.width / 2,
          y: curBox.top + curBox.height / 2,
        });
      }

      safetyResetTimer = window.setTimeout(() => {
        safetyResetTimer = null;
        tappedGuardRef.current = false;
      }, 1500);
      advanceFrame = window.requestAnimationFrame(() => {
        advanceFrame = null;
        popOut(advanceStepAction, {
          lockKey: `target:${step.id}:${displayedSubIdx}`,
          force: true,
        });
      });
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('komanavi-tutorial-sample-read-done', onSampleReadDone);
    window.addEventListener('komanavi-tutorial-sample-applied', onSampleApplied);
    return () => {
      clearPending();
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('komanavi-tutorial-sample-read-done', onSampleReadDone);
      window.removeEventListener('komanavi-tutorial-sample-applied', onSampleApplied);
    };
  }, [activeTargetId, cancelPopOut, displayedSubIdx, hasMoreDialogueBeats, phase, popOut, sampleDialogStep, step, stepIdx]);

  const explainBeats = useMemo(() => {
    const raw =
      step.explainLines && step.explainLines.length > 0
        ? step.explainLines
        : [step.speechAfter || step.whatIsIt];
    return raw;
  }, [step]);

  const seqPopups = step.sequentialPopups ?? [];
  const totalPopupStages = 1 + seqPopups.length;
  const hasMorePopups = popupSubIdx < totalPopupStages - 1;
  const activeSubPopup = popupSubIdx > 0 ? seqPopups[popupSubIdx - 1] : null;
  const activeExplainBeat = explainBeats[Math.min(explainBeatIdx, explainBeats.length - 1)] ?? '';
  const hasMoreExplainBeats = popupSubIdx === 0 && explainBeatIdx < explainBeats.length - 1;
  const totalExplainSlides = explainBeats.length + seqPopups.length;
  const currentExplainSlideNum =
    popupSubIdx === 0 ? Math.min(explainBeatIdx + 1, explainBeats.length) : explainBeats.length + popupSubIdx;


  return (
    <ModalPortal>
      <div
        id="komanavi-tutorial-layer"
        className="absolute inset-0 z-[500] overflow-hidden pointer-events-none sm:rounded-[40px]"
        style={{ contain: 'layout style paint' }}
      >
        {chapterEffect && (
          <>
            <div
              key={`sweep:${chapterEffect.key}`}
              aria-hidden="true"
              data-direction={chapterEffect.direction}
              className="absolute inset-0 pointer-events-none tutorial-chapter-transition"
            />
            {chapterEffect.label && (
              <div
                key={`pill:${chapterEffect.key}`}
                aria-hidden="true"
                onAnimationEnd={() => setChapterEffect(null)}
                className="absolute inset-x-0 top-[max(14px,calc(var(--sat)+8px))] flex justify-center pointer-events-none z-20"
              >
                <span className="tutorial-chapter-pill px-3.5 py-1.5 rounded-full bg-[#191F28] text-white text-[12px] font-bold shadow-[0_8px_20px_rgba(25,31,40,0.22)] inline-flex items-center gap-1.5">
                  <span>{chapterEffect.direction === 'forward' ? '→' : '←'}</span>
                  <span>{chapterEffect.label}へ移動</span>
                </span>
              </div>
            )}
          </>
        )}
        {tapBurst && (
          <div
            key={tapBurst.key}
            aria-hidden="true"
            onAnimationEnd={() => setTapBurst(null)}
            className="tutorial-tap-ripple"
            style={{ left: `${tapBurst.x}px`, top: `${tapBurst.y}px` }}
          />
        )}
        {/* Soft 4-panel spotlight focus scrim + crisp brand ring (disappears and re-reveals on each step & sub-action) */}
        {phase === 'prompt' && box && placementReady && (
          <>
            <div
              key={`scrim:${step.id}:${displayedSubIdx}:${activeTargetId}`}
              aria-hidden="true"
              className={`absolute inset-0 pointer-events-none ${exiting ? 'tutorial-mask-leave' : 'tutorial-mask-reveal'}`}
            >
              <div
                className="absolute inset-x-0 top-0 tutorial-scrim-panel"
                style={{ height: `${Math.max(0, box.top)}px` }}
              />
              <div
                className="absolute left-0 tutorial-scrim-panel"
                style={{
                  top: `${Math.max(0, box.top)}px`,
                  width: `${Math.max(0, box.left)}px`,
                  height: `${Math.max(0, box.height)}px`,
                }}
              />
              <div
                className="absolute right-0 tutorial-scrim-panel"
                style={{
                  top: `${Math.max(0, box.top)}px`,
                  left: `${Math.max(0, box.left + box.width)}px`,
                  height: `${Math.max(0, box.height)}px`,
                }}
              />
              <div
                className="absolute inset-x-0 bottom-0 tutorial-scrim-panel"
                style={{ top: `${Math.max(0, box.top + box.height)}px` }}
              />
            </div>
            <div
              key={`spot:${step.id}:${displayedSubIdx}:${activeTargetId}`}
              className={`absolute pointer-events-none rounded-2xl tutorial-ring-static tutorial-fade-layer ${
                exiting ? 'tutorial-spot-leave' : 'tutorial-spot-enter'
              }`}
              style={{
                left: `${box.left}px`,
                top: `${box.top}px`,
                width: `${box.width}px`,
                height: `${box.height}px`,
                willChange: 'opacity, scale',
                backfaceVisibility: 'hidden',
              }}
            >
              <span aria-hidden="true" className="tutorial-ring-halo" />
            </div>
          </>
        )}

        {/* Compact top progress chrome during Sample Timetable preview dialog */}
        {phase === 'prompt' && sampleDialogStep && placementReady && (
          <div
            data-tutorial-hud="true"
            className="absolute inset-x-3 top-[max(14px,calc(var(--sat)+8px))] flex justify-center pointer-events-none z-20"
          >
            <div
              className={`pointer-events-auto w-full max-w-[366px] rounded-2xl bg-[#FFFFFF] ring-1 ring-[#191F28]/10 shadow-[0_10px_28px_rgba(25,31,40,0.16)] px-3.5 py-2 flex items-center justify-between gap-2 ${
                exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag shrink-0">
                  ステップ {stepIdx + 1}/{effectiveSteps.length}
                </span>
                <span className="font-num text-[11px] font-bold text-[#191F28] shrink-0">
                  操作 {displayedSubIdx + 1}/{step.subActions.length}
                </span>
                <span className="text-[11px] font-semibold text-[#4E5968] truncate">
                  「読み取る」をタップ
                </span>
              </div>
              <button
                type="button"
                onClick={() => popOut(onSkip, { lockKey: 'hud:skip', force: true })}
                className="px-2.5 py-1 kn-control bg-[#F2F4F6] hover:bg-[#E5E8EB] text-[11px] font-semibold text-[#4E5968] hover:text-[#191F28] shrink-0 transition-colors smooth-tap"
              >
                終了
              </button>
            </div>
          </div>
        )}

        {phase === 'prompt' && !sampleDialogStep && (
          <div
            key="tutorial-hud-dock"
            data-tutorial-hud="true"
            style={(() => {
              const shellH = box?.shellH || shellHeight || 640;
              const hudH = Math.max(152, hudMeasuredH);
              const rootStyle = typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;
              const satPx = Number.parseFloat(rootStyle?.getPropertyValue('--sat') || '0') || 0;
              const sabPx = Number.parseFloat(rootStyle?.getPropertyValue('--sab') || '0') || 0;
              const topMargin = Math.max(24, Math.round(satPx) + 14);
              const bottomFloor = Math.max(92, Math.round(sabPx) + 84);
              const maxBottom = Math.max(bottomFloor, shellH - hudH - topMargin);
              const preferredBottom = Math.max(bottomFloor, Math.min(maxBottom, Math.round(shellH * 0.18)));
              let computedBottom = preferredBottom;
              if (box) {
                const fullTop = box.top;
                const fullBottom = box.top + box.height;
                const fullBottomFromFloor = shellH - fullBottom;
                const fullTopFromFloor = shellH - fullTop;
                const gap = 20;

                const hudIntersects = (candidateBottomPx: number) =>
                  fullBottomFromFloor < candidateBottomPx + hudH + gap &&
                  fullTopFromFloor > candidateBottomPx - gap;

                const sheetTop = box.sheetTop;
                const aboveSheetBottom = sheetTop !== undefined ? shellH - sheetTop + 14 : undefined;
                const sheetHeaderHit = (candidateBottomPx: number) => {
                  if (sheetTop === undefined) return false;
                  const hudTopY = shellH - (candidateBottomPx + hudH);
                  const hudBotY = shellH - candidateBottomPx;
                  return hudBotY > sheetTop - 6 && hudTopY < sheetTop + 62;
                };

                if (
                  aboveSheetBottom !== undefined &&
                  aboveSheetBottom <= maxBottom &&
                  (hudIntersects(preferredBottom) || sheetHeaderHit(preferredBottom))
                ) {
                  computedBottom = aboveSheetBottom;
                } else if (hudIntersects(preferredBottom) || sheetHeaderHit(preferredBottom)) {
                  const aboveBox = fullTopFromFloor + gap;
                  const belowBox = fullBottomFromFloor - hudH - gap;
                  const canPlaceAbove = aboveBox <= maxBottom;
                  const canPlaceBelow = belowBox >= bottomFloor;
                  if (fullTop >= shellH * 0.45 && canPlaceAbove && !sheetHeaderHit(aboveBox)) {
                    computedBottom = aboveBox;
                  } else if (canPlaceBelow && !hudIntersects(belowBox) && !sheetHeaderHit(belowBox)) {
                    computedBottom = belowBox;
                  } else if (aboveSheetBottom !== undefined && aboveSheetBottom <= maxBottom) {
                    computedBottom = aboveSheetBottom;
                  } else if (canPlaceAbove && !hudIntersects(aboveBox)) {
                    computedBottom = aboveBox;
                  } else {
                    const spaceAbove = fullTop - topMargin;
                    const spaceBelow = shellH - bottomFloor - fullBottom;
                    computedBottom =
                      spaceAbove >= spaceBelow
                        ? Math.min(maxBottom, aboveBox)
                        : Math.max(bottomFloor, belowBox);
                  }
                }
              }
              const clampedBottom = Math.max(bottomFloor, Math.min(maxBottom, computedBottom));
              const hudVisible = placementReady;
              return {
                position: 'absolute' as const,
                left: '12px',
                right: '12px',
                bottom: '0px',
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none' as const,
                opacity: hudVisible ? 1 : 0,
                transform: `translate3d(0, ${-clampedBottom}px, 0)`,
                transition: hudVisible ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease' : 'none',
                willChange: 'transform, opacity',
                backfaceVisibility: 'hidden' as const,
              };
            })()}
          >
            {placementReady && (
            <div
              key={`card:${step.id}:${displayedSubIdx}`}
              ref={hudCardRef}
              onAnimationEnd={onAnimationEnd}
              className={`pointer-events-auto w-full max-w-[366px] rounded-[18px] bg-[#FFFFFF] ring-1 ring-[#191F28]/10 shadow-[0_14px_38px_rgba(25,31,40,0.16),0_2px_8px_rgba(25,31,40,0.06)] px-3.5 py-3 space-y-2.5 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag shrink-0">
                    ステップ {stepIdx + 1}/{effectiveSteps.length}
                  </span>
                  <span className="font-num text-[11px] font-bold text-[#191F28] shrink-0">
                    操作 {displayedSubIdx + 1}/{step.subActions.length}
                  </span>
                  <span className="text-[11px] font-semibold text-[#4E5968] truncate">
                    {step.tag}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => popOut(onSkip, { lockKey: 'hud:skip', force: true })}
                  className="px-2.5 py-1 kn-control bg-[#F2F4F6] hover:bg-[#E5E8EB] text-[11px] font-semibold text-[#4E5968] hover:text-[#191F28] shrink-0 transition-colors smooth-tap"
                >
                  終了
                </button>
              </div>

              <div className="min-h-[38px] py-0.5 flex items-center justify-between gap-2.5">
                <div className="flex-1 min-w-0 overflow-hidden">
                  <p
                    key={`beat:${step.id}:${displayedSubIdx}:${dialogueBeatIdx}`}
                    onAnimationEnd={onBeatAnimationEnd}
                    style={{ lineBreak: 'strict', wordBreak: 'normal', overflowWrap: 'break-word' }}
                    className={`whitespace-pre-line text-[13px] font-bold leading-[1.55] text-[#191F28] ${beatExiting ? 'tutorial-beat-pop-out' : dialogueBeatIdx > 0 || displayedSubIdx > 0 ? 'tutorial-beat-pop-in' : ''}`}
                  >
                    {
                      !box && step.needsRecovery && displayedSubIdx === 0 && !hasMoreDialogueBeats
                        ? '下の「画面を開く」をタップすると表示されます。'
                        : activeDialogueBeat}
                  </p>
                </div>
                {hasMoreDialogueBeats && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBeatPop(
                        () => setDialogueBeatIdx((b) => b + 1),
                        `dlg:${step.id}:${displayedSubIdx}:${dialogueBeatIdx}`
                      )
                    }
                    className="px-3.5 py-1.5 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 smooth-tap inline-flex items-center gap-1 tutorial-next-bounce"
                  >
                    <span>次へ ›</span>
                    <span className="font-num opacity-90">
                      ({dialogueBeatIdx + 1}/{dialogueBeats.length})
                    </span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 pt-0.5" aria-hidden="true">
                {effectiveSteps.map((st, idx) => (
                  <span
                    key={st.id}
                    className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                      idx < stepIdx
                        ? 'bg-[#03B26C]'
                        : idx === stepIdx
                          ? 'bg-[var(--kn-brand)]'
                          : 'bg-[var(--kn-border-subtle)]'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                {stepIdx > 0 ? (
                  <button
                    type="button"
                    onClick={() => popOut(onPrev, { lockKey: 'hud:prev', force: true })}
                    className="px-2.5 py-1.5 -ml-1 rounded-xl text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
                  >
                    ‹ 前のステップ
                  </button>
                ) : (
                  <span />
                )}
                {!hasMoreDialogueBeats && (
                  <div className="flex items-center gap-2">
                    {!box && onRecoverStepContext && (
                      <button
                        type="button"
                        onClick={() => onRecoverStepContext(step.id, activeTargetId)}
                        className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                      >
                        画面を開く
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onMarkStepCompleted(step.id);
                        popOut(onCompleteStepAndNext, { lockKey: `hud:skip-step:${step.id}`, force: true });
                      }}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors smooth-tap ${
                        !box
                          ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] tutorial-next-bounce'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]'
                      }`}
                    >
                      {!box ? (isLast ? finishButtonLabel : '次へ進む ›') : 'このステップを飛ばす ›'}
                    </button>
                  </div>
                )}
              </div>
            </div>
            )}
          </div>
        )}

        {phase === 'explain_popup' && !peekScreen && (
          <div
            data-tutorial-hud="true"
            className={`absolute inset-0 bg-[#191F28]/35 flex items-center justify-center p-4 pt-[max(1rem,var(--sat))] pb-[max(1rem,var(--sab))] pointer-events-auto ${maskExiting ? 'tutorial-mask-leave' : 'tutorial-mask-reveal'}`}
          >
            <div
              key={`popup:${step.id}`}
              onAnimationEnd={onAnimationEnd}
              className={`w-full max-w-[358px] rounded-[24px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sheet)] p-5 space-y-3.5 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-popup-spring'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                    {activeSubPopup ? activeSubPopup.badge : '✓ できました'}
                  </span>
                  <span className="crayon-yellow-badge font-num px-2.5 py-0.5 kn-tag">
                    STEP {stepIdx + 1} / {effectiveSteps.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => popOut(onSkip, { lockKey: 'popup:skip', force: true })}
                  className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                >
                  終了
                </button>
              </div>

              <div
                key={`popbody:${step.id}:${popupSubIdx}:${explainBeatIdx}`}
                onAnimationEnd={onBeatAnimationEnd}
                className={`space-y-3.5 ${beatExiting ? 'tutorial-beat-pop-out' : popupSubIdx > 0 || explainBeatIdx > 0 ? 'tutorial-beat-pop-in' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <UserAvatar doodleIdx={mascotIdx} sizeClass="w-10 h-10 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">{mascot.name} · 使い方</div>
                    <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)] leading-snug">
                      {activeSubPopup ? activeSubPopup.heading : step.title}
                    </h3>
                  </div>
                </div>

                <div className="py-1 min-h-[52px] flex flex-col justify-center">
                  {activeSubPopup ? (
                    <SequentialLineReveal
                      revealKey={`subpop:${step.id}:${popupSubIdx}`}
                      text={activeSubPopup.detail}
                      className="text-[13px] font-semibold text-[#191F28] leading-[1.68]"
                    />
                  ) : (
                    <SequentialLineReveal
                      revealKey={`exp:${step.id}:${explainBeatIdx}`}
                      text={activeExplainBeat}
                      className="text-[13px] font-semibold text-[#191F28] leading-[1.68]"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => popOut(() => setPeekScreen(true), { lockKey: 'popup:peek', force: true })}
                  className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
                >
                  画面を見る
                </button>
                {hasMoreExplainBeats ? (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBeatPop(
                        () => setExplainBeatIdx((b) => b + 1),
                        `exp:${step.id}:${explainBeatIdx}`
                      )
                    }
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
                  >
                    次の説明 › ({currentExplainSlideNum}/{totalExplainSlides})
                  </button>
                ) : hasMorePopups ? (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBeatPop(
                        () => setPopupSubIdx((p) => p + 1),
                        `sub:${step.id}:${popupSubIdx}`
                      )
                    }
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
                  >
                    補足を見る › ({currentExplainSlideNum}/{totalExplainSlides})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => popOut(onCompleteStepAndNext, { lockKey: `popup:next:${step.id}`, force: true })}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
                  >
                    {isLast ? finishButtonLabel : '次へ進む ›'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Minimized Bar when user clicks "画面を見る" */}
        {phase === 'explain_popup' && peekScreen && (
          <div
            data-tutorial-hud="true"
            className="absolute bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 flex justify-center px-3 pointer-events-none"
          >
            <div
              onAnimationEnd={onAnimationEnd}
              className={`w-full max-w-[390px] pointer-events-auto p-2.5 rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] flex items-center justify-between gap-2 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}
            >
              <button
                type="button"
                onClick={() => {
                  cancelPopOut();
                  cancelBeatPop();
                  setPeekScreen(false);
                }}
                className="px-3.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
              >
                説明に戻る
              </button>
              <button
                type="button"
                onClick={
                  hasMoreExplainBeats
                    ? () => {
                        cancelPopOut();
                        setPeekScreen(false);
                        setExplainBeatIdx((b) => b + 1);
                      }
                    : hasMorePopups
                      ? () => {
                          cancelPopOut();
                          setPeekScreen(false);
                          setPopupSubIdx((p) => p + 1);
                        }
                      : () => popOut(onCompleteStepAndNext, { lockKey: `peek:next:${step.id}`, force: true })
                }
                className="flex-1 py-2 px-3 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold transition-colors smooth-tap tutorial-next-bounce"
              >
                {hasMoreExplainBeats || hasMorePopups ? '次の説明 ›' : isLast ? finishButtonLabel : '次へ進む ›'}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalPortal>
  );
}

interface TutorialCompleteBannerProps {
  doodleIdx: number;
  customPhotoUrl: string | null;
  totalSteps?: number;
  onClose: () => void;
}

export function TutorialCompleteBanner({
  doodleIdx,
  customPhotoUrl,
  totalSteps = INTERACTIVE_TUTORIAL_STEPS.length,
  onClose,
}: TutorialCompleteBannerProps) {
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const timer = setTimeout(() => onCloseRef.current(), 4500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="absolute bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 z-[75] flex justify-center px-3 pointer-events-none">
      <div className="w-full max-w-[370px] pointer-events-auto px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5 tutorial-card-spring-up">
        <div className="flex items-center gap-2.5 min-w-0">
          <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">全{totalSteps}ステップ完了</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] text-[11px] shrink-0 transition-colors smooth-tap"
          aria-label="閉じる"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
