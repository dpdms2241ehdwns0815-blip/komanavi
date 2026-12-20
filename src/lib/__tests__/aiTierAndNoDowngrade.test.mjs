import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BYOK_DAILY_LIMIT_GUIDANCE_JP,
  buildCourseAiTipsInvokeHeaders,
  classifyInternalTier as classifyClientInternalTier,
  classifyQualityTier,
  evaluateCacheWriteGuard as evaluateClientWriteGuard,
  extractEdgeFunctionError,
  isGeminiByokKeyLike,
  readLocalByokGeminiKey,
} from '../aiModelPolicy.ts';
import {
  buildCourseTipsResponseMeta,
  classifyByokGeminiError,
  classifyInternalTier as classifyEdgeInternalTier,
  evaluateCacheWriteGuard as evaluateEdgeWriteGuard,
  toPublicQualityTier,
} from '../../../supabase/functions/_shared/aiPolicy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

test('Tier classification: TIER_2 (high) vs TIER_1 (standard) matches across client & Edge', () => {
  const tier2Models = [
    'gemini-4-hydrogen',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
    'gemini-3.1-pro-preview',
    'gemini-3.1-pro',
  ];
  for (const model of tier2Models) {
    assert.equal(classifyClientInternalTier(model), 'TIER_2', `client internal tier for ${model}`);
    assert.equal(classifyEdgeInternalTier(model), 'TIER_2', `edge internal tier for ${model}`);
    assert.equal(classifyQualityTier(model), 'high', `client quality tier for ${model}`);
    assert.equal(toPublicQualityTier(model), 'high', `edge quality tier for ${model}`);
  }

  const tier1Models = [
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-4-neon',
    'unknown-legacy-model',
    '',
    null,
    undefined,
  ];
  for (const model of tier1Models) {
    assert.equal(classifyClientInternalTier(model), 'TIER_1', `client internal tier for ${String(model)}`);
    assert.equal(classifyEdgeInternalTier(model), 'TIER_1', `edge internal tier for ${String(model)}`);
    assert.equal(classifyQualityTier(model), 'standard', `client quality tier for ${String(model)}`);
    assert.equal(toPublicQualityTier(model), 'standard', `edge quality tier for ${String(model)}`);
  }
});

test('No-Downgrade write guard: protects TIER_2 and skips TIER_1 BYOK fallback overwrite', () => {
  for (const guardFn of [evaluateClientWriteGuard, evaluateEdgeWriteGuard]) {
    // 1. TIER_2 ready cache must NEVER be overwritten by TIER_1
    const blockDowngrade = guardFn({
      existingStatus: 'ready',
      existingModelName: 'gemini-4-hydrogen',
      newModelName: 'gemini-3.1-flash-lite',
    });
    assert.equal(blockDowngrade.allowWrite, false);
    assert.equal(blockDowngrade.reason, 'no_downgrade_tier2_protected');

    // 2. TIER_1 ready cache CAN be upgraded to TIER_2
    const allowUpgrade = guardFn({
      existingStatus: 'ready',
      existingModelName: 'gemini-3.1-flash-lite',
      newModelName: 'gemini-4-hydrogen',
    });
    assert.equal(allowUpgrade.allowWrite, true);
    assert.equal(allowUpgrade.reason, 'tier_upgrade_or_refresh');

    // 3. Existing ready TIER_1 cache must NOT be overwritten when BYOK fell back to gemini-3.5-flash-lite
    const skipFallback = guardFn({
      existingStatus: 'ready',
      existingModelName: 'gemini-3.1-flash-lite',
      newModelName: 'gemini-3.5-flash-lite',
      isFallbackResult: true,
    });
    assert.equal(skipFallback.allowWrite, false);
    assert.equal(skipFallback.reason, 'skip_tier1_fallback_overwrite');

    // 4. Empty / stale cache allows writing even fallback TIER_1 result
    const allowWhenEmpty = guardFn({
      existingStatus: null,
      existingModelName: null,
      newModelName: 'gemini-3.5-flash-lite',
      isFallbackResult: true,
    });
    assert.equal(allowWhenEmpty.allowWrite, true);
    assert.equal(allowWhenEmpty.reason, 'no_ready_cache');
  }
});

