'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { GUEST_TUTORIAL_STEP_META } from '@/data/tutorialStepMeta';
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
    tag: '講義検索・シラバス',
    title: '① 講義検索とシラバス確認',
    speech: '右上の「講義検索」から科目・教員名・条件タグで講義を探し、シラバス要約と評価を確認してみましょう。',
    speechAfter: '講義詳細が開きました。AI要約・シラバス解析・在学生レビューを確認して、そのまま時間割へ登録できます。',
    explainLines: [
      '講義詳細ではシラバスの成績評価比率や\n在学生レビューの傾向を一目で確認できます。',
      '「出席重視」「テストなし」などの特徴を見比べながら、\nそのまま自分の時間割プランへ登録できます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: 'シラバス情報・評価配分・在学生レビューを検索して時間割プランへ登録する機能です。',
    subActions: [
      {
        targetId: 'tutorial-course-search-btn',
        dialogueLines: [
          'これからKomaNaviの主要機能を\n実際の画面で順番に体験していきましょう。',
          'まずは大学の講義やシラバス、\n過去問・口コミを探す検索画面から始めます。',
          '右上の「講義検索」ボタンが光っています。\nタップして検索シートを開いてみましょう。',
        ],
        prompt: '① 右上の「講義検索」をタップして検索シートを開きます。',
        tapLabel: '「講義検索」をタップ',
      },
      {
        targetId: 'tutorial-course-card',
        dialogueLines: [
          '科目名や教授名・特徴タグで絞り込むと\n評価の高い順に講義カードが並びます。',
          '一番上の講義カードをタップして、\n詳細なシラバス・レビュー要約を開きましょう。',
        ],
        prompt: '② 一覧の講義カードをタップして、評価比率・レビュー要約を開きます。',
        tapLabel: '講義カードをタップ',
      },
    ],
  },
  {
    id: 'timetable_import',
    chapterIdx: 1,
    chapterTag: '時間割取込',
    targetId: 'tutorial-timetable-import',
    tag: '時間割AI自動取込',
    title: '② 仮想時間割で「AI自動取込」を体験',
    speech: 'ポータルのスクリーンショットやPDFから講義枠を自動認識し、時間割へ一括登録する流れを体験しましょう。',
    speechAfter: '仮想時間割画像から5科目が認識され、時間割グリッドへ反映されました（ガイド終了時に元の時間割へ自動復元されます）。',
    explainLines: [
      '大学ポータルのスクショやPDFを読み込むだけで、\n曜日・時限・教室・単位を自動で時間割化します。',
      '取り込んだ予定は後からドラッグで移動・削除でき、\n終了時には元の空の時間割へ自動で戻ります。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '履修表のスクリーンショットやPDFから曜日・時限・科目名・教室・単位を抽出し、一括登録します。',
    subActions: [
      {
        targetId: 'tutorial-timetable-import',
        prompt: '右上の「管理」を開く',
        tapLabel: '管理',
      },
      {
        targetId: 'tutorial-tools-import-btn',
        prompt: '「時間割AI自動取込」をタップ',
        tapLabel: '時間割AI自動取込',
      },
      {
        targetId: 'tutorial-import-sample-btn',
        prompt: '「サンプルで試す」をタップ',
        tapLabel: 'サンプルで試す',
      },
      {
        targetId: 'tutorial-import-sample-read',
        prompt: 'サンプル時間割を読み取る',
        tapLabel: '読み取る',
      },
      {
        targetId: 'tutorial-import-apply-btn',
        prompt: '読み取り結果を時間割に登録',
        tapLabel: '時間割に登録',
      },
    ],
    sequentialPopups: [
      {
        badge: '補足機能',
        heading: 'カレンダー出力(.ics)・シェアカード・学期アーカイブ',
        detail: '同じ「管理 ▾」メニューから、端末カレンダー連携用の .ics 出力、時間割・GPAシェアカード(.PNG)保存、学期アーカイブも行えます。',
      },
    ],
  },
  {
    id: 'timetable_course',
    chapterIdx: 1,
    chapterTag: '講義詳細',
    targetId: 'tutorial-timetable-course',
    tag: '講義詳細シート',
    title: '③ 講義詳細シートを開く',
    speech: '時間割の講義コマをタップして詳細シートを開きます。ここから出欠・課題ルーティン、過去問傾向、AIチューター、教授評価を確認できます。',
    mode: 'chain',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '各科目の出欠・課題ルーティン、試験対策、講義ノート、教授評価をまとめた詳細シートです。',
    subActions: [
      {
        targetId: 'tutorial-timetable-course',
        dialogueLines: [
          '登録された講義コマをタップすると、\n出欠・課題ルーティンや試験対策が開きます。',
          '時間割グリッド上の光っている講義コマを\nそのままタップしてみましょう。',
        ],
        prompt: '時間割上の講義コマをタップして詳細シートを開きます。',
        tapLabel: '講義コマをタップ',
      },
    ],
  },
  {
    id: 'timetable_attendance',
    chapterIdx: 1,
    chapterTag: '出欠・課題',
    targetId: 'tutorial-attendance-plus',
    tag: '出欠・課題ルーティン',
    title: '④ 出欠・課題ルーティン管理（終了時リセット）',
    speech: '欠席カウンターの「＋」をタップして動作を確認してみましょう。出席・遅刻（3回で欠席1回換算）・欠席と課題D-Dayを授業ごとに管理でき、試した変更は終了時に元に戻ります。',
    speechAfter: '欠席回数が更新されました。出席・遅刻・欠席のカウントと課題D-Dayリマインダーを授業ごとにまとめて管理できます。',
    explainLines: [
      'シラバスの出席基準に合わせて欠席上限を自動表示し、\n遅刻3回＝欠席1回換算であと何回休めるかを把握できます。',
      '同じルーティン欄から課題やテストのD-Dayも管理でき、\nお試しで増やした数値は終了時に元へ戻ります。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '出席・遅刻・欠席の記録と課題D-Dayを講義ごとに可視化します（ガイド終了時に自動初期化）。',
    subActions: [
      {
        targetId: 'tutorial-attendance-plus',
        dialogueLines: [
          '講義ごとに出席・遅刻・欠席と課題D-Dayを\nひとつのルーティン欄で管理できます。',
          '欠席カウンター右側の「＋」ボタンをタップして\nカウントの動きを試してみましょう。',
        ],
        prompt: '欠席カウンターの「＋」をタップしてカウント変化を確認します。',
        tapLabel: '欠席の「＋」をタップ',
      },
    ],
  },
  {
    id: 'past_exam_ai',
    chapterIdx: 1,
    chapterTag: '試験対策',
    targetId: 'tutorial-past-exam-more',
    tag: '過去問傾向・AI試験対策',
    title: '⑤ 過去問傾向・AI試験対策（全8項目）',
    speech: '「もっと見る ∨」をタップして、シラバス評価比率と受講生レビューから整理された8項目の対策リストを展開します。',
    speechAfter: '全8項目が表示されました。出題形式・論点・持込条件・時間配分を項目別に確認でき、受講生の匿名シグナルが3件以上集まると最新情報も反映されます。',
    explainLines: [
      '出題形式・頻出論点・持込条件・記述のコツなど\n試験直前に見返したい8項目を整理しています。',
      'さらに今期受講生の匿名シグナルが3件以上集まると、\n最新の変更点もリアルタイムに反映されます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '公開シラバスと受講生知見をもとに、試験形式・頻出論点・持込条件を8項目で整理します。',
    subActions: [
      {
        targetId: 'tutorial-past-exam-more',
        dialogueLines: [
          '下へ進むと、公開シラバスと受講生レビューから\n分析した「過去問傾向・試験対策 8項目」があります。',
          '「もっと見る ∨」をタップして、\n後半5〜8項目目も展開してみましょう。',
        ],
        prompt: '「もっと見る ∨」をタップして5〜8項目目を展開します。',
        tapLabel: '「もっと見る ∨」をタップ',
      },
    ],
  },
  {
    id: 'my_ai_tutor',
    chapterIdx: 1,
    chapterTag: 'AIチューター',
    targetId: 'tutorial-ai-tutor-sample',
    tag: 'マイAIチューター & API連携',
    title: '⑥ マイAIチューター（自分のAI APIキー活用）',
    speech: '質問テンプレートをタップして質問欄に入力し、「質問する」から講義シラバス・評価基準に合わせた対策回答を体験してみましょう。',
    speechAfter: '講義シラバスと過去問傾向を踏まえた対策回答が生成されました。マイページでご自身のGemini / ChatGPT APIキーを連携すると、普段の学習でもフル活用できます。',
    explainLines: [
      'マイAIチューターはこの講義の評価比率や過去問傾向を\n踏まえた上で、あなた専用の学習アドバイスを返します。',
      'マイページの「AI API連携設定」にご自身のAPIキーを登録すると、\n自分の利用枠でいつでも高精度な対策・OCR読取が使えます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '各講義の評価基準・試験傾向を踏まえて試験対策やレポート構成を質問できる常設チューター欄です。',
    subActions: [
      {
        targetId: 'tutorial-ai-tutor-sample',
        dialogueLines: [
          'そのすぐ下には講義専用の「マイAIチューター」が\n常に開いた状態で用意されています。',
          'まずは質問チップ「+ 試験対策の優先順位」を\nタップして入力欄へセットしましょう。',
        ],
        prompt: '①「+ 試験対策の優先順位」をタップして質問文を入力します。',
        tapLabel: '質問テンプレートをタップ',
      },
      {
        targetId: 'tutorial-ai-tutor-run',
        dialogueLines: [
          '質問文が入力できました！\n「質問する」をタップして対策回答を生成します。',
        ],
        prompt: '②「質問する」をタップしてAI対策回答の生成を体験します。',
        tapLabel: '「質問する」をタップ',
      },
    ],
    sequentialPopups: [
      {
        badge: '自分のAI APIキーを登録するとできること',
        heading: 'マイページからのBYOK（Gemini / OpenAI）連携',
        detail: '① 講義別AI試験対策・過去問予想の質問 ② 時間割スクショ・シラバスPDFのAI自動取込 ③ 自分のAPIキー枠のみ使用（端末ローカル保存で運営側へ保存されません）。',
      },
    ],
  },
  {
    id: 'professor_pentagon',
    chapterIdx: 1,
    chapterTag: '教授評価',
    targetId: 'tutorial-prof-profile-btn',
    tag: '教授5軸評価',
    title: '⑦ 教授プロフィールと5軸五角形評価',
    speech: '「教授プロフィール ›」を開き、5軸レーダーチャート（伝達力・質問対応・公平性・指導力・対策容易）とスタイル推薦を確認します。',
    speechAfter: '教授プロフィールで5軸評価と指導スタイル推薦を確認しました。担当科目全体の傾向を比較する際に活用できます。',
    explainLines: [
      '伝達力・質問対応・公平性・指導力・対策容易の5軸を\n五角形チャートで直感的に把握できます。',
      '教授が担当する他講義の評価も横断して見られるため、\n履修計画を立てるときの心強い指標になります。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '教員ごとの5軸五角形評価と指導スタイルタグを担当講義横断で確認・投票できます。',
    subActions: [
      {
        targetId: 'tutorial-prof-profile-btn',
        dialogueLines: [
          '同じ講義でも担当教授によって評価方法や\n講義スタイルは大きく変わります。',
          '上部の「教授プロフィール ›」をタップして、\n5軸五角形チャートを開いてみましょう。',
        ],
        prompt: '①「教授プロフィール ›」をタップして評価モーダルを開きます。',
        tapLabel: '「教授プロフィール ›」をタップ',
      },
      {
        targetId: 'tutorial-prof-style-tag',
        dialogueLines: [
          '5軸レーダーチャートの下では、学生が推薦する\n「指導スタイルタグ」を確認・投票できます。',
          '1つ目のスタイルタグをタップしてみましょう\n（ガイド終了時に投票状態も元に戻ります）。',
        ],
        prompt: '② 指導スタイルタグをタップして推薦の反映を確認します。',
        tapLabel: 'スタイルタグをタップ',
      },
    ],
  },
  {
    id: 'messages_meetup_pin',
    chapterIdx: 2,
    chapterTag: 'チャット・位置共有',
    targetId: 'tutorial-meetup-pin-btn',
    tag: 'Telegram式添付・位置共有',
    title: '⑧ メッセージのギャラリー・ファイル・待ち合わせマップ',
    speech: 'メッセージ画面は60分メモ＆一覧カード構成です。入力欄のピンアイコンから世界対応マップを開き、待ち合わせ場所を送信してみましょう。',
    speechAfter: '待ち合わせ場所カードを送信しました。学事お知らせ行や吹き出し長押しでのリアクション・返信・お知らせ上部固定も使えます。',
    explainLines: [
      '一覧画面では上段の60分メモ、大学別の学事お知らせ、\n友だち・グループトークをすっきり見渡せます。',
      '入力欄の引き出しから世界対応マップの位置情報、\nギャラリー画像・ファイルもそのまま送信できます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: 'トーク画面から世界対応マップの位置情報、端末ギャラリー/カメラ、最近使ったファイルを送れます。',
    subActions: [
      {
        targetId: 'tutorial-meetup-pin-btn',
        dialogueLines: [
          '続いてメッセージ画面の新しくなった添付機能です。\n友だちと集合場所や資料をすぐに共有できます。',
          '入力欄左側の「ピンアイコン」をタップして\n位置情報・添付シートを開いてみましょう。',
        ],
        prompt: '① メッセージ入力欄左側のピンアイコンをタップします。',
        tapLabel: 'ピンアイコンをタップ',
      },
      {
        targetId: 'tutorial-meetup-send-btn',
        dialogueLines: [
          '自由な地図拡大縮小や場所名入力ができ、\n下タブで「ギャラリー」「ファイル」にも切り替えられます。',
          '「この位置を送信」をタップして\n待ち合わせカードの共有を試してみましょう。',
        ],
        prompt: '②「この位置を送信」をタップして共有します。',
        tapLabel: '位置情報を送信',
      },
    ],
    sequentialPopups: [
      {
        badge: 'マイQR & 長押しお知らせ固定',
        heading: 'チャット長押しメニュー・マイページからの友だちQR交換',
        detail: '全チャットのメッセージ長押しでリアクション・コピー・「お知らせに固定」が可能です。またマイページの「マイQR」からカード保存・リンクコピー・カメラ読取で即DM接続できます。',
      },
    ],
  },
  {
    id: 'home_board_sort',
    chapterIdx: 0,
    chapterTag: '学内掲示板',
    targetId: 'tutorial-board-sort',
    tag: '10公式板 & ミニ板',
    title: '⑨ 10個の公式掲示板＋申請制ミニ板',
    speech: '大学限定のホーム掲示板では10個の公式板と申請制ミニ板を切り替えて使えます。右上の「人気」で注目順に並べ替えてみましょう。',
    speechAfter: '人気順に切り替わりました。10個の公式掲示板に加えて、検索から見つかる申請制ミニ板や学内ニュースも確認できます。',
    explainLines: [
      '「何でも板」「新入生板」「履修・過去問」「フリマ」「留学生板」など\n用途別の10公式板をすっきり切り替えられます。',
      'さらに「+ ミニ板」から希望テーマを開設申請でき、\n承認後は検索から探せる専用板として公開されます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '10個の公式掲示板と運営承認制のユーザー申請ミニ板で、履修・過去問・譲渡・日常を共有できます。',
    subActions: [
      {
        targetId: 'tutorial-board-sort',
        dialogueLines: [
          'ホーム画面には「10個の公式掲示板」と、運営承認制で\n自由に作れる「ミニ板」機能が備わっています。',
          '今は「履修・過去問」を開いています。右上の\n「人気」タブをタップして注目順に切り替えてみましょう。',
        ],
        prompt: '「人気」ボタンをタップして人気順に並べ替えます。',
        tapLabel: '「人気」をタップ',
      },
    ],
  },
  {
    id: 'koma_community_entry',
    chapterIdx: 0,
    chapterTag: 'コマ友',
    targetId: 'tutorial-komatomo-entry',
    tag: 'コマ友学内コミュニティ',
    title: '⑩ コマ友：3名以上の募集＆キャンパスフィード',
    speech: '最後は右下の「コマ友」タブです。初期登録を完了すると、グループチャットやキャンパスフィードの実演ガイドが自動で始まります。',
    speechAfter: 'コマ友画面が開きました！初期プロフィール登録を完了すると、グループチャット作成・キャンパスフィード＆ユーザー検索・プロフィール機能の実演ツアーが自動で始まります。これで全10ステップ完了です。',
    explainLines: [
      'コマ友は同じ大学の学生限定の安心コミュニティです。\n3名以上のグループチャットやキャンパスフィードを楽しめます。',
      '初期登録を終えるとすぐ実演ツアーが始まります。\n以上で全10ステップの体験ガイドは完了です！',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '3名以上の勉強・カフェ募集グループチャット、写真・テキスト両対応フィード＆検索、空きコマ友だち連携を提供する学内限定コミュニティです。',
    subActions: [
      {
        targetId: 'tutorial-komatomo-entry',
        dialogueLines: [
          'いよいよ最後のステップです！同じ大学の人と\n空きコマでつながる「コマ友」タブをチェックします。',
          '画面右下の光っている「コマ友」タブアイコンを\nタップしてコミュニティを開きましょう。',
        ],
        prompt: '右下の「コマ友」タブアイコンをタップして開きます。',
        tapLabel: '「コマ友」タブをタップ',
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
    tag: '男女混合3名以上・安全ルール',
    title: '① 募集・グループチャット（男女混合は3名以上限定）',
    speech: '初期登録お疲れさまでした！コマ友の「募集・グループチャット」は、安全のため男女混合グループを3名以上限定（男女2名のみの募集不可）で運営しています。',
    speechAfter: 'グループ一覧では空きコマに合う募集が優先表示され、カバー画像や参加メンバーのアバターを見ながら参加できます（上から下に引っ張って更新も可）。',
    explainLines: [
      '安全のため「男女混合は3名以上限定（男女2名募集は不可）」という\n健全コミュニティルールで運営されています。',
      'カバー画像や参加メンバーのアバター一覧で雰囲気を確認でき、\n画面を下に引っ張るだけで最新グループへ更新できます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '男女混合は3名以上限定（男女2名募集不可）の安心設計。カバー画像や参加メンバー表示付きで空きコマ一致順に表示されます。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-groups',
        dialogueLines: [
          'コマ友の初期登録お疲れさまでした！安全のため\n男女混合グループは「3名以上限定」で運営しています。',
          '「募集・グループチャット」タブをタップして\n空きコマに合う学内グループを見てみましょう。',
        ],
        prompt: '①「募集・グループチャット」タブをタップします。',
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
    title: '② 自分で勉強会やカフェ会のグループを作成する',
    speech: '「＋ グループを作成」から図書館勉強会・昼休みカフェ・テスト対策などのグループチャットをいつでも立ち上げられます。カバー画像設定や人数上限「無制限」も選べます。',
    speechAfter: 'グループ作成フォームを開きました！タイトル・カバー画像・集合場所・カテゴリを選ぶだけですぐ学内に公開できます（24h自動アーカイブ設定も可）。',
    explainLines: [
      '「今から図書館でテスト勉強しよう」などテーマや場所、\nグループカバー画像を選ぶだけですぐ募集できます。',
      '定員は3名以上の任意の人数または「無制限」から選べ、\n24時間後自動アーカイブ設定にも対応しています。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '自分の空きコマに合わせてカバー画像付き・3名以上または無制限の学内グループチャットを簡単に作成できます。',
    subActions: [
      {
        targetId: 'tutorial-koma-create-group',
        dialogueLines: [
          '空きコマや放課後に自分から勉強会や\nカフェ会のグループを作ることもできます。',
          '「＋ グループを作成」をタップして\n作成フォームを開いてみましょう。',
        ],
        prompt: '「＋ グループを作成」をタップして作成画面を開きます。',
        tapLabel: '「＋ グループを作成」をタップ',
      },
    ],
  },
  {
    id: 'koma_tour_feed',
    chapterIdx: 4,
    chapterTag: 'フィード＆検索',
    targetId: 'tutorial-koma-tab-feed',
    tag: 'キャンパスフィード＆人検索',
    title: '③ キャンパスフィードと投稿・ユーザー検索',
    speech: '続いて「キャンパスフィード」タブへ移動します。写真なしの気軽な呟きから写真付き投稿（タップで全画面拡大）、投稿詳細・コメント、名前やタグの横断検索まで楽しめます。',
    speechAfter: 'フィードでは投稿タップで詳細表示・写真タップで全画面表示ができ、検索欄に名前やキーワードを入れると該当ユーザーと投稿が即座に見つかります。',
    explainLines: [
      'テキスト呟きも写真付き日常・ノート投稿も見やすく並び、\nタップで投稿詳細や写真の全画面プレビューが開きます。',
      '検索欄から同じ興味タグの学内メンバーを探したり、\n下に引っ張って最新フィードへ更新することもできます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '写真・テキスト両対応のキャンパスフィードと、投稿・ユーザー横断検索、プル更新を備えています。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-feed',
        dialogueLines: [
          '次は写真投稿とテキスト投稿の両方が見やすく並ぶ\n「キャンパスフィード」を見てみましょう。',
          '「キャンパスフィード」タブをタップして\nフィードと横断検索バーを表示します。',
        ],
        prompt: '「キャンパスフィード」タブをタップします。',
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
    title: '④ あなたの学内プロフィール確認',
    speech: '最後に右上の「プロフィール」をタップして、整理されたマイプロフィールと編集導線を確認しましょう。',
    speechAfter: '準備完了です！右上の通知や「メッセージ」ボタンからいつでも仲間とつながれます。安全で楽しいキャンパスライフをお楽しみください！',
    explainLines: [
      'マイプロフィールでは今日のひとこと写真や\n自分の投稿グリッド・自己紹介をいつでも編集できます。',
      '右上の通知や「メッセージ」ボタンからいつでも交流を始められます。\n楽しい大学生活をお楽しみください！',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '今日のステータス・自己紹介・投稿グリッドをまとめて確認・編集できます。',
    subActions: [
      {
        targetId: 'tutorial-koma-profile-btn',
        dialogueLines: [
          '最後に登録したご自身のプロフィールカードと\n編集画面の開き方を確認しましょう。',
          '右上の「プロフィール」ボタンをタップすると\nマイプロフィールが立ち上がります。',
        ],
        prompt: '右上の「プロフィール」をタップします。',
        tapLabel: '「プロフィール」をタップ',
      },
    ],
  },
];

const GUEST_STEP_OVERRIDES: Record<string, { speech: string; speechAfter?: string; explainLines?: string[] }> = {
  course_search: {
    speech: 'ゲストのまま今すぐ講義検索・シラバス要約と時間割作成を試せます。会員登録すると機種変更時もクラウド自動バックアップが有効になります。',
    explainLines: [
      'ゲスト状態でも大学の公式シラバス検索・時間割登録は\nすべて今すぐそのまま利用できます。',
      '.ac.jp認証（会員登録）を行うと機種変更時も自動復元され、\n他の端末でも同じ時間割をそのまま引き継げます。',
    ],
  },
  timetable_import: {
    speech: '時間割AI自動取込はゲストでも1日5回まで今すぐ使えます。会員登録すると1日10回＆クラウド自動バックアップが解放されます。',
    explainLines: [
      '大学ポータルのスクショ・PDFからの自動取込は、\nゲストのままでも1日5回までそのままお試しいただけます。',
      '会員登録するとAI解析枠が1日10回に増え、\n登録した時間割・出席・課題がクラウドへ自動保存されます。',
    ],
  },
  timetable_attendance: {
    speech: '出欠・課題ルーティンとD-Dayリマインダーはゲストでもすぐ利用でき、会員登録すると機種変更時もクラウドへ自動引き継ぎされます。',
    explainLines: [
      '今ゲストで作った出席・遅刻・欠席カウントや課題D-Dayは、\n端末内にしっかり保存され、すぐ毎日の授業で使えます。',
      'あとから会員登録を済ませると、\n今作ったデータがそのままクラウドへ自動バックアップされます。',
    ],
  },
  past_exam_ai: {
    speech: '公用DBキャッシュの試験対策はゲストでも無制限・新規AI分析は1日5回まで利用できます（会員登録で1日10回＋全過去問・レビュー解放）。',
    explainLines: [
      '公開シラバス基盤のAI試験対策はゲストのままでも体験可能で、\nキャッシュ済みの講義は回数制限なくすぐ読めます。',
      '会員登録（.ac.jp認証）するとAI利用枠が1日10回に増え、\n在学生の全レビューや授業ごとの過去問・対策情報も閲覧できます。',
    ],
  },
  my_ai_tutor: {
    speech: 'AIチューターもゲストのままお試し可能。自分のAPIキー登録または30秒の会員登録で1日10回まで活用できます。',
    explainLines: [
      'ゲスト状態でもAIチューターを体験でき、\nご自身のAPIキー登録による高精度分析にも対応しています。',
      '.ac.jp認証を完了すると毎日の無料枠が1日10回に増え、\n端末を変えても学習履歴を失わずに続けられます。',
    ],
  },
  messages_meetup_pin: {
    speech: '.ac.jp在学生認証（会員登録）をすると、同じ大学の学生とのDM・グループチャットや待ち合わせ位置共有がフル解放されます。',
    explainLines: [
      'DM・グループチャット・待ち合わせ位置共有は、\n在学生同士の安全を守るため.ac.jp認証（会員登録）後に解放されます。',
      '登録は約30秒で完了し、時間割と出席データは\nそのまま維持された状態でトークが使えるようになります。',
    ],
  },
  home_board_sort: {
    speech: 'ゲストは公開掲示板の一覧と詳細（4件まで）を試せます。.ac.jp在学生認証（会員登録）で投稿・コメント・全件閲覧＆フリマまで利用できます。',
    explainLines: [
      'ゲストでは学内掲示板の一覧と詳細（4件まで）をお試しいただけます。',
      '.ac.jp在学生認証（会員登録）すると、学内掲示板への\n投稿・コメント・全件閲覧や過去問・フリマまで利用できます。',
    ],
  },
  koma_community_entry: {
    speech: 'コマ友タブの雰囲気を確認できます。安全のため、募集閲覧・作成・大学メイト参加は.ac.jp在学生認証（会員登録）後に解放されます。',
    speechAfter: 'コマ友画面が開きました！画面内の「在学生認証して参加する」から登録を済ませると、募集・フィード・大学メイトが利用できます。これでゲスト体験ガイドは完了です。',
    explainLines: [
      'コマ友では安全のため、同じ大学の.ac.jp在学生のみが\n3名以上の募集やキャンパスフィードに参加できます。',
      '「在学生認証して参加する」から登録すると、\n今作った時間割を引き継いだまま全機能が解放されます。',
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
    const isLastGuestStep = idx === GUEST_TUTORIAL_STEP_META.length - 1;
    const filteredSubActions =
      isLastGuestStep && step.id === 'koma_community_entry'
        ? [
            {
              targetId: 'tutorial-komatomo-entry',
              dialogueLines: [
                '最後のステップです！同じ大学の学生が集まる\n「コマ友」タブをのぞいてみましょう。',
                '右下の光っている「コマ友」アイコンをタップしてください。',
              ],
              prompt: '右下の「コマ友」タブアイコンをタップして開きます。',
              tapLabel: '「コマ友」タブをタップ',
            },
          ]
        : step.subActions;
    if (!ov) {
      return {
        ...step,
        title: numberedTitle,
        subActions: filteredSubActions,
      };
    }
    return {
      ...step,
      title: numberedTitle,
      speech: ov.speech,
      subActions: filteredSubActions,
      ...(ov.speechAfter ? { speechAfter: ov.speechAfter } : {}),
      ...(ov.explainLines ? { explainLines: ov.explainLines } : {}),
    };
  });
}

/** Splits a 1-2 line beat and renders each line with staggered left-to-right wipe motion */
function SequentialLineReveal({
  text,
  revealKey,
  className = 'text-[11.5px] font-semibold text-[#111111] leading-[1.58]',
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
    if (manual.length >= 2) return manual.slice(0, 2);
    const flat = manual[0] ?? text.trim();
    if (flat.length <= 28) return [flat];
    // Split naturally into 2 clean lines near midpoint punctuation or halfway
    const mid = Math.floor(flat.length / 2);
    let splitAt = -1;
    for (let offset = 0; offset < 12; offset++) {
      const rightIdx = mid + offset;
      const leftIdx = mid - offset;
      if (rightIdx < flat.length - 4 && /[。、・\s]/.test(flat[rightIdx])) {
        splitAt = rightIdx + 1;
        break;
      }
      if (leftIdx > 6 && /[。、・\s]/.test(flat[leftIdx])) {
        splitAt = leftIdx + 1;
        break;
      }
    }
    if (splitAt === -1) splitAt = mid;
    return [flat.slice(0, splitAt).trim(), flat.slice(splitAt).trim()].filter(Boolean);
  }, [text]);

  return (
    <div key={revealKey} className="space-y-0.5 overflow-hidden">
      {lines.map((line, i) => (
        <span
          key={`${revealKey}:${i}`}
          className={`tutorial-line-wipe ${className}`}
          style={{ animationDelay: `${i * 85}ms` }}
        >
          {line}
        </span>
      ))}
    </div>
  );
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
    (next: () => void, opts?: { lockKey?: string; withMask?: boolean; force?: boolean }) => {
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
      timerRef.current = window.setTimeout(finish, 155);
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
      timerRef.current = window.setTimeout(finishBeat, 115);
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
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const displayName = nickname.trim() || 'ゲスト';
  const stepList = useMemo(() => getInteractiveTutorialSteps(isGuest), [isGuest]);
  const activeStep = stepList[selectedQuest] ?? stepList[0];
  const { exiting, popOut, onAnimationEnd } = useTutorialPopOut();

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-center justify-center p-4" data-tutorial-hud="true">
        <div onClick={() => popOut(onFinish, { lockKey: 'intro:close' })} className={`absolute inset-0 bg-[#111111]/45 ${exiting ? 'tutorial-mask-leave' : 'anim-fade'}`} />
        <div onAnimationEnd={onAnimationEnd} className={`relative w-full max-w-[390px] bg-[var(--kn-surface)] rounded-3xl border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] max-h-[88dvh] overflow-y-auto no-scrollbar ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}>
          <div className="flex items-center justify-between">
            <span className="crayon-yellow-badge font-num text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
              {isGuest ? 'ゲスト体験ガイド' : '操作ガイド'} · 全{stepList.length}ステップ
            </span>
            <button
              type="button"
              onClick={() => popOut(onFinish, { lockKey: 'intro:close' })}
              className="px-3 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap"
            >
              スキップ
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3 text-left p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)]">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-12 h-12" />
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold text-[var(--kn-text-primary)]">
                {isGuest ? 'ゲストさん、ようこそ' : `${displayName}さん、ようこそ`}
              </div>
              <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 leading-snug">
                {isGuest
                  ? `時間割・AI読込・掲示板など${stepList.length}つの基本機能を体験できます（在学生登録で全機能開放）。`
                  : `実際の画面をタップしながら主要${stepList.length}機能を体験できます（終了時に自動リセットされます）。`}
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5 max-h-[176px] overflow-y-auto no-scrollbar pr-0.5">
              {stepList.map((step, i) => {
                const active = selectedQuest === i;
                const done = completedIds.includes(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setSelectedQuest(i)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold text-left truncate flex items-center justify-between gap-1 smooth-tap ${
                      active
                        ? 'crayon-green-badge border-transparent'
                        : done
                          ? 'bg-[var(--kn-surface-subtle)] border-transparent text-[var(--kn-text-primary)]'
                          : 'bg-[var(--kn-surface-subtle)] border-transparent text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    <span className="truncate">{i + 1}. {step.tag}</span>
                    {done && <span className="shrink-0">✓</span>}
                  </button>
                );
              })}
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{activeStep.title}</span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                  {activeStep.chapterTag}
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--kn-text-secondary)] leading-[1.55]">{activeStep.speech}</p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => popOut(onFinish, { lockKey: 'intro:close' })}
              className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] text-[12px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
            >
              あとで見る
            </button>
            <button
              type="button"
              onClick={() => popOut(() => onStartLiveTour(selectedQuest), { lockKey: 'intro:start' })}
              className="flex-1 py-2.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12.5px] font-bold smooth-tap"
            >
              体験スタート ›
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
  onRecoverStepContext?: (stepId: string) => void;
  onSkip: () => void;
}

interface SpotlightBox {
  top: number;
  left: number;
  width: number;
  height: number;
  shellW: number;
  shellH: number;
}

export function TutorialLiveCoachHud({
  steps,
  isGuest = false,
  stepIdx,
  chapterIdx,
  doodleIdx,
  customPhotoUrl,
  finishButtonLabel = 'ガイドを完了して初期化 ✓',
  onPrev,
  onMarkStepCompleted,
  onCompleteStepAndNext,
  onRecoverStepContext,
  onSkip,
}: TutorialLiveCoachHudProps) {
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
  const [shellHeight, setShellHeight] = useState(0);
  const [placementReady, setPlacementReady] = useState(false);
  const [isEmptyTimetableSlot, setIsEmptyTimetableSlot] = useState(false);
  const [phase, setPhase] = useState<'prompt' | 'explain_popup'>('prompt');
  const [popupSubIdx, setPopupSubIdx] = useState(0);
  const [peekScreen, setPeekScreen] = useState(false);
  const { exiting, maskExiting, popOut, cancel: cancelPopOut, onAnimationEnd } = useTutorialPopOut();
  const { beatExiting, triggerBeatPop, cancelBeatPop, onBeatAnimationEnd } = useTutorialBeatPop();
  const previousChapterRef = useRef(chapterIdx);
  const [chapterEffect, setChapterEffect] = useState<{ key: number; direction: 'forward' | 'back' } | null>(null);

  useLayoutEffect(() => {
    const direction = getTutorialChapterDirection(previousChapterRef.current, chapterIdx);
    previousChapterRef.current = chapterIdx;
    if (direction) setChapterEffect((effect) => ({ key: (effect?.key ?? 0) + 1, direction }));
  }, [chapterIdx]);

  const step = effectiveSteps[stepIdx] ?? effectiveSteps[0];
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
      // Only reset HUD step/beat state when the step/sub-action itself changed; never abort in-flight exit on chapter slide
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
    let previousRect: DOMRect | null = null;
    let motionFrames = 0;
    let stableFrames = 0;
    let missingFrames = 0;
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleMeasure);
    resize?.observe(shell);

    const measure = () => {
      frame = 0;
      const origin = shell.getBoundingClientRect();
      const shellW = shell.clientWidth;
      const shellH = shell.clientHeight;
      setShellHeight((prev) => (prev === shellH ? prev : shellH));
      const target = Array.from(shell.querySelectorAll<HTMLElement>(selector)).find((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.left < origin.right && rect.right > origin.left;
      });
      if (!target) {
        if (++missingFrames < 45) {
          scheduleMeasure();
          return;
        }
        setBox(null);
        setPlacementReady(true);
        return;
      }
      missingFrames = 0;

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
        motionFrames = 0;
        stableFrames = 0;
      }

      const rect = target.getBoundingClientRect();
      const clip = scroller?.getBoundingClientRect() ?? origin;
      if (!aligned && scroller && (rect.top < clip.top + 8 || rect.bottom > clip.bottom - 8)) {
        scrollLockedRef.current = false;
        aligned = true;
        smoothScrollUntilMs = performance.now() + 380;
        const targetTop = scroller.scrollTop + rect.top - clip.top - (clip.height - rect.height) / 2;
        scroller.scrollTo({
          top: Math.max(0, targetTop),
          behavior: 'smooth',
        });
        scheduleMeasure();
        return;
      }
      aligned = true;

      // Hold coordinate placement while smooth scroll settles so CSS transitions don't fight per-frame setState
      if (smoothScrollUntilMs > 0) {
        if (performance.now() < smoothScrollUntilMs) {
          const movedDuringScroll =
            previousRect !== null && Math.abs(rect.top - previousRect.top) >= 0.5;
          previousRect = rect;
          if (movedDuringScroll || performance.now() < smoothScrollUntilMs - 140) {
            scheduleMeasure();
            return;
          }
        }
        smoothScrollUntilMs = 0;
        previousRect = null;
        motionFrames = 0;
        stableFrames = 0;
      }

      // Hold placement while an entrance animation (e.g. sheetUp, modalPop, screenSlide) is running on the target or its modal sheet container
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
        stableFrames = 0;
        scheduleMeasure();
        return;
      }

      if (!waitRectStable(rect)) return;

      const left = Math.max(origin.left, clip.left, rect.left - 4);
      const top = Math.max(origin.top, clip.top, rect.top - 4);
      const right = Math.min(origin.right, clip.right, rect.right + 4);
      const bottom = Math.min(origin.bottom, clip.bottom, rect.bottom + 4);
      if (right <= left || bottom <= top) {
        setBox(null);
        setPlacementReady(true);
        return;
      }
      setIsEmptyTimetableSlot(target.dataset.tutorialEmptySlot === 'true');
      const next = {
        left: Math.round(left - origin.left - shell.clientLeft),
        top: Math.round(top - origin.top - shell.clientTop),
        width: Math.round(right - left),
        height: Math.round(bottom - top),
        shellW,
        shellH,
      };
      setBox((previous) => previous && previous.left === next.left && previous.top === next.top &&
        previous.width === next.width && previous.height === next.height &&
        previous.shellW === next.shellW && previous.shellH === next.shellH ? previous : next);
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
      if (delta < 0.8) {
        stableFrames += 1;
        motionFrames = 0;
        if (stableFrames >= 2) return true;
      } else {
        stableFrames = 0;
        if (++motionFrames >= 28) {
          motionFrames = 0;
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
    shell.addEventListener('scroll', updateOnScrollerMove, true);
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
  }, [stepIdx, displayedSubIdx, chapterIdx, activeTargetId, cancelPopOut, cancelBeatPop]);

  // Strict Tutorial Input & Scroll Isolation Lock:
  // Blocks all wrong-button clicks & wheel/touch scrolling outside HUD + target while preserving touch tap jitter on the allowed target.
  useEffect(() => {
    const canTapTarget = phase === 'prompt' && !hasMoreDialogueBeats;
    const isInsideHudOrAllowedTarget = (node: EventTarget | null) => {
      const el = node as HTMLElement | null;
      if (!el || typeof el.closest !== 'function') return false;
      if (el.closest('[data-tutorial-hud="true"]')) return true;
      if (el.closest('[aria-labelledby="guest-entry-popup-title"]')) return true;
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
    document.addEventListener('touchstart', onBlockPointerOrClick, true);
    document.addEventListener('click', onBlockPointerOrClick, true);
    document.addEventListener('wheel', onBlockWheelOrTouchMove, { capture: true, passive: false });
    document.addEventListener('touchmove', onBlockWheelOrTouchMove, { capture: true, passive: false });
    document.addEventListener('scroll', onLockScrollPosition, true);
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
    const finish = () => {
      tappedGuardRef.current = true;
      onMarkRef.current(step.id);
      if (step.mode === 'chain') onNextRef.current();
      else setPhase('explain_popup');
    };
    const advanceStepAction = () => {
      if (displayedSubIdx + 1 < step.subActions.length) {
        setPosition({ stepIdx, subIdx: displayedSubIdx + 1 });
      } else {
        finish();
      }
    };
    const onSampleReadDone = () => {
      if (activeTargetId === 'tutorial-import-sample-read' && !tappedGuardRef.current) {
        tappedGuardRef.current = true;
        advanceStepAction();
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
      advanceFrame = window.requestAnimationFrame(() => {
        advanceFrame = null;
        popOut(advanceStepAction, { lockKey: `target:${step.id}:${displayedSubIdx}`, force: true });
      });
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('komanavi-tutorial-sample-read-done', onSampleReadDone);
    window.addEventListener('komanavi-tutorial-sample-applied', onSampleApplied);
    return () => {
      if (advanceFrame !== null) window.cancelAnimationFrame(advanceFrame);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('komanavi-tutorial-sample-read-done', onSampleReadDone);
      window.removeEventListener('komanavi-tutorial-sample-applied', onSampleApplied);
    };
  }, [activeTargetId, displayedSubIdx, hasMoreDialogueBeats, phase, popOut, sampleDialogStep, step, stepIdx]);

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


  return (
    <ModalPortal>
      <div
        id="komanavi-tutorial-layer"
        className="absolute inset-0 z-[75] overflow-hidden pointer-events-none sm:rounded-[40px]"
        style={{ contain: 'layout style paint' }}
      >
        {chapterEffect && (
          <div key={chapterEffect.key} aria-hidden="true" data-direction={chapterEffect.direction}
            className="absolute inset-0 pointer-events-none tutorial-chapter-transition" />
        )}
        {/* Synchronized Target Highlight (Mounted at final coordinates without sliding across screen) */}
        {phase === 'prompt' && box && !sampleDialogStep && readyForTargetTap && (
          <div
            key={`spot:${step.id}:${displayedSubIdx}:${activeTargetId}`}
            className="absolute top-0 left-0 pointer-events-none rounded-2xl tutorial-ring-static tutorial-fade-layer anim-fade"
            style={{
              transform: `translate3d(${box.left}px, ${box.top}px, 0)`,
              width: `${box.width}px`,
              height: `${box.height}px`,
              willChange: 'transform, opacity',
              backfaceVisibility: 'hidden',
            }}
          >

            {[
              ['-top-2 -right-2', '#10B981'],
              ['-bottom-2 -left-2', '#FBBF24'],
              ['-top-2 -left-2', '#34D399'],
              ['-bottom-2 -right-2', '#34D399'],
              ['-top-2 left-1/4', '#FBBF24'],
              ['-bottom-2 right-1/4', '#38BDF8'],
            ].map(([position, color], index) => (
              <svg
                key={position}
                className={`absolute ${position} tutorial-sparkle-twinkle`}
                style={{ color, animationDelay: `${80 + index * 65}ms, ${80 + index * 65}ms` }}
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z" />
              </svg>
            ))}
            <span
              className="absolute top-[calc(50%-3px)] -right-2 w-1.5 h-1.5 rounded-full bg-[#10B981] tutorial-orbit-dot"
              style={{ animationDelay: '100ms, 100ms' }}
            />
            <span
              className="absolute -bottom-1.5 right-3 w-1.5 h-1.5 rounded-full bg-[#38BDF8] tutorial-orbit-dot"
              style={{ animationDelay: '180ms, 180ms' }}
            />
            <span
              className="absolute -top-1 right-4 w-1.5 h-1.5 rounded-full bg-[#34D399] tutorial-orbit-dot"
              style={{ animationDelay: '260ms, 260ms' }}
            />
          </div>
        )}

        {phase === 'prompt' && !sampleDialogStep && placementReady && (
          <div
            key={`hud:${step.id}:${displayedSubIdx}`}
            data-tutorial-hud="true"
            style={(() => {
              const shellH = box?.shellH || shellHeight || 420;
              const hudH = 148;
              const preferredBottom = Math.round(shellH * 0.56);
              let computedBottom = preferredBottom;
              if (box) {
                const fullTop = box.top;
                const fullBottom = box.top + box.height;
                const fullBottomFromFloor = shellH - fullBottom;
                const fullTopFromFloor = shellH - fullTop;

                const hudIntersects = (candidateBottomPx: number) =>
                  fullBottomFromFloor < candidateBottomPx + hudH + 14 &&
                  fullTopFromFloor > candidateBottomPx - 14;

                if (hudIntersects(preferredBottom)) {
                  const lowerThumb = Math.max(88, Math.round(shellH * 0.14));
                  if (!hudIntersects(lowerThumb)) {
                    computedBottom = lowerThumb;
                  } else {
                    const aboveBox = Math.min(shellH - hudH - 18, fullTopFromFloor + 16);
                    const belowBox = Math.max(84, fullBottomFromFloor - hudH - 16);
                    computedBottom = !hudIntersects(belowBox) ? belowBox : aboveBox;
                  }
                }
              }
              const clampedBottom = Math.max(84, Math.min(shellH - hudH - 16, computedBottom));
              return {
                position: 'absolute' as const,
                left: '12px',
                right: '12px',
                bottom: '0px',
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none' as const,
                transform: `translate3d(0, ${-clampedBottom}px, 0)`,
                transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: 'transform',
                backfaceVisibility: 'hidden' as const,
              };
            })()}
          >
            <div onAnimationEnd={onAnimationEnd} className={`pointer-events-auto w-full max-w-[366px] rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sheet)] px-3.5 py-3 space-y-2 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-card-spring-up'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="crayon-yellow-badge font-num text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0">
                    STEP {stepIdx + 1}/{effectiveSteps.length}
                  </span>
                  <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">
                    操作 {displayedSubIdx + 1}/{step.subActions.length}
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--kn-text-muted)] truncate">
                    {step.tag}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => popOut(onSkip, { lockKey: 'hud:skip', force: true })}
                  className="px-2.5 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0 smooth-tap"
                >
                  終了
                </button>
              </div>

              <div className="min-h-[38px] flex items-center justify-between gap-2.5">
                <div className="flex-1 min-w-0 overflow-hidden">
                  <p
                    key={`beat:${step.id}:${displayedSubIdx}:${dialogueBeatIdx}`}
                    onAnimationEnd={onBeatAnimationEnd}
                    className={`whitespace-pre-line text-[12px] font-semibold leading-snug text-[var(--kn-text-primary)] ${beatExiting ? 'tutorial-beat-pop-out' : dialogueBeatIdx > 0 ? 'tutorial-beat-pop-in' : ''}`}
                  >
                    {
                      !box && step.needsRecovery && displayedSubIdx === 0 && !hasMoreDialogueBeats
                        ? '対象画面を表示するには、下の「対象画面を開く」をタップしてください。'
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
                        ? 'bg-[#10B981]'
                        : idx === stepIdx
                          ? 'bg-[var(--kn-brand)]'
                          : 'bg-[var(--kn-border-subtle)]'
                    }`}
                  />
                ))}
              </div>
              {stepIdx > 0 && (
                <button type="button" onClick={() => popOut(onPrev, { lockKey: 'hud:prev', force: true })} className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                  ‹ 前のステップ
                </button>
              )}
            </div>
          </div>
        )}

        {/* Recovery pill ONLY if required screen is unexpectedly missing */}
        {phase === 'prompt' && !sampleDialogStep && placementReady && !box && readyForTargetTap && step.needsRecovery && displayedSubIdx === 0 && onRecoverStepContext && (
          <div
            data-tutorial-hud="true"
            className="absolute bottom-[max(84px,calc(74px+env(safe-area-inset-bottom,0px)))] inset-x-0 flex justify-center px-4 pointer-events-none tutorial-card-spring-up"
          >
            <button
              type="button"
              onClick={() => onRecoverStepContext(step.id)}
              className="pointer-events-auto px-4 py-2 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold shadow-lg smooth-tap"
            >
              対象画面を開く ›
            </button>
          </div>
        )}

        {phase === 'explain_popup' && !peekScreen && (
          <div
            data-tutorial-hud="true"
            className={`absolute inset-0 bg-[#111111]/35 flex items-center justify-center p-4 pt-[max(1rem,var(--sat))] pb-[max(1rem,var(--sab))] pointer-events-auto ${maskExiting ? 'tutorial-mask-leave' : 'tutorial-mask-reveal'}`}
          >
            <div
              key={`popup:${step.id}`}
              onAnimationEnd={onAnimationEnd}
              className={`w-full max-w-[358px] rounded-[28px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sheet)] p-5 space-y-3.5 ${exiting ? 'tutorial-card-pop-out' : 'tutorial-popup-spring'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                    {activeSubPopup ? activeSubPopup.badge : '✓ 操作完了'}
                  </span>
                  <span className="crayon-yellow-badge font-num text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                    STEP {stepIdx + 1} / {effectiveSteps.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => popOut(onSkip, { lockKey: 'popup:skip', force: true })}
                  className="px-2.5 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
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
                    <div className="text-[11px] font-semibold text-[var(--kn-text-muted)]">{mascot.name} · 機能ガイド</div>
                    <h3 className="text-[14px] font-bold text-[var(--kn-text-primary)] leading-snug">
                      {activeSubPopup ? activeSubPopup.heading : step.title}
                    </h3>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] min-h-[60px] flex flex-col justify-center">
                  {activeSubPopup ? (
                    <SequentialLineReveal
                      revealKey={`subpop:${step.id}:${popupSubIdx}`}
                      text={activeSubPopup.detail}
                      className="text-[12px] text-[var(--kn-text-primary)] leading-[1.65]"
                    />
                  ) : (
                    <SequentialLineReveal
                      revealKey={`exp:${step.id}:${explainBeatIdx}`}
                      text={activeExplainBeat}
                      className="text-[12px] text-[var(--kn-text-primary)] leading-[1.65]"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => popOut(() => setPeekScreen(true), { lockKey: 'popup:peek', force: true })}
                  className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] text-[11.5px] font-semibold text-[var(--kn-text-primary)] shrink-0 smooth-tap"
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
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold smooth-tap tutorial-next-bounce"
                  >
                    次の説明 › ({explainBeatIdx + 1}/{explainBeats.length})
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
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold smooth-tap tutorial-next-bounce"
                  >
                    補足を確認 ({popupSubIdx + 1}/{totalPopupStages}) ›
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => popOut(onCompleteStepAndNext, { lockKey: `popup:next:${step.id}`, force: true })}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold smooth-tap tutorial-next-bounce"
                  >
                    {isLast ? finishButtonLabel : '次のステップへ進む ›'}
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
            <div className="w-full max-w-[390px] pointer-events-auto p-2.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shadow-[var(--kn-shadow-sheet)] flex items-center justify-between gap-2 tutorial-card-spring-up">
              <button
                type="button"
                onClick={() => {
                  cancelPopOut();
                  cancelBeatPop();
                  setPeekScreen(false);
                }}
                className="px-3 py-1.5 rounded-xl bg-[#27272A] text-[11px] font-bold text-[#FFFFFF] shrink-0 smooth-tap"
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
                className="flex-1 py-1.5 px-3 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold smooth-tap tutorial-next-bounce"
              >
                {hasMoreExplainBeats || hasMorePopups ? '次の説明 ›' : isLast ? 'ガイド完了 ✓' : '次へ進む ›'}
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
      <div className="w-full max-w-[370px] pointer-events-auto px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5 anim-up">
        <div className="flex items-center gap-2.5 min-w-0">
          <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">全{totalSteps}ステップ完了（お試し変更は初期化済）</div>
            <div className="text-[11px] text-[var(--kn-text-muted)] truncate">マイページからいつでも再確認できます</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[11px] shrink-0 smooth-tap"
          aria-label="閉じる"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
