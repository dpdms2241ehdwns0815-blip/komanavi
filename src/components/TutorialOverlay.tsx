'use client';

import React, { useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { GEMINI_FREE_KEY_URL, USER_BYOK_AI_CAPABILITIES } from '@/lib/aiClient';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';

export interface TutorialStepOperation {
  tap: string;
  result: string;
}

export interface TutorialStepDef {
  id: string;
  chapterIdx: number;
  tag: string;
  title: string;
  whatIsIt: string;
  operations: TutorialStepOperation[];
}

export const INTERACTIVE_TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    id: 'board',
    chapterIdx: 0,
    tag: '掲示板 · ランク',
    title: '掲示板・投稿管理 & キャンパスランク',
    whatIsIt:
      '同じ大学で認証済みの学生専用コミュニティです。\nポイントはコミュニティでの投稿・コメント・共感でのみ増え、他の学生の活動に応じてランクが毎週自動昇格／降格します。',
    operations: [
      {
        tap: '横並びの掲示板タブ 例: 履修・過去問 を左右にドラッグしてタップ',
        result: '専用掲示板へ入り、右上の「+ 投稿」から匿名番号制 主/匿名1 で書き込めます',
      },
      {
        tap: '投稿カードを「長押し」または右上の「⋮」ボタンをタップ',
        result: 'スワイプ誤操作なしで非表示・通報 30件で自動非表示・ブロックが開きます',
      },
      {
        tap: 'HOT 掲示板の下部ページ番号 1 / 2 / 3 をタップ',
        result: '次ページを読み込むと同時に「HOT 掲示板」の見出し先頭へ自動スクロールします',
      },
    ],
  },
  {
    id: 'timetable',
    chapterIdx: 1,
    tag: '時間割 · AI対策',
    title: '時間割・GPA計算 & 講義別AI試験対策',
    whatIsIt:
      'Plan A〜Dの履き分け、自動配色・同曜日重複ゼロ、GPA/卒業単位計算を1画面で完結できます。',
    operations: [
      {
        tap: '右上の「管理・取込 ▾」→「時間割を取り込む」または「空きコマ比較」をタップ',
        result: 'どの大学でも使える写真/PDF自動解析・PNG画像保存・OSカレンダー .ics 出力が開きます',
      },
      {
        tap: '時間割に登録された講義コマを1回タップ',
        result: '教授多面評価★・欠席カウント・0円AIプロンプト複製・自分のAI分析パネルが開きます',
      },
    ],
  },
  {
    id: 'messages',
    chapterIdx: 2,
    tag: 'メッセージ',
    title: '公式休講連動DM & ひと言ノート',
    whatIsIt:
      '大学公式連絡・サークル・友だちDMを1つにまとめ、休講通知から時間割を直接更新できます。',
    operations: [
      {
        tap: '上部の「自分のメモ +」をタップして状態を選択',
        result: '未読ノートは白いキラキラ枠、期限10分以下は減っていく黒ゲージに変化します',
      },
      {
        tap: '「〇〇大学 教務・学事通知」内の「時間割に反映」をタップ',
        result: '該当授業が自動で赤字「休講」表示になり、見落としを防げます',
      },
    ],
  },
  {
    id: 'map',
    chapterIdx: 3,
    tag: '緑円形マップ',
    title: '入域〜退出自動公開マップ · 最大+1km',
    whatIsIt:
      '緑の真円キャンパス＋最大1kmの公開スペース設定に基づき、アプリを閉じていても範囲内に入った瞬間に表示・外に出た瞬間に自動で非表示になります。',
    operations: [
      {
        tap: '上部の「+300m / +500m / +1km」で公開スペースを切り替え',
        result: '友だちは顔写真またはキャラ＋名前のピンで表示され、周辺の距離円は出ません',
      },
      {
        tap: '公開スペース内の友だちのピンまたはプロフィールをタップ',
        result: 'リアルタイムの状態メッセージ・ひと言ノートとマップ上の位置を確認できます',
      },
    ],
  },
  {
    id: 'komatomo',
    chapterIdx: 4,
    tag: 'コマ友 · ご縁',
    title: '公式好みカード20種 & 1日10回無料いいね',
    whatIsIt:
      '友だち探し〜恋活まで目的バッジでミスマッチを防ぎ、公式好みカード20種と10条件で探せます。',
    operations: [
      {
        tap: '左上の「♥ 残10 · 無料10/10 +」をタップ',
        result: '1日10回無料いいね上限の確認や、追加パック購入ショップを開けます',
      },
      {
        tap: '「マイカード」→ 写真一覧の2枚目以降にある「代表にする」をタップ',
        result: '1枚目に移動した写真がコマ友全体の丸型プロフィール画像へ即座に反映されます',
      },
    ],
  },
  {
    id: 'byok_ai',
    chapterIdx: 1,
    tag: '自分専用AI',
    title: 'Gemini / ChatGPT API 連携と活用レシピ',
    whatIsIt:
      'マイページから自分の Gemini APIキー または OpenAI APIキーを設定すると、あなたのAPIで試験対策・講義ガイドを生成＆公開できます。\n未登録時はコマナビ標準のGemini AIで自動生成されます。',
    operations: [
      {
        tap: 'ホーム右上アイコン →「マイページ」→「マイAIチューター · Gemini / ChatGPT」でキーを保存',
        result: '端末内にのみ安全保存され、講義検索や時間割AI対策があなた自身のAPIで生成・公開されます',
      },
      {
        tap: 'APIキーがない場合：講義詳細で「📋 1タップ複製プロンプト」をタップ',
        result: 'シラバス・評価割合・欠席数が整形コピーされ、そのままChatGPTやGeminiアプリに貼るだけで使えます',
      },
    ],
  },
];

