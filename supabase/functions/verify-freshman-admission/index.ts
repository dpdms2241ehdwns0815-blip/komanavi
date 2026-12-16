// Supabase Edge Function: verify-freshman-admission
// 2027 Prospective Freshman Provisional Signup:
//   - Personal email 6-digit OTP send & verify (with Turnstile + rate limits + 5-attempt lockout)
//   - Gemini Vision (gemini-2.5-flash) 1st-pass admission certificate verification
//   - HMAC-SHA256 exam number deduplication (`admission_number_hashes`) — zero plaintext exam number stored
//   - Private R2 upload (`R2_BUCKET_ADMISSION_PRIVATE` / `R2_BUCKET_CHAT_PRIVATE`) + immediate admin push
//   - Admin-only private image preview & immediate R2 object deletion
// Deploy: npx supabase functions deploy verify-freshman-admission --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { notifyAdminsViaPush } from '../_shared/adminPush.ts';
import { isNonAcJpDevBypassAllowed } from '../_shared/devBypass.ts';
import { fetchGeminiGenerateContent } from '../_shared/gemini.ts';
import {
  deleteR2PrivateObject,
  getR2PrivateObject,
  putR2PrivateObject,
  resolveR2PrivateConfigFromEnv,
} from '../_shared/r2Private.ts';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  getClientIp,
  jsonResponse,
  sha256Hex,
  timingSafeEqualStr,
  verifySupabaseUserJwt,
} from '../_shared/security.ts';
import { logStructured } from '../_shared/structuredLog.ts';
import { resolveTurnstileAllowedHostnames, verifyTurnstileToken } from '../_shared/turnstile.ts';

const OTP_RATE_MIN_MAX = 3;
const OTP_RATE_DAY_MAX = 10;
const OTP_MAX_FAILED_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60_000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_CERT_IMAGE_BYTES = 6 * 1024 * 1024; // 6 MB
const PROVISIONAL_INTAKE_YEAR = 2027;
const AC_JP_UPGRADE_DEADLINE_ISO = '2027-05-01T00:00:00+09:00';
const FRESHMAN_OTP_SCOPE_PREFIX = 'FRESHMAN_PROVISIONAL:';
const BRAND_LOGO_URL = 'https://pub-1a5d0ae0d2584b69a53167d8a47bd6da.r2.dev/assets/brand/komanavi-logo.png?v=5';

const UNIVERSITY_ID_ALIASES: Record<string, string> = {
  aoyama: 'aogaku',
  kwansei: 'kwangaku',
  ritsumeikan: 'ritsumei',
  tokyo: 'utokyo',
  todai: 'utokyo',
  kyodai: 'kyoto',
  handai: 'osaka',
  titech: 'isct',
  chibakoudai: 'chibatech',
};

type ActionType =
  | 'send_otp'
  | 'verify_otp'
  | 'submit_admission'
  | 'get_admin_image'
  | 'purge_admission_image';

interface AiAdmissionExtraction {
  detectedUniversity: string | null;
  detectedFaculty: string | null;
  examNumber: string | null;
  isPassed: boolean;
  tamperingRisk: 'low' | 'medium' | 'high';
  confidence: number;
  summary: string;
  universityMatchesSelected: boolean;
}

