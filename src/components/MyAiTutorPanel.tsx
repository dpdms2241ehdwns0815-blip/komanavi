'use client';

import React, { useEffect, useState } from 'react';
import { callUserByokAi, detectByokProviderFromKey } from '@/lib/aiClient';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { ByokAiProvider } from '@/types/komanavi';

export interface MyAiTutorPanelProps {
  uni: string;
  userId?: string | null;
  courseCodeOrTitle: string;
  courseTitle: string;
  professor: string;
  evalBreakdown: string;
  examInfo: string;
  pastTips: string[];
  reviewComments: string[];
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
  tutorialActive?: boolean;
  onNavigateToAiSettings?: () => void;
}

const QUICK_QUESTION_TEMPLATES = [
  {
    id: 'exam_priority',
    label: '試験対策の優先順位',
    prompt: '評価配分と出題傾向を踏まえ、今から最優先で対策すべき論点と学習順序を教えてください。',
  },
  {
    id: 'report_outline',
    label: 'レポート構成案',
    prompt: 'この講義で高評価を狙えるレポート構成（序論・本論・結論の文字数配分と注意点）を教えてください。',
  },
  {
    id: 'deduction_guard',
    label: '減点回避チェック',
    prompt: '論述試験や課題提出で減点されやすいポイントと、答案作成時の必須キーワード整理法を教えてください。',
  },
] as const;

