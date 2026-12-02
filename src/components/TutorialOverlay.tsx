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
  chapterTag: string;
  targetId: string;
  tag: string;
  title: string;
  speech: string;
  speechAfter?: string;
  mode: 'chain' | 'action';
  keepOverlayOnAdvance?: boolean;
  needsRecovery?: boolean;
  whatIsIt: string;
  operations: TutorialStepOperation[];
}

export const INTERACTIVE_TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    id: 'timetable_exam',
    chapterIdx: 1,
    chapterTag: '時間割',
    targetId: 'tutorial-timetable-exam',
    tag: '試験モード切替',
    title: '① ワンタップ「試験モード」表示',
    speech: 'コマナビ独自の時間割から！右上の「試験」ボタンをタップすると、通常表示から全科目の試験形式・持込条件・筆記/レポート区分ビューへ一瞬で切り替わるよ。',
    speechAfter: '試験モードON！持ち込み可否やテスト形式が各コマに直接表示されるから、試験直前の確認が圧倒的にラクになるよ！',
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: '通常の時間割グリッドをワンタップで試験形式・持込条件一覧に切り替えます。',
    operations: [{ tap: '右上の「試験」をタップ', result: '各講義コマに試験形式と持込可否が表示されます' }],
  },
  {
    id: 'timetable_import',
    chapterIdx: 1,
    chapterTag: '時間割',
    targetId: 'tutorial-timetable-import',
    tag: 'AI時間割取込 & ツール',
    title: '② スクショAI自動取込 & 4プラン比較',
    speech: '次は「管理・取込 ▾」をタップしてみよう！大学ポータルの時間割スクショやPDFをAIが自動解析して一括登録できるほか、GPA計算や最大4パターンの履修比較もここから開けるよ。',
    speechAfter: '管理メニューが開いたね！AI自動取込・GPAシミュレーター・友だちとの空きコマ比較・カレンダー(.ics)出力が全部ここに集約されているよ！',
    mode: 'action',
    keepOverlayOnAdvance: false,
    whatIsIt: 'スクショ/PDFのAI自動取込、GPA計算、4プラン比較、.ics出力が使えます。',
    operations: [{ tap: '「管理・取込 ▾」をタップ', result: 'AI自動取込などの時間割ツール一覧が開きます' }],
  },
  {
    id: 'timetable_course',
    chapterIdx: 1,
    chapterTag: '時間割',
    targetId: 'tutorial-timetable-course',
    tag: '講義詳細を開く',
    title: '③ 講義詳細（出欠・AI・評価）へ',
    speech: '時間割の講義ブロックをタップしよう！ここからコマナビの中核である「自動リセット付き欠席管理・過去問AI対策・マイAIチューター・教授五角形評価」を順番に見ていくよ。',
    mode: 'chain',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '登録講義の出欠・成績目標・AI過去問対策・教授評価を1画面で管理します。',
    operations: [{ tap: '講義ブロックをタップ', result: '講義の詳細管理シートが開きます' }],
  },
  {
    id: 'timetable_attendance',
    chapterIdx: 1,
    chapterTag: '時間割',
    targetId: 'tutorial-attendance-plus',
    tag: '欠席カウンター',
    title: '④ 落単防止「欠席カウンター」体験',
    speech: 'まずは欠席カウンターの「＋」を押してみよう！※チュートリアル中にテストで増やした欠席回数は、ガイド終了時に自動で元の回数にリセットされるから安心して試してね！',
    speechAfter: 'クリア！欠席上限に近づくと自動で警告バッジが点灯してうっかり落単を防止できるよ。（今増えた欠席回数は終了時に自動で初期化されます）',
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '1タップで欠席回数を記録し、大学ごとの上限基準で落単リスクを警告します。',
    operations: [{ tap: '欠席の「＋」をタップ', result: '欠席数と危険ライン警告が即時更新されます（終了時に自動リセット）' }],
  },
  {
    id: 'past_exam_ai',
    chapterIdx: 1,
    chapterTag: '過去問AI',
    targetId: 'tutorial-past-exam-more',
    tag: '過去問傾向・AI対策',
    title: '⑤ 「過去問傾向・AI試験対策」全8項目',
    speech: '続いて「過去問傾向・AI試験対策」を深掘り！「もっと見る（残り4項目）」を押して全8項目を展開しよう。シラバス比率・持込物・記述の山場・注意点まで著作権配慮の独自AI要約が見られるよ！',
    speechAfter: '全8項目が開いたね！過去問そのものの転載ではなく、先輩レビュー×シラバス×AIで「どこが出るか・どう対策すべきか」を8項目で整理。「↻ 再生成」で最新化や誤情報申告もできるよ！',
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '過去問の傾向・出題形式・記述対策・持込注意を8項目のAI要約で確認できます。',
    operations: [{ tap: '「もっと見る ∨」をタップ', result: '5〜8項目までの詳細な試験・過去問傾向が開きます' }],
  },
  {
    id: 'my_ai_tutor',
    chapterIdx: 1,
    chapterTag: 'AIチューター',
    targetId: 'tutorial-my-ai-tutor',
    tag: 'マイAIチューター',
    title: '⑥ 個人API連携「マイAIチューター」',
    speech: 'すぐ下の「マイAIチューター」をタップ！マイページで自分のGemini／ChatGPT APIキーを一度設定すると、この講義の情報付きで①レポート構成②F回避計画③要点整理④ノート写真から1分予想クイズ生成まで無制限に使えるよ！',
    speechAfter: 'ここがあなた専属のAIチューター！面倒なプロンプト入力なしで、講義データ・シラバス・評価基準を踏まえた予想問題やF回避戦略を一発生成できるんだ（アプリ運営費ゼロで制限なし）！',
    mode: 'action',
    keepOverlayOnAdvance: true,
    needsRecovery: true,
    whatIsIt: '自身のGemini/ChatGPTキーを連携し、ノートクイズや対策AIを回数無制限で利用できます。',
    operations: [{ tap: 'マイAIチューターのエリアをタップ', result: '利用可能な6つのAI学習支援ツールの詳細を確認できます' }],
  },
  {
    id: 'professor_pentagon',
    chapterIdx: 1,
    chapterTag: '教授五角形評価',
    targetId: 'tutorial-prof-profile-btn',
    tag: '教授5軸五角形評価',
    title: '⑦ 「教授プロフィール」五角形チャート',
    speech: '少し上にある「教授プロフィール ›」をタップしよう！コマナビならではの「5軸五角形（ペンタゴン）評価」を開いて、担当教授の授業スタイルを丸ごとチェックできるよ！',
    speechAfter: '五角形レーダーチャートが開いたね！「説明明確・対応迅速・採点公平・指導丁寧・試験対策しやすさ」の5軸スコアと指導タグを全講義横断で確認でき、自分で投票もできるよ！',
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '教授ごとの指導スタイルと5軸ペンタゴン評価を複数講義横断で可視化します。',
    operations: [{ tap: '「教授プロフィール ›」をタップ', result: '5軸五角形レーダーチャートと指導スタイル評価が開きます' }],
  },
  {
    id: 'messages_meetup_pin',
    chapterIdx: 2,
    chapterTag: '待ち合わせ',
    targetId: 'tutorial-meetup-pin-btn',
    tag: '学内合流ピン',
    title: '⑧ キャンパス専用「待ち合わせピン」',
    speech: '最終ステップ！同じ大学の友だちとのチャット入力欄にあるピン（📍）をタップしよう。学内の定番スポットやコマナビマップ上のピンで迷わず合流できる独自機能だよ！',
    speechAfter: '学内待ち合わせスポット5選＋自由入力＋「🗺️ 地図」からの正確なピン指定まで送れるよ！これで8ステップ完了・さっそくコマナビを活用しよう！',
    mode: 'action',
    keepOverlayOnAdvance: false,
    needsRecovery: true,
    whatIsIt: '学内スポット5選・自由入力・マップピン指定でキャンパス内の待ち合わせを送信できます。',
    operations: [{ tap: 'チャット入力欄の 📍 をタップ', result: '学内スポット＆マップ連携待ち合わせパネルが開きます' }],
  },
];

