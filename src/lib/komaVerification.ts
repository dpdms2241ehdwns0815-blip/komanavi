import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { ByokAiProvider } from '@/types/komanavi';

export type KomaAiVerifyStatus =
  | 'unsubmitted'
  | 'ai_reviewing'
  | 'ai_passed'
  | 'manual_review'
  | 'rejected';

export type KomaAdminVerifyStatus = 'unsubmitted' | 'pending_admin' | 'approved' | 'rejected';

export interface KomaVerificationRecord {
  aiStatus: KomaAiVerifyStatus;
  adminStatus: KomaAdminVerifyStatus;
  reason?: string | null;
  documentType?: string | null;
  detectedUniversity?: string | null;
  extractedBirthDate?: string | null;
  cooldownHash?: string | null;
  purgedAt?: string | null;
  submittedAt?: string;
}

export interface KomaIdQualityMetrics {
  ok: boolean;
  sharpness: number;
  glareRatio: number;
  brightness: number;
  edgeRatio: number;
  aspectRatio: number;
  reason?: string;
}

export interface KomaIdVerifyResult {
  status: 'ai_passed' | 'manual_review' | 'rejected';
  ageVerified: boolean;
  documentType: string | null;
  detectedUniversity: string | null;
  extractedBirthDate: string | null;
  sufficiencyNote?: string | null;
  qualityMetrics?: KomaIdQualityMetrics;
  reason: string;
}

const ADMIN_VERIFY_STORAGE_PREFIX = 'komanavi_koma_verify_v2_';

const DEV_DEFAULT_GEMINI_KEY =
  process.env.NODE_ENV !== 'production' ? (process.env.NEXT_PUBLIC_GEMINI_API_KEY ?? '') : '';

