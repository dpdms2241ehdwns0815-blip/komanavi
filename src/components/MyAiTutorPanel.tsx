'use client';

import { useDraftText } from '@/hooks/useDraftText';
import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  callMasterTutorServerFallback,
  callUserByokAi,
  detectByokProviderFromKey,
  readCachedByokApiKey,
  readCachedByokProvider,
} from '@/lib/aiClient';
import { formatFileSizeLabel } from '@/lib/chatMediaService';
import {
  EXTERNAL_AI_APPS,
  buildTutorHandoffPrompt,
  copyTextToClipboard,
  openExternalAiApp,
  type ExternalAiAppId,
} from '@/lib/externalAiHandoff';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import {
  TutorAttachmentSheet,
  type TutorAttachmentItem,
} from '@/components/TutorAttachmentSheet';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { ByokAiProvider } from '@/types/komanavi';

const MAX_TUTOR_ATTACHMENTS = 4;
const MAX_TUTOR_MEDIA_BYTES = 12 * 1024 * 1024; // 12MB

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('ファイルの読み込みに失敗しました'));
      }
    };
    reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
    reader.readAsDataURL(blob);
  });
}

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
  isMasterUser?: boolean;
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
  uni, userId, courseCodeOrTitle,
  courseTitle,
  professor,
  evalBreakdown,
  examInfo,
  pastTips,
  reviewComments,
  byokProvider,
  byokApiKey,
  isMasterUser = false,
  tutorialActive = false,
  onNavigateToAiSettings,
}) => {
  const [cachedByokKey, setCachedByokKey] = useState(() => readCachedByokApiKey());
  const [cachedByokProvider, setCachedByokProvider] = useState<ByokAiProvider | null>(() => readCachedByokProvider());

  useEffect(() => {
    const syncByok = () => {
      setCachedByokKey(readCachedByokApiKey());
      setCachedByokProvider(readCachedByokProvider());
    };
    syncByok();
    if (typeof window === 'undefined') return;
    window.addEventListener('komanavi:byok-changed', syncByok);
    window.addEventListener('storage', syncByok);
    return () => {
      window.removeEventListener('komanavi:byok-changed', syncByok);
      window.removeEventListener('storage', syncByok);
    };
  }, []);

  const cleanKey = (byokApiKey ?? '').trim() || cachedByokKey;
  const hasUserApiKey = cleanKey.length > 0;

  // Always-open question input (never collapsible / never closable)
  const [qaInput, setQaInput] = useDraftText(tutorialActive ? '' : 'komanavi.tutor.' + (userId || 'local') + '.' + uni + '.' + courseCodeOrTitle);
  const [qaLoading, setQaLoading] = useState(false);
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);
  const [qaIsError, setQaIsError] = useState(false);
  const [apiKeyGateOpen, setApiKeyGateOpen] = useState(false);
  const [handoffCopied, setHandoffCopied] = useState(false);
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (handoffTimerRef.current) {
        clearTimeout(handoffTimerRef.current);
        handoffTimerRef.current = null;
      }
    };
  }, []);

  const buildCurrentHandoffPrompt = (overrideQuestion?: string): string => {
    const fallbackQ =
      attachments.length > 0
        ? '添付した資料・画像・音声の内容を踏まえ、講義の重要ポイントと試験対策をわかりやすく解説してください。'
        : QUICK_QUESTION_TEMPLATES[0].prompt;
    return buildTutorHandoffPrompt({
      uni,
      courseTitle,
      professor,
      evalBreakdown,
      examInfo,
      pastTips,
      reviewComments,
      question: overrideQuestion ?? qaInput,
      fallbackQuestion: fallbackQ,
      attachmentNames: attachments.map((a) => a.name),
    });
  };

  const showTransientHandoffNotice = (message: string, copiedFlag: boolean) => {
    setHandoffNotice(message);
    setHandoffCopied(copiedFlag);
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    handoffTimerRef.current = setTimeout(() => {
      setHandoffNotice(null);
      setHandoffCopied(false);
      handoffTimerRef.current = null;
    }, 2800);
  };

  const handleCopyPrompt = async () => {
    const prompt = buildCurrentHandoffPrompt();
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      showTransientHandoffNotice(
        attachments.length > 0
          ? 'プロンプトをコピーしました（添付資料はAIアプリ側で追加してください）'
          : 'プロンプトをコピーしました',
        true
      );
    } else {
      showTransientHandoffNotice('コピーできませんでした', false);
    }
  };

  const handleOpenExternalAi = async (appId: ExternalAiAppId) => {
    const prompt = buildCurrentHandoffPrompt();
    const res = await openExternalAiApp(appId, prompt);
    const attachHint =
      attachments.length > 0 ? '・資料はアプリ側で添付してください' : '';
    if (res.copied) {
      const pasteHint = res.app.supportsQueryPrefill
        ? 'クリップボードにもコピー済み'
        : 'そのまま貼り付けて送信';
      showTransientHandoffNotice(
        `${res.app.label}を開きました（${pasteHint}${attachHint}）`,
        true
      );
    } else {
      showTransientHandoffNotice(`${res.app.label}を開きました`, false);
    }
  };

  // Multimodal attachments + Real-time voice recording
  const [attachments, setAttachments] = useState<TutorAttachmentItem[]>([]);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useOverlayLock(apiKeyGateOpen, () => setApiKeyGateOpen(false));

  // Clean up any active recorder & microphone stream on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    };
  }, []);

  // Clear any previous AI output immediately if user removes their API key (outside tutorial/master mode)
  useEffect(() => {
    if (!tutorialActive && !hasUserApiKey && !isMasterUser && qaAnswer !== null) {
      setQaAnswer(null);
    }
  }, [tutorialActive, hasUserApiKey, isMasterUser, qaAnswer]);

  const buildTutorialTutorPreview = (
    question: string,
    attachedMedia: TutorAttachmentItem[] = []
  ): string => {
    const cleanProf =
      professor && professor.trim() && professor.trim() !== '未定' ? `（${professor.trim()}）` : '';
    const cleanEval = evalBreakdown?.trim() || '期末試験・平常点の配点比率';
    const cleanExam = examInfo?.trim() || '筆記試験・レポート課題';
    const tipsLine = pastTips.length > 0 ? pastTips.slice(0, 2).join('・') : '講義レジュメの太字論点と配点比重の高いパート';
    const mediaNote =
      attachedMedia.length > 0
        ? `\n・添付メディア確認 (${attachedMedia.map((m) => m.name).join(', ')}): ノート・資料・音声内のキータームと関連論点を試験対策優先度に紐づけて整理しました。`
        : '';
    if (question.includes('レポート')) {
      return [
        `【${courseTitle}${cleanProf} レポート構成案】`,
        `1. 序論（約15%）: 問題提起と本論で扱う分析軸を2〜3行で明示`,
        `2. 本論（約65%）: ${tipsLine}を根拠に比較・考察（評価基準: ${cleanEval}）`,
        `3. 結論（約20%）: 自説の要約と今後の課題を簡潔に整理${mediaNote}`,
      ].join('\n');
    }
    if (question.includes('減点')) {
      return [
        `【${courseTitle} 減点回避チェック】`,
        `・評価軸（${cleanEval}）に対して記述根拠が不足しないよう定義を冒頭に明記`,
        `・試験/課題形式（${cleanExam}）に合わせ、結論ファースト＋重要用語を正確に配置`,
        `・過去受講生メモ: ${tipsLine}${mediaNote}`,
      ].join('\n');
    }
    return [
      `【${courseTitle}${cleanProf} 試験対策の優先順位】`,
      `① 最優先: ${tipsLine}を中心に基本概念と具体例をセットで整理`,
      `② 配点対策: ${cleanEval} / 形式「${cleanExam}」に合わせた演習を実施`,
      `③ 直前仕上げ: 頻出論点3つの要点を自分の言葉で3行に要約して確認${mediaNote}`,
    ].join('\n');
  };

  const startVoiceRecording = async () => {
    if (recording || qaLoading) return;
    setAttachError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setAttachError('この端末では音声を録音できません');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      );
      const rec = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.start(250);
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = rec;
      setRecording(true);
      setRecordSec(0);
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recordTimerRef.current = setInterval(() => {
        setRecordSec((s) => s + 1);
      }, 1000);
    } catch {
      setAttachError('マイクの許可がないため録音できません');
    }
  };

  const stopVoiceRecording = async (saveAndAsk: boolean) => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const dur = Math.max(1, recordSec);
    setRecording(false);
    setRecordSec(0);

    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    const stream = mediaStreamRef.current;
    mediaStreamRef.current = null;

    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        rec.addEventListener('stop', done, { once: true });
        try {
          rec.stop();
        } catch {
          resolve();
        }
      });
    }
    stream?.getTracks().forEach((t) => t.stop());

    if (!saveAndAsk || audioChunksRef.current.length === 0) {
      audioChunksRef.current = [];
      return;
    }

    const mimeType = rec?.mimeType || audioChunksRef.current[0]?.type || 'audio/webm';
    const blob = new Blob(audioChunksRef.current, { type: mimeType });
    audioChunksRef.current = [];
    if (blob.size > MAX_TUTOR_MEDIA_BYTES) {
      setAttachError('録音サイズが12MBを超えました。短く区切って録音してください');
      return;
    }

    try {
      const dataUrl = await readBlobAsDataUrl(blob);
      const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
      const voiceAtt: TutorAttachmentItem = {
        id: `voice_${Date.now()}`,
        name: `録音ボイス_${dur}s.${ext}`,
        mimeType: mimeType.split(';')[0].trim() || 'audio/webm',
        dataUrl,
        mediaType: 'audio',
        durationSec: dur,
        sizeLabel: formatFileSizeLabel(blob.size),
      };
      const merged = [...attachments, voiceAtt].slice(0, MAX_TUTOR_ATTACHMENTS);
      setAttachments(merged);
      const voiceQuestion =
        qaInput.trim() || 'この録音音声の内容を文字起こしして、重要ポイントをわかりやすく整理・解説してください。';
      await handleAskTutor(voiceQuestion, merged);
    } catch {
      setAttachError('録音を保存できませんでした');
    }
  };

  const handleAskTutor = async (
    overrideQuestion?: string,
    overrideAttachments?: TutorAttachmentItem[]
  ) => {
    const activeAttachments = overrideAttachments ?? attachments;
    const q =
      (overrideQuestion ?? qaInput).trim() ||
      (activeAttachments.length > 0
        ? '添付した画像・資料・音声の内容を踏まえ、講義の重要ポイントと試験対策をわかりやすく解説してください。'
        : '');
    if (qaLoading) return;

    // Prioritize interactive tutorial flow cleanly without redirecting to API settings
    if (tutorialActive) {
      const targetQ = q || QUICK_QUESTION_TEMPLATES[0].prompt;
      setQaIsError(false);
      setQaLoading(true);
      await new Promise((r) => setTimeout(r, 140));
      setQaAnswer(buildTutorialTutorPreview(targetQ, activeAttachments));
      setQaLoading(false);
      return;
    }

    // Strict BYOK Gate outside tutorial (bypassed for master account)
    if (!hasUserApiKey && !isMasterUser) {
      setQaAnswer(null);
      setQaIsError(false);
      setApiKeyGateOpen(true);
      return;
    }

    if (!q) return;

    if (!hasUserApiKey && isMasterUser) {
      setQaIsError(false);
      setQaAnswer(null);
      setQaLoading(true);
      setAttachError(null);
      const tipsContext = pastTips.slice(0, 4).join(' / ');
      const attachmentSummary =
        activeAttachments.length > 0
          ? `\n添付資料: ${activeAttachments.map((a) => `${a.name} (${a.mimeType})`).join(', ')}`
          : '';
      const serverRes = await callMasterTutorServerFallback({
        systemPrompt: `${uni}の講義学習をサポートする大学チューターです。簡潔な箇条書きと論理的な構成で即座に回答してください。`,
        userPrompt:
          `科目: ${courseTitle}（担当: ${professor}）\n` +
          `評価基準: ${evalBreakdown}\n` +
          `試験・課題情報: ${examInfo}\n` +
          (tipsContext ? `対策傾向メモ: ${tipsContext}\n` : '') +
          `${attachmentSummary}\n受講生の質問: ${q}`,
        fastTier: true,
        maxOutputTokens: 1024,
      });
      setQaLoading(false);
      if (serverRes.ok && serverRes.text) {
        setQaAnswer(serverRes.text);
      } else {
        setQaAnswer(buildTutorialTutorPreview(q, activeAttachments));
      }
      if (!overrideQuestion || overrideQuestion === qaInput.trim()) setQaInput('');
      setAttachments([]);
      return;
    }

    const detected = detectByokProviderFromKey(cleanKey);
    const provider: ByokAiProvider = detected ?? byokProvider ?? cachedByokProvider ?? 'gemini';

    setQaIsError(false);
    setQaAnswer(null);
    setQaLoading(true);
    setAttachError(null);
    const tipsContext = pastTips.slice(0, 4).join(' / ');
    const res = await callUserByokAi({
      provider,
      apiKey: cleanKey,
      systemPrompt: `${uni}の講義学習をサポートする大学チューターです。添付された板書・ノート画像・PDF資料・録音音声がある場合は内容も正確に読み取り、簡潔な箇条書きと論理的な構成で回答し、不要な前置きや宣伝は省いてください。`,
      userPrompt:
        `科目: ${courseTitle}（担当: ${professor}）\n` +
        `評価基準: ${evalBreakdown}\n` +
        `試験・課題情報: ${examInfo}\n` +
        (tipsContext ? `対策傾向メモ: ${tipsContext}\n` : '') +
        `\n受講生の質問: ${q}`,
      attachments: activeAttachments.map((att) => ({
        name: att.name,
        mimeType: att.mimeType,
        dataUrl: att.dataUrl,
        mediaType: att.mediaType,
        durationSec: att.durationSec,
      })),
      fastTier: true,
      maxOutputTokens: 1024,
      onDelta: (partialText) => {
        if (partialText) {
          setQaIsError(false);
          setQaAnswer(partialText);
        }
      },
    });
    setQaLoading(false);

    if (res.ok && res.text) {
      setQaIsError(false);
      setQaAnswer(res.text);
      if (!overrideQuestion || overrideQuestion === qaInput.trim()) setQaInput('');
      setAttachments([]);
    } else {
      setQaIsError(true);
      setQaAnswer(
        res.error
          ? `APIエラー: ${res.error}\nマイページの「マイAI API 連携」でAPIキーを確認してください。`
          : 'APIキーで回答を取得できませんでした。設定を確認してください。'
      );
    }
  };

  return (
    <div
      data-tutorial-target="tutorial-my-ai-tutor"
      className="kn-toss-soft-violet-surface rounded-[20px] overflow-hidden"
    >
      {/* Toss AI Aurora Header */}
      <div className="kn-toss-ai-aurora px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 min-w-0">
          <AppIcon name="sparkles" className="w-3.5 h-3.5 text-white shrink-0" />
          <span className="text-[13px] font-extrabold tracking-[-0.01em] text-white whitespace-nowrap">マイAIチューター</span>
        </div>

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
            className="px-2.5 py-1 kn-control bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white whitespace-nowrap shrink-0 inline-flex items-center gap-1 smooth-tap"
          >
            <AppIcon name="key" className="w-3 h-3" />
            <span>{hasUserApiKey ? 'API設定' : 'APIキー設定'}</span>
          </button>
        )}
      </div>

      <div className="p-3.5 space-y-2.5">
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
            className="px-2.5 py-1 kn-control bg-surface-card border border-line-subtle hover:border-line-strong text-[11px] font-semibold text-ink-primary smooth-tap"
          >
            + {tpl.label}
          </button>
        ))}
      </div>

      {/* Pending Media & Voice Attachment Chips */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5 anim-fade">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-surface-card border border-line-subtle text-[11px] text-ink-primary max-w-full"
            >
              {att.mediaType === 'image' ? (
                <Image
                  src={att.dataUrl}
                  alt={att.name}
                  width={28}
                  height={28}
                  unoptimized
                  className="w-7 h-7 rounded-lg object-cover border border-line-subtle shrink-0"
                />
              ) : att.mediaType === 'audio' ? (
                <audio src={att.dataUrl} controls preload="metadata" className="h-7 max-w-[165px]" />
              ) : (
                <AppIcon name="paperclip" className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
              )}
              <span className="truncate max-w-[120px] font-semibold">
                {att.mediaType === 'audio' && att.durationSec ? `録音 ${att.durationSec}s` : att.name}
              </span>
              {att.sizeLabel && att.mediaType !== 'audio' && (
                <span className="text-[11px] text-ink-secondary shrink-0">{att.sizeLabel}</span>
              )}
              <button
                type="button"
                aria-label={`${att.name}を削除`}
                onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                className="w-4 h-4 rounded-full bg-surface-subtle hover:bg-[#E5E8EB] text-ink-secondary text-[11px] flex items-center justify-center shrink-0"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {attachError && (
        <div role="alert" className="text-[11px] font-semibold text-[#BC1B2A] px-1">
          {attachError}
        </div>
      )}

      {/* Always-Open DM-Style Multimodal Search / Question Input Bar */}
      {recording ? (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[24px] bg-surface-card border border-[#F04452]/40">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F04452] kn-live-breathe shrink-0" />
            <span className="font-num text-[12px] font-bold text-ink-primary truncate">録音中 {recordSec}s</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void stopVoiceRecording(false)}
              className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] border border-line-subtle text-[11px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => void stopVoiceRecording(true)}
              aria-label="録音を完了してAIに質問"
              className="w-8 h-8 rounded-full bg-[#191F28] text-[#FFFFFF] flex items-center justify-center smooth-tap"
            >
              <svg className="w-[15px] h-[15px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-[24px] bg-surface-card border border-line-subtle focus-within:border-brand">
          <button
            type="button"
            disabled={qaLoading}
            onClick={() => setAttachSheetOpen(true)}
            aria-label="ギャラリー・ファイル・メモを添付"
            className="w-7 h-7 rounded-full bg-surface-subtle hover:bg-[#E5E8EB] border border-line-subtle text-ink-primary flex items-center justify-center shrink-0 disabled:opacity-45 smooth-tap"
          >
            <svg className="w-[15px] h-[15px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>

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
            placeholder="講義内容・画像・音声で質問..."
            className="flex-1 min-w-0 bg-transparent px-1 py-1 text-xs text-ink-primary placeholder:text-ink-secondary outline-none"
          />

          <button
            type="button"
            disabled={qaLoading}
            onClick={() => void startVoiceRecording()}
            aria-label="音声を録音"
            className="w-7 h-7 rounded-full bg-surface-subtle hover:bg-[#E5E8EB] border border-line-subtle text-ink-primary flex items-center justify-center shrink-0 disabled:opacity-45 smooth-tap"
          >
            <svg className="w-[14.5px] h-[14.5px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          </button>

          <button
            type="button"
            data-tutorial-target="tutorial-ai-tutor-run"
            disabled={qaLoading}
            onClick={() => {
              if (!hasUserApiKey && !tutorialActive && !isMasterUser) {
                setQaAnswer(null);
                setApiKeyGateOpen(true);
                return;
              }
              const defaultPrompt =
                attachments.length > 0
                  ? '添付した画像・資料・音声の内容を踏まえ、講義の重要ポイントと試験対策をわかりやすく解説してください。'
                  : QUICK_QUESTION_TEMPLATES[0].prompt;
              void handleAskTutor(qaInput.trim() || defaultPrompt);
            }}
            className="px-3 py-1.5 kn-control bg-brand hover:bg-brand-hover text-white text-[11px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
          >
            {qaLoading ? '応答中' : '質問する'}
          </button>
        </div>
      )}

      {/* External AI App Redirect & Prompt Copy Strip (Works without API key) */}
      <div className="pt-2 border-t border-line-subtle space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-ink-secondary">
            自分のAIアプリで聞く
          </span>
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="px-2.5 py-1 kn-control bg-surface-card border border-line-subtle hover:border-line-strong text-[11px] font-semibold text-ink-primary inline-flex items-center gap-1 shrink-0 smooth-tap"
          >
            <AppIcon name={handoffCopied ? 'check' : 'copy'} className="w-3 h-3" />
            <span>{handoffCopied ? 'コピー済み' : 'プロンプトコピー'}</span>
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {EXTERNAL_AI_APPS.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => void handleOpenExternalAi(app.id)}
              className="py-1.5 px-1.5 kn-control bg-surface-card border border-line-subtle hover:border-line-strong text-[11px] font-semibold text-ink-primary inline-flex items-center justify-center gap-1 min-w-0 smooth-tap"
            >
              <span className="truncate">{app.label}</span>
              <AppIcon name="externalLink" className="w-2.5 h-2.5 text-ink-secondary shrink-0" />
            </button>
          ))}
        </div>

        {handoffNotice && (
          <div role="status" aria-live="polite" className="text-[11px] font-medium text-ink-secondary px-0.5 leading-snug">
            {handoffNotice}
          </div>
        )}
      </div>

      {(hasUserApiKey || tutorialActive || isMasterUser) && (qaLoading || qaAnswer) && (
        <div className="kn-chat-grid-bg rounded-2xl p-3 anim-fade">
          {qaLoading && !qaAnswer ? (
            <div
              role="status"
              aria-live="polite"
              aria-label="回答を生成中"
              className="kn-chat-peer inline-flex items-center gap-2 rounded-2xl rounded-tl-md px-3.5 py-2.5"
            >
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 rounded-full border-2 border-[var(--kn-brand)] border-t-transparent animate-spin shrink-0"
              />
              <span className="text-[12.5px] font-semibold text-ink-secondary">
                回答を作成しています
              </span>
            </div>
          ) : (
            <div className="kn-chat-peer rounded-2xl rounded-tl-md p-3 text-[15px] leading-relaxed whitespace-pre-line space-y-2">
              <div>{qaAnswer}</div>
              {qaIsError && onNavigateToAiSettings && (
                <button
                  type="button"
                  onClick={onNavigateToAiSettings}
                  className="inline-flex items-center gap-1 px-2.5 py-1 kn-control bg-surface-subtle border border-line-subtle text-[11px] font-bold text-ink-primary smooth-tap"
                >
                  API設定を確認する ›
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <TutorAttachmentSheet
        userId={userId}
        open={attachSheetOpen}
        maxCount={MAX_TUTOR_ATTACHMENTS}
        currentCount={attachments.length}
        courseContext={{ courseTitle, professor, evalBreakdown, examInfo }}
        onAddAttachments={(items) => {
          setAttachError(null);
          setAttachments((prev) => [...prev, ...items].slice(0, MAX_TUTOR_ATTACHMENTS));
        }}
        onClose={() => setAttachSheetOpen(false)}
      />

      {/* Strict BYOK Registration Redirect Modal */}
      {apiKeyGateOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-[140] flex items-center justify-center p-5">
            <div
              onClick={() => setApiKeyGateOpen(false)}
              className="absolute inset-0 bg-[#191F28]/45 anim-fade"
            />
            <div className="relative w-full max-w-[340px] bg-[#FFFFFF] rounded-3xl border border-line-subtle p-5 shadow-xl anim-pop space-y-3 text-center">
              <div className="w-10 h-10 rounded-2xl bg-surface-subtle border border-line-subtle mx-auto flex items-center justify-center text-ink-primary">
                <AppIcon name="key" className="w-5 h-5" />
              </div>
              <h3 className="text-[15px] font-bold text-ink-primary">APIキーが未登録です</h3>
              <p className="text-[12px] text-[var(--kn-text-muted)] leading-relaxed">
                アプリ内で回答するにはAPIキー登録が必要です。登録なしでもChatGPT・Gemini等にそのまま開けます。
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyGateOpen(false);
                    void handleOpenExternalAi('chatgpt');
                  }}
                  className="py-2 px-2 rounded-xl bg-surface-subtle border border-line-subtle text-[11px] font-bold text-ink-primary inline-flex items-center justify-center gap-1 smooth-tap"
                >
                  <span>ChatGPT</span>
                  <AppIcon name="externalLink" className="w-2.5 h-2.5 text-ink-secondary" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyGateOpen(false);
                    void handleOpenExternalAi('gemini');
                  }}
                  className="py-2 px-2 rounded-xl bg-surface-subtle border border-line-subtle text-[11px] font-bold text-ink-primary inline-flex items-center justify-center gap-1 smooth-tap"
                >
                  <span>Gemini</span>
                  <AppIcon name="externalLink" className="w-2.5 h-2.5 text-ink-secondary" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyGateOpen(false);
                    void handleCopyPrompt();
                  }}
                  className="py-2 px-2 rounded-xl bg-surface-subtle border border-line-subtle text-[11px] font-bold text-ink-primary inline-flex items-center justify-center gap-1 smooth-tap"
                >
                  <AppIcon name="copy" className="w-3 h-3 text-ink-secondary" />
                  <span>コピー</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setApiKeyGateOpen(false)}
                  className="py-2.5 rounded-2xl bg-surface-subtle border border-line-subtle text-[12px] font-semibold text-[var(--kn-text-muted)] smooth-tap"
                >
                  とじる
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyGateOpen(false);
                    onNavigateToAiSettings?.();
                  }}
                  className="py-2.5 rounded-2xl bg-[#191F28] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                >
                  API登録ページへ ›
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
      </div>
    </div>
  );
};
