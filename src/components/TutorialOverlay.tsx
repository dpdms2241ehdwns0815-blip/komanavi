'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { EASE_GRACEFUL_IN, EASE_GRACEFUL_OUT } from '@/lib/motionTokens';
import {
  TUTORIAL_PHASE_TIMINGS_MS,
  advanceToFadeInPhase,
  advanceToRepositionPhase,
  beginTutorialTransition,
  createInitialTutorialTransitionState,
  settleTutorialTransition,
  type TutorialTransitionState,
} from '@/lib/tutorialTransitionMachine';

export interface TutorialSubAction {
  targetId: string;
  /** Multi-beat dialogue shown 1-2 lines at a time with left-to-right wipe before tapping target */
  dialogueLines?: string[];
  prompt: string;
  tapLabel: string;
  settleMs?: number;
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
    speechAfter: '講義詳細が開きました。評価比率・出席規定・在学生レビューAI要約を確認したうえで、そのままプランへ追加できます。',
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
        settleMs: 280,
      },
      {
        targetId: 'tutorial-course-card',
        dialogueLines: [
          '科目名や教授名・特徴タグで絞り込むと\n評価の高い順に講義カードが並びます。',
          '一番上の講義カードをタップして、\n詳細なシラバス・レビュー要約を開きましょう。',
        ],
        prompt: '② 一覧の講義カードをタップして、評価比率・レビュー要約を開きます。',
        tapLabel: '講義カードをタップ',
        settleMs: 300,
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
        dialogueLines: [
          '講義を1つずつ追加するだけでなく、\nポータル画面の画像やPDFから一括取込もできます。',
          '右上の「管理・取込 ▾」をタップして\n時間割管理メニューを開いてみましょう。',
        ],
        prompt: '① 右上の「管理・取込 ▾」をタップして管理メニューを開きます。',
        tapLabel: '「管理・取込 ▾」をタップ',
        settleMs: 260,
      },
      {
        targetId: 'tutorial-tools-import-btn',
        dialogueLines: [
          'メニューの「時間割AI自動取込 (写真・PDF)」から\n履修表の自動解析を実行できます。',
        ],
        prompt: '②「時間割AI自動取込 (写真・PDF)」をタップします。',
        tapLabel: '「時間割AI自動取込」をタップ',
        settleMs: 320,
      },
      {
        targetId: 'tutorial-import-sample-btn',
        dialogueLines: [
          'チュートリアル用の仮想時間割を用意しました。\nこちらを使って実際の認識精度を試してみましょう。',
          '光っている「仮想の時間割を用意しました」を\nタップして自動解析を実行します。',
        ],
        prompt: '③「仮想の時間割」をタップして自動認識を実行します。',
        tapLabel: '仮想時間割で試す',
        settleMs: 560,
      },
      {
        targetId: 'tutorial-import-apply-btn',
        dialogueLines: [
          '仮想時間割から5つの講義が自動抽出されました！\n下の登録ボタンをタップして時間割へ反映しましょう。',
        ],
        prompt: '④ 抽出された科目を確認し、登録ボタンをタップします。',
        tapLabel: '時間割へ登録する',
        settleMs: 300,
      },
    ],
    sequentialPopups: [
      {
        badge: '補足機能',
        heading: 'カレンダー出力(.ics) と 学期アーカイブ',
        detail: '同じ「管理・取込 ▾」メニューから、端末カレンダー連携用の .ics ファイル出力と、学期ごとの時間割・GPA履歴保存も行えます。',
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
    speech: '時間割の講義コマをタップして詳細シートを開きます。ここから欠席管理・過去問傾向・AIチューター・教授評価を確認できます。',
    mode: 'chain',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '各科目の出席管理・試験対策・講義ノート・教授評価をまとめた詳細シートです。',
    subActions: [
      {
        targetId: 'tutorial-timetable-course',
        dialogueLines: [
          '登録された講義コマをタップすると、\n出席回数や試験対策がまとまった詳細が開きます。',
          '時間割グリッド上の光っている講義コマを\nそのままタップしてみましょう。',
        ],
        prompt: '時間割上の講義コマをタップして詳細シートを開きます。',
        tapLabel: '講義コマをタップ',
        settleMs: 360,
      },
    ],
  },
  {
    id: 'timetable_attendance',
    chapterIdx: 1,
    chapterTag: '欠席管理',
    targetId: 'tutorial-attendance-plus',
    tag: '欠席カウンター',
    title: '④ 欠席カウンターの操作（終了時リセット）',
    speech: '欠席カウンターの「＋」をタップして動作を確認してみましょう。チュートリアル中に変更した数値は終了時に自動で元に戻ります。',
    speechAfter: '欠席回数が更新されました。シラバスの出席基準に応じて残り許容回数を表示し、上限が近づくと警告します。',
    explainLines: [
      'シラバスの出席規定に合わせて上限回数を自動設定し、\nあと何回休めるかを一目で把握できます。',
      'お試しで増やした欠席回数は、ガイド終了時に\n元のきれいな状態へ自動リセットされます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '講義ごとの欠席上限に合わせて残り許容回数を可視化します（ガイド終了時に自動初期化）。',
    subActions: [
      {
        targetId: 'tutorial-attendance-plus',
        dialogueLines: [
          'シラバスごとに許容される欠席回数が異なります。\nKomaNaviではコマ単位で欠席数を管理できます。',
          '欠席カウンター右側の「＋」ボタンをタップして\nカウントの動きを試してみましょう。',
        ],
        prompt: '欠席カウンターの「＋」をタップしてカウント変化を確認します。',
        tapLabel: '欠席の「＋」をタップ',
        settleMs: 240,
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
        settleMs: 260,
      },
    ],
  },
  {
    id: 'my_ai_tutor',
    chapterIdx: 1,
    chapterTag: 'AIチューター',
    targetId: 'tutorial-ai-tutor-sample',
    tag: 'マイAIチューター',
    title: '⑥ マイAIチューター',
    speech: '質問テンプレートをタップして質問欄に入力し、「質問する」から講義シラバス・評価基準に合わせた対策回答を体験してみましょう。',
    speechAfter: '講義シラバスと過去問傾向を踏まえた対策回答が生成されました。通常利用時はご自身のGemini/ChatGPT APIキーを連携して自在に質問できます。',
    explainLines: [
      'マイAIチューターはこの講義の評価比率や過去問傾向を\n踏まえた上で、あなた専用の学習アドバイスを返します。',
      '普段の学習時はマイページでご自身のAPIキーを連携すると、\n回数や内容に合わせていつでも質問できます。',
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
        settleMs: 220,
      },
      {
        targetId: 'tutorial-ai-tutor-run',
        dialogueLines: [
          '質問文が入力できました！\n「質問する」をタップして対策回答を生成します。',
        ],
        prompt: '②「質問する」をタップしてAI対策回答の生成を体験します。',
        tapLabel: '「質問する」をタップ',
        settleMs: 360,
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
        settleMs: 420,
      },
      {
        targetId: 'tutorial-prof-style-tag',
        dialogueLines: [
          '5軸レーダーチャートの下では、学生が推薦する\n「指導スタイルタグ」を確認・投票できます。',
          '1つ目のスタイルタグをタップしてみましょう\n（ガイド終了時に投票状態も元に戻ります）。',
        ],
        prompt: '② 指導スタイルタグをタップして推薦の反映を確認します。',
        tapLabel: 'スタイルタグをタップ',
        settleMs: 260,
      },
    ],
  },
  {
    id: 'messages_meetup_pin',
    chapterIdx: 2,
    chapterTag: '待ち合わせ',
    targetId: 'tutorial-meetup-pin-btn',
    tag: '待ち合わせピン',
    title: '⑧ メッセージ内の1km待ち合わせマップ',
    speech: 'メッセージ入力欄のピンアイコンからキャンパス半径1kmマップを開き、待ち合わせ場所を送信してみましょう。',
    speechAfter: '待ち合わせ場所カードを送信しました。受け取った相手は自由縮尺のマップ表示と標準地図アプリ連携をワンタップで利用できます。',
    explainLines: [
      '広いキャンパス内でも「中央図書館前」や「生協カフェ横」など\nピン位置つきカードで迷わず合流できます。',
      'マップ上の確認画面からはピンズームだけでなく\n「地図アプリで開く」ボタンで経路案内にも繋げられます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: 'トーク画面から学内スポットまたは半径1kmマップ上のピン座標を共有できます。',
    subActions: [
      {
        targetId: 'tutorial-meetup-pin-btn',
        dialogueLines: [
          '続いてメッセージ画面での機能を見ていきます。\n友だちと空きコマに合流したい時に便利です。',
          '入力欄左側の「ピンアイコン」をタップして\n待ち合わせ引き出しを開いてみましょう。',
        ],
        prompt: '① メッセージ入力欄左側のピンアイコンをタップします。',
        tapLabel: 'ピンアイコンをタップ',
        settleMs: 280,
      },
      {
        targetId: 'tutorial-meetup-open-map',
        dialogueLines: [
          '定番スポットに加えて、地図上に自由なピンを打って\n正確な集合場所を送ることもできます。',
          '「地図」ボタンをタップして半径1kmの\nコマナビマップを開いてみましょう。',
        ],
        prompt: '②「地図」をタップして半径1kmの待ち合わせマップを開きます。',
        tapLabel: '「地図」をタップ',
        settleMs: 440,
      },
      {
        targetId: 'tutorial-meetup-send-btn',
        dialogueLines: [
          'スポット検索やピン微調整ができたら\n下の送信ボタンからトークへカード共有します。',
          '「この待ち合わせ場所を送信する」をタップして\n共有の動きを試してみましょう。',
        ],
        prompt: '③「この待ち合わせ場所を送信する」をタップして共有します。',
        tapLabel: '待ち合わせ場所を送信',
        settleMs: 300,
      },
    ],
  },
  {
    id: 'home_board_sort',
    chapterIdx: 0,
    chapterTag: '学内掲示板',
    targetId: 'tutorial-board-sort',
    tag: '掲示板・並び替え',
    title: '⑨ 学内掲示板・履修情報と並び替え',
    speech: '大学限定の「ホーム掲示板」では、履修・過去問の相談や教科書の譲渡・フリマ投稿を新着順・人気順で素早く探せます。',
    speechAfter: '人気順に切り替わりました。注目投稿や教科書の譲渡募集もこの画面から検索・コメントできます。',
    explainLines: [
      '「履修・過去問」「フリマ・譲ります」「ゼミ・就活」など\nテーマ別のスレッドに学内の情報が集まります。',
      '新着順と人気順をワンタップで切り替えながら、\n役立つノートや先輩のアドバイスをチェックできます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '同じ大学の学生同士で履修相談・過去問ヒント・教科書譲渡を共有する掲示板ルームです。',
    subActions: [
      {
        targetId: 'tutorial-board-sort',
        dialogueLines: [
          'ホームタブでは大学ごとの掲示板ルームが利用でき、\n過去問相談や教科書フリマのやり取りが活発です。',
          '今は「履修・過去問」ルームを開いています。\n右上の「人気」タブをタップして注目順に並べ替えてみましょう。',
        ],
        prompt: '「人気」ボタンをタップして人気順に並べ替えます。',
        tapLabel: '「人気」をタップ',
        settleMs: 260,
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
    speech: '最後は右下の「コマ友」タブです。初期登録を完了すると、オープンチャットやフィード検索の実演ガイドが自動で始まります。',
    speechAfter: 'コマ友画面が開きました！初期プロフィール登録を完了すると、募集チャット作成・キャンパスフィード＆ユーザー検索・プロフィール機能の実演ツアーが自動で始まります。これで全10ステップ完了です。',
    explainLines: [
      'コマ友は同じ大学の学生限定の安心コミュニティです。\n3名以上の勉強会募集やキャンパスフィードを楽しめます。',
      '初期登録を終えるとすぐ実演ツアーが始まります。\n以上で全10ステップの体験ガイドは完了です！',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '3名以上の勉強・カフェ募集オープンチャット、ユーザー検索対応キャンパスフィード、空きコマ友だち連携を提供する学内限定コミュニティです。',
    subActions: [
      {
        targetId: 'tutorial-komatomo-entry',
        dialogueLines: [
          'いよいよ最後のステップです！同じ大学の人と\n空きコマでつながる「コマ友」タブをチェックします。',
          '画面右下の光っている「コマ友」タブアイコンを\nタップしてコミュニティを開きましょう。',
        ],
        prompt: '右下の「コマ友」タブアイコンをタップして開きます。',
        tapLabel: '「コマ友」タブをタップ',
        settleMs: 280,
      },
    ],
  },
];

export const KOMA_POST_ONBOARDING_STEPS: TutorialStepDef[] = [
  {
    id: 'koma_tour_groups',
    chapterIdx: 4,
    chapterTag: '募集・チャット',
    targetId: 'tutorial-koma-tab-groups',
    tag: '男女混合3名以上・安全ルール',
    title: '① 募集・オープンチャット（男女混合は3名以上限定）',
    speech: '初期登録お疲れさまでした！コマ友の「募集・オープンチャット」は、安全のため男女混合グループを3名以上限定（男女2名のみの募集不可）で運営しています。',
    speechAfter: '募集一覧では、自分の空きコマに一致するグループが優先表示されます。男女混合3名以上の安心ルールのもと、気になる募集カードをタップして参加できます。',
    explainLines: [
      '安全のため「男女混合は3名以上限定（男女2名募集は不可）」という\n健全コミュニティルールで運営されています。',
      '自分の空きコマと重なるグループが上位に自動表示され、\nアクティブ度（1〜100）も参考に安心して参加できます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '男女混合は3名以上限定（男女2名募集不可）の安心設計。空きコマ一致・タグ一致順に表示されます。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-groups',
        dialogueLines: [
          'コマ友の初期登録お疲れさまでした！安全のため\n男女混合グループは「3名以上限定」で運営しています。',
          '「募集・オープンチャット」タブをタップして\n空きコマに合う学内グループを見てみましょう。',
        ],
        prompt: '①「募集・オープンチャット」タブをタップします。',
        tapLabel: '募集タブをタップ',
        settleMs: 240,
      },
    ],
  },
  {
    id: 'koma_tour_create',
    chapterIdx: 4,
    chapterTag: '募集を作成',
    targetId: 'tutorial-koma-create-group',
    tag: '新規グループ募集',
    title: '② 自分で勉強会やカフェ会を募集する',
    speech: '「＋ 募集を作成」から図書館勉強会・昼休みカフェ・テスト対策などのオープンチャットをいつでも立ち上げられます。人数上限「無制限」も選べます。',
    speechAfter: '募集フォームを開きました！タイトル・集合場所・カテゴリを選ぶだけですぐ学内に公開できます（24h自動アーカイブ設定も可）。',
    explainLines: [
      '「今から図書館でテスト勉強しよう」など\nテーマと集合場所を選ぶだけですぐ募集できます。',
      '定員は3名以上の任意の人数または「無制限」から選べ、\n24時間後自動アーカイブ設定にも対応しています。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '自分の空きコマに合わせて3名以上または無制限の学内募集を簡単に作成できます。',
    subActions: [
      {
        targetId: 'tutorial-koma-create-group',
        dialogueLines: [
          '空きコマや放課後に自分から勉強会や\nカフェ会のグループを作ることもできます。',
          '「＋ 募集を作成」をタップして\n作成フォームを開いてみましょう。',
        ],
        prompt: '「＋ 募集を作成」をタップして作成画面を開きます。',
        tapLabel: '「＋ 募集を作成」をタップ',
        settleMs: 280,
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
    speech: '続いて「キャンパスフィード」タブへ移動します。日常写真やノート投稿の閲覧だけでなく、検索欄からニックネーム・学部・タグで同級生を直接探せます。',
    speechAfter: 'フィードの検索欄に名前やキーワードを入れると該当ユーザーカードと投稿が即座に表示され、目的タグ付きトークリクエストも送れます。',
    explainLines: [
      '日常スナップや学食レビューだけでなく、\n検索窓から同じ興味タグを持つ学内メンバーも探せます。',
      'コメントは専用シートで会話でき、気になれば\n承認制メッセージリクエストで安全につながれます。',
    ],
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '日常写真・授業ノート共有と、投稿・ユーザー横断検索を備えています。',
    subActions: [
      {
        targetId: 'tutorial-koma-tab-feed',
        dialogueLines: [
          '次はキャンパス内の日常スナップやノートが並ぶ\n「キャンパスフィード」を見てみましょう。',
          '「キャンパスフィード」タブをタップして\nフィードと横断検索バーを表示します。',
        ],
        prompt: '「キャンパスフィード」タブをタップします。',
        tapLabel: 'フィードタブをタップ',
        settleMs: 280,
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
    speechAfter: '準備完了です！右上の通知やチャット導線からいつでも仲間とつながれます。安全で楽しいキャンパスライフをお楽しみください！',
    explainLines: [
      'マイプロフィールでは今日のひとこと写真や\n自分の投稿グリッド・自己紹介をいつでも編集できます。',
      '右上の通知やチャットからいつでも交流をスタートできます。\n楽しい大学生活をお楽しみください！',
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
        settleMs: 280,
      },
    ],
  },
];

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
          style={{ animationDelay: `${i * 260}ms` }}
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
  onStartLiveTour: (startStepIdx?: number) => void;
  onFinish: () => void;
}

export function TutorialOverlay({
  nickname,
  doodleIdx,
  customPhotoUrl,
  completedIds = [],
  onStartLiveTour,
  onFinish,
}: TutorialOverlayProps) {
  const [selectedQuest, setSelectedQuest] = useState(0);
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const displayName = nickname.trim() || 'ゲスト';
  const activeStep = INTERACTIVE_TUTORIAL_STEPS[selectedQuest] ?? INTERACTIVE_TUTORIAL_STEPS[0];

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-center justify-center p-4" data-tutorial-hud="true">
        <div onClick={onFinish} className="absolute inset-0 bg-[#111111]/50 anim-fade" />
        <div className="relative w-full max-w-[390px] bg-[#FFFFFF] rounded-3xl border-[1.5px] border-[#111111] p-5 shadow-2xl anim-pop max-h-[88dvh] overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between">
            <span className="font-num text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
              操作ガイド · 全{INTERACTIVE_TUTORIAL_STEPS.length}ステップ
            </span>
            <button
              type="button"
              onClick={onFinish}
              className="px-3 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-semibold text-[#71717A] hover:text-[#111111] smooth-tap"
            >
              スキップ
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3 text-left p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-12 h-12" />
            <div className="min-w-0">
              <div className="text-[13.5px] font-bold text-[#111111]">{displayName}さん、ようこそ</div>
              <p className="text-[11px] text-[#71717A] mt-0.5 leading-snug">
                実際の画面をタップしながら主要{INTERACTIVE_TUTORIAL_STEPS.length}機能を体験できます（操作内容は終了時に自動リセットされます）。
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5 max-h-[168px] overflow-y-auto no-scrollbar pr-0.5">
              {INTERACTIVE_TUTORIAL_STEPS.map((step, i) => {
                const active = selectedQuest === i;
                const done = completedIds.includes(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setSelectedQuest(i)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[10px] font-bold text-left truncate flex items-center justify-between gap-1 smooth-tap ${
                      active
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : done
                          ? 'bg-[#F4F4F5] border-[#111111]/40 text-[#111111]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    <span className="truncate">{i + 1}. {step.tag}</span>
                    {done && <span className="shrink-0">✓</span>}
                  </button>
                );
              })}
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-[#111111] truncate">{activeStep.title}</span>
                <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A] shrink-0">
                  {activeStep.chapterTag}
                </span>
              </div>
              <p className="text-[11px] text-[#111111]/85 leading-[1.55]">{activeStep.speech}</p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={onFinish}
              className="px-3.5 py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-bold text-[#71717A] smooth-tap"
            >
              あとで見る
            </button>
            <button
              type="button"
              onClick={() => onStartLiveTour(selectedQuest)}
              className="flex-1 py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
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
  stepIdx: number;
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
  steps = INTERACTIVE_TUTORIAL_STEPS,
  stepIdx,
  doodleIdx,
  customPhotoUrl,
  finishButtonLabel = 'ガイドを完了して初期化 ✓',
  onMarkStepCompleted,
  onCompleteStepAndNext,
  onRecoverStepContext,
  onSkip,
}: TutorialLiveCoachHudProps) {
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];

  const [subActionIdx, setSubActionIdx] = useState(0);
  const [transState, setTransState] = useState<TutorialTransitionState>(() =>
    createInitialTutorialTransitionState(stepIdx, 0)
  );
  const [dialogueBeatIdx, setDialogueBeatIdx] = useState(0);
  const [explainBeatIdx, setExplainBeatIdx] = useState(0);
  const [box, setBox] = useState<SpotlightBox | null>(null);
  const [isEmptyTimetableSlot, setIsEmptyTimetableSlot] = useState(false);
  const [phase, setPhase] = useState<'prompt' | 'observing' | 'explain_popup'>('prompt');
  const [popupSubIdx, setPopupSubIdx] = useState(0);
  const [peekScreen, setPeekScreen] = useState(false);
  const [sparkleConfirm, setSparkleConfirm] = useState<{ id: number; x: number; y: number } | null>(null);

  const step = steps[transState.displayedStepIdx] ?? steps[0];
  const isLast = transState.displayedStepIdx >= steps.length - 1;
  const displayedSubIdx = transState.displayedSubActionIdx;
  const currentSubAction = step.subActions[displayedSubIdx] ?? step.subActions[0];
  const activeTargetId = currentSubAction?.targetId ?? step.targetId;

  const boxRef = useRef<SpotlightBox | null>(null);
  boxRef.current = box;
  const tappedGuardRef = useRef(false);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTargetStepRef = useRef(stepIdx);
  const prevDisplayedChapterRef = useRef<number>((steps[stepIdx] ?? steps[0]).chapterIdx);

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
  const canInteractPhase = transState.phase === 'fadeIn' || transState.phase === 'idle';
  const readyForTargetTap = phase === 'prompt' && !hasMoreDialogueBeats && canInteractPhase;

  useEffect(() => {
    if (prevTargetStepRef.current !== stepIdx) {
      prevTargetStepRef.current = stepIdx;
      setSubActionIdx(0);
    }
  }, [stepIdx]);

  // Synchronized 3-Phase Tutorial Transition State Machine:
  // Phase 1 Fade-Out (240ms, outgoing step frozen) -> Phase 2 Silent Reposition + Single Measurement (0ms at opacity 0) -> Phase 3 Fade-In (360ms, popup +45ms stagger)
  useEffect(() => {
    let disposed = false;
    let fadeOutTimer: ReturnType<typeof setTimeout> | null = null;
    let scrollWaitTimer: ReturnType<typeof setTimeout> | null = null;
    let settleRetryTimer: ReturnType<typeof setTimeout> | null = null;
    let stabilityRaf = 0;
    let fadeInRaf = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    let layoutObserver: ResizeObserver | null = null;
    let epoch = 0;

    setTransState((prev) => {
      const next = beginTutorialTransition(prev, stepIdx, subActionIdx);
      epoch = next.transitionEpoch;
      return next;
    });

    tappedGuardRef.current = true;
    scrollLockedRef.current = false;
    lockedScrollerRef.current = null;

    const targetStep = steps[stepIdx] ?? steps[0];
    const targetSubAction = targetStep.subActions[subActionIdx] ?? targetStep.subActions[0];
    const targetDomId = targetSubAction?.targetId ?? targetStep.targetId;
    const chapterChanged = prevDisplayedChapterRef.current !== targetStep.chapterIdx;
    prevDisplayedChapterRef.current = targetStep.chapterIdx;

    const resolveTargetAndShell = () => {
      const shellEl = document.getElementById('komanavi-modal-root')?.parentElement ?? null;
      const sRect = shellEl?.getBoundingClientRect();
      const sTop = sRect ? sRect.top + (shellEl?.clientTop ?? 0) : 0;
      const sLeft = sRect ? sRect.left + (shellEl?.clientLeft ?? 0) : 0;
      const sWidth = shellEl && shellEl.clientWidth > 0 ? shellEl.clientWidth : window.innerWidth;
      const sHeight = shellEl && shellEl.clientHeight > 0 ? shellEl.clientHeight : window.innerHeight;

      const els = Array.from(document.querySelectorAll<HTMLElement>(`[data-tutorial-target="${targetDomId}"]`));
      const target =
        els.find((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.right > sLeft + 6 && r.left < sLeft + sWidth - 6;
        }) ?? null;
      return { shellEl, sTop, sLeft, sWidth, sHeight, target };
    };

    const findScrollableAncestor = (target: HTMLElement, shellEl: HTMLElement | null) => {
      let scroller: HTMLElement | null = target.parentElement;
      while (scroller && scroller !== shellEl && scroller !== document.body) {
        const style = window.getComputedStyle(scroller);
        const canScrollY =
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          scroller.scrollHeight > scroller.clientHeight + 4;
        if (canScrollY) return scroller;
        scroller = scroller.parentElement;
      }
      return null;
    };

    const measureSingleBox = (): boolean => {
      const { shellEl, sTop, sLeft, sWidth, sHeight, target } = resolveTargetAndShell();
      if (!target) return false;
      const isNavTarget = Boolean(target.closest('nav'));
      const scroller = isNavTarget ? null : findScrollableAncestor(target, shellEl);
      const r = target.getBoundingClientRect();
      const scRect = scroller?.getBoundingClientRect() ?? null;
      if (scRect && (r.bottom <= scRect.top + 4 || r.top >= scRect.bottom - 4)) {
        return false;
      }

      const visTop = scRect ? Math.max(r.top, scRect.top + 2) : r.top;
      const visBottom = scRect ? Math.min(r.bottom, scRect.bottom - 2) : r.bottom;
      const pad = 4;
      const rawTop = visTop - sTop - pad;
      const rawLeft = r.left - sLeft - pad;
      const width = Math.max(24, r.width + pad * 2);
      const height = Math.max(24, visBottom - visTop + pad * 2);
      const inShell =
        rawTop + height > 6 && rawTop < sHeight - 6 && rawLeft + width > 4 && rawLeft < sWidth - 4;
      if (!inShell) return false;

      const emptyFlag = target.dataset.tutorialEmptySlot === 'true';
      setIsEmptyTimetableSlot((prev) => (prev === emptyFlag ? prev : emptyFlag));
      setBox({
        top: Math.round(Math.max(4, Math.min(sHeight - height - 4, rawTop))),
        left: Math.round(Math.max(4, Math.min(sWidth - width - 4, rawLeft))),
        width: Math.round(width),
        height: Math.round(height),
        shellW: Math.round(sWidth),
        shellH: Math.round(sHeight),
      });
      if (scroller) {
        lockedScrollerRef.current = scroller;
        lockedScrollTopRef.current = scroller.scrollTop;
      } else {
        lockedScrollerRef.current = null;
      }
      scrollLockedRef.current = true;
      return true;
    };

    const attachSettledObservers = (target: HTMLElement, scroller: HTMLElement | null) => {
      layoutObserver?.disconnect();
      if (typeof ResizeObserver === 'undefined') return;
      layoutObserver = new ResizeObserver(() => {
        if (disposed || resizeTimer) return;
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          if (!disposed) measureSingleBox();
        }, 60);
      });
      layoutObserver.observe(target);
      if (scroller) layoutObserver.observe(scroller);
    };

    const finishRepositionAndFadeIn = () => {
      if (disposed) return;
      fadeInRaf = requestAnimationFrame(() => {
        if (disposed) return;
        tappedGuardRef.current = false;
        setTransState((prev) => advanceToFadeInPhase(prev, epoch));
        settleTimer = setTimeout(() => {
          if (!disposed) {
            setTransState((prev) => settleTutorialTransition(prev, epoch));
          }
        }, TUTORIAL_PHASE_TIMINGS_MS.fadeIn + TUTORIAL_PHASE_TIMINGS_MS.popupStagger);
      });
    };

    const runPhase2Reposition = (allowScroll: boolean, attempt: number) => {
      if (disposed) return;
      if (attempt === 0) {
        setDialogueBeatIdx(0);
        setExplainBeatIdx(0);
        setPopupSubIdx(0);
        setPeekScreen(false);
        setPhase('prompt');
        setTransState((prev) => advanceToRepositionPhase(prev, epoch));
      }

      const { shellEl, sTop, sHeight, target } = resolveTargetAndShell();
      if (!target) {
        if (attempt < 24) {
          settleRetryTimer = setTimeout(() => runPhase2Reposition(allowScroll, attempt + 1), 50);
          return;
        }
        setBox(null);
        finishRepositionAndFadeIn();
        return;
      }

      // Wait for slide-in/modal entrance animations so coordinates never capture mid-flight
      const waitRectStable = (prevRect: DOMRect, frames: number, onStable: () => void) => {
        stabilityRaf = requestAnimationFrame(() => {
          if (disposed) return;
          const nextRect = target.getBoundingClientRect();
          const delta =
            Math.abs(nextRect.top - prevRect.top) +
            Math.abs(nextRect.left - prevRect.left) +
            Math.abs(nextRect.width - prevRect.width) +
            Math.abs(nextRect.height - prevRect.height);
          if (delta <= 1.2 || frames >= 14) {
            onStable();
          } else {
            waitRectStable(nextRect, frames + 1, onStable);
          }
        });
      };

      const performAlignAndLock = () => {
        if (disposed) return;
        const isNavTarget = Boolean(target.closest('nav'));
        const scroller = isNavTarget ? null : findScrollableAncestor(target, shellEl);
        if (allowScroll && scroller) {
          const scRect = scroller.getBoundingClientRect();
          const tRect = target.getBoundingClientRect();
          const safeTop = Math.max(scRect.top + 36, sTop + 76);
          const safeBottom = Math.min(scRect.bottom - 28, sTop + sHeight - 88);
          if (tRect.top < safeTop || tRect.bottom > safeBottom) {
            const desiredRatio = tRect.height > scRect.height * 0.42 ? 0.36 : 0.62;
            const rawDesiredTop = scroller.scrollTop + (tRect.top - scRect.top - scRect.height * desiredRatio);
            const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
            const desiredTop = Math.max(0, Math.min(maxScroll, rawDesiredTop));
            scroller.scrollTo({ top: desiredTop, behavior: 'smooth' });
            let checks = 0;
            let lastTop = scroller.scrollTop;
            const pollScrollDone = () => {
              if (disposed) return;
              checks += 1;
              const curTop = scroller.scrollTop;
              const settled =
                Math.abs(curTop - desiredTop) <= 2.5 ||
                (Math.abs(curTop - lastTop) <= 0.8 && checks >= 4) ||
                checks >= 16;
              if (settled) {
                const afterRect = target.getBoundingClientRect();
                if (afterRect.top < scRect.top + 12 || afterRect.bottom > scRect.bottom - 12) {
                  scroller.scrollTop = desiredTop;
                }
                stabilityRaf = requestAnimationFrame(() => {
                  if (disposed) return;
                  measureSingleBox();
                  attachSettledObservers(target, scroller);
                  finishRepositionAndFadeIn();
                });
                return;
              }
              lastTop = curTop;
              scrollWaitTimer = setTimeout(pollScrollDone, 65);
            };
            scrollWaitTimer = setTimeout(pollScrollDone, 120);
            return;
          }
        }

        measureSingleBox();
        attachSettledObservers(target, scroller);
        finishRepositionAndFadeIn();
      };

      waitRectStable(target.getBoundingClientRect(), 0, performAlignAndLock);
    };

    const fadeOutWaitMs = Math.max(
      TUTORIAL_PHASE_TIMINGS_MS.fadeOut,
      chapterChanged ? 320 : targetStep.needsRecovery ? 280 : TUTORIAL_PHASE_TIMINGS_MS.fadeOut
    );
    fadeOutTimer = setTimeout(() => {
      runPhase2Reposition(true, 0);
    }, fadeOutWaitMs);

    const onViewportResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!disposed) measureSingleBox();
      }, 120);
    };

    const onShellMotionEnd = (ev: Event) => {
      const node = ev.target as HTMLElement | null;
      if (!node || node.closest('#komanavi-tutorial-layer')) return;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!disposed) measureSingleBox();
      }, 50);
    };

    window.addEventListener('resize', onViewportResize, { passive: true });
    window.addEventListener('orientationchange', onViewportResize, { passive: true });
    document.addEventListener('animationend', onShellMotionEnd, true);

    return () => {
      disposed = true;
      if (fadeOutTimer) clearTimeout(fadeOutTimer);
      if (scrollWaitTimer) clearTimeout(scrollWaitTimer);
      if (settleRetryTimer) clearTimeout(settleRetryTimer);
      if (stabilityRaf) cancelAnimationFrame(stabilityRaf);
      if (fadeInRaf) cancelAnimationFrame(fadeInRaf);
      if (settleTimer) clearTimeout(settleTimer);
      if (resizeTimer) clearTimeout(resizeTimer);
      layoutObserver?.disconnect();
      window.removeEventListener('resize', onViewportResize);
      window.removeEventListener('orientationchange', onViewportResize);
      document.removeEventListener('animationend', onShellMotionEnd, true);
    };
  }, [stepIdx, subActionIdx, steps]);

  // Strict Tutorial Input & Scroll Isolation Lock:
  // Blocks all wrong-button clicks, wheel/touch scrolling, and manual scroll drift while HUD is active.
  useEffect(() => {
    const isInsideHudOrAllowedTarget = (node: EventTarget | null) => {
      const el = node as HTMLElement | null;
      if (!el || typeof el.closest !== 'function') return false;
      if (el.closest('[data-tutorial-hud="true"]')) return true;
      if (readyForTargetTap && boxRef.current && el.closest(`[data-tutorial-target="${activeTargetId}"]`)) {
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
      if (el && typeof el.closest === 'function' && el.closest('[data-tutorial-hud="true"]')) {
        return;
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
  }, [activeTargetId, phase, readyForTargetTap]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    };
  }, []);

  const advanceAfterTap = (settleMs = 240) => {
    const nextSub = subActionIdx + 1;
    if (nextSub < step.subActions.length) {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
      setTransState((prev) => beginTutorialTransition(prev, stepIdx, nextSub));
      advanceTimerRef.current = setTimeout(() => {
        setSubActionIdx(nextSub);
        setPhase('prompt');
      }, Math.min(settleMs, TUTORIAL_PHASE_TIMINGS_MS.fadeOut));
      return;
    }

    onMarkRef.current(step.id);
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);

    if (step.mode === 'chain') {
      setTransState((prev) => beginTutorialTransition(prev, stepIdx, subActionIdx));
      advanceTimerRef.current = setTimeout(() => {
        setPhase('observing');
        onNextRef.current();
      }, 120);
    } else {
      advanceTimerRef.current = setTimeout(() => {
        setPhase('explain_popup');
      }, 120);
    }
  };

  useEffect(() => {
    const onCaptureClick = (ev: MouseEvent) => {
      if (tappedGuardRef.current || !readyForTargetTap) return;
      const node = ev.target as HTMLElement | null;
      if (!node) return;
      const hit = node.closest(`[data-tutorial-target="${activeTargetId}"]`) as HTMLElement | null;
      if (!hit) return;

      tappedGuardRef.current = true;
      const shellEl = document.getElementById('komanavi-modal-root')?.parentElement;
      const sRect = shellEl?.getBoundingClientRect();
      if (sRect) {
        const bx = ev.clientX - sRect.left - (shellEl?.clientLeft ?? 0);
        const by = ev.clientY - sRect.top - (shellEl?.clientTop ?? 0);
        setSparkleConfirm({ id: Date.now(), x: bx, y: by });
        window.setTimeout(() => setSparkleConfirm(null), 420);
      }
      advanceAfterTap(currentSubAction?.settleMs ?? 240);
    };
    document.addEventListener('click', onCaptureClick, true);
    return () => document.removeEventListener('click', onCaptureClick, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTargetId, phase, readyForTargetTap, subActionIdx, stepIdx, step.id, step.mode]);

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

  const isRepositioning = transState.phase === 'reposition';
  const isFadingOut = transState.phase === 'fadeOut';

  return (
    <ModalPortal>
      <div
        id="komanavi-tutorial-layer"
        className="absolute inset-0 z-[75] overflow-hidden pointer-events-none sm:rounded-[40px]"
        style={{ contain: 'layout style paint' }}
      >
        {/* Synchronized 3-Phase Borderless Target Highlight (Shimmer + Sequential Corner Sparkles + Orbit Dots) */}
        {phase === 'prompt' && box && readyForTargetTap && (
          <div
            className="absolute top-0 left-0 pointer-events-none rounded-2xl tutorial-ring-static tutorial-fade-layer"
            style={{
              opacity: transState.ringOpacity,
              transform: `translate3d(${box.left}px, ${box.top}px, 0) scale3d(${transState.ringScale}, ${transState.ringScale}, 1)`,
              width: `${box.width}px`,
              height: `${box.height}px`,
              transition: isRepositioning
                ? 'none'
                : isFadingOut
                  ? `opacity ${TUTORIAL_PHASE_TIMINGS_MS.fadeOut}ms ${EASE_GRACEFUL_IN}, transform ${TUTORIAL_PHASE_TIMINGS_MS.fadeOut}ms ${EASE_GRACEFUL_IN}`
                  : `opacity ${TUTORIAL_PHASE_TIMINGS_MS.fadeIn}ms ${EASE_GRACEFUL_OUT}, transform ${TUTORIAL_PHASE_TIMINGS_MS.fadeIn}ms ${EASE_GRACEFUL_OUT}`,
              backfaceVisibility: 'hidden',
            }}
          >
            {/* Diagonal shimmer reflection sweep (260ms delay, 3.1s period) */}
            <div className="absolute inset-0 overflow-hidden rounded-2xl pointer-events-none">
              <div
                className="w-1/2 h-full tutorial-shimmer-sweep"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.52) 50%, rgba(255,255,255,0) 100%)',
                }}
              />
            </div>

            {/* 4-point staggered corner sparkles (440ms / 600ms / 760ms -> 2.2s twinkle) */}
            <svg
              className="absolute -top-2 -right-2 w-4 h-4 text-[#10B981] tutorial-sparkle-twinkle"
              style={{ animationDelay: '440ms, 440ms' }}
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z" />
            </svg>
            <svg
              className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 text-[#FBBF24] tutorial-sparkle-twinkle"
              style={{ animationDelay: '600ms, 600ms' }}
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z" />
            </svg>
            <svg
              className="absolute -top-1.5 -left-1.5 w-3 h-3 text-[#34D399] tutorial-sparkle-twinkle"
              style={{ animationDelay: '760ms, 760ms' }}
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z" />
            </svg>

            {/* Staggered glimmer orbit dots (440ms / 600ms / 760ms -> 2.4s orbit) */}
            <span
              className="absolute top-[calc(50%-3px)] -right-2 w-1.5 h-1.5 rounded-full bg-[#10B981] tutorial-orbit-dot"
              style={{ animationDelay: '440ms, 440ms' }}
            />
            <span
              className="absolute -bottom-1.5 right-3 w-1.5 h-1.5 rounded-full bg-[#38BDF8] tutorial-orbit-dot"
              style={{ animationDelay: '600ms, 600ms' }}
            />
            <span
              className="absolute -top-1 right-4 w-1.5 h-1.5 rounded-full bg-[#34D399] tutorial-orbit-dot"
              style={{ animationDelay: '760ms, 760ms' }}
            />
          </div>
        )}

        {/* Sparkle Starburst Feedback on Target Tap */}
        {sparkleConfirm && (
          <svg
            key={`sp-${sparkleConfirm.id}`}
            className="absolute w-10 h-10 text-[#10B981] pointer-events-none tutorial-sparkle-burst"
            style={{ left: `${sparkleConfirm.x}px`, top: `${sparkleConfirm.y}px` }}
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z" />
          </svg>
        )}

        {/* Phase 1 ('prompt'): Synchronized GPU Fade HUD with 45ms Stagger */}
        {phase === 'prompt' && (box || !step.needsRecovery || transState.phase === 'fadeOut') && (
          <div
            key={`hud:${step.id}:${displayedSubIdx}`}
            data-tutorial-hud="true"
            style={(() => {
              const shellH = box?.shellH || 840;
              const hudH = 132;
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
              return {
                position: 'absolute' as const,
                left: '12px',
                right: '12px',
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none' as const,
                bottom: `${Math.max(84, Math.min(shellH - hudH - 16, computedBottom))}px`,
                opacity: transState.popupOpacity,
                transform: `translate3d(0, ${transState.popupTranslateY}px, 0) scale3d(${transState.popupScale}, ${transState.popupScale}, 1)`,
                transition: isRepositioning
                  ? 'none'
                  : isFadingOut
                    ? `opacity ${TUTORIAL_PHASE_TIMINGS_MS.fadeOut}ms ${EASE_GRACEFUL_IN}, transform ${TUTORIAL_PHASE_TIMINGS_MS.fadeOut}ms ${EASE_GRACEFUL_IN}`
                    : `opacity ${TUTORIAL_PHASE_TIMINGS_MS.fadeIn}ms ${EASE_GRACEFUL_OUT} ${TUTORIAL_PHASE_TIMINGS_MS.popupStagger}ms, transform ${TUTORIAL_PHASE_TIMINGS_MS.fadeIn}ms ${EASE_GRACEFUL_OUT} ${TUTORIAL_PHASE_TIMINGS_MS.popupStagger}ms`,
                backfaceVisibility: 'hidden' as const,
              };
            })()}
          >
            <div className="pointer-events-auto w-full max-w-[366px] rounded-2xl bg-[#FFFFFF] border border-[#D4D4D8] shadow-[0_18px_46px_rgba(17,17,17,0.22)] px-3.5 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] shrink-0">
                    STEP {transState.displayedStepIdx + 1}/{steps.length}
                  </span>
                  <span className="font-num text-[10.5px] font-bold text-[#111111] shrink-0">
                    操作 {displayedSubIdx + 1}/{step.subActions.length}
                  </span>
                  <span className="text-[10px] font-semibold text-[#71717A] truncate">
                    {step.tag}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onSkip}
                  className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[9.5px] font-bold text-[#52525B] shrink-0 smooth-tap"
                >
                  終了
                </button>
              </div>

              <div className="min-h-[38px] flex items-center justify-between gap-2.5">
                <div className="flex-1 min-w-0">
                  <SequentialLineReveal
                    revealKey={`${step.id}:${displayedSubIdx}:${dialogueBeatIdx}:${isEmptyTimetableSlot}`}
                    text={
                      !box && step.needsRecovery && displayedSubIdx === 0 && !hasMoreDialogueBeats
                        ? '対象画面を表示するには、下の「対象画面を開く」をタップしてください。'
                        : activeDialogueBeat
                    }
                  />
                </div>
                {hasMoreDialogueBeats && (
                  <button
                    type="button"
                    onClick={() => setDialogueBeatIdx((b) => b + 1)}
                    className="px-3.5 py-1.5 rounded-xl bg-[#10B981] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap inline-flex items-center gap-1 tutorial-next-bounce"
                  >
                    <span>次へ ›</span>
                    <span className="font-num opacity-90">
                      ({dialogueBeatIdx + 1}/{dialogueBeats.length})
                    </span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 pt-0.5" aria-hidden="true">
                {steps.map((st, idx) => (
                  <span
                    key={st.id}
                    className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                      idx < transState.displayedStepIdx
                        ? 'bg-[#10B981]'
                        : idx === transState.displayedStepIdx
                          ? 'bg-[#111111]'
                          : 'bg-[#E4E4E7]'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Recovery pill ONLY if required screen is unexpectedly missing */}
        {phase === 'prompt' && !box && readyForTargetTap && step.needsRecovery && displayedSubIdx === 0 && onRecoverStepContext && (
          <div
            data-tutorial-hud="true"
            className="absolute bottom-[max(84px,calc(74px+env(safe-area-inset-bottom,0px)))] inset-x-0 flex justify-center px-4 pointer-events-none tutorial-card-spring-up"
          >
            <button
              type="button"
              onClick={() => onRecoverStepContext(step.id)}
              className="pointer-events-auto px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shadow-lg smooth-tap"
            >
              対象画面を開く ›
            </button>
          </div>
        )}

        {/* Phase 2 ('observing'): Lightweight bottom pill with graceful fade */}
        {phase === 'observing' && (
          <div
            data-tutorial-hud="true"
            className="absolute bottom-[max(84px,calc(74px+env(safe-area-inset-bottom,0px)))] inset-x-0 flex justify-center px-4 pointer-events-none tutorial-card-spring-up"
          >
            <div className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shadow-lg flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#10B981]" />
              <span>画面を更新中...</span>
            </div>
          </div>
        )}

        {/* Phase 3 ('explain_popup'): Sequential 1-2 Line Result Explanation */}
        {phase === 'explain_popup' && !peekScreen && (
          <div
            data-tutorial-hud="true"
            className="absolute inset-0 bg-[#111111]/35 flex items-center justify-center p-4 pointer-events-auto tutorial-mask-reveal"
          >
            <div
              key={`popup:${step.id}:${popupSubIdx}`}
              className="w-full max-w-[358px] rounded-[28px] bg-[#FFFFFF] border border-[#D4D4D8] shadow-[0_24px_60px_rgba(17,17,17,0.28)] p-5 space-y-3.5 tutorial-popup-spring"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-num text-[10px] font-bold text-[#111111]">
                    {activeSubPopup ? activeSubPopup.badge : '✓ 操作完了'}
                  </span>
                  <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111]">
                    STEP {transState.displayedStepIdx + 1} / {steps.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onSkip}
                  className="px-2.5 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-semibold text-[#71717A] smooth-tap"
                >
                  終了
                </button>
              </div>

              <div className="flex items-center gap-3">
                <UserAvatar doodleIdx={mascotIdx} sizeClass="w-10 h-10 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-[#71717A]">{mascot.name} · 機能ガイド</div>
                  <h3 className="text-[14px] font-bold text-[#111111] leading-snug">
                    {activeSubPopup ? activeSubPopup.heading : step.title}
                  </h3>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] min-h-[60px] flex flex-col justify-center">
                {activeSubPopup ? (
                  <SequentialLineReveal
                    revealKey={`subpop:${step.id}:${popupSubIdx}`}
                    text={activeSubPopup.detail}
                    className="text-[12px] text-[#27272A] leading-[1.65]"
                  />
                ) : (
                  <SequentialLineReveal
                    revealKey={`exp:${step.id}:${explainBeatIdx}`}
                    text={activeExplainBeat}
                    className="text-[12px] text-[#27272A] leading-[1.65]"
                  />
                )}
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setPeekScreen(true)}
                  className="px-3 py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] shrink-0 smooth-tap"
                >
                  画面を見る
                </button>
                {hasMoreExplainBeats ? (
                  <button
                    type="button"
                    onClick={() => setExplainBeatIdx((b) => b + 1)}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[#10B981] text-[#FFFFFF] text-[12px] font-bold smooth-tap tutorial-next-bounce"
                  >
                    次の説明 › ({explainBeatIdx + 1}/{explainBeats.length})
                  </button>
                ) : hasMorePopups ? (
                  <button
                    type="button"
                    onClick={() => setPopupSubIdx((p) => p + 1)}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[#10B981] text-[#FFFFFF] text-[12px] font-bold smooth-tap tutorial-next-bounce"
                  >
                    補足を確認 ({popupSubIdx + 1}/{totalPopupStages}) ›
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onCompleteStepAndNext}
                    className="flex-1 py-2.5 px-3 rounded-2xl bg-[#10B981] text-[#FFFFFF] text-[12px] font-bold smooth-tap tutorial-next-bounce"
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
            <div className="w-full max-w-[390px] pointer-events-auto p-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] shadow-xl border border-[#27272A] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPeekScreen(false)}
                className="px-3 py-1.5 rounded-xl bg-[#27272A] text-[11px] font-bold text-[#FFFFFF] shrink-0 smooth-tap"
              >
                説明に戻る
              </button>
              <button
                type="button"
                onClick={
                  hasMoreExplainBeats
                    ? () => {
                        setPeekScreen(false);
                        setExplainBeatIdx((b) => b + 1);
                      }
                    : hasMorePopups
                      ? () => {
                          setPeekScreen(false);
                          setPopupSubIdx((p) => p + 1);
                        }
                      : onCompleteStepAndNext
                }
                className="flex-1 py-1.5 px-3 rounded-xl bg-[#10B981] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap tutorial-next-bounce"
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
  onClose: () => void;
}

export function TutorialCompleteBanner({
  doodleIdx,
  customPhotoUrl,
  onClose,
}: TutorialCompleteBannerProps) {
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;

  useEffect(() => {
    const timer = setTimeout(onClose, 4500);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <ModalPortal>
      <div className="absolute bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 z-[75] flex justify-center px-3 pointer-events-none">
        <div className="w-full max-w-[370px] pointer-events-auto px-3.5 py-2.5 rounded-2xl bg-[#FFFFFF] text-[#111111] shadow-[0_18px_46px_rgba(17,17,17,0.22)] border border-[#D4D4D8] flex items-center justify-between gap-2.5 anim-up">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11.5px] font-bold text-[#111111] truncate">全{INTERACTIVE_TUTORIAL_STEPS.length}ステップ完了（お試し変更は初期化済）</div>
              <div className="text-[10px] text-[#71717A] truncate">マイページからいつでも再確認できます</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[10px] shrink-0"
            aria-label="閉じる"
          >
            ✕
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