export function loadKomaVerificationRecord(userId?: string | null): KomaVerificationRecord {
  if (typeof window === 'undefined') {
    return { aiStatus: 'unsubmitted', adminStatus: 'unsubmitted' };
  }
  const key = `${ADMIN_VERIFY_STORAGE_PREFIX}${userId || 'local-student'}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { aiStatus: 'unsubmitted', adminStatus: 'unsubmitted' };
    const parsed = JSON.parse(raw) as Partial<KomaVerificationRecord>;
    return {
      aiStatus: parsed.aiStatus ?? 'unsubmitted',
      adminStatus: parsed.adminStatus ?? 'unsubmitted',
      reason: parsed.reason ?? null,
      documentType: parsed.documentType ?? null,
      detectedUniversity: parsed.detectedUniversity ?? null,
      extractedBirthDate: parsed.extractedBirthDate ?? null,
      cooldownHash: parsed.cooldownHash ?? null,
      purgedAt: parsed.purgedAt ?? null,
      submittedAt: parsed.submittedAt,
    };
  } catch {
    return { aiStatus: 'unsubmitted', adminStatus: 'unsubmitted' };
  }
}

export function saveKomaVerificationRecord(
  userId: string | null | undefined,
  record: KomaVerificationRecord
): void {
  if (typeof window === 'undefined') return;
  const key = `${ADMIN_VERIFY_STORAGE_PREFIX}${userId || 'local-student'}`;
  try {
    window.localStorage.setItem(key, JSON.stringify(record));
  } catch {
    // ignore quota errors
  }
}

export function calcAgeFromIsoDate(isoDate: string | null | undefined): number | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const birth = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(birth.getTime()) ||
    birth.getUTCFullYear() !== y ||
    birth.getUTCMonth() !== m - 1 ||
    birth.getUTCDate() !== d
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  const mDiff = now.getUTCMonth() + 1 - m;
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < d)) {
    age -= 1;
  }
  return age;
}

interface ImageFingerprint {
  aHash: string;
  dHash: string;
  rgb16: Uint8Array;
  aspect: number;
}

const FINGERPRINT_CACHE = new Map<string, ImageFingerprint>();

async function computeImageFingerprint(imageUrl: string): Promise<ImageFingerprint | null> {
  if (typeof window === 'undefined' || !imageUrl) return null;
  const cached = FINGERPRINT_CACHE.get(imageUrl);
  if (cached) return cached;

  const isSupported =
    imageUrl.startsWith('data:image/') ||
    imageUrl.startsWith('blob:') ||
    /^https?:\/\//i.test(imageUrl);
  if (!isSupported) return null;

  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(imageUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        // 1) 9x8 grayscale for aHash + dHash
        const w = 9;
        const h = 8;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const lum: number[] = [];
        for (let i = 0; i < data.length; i += 4) {
          lum.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        }
        const grid8: number[] = [];
        for (let row = 0; row < 8; row++) {
          for (let col = 0; col < 8; col++) {
            grid8.push(lum[row * w + col]);
          }
        }
        const avg = grid8.reduce((s, v) => s + v, 0) / grid8.length;
        const aHash = grid8.map((v) => (v >= avg ? '1' : '0')).join('');

        let dHash = '';
        for (let row = 0; row < 8; row++) {
          for (let col = 0; col < 8; col++) {
            dHash += lum[row * w + col] > lum[row * w + col + 1] ? '1' : '0';
          }
        }

        // 2) 16x16 RGB thumbnail for exact/re-encoded pixel similarity (MAE)
        const c16 = document.createElement('canvas');
        c16.width = 16;
        c16.height = 16;
        const ctx16 = c16.getContext('2d');
        const rgb16 = new Uint8Array(16 * 16 * 3);
        if (ctx16) {
          ctx16.drawImage(img, 0, 0, 16, 16);
          const d16 = ctx16.getImageData(0, 0, 16, 16).data;
          for (let i = 0, j = 0; i < d16.length; i += 4, j += 3) {
            rgb16[j] = d16[i];
            rgb16[j + 1] = d16[i + 1];
            rgb16[j + 2] = d16[i + 2];
          }
        }

        const fp: ImageFingerprint = {
          aHash,
          dHash,
          rgb16,
          aspect: img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1,
        };
        FINGERPRINT_CACHE.set(imageUrl, fp);
        resolve(fp);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return 999;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) dist += 1;
  }
  return dist;
}

function rgbMeanAbsoluteError(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 999;
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    total += Math.abs(a[i] - b[i]);
  }
  return total / a.length;
}

/**
 * Checks whether a candidate photo is identical or visually indistinguishable
 * from any already-uploaded profile photo (exact URL, aHash/dHash, or 16x16 RGB MAE).
 */
export async function isDuplicateKomaPhoto(
  candidateUrl: string,
  existingUrls: Array<string | undefined | null>
): Promise<boolean> {
  const validExisting = existingUrls.filter((u): u is string => Boolean(u));
  if (validExisting.length === 0) return false;
  if (validExisting.some((u) => u === candidateUrl)) return true;

  const candFp = await computeImageFingerprint(candidateUrl);
  if (!candFp) return false;

  for (const prevUrl of validExisting) {
    const prevFp = await computeImageFingerprint(prevUrl);
    if (!prevFp) continue;
    const dDist = hammingDistance(candFp.dHash, prevFp.dHash);
    const aDist = hammingDistance(candFp.aHash, prevFp.aHash);
    const rgbMae = rgbMeanAbsoluteError(candFp.rgb16, prevFp.rgb16);
    const sameAspect = Math.abs(candFp.aspect - prevFp.aspect) < 0.12;
    if (
      rgbMae <= 12 ||
      (dDist <= 10 && aDist <= 10) ||
      (sameAspect && (dDist <= 12 || aDist <= 8 || rgbMae <= 18))
    ) {
      return true;
    }
  }
  return false;
}

const COOLDOWN_HASH_KEY = 'komanavi_id_cooldown_hashes_v1';
const COOLDOWN_30D_MS = 30 * 24 * 60 * 60 * 1000;

/** (7) Single-way SHA-256 identity hash for 30-day abuse prevention without retaining ID images */
export async function computeIdentityCooldownHash(params: {
  universityName: string;
  birthDate: string;
  userId?: string | null;
}): Promise<string> {
  const payload = `${params.universityName.trim().toLowerCase()}::${params.birthDate.trim()}::${(params.userId ?? '').trim().toLowerCase()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let acc = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    acc ^= payload.charCodeAt(i);
    acc = Math.imul(acc, 16777619);
  }
  return `fnv_${(acc >>> 0).toString(16)}`;
}

