import { logStructured } from './structuredLog.ts';

export const GEMINI_FLASH_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

export const GEMINI_ULTRAFAST_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

export const GEMINI_BYOK_UPGRADE_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

function withFastThinkingConfig(
  model: string,
  payload: Record<string, unknown>,
  fastTier: boolean
): Record<string, unknown> {
  if (!fastTier) return payload;
  const gen =
    payload.generationConfig && typeof payload.generationConfig === 'object'
      ? (payload.generationConfig as Record<string, unknown>)
      : {};
  const thinkingCfg = model.startsWith('gemini-2.5')
    ? { thinkingBudget: 0 }
    : { thinkingLevel: 'MINIMAL' };
  return {
    ...payload,
    generationConfig: {
      ...gen,
      thinkingConfig: thinkingCfg,
    },
  };
}

function isGeminiAuthError(status: number, errorText: string): boolean {
  if (status === 401 || status === 403) return true;
  if (status === 400) {
    return /api[_\s-]?key|API_KEY_INVALID|invalid.*key|permission_denied|unauthenticated/i.test(errorText);
  }
  return false;
}

function safeGeminiErrorCode(status: number, errorText: string): string {
  if (status === 401 || status === 403 || /api[_\s-]?key|API_KEY_INVALID|invalid.*key/i.test(errorText)) {
    return 'API_KEY_INVALID';
  }
  if (/permission_denied|unauthenticated/i.test(errorText)) return 'PERMISSION_DENIED';
  if (status === 429) return 'RESOURCE_EXHAUSTED';
  if (status === 404) return 'MODEL_NOT_FOUND';
  if (status === 503) return 'PROVIDER_UNAVAILABLE';
  return status === 400 ? 'PROVIDER_REQUEST_REJECTED' : 'PROVIDER_ERROR';
}

export async function fetchGeminiGenerateContent(
  apiKey: string,
  payload: Record<string, unknown>,
  preferredModels?: string[],
  options?: {
    fastTier?: boolean;
    strictModelList?: boolean;
    fallbackOn404?: boolean;
    fallbackModels?: string[];
    retryTransient?: boolean;
    timeoutMs?: number;
  }
): Promise<{
  ok: boolean;
  status: number;
  model: string;
  json: Record<string, unknown>;
  errorText?: string;
  isAuthError?: boolean;
  fallbackUsed?: boolean;
}> {
  const fastTier = Boolean(options?.fastTier);
  const baseList = fastTier ? GEMINI_ULTRAFAST_MODELS : GEMINI_FLASH_MODELS;
  const primary = options?.strictModelList
    ? Array.from(new Set((preferredModels && preferredModels.length > 0 ? preferredModels : baseList).filter(Boolean)))
    : Array.from(new Set([...(preferredModels ?? []), ...baseList].filter(Boolean)));
  const candidates = Array.from(new Set([...primary, ...(options?.fallbackModels ?? [])].filter(Boolean)));

  let lastStatus = 500;
  let lastError = 'Gemini request failed';
  let lastModel = candidates[0] ?? baseList[0];
  const timeoutMs = options?.timeoutMs ?? 25000;
  const maxPasses = options?.retryTransient ? 2 : 1;

  for (let pass = 0; pass < maxPasses; pass++) {
    if (pass > 0) {
      await new Promise((resolve) => setTimeout(resolve, 650 * pass));
    }
    let sawTransient = false;

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      lastModel = model;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const requestBody = withFastThinkingConfig(model, payload, fastTier);
        let resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(requestBody),
            signal: controller.signal,
          }
        );

        if (resp.ok) {
          const json = (await resp.json()) as Record<string, unknown>;
          return { ok: true, status: resp.status, model, json, fallbackUsed: i > 0 || pass > 0 };
        }

        lastStatus = resp.status;
        lastError = await resp.text();
        if (isGeminiAuthError(resp.status, lastError)) {
          return {
            ok: false,
            status: resp.status,
            model,
            json: {},
            errorText: safeGeminiErrorCode(resp.status, lastError),
            isAuthError: true,
          };
        }
        if (resp.status === 400 && fastTier && /thinking/i.test(lastError)) {
          resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
              },
              body: JSON.stringify(payload),
              signal: controller.signal,
            }
          );
          if (resp.ok) {
            const json = (await resp.json()) as Record<string, unknown>;
            return { ok: true, status: resp.status, model, json, fallbackUsed: i > 0 || pass > 0 };
          }
          lastStatus = resp.status;
          lastError = await resp.text();
        }
        if (resp.status === 400) {
          logStructured('warn', 'gemini_request_rejected', {
            requestType: 'gemini_generate',
            httpStatus: resp.status,
            errorCode: 'PROVIDER_REQUEST_REJECTED',
            outcome: 'fallback',
            count: 1,
          });
          continue;
        }
        if (resp.status === 404) {
          if (options?.fallbackOn404) continue;
          break;
        }
        if ([429, 500, 502, 503, 504].includes(resp.status)) {
          sawTransient = true;
          continue;
        }
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (err instanceof DOMException && err.name === 'AbortError') {
          lastStatus = 504;
          lastError = 'Gemini request timed out';
          sawTransient = true;
        } else {
          lastError = msg;
        }
        continue;
      } finally {
        clearTimeout(timer);
      }
    }

    if (!sawTransient) break;
  }

  return {
    ok: false,
    status: lastStatus,
    model: lastModel,
    json: {},
    errorText: safeGeminiErrorCode(lastStatus, lastError),
  };
}