export const MyAiTutorPanel: React.FC<MyAiTutorPanelProps> = ({
  uni,
  courseTitle,
  professor,
  evalBreakdown,
  examInfo,
  pastTips,
  byokProvider,
  byokApiKey,
  tutorialActive = false,
  onNavigateToAiSettings,
}) => {
  const cleanKey = (byokApiKey ?? '').trim();
  const hasUserApiKey = cleanKey.length > 0;

  // Always-open question input (never collapsible / never closable)
  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);
  const [apiKeyGateOpen, setApiKeyGateOpen] = useState(false);

  useOverlayLock(apiKeyGateOpen, () => setApiKeyGateOpen(false));

  // Clear any previous AI output immediately if user removes their API key (outside tutorial demo)
  useEffect(() => {
    if (!tutorialActive && !hasUserApiKey && qaAnswer !== null) {
      setQaAnswer(null);
    }
  }, [tutorialActive, hasUserApiKey, qaAnswer]);

  const buildTutorialTutorPreview = (question: string): string => {
    const tipsLine = pastTips.length > 0 ? pastTips.slice(0, 2).join('・') : '講義レジュメの太字論点と配点比重の高いパート';
    if (question.includes('レポート')) {
      return [
        `【${courseTitle}（${professor}）レポート構成案】`,
        `1. 序論（約15%）: 問題提起と本論で扱う分析軸を2〜3行で明示`,
        `2. 本論（約65%）: ${tipsLine}を根拠に比較・考察（評価基準: ${evalBreakdown}）`,
        `3. 結論（約20%）: 自説の要約と今後の課題を簡潔に整理`,
      ].join('\n');
    }
    if (question.includes('減点')) {
      return [
        `【${courseTitle} 減点回避チェック】`,
        `・評価軸（${evalBreakdown}）に対して記述根拠が不足しないよう定義を冒頭に明記`,
        `・試験/課題形式（${examInfo}）に合わせ、結論ファースト＋重要用語を正確に配置`,
        `・過去受講生メモ: ${tipsLine}`,
      ].join('\n');
    }
    return [
      `【${courseTitle}（${professor}）試験対策の優先順位】`,
      `① 最優先: ${tipsLine}を中心に基本概念と具体例をセットで整理`,
      `② 配点対策: ${evalBreakdown} / 形式「${examInfo}」に合わせた演習を実施`,
      `③ 直前仕上げ: 頻出論点3つの要点を自分の言葉で3行に要約して確認`,
    ].join('\n');
  };

  const handleAskTutor = async (overrideQuestion?: string) => {
    const q = (overrideQuestion ?? qaInput).trim();
    if (qaLoading) return;

    // Prioritize interactive tutorial flow cleanly without redirecting to API settings
    if (tutorialActive) {
      const targetQ = q || QUICK_QUESTION_TEMPLATES[0].prompt;
      setQaLoading(true);
      await new Promise((r) => setTimeout(r, 140));
      setQaAnswer(buildTutorialTutorPreview(targetQ));
      setQaLoading(false);
      return;
    }

    // Strict BYOK Gate outside tutorial: connect user's own API key when unregistered
    if (!hasUserApiKey) {
      setQaAnswer(null);
      setApiKeyGateOpen(true);
      return;
    }

    if (!q) return;

    const detected = detectByokProviderFromKey(cleanKey);
    const provider: ByokAiProvider = detected ?? byokProvider ?? 'gemini';

    setQaLoading(true);
    const tipsContext = pastTips.slice(0, 4).join(' / ');
    const res = await callUserByokAi({
      provider,
      apiKey: cleanKey,
      systemPrompt: `${uni}の講義学習をサポートする大学チューターです。簡潔な箇条書きと論理的な構成で回答し、不要な前置きや宣伝は省いてください。`,
      userPrompt:
        `科目: ${courseTitle}（担当: ${professor}）\n` +
        `評価基準: ${evalBreakdown}\n` +
        `試験・課題情報: ${examInfo}\n` +
        (tipsContext ? `対策傾向メモ: ${tipsContext}\n` : '') +
        `\n受講生の質問: ${q}`,
    });
    setQaLoading(false);

    if (res.ok && res.text) {
      setQaAnswer(res.text);
      if (!overrideQuestion) setQaInput('');
    } else {
      setQaAnswer(
        res.error
          ? `個人API呼び出しエラー: ${res.error}\nマイページの「個人AI API連携」でAPIキーをご確認ください。`
          : '登録済みの個人APIキーで応答を取得できませんでした。キーの設定をご確認ください。'
      );
    }
  };

  return (
    <div
      data-tutorial-target="tutorial-my-ai-tutor"
      className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5"
    >
      {/* Clean Header (Full Title Visible, Zero Clutter Badges) */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-bold text-[#111111] whitespace-nowrap">マイAIチューター</span>

        {!tutorialActive && (
          <button
            type="button"
            onClick={() => {
              if (onNavigateToAiSettings) {
                onNavigateToAiSettings();
              } else {
                setApiKeyGateOpen(true);
              }
            }}
            className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[10px] font-bold text-[#111111] whitespace-nowrap shrink-0 inline-flex items-center gap-1 smooth-tap"
          >
            <AppIcon name="key" className="w-3 h-3" />
            <span>{hasUserApiKey ? 'API設定' : 'APIキー設定'}</span>
          </button>
        )}
      </div>

      {/* Quick Question Chips */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_QUESTION_TEMPLATES.map((tpl, idx) => (
          <button
            key={tpl.id}
            type="button"
            data-tutorial-target={idx === 0 ? 'tutorial-ai-tutor-sample' : undefined}
            onClick={() => {
              setQaInput(tpl.prompt);
            }}
            className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[10px] font-semibold text-[#27272A] smooth-tap"
          >
            + {tpl.label}
          </button>
        ))}
      </div>

      {/* Always-Open Question Input Bar (No Close / Collapse Toggle) */}
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={qaInput}
          onChange={(e) => setQaInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleAskTutor();
            }
          }}
          placeholder="講義内容・試験対策・レポート構成を質問..."
          className="flex-1 min-w-0 bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] rounded-xl px-3 py-2 text-[11.5px] text-[#111111] outline-none"
        />
        <button
          type="button"
          data-tutorial-target="tutorial-ai-tutor-run"
          disabled={qaLoading}
          onClick={() => {
            if (!hasUserApiKey && !tutorialActive) {
              setQaAnswer(null);
              setApiKeyGateOpen(true);
              return;
            }
            void handleAskTutor(qaInput.trim() || QUICK_QUESTION_TEMPLATES[0].prompt);
          }}
          className="px-3.5 py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
        >
          {qaLoading ? '応答中...' : '質問する'}
        </button>
      </div>

      {(hasUserApiKey || tutorialActive) && qaAnswer && (
        <div className="p-3 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] text-[#27272A] whitespace-pre-line leading-[1.65] anim-fade">
          {qaAnswer}
        </div>
      )}

      {/* Strict BYOK Registration Redirect Modal */}
      {apiKeyGateOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-[140] flex items-center justify-center p-5">
            <div
              onClick={() => setApiKeyGateOpen(false)}
              className="absolute inset-0 bg-[#111111]/45 anim-fade"
            />
            <div className="relative w-full max-w-[340px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop space-y-3 text-center">
              <div className="w-10 h-10 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] mx-auto flex items-center justify-center text-[#111111]">
                <AppIcon name="key" className="w-5 h-5" />
              </div>
              <h3 className="text-[15px] font-bold text-[#111111]">個人AI APIキーが未登録です</h3>
              <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                マイAIチューターはご自身のGeminiまたはChatGPT APIキーを登録している場合のみ利用できます。設定ページからAPIキーを登録してください。
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setApiKeyGateOpen(false)}
                  className="py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-semibold text-[#71717A] smooth-tap"
                >
                  とじる
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyGateOpen(false);
                    onNavigateToAiSettings?.();
                  }}
                  className="py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                >
                  API登録ページへ ›
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