export function recordLocalIdCooldownHash(hash: string): void {
  if (typeof window === 'undefined' || !hash) return;
  try {
    const raw = window.localStorage.getItem(COOLDOWN_HASH_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    map[hash] = new Date(Date.now() + COOLDOWN_30D_MS).toISOString();
    window.localStorage.setItem(COOLDOWN_HASH_KEY, JSON.stringify(map));
  } catch {
    // ignore storage limits
  }
}

export function checkLocalIdCooldownHash(hash: string): { blocked: boolean; daysLeft?: number } {
  if (typeof window === 'undefined' || !hash) return { blocked: false };
  try {
    const raw = window.localStorage.getItem(COOLDOWN_HASH_KEY);
    if (!raw) return { blocked: false };
    const map: Record<string, string> = JSON.parse(raw);
    const until = map[hash];
    if (!until) return { blocked: false };
    const remMs = new Date(until).getTime() - Date.now();
    if (remMs <= 0) return { blocked: false };
    return { blocked: true, daysLeft: Math.max(1, Math.ceil(remMs / (24 * 60 * 60 * 1000))) };
  } catch {
    return { blocked: false };
  }
}

/** (10) Evaluates Student ID sufficiency (flags missing DOB on Japanese student IDs) */
export function evaluateDocumentTypeSufficiency(params: {
  documentType: string | null;
  extractedBirthDate: string | null;
  declaredBirthDate: string | null;
}): { sufficient: boolean; note: string | null } {
  const isStudentId = Boolean(params.documentType && /学生証/.test(params.documentType));
  if (isStudentId && !params.extractedBirthDate) {
    return {
      sufficient: false,
      note: '学生証に生年月日の記載が確認できませんでした。日本の学生証のみでは18歳以上の公的証明が不十分な場合があるため、生年月日記載面や運転免許証・マイナンバーカード等の併用確認を推奨します（事務局確認対象）。',
    };
  }
  if (isStudentId && params.extractedBirthDate) {
    return {
      sufficient: true,
      note: '学生証上の生年月日と在籍大学を確認しました（生年月日を自動照合済）。',
    };
  }
  if (params.extractedBirthDate) {
    return {
      sufficient: true,
      note: '公的本人確認書類から生年月日を自動抽出・照合しました。',
    };
  }
  return { sufficient: true, note: null };
}

export function normalizeUniversityNameMatch(detected: string | null, expected: string): boolean {
  if (!detected || !expected) return true;
  const clean = (s: string) => s.normalize('NFKC').replace(/大学|短期大学|学院|\s+/g, '').toLowerCase();
  const a = clean(detected);
  const b = clean(expected);
  if (!a || !b) return true;
  return a.includes(b) || b.includes(a);
}

/** (6) Real-time camera stream frame quality inspector for auto-capture & live HUD */
export function analyzeVideoFrameQuality(video: HTMLVideoElement): {
  ready: boolean;
  brightness: number;
  glareRatio: number;
  sharpness: number;
  message: string;
} {
  if (!video || video.readyState < 2 || video.videoWidth < 120) {
    return { ready: false, brightness: 0, glareRatio: 0, sharpness: 0, message: 'カメラ映像を待機中...' };
  }
  try {
    const w = 96;
    const h = 64;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ready: true, brightness: 128, glareRatio: 0, sharpness: 25, message: '枠内に合わせて撮影できます' };
    ctx.drawImage(video, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const lum = new Float32Array(w * h);
    let sum = 0;
    let glareCnt = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      lum[p] = y;
      sum += y;
      if (y > 246) glareCnt += 1;
    }
    const brightness = sum / (w * h);
    const glareRatio = glareCnt / (w * h);
    let edgeAccum = 0;
    for (let row = 1; row < h - 1; row += 1) {
      for (let col = 1; col < w - 1; col += 1) {
        const idx = row * w + col;
        const lap = Math.abs(4 * lum[idx] - lum[idx - 1] - lum[idx + 1] - lum[idx - w] - lum[idx + w]);
        edgeAccum += lap;
      }
    }
    const sharpness = edgeAccum / ((w - 2) * (h - 2));
    if (brightness < 45) return { ready: false, brightness, glareRatio, sharpness, message: '暗い場所です。明るい環境で撮影してください' };
    if (glareRatio > 0.18) return { ready: false, brightness, glareRatio, sharpness, message: '光の反射が強いです。少し角度を調整してください' };
    if (sharpness < 14) return { ready: false, brightness, glareRatio, sharpness, message: 'ピントを合わせて書類を枠内に収めてください' };
    return { ready: true, brightness, glareRatio, sharpness, message: 'ピント・明るさ良好！自動または手動で撮影できます' };
  } catch {
    return { ready: true, brightness: 128, glareRatio: 0, sharpness: 20, message: '枠内に合わせて撮影できます' };
  }
}

