'use client';

import React, { useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { GEMINI_FREE_KEY_URL } from '@/lib/aiClient';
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
    tag: '掲示板',
    title: '掲示板・投稿',
    whatIsIt: '同じ大学の学生専用コミュニティです。',
    operations: [
      {
        tap: '掲示板タブをタップ',
        result: '右上の「+ 投稿」から匿名で書き込めます',
      },
      {
        tap: '投稿を長押し または ⋮ をタップ',
        result: '非表示・通報・ブロックができます',
      },
    ],
  },
  {
    id: 'timetable',
    chapterIdx: 1,
    tag: '時間割',
    title: '時間割・GPA',
    whatIsIt: '時間割作成とGPA計算をまとめて管理できます。',
    operations: [
      {
        tap: '右上の「管理・取込 ▾」をタップ',
        result: '写真・PDF取込や画像保存ができます',
      },
      {
        tap: '登録した講義をタップ',
        result: '授業評価・欠席管理・AI試験対策を開けます',
      },
    ],
  },
  {
    id: 'messages',
    chapterIdx: 2,
    tag: 'メッセージ',
    title: 'DM・ひと言ノート',
    whatIsIt: '友だちDMと大学の休講通知を確認できます。',
    operations: [
      {
        tap: '「自分のメモ +」をタップ',
        result: '今のステータスを共有できます',
      },
      {
        tap: '休講通知の「時間割に反映」をタップ',
        result: '時間割に自動で休講が反映されます',
      },
    ],
  },
  {
    id: 'map',
    chapterIdx: 3,
    tag: 'マップ',
    title: 'キャンパスマップ',
    whatIsIt: '自分のキャンパス周辺にいる友だちを確認できます。',
    operations: [
      {
        tap: '上部の 500m / 1km / 1.5km を切替',
        result: '公開する範囲を選べます',
      },
      {
        tap: '友だちのピンをタップ',
        result: '状態メッセージと位置を確認できます',
      },
    ],
  },
  {
    id: 'komatomo',
    chapterIdx: 4,
    tag: 'コマ友',
    title: 'コマ友・ご縁',
    whatIsIt: '好みカードと条件で学内の友だちを探せます。',
    operations: [
      {
        tap: 'プロフィール写真を2枚以上登録',
        result: 'コマ友を利用できるようになります',
      },
      {
        tap: '足あとボタンをタップ',
        result: '自分を見た相手を確認できます',
      },
    ],
  },
  {
    id: 'byok_ai',
    chapterIdx: 1,
    tag: 'AI連携',
    title: 'AI試験対策・API連携',
    whatIsIt: '標準AIでシラバス要約・過去問対策が使えます。自分のAPIキー登録で拡張機能も開放されます。',
    operations: [
      {
        tap: 'マイページからAPIキーを保存',
        result: '自分専用のAI機能が使えます',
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
 * Skippable interactive tutorial shown automatically after onboarding/signup.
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
        <div onClick={onFinish} className="absolute inset-0 bg-[#111111]/45 backdrop-blur-[2px] anim-fade" />
        <div className="relative w-full max-w-[380px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop max-h-[88dvh] overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between">
            <span className="font-num text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
              GUIDE
            </span>
            <button
              type="button"
              onClick={onFinish}
              className="px-3 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-semibold text-[#71717A] hover:text-[#111111] smooth-tap"
            >
              スキップ
            </button>
          </div>

          <div className="mt-3 flex items-center gap-3 text-left p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-12 h-12" />
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-[#111111]">{displayName}さん、ようこそ</div>
              <p className="text-[11px] text-[#71717A] mt-0.5">
                {mascot.name}が基本操作をご案内します。
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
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

            <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
              <div>
                <div className="text-[13px] font-bold text-[#111111]">{activeStep.title}</div>
                <p className="text-[11px] text-[#71717A] mt-0.5 leading-[1.6]">{activeStep.whatIsIt}</p>
              </div>
              <div className="space-y-1.5">
                {activeStep.operations.map((op, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] leading-[1.55]"
                  >
                    <div className="font-bold text-[#111111]">
                      {idx === 0 ? '① ' : '② '}
                      {op.tap}
                    </div>
                    <div className="text-[#71717A] mt-0.5 pl-4">→ {op.result}</div>
                  </div>
                ))}
              </div>
              {activeStep.id === 'byok_ai' && (
                <a
                  href={GEMINI_FREE_KEY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2 px-3 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold flex items-center justify-between"
                >
                  <span>Gemini APIキーを無料で取得</span>
                  <span>↗</span>
                </a>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={onFinish}
              className="px-3.5 py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-bold text-[#71717A] smooth-tap"
            >
              閉じる
            </button>
            <button
              type="button"
              onClick={() => onStartLiveTour(selectedQuest)}
              className="flex-1 py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
            >
              ガイドを開始 ›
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
 * Interactive step-by-step Coach HUD driving real chapter transitions.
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
      <div className="p-3 rounded-2xl bg-[#FFFFFF] border-[1.5px] border-[#111111] shadow-[0_12px_30px_-10px_rgba(17,17,17,0.28)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] komanavi-step-label">
                  {stepIdx + 1} / {INTERACTIVE_TUTORIAL_STEPS.length}
                </span>
                <span className="text-[11.5px] font-bold text-[#111111] truncate">{step.title}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkip}
            className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-semibold text-[#71717A] shrink-0 smooth-tap"
          >
            スキップ
          </button>
        </div>

        <div className="space-y-1">
          {step.operations.slice(0, 2).map((op, i) => (
            <div key={i} className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] leading-[1.5]">
              <span className="font-bold text-[#111111]">{op.tap}</span>
              <span className="text-[#71717A]"> → {op.result}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {INTERACTIVE_TUTORIAL_STEPS.map((s, idx) => (
            <div
              key={s.id}
              className={`h-1 flex-1 rounded-full transition-all ${
                idx <= stepIdx ? 'bg-[#111111] komanavi-step-active' : 'bg-[#E4E4E7] komanavi-step-idle'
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
            {isLast ? '完了 ✓' : alreadyCompleted ? '次へ ›' : '次へ ›'}
          </button>
        </div>
      </div>
    </div>
  );
}
