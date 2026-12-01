'use client';

import React, { useEffect, useRef, useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';

export interface TutorialStepOperation {
  tap: string;
  result: string;
}

export interface TutorialStepDef {
  id: string;
  chapterIdx: number;
  targetId: string;
  tag: string;
  title: string;
  speech: string;
  whatIsIt: string;
  operations: TutorialStepOperation[];
}

export const INTERACTIVE_TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    id: 'board_search',
    chapterIdx: 0,
    targetId: 'tutorial-course-search',
    tag: '講義検索',
    title: '① 講義・教授を検索しよう',
    speech: '「講義検索バー」をタップ！授業評価や過去問傾向がすぐ見つかるよ。',
    whatIsIt: '同じ大学の掲示板と講義データベースを横断検索できます。',
    operations: [
      {
        tap: '検索ボタンをタップ',
        result: '講義・教授・楽単度や持ち込み条件を確認できます',
      },
    ],
  },
  {
    id: 'timetable_import',
    chapterIdx: 1,
    targetId: 'tutorial-timetable-import',
    tag: '時間割取込',
    title: '② 時間割を1タップ取込',
    speech: '右上の「管理・取込」でスクショ・PDFから時間割を一括登録できるよ！',
    whatIsIt: '時間割画像・PDFやテキスト貼付で一括登録できます。',
    operations: [
      {
        tap: '「管理・取込 ▾」をタップ',
        result: 'AI取込・画像保存・GPA計算メニューが開きます',
      },
    ],
  },
  {
    id: 'timetable_course',
    chapterIdx: 1,
    targetId: 'tutorial-timetable-course',
    tag: '講義詳細',
    title: '③ 講義カードを開いてみよう',
    speech: '時間割の講義をタップ！シラバス要約や欠席回数・持ち込み物を管理できるよ。',
    whatIsIt: '各講義の試験情報・評価比率・欠席数を管理できます。',
    operations: [
      {
        tap: '登録済みの講義または＋をタップ',
        result: '公式シラバス要点・持込ルール・レビュー詳細が開きます',
      },
    ],
  },
  {
    id: 'review_reward',
    chapterIdx: 1,
    targetId: 'tutorial-review-reward',
    tag: '10いいね特典',
    title: '④ レビュー3件でコマ友 10いいね',
    speech: 'ここ！実体験レビューを3件書くと「コマ友」永久10いいねが自動でもらえるよ！',
    whatIsIt: '授業レビュー3件投稿で、コマ友の購入ストック +10いいねを獲得。',
    operations: [
      {
        tap: '特典バナーを確認またはタップ',
        result: '15秒ガイドで3件投稿すると +10いいねが進呈されます',
      },
    ],
  },
  {
    id: 'map_radius',
    chapterIdx: 3,
    targetId: 'tutorial-map-radius',
    tag: 'マップ範囲',
    title: '⑤ 学内マップ公開範囲を切替',
    speech: 'マップの公開範囲を 500m・1km・1.5km からタップで切り替えられるよ！',
    whatIsIt: 'キャンパス周辺にいる友だちとの距離感を安全に調整できます。',
    operations: [
      {
        tap: '500m / 1km / 1.5km をタップ',
        result: '公開スペースの範囲と在学生ピンを切り替えられます',
      },
    ],
  },
  {
    id: 'komatomo',
    chapterIdx: 3,
    targetId: 'tutorial-komatomo-entry',
    tag: 'コマ友',
    title: '⑥ コマ友で仲間を探そう',
    speech: '最後は右下の「コマ友」をタップ！空きコマや好みが合う学内の仲間とつながろう！',
    whatIsIt: '同じ大学の学生同士で安全に出会えるキャンパス専用マッチです。',
    operations: [
      {
        tap: '右下の「コマ友」アイコンをタップ',
        result: '初期プロフィール登録（写真2枚＋自己紹介）から利用開始できます',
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
 * Participatory game-style welcome sheet + launch into interactive spotlight tour.
 */
export function TutorialOverlay({
  nickname,
  doodleIdx,
  customPhotoUrl,
  onStartLiveTour,
  onFinish,
}: TutorialOverlayProps) {
  const [selectedQuest, setSelectedQuest] = useState(0);
  // Rule: if user uploaded a custom photo avatar, Mascot defaults to No.01 モコモコ雲 (index 0)
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];
  const displayName = nickname.trim() || '新メンバー';
  const activeStep = INTERACTIVE_TUTORIAL_STEPS[selectedQuest] ?? INTERACTIVE_TUTORIAL_STEPS[0];

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-center justify-center p-4">
        <div onClick={onFinish} className="absolute inset-0 bg-[#111111]/55 backdrop-blur-[2px] anim-fade" />
        <div className="relative w-full max-w-[380px] bg-[#FFFFFF] rounded-3xl border-[1.5px] border-[#111111] p-5 shadow-2xl anim-pop max-h-[88dvh] overflow-y-auto no-scrollbar">
          <div className="flex items-center justify-between">
            <span className="font-num text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
              START GUIDE · 全{INTERACTIVE_TUTORIAL_STEPS.length}ステップ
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
              <div className="text-[13.5px] font-bold text-[#111111]">{displayName}さん、コマナビへようこそ！</div>
              <p className="text-[11px] text-[#71717A] mt-0.5 leading-snug">
                「{mascot.name}」と一緒に実際のボタンを順番にタップして使い方をマスターしよう！
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="grid grid-cols-3 gap-1.5">
              {INTERACTIVE_TUTORIAL_STEPS.map((step, i) => {
                const active = selectedQuest === i;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setSelectedQuest(i)}
                    className={`px-2 py-1.5 rounded-xl border text-[10px] font-bold text-center truncate smooth-tap ${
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

            <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
              <div className="text-[13px] font-bold text-[#111111]">{activeStep.title}</div>
              <p className="text-[11.5px] text-[#111111]/85 leading-[1.55]">{activeStep.speech}</p>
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
              チュートリアルを始める ›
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
  onOpenSampleCourseDetail?: () => void;
  onSkip: () => void;
}

/**
 * Participatory Game Coach Overlay:
 * Highlights the real DOM button with a glowing ring + dark spotlight backdrop,
 * auto-scrolls newly revealed targets into view, adapts dialogue dynamically
 * to the live UI state, and advances automatically when the user taps the target button.
 */
export function TutorialLiveCoachHud({
  stepIdx,
  doodleIdx,
  customPhotoUrl,
  onPrev,
  onCompleteStepAndNext,
  onOpenSampleCourseDetail,
  onSkip,
}: TutorialLiveCoachHudProps) {
  const step = INTERACTIVE_TUTORIAL_STEPS[stepIdx] ?? INTERACTIVE_TUTORIAL_STEPS[0];
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];
  const isLast = stepIdx >= INTERACTIVE_TUTORIAL_STEPS.length - 1;

  const [targetRect, setTargetRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [shellBounds, setShellBounds] = useState<{ left: number; right: number }>({ left: 0, right: 430 });
  const [isEmptyTimetableSlot, setIsEmptyTimetableSlot] = useState(false);
  const [justTapped, setJustTapped] = useState(false);

  const tappedGuardRef = useRef(false);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrolledElementRef = useRef<HTMLElement | null>(null);
  const onNextRef = useRef(onCompleteStepAndNext);
  onNextRef.current = onCompleteStepAndNext;

  useEffect(() => {
    setTargetRect(null);
    setJustTapped(false);
    tappedGuardRef.current = false;
    scrolledElementRef.current = null;
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }

    let raf = 0;
    let lastSig = '';
    let lastShellSig = '';
    let lastEmpty = false;

    const measure = () => {
      const shellEl = document.getElementById('komanavi-modal-root');
      const sRect = shellEl?.getBoundingClientRect();
      const sLeft = sRect && sRect.width > 0 ? Math.round(sRect.left) : 0;
      const sRight = sRect && sRect.width > 0 ? Math.round(sRect.right) : window.innerWidth;
      const shellSig = `${sLeft}:${sRight}`;
      if (shellSig !== lastShellSig) {
        lastShellSig = shellSig;
        setShellBounds({ left: sLeft, right: sRight });
      }

      const els = Array.from(document.querySelectorAll<HTMLElement>(`[data-tutorial-target="${step.targetId}"]`));
      const target =
        els.find((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }) ?? null;

      if (target) {
        if (scrolledElementRef.current !== target) {
          scrolledElementRef.current = target;
          const rCheck = target.getBoundingClientRect();
          if (rCheck.top < 72 || rCheck.bottom > window.innerHeight - 130) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        const emptyFlag = target.dataset.tutorialEmptySlot === 'true';
        if (emptyFlag !== lastEmpty) {
          lastEmpty = emptyFlag;
          setIsEmptyTimetableSlot(emptyFlag);
        }

        const r = target.getBoundingClientRect();
        const inView = r.bottom > 8 && r.top < window.innerHeight - 8;
        if (inView) {
          const top = Math.max(4, Math.round(r.top - 4));
          const left = Math.max(4, Math.round(r.left - 4));
          const width = Math.max(16, Math.round(r.width + 8));
          const height = Math.max(16, Math.round(r.height + 8));
          const sig = `${top}:${left}:${width}:${height}`;
          if (sig !== lastSig) {
            lastSig = sig;
            setTargetRect({ top, left, width, height });
          }
        } else if (lastSig !== '') {
          lastSig = '';
          setTargetRect(null);
        }
      } else {
        if (lastEmpty) {
          lastEmpty = false;
          setIsEmptyTimetableSlot(false);
        }
        if (lastSig !== '') {
          lastSig = '';
          setTargetRect(null);
        }
      }
      raf = requestAnimationFrame(measure);
    };

    raf = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(raf);
      if (advanceTimerRef.current) {
        clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = null;
      }
    };
  }, [step.targetId, stepIdx]);

  useEffect(() => {
    const onCaptureClick = (ev: MouseEvent) => {
      if (tappedGuardRef.current) return;
      const node = ev.target as HTMLElement | null;
      if (!node) return;
      const hit = node.closest(`[data-tutorial-target="${step.targetId}"]`) as HTMLElement | null;
      if (!hit) return;

      // Prevent temporary modal pop-and-close flicker on steps that advance to a different view,
      // while letting live actions (opening a real course detail, toggling map radius, opening KomaTomo) run.
      const isEmptyCourseTap = step.id === 'timetable_course' && hit.dataset.tutorialEmptySlot === 'true';
      if (
        step.id === 'board_search' ||
        step.id === 'timetable_import' ||
        isEmptyCourseTap ||
        step.id === 'review_reward'
      ) {
        ev.preventDefault();
        ev.stopPropagation();
      }

      tappedGuardRef.current = true;
      setJustTapped(true);
      advanceTimerRef.current = setTimeout(() => {
        onNextRef.current();
      }, 220);
    };
    document.addEventListener('click', onCaptureClick, true);
    return () => document.removeEventListener('click', onCaptureClick, true);
  }, [step.targetId, step.id]);

  // Context-aware dialogue matching current UI state
  const dynamicSpeech = (() => {
    if (step.id === 'timetable_course' && isEmptyTimetableSlot) {
      return 'まだ時間割が空だね！光っている「＋」を押すと講義を検索してすぐ追加できるよ！';
    }
    if (step.id === 'review_reward' && !targetRect) {
      return '講義詳細の中の特典バナーを見てみよう！下のボタンから今すぐサンプル講義を開けるよ。';
    }
    return step.speech;
  })();

  const placeCardAtTop = Boolean(targetRect && targetRect.top > window.innerHeight * 0.45);
  const placeBadgeBelow = Boolean(
    targetRect &&
      (step.id === 'board_search' ||
        step.id === 'timetable_import' ||
        step.id === 'map_radius' ||
        targetRect.top < 140)
  );
  const badgeHorizontalClass = targetRect
    ? targetRect.left + targetRect.width / 2 > shellBounds.right - 95
      ? 'right-0'
      : targetRect.left + targetRect.width / 2 < shellBounds.left + 95
        ? 'left-0'
        : 'left-1/2 -translate-x-1/2'
    : 'left-1/2 -translate-x-1/2';

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[75] pointer-events-none">
        {/* Highlighted Target Cutout & Pulsing Glow Ring */}
        {targetRect ? (
          <div
            className="fixed rounded-2xl pointer-events-none transition-all duration-150"
            style={{
              top: `${targetRect.top}px`,
              left: `${targetRect.left}px`,
              width: `${targetRect.width}px`,
              height: `${targetRect.height}px`,
              boxShadow: '0 0 0 9999px rgba(17, 17, 17, 0.50), 0 0 0 3px #10B981, 0 0 22px 4px rgba(16, 185, 129, 0.55)',
            }}
          >
            <div
              className={`absolute ${placeBadgeBelow ? '-bottom-7' : '-top-7'} ${badgeHorizontalClass} px-2.5 py-0.5 rounded-full bg-[#10B981] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shadow-md animate-bounce`}
            >
              {justTapped ? '✓ ナイス！' : '👇 ここをタップ！'}
            </div>
          </div>
        ) : (
          <div className="fixed inset-0 bg-[#111111]/45 pointer-events-none" />
        )}

        {/* Mascot Speech Bubble Coach Card */}
        <div
          className={`fixed inset-x-0 flex justify-center px-3 pointer-events-none transition-all ${
            placeCardAtTop ? 'top-[max(14px,env(safe-area-inset-top,14px))]' : 'bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))]'
          }`}
        >
          <div className="w-full max-w-[390px] pointer-events-auto p-3.5 rounded-3xl bg-[#FFFFFF] border-[1.5px] border-[#111111] shadow-[0_18px_40px_-10px_rgba(17,17,17,0.45)] space-y-2.5 anim-up">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <UserAvatar doodleIdx={mascotIdx} sizeClass="w-10 h-10 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
                      STEP {stepIdx + 1} / {INTERACTIVE_TUTORIAL_STEPS.length}
                    </span>
                    <span className="text-[10px] font-bold text-[#71717A] truncate">{mascot.name}</span>
                  </div>
                  <div className="text-[12.5px] font-bold text-[#111111] truncate mt-0.5">{step.title}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={onSkip}
                className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-semibold text-[#71717A] shrink-0 smooth-tap"
              >
                終了
              </button>
            </div>

            <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11.5px] text-[#111111] leading-[1.55]">
              {dynamicSpeech}
            </div>

            {step.id === 'review_reward' && !targetRect && onOpenSampleCourseDetail && (
              <button
                type="button"
                onClick={onOpenSampleCourseDetail}
                className="w-full py-2 px-3 rounded-2xl bg-[#10B981] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
              >
                講義ページを開いて特典を見る ›
              </button>
            )}

            <div className="flex items-center gap-1">
              {INTERACTIVE_TUTORIAL_STEPS.map((s, idx) => (
                <div
                  key={s.id}
                  className={`h-1 flex-1 rounded-full transition-all ${
                    idx <= stepIdx ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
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
                {justTapped ? '次へ進みます...' : isLast ? 'ガイド完了 ✓' : '確認して次へ ›'}
              </button>
            </div>
          </div>
        </div>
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
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];

  useEffect(() => {
    const timer = setTimeout(onClose, 4500);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <ModalPortal>
      <div className="fixed bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 z-[75] flex justify-center px-3 pointer-events-none">
        <div className="w-full max-w-[370px] pointer-events-auto px-3.5 py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] shadow-xl border border-[#27272A] flex items-center justify-between gap-2.5 anim-up">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11.5px] font-bold truncate">チュートリアル完了！コマナビを活用しよう 🎉</div>
              <div className="text-[10px] text-[#A1A1AA] truncate">{mascot.name} · いつでもマイページから見直せます</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-full bg-[#27272A] text-[#FFFFFF] text-[10px] shrink-0"
            aria-label="閉じる"
          >
            ✕
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