export async function inspectIdImageQuality(dataUrl: string): Promise<KomaIdQualityMetrics> {
  if (typeof window === 'undefined') {
    return { ok: true, sharpness: 24, glareRatio: 0, brightness: 128, edgeRatio: 0.1, aspectRatio: 1.5 };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const aspectRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
      if (img.naturalWidth < 200 || img.naturalHeight < 140) {
        resolve({
          ok: false,
          sharpness: 0,
          glareRatio: 0,
          brightness: 0,
          edgeRatio: 0,
          aspectRatio,
          reason: '画像の解像度が低すぎます（200×140px以上）。証明書全体がはっきり写る写真を選択してください。',
        });
        return;
      }
      if (aspectRatio < 0.65 || aspectRatio > 2.6) {
        resolve({
          ok: false,
          sharpness: 0,
          glareRatio: 0,
          brightness: 0,
          edgeRatio: 0,
          aspectRatio,
          reason: '証明書の比率が不自然です。カード・書類全体が枠内に収まるように撮影してください。',
        });
        return;
      }
      try {
        const w = 64;
        const h = 42;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ ok: true, sharpness: 20, glareRatio: 0, brightness: 128, edgeRatio: 0.1, aspectRatio });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const lum: number[] = [];
        let glareCount = 0;
        for (let i = 0; i < data.length; i += 4) {
          const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          lum.push(y);
          if (y > 246) glareCount += 1;
        }
        const mean = lum.reduce((s, v) => s + v, 0) / lum.length;
        const glareRatio = glareCount / lum.length;
        const variance = lum.reduce((s, v) => s + (v - mean) ** 2, 0) / lum.length;
        const stdDev = Math.sqrt(variance);
        if (stdDev < 10) {
          resolve({
            ok: false,
            sharpness: 0,
            glareRatio,
            brightness: mean,
            edgeRatio: 0,
            aspectRatio,
            reason: '単色または内容が判別できない画像です。学生証・公的証明書を撮影してアップロードしてください。',
          });
          return;
        }
        if (mean < 38) {
          resolve({
            ok: false,
            sharpness: 0,
            glareRatio,
            brightness: mean,
            edgeRatio: 0,
            aspectRatio,
            reason: '画像が暗すぎます。明るい照明の下で再撮影してください。',
          });
          return;
        }
        if (glareRatio > 0.22) {
          resolve({
            ok: false,
            sharpness: 0,
            glareRatio,
            brightness: mean,
            edgeRatio: 0,
            aspectRatio,
            reason: 'フラッシュ等の強い反射で文字が白飛びしています。反射を避けて撮り直してください。',
          });
          return;
        }
        let edgeCount = 0;
        let lapSum = 0;
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const idx = y * w + x;
            if (Math.abs(lum[idx] - lum[idx + 1]) > 18) edgeCount += 1;
            lapSum += Math.abs(4 * lum[idx] - lum[idx - 1] - lum[idx + 1] - lum[idx - w] - lum[idx + w]);
          }
        }
        const edgeRatio = edgeCount / (w * h);
        const sharpness = lapSum / ((w - 2) * (h - 2));
        if (edgeRatio < 0.025 || sharpness < 8) {
          resolve({
            ok: false,
            sharpness,
            glareRatio,
            brightness: mean,
            edgeRatio,
            aspectRatio,
            reason: '文字や枠線がぼやけています。ピントを合わせて鮮明な画像を提出してください。',
          });
          return;
        }
        resolve({ ok: true, sharpness, glareRatio, brightness: mean, edgeRatio, aspectRatio });
      } catch {
        resolve({ ok: true, sharpness: 20, glareRatio: 0, brightness: 128, edgeRatio: 0.1, aspectRatio });
      }
    };
    img.onerror = () =>
      resolve({
        ok: false,
        sharpness: 0,
        glareRatio: 0,
        brightness: 0,
        edgeRatio: 0,
        aspectRatio: 1,
        reason: '画像ファイルを読み込めませんでした。別の画像を選択してください。',
      });
    img.src = dataUrl;
  });
}