test('BYOK header forwarding attaches x-byok-gemini-key only for valid Gemini keys', () => {
  const validKey = 'AIzaSyDemoValidKey1234567890abcd';
  const validAqKey = 'AQ.DemoValidKey1234567890_abcdefg';
  const openAiKey = 'sk-proj-demoOpenAiKey1234567890';

  assert.equal(isGeminiByokKeyLike(validKey), true);
  assert.equal(isGeminiByokKeyLike(validAqKey), true);
  assert.equal(isGeminiByokKeyLike(openAiKey), false);
  assert.equal(isGeminiByokKeyLike('short'), false);

  assert.deepEqual(buildCourseAiTipsInvokeHeaders(validKey), {
    'x-byok-gemini-key': validKey,
  });
  assert.deepEqual(buildCourseAiTipsInvokeHeaders(validAqKey), {
    'x-byok-gemini-key': validAqKey,
  });
  assert.deepEqual(buildCourseAiTipsInvokeHeaders(openAiKey), {});
  assert.deepEqual(buildCourseAiTipsInvokeHeaders(''), {});

  const fakeStorage = {
    getItem(k) {
      if (k === 'komanavi_byok_api_key') return validKey;
      return null;
    },
  };
  assert.equal(readLocalByokGeminiKey(fakeStorage), validKey);

  const openAiStorage = {
    getItem(k) {
      if (k === 'komanavi_byok_api_key') return openAiKey;
      return null;
    },
  };
  assert.equal(readLocalByokGeminiKey(openAiStorage), '');
});

test('BYOK error mapping preserves error codes and rejects silent server billing fallback', async () => {
  const badAuth = classifyByokGeminiError(400, 'API_KEY_INVALID: key expired');
  assert.equal(badAuth.errorCode, 'BYOK_INVALID_KEY');
  assert.equal(badAuth.httpStatus, 401);

  const denied = classifyByokGeminiError(403, 'PERMISSION_DENIED');
  assert.equal(denied.errorCode, 'BYOK_INVALID_KEY');
  assert.equal(denied.httpStatus, 401);

  const quota = classifyByokGeminiError(429, 'RESOURCE_EXHAUSTED');
  assert.equal(quota.errorCode, 'BYOK_QUOTA_EXCEEDED');
  assert.equal(quota.httpStatus, 429);

  // Simulated Supabase FunctionsHttpError response context extraction
  const fakeHttpError = {
    message: 'Edge Function returned a non-2xx status code',
    context: {
      clone() {
        return {
          async json() {
            return { ok: false, code: 'DAILY_LIMIT_EXCEEDED', error: 'limit reached' };
          },
        };
      },
    },
  };
  const extractedLimit = await extractEdgeFunctionError(fakeHttpError, null);
  assert.equal(extractedLimit.errorCode, 'DAILY_LIMIT_EXCEEDED');
  assert.ok(extractedLimit.error.includes(BYOK_DAILY_LIMIT_GUIDANCE_JP));

  const meta = buildCourseTipsResponseMeta({
    modelUsed: 'gemini-4-hydrogen',
    cached: true,
    upgraded: false,
    billingSource: 'cache',
    alreadyUpgraded: true,
  });
  assert.deepEqual(meta, {
    modelUsed: 'gemini-4-hydrogen',
    qualityTier: 'high',
    cached: true,
    upgraded: false,
    billingSource: 'cache',
    alreadyUpgraded: true,
  });
});

