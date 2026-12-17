

import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { extractCoursesArrayFromJsonText } from './timetableMatcherCore';
import {
  classifyQualityTier,
  evaluateCacheWriteGuard,
  extractEdgeFunctionError,
  type BillingSource,
  type QualityTier,
} from '@/lib/aiModelPolicy';
import { buildGuestAiHeaders } from './guestSession';
import type { ByokAiProvider } from '@/types/komanavi';

export const GEMINI_FREE_KEY_URL = 'https://aistudio.google.com/apikey';
export interface ByokAiCapabilityItem {
  id: string;
  title: string;
  summary: string;
  advantage: string;
}

export function detectByokProviderFromKey(key: string): ByokAiProvider | null {
  const k = key.trim();
  if (!k) return null;
  if (k.startsWith('sk-')) return 'openai';
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return 'gemini';
  return null;
}

export function readCachedByokApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.localStorage.getItem('komanavi_byok_api_key')?.trim() ||
      window.localStorage.getItem('komanavi_byok_gemini_key')?.trim() ||
      ''
    );
  } catch {
    return '';
  }
}

export function readCachedByokProvider(): ByokAiProvider | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('komanavi_byok_provider')?.trim();
    return raw === 'gemini' || raw === 'openai' ? raw : null;
  } catch {
    return null;
  }
}

const CLIENT_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
] as const;

// Ultrafast Gemini Vision/text order: 3.1 / 3.5 flash-lite (minimal thinking) with flash fallback
const FAST_GEMINI_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
] as const;

// In-memory per-key working model & 404 skip caches so repeated tutor turns never stall on dead models
const preferredGeminiModelCache = new Map<string, string>();
const unavailableGeminiModels = new Map<string, Set<string>>();

function getGeminiKeyCacheScope(apiKey: string, fastTier: boolean): string {
  return `${apiKey.slice(0, 12)}:${fastTier ? 'fast' : 'std'}`;
}

function getOrderedGeminiModels(apiKey: string, fastTier: boolean): string[] {
  const base: readonly string[] = fastTier ? FAST_GEMINI_MODELS : CLIENT_GEMINI_MODELS;
  const scope = getGeminiKeyCacheScope(apiKey, fastTier);
  const preferred = preferredGeminiModelCache.get(scope);
  const dead = unavailableGeminiModels.get(scope);
  const filtered = base.filter((m) => !dead?.has(m));
  const pool = filtered.length > 0 ? filtered : [...base];
  if (preferred && pool.includes(preferred)) {
    return [preferred, ...pool.filter((m) => m !== preferred)];
  }
  return pool;
}

function extractGeminiCandidateText(json: Record<string, unknown> | undefined): string {
  const geminiJson = json as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
  } | undefined;
  const candidateParts = geminiJson?.candidates?.[0]?.content?.parts ?? [];
  const nonThoughtText = candidateParts
    .filter((p) => !p?.thought && typeof p?.text === 'string')
    .map((p) => p.text)
    .join('');
  if (nonThoughtText) return nonThoughtText;
  return candidateParts
    .map((p) => (p?.thought ? '' : typeof p?.text === 'string' ? p.text : ''))
    .join('');
}

function isInvalidApiKeyError(status: number, msg: string): boolean {
  if (status === 401 || status === 403) return true;
  return /API_KEY_INVALID|API key not valid|invalid api key/i.test(msg);
}