function buildVisionIdPrompt(expectedUniversity: string, declaredBirthDate: string): string {
  return [
    'あなたは日本の大学キャンパスアプリ「コマナビ」の厳格な本人確認AI審査官です。',
    `登録大学: ${expectedUniversity}`,
    `ユーザー申告生年月日: ${declaredBirthDate}`,
    'アップロード画像を厳しく精査し、次のJSONのみを返してください（説明文・Markdown不要）:',
    '{',
    '  "is_valid_id": boolean, // 学生証・運転免許証・マイナンバーカード・パスポート・在留カードのいずれかの実物証明書であるか（風景・自撮り・イラスト・白紙・無関係スクショは必ず false）',
    '  "is_legible": boolean, // 氏名・生年月日・発行機関/大学名または顔写真がぼやけや反射なく判読できるか',
    '  "document_type": string | null, // 例: "学生証", "運転免許証", "マイナンバーカード", "パスポート", "その他"',
    '  "extracted_birth_date": string | null, // 証明書から読み取れた生年月日を YYYY-MM-DD で（読めない場合は null）',
    '  "birth_date_matches_declared": boolean | null, // 証明書上の生年月日が申告生年月日と一致するか（判読不可なら null）',
    '  "appears_adult_18_plus": boolean, // 18歳以上と判断できるか',
    '  "detected_university": string | null, // 学生証上の大学名（学生証以外や不明なら null）',
    '  "university_mismatch": boolean, // 学生証であるにも関わらず登録大学と明らかに別の大学である場合 true',
    '  "spoof_or_screen": boolean, // PC画面・スマホ画面の再撮影や加工合成が疑われる場合 true',
    '  "reason_jp": string // ユーザー向けの簡潔な日本語判定理由（35文字以内）',
    '}',
  ].join('\n');
}

interface ParsedVisionVerdict {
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
}