test('Static security & model contracts: zero save_byok_tips, CORS header present, server models fixed', () => {
  const securityTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/_shared/security.ts'), 'utf8');
  assert.match(securityTs, /x-byok-gemini-key/);

  const sharedGeminiTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/_shared/gemini.ts'), 'utf8');
  assert.match(sharedGeminiTs, /GEMINI_FLASH_MODELS\s*=\s*\[\s*'gemini-3\.1-flash-lite',\s*'gemini-3\.5-flash-lite'/s);
  assert.match(sharedGeminiTs, /GEMINI_ULTRAFAST_MODELS\s*=\s*\[\s*'gemini-3\.1-flash-lite',\s*'gemini-3\.5-flash-lite'/s);
  assert.doesNotMatch(sharedGeminiTs, /gemini-4-argon|gemini-3\.6-flash|gemini-3\.8-flash/);

  const edgeTipsTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/course-ai-tips/index.ts'), 'utf8');
  assert.match(edgeTipsTs, /CLIENT_CACHE_WRITE_FORBIDDEN/);
  assert.match(edgeTipsTs, /AI_DAILY_MAX_CALLS.*"1200"\)\s*\|\|\s*1200/);
  assert.match(edgeTipsTs, /evaluateCacheWriteGuard/);
  assert.doesNotMatch(edgeTipsTs, /console\.(log|error|warn)\([^)]*rawByokHeader/);

  const parseTimetableTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/parse-timetable/index.ts'), 'utf8');
  assert.match(parseTimetableTs, /\['gemini-3\.1-flash-lite',\s*'gemini-3\.5-flash-lite'\]/);
  assert.doesNotMatch(parseTimetableTs, /gemini-2\.5-flash|gemini-3\.6-flash/);

  const ocrImportTs = fs.readFileSync(path.join(REPO_ROOT, 'supabase/functions/timetable-ocr-import/index.ts'), 'utf8');
  assert.doesNotMatch(ocrImportTs, /gemini-3\.6-flash|gemini-flash-lite-latest/);

  const aiClientTs = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/aiClient.ts'), 'utf8');
  assert.doesNotMatch(aiClientTs, /persistCourseTipsToSupabase|save_byok_tips|gemini-4-argon|gemini-2\.5-flash/);

  // Verify BYOK Gemini behavior in the extracted client and tutor UI contract.
  const byokClientTs = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/aiClientByok.ts'), 'utf8');
  assert.match(byokClientTs, /gemini-3\.5-flash/);
  assert.match(byokClientTs, /gemini-flash-latest/);
  assert.match(byokClientTs, /streamGenerateContent\?alt=sse/);
  assert.match(byokClientTs, /!p\?\.thought/);
  assert.ok(byokClientTs.includes("(?:;[^;,=]+=[^;,]+)*;base64"));

  const tutorTsx = fs.readFileSync(path.join(REPO_ROOT, 'src/components/MyAiTutorPanel.tsx'), 'utf8');
  assert.equal(tutorTsx.includes('TUTOR_LOADING_DOTS'), false);
  assert.match(tutorTsx, /fastTier:\s*true/);
  assert.match(tutorTsx, /onDelta:/);
  assert.match(tutorTsx, /readCachedByokApiKey/);
  assert.match(tutorTsx, /aria-label="回答を生成中"/);
});

test('callUserByokAi skips Gemini thought parts, falls back on 404 model, and parses parameterized audio data URLs', async () => {
  const ts = (await import('typescript')).default;
  const vm = (await import('node:vm')).default;
  const source = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/aiClientByok.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const calledUrls = [];
  let sentBody = null;
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (name === '@/lib/supabase') return { isSupabaseConfigured: false, supabase: null };
      if (name === './timetableMatcherCore') return { extractCoursesArrayFromJsonText: () => [] };
      if (name === '@/lib/aiModelPolicy') {
        return {
          classifyQualityTier: () => 'standard',
          evaluateCacheWriteGuard: () => ({ allowWrite: true, reason: 'no_ready_cache' }),
          extractEdgeFunctionError: async () => ({ error: 'err' }),
        };
      }
      if (name === './guestSession') return { buildGuestAiHeaders: async () => ({}) };
      return {};
    },
    AbortController,
    setTimeout,
    clearTimeout,
    TextDecoder,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    fetch: async (url, init) => {
      calledUrls.push(String(url));
      sentBody = JSON.parse(String(init.body));
      if (String(url).includes('gemini-4-hydrogen')) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: { message: 'Model not found' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'internal reasoning' },
                  { text: '試験の重要ポイントは' },
                  { text: '過去問対策です。' },
                ],
              },
            },
          ],
        }),
      };
    },
  });

  const out = await mod.exports.callUserByokAi({
    provider: 'gemini',
    apiKey: 'AIzaSyDemoValidKey1234567890abcd',
    systemPrompt: 'sys',
    userPrompt: 'hello',
    attachments: [
      {
        name: 'voice.webm',
        mimeType: 'audio/webm',
        mediaType: 'audio',
        dataUrl: 'data:audio/webm;codecs=opus;base64,SGVsbG8=',
      },
    ],
  });

  assert.equal(out.ok, true);
  assert.equal(out.modelUsed, 'gemini-3.5-flash');
  assert.equal(out.text, '試験の重要ポイントは過去問対策です。');
  assert.equal(calledUrls.length, 2);
  assert.equal(sentBody.contents[0].parts[1].inlineData.mimeType, 'audio/webm');
  assert.equal(sentBody.contents[0].parts[1].inlineData.data, 'SGVsbG8=');
});

