import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';

export type ExternalAiAppId = 'chatgpt' | 'gemini' | 'claude' | 'perplexity';

export interface ExternalAiAppSpec {
  id: ExternalAiAppId;
  label: string;
  baseUrl: string;
  supportsQueryPrefill: boolean;
  queryParam?: string;
}

export const EXTERNAL_AI_APPS: readonly ExternalAiAppSpec[] = [
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    baseUrl: 'https://chatgpt.com/',
    supportsQueryPrefill: true,
    queryParam: 'q',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    baseUrl: 'https://gemini.google.com/app',
    supportsQueryPrefill: false,
  },
  {
    id: 'claude',
    label: 'Claude',
    baseUrl: 'https://claude.ai/new',
    supportsQueryPrefill: true,
    queryParam: 'q',
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    baseUrl: 'https://www.perplexity.ai/search/new',
    supportsQueryPrefill: true,
    queryParam: 'q',
  },
] as const;

export interface TutorHandoffPromptInput {
  uni: string;
  courseTitle: string;
  professor: string;
  evalBreakdown?: string;
  examInfo?: string;
  pastTips?: readonly string[];
  reviewComments?: readonly string[];
  question?: string;
  fallbackQuestion?: string;
  attachmentNames?: readonly string[];
}

const DEFAULT_HANDOFF_QUESTION =
  '評価配分と出題傾向を踏まえ、今から最優先で対策すべき論点と学習順序を教えてください。';

const MAX_ENCODED_URL_LENGTH = 1900;

function cleanLine(value: string | undefined | null, maxLen = 200): string {
  const normalized = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen - 1)}…` : normalized;
}

/**
 * Builds a structured, copy-ready prompt for handing off a course question
 * from My AI Tutor to the user's own AI app (ChatGPT, Gemini, Claude, Perplexity).
 */
export function buildTutorHandoffPrompt(input: TutorHandoffPromptInput): string {
  const uni = cleanLine(input.uni, 60) || '大学';
  const courseTitle = cleanLine(input.courseTitle, 120) || '講義';
  const professor = cleanLine(input.professor, 80);
  const evalBreakdown = cleanLine(input.evalBreakdown, 220);
  const examInfo = cleanLine(input.examInfo, 220);

  const tips = (input.pastTips ?? [])
    .map((t) => cleanLine(t, 160))
    .filter(Boolean)
    .slice(0, 4);

  const reviews = (input.reviewComments ?? [])
    .map((r) => cleanLine(r, 140))
    .filter(Boolean)
    .slice(0, 2);

  const attachmentNames = (input.attachmentNames ?? [])
    .map((n) => cleanLine(n, 80))
    .filter(Boolean)
    .slice(0, 4);

  const question =
    cleanLine(input.question, 600) ||
    cleanLine(input.fallbackQuestion, 600) ||
    DEFAULT_HANDOFF_QUESTION;

  const lines: string[] = [
    `あなたは${uni}の講義学習をサポートする大学チューターです。簡潔な箇条書きと論理的な構成で回答してください。`,
    '',
    '【講義情報】',
    professor ? `・科目: ${courseTitle}（担当: ${professor}）` : `・科目: ${courseTitle}`,
  ];

  if (evalBreakdown) {
    lines.push(`・評価基準: ${evalBreakdown}`);
  }
  if (examInfo && examInfo !== evalBreakdown) {
    lines.push(`・試験・課題情報: ${examInfo}`);
  }
  if (tips.length > 0) {
    lines.push(`・対策メモ: ${tips.join(' / ')}`);
  }
  if (reviews.length > 0) {
    lines.push(`・受講生レビュー抜粋: ${reviews.join(' / ')}`);
  }
  if (attachmentNames.length > 0) {
    lines.push(`・参考資料（手動添付予定）: ${attachmentNames.join(', ')}`);
  }

  lines.push('', '【質問】', question);

  return lines.join('\n');
}

export function getExternalAiAppSpec(appId: ExternalAiAppId): ExternalAiAppSpec {
  return EXTERNAL_AI_APPS.find((app) => app.id === appId) ?? EXTERNAL_AI_APPS[0];
}

/**
 * Builds an HTTPS launch URL for the chosen external AI app.
 * Uses `?q=` query prefill when supported and caps total encoded length safely.
 */
export function buildExternalAiAppUrl(appId: ExternalAiAppId, prompt: string): string {
  const spec = getExternalAiAppSpec(appId);
  const trimmedPrompt = prompt.trim();
  if (!spec.supportsQueryPrefill || !spec.queryParam || !trimmedPrompt) {
    return spec.baseUrl;
  }

  const prefix = `${spec.baseUrl}?${spec.queryParam}=`;
  const maxEncodedPayload = Math.max(200, MAX_ENCODED_URL_LENGTH - prefix.length);

  let candidate = trimmedPrompt;
  let encoded = encodeURIComponent(candidate);
  if (encoded.length > maxEncodedPayload) {
    // Shrink cleanly by character slice until URL fits within safe browser/intent limits
    let hi = candidate.length;
    let lo = 1;
    let best = candidate.slice(0, 1);
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const slice = `${candidate.slice(0, mid)}…`;
      if (encodeURIComponent(slice).length <= maxEncodedPayload) {
        best = slice;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    candidate = best;
    encoded = encodeURIComponent(candidate);
  }

  return `${prefix}${encoded}`;
}

/**
 * Writes text to the OS clipboard on Capacitor native or Web browsers.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (Capacitor.isNativePlatform()) {
      await Clipboard.write({ string: text });
      return true;
    }
  } catch {
    // Fall through to Web Clipboard API / legacy fallback
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Copies the full prompt to clipboard first, then opens the chosen external AI app/web URL
 * without mutating `window.location.href`.
 */
export async function openExternalAiApp(
  appId: ExternalAiAppId,
  prompt: string
): Promise<{ copied: boolean; opened: boolean; url: string; app: ExternalAiAppSpec }> {
  const app = getExternalAiAppSpec(appId);
  const url = buildExternalAiAppUrl(appId, prompt);
  const isNative = Capacitor.isNativePlatform();

  if (isNative) {
    // On Android/iOS, finish writing to clipboard while the app is still in foreground
    const copied = await copyTextToClipboard(prompt);
    const opened =
      typeof window !== 'undefined' && typeof window.open === 'function'
        ? (window.open(url, '_blank', 'noopener,noreferrer'), true)
        : false;
    return { copied, opened, url, app };
  }

  // On Web/Mobile Safari, open in the same synchronous user-gesture tick to avoid popup blocking
  const copyPromise = copyTextToClipboard(prompt);
  const opened =
    typeof window !== 'undefined' && typeof window.open === 'function'
      ? (window.open(url, '_blank', 'noopener,noreferrer'), true)
      : false;
  const copied = await copyPromise;
  return { copied, opened, url, app };
}