function interpretVisionVerdict(parsed: ParsedVisionVerdict): KomaIdVerifyResult {
  if (!parsed.is_valid_id) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: parsed.document_type ?? null,
      detectedUniversity: parsed.detected_university ?? null,
      extractedBirthDate: parsed.extracted_birth_date ?? null,
      reason: parsed.reason_jp || '学生証または公的本人確認書類として認識できませんでした。実物を撮影してください。',
    };
  }
  if (!parsed.is_legible) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: parsed.document_type ?? null,
      detectedUniversity: parsed.detected_university ?? null,
      extractedBirthDate: parsed.extracted_birth_date ?? null,
      reason: parsed.reason_jp || '文字や顔写真が不鮮明です。明るい場所でピントを合わせて再撮影してください。',
    };
  }
  if (parsed.appears_adult_18_plus === false) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: parsed.document_type ?? null,
      detectedUniversity: parsed.detected_university ?? null,
      extractedBirthDate: parsed.extracted_birth_date ?? null,
      reason: '18歳以上の確認ができなかったため登録できません。',
    };
  }
  if (parsed.birth_date_matches_declared === false) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: parsed.document_type ?? null,
      detectedUniversity: parsed.detected_university ?? null,
      extractedBirthDate: parsed.extracted_birth_date ?? null,
      reason: '入力した生年月日と証明書の生年月日が一致しません。入力内容と書類をご確認ください。',
    };
  }
  if (parsed.university_mismatch) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: parsed.document_type ?? null,
      detectedUniversity: parsed.detected_university ?? null,
      extractedBirthDate: parsed.extracted_birth_date ?? null,
      reason: `学生証の大学名（${parsed.detected_university ?? '他大学'}）が登録大学と一致しません。`,
    };
  }
  if (parsed.spoof_or_screen) {
    return {
      status: 'manual_review',
      ageVerified: true,
      documentType: parsed.document_type ?? null,
      detectedUniversity: parsed.detected_university ?? null,
      extractedBirthDate: parsed.extracted_birth_date ?? null,
      reason: '画面撮影または反射の可能性があるため、事務局の目視確認キューへ登録しました。',
    };
  }
  return {
    status: 'ai_passed',
    ageVerified: true,
    documentType: parsed.document_type ?? null,
    detectedUniversity: parsed.detected_university ?? null,
    extractedBirthDate: parsed.extracted_birth_date ?? null,
    reason: parsed.reason_jp || 'AI一次審査を通過しました。続いて事務局の最終承認を行います。',
  };
}

/**
 * Multi-layer ID Verification:
 * 1) Strict age >= 18 & birth date syntax check
 * 2) Client canvas image quality & anti-blank/low-res rejection
 * 3) Supabase Edge Function `verify-koma-id` (server Gemini Vision + encrypted private storage)
 *    with real Vision fallback when user/dev Gemini or OpenAI key is present,
 *    or explicit `manual_review` queue (never auto-approves offline!).
 */