function isDevBypassEnabled(): boolean {
  return isNonAcJpDevBypassAllowed(
    Deno.env.get('ALLOW_NON_AC_JP') === 'true',
    Deno.env.get('SUPABASE_URL')
  );
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

function buildFreshmanOtpEmailHtml(universityName: string, code: string): string {
  const font = "'Noto Serif JP','Noto Serif','Hiragino Mincho ProN','Yu Mincho',Georgia,serif";
  return `<!DOCTYPE html>
<html lang="ja">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:32px 16px;background:#FAFAFA;font-family:${font};color:#111111;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:440px;margin:0 auto;">
    <tr>
      <td style="background:#FFFFFF;border:1px solid #E4E4E7;border-radius:24px;padding:32px 26px;">
        <div style="text-align:center;margin-bottom:14px;">
          <img src="${BRAND_LOGO_URL}" width="72" height="72" alt="コマナビ" style="border-radius:18px;border:1px solid #E4E4E7;" />
        </div>
        <p style="margin:0 0 8px;text-align:center;font-size:17px;font-weight:700;color:#111111;">2027年度 新入生 仮登録コード</p>
        <p style="margin:0 0 18px;text-align:center;font-size:12.5px;line-height:1.7;color:#71717A;">
          ${escapeHtml(universityName)} の新入生仮登録用確認コードです（有効期限10分）。<br />
          4月入学後に大学メール（.ac.jp）連携で本認証を完了できます。
        </p>
        <div style="text-align:center;background:#F4F4F5;border:1.5px solid #111111;border-radius:16px;padding:16px 8px;">
          <span style="font-variant-numeric:tabular-nums;font-size:30px;font-weight:700;letter-spacing:8px;color:#111111;">${escapeHtml(code)}</span>
        </div>
        <p style="margin:16px 0 0;text-align:center;font-size:11px;color:#A1A1AA;">
          お心当たりがない場合は、このメールを破棄してください。
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function normalizeExamNumber(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-_‐―ー−・/]/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 48);
}

async function computeExamNumberHmac(params: {
  secret: string;
  universityId: string;
  intakeYear: number;
  normalizedExamNumber: string;
}): Promise<string> {
  const keyBytes = new TextEncoder().encode(params.secret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const payload = `${params.universityId}:${params.intakeYear}:${params.normalizedExamNumber}`;
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

function detectImageMimeFromBytes(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function decodeBase64ToBytes(rawInput: string): Uint8Array | null {
  try {
    const cleaned = rawInput.includes(',') ? rawInput.split(',', 2)[1] : rawInput;
    const compact = cleaned.replace(/\s+/g, '');
    if (!compact) return null;
    const bin = atob(compact);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function normalizeUniForCompare(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\s・　]/g, '')
    .replace(/(?:学校法人|国立大学法人|公立大学法人|大学校|大学)$/g, '')
    .toLowerCase();
}

function doesUniversityMatch(
  detected: string | null,
  selected: { id: string; name: string; short_name?: string | null }
): boolean {
  if (!detected) return false;
  const detNorm = normalizeUniForCompare(detected);
  if (!detNorm) return false;
  const candidates = [selected.name, selected.short_name ?? '']
    .map((c) => normalizeUniForCompare(c))
    .filter((c) => c.length >= 2);
  return candidates.some((cand) => detNorm.includes(cand) || cand.includes(detNorm));
}

async function resolveUniversityRow(
  admin: SupabaseClient,
  rawUniId: string,
  rawUniName: string
): Promise<{ id: string; name: string; short_name: string | null; region?: string | null } | null> {
  const cleanId = rawUniId.trim().toLowerCase();
  const canonicalId = UNIVERSITY_ID_ALIASES[cleanId] ?? cleanId;
  const cleanName = rawUniName.trim();
  const { data: rows } = await admin.from('universities').select('id, name, short_name');
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const matched = (rows as Array<{ id?: string | null; name?: string | null; short_name?: string | null }>).find(
    (r) => {
      const rid = (r.id ?? '').trim().toLowerCase();
      const rname = (r.name ?? '').trim();
      const rshort = (r.short_name ?? '').trim();
      if (canonicalId && (rid === canonicalId || rid === cleanId)) return true;
      if (cleanName && (rname === cleanName || rshort === cleanName)) return true;
      return false;
    }
  );
  if (!matched?.id || !matched.name) return null;
  return {
    id: String(matched.id),
    name: String(matched.name),
    short_name: matched.short_name ? String(matched.short_name) : null,
  };
}

async function runGeminiAdmissionVision(params: {
  geminiApiKey: string;
  imageBase64: string;
  mimeType: string;
  selectedUniversity: { id: string; name: string; short_name: string | null };
}): Promise<{ ok: true; result: AiAdmissionExtraction } | { ok: false; error: string }> {
  const prompt = [
    'あなたは日本の大学入学予定者向け本人確認（一次自動判定）審査AIです。',
    `申込者が選択した大学: ${params.selectedUniversity.name}${params.selectedUniversity.short_name ? ` (${params.selectedUniversity.short_name})` : ''}`,
    '添付された画像が2027年度（または直近の入学予定）の正規の合格通知書・入学許可書・Web合格照会画面であるか判定し、以下のJSONのみを返してください。',
    '重要: 氏名・住所・生年月日などの個人情報は絶対に summary や他フィールドに含めないでください。',
    '出力JSONスキーマ:',
    '{',
    '  "detected_university": string | null,',
    '  "detected_faculty": string | null,',
    '  "exam_number": string | null,',
    '  "is_passed": boolean,',
    '  "tampering_risk": "low" | "medium" | "high",',
    '  "confidence": number (0 to 100 integer percentage),',
    '  "university_matches_selected": boolean,',
    '  "summary": string (日本語80文字以内・個人情報なし。例: "立命館大学 情報理工学部の合格表記および受験番号を確認。加工痕跡なし。")',
    '}',
  ].join('\n');

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.imageBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  const gem = await fetchGeminiGenerateContent(params.geminiApiKey, payload, ['gemini-2.5-flash'], {
    strictModelList: true,
    fallbackOn404: true,
    fallbackModels: ['gemini-2.5-flash-lite'],
    retryTransient: true,
    timeoutMs: 25_000,
  });

  if (!gem.ok) {
    return { ok: false, error: gem.errorText || 'AI_VISION_UNAVAILABLE' };
  }

  const candidates = (gem.json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
    .candidates;
  const rawText = (candidates?.[0]?.content?.parts ?? [])
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();
  const jsonText = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();

  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const detectedUniversity =
      typeof parsed.detected_university === 'string' && parsed.detected_university.trim()
        ? parsed.detected_university.trim().slice(0, 80)
        : null;
    const detectedFaculty =
      typeof parsed.detected_faculty === 'string' && parsed.detected_faculty.trim()
        ? parsed.detected_faculty.trim().slice(0, 80)
        : null;
    const examNumber =
      typeof parsed.exam_number === 'string' && parsed.exam_number.trim()
        ? parsed.exam_number.trim().slice(0, 64)
        : null;
    const isPassed = Boolean(parsed.is_passed);
    const rawRisk = String(parsed.tampering_risk ?? 'medium').toLowerCase();
    const tamperingRisk: 'low' | 'medium' | 'high' =
      rawRisk === 'low' || rawRisk === 'high' ? rawRisk : 'medium';
    const rawConf = Number(parsed.confidence);
    const confidence = Number.isFinite(rawConf) && rawConf > 0
      ? Math.max(0, Math.min(100, Math.round(rawConf <= 1 ? rawConf * 100 : rawConf)))
      : 0;
    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 200)
        : 'AI一次判定を完了しました。';
    const universityMatchesSelected =
      Boolean(parsed.university_matches_selected) ||
      doesUniversityMatch(detectedUniversity, params.selectedUniversity);

    return {
      ok: true,
      result: {
        detectedUniversity,
        detectedFaculty,
        examNumber,
        isPassed,
        tamperingRisk,
        confidence,
        summary,
        universityMatchesSelected,
      },
    };
  } catch {
    return { ok: false, error: 'AI_PARSE_ERROR' };
  }
}

async function verifyFreshmanOtpRecord(params: {
  admin: SupabaseClient;
  email: string;
  emailHash: string;
  code: string;
  otpPepper: string;
  scope: string;
}): Promise<{ ok: true; recordId: string } | { ok: false; response: Response }> {
  const { data: latest, error } = await params.admin
    .from('email_verification_codes')
    .select('id, code_hash, expires_at, verified_at, failed_attempts, locked_until')
    .eq('email_hash', params.emailHash)
    .eq('university_name', params.scope)
    .is('verified_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !latest) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'INVALID_OTP', error: '有効な確認コードが見つかりません。再送信してください。' },
        400
      ),
    };
  }

  const nowMs = Date.now();
  if (latest.locked_until && new Date(latest.locked_until).getTime() > nowMs) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'OTP_LOCKED', error: '入力ミスが上限に達したためロックされました。再送信してください。' },
        429
      ),
    };
  }

  if ((latest.failed_attempts ?? 0) >= OTP_MAX_FAILED_ATTEMPTS) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'OTP_LOCKED', error: '試行回数上限（5回）を超えました。新しいコードを再送信してください。' },
        429
      ),
    };
  }

  if (new Date(latest.expires_at).getTime() < nowMs) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'EXPIRED_OTP', error: '確認コードの有効期限が切れています。再送信してください。' },
        400
      ),
    };
  }

  const expectedHash = await sha256Hex(`${params.otpPepper}:freshman:${params.email}:${params.code}`);
  const isMatch = await timingSafeEqualStr(String(latest.code_hash ?? ''), expectedHash);
  if (!isMatch) {
    const nextAttempts = Number(latest.failed_attempts ?? 0) + 1;
    const lockedUntil =
      nextAttempts >= OTP_MAX_FAILED_ATTEMPTS ? new Date(nowMs + OTP_LOCKOUT_MS).toISOString() : null;
    await params.admin
      .from('email_verification_codes')
      .update({
        failed_attempts: nextAttempts,
        ...(lockedUntil ? { locked_until: lockedUntil } : {}),
      })
      .eq('id', latest.id);

    return {
      ok: false,
      response: jsonResponse(
        {
          ok: false,
          code: nextAttempts >= OTP_MAX_FAILED_ATTEMPTS ? 'OTP_LOCKED' : 'INVALID_OTP',
          remainingAttempts: Math.max(0, OTP_MAX_FAILED_ATTEMPTS - nextAttempts),
          error:
            nextAttempts >= OTP_MAX_FAILED_ATTEMPTS
              ? '確認コードを5回連続で間違えたためロックされました。再送信してください。'
              : `確認コードが違います（残り${OTP_MAX_FAILED_ATTEMPTS - nextAttempts}回）。`,
        },
        nextAttempts >= OTP_MAX_FAILED_ATTEMPTS ? 429 : 400
      ),
    };
  }

  return { ok: true, recordId: latest.id };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const internalCronSecret = (Deno.env.get('INTERNAL_CRON_SECRET') ?? '').trim();
    const otpPepper = (Deno.env.get('OTP_PEPPER') ?? '').trim();
    const admissionHmacSecret = (Deno.env.get('ADMISSION_HMAC_SECRET') ?? otpPepper).trim();
    const resendApiKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
    const fromEmail = (Deno.env.get('OTP_FROM_EMAIL') ?? '').trim() || 'KomaNavi 認証 <onboarding@resend.dev>';
    const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();

    if (!supabaseUrl || !serviceRoleKey || !otpPepper) {
      return jsonResponse({ ok: false, code: 'CONFIG_MISSING', error: 'サーバー認証設定が未完了です。' }, 503);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = (await req.json().catch(() => ({}))) as {
      action?: ActionType;
      email?: string;
      code?: string;
      password?: string;
      universityId?: string;
      universityName?: string;
      nickname?: string;
      faculty?: string;
      doodleIdx?: number;
      consentAccepted?: boolean;
      turnstileToken?: string;
      imageBase64?: string;
      mimeType?: string;
      verificationId?: string;
      r2ObjectKey?: string;
    };

    const action: ActionType = body.action ?? 'submit_admission';

    // -------------------------------------------------------------------------
    // Admin-only actions: preview private admission image & immediate R2 delete
    // -------------------------------------------------------------------------
    if (action === 'get_admin_image' || action === 'purge_admission_image') {
      const auth = await verifySupabaseUserJwt(req, admin);
      if (!auth.ok) return auth.response;
      if (!auth.isAdmin && !auth.isInternalAdmin) {
        return jsonResponse({ ok: false, code: 'FORBIDDEN', error: '管理者権限が必要です。' }, 403);
      }

      const r2Config = resolveR2PrivateConfigFromEnv();

      if (action === 'get_admin_image') {
        const verificationId = (body.verificationId ?? '').trim();
        if (!verificationId) {
          return jsonResponse({ ok: false, code: 'INVALID_ID', error: 'verificationId is required' }, 400);
        }
        const { data: rec, error: recErr } = await admin
          .from('freshman_admission_verifications')
          .select('id, r2_object_key, purge_enqueued_at')
          .eq('id', verificationId)
          .maybeSingle();
        if (recErr || !rec) {
          return jsonResponse({ ok: false, code: 'NOT_FOUND', error: '対象の申請が見つかりません。' }, 404);
        }
        if (rec.purge_enqueued_at || !rec.r2_object_key) {
          return jsonResponse(
            { ok: false, code: 'IMAGE_PURGED', error: '確認済みまたは期限経過により画像はすでに削除されています。' },
            410
          );
        }
        if (!r2Config) {
          return jsonResponse({ ok: false, code: 'R2_NOT_CONFIGURED', error: 'R2非公開バケットが未設定です。' }, 503);
        }
        const fetched = await getR2PrivateObject({ config: r2Config, objectKey: rec.r2_object_key });
        if (!fetched.ok) {
          return jsonResponse(
            { ok: false, code: 'IMAGE_NOT_FOUND', error: '画像はすでに破棄されているか取得できませんでした。' },
            fetched.status === 404 ? 404 : 502
          );
        }
        return jsonResponse(
          {
            ok: true,
            contentType: fetched.contentType,
            dataUrl: `data:${fetched.contentType};base64,${bytesToBase64(fetched.bytes)}`,
          },
          200,
          { 'Cache-Control': 'private, no-store' }
        );
      }

      // purge_admission_image: best-effort immediate physical R2 deletion alongside media_purge_queue
      const objectKey = (body.r2ObjectKey ?? '').trim();
      if (!objectKey || !objectKey.startsWith('admission/')) {
        return jsonResponse({ ok: false, code: 'INVALID_KEY', error: 'Invalid r2ObjectKey' }, 400);
      }
      if (!r2Config) {
        return jsonResponse({ ok: true, deleted: false, queuedOnly: true }, 200);
      }
      const del = await deleteR2PrivateObject({ config: r2Config, objectKey });
      if (del.ok) {
        await admin.from('media_purge_queue').delete().eq('object_key', objectKey);
      }
      return jsonResponse({ ok: del.ok, deleted: del.ok }, 200);
    }

    // -------------------------------------------------------------------------
    // Public Freshman Provisional Signup Actions: send_otp / verify_otp / submit_admission
    // -------------------------------------------------------------------------
    const clientIp = getClientIp(req);
    const email = (body.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ ok: false, code: 'INVALID_EMAIL', error: '有効なメールアドレスを入力してください。' }, 400);
    }

    const uniRow = await resolveUniversityRow(admin, body.universityId ?? '', body.universityName ?? '');
    if (!uniRow) {
      return jsonResponse({ ok: false, code: 'UNIVERSITY_NOT_FOUND', error: '対象大学を一覧から選択してください。' }, 400);
    }
    const otpScope = `${FRESHMAN_OTP_SCOPE_PREFIX}${uniRow.id}`;
    const emailHash = await sha256Hex(email);

    // Rate limiting
    const ipMinBlocked = await enforceRateLimitV10(
      admin,
      `freshman:${action}:min:ip:${clientIp}`,
      OTP_RATE_MIN_MAX,
      60,
      'リクエストが多すぎます。1分ほど待ってから再試行してください。'
    );
    if (ipMinBlocked) return ipMinBlocked;

    const ipDayBlocked = await enforceRateLimitV10(
      admin,
      `freshman:${action}:day:ip:${clientIp}`,
      OTP_RATE_DAY_MAX,
      86400,
      '本日のリクエスト上限に達しました。明日再度お試しください。'
    );
    if (ipDayBlocked) return ipDayBlocked;

    // 30-day deletion cooldown guard
    const { data: cooldownRow } = await admin
      .from('deleted_account_cooldowns')
      .select('recoverable_until, recovered_at')
      .eq('email_hash', emailHash)
      .maybeSingle();
    if (cooldownRow?.recoverable_until && !cooldownRow.recovered_at) {
      const remainMs = new Date(String(cooldownRow.recoverable_until)).getTime() - Date.now();
      if (remainMs > 0) {
        const daysLeft = Math.max(1, Math.ceil(remainMs / 86_400_000));
        return jsonResponse(
          {
            ok: false,
            code: 'DELETION_COOLDOWN_ACTIVE',
            daysLeft,
            error: `退会後30日間は同じメールアドレスでの再登録はできません（残り${daysLeft}日）。`,
          },
          403
        );
      }
    }

    if (action === 'send_otp') {
      const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
      const tsRes = await verifyTurnstileToken({
        token: typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '',
        secretKey: turnstileSecret,
        remoteIp: clientIp,
        expectedAction: 'auth_otp',
        allowedHostnames: resolveTurnstileAllowedHostnames(Deno.env.get('TURNSTILE_ALLOWED_HOSTNAMES')),
        allowBypass: isDevBypassEnabled(),
      });
      if (!tsRes.ok) {
        return jsonResponse(
          {
            ok: false,
            code: tsRes.error || 'TURNSTILE_FAILED',
            error: 'セキュリティ確認（CAPTCHA）に失敗しました。画面を再確認のうえお試しください。',
          },
          tsRes.error === 'TURNSTILE_SECRET_MISSING' ? 503 : 403
        );
      }

      const { data: suppressed } = await admin
        .from('email_suppressions')
        .select('reason')
        .eq('email_sha256', emailHash)
        .maybeSingle();
      if (suppressed?.reason) {
        return jsonResponse(
          { ok: false, code: 'EMAIL_SUPPRESSED', error: 'このメールアドレスへは配信できません。別のアドレスをお試しください。' },
          403
        );
      }

      const otpCode = generateSixDigitOtp();
      const codeHash = await sha256Hex(`${otpPepper}:freshman:${email}:${otpCode}`);
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

      const { error: insertErr } = await admin.from('email_verification_codes').insert({
        email_hash: emailHash,
        university_name: otpScope,
        code_hash: codeHash,
        expires_at: expiresAt,
        failed_attempts: 0,
        locked_until: null,
      });
      if (insertErr) {
        return jsonResponse({ ok: false, code: 'OTP_STORE_FAILED', error: '確認コードの発行に失敗しました。' }, 500);
      }

      if (!resendApiKey) {
        return jsonResponse({ ok: false, code: 'MAIL_NOT_CONFIGURED', error: 'メール送信設定が未完了です。' }, 503);
      }

      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject: `【コマナビ】2027年度新入生 仮登録コード: ${otpCode}`,
          html: buildFreshmanOtpEmailHtml(uniRow.name, otpCode),
        }),
      });
      if (!mailRes.ok) {
        return jsonResponse({ ok: false, code: 'MAIL_ERROR', error: '確認メールの送信に失敗しました。時間をおいて再試行してください。' }, 502);
      }
      return jsonResponse({ ok: true, delivery: 'resend' }, 200);
    }

    if (action === 'verify_otp') {
      const code = (body.code ?? '').replace(/\D/g, '').slice(0, 6);
      if (!/^\d{6}$/.test(code)) {
        return jsonResponse({ ok: false, code: 'INVALID_FORMAT', error: '6桁の確認コードを入力してください。' }, 400);
      }
      const verified = await verifyFreshmanOtpRecord({
        admin,
        email,
        emailHash,
        code,
        otpPepper,
        scope: otpScope,
      });
      if (!verified.ok) return verified.response;

      await admin
        .from('email_verification_codes')
        .update({ verified_at: new Date().toISOString() })
        .eq('id', verified.recordId);
      return jsonResponse({ ok: true, emailHash }, 200);
    }

    // -------------------------------------------------------------------------
    // action === 'submit_admission':
    //   1) Verify recent OTP verification + password + 18+ consent
    //   2) Validate image magic bytes + run Gemini 2.5 Flash Vision 1st-pass check
    //   3) Compute HMAC-SHA256 exam number hash & reject duplicates immediately
    //   4) Reject clearly invalid/tampered/mismatched documents
    //   5) Provision Auth user + upload image to R2 Private + insert DB records
    //   6) Push instant admin alert with AI summary
    // -------------------------------------------------------------------------
    if (!body.consentAccepted) {
      return jsonResponse({ ok: false, code: 'CONSENT_REQUIRED', error: '18歳以上および利用規約・新入生仮登録特則への同意が必要です。' }, 400);
    }

    const password = body.password ?? '';
    if (password.length < MIN_PASSWORD_LENGTH) {
      return jsonResponse(
        { ok: false, code: 'WEAK_PASSWORD', error: `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。` },
        400
      );
    }

    const verifiedCutoffIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { data: verifiedRows } = await admin
      .from('email_verification_codes')
      .select('id, verified_at')
      .eq('email_hash', emailHash)
      .eq('university_name', otpScope)
      .not('verified_at', 'is', null)
      .gte('verified_at', verifiedCutoffIso)
      .order('verified_at', { ascending: false })
      .limit(1);

    const verifiedRec = verifiedRows?.[0];
    if (!verifiedRec?.id) {
      return jsonResponse(
        { ok: false, code: 'OTP_NOT_VERIFIED', error: 'メール認証の有効期限が切れています。確認コードを再送信してください。' },
        400
      );
    }

    const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const imageBytes = rawImage ? decodeBase64ToBytes(rawImage) : null;
    if (!imageBytes || imageBytes.byteLength === 0) {
      return jsonResponse({ ok: false, code: 'IMAGE_REQUIRED', error: '合格通知書または入学許可書の画像を1枚アップロードしてください。' }, 400);
    }
    if (imageBytes.byteLength > MAX_CERT_IMAGE_BYTES) {
      return jsonResponse({ ok: false, code: 'IMAGE_TOO_LARGE', error: '画像サイズは6MB以内にしてください。' }, 400);
    }
    const detectedMime = detectImageMimeFromBytes(imageBytes);
    if (!detectedMime) {
      return jsonResponse({ ok: false, code: 'UNSUPPORTED_IMAGE', error: 'JPEG・PNG・WebP形式の画像を選択してください。' }, 400);
    }

    if (!geminiApiKey) {
      return jsonResponse({ ok: false, code: 'AI_CONFIG_MISSING', error: 'AI判定サービスが未設定です。運営へお問い合わせください。' }, 503);
    }

    const cleanBase64 = rawImage.includes(',') ? rawImage.split(',', 2)[1].replace(/\s+/g, '') : rawImage.replace(/\s+/g, '');
    const vision = await runGeminiAdmissionVision({
      geminiApiKey,
      imageBase64: cleanBase64,
      mimeType: detectedMime,
      selectedUniversity: uniRow,
    });
    if (!vision.ok) {
      logStructured('error', 'freshman_ai_vision_failed', {
        requestType: 'freshman_admission', errorCode: vision.error, count: 1,
      });
      return jsonResponse(
        { ok: false, code: 'AI_VISION_FAILED', error: '合格通知書の読み取りに一時失敗しました。明るい場所で撮り直して再試行してください。' },
        502
      );
    }

    const ai = vision.result;
    const normalizedExamNo = normalizeExamNumber(ai.examNumber);
    const hasExamNumber = normalizedExamNo.length >= 3;

    // Compute HMAC-SHA256 exam number hash when readable & check duplicate registry
    const examNumberHmac = hasExamNumber
      ? await computeExamNumberHmac({
          secret: admissionHmacSecret,
          universityId: uniRow.id,
          intakeYear: PROVISIONAL_INTAKE_YEAR,
          normalizedExamNumber: normalizedExamNo,
        })
      : null;

    let isDuplicateExamHash = false;
    if (examNumberHmac) {
      const { data: dupRow } = await admin
        .from('admission_number_hashes')
        .select('id')
        .eq('university_id', uniRow.id)
        .eq('intake_year', PROVISIONAL_INTAKE_YEAR)
        .eq('exam_number_hmac', examNumberHmac)
        .maybeSingle();
      isDuplicateExamHash = Boolean(dupRow?.id);
    }

    const r2Config = resolveR2PrivateConfigFromEnv();
    if (!r2Config) {
      return jsonResponse(
        { ok: false, code: 'R2_NOT_CONFIGURED', error: '書類保管用非公開ストレージが未設定です。' },
        503
      );
    }

    const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';

    // Helper: immediately enqueue R2 key in `media_purge_queue` (+ best-effort immediate physical delete)
    const enqueueImmediateR2Purge = async (objectKey: string, ownerId: string | null) => {
      await admin
        .from('media_purge_queue')
        .insert({
          owner_id: ownerId,
          object_key: objectKey,
          thumb_key: null,
          bucket_type: 'chat_private',
        })
        .catch(() => {});
      void deleteR2PrivateObject({ config: r2Config, objectKey }).catch(() => {});
    };

    // -------------------------------------------------------------------------
    // 3-Tier Automatic AI Triage:
    //   Tier 2 -> `ai_rejected` (duplicate exam hash / wrong uni / not passed / high tampering risk)
    //             Record verification as `ai_rejected`, enqueue R2 purge immediately, NO admin push.
    //   Tier 1 -> `approved` (uni matches + ai_is_passed + fresh exam hash + low risk + confidence >= 85 + clear faculty)
    //             Provision user as `approved`, enqueue R2 purge immediately, NO admin push.
    //   Tier 3 -> `pending_review` (ambiguous: blurry/unreadable exam no, confidence < 85, medium risk, unclear faculty)
    //             Provision user as `pending_review`, keep R2 object (72h max), dispatch instant admin push.
    // -------------------------------------------------------------------------
    let hardReject: { httpStatus: number; code: string; reason: string; error: string } | null = null;
    if (isDuplicateExamHash) {
      hardReject = {
        httpStatus: 409,
        code: 'DUPLICATE_EXAM_NUMBER',
        reason: 'DUPLICATE_EXAM_NUMBER',
        error: 'この受験番号はすでに登録されています。同一の受験番号で複数アカウントを作成することはできません。',
      };
    } else if (!ai.universityMatchesSelected) {
      hardReject = {
        httpStatus: 422,
        code: 'AI_ADMISSION_REJECTED',
        reason: 'UNIVERSITY_MISMATCH',
        error: `選択された大学（${uniRow.name}）と合格通知書の大学名が一致しません。大学を選び直すか鮮明な画像をアップロードしてください。`,
      };
    } else if (!ai.isPassed) {
      hardReject = {
        httpStatus: 422,
        code: 'AI_ADMISSION_REJECTED',
        reason: 'NOT_PASSED',
        error: '「合格」または入学許可の表記が確認できませんでした。全体が鮮明に写る画像で再度お試しください。',
      };
    } else if (ai.tamperingRisk === 'high') {
      hardReject = {
        httpStatus: 422,
        code: 'AI_ADMISSION_REJECTED',
        reason: 'TAMPERING_SUSPECTED',
        error: '画像に加工・編集の疑いが検出されたため受付できませんでした。原本をそのまま撮影してください。',
      };
    }

    if (hardReject) {
      const rejectedObjectKey = `admission/${PROVISIONAL_INTAKE_YEAR}/rejected/${crypto.randomUUID()}.${ext}`;
      const nowIso = new Date().toISOString();
      await admin
        .from('freshman_admission_verifications')
        .insert({
          user_id: null,
          university_id: uniRow.id,
          intake_year: PROVISIONAL_INTAKE_YEAR,
          r2_object_key: rejectedObjectKey,
          exam_number_hmac: examNumberHmac,
          ai_detected_university: ai.detectedUniversity,
          ai_detected_faculty: ai.detectedFaculty,
          ai_is_passed: ai.isPassed,
          ai_tampering_risk: ai.tamperingRisk,
          ai_confidence: ai.confidence,
          ai_summary: ai.summary,
          status: 'ai_rejected',
          reject_reason: hardReject.reason,
          reviewed_at: nowIso,
          purge_enqueued_at: nowIso,
        })
        .catch(() => {});
      await enqueueImmediateR2Purge(rejectedObjectKey, null);

      return jsonResponse(
        {
          ok: false,
          status: 'ai_rejected',
          code: hardReject.code,
          reason: hardReject.reason,
          aiSummary: ai.summary,
          error: hardReject.error,
        },
        hardReject.httpStatus
      );
    }

    const isAutoApproved =
      ai.universityMatchesSelected &&
      ai.isPassed === true &&
      Boolean(examNumberHmac) &&
      !isDuplicateExamHash &&
      ai.tamperingRisk === 'low' &&
      ai.confidence >= 85 &&
      Boolean((ai.detectedFaculty ?? '').trim());

    const verificationStatus: 'approved' | 'pending_review' = isAutoApproved ? 'approved' : 'pending_review';

    // Create Auth user cleanly (never overwrite existing user password)
    const { data: createdAuth, error: createErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        verification_tier: 'provisional_freshman',
        provisional_intake_year: PROVISIONAL_INTAKE_YEAR,
      },
    });

    if (createErr || !createdAuth?.user?.id) {
      const errCode = (createErr as { code?: string } | null)?.code ?? '';
      const errStatus = (createErr as { status?: number } | null)?.status ?? 0;
      const errMsg = createErr?.message ?? '';
      const alreadyExists =
        errCode === 'email_exists' ||
        errStatus === 422 ||
        /already\s*(?:been\s*)?registered|already\s*exists|email\s*exists/i.test(errMsg);
      if (alreadyExists) {
        return jsonResponse(
          {
            ok: false,
            code: 'ACCOUNT_ALREADY_EXISTS',
            error: 'このメールアドレスはすでに登録されています。ログイン画面からログインしてください。',
          },
          409
        );
      }
      return jsonResponse(
        { ok: false, code: 'USER_PROVISION_FAILED', error: 'アカウントの作成に失敗しました。時間をおいて再度お試しください。' },
        400
      );
    }

    const newUserId = createdAuth.user.id;
    const r2ObjectKey = `admission/${PROVISIONAL_INTAKE_YEAR}/${newUserId}/${crypto.randomUUID()}.${ext}`;

    // Upload image to private R2 bucket (retained temporarily only for pending_review; immediately purged for approved)
    const putRes = await putR2PrivateObject({
      config: r2Config,
      objectKey: r2ObjectKey,
      bytes: imageBytes,
      contentType: detectedMime,
    });
    if (!putRes.ok) {
      await admin.auth.admin.deleteUser(newUserId).catch(() => {});
      return jsonResponse(
        { ok: false, code: 'R2_UPLOAD_FAILED', error: '書類の安全な一時保存に失敗しました。再度お試しください。' },
        502
      );
    }

    const cleanNickname = (body.nickname ?? '').trim().slice(0, 12) || '2027新入生';
    const cleanFaculty = (ai.detectedFaculty ?? body.faculty ?? '').trim().slice(0, 60);
    const safeDoodle = Math.max(1, Math.min(35, Math.trunc(Number(body.doodleIdx) || 0) + 1));

    // Provision public.users row as provisional_freshman
    const { error: userInsertErr } = await admin.from('users').upsert(
      {
        id: newUserId,
        university_id: uniRow.id,
        email_hash: emailHash,
        nickname: cleanNickname,
        faculty: cleanFaculty,
        grade: '1年生',
        doodle_no: safeDoodle,
        location_sharing_enabled: false,
        push_enabled: true,
        verification_tier: 'provisional_freshman',
        provisional_intake_year: PROVISIONAL_INTAKE_YEAR,
        ac_jp_upgrade_deadline: AC_JP_UPGRADE_DEADLINE_ISO,
        provisional_status: verificationStatus,
      },
      { onConflict: 'id' }
    );
    if (userInsertErr) {
      await enqueueImmediateR2Purge(r2ObjectKey, newUserId);
      await admin.auth.admin.deleteUser(newUserId).catch(() => {});
      return jsonResponse({ ok: false, code: 'PROFILE_CREATE_FAILED', error: 'プロフィールの初期化に失敗しました。' }, 500);
    }

    const nowIso = new Date().toISOString();

    // Insert verification record (strictly without plaintext exam number or full name)
    const { data: verRow, error: verInsertErr } = await admin
      .from('freshman_admission_verifications')
      .insert({
        user_id: newUserId,
        university_id: uniRow.id,
        intake_year: PROVISIONAL_INTAKE_YEAR,
        r2_object_key: r2ObjectKey,
        exam_number_hmac: examNumberHmac,
        ai_detected_university: ai.detectedUniversity,
        ai_detected_faculty: ai.detectedFaculty,
        ai_is_passed: ai.isPassed,
        ai_tampering_risk: ai.tamperingRisk,
        ai_confidence: ai.confidence,
        ai_summary: ai.summary,
        status: verificationStatus,
        reviewed_at: isAutoApproved ? nowIso : null,
        purge_enqueued_at: isAutoApproved ? nowIso : null,
      })
      .select('id')
      .single();

    if (verInsertErr || !verRow?.id) {
      await enqueueImmediateR2Purge(r2ObjectKey, newUserId);
      await admin.auth.admin.deleteUser(newUserId).catch(() => {});
      return jsonResponse({ ok: false, code: 'VERIFICATION_RECORD_FAILED', error: '確認申請の記録に失敗しました。' }, 500);
    }

    // Reserve HMAC exam number atomically when readable (race-safe unique index enforcement)
    if (examNumberHmac) {
      const { error: hashInsertErr } = await admin.from('admission_number_hashes').insert({
        university_id: uniRow.id,
        intake_year: PROVISIONAL_INTAKE_YEAR,
        exam_number_hmac: examNumberHmac,
        user_id: newUserId,
        verification_id: verRow.id,
      });
      if (hashInsertErr) {
        await enqueueImmediateR2Purge(r2ObjectKey, newUserId);
        await admin.auth.admin.deleteUser(newUserId).catch(() => {});
        if (hashInsertErr.code === '23505') {
          return jsonResponse(
            {
              ok: false,
              status: 'ai_rejected',
              code: 'DUPLICATE_EXAM_NUMBER',
              error: 'この受験番号はすでに登録されています。同一の受験番号で複数アカウントを作成することはできません。',
            },
            409
          );
        }
        return jsonResponse({ ok: false, code: 'HASH_RESERVE_FAILED', error: '重複確認の記録に失敗しました。' }, 500);
      }
    }

    // Initialize default timetable plans
    await admin
      .from('timetable_plans')
      .upsert(
        [
          { user_id: newUserId, university_id: uniRow.id, semester: '2027-spring', plan_code: 'A', is_primary: true },
          { user_id: newUserId, university_id: uniRow.id, semester: '2027-spring', plan_code: 'B', is_primary: false },
          { user_id: newUserId, university_id: uniRow.id, semester: '2027-spring', plan_code: 'C', is_primary: false },
          { user_id: newUserId, university_id: uniRow.id, semester: '2027-spring', plan_code: 'D', is_primary: false },
        ],
        { onConflict: 'user_id,semester,plan_code' }
      )
      .catch(() => {});

    if (isAutoApproved) {
      // Tier 1: Auto-approved -> enqueue original R2 object for immediate physical purge & skip admin push
      await enqueueImmediateR2Purge(r2ObjectKey, newUserId);
    } else {
      // Tier 3: Ambiguous (`pending_review`) -> dispatch instant operational push to admin devices only
      const riskJa = ai.tamperingRisk === 'low' ? '低' : ai.tamperingRisk === 'medium' ? '中' : '高';
      void notifyAdminsViaPush({
        admin,
        supabaseUrl,
        serviceRoleKey,
        internalCronSecret,
        adminTab: 'members',
        title: `新入生合格証の検収待ち · ${uniRow.name}`,
        message: `AI判定: 要手動確認・リスク${riskJa} (${ai.confidence}%) ${ai.summary}`,
        sourceRef: `freshman_ver:${verRow.id}`,
        extraData: { verificationId: String(verRow.id) },
      }).catch(() => {});
    }

    // Generate magiclink token for seamless immediate login
    const { data: sessionLinkData } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });

    await admin.from('email_verification_codes').delete().eq('id', verifiedRec.id);

    return jsonResponse(
      {
        ok: true,
        mode: 'freshman-provisional-signup',
        hashedToken: sessionLinkData?.properties?.hashed_token ?? null,
        verificationId: verRow.id,
        verificationTier: 'provisional_freshman',
        provisionalStatus: verificationStatus,
        purgeEnqueued: isAutoApproved,
        acJpUpgradeDeadline: AC_JP_UPGRADE_DEADLINE_ISO,
        aiResult: {
          detectedUniversity: ai.detectedUniversity,
          detectedFaculty: ai.detectedFaculty,
          isPassed: ai.isPassed,
          tamperingRisk: ai.tamperingRisk,
          confidence: ai.confidence,
          summary: ai.summary,
        },
      },
      200
    );
  } catch (err) {
    logStructured('error', 'freshman_admission_unhandled_error', {
      requestType: 'freshman_admission',
      errorCode: err instanceof Error ? err.name : 'INTERNAL_ERROR',
      count: 1,
    });
    return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', error: '処理中にエラーが発生しました。時間をおいて再度お試しください。' }, 500);
  }
});
