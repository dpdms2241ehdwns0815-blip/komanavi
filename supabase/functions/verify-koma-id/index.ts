// Supabase Edge Function: verify-koma-id (1st-Stage AI ID Verification + Storage Queue)
// - Validates student auth JWT + enforces atomic rate limit (5/min)
// - Runs Gemini 2.5 Flash Vision to inspect Student ID / Public ID against declared age & university
// - Stores temporary ID image ONLY inside private `koma-id-verify` bucket for ai_passed/manual_review
// - Immediately discards rejected images; final decision purges storage_path in DB/Storage

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  jsonResponse,
  verifySupabaseUserJwt,
} from '../_shared/security.ts';
import { fetchGeminiGenerateContent } from '../_shared/gemini.ts';
import { logStructured } from '../_shared/structuredLog.ts';

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

function parseDataUrl(imageDataUrl: string): { mimeType: string; bytes: Uint8Array; base64: string } | null {
  const m = imageDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  const cleanB64 = m[2].replace(/\s+/g, '');
  if (cleanB64.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3)) return null;
  const binStr = atob(cleanB64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return null;
  return { mimeType: m[1].toLowerCase(), bytes, base64: cleanB64 };
}

function calcAge(isoDate: string | null | undefined): number | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const birth = new Date(`${isoDate}T00:00:00+09:00`);
  if (Number.isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const mDiff = now.getUTCMonth() - birth.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  return age;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: BASE_CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? '';
    const visionModel = Deno.env.get('GEMINI_OCR_MODEL') ?? 'gemini-3.1-flash-lite';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: 'Supabase configuration incomplete' }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const authRes = await verifySupabaseUserJwt(req, admin);
    if (!authRes.ok) return authRes.response;

    if (!authRes.isInternalAdmin && !authRes.isAdmin) {
      const rlBlocked = await enforceRateLimitV10(
        admin,
        `rl:verify-koma-id:${authRes.userId}`,
        5,
        60,
        '本人確認のリクエストが集中しています（1分あたり5回まで）。少し待ってから再試行してください。'
      );
      if (rlBlocked) return rlBlocked;
    }

    const body = (await req.json().catch(() => ({}))) as {
      imageDataUrl?: string;
      declaredBirthDate?: string | null;
      expectedUniversity?: string;
    };

    if (!body.imageDataUrl) {
      return jsonResponse({ ok: false, error: '本人確認画像が送信されていません。' }, 400);
    }
    const parsed = parseDataUrl(body.imageDataUrl);
    if (!parsed) {
      return jsonResponse({ ok: false, error: 'JPEG/PNG/WEBP（6MB以下）の画像を選択してください。' }, 400);
    }

    const declaredAge = calcAge(body.declaredBirthDate);
    if (declaredAge !== null && declaredAge < 18) {
      return jsonResponse(
        {
          ok: true,
          status: 'rejected',
          ageVerified: false,
          reason: '18歳未満の方はコマ友（出会い・マッチング機能）をご利用いただけません。',
        },
        200
      );
    }

    let aiStatus: 'ai_passed' | 'manual_review' | 'rejected' = 'manual_review';
    let aiReason = '事務局目視確認待ち';
    let detectedUniversity: string | null = null;
    let documentType: string | null = null;
    let extractedBirthDate: string | null = null;
    let ageVerified = declaredAge !== null && declaredAge >= 18;

    if (geminiKey) {
      const prompt = [
        'あなたは日本の大学キャンパスアプリ「コマナビ」の厳格な1次本人確認AI審査官です。',
        `登録予定大学: ${body.expectedUniversity || '日本の大学'}`,
        `申告生年月日: ${body.declaredBirthDate || '未入力'}`,
        'アップロードされた画像を精査し、次のJSONのみを返してください（解説文不要）:',
        '{',
        '  "is_valid_id": boolean, // 学生証・運転免許証・パスポート・マイナンバーカード・在留カードなど実物の本人確認書類であるか（風景・イラスト・自撮り・白紙は false）',
        '  "is_legible": boolean, // 文字や顔写真・生年月日・大学名/発行元がぼやけや反射なく判読可能か',
        '  "document_type": string | null, // 例: "学生証", "運転免許証", "マイナンバーカード", "パスポート", "その他"',
        '  "extracted_birth_date": string | null, // 書類上の生年月日を YYYY-MM-DD（不明なら null）',
        '  "birth_date_matches_declared": boolean | null, // 書類上の生年月日と申告生年月日が一致するか（判読不可なら null）',
        '  "appears_adult_18_plus": boolean, // 18歳以上と判断できるか',
        '  "detected_university": string | null, // 学生証上の大学名（学生証以外や不明なら null）',
        '  "university_mismatch": boolean, // 学生証でありながら登録予定大学と明らかに別の大学である場合 true',
        '  "spoof_or_screen": boolean, // モニター画面撮影や加工合成が疑われる場合 true',
        '  "reason_jp": string // 日本語の簡潔な判定理由（35字以内）',
        '}',
      ].join('\n');

      const aiResult = await fetchGeminiGenerateContent(
        geminiKey,
        {
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                { inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 350,
            responseMimeType: 'application/json',
          },
        },
        [visionModel, 'gemini-3.5-flash-lite'],
        { fastTier: true }
      );

      if (aiResult.ok) {
        const gJson = aiResult.json as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const rawText = gJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        try {
          const parsedAi = JSON.parse(rawText) as {
            is_valid_id?: boolean;
            is_legible?: boolean;
            document_type?: string | null;
            extracted_birth_date?: string | null;
            birth_date_matches_declared?: boolean | null;
            appears_adult_18_plus?: boolean;
            detected_university?: string | null;
            university_mismatch?: boolean;
            spoof_or_screen?: boolean;
            reason_jp?: string;
          };
          detectedUniversity = parsedAi.detected_university ?? null;
          documentType = parsedAi.document_type ?? null;
          extractedBirthDate = parsedAi.extracted_birth_date ?? null;
          aiReason = parsedAi.reason_jp || aiReason;

          if (!parsedAi.is_valid_id || !parsedAi.is_legible) {
            aiStatus = 'rejected';
            aiReason = parsedAi.reason_jp || '本人確認書類として判読できませんでした。鮮明な画像で再撮影してください。';
          } else if (parsedAi.appears_adult_18_plus === false) {
            aiStatus = 'rejected';
            ageVerified = false;
            aiReason = '18歳以上の確認ができなかったため登録できません。';
          } else if (parsedAi.birth_date_matches_declared === false) {
            aiStatus = 'rejected';
            aiReason = '入力した生年月日と書類上の生年月日が一致しません。';
          } else if (parsedAi.university_mismatch) {
            aiStatus = 'rejected';
            aiReason = `学生証の大学名（${parsedAi.detected_university ?? '他大学'}）が登録大学と一致しません。`;
          } else if (parsedAi.spoof_or_screen) {
            aiStatus = 'manual_review';
            aiReason = '画面撮影等の確認が必要なため、事務局目視確認キューに登録しました。';
          } else {
            aiStatus = 'ai_passed';
            ageVerified = true;
          }
        } catch {
          aiStatus = 'manual_review';
        }
      }
    }

    const ext = parsed.mimeType.includes('png') ? 'png' : parsed.mimeType.includes('webp') ? 'webp' : 'jpg';
    const storagePath = aiStatus === 'manual_review' ? `${authRes.userId}/${Date.now()}.${ext}` : null;
    const expiresAt = aiStatus === 'manual_review'
      ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
      : new Date().toISOString();

    if (storagePath) {
      const { error: uploadError } = await admin.storage.from('koma-id-verify').upload(storagePath, parsed.bytes, {
        contentType: parsed.mimeType,
        upsert: false,
      });
      if (uploadError) throw new Error('ID_DOCUMENT_UPLOAD_FAILED');
    }

    const { error: insertError } = await admin.from('koma_id_verifications').insert({
      user_id: authRes.userId,
      university_name: body.expectedUniversity ?? null,
      storage_path: storagePath,
      storage_expires_at: expiresAt,
      declared_birth_date: body.declaredBirthDate && /^\d{4}-\d{2}-\d{2}$/.test(body.declaredBirthDate)
        ? body.declaredBirthDate
        : null,
      ai_status: aiStatus,
      ai_reason: aiReason,
      detected_university: detectedUniversity,
      age_verified: ageVerified,
    });
    if (insertError) {
      if (storagePath) await admin.storage.from('koma-id-verify').remove([storagePath]);
      throw new Error('VERIFICATION_RECORD_WRITE_FAILED');
    }

    await admin
      .from('student_profiles')
      .update({ id_verification_status: aiStatus })
      .eq('user_id', authRes.userId);

    return jsonResponse({
      ok: true,
      status: aiStatus,
      adminStatus: 'pending_admin',
      ageVerified,
      documentType,
      detectedUniversity,
      extractedBirthDate,
      reason: aiReason,
      purgePolicy: aiStatus === 'manual_review'
        ? 'manual_review_retained_until_decision_then_max_30_days'
        : 'automatic_decision_original_discarded_immediately',
    });
  } catch (err) {
    logStructured('error', 'koma_id_verification_failed', {
      requestType: 'identity_verification',
      errorCode: err instanceof Error && err.message === 'ID_DOCUMENT_UPLOAD_FAILED'
        ? 'ID_DOCUMENT_UPLOAD_FAILED'
        : err instanceof Error && err.message === 'VERIFICATION_RECORD_WRITE_FAILED'
          ? 'VERIFICATION_RECORD_WRITE_FAILED'
          : 'VERIFICATION_PROCESSING_FAILED',
      outcome: 'failed',
      count: 1,
    });
    return jsonResponse({ ok: false, code: 'VERIFICATION_PROCESSING_FAILED', error: '本人確認を処理できませんでした。時間をおいて再度お試しください。' }, 500);
  }
});