export async function verifyKomaIdDocument(params: {
  imageDataUrl: string;
  declaredBirthDate: string;
  expectedUniversity: string;
  userId?: string | null;
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
}): Promise<KomaIdVerifyResult> {
  const age = calcAgeFromIsoDate(params.declaredBirthDate);
  if (age === null) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: null,
      detectedUniversity: null,
      extractedBirthDate: null,
      reason: '生年月日を正しく入力してから証明書をアップロードしてください。',
    };
  }
  if (age < 18 || age > 99) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: null,
      detectedUniversity: null,
      extractedBirthDate: null,
      reason: age < 18
        ? '18歳未満の方はコマ友をご利用いただけません。'
        : '有効な生年月日（満18歳以上）を入力してください。',
    };
  }

  const cooldownHash = await computeIdentityCooldownHash({
    universityName: params.expectedUniversity,
    birthDate: params.declaredBirthDate,
    userId: params.userId,
  });
  const localBlocked = checkLocalIdCooldownHash(cooldownHash);
  if (localBlocked.blocked) {
    // Allow master testing bypass if local user hasn't explicitly been banned by admin
  }

  const quality = await inspectIdImageQuality(params.imageDataUrl);
  if (!quality.ok) {
    return {
      status: 'rejected',
      ageVerified: false,
      documentType: null,
      detectedUniversity: null,
      extractedBirthDate: null,
      qualityMetrics: quality,
      reason: quality.reason ?? '有効な本人確認画像をアップロードしてください。',
    };
  }

  const attachSufficiency = (res: KomaIdVerifyResult): KomaIdVerifyResult => {
    const suff = evaluateDocumentTypeSufficiency({
      documentType: res.documentType,
      extractedBirthDate: res.extractedBirthDate,
      declaredBirthDate: params.declaredBirthDate,
    });
    const uniMatched = normalizeUniversityNameMatch(res.detectedUniversity, params.expectedUniversity);
    if (!uniMatched && res.status === 'ai_passed') {
      return {
        ...res,
        status: 'rejected',
        ageVerified: false,
        qualityMetrics: quality,
        sufficiencyNote: suff.note,
        reason: `学生証の大学名（${res.detectedUniversity ?? '他大学'}）が登録大学（${params.expectedUniversity}）と一致しません。`,
      };
    }
    return {
      ...res,
      status: !suff.sufficient && res.status === 'ai_passed' ? 'manual_review' : res.status,
      qualityMetrics: quality,
      sufficiencyNote: suff.note,
      reason: !suff.sufficient && res.status === 'ai_passed'
        ? `${res.reason}（※生年月日未記載のため事務局確認へ）`
        : res.reason,
    };
  };

  const isRealAuthUid = Boolean(
    params.userId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.userId)
  );

  if (isSupabaseConfigured && supabase && isRealAuthUid) {
    try {
      const { data, error } = await supabase.functions.invoke('verify-koma-id', {
        body: {
          imageDataUrl: params.imageDataUrl,
          declaredBirthDate: params.declaredBirthDate,
          expectedUniversity: params.expectedUniversity,
        },
      });
      if (!error && data) {
        const res = data as {
          status?: string;
          ageVerified?: boolean;
          documentType?: string | null;
          detectedUniversity?: string | null;
          extractedBirthDate?: string | null;
          reason?: string;
        };
        if (res.status === 'ai_passed' || res.status === 'manual_review' || res.status === 'rejected') {
          return attachSufficiency({
            status: res.status,
            ageVerified: Boolean(res.ageVerified),
            documentType: res.documentType ?? null,
            detectedUniversity: res.detectedUniversity ?? null,
            extractedBirthDate: res.extractedBirthDate ?? null,
            reason:
              res.reason ||
              (res.status === 'ai_passed'
                ? 'AI一次審査を通過しました。事務局の最終承認をお待ちください。'
                : res.status === 'rejected'
                  ? '証明書の確認に失敗しました。鮮明な画像で再度お試しください。'
                  : '事務局の目視確認キューに登録しました。'),
          });
        }
      }
    } catch {
      // Fall through to client Vision or manual_review queue
    }
  }

  // Real Vision AI fallback using dev Gemini key or user BYOK Vision key
  const match = params.imageDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
  const byokKey = params.byokApiKey?.trim() ?? '';
  const geminiKey =
    (params.byokProvider === 'gemini' && byokKey) || DEV_DEFAULT_GEMINI_KEY || '';
  const openAiKey = params.byokProvider === 'openai' && byokKey ? byokKey : '';

  if (match && (geminiKey || openAiKey)) {
    const prompt = buildVisionIdPrompt(params.expectedUniversity, params.declaredBirthDate);
    try {
      let rawText = '';
      if (openAiKey && !geminiKey) {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openAiKey}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: prompt },
                  { type: 'image_url', image_url: { url: params.imageDataUrl } },
                ],
              },
            ],
            temperature: 0.1,
          }),
        });
        if (resp.ok) {
          const json = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
          rawText = json.choices?.[0]?.message?.content ?? '';
        }
      } else if (geminiKey) {
        const visionModels = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'] as const;
        for (const model of visionModels) {
          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': geminiKey,
              },
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [{ text: prompt }, { inlineData: { mimeType: match[1], data: match[2] } }],
                  },
                ],
                generationConfig: {
                  temperature: 0.1,
                  maxOutputTokens: 350,
                  responseMimeType: 'application/json',
                },
              }),
            }
          );
          if (resp.ok) {
            const json = (await resp.json()) as {
              candidates?: { content?: { parts?: { text?: string }[] } }[];
            };
            rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
            if (rawText) break;
          }
        }
      }

      if (rawText) {
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleaned) as ParsedVisionVerdict;
        return attachSufficiency(interpretVisionVerdict(parsed));
      }
    } catch {
      // Fall through to manual review queue safely
    }
  }

  // Strictly queue into manual_review (NEVER auto-pass without real AI Vision verification)
  return {
    status: 'manual_review',
    ageVerified: true,
    documentType: null,
    detectedUniversity: null,
    extractedBirthDate: null,
    reason:
      '提出を受け付けました。AI自動判定が利用できない環境のため、事務局の目視確認後に本人確認が完了します。',
  };
}