function buildModelPayload(
  model: string,
  payload: Record<string, unknown>,
  fastTier: boolean
): Record<string, unknown> {
  if (!fastTier) return payload;
  const baseGen =
    payload.generationConfig && typeof payload.generationConfig === 'object'
      ? (payload.generationConfig as Record<string, unknown>)
      : {};
  const thinkingConfig = model.startsWith('gemini-2.5')
    ? { thinkingBudget: 0 }
    : { thinkingLevel: 'MINIMAL' };
  return {
    ...payload,
    generationConfig: {
      ...baseGen,
      thinkingConfig,
    },
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 28000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readGeminiSseStream(
  resp: Response,
  onDelta: (accumulatedText: string) => void
): Promise<{ text: string; lastJson?: Record<string, unknown> }> {
  const reader = resp.body?.getReader();
  if (!reader) {
    throw new Error('SSE_READER_UNAVAILABLE');
  }
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';
  let lastJson: Record<string, unknown> | undefined;

  const handleEventBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/);
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const rawPayload = dataLines.join('\n').trim();
    if (!rawPayload || rawPayload === '[DONE]') return;
    try {
      const parsed = JSON.parse(rawPayload) as Record<string, unknown>;
      lastJson = parsed;
      const chunkText = extractGeminiCandidateText(parsed);
      if (chunkText) {
        accumulated += chunkText;
        onDelta(accumulated);
      }
    } catch {
      // Ignore partial / heartbeat SSE frames
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? '';
      for (const ev of events) {
        handleEventBlock(ev);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      handleEventBlock(buffer);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  return { text: accumulated.trim(), lastJson };
}

async function readOpenAiSseStream(
  resp: Response,
  onDelta: (accumulatedText: string) => void
): Promise<string> {
  const reader = resp.body?.getReader();
  if (!reader) {
    throw new Error('SSE_READER_UNAVAILABLE');
  }
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';

  const handleLine = (line: string) => {
    if (!line.startsWith('data:')) return;
    const raw = line.slice(5).trim();
    if (!raw || raw === '[DONE]') return;
    try {
      const parsed = JSON.parse(raw) as {
        choices?: Array<{ delta?: { content?: string } }>;
      };
      const delta = parsed.choices?.[0]?.delta?.content;
      if (typeof delta === 'string' && delta.length > 0) {
        accumulated += delta;
        onDelta(accumulated);
      }
    } catch {
      // Ignore incomplete JSON frames
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) handleLine(line);
    }
    if (buffer.trim()) handleLine(buffer);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  return accumulated.trim();
}

async function postGeminiWithFallback(
  apiKey: string,
  payload: Record<string, unknown>,
  fastTier = false,
  timeoutOverrideMs?: number,
  onDelta?: (accumulatedText: string) => void
): Promise<{ ok: boolean; json?: Record<string, unknown>; model?: string; error?: string }> {
  let lastError = 'Gemini APIから有効な応答を取得できませんでした';
  const scope = getGeminiKeyCacheScope(apiKey, fastTier);
  const models = getOrderedGeminiModels(apiKey, fastTier);

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const timeoutMs = timeoutOverrideMs ?? (fastTier ? (i === 0 ? 7500 : 6500) : 28000);
    const canStream = Boolean(onDelta);
    const buildUrl = (streaming: boolean) =>
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${
        streaming ? 'streamGenerateContent?alt=sse' : 'generateContent'
      }`;

    try {
      const requestBody = buildModelPayload(model, payload, fastTier);
      let resp = await fetchWithTimeout(
        buildUrl(canStream),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(requestBody),
        },
        timeoutMs
      );

      if (resp.ok) {
        if (canStream && onDelta && typeof resp.body?.getReader === 'function') {
          const streamed = await readGeminiSseStream(resp, onDelta);
          if (streamed.text) {
            preferredGeminiModelCache.set(scope, model);
          }
          if (!streamed.text && !(streamed.lastJson as { promptFeedback?: { blockReason?: string } } | undefined)?.promptFeedback?.blockReason) {
            lastError = 'Gemini APIから有効な応答を取得できませんでした';
            continue;
          }
          return {
            ok: true,
            model,
            json: {
              ...(streamed.lastJson ?? {}),
              candidates: [
                {
                  content: {
                    parts: streamed.text ? [{ text: streamed.text }] : [],
                  },
                },
              ],
            },
          };
        }
        const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (extractGeminiCandidateText(json).trim()) {
          preferredGeminiModelCache.set(scope, model);
        }
        return { ok: true, json, model };
      }

      const errJson = (await resp.json().catch(() => ({}))) as Record<string, unknown> & {
        error?: { message?: string };
      };
      lastError = errJson.error?.message ?? `Gemini HTTP ${resp.status}`;

      if (resp.status === 400 && fastTier && /thinking/i.test(lastError)) {
        resp = await fetchWithTimeout(
          buildUrl(canStream),
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(payload),
          },
          timeoutMs
        );
        if (resp.ok) {
          if (canStream && onDelta && typeof resp.body?.getReader === 'function') {
            const streamed = await readGeminiSseStream(resp, onDelta);
            preferredGeminiModelCache.set(scope, model);
            return {
              ok: true,
              model,
              json: {
                ...(streamed.lastJson ?? {}),
                candidates: [
                  {
                    content: {
                      parts: streamed.text ? [{ text: streamed.text }] : [],
                    },
                  },
                ],
              },
            };
          }
          const retryJson = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
          preferredGeminiModelCache.set(scope, model);
          return { ok: true, json: retryJson, model };
        }
        const retryErrJson = (await resp.json().catch(() => ({}))) as Record<string, unknown> & {
          error?: { message?: string };
        };
        lastError = retryErrJson.error?.message ?? `Gemini HTTP ${resp.status}`;
      }

      if (resp.status === 404) {
        let deadSet = unavailableGeminiModels.get(scope);
        if (!deadSet) {
          deadSet = new Set<string>();
          unavailableGeminiModels.set(scope, deadSet);
        }
        deadSet.add(model);
      }
      if (isInvalidApiKeyError(resp.status, lastError)) {
        break;
      }
      if ([400, 404, 429, 500, 502, 503, 504].includes(resp.status)) continue;
      break;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = '応答がタイムアウトしました。もう一度お試しください';
      } else {
        lastError = err instanceof Error ? err.message : 'ネットワーク接続に失敗しました';
      }
    }
  }
  return { ok: false, error: lastError };
}

export interface ByokMediaAttachment {
  name: string;
  mimeType: string;
  dataUrl: string;
  mediaType: 'image' | 'audio' | 'video' | 'file';
  durationSec?: number;
}

function parseDataUrlParts(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = dataUrl.match(/^data:([^;,]+)(?:;[^;,=]+=[^;,]+)*;base64,([\s\S]+)$/);
  if (!m) return null;
  return { mimeType: m[1].toLowerCase(), base64: m[2].replace(/\s+/g, '') };
}

function decodeBase64Utf8Preview(base64: string, maxChars = 12000): string | null {
  try {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    if (!decoded) return null;
    return decoded.length > maxChars ? `${decoded.slice(0, maxChars)}\n...(以下省略)` : decoded;
  } catch {
    return null;
  }
}

function isPlainTextAttachment(mimeType: string, name: string): boolean {
  const lower = name.toLowerCase();
  return (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    /\.(txt|md|csv|json)$/.test(lower)
  );
}

async function transcribeOpenAiAudio(
  apiKey: string,
  att: ByokMediaAttachment,
  timeoutMs: number
): Promise<string | null> {
  const parsed = parseDataUrlParts(att.dataUrl);
  if (!parsed) return null;
  try {
    const bin = atob(parsed.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: parsed.mimeType });
    const form = new FormData();
    form.append('file', blob, att.name || 'voice.webm');
    form.append('model', 'whisper-1');
    form.append('language', 'ja');
    const resp = await fetchWithTimeout(
      'https://api.openai.com/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      },
      timeoutMs
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as { text?: string };
    return json.text?.trim() || null;
  } catch {
    return null;
  }
}

export async function callUserByokAi(params: {
  provider: ByokAiProvider;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  attachments?: ByokMediaAttachment[];
  jsonMode?: boolean;
  fastTier?: boolean;
  maxOutputTokens?: number;
  onDelta?: (accumulatedText: string) => void;
}): Promise<{ ok: boolean; text?: string; modelUsed?: string; error?: string }> {
  const key = params.apiKey.trim();
  if (!key) {
    return { ok: false, error: 'APIキーが未設定です。マイページ → AI API連携から設定できます。' };
  }

  const attachments = params.attachments ?? [];
  const hasAttachments = attachments.length > 0;
  const timeoutMs = hasAttachments ? 24000 : params.fastTier ? 8000 : 22000;

  try {
    if (params.provider === 'openai') {
      const promptExtras: string[] = [];
      const imageParts: Array<{ type: 'image_url'; image_url: { url: string } }> = [];

      for (const att of attachments) {
        const parsed = parseDataUrlParts(att.dataUrl);
        if (att.mediaType === 'image' && parsed?.mimeType.startsWith('image/')) {
          imageParts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
        } else if (att.mediaType === 'audio') {
          const transcript = await transcribeOpenAiAudio(key, att, timeoutMs);
          if (transcript) {
            promptExtras.push(`【録音音声文字起こし (${att.name})】\n${transcript}`);
          } else {
            promptExtras.push(`【音声添付: ${att.name}（音声認識を取得できなかったため、質問文の範囲で回答してください）】`);
          }
        } else if (parsed && isPlainTextAttachment(parsed.mimeType, att.name)) {
          const textBody = decodeBase64Utf8Preview(parsed.base64);
          promptExtras.push(
            textBody
              ? `【添付テキスト (${att.name})】\n${textBody}`
              : `【添付ファイル: ${att.name}】`
          );
        } else {
          promptExtras.push(
            `【添付ファイル: ${att.name} (${att.mimeType}) ※OpenAI APIではPDF/動画の直接読取非対応のため、必要な箇所はテキスト入力または画像化してお試しください】`
          );
        }
      }

      const combinedPrompt =
        promptExtras.length > 0
          ? `${params.userPrompt}\n\n${promptExtras.join('\n\n')}`
          : params.userPrompt;

      const userContent =
        imageParts.length > 0
          ? [{ type: 'text', text: combinedPrompt }, ...imageParts]
          : combinedPrompt;

      const canStreamOpenAi = Boolean(params.onDelta && !params.jsonMode);
      const resp = await fetchWithTimeout(
        'https://api.openai.com/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            ...(params.jsonMode ? { response_format: { type: 'json_object' } } : {}),
            ...(params.maxOutputTokens ? { max_tokens: params.maxOutputTokens } : {}),
            ...(canStreamOpenAi ? { stream: true } : {}),
            messages: [
              { role: 'system', content: params.systemPrompt },
              { role: 'user', content: userContent },
            ],
            temperature: 0.35,
          }),
        },
        timeoutMs
      );
      if (resp.ok && canStreamOpenAi && params.onDelta && typeof resp.body?.getReader === 'function') {
        const streamedText = await readOpenAiSseStream(resp, params.onDelta);
        if (streamedText) {
          return { ok: true, text: streamedText, modelUsed: 'OpenAI GPT-4o-mini' };
        }
      }
      const json = (await resp.json().catch(() => ({}))) as {
        choices?: { message?: { content?: string } }[];
        error?: { message?: string };
      };
      const text = json.choices?.[0]?.message?.content?.trim();
      if (resp.ok && text) return { ok: true, text, modelUsed: 'OpenAI GPT-4o-mini' };
      return { ok: false, error: json.error?.message ?? `OpenAI HTTP ${resp.status} から有効な応答を取得できませんでした` };
    }

    const geminiInlineParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
    const textNotes: string[] = [];

    for (const att of attachments) {
      const parsed = parseDataUrlParts(att.dataUrl);
      if (!parsed) continue;
      if (
        parsed.mimeType.startsWith('image/') ||
        parsed.mimeType.startsWith('audio/') ||
        parsed.mimeType.startsWith('video/') ||
        parsed.mimeType === 'application/pdf'
      ) {
        geminiInlineParts.push({
          inlineData: { mimeType: parsed.mimeType, data: parsed.base64 },
        });
      } else if (isPlainTextAttachment(parsed.mimeType, att.name)) {
        const textBody = decodeBase64Utf8Preview(parsed.base64);
        if (textBody) textNotes.push(`【添付ファイル (${att.name})】\n${textBody}`);
      } else {
        textNotes.push(`【添付ファイル: ${att.name} (${parsed.mimeType})】`);
      }
    }

    const combinedGeminiPrompt =
      textNotes.length > 0 ? `${params.userPrompt}\n\n${textNotes.join('\n\n')}` : params.userPrompt;

    const res = await postGeminiWithFallback(
      key,
      {
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [
          {
            parts: [{ text: combinedGeminiPrompt }, ...geminiInlineParts],
          },
        ],
        generationConfig: {
          temperature: 0.35,
          ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
          ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      },
      Boolean(params.fastTier),
      hasAttachments ? timeoutMs : undefined,
      !params.jsonMode ? params.onDelta : undefined
    );
    const geminiJson = res.json as {
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
      promptFeedback?: { blockReason?: string };
    } | undefined;
    const candidateParts = geminiJson?.candidates?.[0]?.content?.parts ?? [];
    const nonThoughtText = candidateParts
      .filter((p) => !p?.thought && typeof p?.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
    const fallbackPartText = candidateParts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();
    const text = nonThoughtText || fallbackPartText;
    if (res.ok && text) {
      return {
        ok: true,
        text,
        modelUsed: res.model ?? (params.fastTier ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen'),
      };
    }
    const blockReason = geminiJson?.promptFeedback?.blockReason;
    return {
      ok: false,
      error:
        res.error ??
        (blockReason
          ? `安全フィルタ(${blockReason})により応答が制限されました`
          : 'Gemini APIから有効な応答を取得できませんでした'),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: '応答がタイムアウトしました。もう一度お試しください' };
    }
    return { ok: false, error: err instanceof Error ? err.message : 'ネットワーク接続に失敗しました' };
  }
}

/**
 * Hybrid AI Generation Routing:
 * 1) If user has registered their own Gemini or ChatGPT API key -> generate & publish via USER key.
 * 2) Otherwise -> generate & publish via App Default Gemini API / Supabase `crawl-syllabus-tips`.
 */
export async function generateWithPreferredAi(params: {
  userProvider?: ByokAiProvider;
  userApiKey?: string;
  userKey?: string;
  forceAppBuiltIn?: boolean;
  systemPrompt: string;
  userPrompt: string;
  fastTier?: boolean;
  maxOutputTokens?: number;
}): Promise<{
  ok: boolean;
  text?: string;
  source: 'user-byok' | 'app-gemini' | 'local-fallback';
  attributionLabel: string;
  error?: string;
}> {
  const userKey = params.forceAppBuiltIn ? '' : (params.userApiKey ?? params.userKey ?? '').trim();
  let byokError: string | undefined;

  // 1) User BYOK API key first
  if (userKey) {
    const provider = params.userProvider ?? detectByokProviderFromKey(userKey) ?? 'gemini';
    const res = await callUserByokAi({
      provider,
      apiKey: userKey,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      fastTier: params.fastTier,
      maxOutputTokens: params.maxOutputTokens,
    });
    if (res.ok && res.text) {
      return {
        ok: true,
        text: res.text,
        source: 'user-byok',
        attributionLabel: `${provider === 'openai' ? 'ユーザー登録ChatGPT' : 'ユーザー登録Gemini'} API`,
      };
    }
    // Never silently fall back to server billing when user explicitly provided a BYOK key
    return {
      ok: false,
      source: 'local-fallback',
      attributionLabel: 'APIキーエラー',
      error: res.error ?? 'ご自身のAPIキーでのAI呼び出しに失敗しました（運営サーバー枠への切替は行われません）',
    };
  }

  // Supabase Edge Function (`course-ai-tips` mode: tutor_prompt) for authenticated members AND guests
  if (isSupabaseConfigured && supabase) {
    try {
      const guestHeaders = await buildGuestAiHeaders({ client: supabase, requireTurnstile: true });
      const invokePromise = supabase.functions.invoke('course-ai-tips', {
        body: {
          mode: 'tutor_prompt',
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          fastTier: Boolean(params.fastTier),
          maxOutputTokens: params.maxOutputTokens,
        },
        ...(Object.keys(guestHeaders).length > 0 ? { headers: guestHeaders } : {}),
      });
      const edgeRes = params.fastTier
        ? await Promise.race([
            invokePromise,
            new Promise<{ data: null; error: Error }>((resolve) =>
              setTimeout(() => resolve({ data: null, error: new Error('FAST_EDGE_TIMEOUT') }), 4500)
            ),
          ])
        : await invokePromise;
      const { data, error } = edgeRes;
      const payload = data as { ok?: boolean; text?: string; error?: string } | null;
      if (!error && payload?.ok && payload.text) {
        return {
          ok: true,
          text: payload.text,
          source: 'app-gemini',
          attributionLabel: byokError ? 'Gemini API（自動切替）' : 'Gemini API',
        };
      }
      if (payload?.error) {
        byokError = payload.error;
      }
    } catch {
      // continue to local fallback
    }
  }

  return {
    ok: false,
    source: 'local-fallback',
    attributionLabel: '講義データ要約',
    error: byokError,
  };
}

/**
 * Dedicated server tutor invocation ONLY for verified master email accounts when
 * no personal BYOK API key is registered. Never used for regular users.
 */
export async function callMasterTutorServerFallback(params: {
  systemPrompt: string;
  userPrompt: string;
  fastTier?: boolean;
  maxOutputTokens?: number;
}): Promise<{ ok: boolean; text?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false };
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (process.env.NEXT_PUBLIC_DISABLE_ADMIN === 'true' || !sess.session?.access_token || sess.session.user?.app_metadata?.role !== 'admin') {
      return { ok: false };
    }
    const { data, error } = await supabase.functions.invoke('course-ai-tips', {
      body: {
        mode: 'tutor_prompt',
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        fastTier: Boolean(params.fastTier),
        maxOutputTokens: params.maxOutputTokens,
      },
    });
    const payload = data as { ok?: boolean; text?: string } | null;
    if (!error && payload?.ok && payload.text) {
      return { ok: true, text: payload.text };
    }
  } catch {
    // caller falls back locally
  }
  return { ok: false };
}

export interface LiveCourseAiTipsResponse {
  ok: boolean;
  source?: 'cache' | 'syllabus' | 'rag_reviews' | 'batch_warmup' | 'pending';
  modelUsed?: string;
  qualityTier?: QualityTier;
  cached?: boolean;
  upgraded?: boolean;
  billingSource?: BillingSource;
  alreadyUpgraded?: boolean;
  summaryJp?: string;
  tags?: string[];
  aiStudyTips?: string[];
  sampleReview?: string;
  copyrightSafeNotice?: string;
  lastAiSyncedAt?: string;
  errorCode?: string;
  error?: string;
}

export const EIGHT_AI_TIP_HEADERS = [
  '① 【出題構成・配点解剖】',
  '② 【頻出論点・過去問傾向】',
  '③ 【持込ルール・準備テンプレ】',
  '④ 【成績評価・出席・小課題のリアル】',
  '⑤ 【教授の攻略プロファイル】',
  '⑥ 【S/A+狙い vs 単位防衛(C) 2ルート戦略】',
  '⑦ 【楽単・鬼単の境界線】',
  '⑧ 【指定教科書・参考文献の必要性】',
] as const;

export function splitAiTipHeading(tip: string): { heading: string | null; body: string } {
  const m = tip.match(/^([①-⑧1-8][.)]?\s*【[^】]+】)\s*([\s\S]*)$/);
  if (m) return { heading: m[1].trim(), body: m[2].trim() };
  const m2 = tip.match(/^([①-⑧1-8][.)]?\s*\[[^\]]+\])\s*([\s\S]*)$/);
  if (m2) return { heading: m2[1].trim(), body: m2[2].trim() };
  return { heading: null, body: tip };
}

const COURSE_TIPS_CACHE_KEY = 'komanavi_course_ai_tips_v1';

export interface PersistedCourseAiTipEntry {
  summaryJp: string;
  tags: string[];
  aiStudyTips: string[];
  sampleReview?: string;
  attribution: string;
  source: 'user-byok' | 'app-gemini';
  modelName?: string;
  qualityTier?: QualityTier;
  updatedAt: string;
}

export function buildCourseAiCacheKey(universityName: string, courseCode: string): string {
  return `${universityName.trim()}::${courseCode.trim()}`;
}

export function loadSavedCourseAiTipsCache(): Record<string, PersistedCourseAiTipEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(COURSE_TIPS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PersistedCourseAiTipEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCourseAiTipToLocalCache(
  universityName: string,
  courseCode: string,
  entry: PersistedCourseAiTipEntry
): void {
  if (typeof window === 'undefined' || !courseCode.trim()) return;
  try {
    const map = loadSavedCourseAiTipsCache();
    const cacheKey = buildCourseAiCacheKey(universityName, courseCode);
    const existing = map[cacheKey];
    const resolvedQualityTier = entry.qualityTier ?? classifyQualityTier(entry.modelName);
    const guard = evaluateCacheWriteGuard({
      existingStatus: existing ? 'ready' : null,
      existingModelName: existing?.modelName ?? (existing?.qualityTier === 'high' ? 'gemini-4-hydrogen' : undefined),
      newModelName: entry.modelName ?? (resolvedQualityTier === 'high' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite'),
    });
    if (!guard.allowWrite) return;
    map[cacheKey] = {
      ...entry,
      qualityTier: resolvedQualityTier,
    };
    window.localStorage.setItem(COURSE_TIPS_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function buildStructuredFallbackEightTips(params: {
  universityName: string;
  courseTitle: string;
  professor: string;
  evalBreakdown: string;
  examInfo?: string;
  attendancePolicy?: string;
  tags?: string[];
}): string[] {
  const evalStr = params.evalBreakdown || '公開シラバス準拠';
  const examStr = params.examInfo || '期末試験・レポート中心';
  const attStr = params.attendancePolicy || 'シラバス記載の出席要件に準拠';
  const tagHint = (params.tags ?? []).slice(0, 3).join('・') || '標準構成';
  return [
    `① 【出題構成・配点解剖】${params.courseTitle}の評価配分は「${evalStr}」です。配点比重の大きい項目へ学習時間を優先配分することが得点安定の近道です。`,
    `② 【頻出論点・過去問傾向】「${examStr}」形式に合わせて、配布レジュメの太字キーワードと章末まとめを中心に頻出テーマを構造化して整理しておきましょう。`,
    `③ 【持込ルール・準備テンプレ】${examStr.includes('持込') || (params.tags ?? []).some((t) => t.includes('持込')) ? '持込条件（六法・自筆ノート・印刷可否）を事前確認し、条文・概念索引シートを1枚作成すると本番で迷いません。' : '持込不可の場合は基本定義・具体例・対比表の3点セットを前日までに暗記カード化するのが有効です。'}`,
    `④ 【成績評価・出席・小課題のリアル】出席基準は「${attStr}」です。小テストやリアクション提出がある場合は1回の未提出がGPAに直結するため締切管理を徹底してください。`,
    `⑤ 【教授の攻略プロファイル】${params.professor}先生の講義は「${tagHint}」の傾向があります。講義内で繰り返し強調される論点・参考事例をメモしておくと記述問題で高評価を得やすくなります。`,
    `⑥ 【S/A+狙い vs 単位防衛(C) 2ルート戦略】S/A+狙いは一次資料の論理比較と結論の明確化、単位防衛(C)狙いは出席・課題の満点維持＋基礎用語の取りこぼしゼロを徹底します。`,
    `⑦ 【楽単・鬼単の境界線】課題・試験の負荷は評価配分(${evalStr})に比例します。試験100%型は一発勝負リスクに備え2週間前着手、平常点型は毎回の出席確保が境界線です。`,
    `⑧ 【指定教科書・参考文献の必要性】初回講義の配布資料・シラバス指定欄を確認し、講義スライド中心なら図書館参考書・レジュメ併用で十分対応可能です。`,
  ];
}

export async function fetchLiveCourseAiTips(
  courseId?: string,
  forceRefreshOrOptions:
    | boolean
    | { forceRefresh?: boolean; upgrade?: boolean; byokGeminiKey?: string } = false,
  userKey?: string,
  courseLookup?: {
    universityId?: string;
    courseCode?: string;
    courseMeta?: {
      universityName: string;
      courseTitle: string;
      professor: string;
      evalBreakdown: string;
      examInfo?: string;
      attendancePolicy?: string;
    };
  }
): Promise<LiveCourseAiTipsResponse> {
  if (!isSupabaseConfigured || !supabase || (!courseId && !courseLookup?.courseCode && !courseLookup?.courseMeta)) {
    return { ok: false, error: 'Supabase設定または講義識別情報が不足しています' };
  }

  const opts =
    typeof forceRefreshOrOptions === 'boolean'
      ? { forceRefresh: forceRefreshOrOptions, upgrade: false }
      : forceRefreshOrOptions;
  // Shared course AI summaries/tips strictly use the Application Built-in API (never personal BYOK keys).
  void userKey;

  let needGuestTurnstile = Boolean(opts.forceRefresh);
  for (let attempt = 0; attempt < 3; attempt++) {
    const guestHeaders = await buildGuestAiHeaders({
      client: supabase,
      requireTurnstile: needGuestTurnstile,
    });
    const { data, error } = await supabase.functions.invoke('course-ai-tips', {
      body: {
        courseId,
        universityId: courseLookup?.universityId,
        courseCode: courseLookup?.courseCode,
        courseMeta: courseLookup?.courseMeta,
        forceRefresh: Boolean(opts.forceRefresh) && attempt === 0,
        upgrade: false,
      },
      ...(Object.keys(guestHeaders).length > 0 ? { headers: guestHeaders } : {}),
    });

    if (error) {
      const parsedErr = await extractEdgeFunctionError(error, data);
      if (
        !needGuestTurnstile &&
        attempt === 0 &&
        (parsedErr.errorCode === 'TURNSTILE_TOKEN_MISSING' ||
          parsedErr.errorCode === 'TURNSTILE_VERIFICATION_FAILED')
      ) {
        needGuestTurnstile = true;
        continue;
      }
      return { ok: false, ...parsedErr };
    }

    const payload = data as {
      source?: LiveCourseAiTipsResponse['source'];
      modelUsed?: string;
      qualityTier?: QualityTier;
      cached?: boolean;
      upgraded?: boolean;
      billingSource?: BillingSource;
      alreadyUpgraded?: boolean;
      errorCode?: string;
      error?: string;
      data?: {
        summary_jp?: string;
        tags?: string[];
        ai_study_tips?: string[];
        sample_review?: string | null;
        model_name?: string;
        copyright_safe_notice?: string;
        last_ai_synced_at?: string;
      };
    } | null;

    if (payload?.errorCode || payload?.error) {
      return {
        ok: false,
        ...(await extractEdgeFunctionError(null, payload)),
      };
    }

    if (payload?.source === 'pending') {
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }

    const tips = payload?.data?.ai_study_tips;
    if (Array.isArray(tips) && tips.length > 0) {
      const resolvedModel = payload?.modelUsed ?? payload?.data?.model_name ?? 'gemini-3.1-flash-lite';
      const qualityTier = payload?.qualityTier ?? classifyQualityTier(resolvedModel);
      return {
        ok: true,
        source: payload?.source ?? 'cache',
        modelUsed: resolvedModel,
        qualityTier,
        cached: payload?.cached ?? payload?.source === 'cache',
        upgraded: Boolean(payload?.upgraded),
        billingSource: payload?.billingSource ?? (payload?.source === 'cache' ? 'cache' : 'server'),
        alreadyUpgraded: payload?.alreadyUpgraded,
        summaryJp: payload?.data?.summary_jp,
        tags: Array.isArray(payload?.data?.tags) ? payload.data.tags : undefined,
        aiStudyTips: tips,
        sampleReview: payload?.data?.sample_review ?? undefined,
        copyrightSafeNotice: payload?.data?.copyright_safe_notice,
        lastAiSyncedAt: payload?.data?.last_ai_synced_at,
      };
    }

    return { ok: false, error: payload?.error ?? 'AI対策データが空で返却されました' };
  }

  return { ok: false, source: 'pending', error: '別リクエストがAI対策を生成中です。数秒後に再度お試しください。' };
}

export async function generateAndPublishCourseTips(params: {
  courseId?: string;
  universityId?: string;
  courseCode?: string;
  forceRefresh?: boolean;
  upgrade?: boolean;
  universityName: string;
  courseTitle: string;
  professor: string;
  evalBreakdown: string;
  examInfo?: string;
  attendancePolicy?: string;
  tags?: string[];
  summaryJp?: string;
  userProvider?: ByokAiProvider;
  userApiKey?: string;
}): Promise<{
  tips: string[];
  attribution: string;
  source: 'user-byok' | 'app-gemini' | 'local-fallback';
  summaryJp?: string;
  tags?: string[];
  sampleReview?: string;
  modelName?: string;
  qualityTier?: QualityTier;
  cached?: boolean;
  upgraded?: boolean;
  billingSource?: BillingSource;
  alreadyUpgraded?: boolean;
  cacheSource?: string;
  errorCode?: string;
  error?: string;
}> {
  const codeKey = params.courseCode ?? params.courseTitle;

  // 0) Local cache hit (skip on explicit refresh)
  if (!params.forceRefresh) {
    const cachedMap = loadSavedCourseAiTipsCache();
    const cached = cachedMap[buildCourseAiCacheKey(params.universityName, codeKey)];
    if (cached && Array.isArray(cached.aiStudyTips) && cached.aiStudyTips.length === 8) {
      return {
        tips: cached.aiStudyTips,
        attribution: cached.attribution,
        source: cached.source,
        summaryJp: cached.summaryJp,
        tags: cached.tags,
        sampleReview: cached.sampleReview,
        modelName: cached.modelName,
        qualityTier: cached.qualityTier ?? classifyQualityTier(cached.modelName),
        cached: true,
        upgraded: false,
        billingSource: 'cache',
        cacheSource: 'local-permanent-cache',
      };
    }
  }

  // 1) Official Supabase Edge Function (`course-ai-tips`) — supports both members (10/day) & guests (cache free / 5/day live)
  if (
    isSupabaseConfigured &&
    supabase &&
    (params.courseId || params.courseCode || params.courseTitle)
  ) {
    {
      const live = await fetchLiveCourseAiTips(
        params.courseId,
        {
          forceRefresh: Boolean(params.forceRefresh),
          upgrade: false,
        },
        undefined,
        {
          universityId: params.universityId,
          courseCode: params.courseCode,
          courseMeta: {
            universityName: params.universityName,
            courseTitle: params.courseTitle,
            professor: params.professor,
            evalBreakdown: params.evalBreakdown,
            examInfo: params.examInfo,
            attendancePolicy: params.attendancePolicy,
          },
        }
      );

      if (live.ok && live.aiStudyTips && live.aiStudyTips.length >= 8) {
        const cacheLabel = live.cached ? 'キャッシュ取得' : 'AI生成';
        const attribution = `公式シラバスAI分析 · ${cacheLabel} (${live.aiStudyTips.length}項目)`;
        saveCourseAiTipToLocalCache(params.universityName, codeKey, {
          summaryJp: live.summaryJp ?? params.summaryJp ?? '',
          tags: live.tags ?? params.tags ?? [],
          aiStudyTips: live.aiStudyTips,
          sampleReview: live.sampleReview,
          attribution,
          source: 'app-gemini',
          modelName: live.modelUsed,
          qualityTier: live.qualityTier ?? classifyQualityTier(live.modelUsed),
          updatedAt: new Date().toISOString(),
        });
        return {
          tips: live.aiStudyTips,
          attribution,
          source: 'app-gemini',
          summaryJp: live.summaryJp,
          tags: live.tags,
          sampleReview: live.sampleReview,
          modelName: live.modelUsed,
          qualityTier: live.qualityTier ?? classifyQualityTier(live.modelUsed),
          cached: live.cached,
          upgraded: false,
          billingSource: live.billingSource ?? (live.cached ? 'cache' : 'server'),
          alreadyUpgraded: live.alreadyUpgraded,
          cacheSource: live.source,
        };
      }

      if (live.errorCode === 'DAILY_LIMIT_EXCEEDED') {
        return {
          tips: buildStructuredFallbackEightTips(params),
          attribution: live.error ?? 'AI呼び出しエラー',
          source: 'local-fallback',
          errorCode: live.errorCode,
          error: live.error,
        };
      }
    }
  }

  // Structured 8-item syllabus fallback (never drops below 8 items; does not overwrite permanent AI cache)
  return {
    tips: buildStructuredFallbackEightTips(params),
    attribution: '公開シラバス8項目構成サマリー',
    source: 'local-fallback',
  };
}

export { extractCoursesArrayFromJsonText };

export type ByokExclusiveToolId =
  | 'mock_exam'
  | 'report_blueprint'
  | 'seven_day_plan'
  | 'professor_deep_qa';

export interface ByokExclusiveToolDef {
  id: ByokExclusiveToolId;
  icon: string;
  label: string;
  shortDesc: string;
}

export const USER_BYOK_EXCLUSIVE_TOOLS: ByokExclusiveToolDef[] = [
  {
    id: 'mock_exam',
    icon: 'target',
    label: '予想問題ドリル5問',
    shortDesc: 'シラバス準拠の予想問題と採点ポイントを生成',
  },
  {
    id: 'report_blueprint',
    icon: 'note',
    label: 'レポート構成設計',
    shortDesc: '序論・本論・結論の論理構成と減点回避リスト',
  },
  {
    id: 'seven_day_plan',
    icon: 'calendar',
    label: '7日間試験逆算プラン',
    shortDesc: '評価比率に合わせた日別スケジュールを作成',
  },
  {
    id: 'professor_deep_qa',
    icon: 'search',
    label: 'A+攻略・深掘りQ&A',
    shortDesc: '高評価のコツ・頻出論点・F回避ラインを整理',
  },
];

/**
 * Executes User-API-Exclusive AI content tools.
 * Strictly requires a user-registered Gemini or OpenAI API key to incentivize BYOK onboarding.
 */
export async function runUserByokExclusiveTool(params: {
  toolId: ByokExclusiveToolId;
  provider: ByokAiProvider;
  apiKey: string;
  universityName: string;
  courseTitle: string;
  professor: string;
  evalBreakdown: string;
  examInfo: string;
  summaryJp: string;
}): Promise<{ ok: boolean; text?: string; modelUsed?: string; error?: string }> {
  const key = params.apiKey.trim();
  if (!key) {
    return { ok: false, error: 'マイページで自分のGemini / ChatGPT APIキーを登録すると利用できます。' };
  }

  const systemPrompt =
    'あなたは日本の大学生向け履修・試験対策の専門チューターです。著作権を侵害せず（実在過去問の原文転載は行わず）、公開シラバスと学術構造に基づいて簡潔で実践的な日本語ガイドを作成してください。';

  const contextBlock = [
    `大学: ${params.universityName}`,
    `講義名: ${params.courseTitle}`,
    `担当教員: ${params.professor}`,
    `評価基準: ${params.evalBreakdown}`,
    `試験形式: ${params.examInfo}`,
    `講義概要: ${params.summaryJp}`,
  ].join('\n');

  const promptByTool: Record<ByokExclusiveToolId, string> = {
    mock_exam: `${contextBlock}\n\n上記シラバスに基づき、理解度確認用のオリジナル予想問題5問と、各問の簡潔な解答ポイントを作成してください。`,
    report_blueprint: `${contextBlock}\n\n上記講義のレポート課題向けに、高評価を狙う「序論・本論・結論」の構成テンプレート、論点チェックリスト、減点回避ポイントをまとめてください。`,
    seven_day_plan: `${contextBlock}\n\n試験7日前から当日までの逆算学習プラン（Day 1〜Day 7）を、評価比率の高い項目を優先して作成してください。`,
    professor_deep_qa: `${contextBlock}\n\nこの講義でA+・S評価を取るための攻略法、F評価を避ける最低ライン、履修生がよくつまずくポイントQ&Aを3つ作成してください。`,
  };

  return callUserByokAi({
    provider: params.provider,
    apiKey: key,
    systemPrompt,
    userPrompt: promptByTool[params.toolId],
  });
}

export interface ExamPlannerCourseInput {
  id?: string;
  name: string;
  credits: number;
  grade: string;
  actualGrade?: string;
  absences: number;
  examInfo: string;
  evalBreakdown?: string;
}

/**
 * Generates an all-course exam countdown plan via user BYOK key,
 * Supabase Edge Function `course-ai-tips` (mode: 'exam_planner'), or local structured fallback.
 */
export async function runPlanExamPlanner(params: {
  provider?: ByokAiProvider;
  apiKey?: string;
  uni: string;
  activePlan: string;
  daysLeft?: number;
  courses: ExamPlannerCourseInput[];
}): Promise<{ ok: boolean; text: string; attributionLabel: string }> {
  const daysLeft = Math.max(1, Math.min(30, params.daysLeft ?? 7));
  const listText = params.courses
    .map(
      (c, i) =>
        `${i + 1}. ${c.name} (${c.credits}単位 / 目標:${c.grade}${
          c.actualGrade ? `・確定:${c.actualGrade}` : ''
        } / 欠席:${c.absences}回 / 評価:${c.evalBreakdown ?? c.examInfo} / 試験:${c.examInfo})`
    )
    .join('\n');

  const userKey = (params.apiKey ?? '').trim();
  if (userKey) {
    const provider = params.provider ?? detectByokProviderFromKey(userKey) ?? 'gemini';
    const res = await callUserByokAi({
      provider,
      apiKey: userKey,
      systemPrompt:
        'あなたは日本の大学生向け履修・試験対策コーチです。全科目の単位比重・欠席リスク・試験形式を踏まえて現実的な日本語の日別プランを作成してください。',
      userPrompt: `${params.uni} Plan ${params.activePlan}（試験まで残り${daysLeft}日間想定）:\n${listText}\n\n1) 優先度ランキング(落単リスク・単位比重順) 2) 残り${daysLeft}日間の時間配分・持込準備チェックリスト を箇条書きで簡潔に出力してください。`,
    });
    if (res.ok && res.text) {
      return {
        ok: true,
        text: res.text,
        attributionLabel: `${provider === 'openai' ? 'ユーザー登録ChatGPT' : 'ユーザー登録Gemini'} API`,
      };
    }
    return {
      ok: false,
      text: res.error ?? 'ご自身のAPIキーでの試験対策プラン生成に失敗しました（運営サーバー枠への切替は行われません）',
      attributionLabel: 'APIキーエラー',
    };
  }

  // Try existing Edge Function mode: 'exam_planner' with R2 courseMetas fallback
  const uuidCourseIds = params.courses
    .map((c) => c.id)
    .filter((id): id is string => Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)));
  const courseMetas = params.courses.slice(0, 20).map((c) => ({
    id: c.id,
    title: c.name,
    credits: c.credits,
    eval_breakdown: c.evalBreakdown ?? c.examInfo,
    exam_info: c.examInfo,
  }));
  if (isSupabaseConfigured && supabase && (uuidCourseIds.length > 0 || courseMetas.length > 0)) {
    try {
      const guestHeaders = await buildGuestAiHeaders({ client: supabase, requireTurnstile: true });
      const { data, error } = await supabase.functions.invoke('course-ai-tips', {
        body: {
          mode: 'exam_planner',
          courseIds: uuidCourseIds,
          courseMetas,
          daysLeft,
        },
        ...(Object.keys(guestHeaders).length > 0 ? { headers: guestHeaders } : {}),
      });
      const plan = (data as {
        data?: {
          strategySummaryJp?: string;
          dailyPlan?: Array<{ dayLabel?: string; focusCourses?: string[]; tasks?: string[]; carryInChecklist?: string[] }>;
        };
      } | null)?.data;
      if (!error && plan?.strategySummaryJp) {
        const lines = [plan.strategySummaryJp];
        for (const day of plan.dailyPlan ?? []) {
          lines.push(
            `■ ${day.dayLabel ?? ''} [${(day.focusCourses ?? []).join('・')}]`,
            ...(day.tasks ?? []).map((t) => `  ・${t}`),
            ...(day.carryInChecklist && day.carryInChecklist.length > 0
              ? [`  持込準備: ${day.carryInChecklist.join(' / ')}`]
              : [])
          );
        }
        return {
          ok: true,
          text: lines.join('\n'),
          attributionLabel: '公式Gemini API · 試験逆算プラン',
        };
      }
    } catch {
      // Fallback to tutor_prompt / structured plan
    }
  }

  const aiFallback = await generateWithPreferredAi({
    userProvider: params.provider,
    userApiKey: userKey,
    systemPrompt:
      '日本の大学生向け試験対策コーチとして、全科目の試験負担と欠席リスクを比較した7日間逆算プランを簡潔に出力してください。',
    userPrompt: `${params.uni} Plan ${params.activePlan}の全科目:\n${listText}\n優先順位と今日すぐやるべき3ステップを日本語で提示してください。`,
  });
  if (aiFallback.ok && aiFallback.text) {
    return { ok: true, text: aiFallback.text, attributionLabel: aiFallback.attributionLabel };
  }

  // Offline structured priority plan
  const sorted = [...params.courses].sort((a, b) => b.absences - a.absences || b.credits - a.credits);
  const priorityLines = sorted.slice(0, 4).map((c, idx) => {
    const risk = c.absences >= 3 ? '[欠席警戒]' : '標準';
    return `${idx + 1}. ${c.name} (${c.credits}単位 · ${risk} · ${c.examInfo})`;
  });
  return {
    ok: true,
    attributionLabel: '講義データ整理 · 試験逆算プラン',
    text: [
      `【Plan ${params.activePlan} 優先度ベスト4】`,
      ...priorityLines,
      `・まず「100%期末試験/欠席3回以上」の科目から過去問論点とレジュメ太字語句を25分×2セットで先行着手するのが最も安全です。`,
    ].join('\n'),
  };
}

/**
 * Generates a 1-minute lecture summary + 3 practice quiz questions from text or notebook photo (BYOK exclusive).
 */
export async function runNoteSummaryAndQuizWithByok(params: {
  provider: ByokAiProvider;
  apiKey: string;
  courseTitle: string;
  noteText: string;
  imageDataUrl?: string | null;
}): Promise<{ ok: boolean; text?: string; modelUsed?: string; error?: string }> {
  const key = params.apiKey.trim();
  if (!key) {
    return {
      ok: false,
      error: 'この機能はマイページ →「マイAI API 連携」で自分のGeminiまたはChatGPT APIキーを登録すると利用できます。',
    };
  }

  const prompt = `科目「${params.courseTitle}」の講義ノート・資料をもとに、100%日本語で以下を作成してください：
1) 【1分要点サマリー】重要概念3点
2) 【予想小テスト3問】（各問の下に簡潔な解答ポイント付き）
${params.noteText.trim() ? `\n【講義ノート・文字情報】\n${params.noteText.trim()}` : ''}`;

  if (params.imageDataUrl) {
    const match = params.imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return { ok: false, error: '画像データの形式を読み込めませんでした。' };
    try {
      if (params.provider === 'openai') {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: prompt },
                  { type: 'image_url', image_url: { url: params.imageDataUrl } },
                ],
              },
            ],
            temperature: 0.35,
          }),
        });
        const json = (await resp.json()) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
        const text = json.choices?.[0]?.message?.content?.trim();
        return text ? { ok: true, text, modelUsed: 'OpenAI GPT-4o-mini Vision' } : { ok: false, error: json.error?.message ?? '画像解析に失敗しました' };
      }

      const res = await postGeminiWithFallback(key, {
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType: match[1], data: match[2] } },
            ],
          },
        ],
      });
      const json = res.json as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } } | undefined;
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text
        ? { ok: true, text, modelUsed: res.model ?? 'Gemini 3 Flash Vision' }
        : { ok: false, error: res.error ?? json?.error?.message ?? '画像解析に失敗しました' };
    } catch {
      return { ok: false, error: '通信エラーが発生しました' };
    }
  }

  if (!params.noteText.trim()) {
    return { ok: false, error: 'ノート文章を入力するか、写真を選択してください。' };
  }

  return callUserByokAi({
    provider: params.provider,
    apiKey: key,
    systemPrompt: '日本の大学生向けに講義資料をわかりやすく構造化し、予想クイズを作成する学習コーチです。',
    userPrompt: prompt,
  });
}
