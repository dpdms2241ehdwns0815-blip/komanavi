import { buildOpenAiUserContent } from './aiPromptService';
import type { ByokAiProvider } from '@/types/komanavi';
import type { ByokMediaAttachment } from './aiClientConstants';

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

function buildGeminiUserParts(
  userPrompt: string,
  attachments: ByokMediaAttachment[]
): Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> {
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
    textNotes.length > 0 ? `${userPrompt}\n\n${textNotes.join('\n\n')}` : userPrompt;

  return [{ text: combinedGeminiPrompt }, ...geminiInlineParts];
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
      const userContent = await buildOpenAiUserContent(
        params.userPrompt,
        attachments,
        key,
        timeoutMs,
        fetchWithTimeout
      );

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

    const geminiUserParts = buildGeminiUserParts(params.userPrompt, attachments);

    const res = await postGeminiWithFallback(
      key,
      {
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [
          {
            parts: geminiUserParts,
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