test('callUserByokAi streams SSE deltas in fastTier and caches working model across calls', async () => {
  const ts = (await import('typescript')).default;
  const vm = (await import('node:vm')).default;
  const source = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/aiClientByok.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const calledUrls = [];
  const mod = { exports: {} };
  const encoder = new TextEncoder();

  const makeSseStream = (chunks) =>
    new ReadableStream({
      start(controller) {
        for (const c of chunks) {
          controller.enqueue(encoder.encode(c));
        }
        controller.close();
      },
    });

  vm.runInNewContext(outputText, {
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (name === '@/lib/supabase') return { isSupabaseConfigured: false, supabase: null };
      if (name === './timetableMatcherCore') return { extractCoursesArrayFromJsonText: () => [] };
      if (name === '@/lib/aiModelPolicy') {
        return {
          classifyQualityTier: () => 'standard',
          evaluateCacheWriteGuard: () => ({ allowWrite: true, reason: 'no_ready_cache' }),
          extractEdgeFunctionError: async () => ({ error: 'err' }),
        };
      }
      if (name === './guestSession') return { buildGuestAiHeaders: async () => ({}) };
      return {};
    },
    AbortController,
    setTimeout,
    clearTimeout,
    TextDecoder,
    fetch: async (url) => {
      calledUrls.push(String(url));
      if (String(url).includes('gemini-3.1-flash-lite')) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: { message: 'Model not found' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        body: makeSseStream([
          'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"secret"}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"重要"}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"ポイントです"}]}}]}\n\n',
        ]),
      };
    },
  });

  const deltas = [];
  const first = await mod.exports.callUserByokAi({
    provider: 'gemini',
    apiKey: 'AIzaSyStreamFastKey1234567890',
    systemPrompt: 'sys',
    userPrompt: 'hello',
    fastTier: true,
    onDelta: (acc) => deltas.push(acc),
  });
  assert.equal(first.ok, true);
  assert.equal(first.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(first.text, '重要ポイントです');
  assert.deepEqual(deltas, ['重要', '重要ポイントです']);
  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[1].includes('streamGenerateContent?alt=sse'));

  // Second call with same key must immediately jump to cached working model in 1 request
  calledUrls.length = 0;
  const second = await mod.exports.callUserByokAi({
    provider: 'gemini',
    apiKey: 'AIzaSyStreamFastKey1234567890',
    systemPrompt: 'sys',
    userPrompt: 'follow up',
    fastTier: true,
    onDelta: () => {},
  });
  assert.equal(second.ok, true);
  assert.equal(calledUrls.length, 1);
  assert.ok(calledUrls[0].includes('gemini-3.5-flash-lite'));
});