const CHAPTER_GROUPS = [
  { tag: '時間割', label: '1. 試験モード · AI一括取込 · 欠席管理', startIdx: 0, count: 4 },
  { tag: '過去問·教授', label: '2. 過去問AI · AIチューター · 教授五角形評価', startIdx: 4, count: 3 },
  { tag: '合流ピン', label: '3. キャンパス待ち合わせピン', startIdx: 7, count: 1 },
] as const;

interface TutorialOverlayProps {
  nickname: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  completedIds?: string[];
  onStartLiveTour: (startStepIdx?: number) => void;
  onFinish: () => void;
}

/**
 * Participatory game-style welcome sheet + launch into interactive chain tutorial.
 */
export function TutorialOverlay({
  nickname,
  doodleIdx,
  customPhotoUrl,
  completedIds = [],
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
        <div className="relative w-full max-w-[390px] bg-[#FFFFFF] rounded-3xl border-[1.5px] border-[#111111] p-5 shadow-2xl anim-pop max-h-[88dvh] overflow-y-auto no-scrollbar">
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
                「{mascot.name}」と実際に画面を動かしながら、全{INTERACTIVE_TUTORIAL_STEPS.length}ステップを体験クリアしよう！
              </p>
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {CHAPTER_GROUPS.map((grp) => {
                const inGroup = selectedQuest >= grp.startIdx && selectedQuest < grp.startIdx + grp.count;
                return (
                  <button
                    key={grp.label}
                    type="button"
                    onClick={() => setSelectedQuest(grp.startIdx)}
                    className={`px-2.5 py-1 rounded-full border text-[10px] font-bold smooth-tap ${
                      inGroup
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {grp.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-1.5 max-h-[148px] overflow-y-auto no-scrollbar pr-0.5">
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
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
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
  stepIdx: number;
  completedIds: string[];
  doodleIdx: number;
  customPhotoUrl: string | null;
  onPrev: () => void;
  onMarkStepCompleted: (stepId: string) => void;
  onCompleteStepAndNext: () => void;
  onRecoverStepContext?: (stepId: string) => void;
  onSkip: () => void;
}

/**
 * Participatory Game Coach Overlay:
 * - Requires user interaction on the highlighted DOM control to unlock progression.
 * - Chain-reaction steps advance automatically into newly opened screens/modals.
 * - Action steps reveal live UI results immediately, react with congratulatory context speech,
 *   and unlock the "クリア！次へ進む" button.
 * - Zero finger emoji: crisp directional pointer caret aligned to exact target center.
 */
export function TutorialLiveCoachHud({
  stepIdx,
  completedIds,
  doodleIdx,
  customPhotoUrl,
  onPrev,
  onMarkStepCompleted,
  onCompleteStepAndNext,
  onRecoverStepContext,
  onSkip,
}: TutorialLiveCoachHudProps) {
  const step = INTERACTIVE_TUTORIAL_STEPS[stepIdx] ?? INTERACTIVE_TUTORIAL_STEPS[0];
  const mascotIdx = customPhotoUrl ? 0 : doodleIdx;
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];
  const isLast = stepIdx >= INTERACTIVE_TUTORIAL_STEPS.length - 1;

  const [hasTarget, setHasTarget] = useState(false);
  const [placeCardAtTop, setPlaceCardAtTop] = useState(false);
  const [placeBadgeBelow, setPlaceBadgeBelow] = useState(false);
  const [badgeAlign, setBadgeAlign] = useState<'left' | 'center' | 'right'>('center');
  const [isEmptyTimetableSlot, setIsEmptyTimetableSlot] = useState(false);
  const [stepCleared, setStepCleared] = useState(() => completedIds.includes(step.id));
  const [phase, setPhase] = useState<'prompt' | 'observing' | 'explain_popup'>(() =>
    completedIds.includes(step.id) && step.mode === 'action' ? 'explain_popup' : 'prompt'
  );
  const [peekScreen, setPeekScreen] = useState(false);

  const spotlightRef = useRef<HTMLDivElement | null>(null);
  const latestBoxRef = useRef<{ top: number; left: number; width: number; height: number } | null>(null);
  const cardPlacementLockedRef = useRef(false);
  const tappedGuardRef = useRef(false);
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrolledElementRef = useRef<HTMLElement | null>(null);
  const onNextRef = useRef(onCompleteStepAndNext);
  const onMarkRef = useRef(onMarkStepCompleted);
  onNextRef.current = onCompleteStepAndNext;
  onMarkRef.current = onMarkStepCompleted;

  useEffect(() => {
    setHasTarget(false);
    latestBoxRef.current = null;
    cardPlacementLockedRef.current = false;
    setPlaceCardAtTop(false);
    setPlaceBadgeBelow(false);
    setBadgeAlign('center');
    setPeekScreen(false);
    const alreadyDone = completedIds.includes(step.id);
    setStepCleared(alreadyDone);
    setPhase(alreadyDone && step.mode === 'action' ? 'explain_popup' : 'prompt');
    tappedGuardRef.current = alreadyDone;
    scrolledElementRef.current = null;
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }

    let raf = 0;
    let lastHasTarget = false;
    let lastEmpty = false;
    let lastBadgeBelow = false;
    let lastBadgeAlign: 'left' | 'center' | 'right' = 'center';

    const measure = () => {
      const shellEl = document.getElementById('komanavi-modal-root')?.parentElement;
      const sRect = shellEl?.getBoundingClientRect();
      const sTop = sRect ? sRect.top : 0;
      const sLeft = sRect ? sRect.left : 0;
      const sWidth = sRect && sRect.width > 0 ? sRect.width : window.innerWidth;
      const sHeight = sRect && sRect.height > 0 ? sRect.height : window.innerHeight;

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
          if (rCheck.top < sTop + 72 || rCheck.bottom > sTop + sHeight - 150) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          }
        }
        const emptyFlag = target.dataset.tutorialEmptySlot === 'true';
        if (emptyFlag !== lastEmpty) {
          lastEmpty = emptyFlag;
          setIsEmptyTimetableSlot(emptyFlag);
        }

        const r = target.getBoundingClientRect();
        const relTop = r.top - sTop - 4;
        const relLeft = r.left - sLeft - 4;
        const width = Math.max(16, r.width + 8);
        const height = Math.max(16, r.height + 8);
        const inShell = relTop + height > 8 && relTop < sHeight - 8 && relLeft + width > 4 && relLeft < sWidth - 4;

        if (inShell) {
          const clampedTop = Math.max(4, Math.min(sHeight - height - 4, relTop));
          const clampedLeft = Math.max(4, Math.min(sWidth - width - 4, relLeft));
          latestBoxRef.current = { top: clampedTop, left: clampedLeft, width, height };

          if (spotlightRef.current) {
            spotlightRef.current.style.transform = `translate3d(${clampedLeft}px, ${clampedTop}px, 0)`;
            spotlightRef.current.style.width = `${width}px`;
            spotlightRef.current.style.height = `${height}px`;
          }

          if (!lastHasTarget) {
            lastHasTarget = true;
            setHasTarget(true);
          }

          if (!cardPlacementLockedRef.current) {
            cardPlacementLockedRef.current = true;
            setPlaceCardAtTop(clampedTop > sHeight * 0.44);
          }

          const nextBadgeBelow =
            step.id === 'timetable_import' || step.id === 'timetable_exam' || clampedTop < 92;
          if (nextBadgeBelow !== lastBadgeBelow) {
            lastBadgeBelow = nextBadgeBelow;
            setPlaceBadgeBelow(nextBadgeBelow);
          }

          const centerX = clampedLeft + width / 2;
          const nextAlign: 'left' | 'center' | 'right' =
            centerX > sWidth - 95 ? 'right' : centerX < 95 ? 'left' : 'center';
          if (nextAlign !== lastBadgeAlign) {
            lastBadgeAlign = nextAlign;
            setBadgeAlign(nextAlign);
          }
        } else if (lastHasTarget) {
          lastHasTarget = false;
          setHasTarget(false);
        }
      } else {
        if (lastEmpty) {
          lastEmpty = false;
          setIsEmptyTimetableSlot(false);
        }
        if (lastHasTarget) {
          lastHasTarget = false;
          setHasTarget(false);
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
    // Only reset when stepIdx / step.id changes, not on completedIds array reference updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.targetId, step.id, stepIdx]);

  useEffect(() => {
    if (hasTarget && spotlightRef.current && latestBoxRef.current) {
      const { top, left, width, height } = latestBoxRef.current;
      spotlightRef.current.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      spotlightRef.current.style.width = `${width}px`;
      spotlightRef.current.style.height = `${height}px`;
    }
  }, [hasTarget]);

  useEffect(() => {
    const onCaptureClick = (ev: MouseEvent) => {
      if (tappedGuardRef.current) return;
      const node = ev.target as HTMLElement | null;
      if (!node) return;
      const hit = node.closest(`[data-tutorial-target="${step.targetId}"]`) as HTMLElement | null;
      if (!hit) return;

      // Prevent BYOK missing-key popup from interrupting the tutorial when exploring マイAIチューター
      if (step.id === 'my_ai_tutor') {
        ev.preventDefault();
        ev.stopPropagation();
      }

      tappedGuardRef.current = true;
      setStepCleared(true);
      setPhase('observing');
      setPeekScreen(false);
      onMarkRef.current(step.id);

      if (step.mode === 'chain') {
        advanceTimerRef.current = setTimeout(() => {
          onNextRef.current();
        }, 420);
      } else {
        advanceTimerRef.current = setTimeout(() => {
          setPhase('explain_popup');
        }, 420);
      }
    };
    document.addEventListener('click', onCaptureClick, true);
    return () => document.removeEventListener('click', onCaptureClick, true);
  }, [step.targetId, step.id, step.mode]);

  const promptSpeech = (() => {
    if (!hasTarget && step.needsRecovery && !stepCleared) {
      return '対象画面が開いていないみたい！下の「対象画面を開く」ボタンで再開できるよ。';
    }
    if (step.id === 'timetable_course' && isEmptyTimetableSlot) {
      return '時間割が空だね！光っている「＋」を押して講義を追加してみよう！';
    }
    return step.speech;
  })();

  const badgeHorizontalClass =
    badgeAlign === 'right'
      ? 'right-0'
      : badgeAlign === 'left'
        ? 'left-0'
        : 'left-1/2 -translate-x-1/2';

  const explainSummary = step.speechAfter || step.whatIsIt;
  const operationNote = step.operations[0]?.result || step.whatIsIt;

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-[75] overflow-hidden pointer-events-none sm:rounded-[44px]">
        {/* Spotlight Ring (Strictly clipped inside phone shell, GPU-accelerated translate3d for 60fps smoothness) */}
        {hasTarget && (phase !== 'explain_popup' || peekScreen) ? (
          <div
            ref={spotlightRef}
            className={`absolute top-0 left-0 rounded-2xl pointer-events-none transition-[box-shadow,opacity] duration-250 will-change-transform anim-fade ${
              !stepCleared ? 'tutorial-glow-pulse' : ''
            }`}
            style={{
              transform: latestBoxRef.current
                ? `translate3d(${latestBoxRef.current.left}px, ${latestBoxRef.current.top}px, 0)`
                : undefined,
              width: latestBoxRef.current ? `${latestBoxRef.current.width}px` : undefined,
              height: latestBoxRef.current ? `${latestBoxRef.current.height}px` : undefined,
              boxShadow: stepCleared
                ? '0 0 0 2.5px #10B981, 0 0 20px 3px rgba(16, 185, 129, 0.38)'
                : '0 0 0 1600px rgba(17, 17, 17, 0.44), 0 0 0 2.5px #10B981',
            }}
          >
            {!stepCleared ? (
              <div
                className={`absolute ${placeBadgeBelow ? '-bottom-8' : '-top-8'} ${badgeHorizontalClass} flex flex-col items-center pointer-events-none`}
              >
                {placeBadgeBelow && (
                  <span
                    className="w-0 h-0 border-x-[5px] border-x-transparent border-b-[5px] border-b-[#10B981]"
                    aria-hidden="true"
                  />
                )}
                <span className="px-2.5 py-0.5 rounded-full bg-[#10B981] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shadow-md">
                  ここをタップ！
                </span>
                {!placeBadgeBelow && (
                  <span
                    className="w-0 h-0 border-x-[5px] border-x-transparent border-t-[5px] border-t-[#10B981]"
                    aria-hidden="true"
                  />
                )}
              </div>
            ) : (
              <div
                className={`absolute ${placeBadgeBelow ? '-bottom-7' : '-top-7'} ${badgeHorizontalClass} px-2.5 py-0.5 rounded-full bg-[#10B981] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shadow-md anim-pop`}
              >
                ✓ 実行完了
              </div>
            )}
          </div>
        ) : (
          phase === 'prompt' && !stepCleared && (
            <div className="absolute inset-0 bg-[#111111]/40 pointer-events-none transition-opacity duration-200" />
          )
        )}

        {/* Phase 1 ('prompt'): Compact Floating Coach Card inviting user to tap target */}
        {phase === 'prompt' && (
          <div
            className={`absolute inset-x-0 flex justify-center px-3 pointer-events-none transition-all duration-300 ease-out ${
              placeCardAtTop ? 'top-[max(14px,env(safe-area-inset-top,14px))] sm:top-11' : 'bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))]'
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
                      <span className="text-[10px] font-bold text-[#059669] truncate">
                        これを使ってみよう · {step.chapterTag}
                      </span>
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

              <div className="p-2.5 rounded-2xl border bg-[#FAFAFA] border-[#E4E4E7] text-[11.5px] leading-[1.55] text-[#111111]">
                {promptSpeech}
              </div>

              {!hasTarget && step.needsRecovery && onRecoverStepContext && (
                <button
                  type="button"
                  onClick={() => onRecoverStepContext(step.id)}
                  className="w-full py-2 px-3 rounded-2xl bg-[#10B981] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                >
                  対象画面を開く ›
                </button>
              )}

              <div className="flex items-center gap-0.5">
                {INTERACTIVE_TUTORIAL_STEPS.map((s, idx) => (
                  <div
                    key={s.id}
                    className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                      idx < stepIdx ? 'bg-[#10B981]' : idx === stepIdx ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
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
                <div className="flex-1 py-1.5 px-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-[11px] font-bold text-center truncate">
                  {step.operations[0]?.tap ?? '光る場所をタップしよう'}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Phase 2 ('observing'): Lightweight bottom status pill while screen effect settles */}
        {phase === 'observing' && (
          <div className="absolute bottom-[max(84px,calc(74px+env(safe-area-inset-bottom,0px)))] inset-x-0 flex justify-center px-4 pointer-events-none">
            <div className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shadow-lg flex items-center gap-2 anim-pop">
              <span className="w-2 h-2 rounded-full bg-[#10B981] animate-ping" />
              <span>{step.mode === 'chain' ? '次の画面へ移動中...' : '効果を確認中...'}</span>
            </div>
          </div>
        )}

        {/* Phase 3 ('explain_popup'): Sequential Pop-up Explaining What Happened & Asking Next */}
        {phase === 'explain_popup' && !peekScreen && (
          <div className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1.5px] flex items-center justify-center p-4 pointer-events-auto anim-fade">
            <div className="w-full max-w-[358px] rounded-[28px] bg-[#FFFFFF] border-[1.5px] border-[#111111] shadow-[0_24px_50px_-12px_rgba(17,17,17,0.48)] p-5 space-y-3.5 anim-pop">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#10B981] text-[#FFFFFF]">
                    ✓ 効果を確認
                  </span>
                  <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111]">
                    STEP {stepIdx + 1} / {INTERACTIVE_TUTORIAL_STEPS.length}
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
                <UserAvatar doodleIdx={mascotIdx} sizeClass="w-11 h-11 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-[#71717A]">{mascot.name}の解説 · {step.chapterTag}</div>
                  <h3 className="text-[14.5px] font-bold text-[#111111] leading-snug">{step.title}</h3>
                </div>
              </div>

              <div className="space-y-2">
                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                  <div className="text-[10px] font-bold text-[#111111]">💡 これはこういう機能です</div>
                  <p className="text-[11.5px] text-[#27272A] leading-[1.6]">{explainSummary}</p>
                </div>
                <div className="p-2.5 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] space-y-0.5">
                  <div className="text-[10px] font-bold text-[#047857]">✅ 実際に起きる効果</div>
                  <p className="text-[11px] text-[#065F46] leading-[1.5]">{operationNote}</p>
                </div>
              </div>

              <div className="flex items-center gap-0.5">
                {INTERACTIVE_TUTORIAL_STEPS.map((s, idx) => (
                  <div
                    key={s.id}
                    className={`h-1 flex-1 rounded-full transition-all duration-300 ${
                      idx <= stepIdx ? 'bg-[#10B981]' : 'bg-[#E4E4E7]'
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setPeekScreen(true)}
                  className="px-3 py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] shrink-0 smooth-tap"
                >
                  画面を見る
                </button>
                <button
                  type="button"
                  onClick={onCompleteStepAndNext}
                  className="flex-1 py-2.5 px-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                >
                  {isLast ? 'ガイドを完了して始める ✓' : '次へ進んでみましょう ›'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Minimized Bar when user clicks "画面を見る" during explain_popup */}
        {phase === 'explain_popup' && peekScreen && (
          <div className="absolute bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 flex justify-center px-3 pointer-events-none">
            <div className="w-full max-w-[390px] pointer-events-auto p-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] shadow-xl border border-[#27272A] flex items-center justify-between gap-2 anim-up">
              <button
                type="button"
                onClick={() => setPeekScreen(false)}
                className="px-3 py-1.5 rounded-xl bg-[#27272A] text-[11px] font-bold text-[#FFFFFF] shrink-0 smooth-tap"
              >
                解説に戻る
              </button>
              <button
                type="button"
                onClick={onCompleteStepAndNext}
                className="flex-1 py-1.5 px-3 rounded-xl bg-[#10B981] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
              >
                {isLast ? 'ガイド完了 ✓' : '次へ進む ›'}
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
  const mascot = DOODLE_LIST[mascotIdx] ?? DOODLE_LIST[0];

  useEffect(() => {
    const timer = setTimeout(onClose, 4500);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <ModalPortal>
      <div className="absolute bottom-[max(76px,calc(68px+env(safe-area-inset-bottom,0px)))] inset-x-0 z-[75] flex justify-center px-3 pointer-events-none">
        <div className="w-full max-w-[370px] pointer-events-auto px-3.5 py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] shadow-xl border border-[#27272A] flex items-center justify-between gap-2.5 anim-up">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar doodleIdx={mascotIdx} sizeClass="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11.5px] font-bold truncate">全{INTERACTIVE_TUTORIAL_STEPS.length}ステップ達成！コマナビを始めよう</div>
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