interface TutorialOverlayProps {
  nickname: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  onStartLiveTour: (startStepIdx?: number) => void;
  onFinish: () => void;
}

/**
 * Mandatory (skippable) interactive tutorial shown automatically after onboarding/signup.
 */
export function TutorialOverlay({
  nickname,
  doodleIdx,
  customPhotoUrl,
  onStartLiveTour,
  onFinish,
}: TutorialOverlayProps) {
  const [selectedQuest, setSelectedQuest] = useState(0);
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];
  const displayName = nickname.trim() || '新メンバー';
  const activeStep = INTERACTIVE_TUTORIAL_STEPS[selectedQuest] ?? INTERACTIVE_TUTORIAL_STEPS[0];

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-[#111111]/45 backdrop-blur-[2px] anim-fade" />
        <div className="relative w-full max-w-[395px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop max-h-[90dvh] overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between">
            <span className="font-num text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF]">
              WELCOME GUIDE · はじめての方へ
            </span>
            <button
              type="button"
              onClick={onFinish}
              className="px-3 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-semibold text-[#71717A] hover:text-[#111111] smooth-tap"
            >
              スキップ
            </button>
          </div>

          <div className="mt-3.5 flex items-center gap-3 text-left p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
            <div className="relative shrink-0">
              <UserAvatar doodleIdx={mascotIdx} sizeClass="w-14 h-14" />
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-[#111111] text-[#FFFFFF] text-[8px] font-bold whitespace-nowrap">
                {mascot.name}
              </span>
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-[13px] font-bold text-[#111111]">{displayName}さん、コマナビへようこそ！</div>
              <p className="text-[11px] text-[#71717A] leading-[1.68] tracking-[0.015em]">
                全機能の操作方法と、Gemini / ChatGPT APIの使い方をそのまま真似できる形でまとめています。
              </p>
            </div>
          </div>

          <div className="mt-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {INTERACTIVE_TUTORIAL_STEPS.map((step, i) => {
                const active = selectedQuest === i;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setSelectedQuest(i)}
                    className={`px-2.5 py-1 rounded-full border text-[10px] font-bold shrink-0 smooth-tap ${
                      active
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {i + 1}. {step.tag}
                  </button>
                );
              })}
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
              <div>
                <div className="text-[13px] font-bold text-[#111111] leading-snug">{activeStep.title}</div>
                <p className="text-[11px] text-[#71717A] mt-1 whitespace-pre-line leading-[1.68] tracking-[0.015em]">
                  {activeStep.whatIsIt}
                </p>
              </div>
              <div className="space-y-2">
                {activeStep.operations.map((op, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] leading-[1.65] tracking-[0.015em]"
                  >
                    <div className="font-bold text-[#111111]">
                      {idx === 0 ? '① ' : idx === 1 ? '② ' : '③ '}
                      {op.tap}
                    </div>
                    <div className="text-[#71717A] mt-0.5 pl-4">→ {op.result}</div>
                  </div>
                ))}
              </div>
              {activeStep.id === 'byok_ai' && (
                <div className="pt-1 border-t border-[#E4E4E7] space-y-1.5">
                  <a
                    href={GEMINI_FREE_KEY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2 px-3 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold flex items-center justify-between"
                  >
                    <span>Gemini APIキーを無料で取得する</span>
                    <span>↗</span>
                  </a>
                  <div className="text-[10.5px] font-bold text-[#111111]">自分用AI APIキーを入れると使える機能</div>
                  {USER_BYOK_AI_CAPABILITIES.map((cap) => (
                    <div key={cap.id} className="p-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] leading-[1.6]">
                      <div className="font-bold text-[#111111]">{cap.title}</div>
                      <div className="text-[#71717A] mt-0.5">{cap.summary}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={onFinish}
              className="px-3.5 py-3 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-bold text-[#71717A] hover:text-[#111111] smooth-tap"
            >
              スキップ
            </button>
            <button
              type="button"
              onClick={() => onStartLiveTour(selectedQuest)}
              className="flex-1 py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
            >
              実画面で操作ガイドを開始 ›
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

interface TutorialLiveCoachHudProps {
  stepIdx: number;
  completedIds: string[];
  doodleIdx: number;
  customPhotoUrl: string | null;
  onPrev: () => void;
  onCompleteStepAndNext: () => void;
  onSkip: () => void;
}

/**
 * Interactive step-by-step Coach HUD driving real chapter transitions (0 points; reminder only).
 */
export function TutorialLiveCoachHud({
  stepIdx,
  completedIds,
  doodleIdx,
  customPhotoUrl,
  onPrev,
  onCompleteStepAndNext,
  onSkip,
}: TutorialLiveCoachHudProps) {
  const step = INTERACTIVE_TUTORIAL_STEPS[stepIdx] ?? INTERACTIVE_TUTORIAL_STEPS[0];
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const isLast = stepIdx >= INTERACTIVE_TUTORIAL_STEPS.length - 1;
  const alreadyCompleted = completedIds.includes(step.id);

  return (
    <div className="pointer-events-auto px-3 pb-2 z-30 shrink-0 anim-up">
      <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border-[1.5px] border-[#111111] shadow-[0_12px_30px_-10px_rgba(17,17,17,0.28)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
                  GUIDE {stepIdx + 1} / {INTERACTIVE_TUTORIAL_STEPS.length}
                </span>
                <span className="text-[11px] font-bold text-[#111111] truncate">{step.tag}</span>
              </div>
              <div className="text-[11.5px] font-bold text-[#111111] truncate mt-0.5">{step.title}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-semibold text-[#71717A] hover:text-[#111111] shrink-0 smooth-tap"
          >
            スキップ
          </button>
        </div>

        <div className="space-y-1.5">
          {step.operations.slice(0, 2).map((op, i) => (
            <div key={i} className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] leading-[1.6]">
              <span className="font-bold text-[#111111]">
                {i === 0 ? '① ' : '② '}
                {op.tap}
              </span>
              <span className="text-[#71717A]"> → {op.result}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {INTERACTIVE_TUTORIAL_STEPS.map((s, idx) => (
            <div
              key={s.id}
              className={`h-1 flex-1 rounded-full transition-all ${
                idx <= stepIdx ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={onPrev}
            className="px-3 py-1.5 rounded-xl bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] disabled:opacity-40 smooth-tap"
          >
            ‹ 前へ
          </button>
          <button
            type="button"
            onClick={onCompleteStepAndNext}
            className="flex-1 py-1.5 px-3 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
          >
            {isLast ? 'ガイド完了 ✓' : alreadyCompleted ? '次へ進む ›' : '理解して次へ ›'}
          </button>
        </div>
      </div>
    </div>
  );
}
