import type { ProvisionalStatus, VerificationTier } from '../types/komanavi';

export const PROVISIONAL_INTAKE_YEAR = 2027;
export const PROVISIONAL_ACJP_DEADLINE_ISO = '2027-05-01T00:00:00+09:00';
export const PROVISIONAL_UPGRADE_BANNER_TEXT =
  '4月入学後：大学メール（.ac.jp）を連携して本認証を完了する（期限：2027年4月30日）';
export const ADMISSION_CERT_UPLOAD_GUIDE_TEXT =
  '大学名・学部名・受験番号・「合格」の文字が見えるように撮影してください（住所・生年月日は隠して構いません）。確認完了後、画像は即時削除されます';

export function normalizeVerificationTier(raw: unknown): VerificationTier {
  return raw === 'provisional_freshman' ? 'provisional_freshman' : 'verified_student';
}

export function normalizeProvisionalStatus(raw: unknown): ProvisionalStatus {
  if (raw === 'pending_review' || raw === 'approved' || raw === 'rejected' || raw === 'expired') {
    return raw;
  }
  return 'approved';
}

export function isProvisionalFreshman(tier?: VerificationTier | null): boolean {
  return tier === 'provisional_freshman';
}

/**
 * Determines whether a provisional freshman account has fallen into read-only mode
 * (after 2027-05-01T00:00:00+09:00 deadline or admin rejection/expiry).
 */
export function isProvisionalReadOnly(
  tier: VerificationTier | null | undefined,
  status: ProvisionalStatus | null | undefined,
  deadlineIso: string | null | undefined = PROVISIONAL_ACJP_DEADLINE_ISO,
  nowMs = Date.now()
): boolean {
  if (tier !== 'provisional_freshman') return false;
  if (status === 'rejected' || status === 'expired') return true;
  if (deadlineIso) {
    const deadlineMs = Date.parse(deadlineIso);
    if (Number.isFinite(deadlineMs) && nowMs >= deadlineMs) return true;
  }
  return false;
}

/** Course reviews require completed .ac.jp verification. */
export function canWriteCourseReview(tier?: VerificationTier | null): boolean {
  return tier !== 'provisional_freshman';
}

/** Flea market listings require completed .ac.jp verification. */
export function canPostFleaMarket(tier?: VerificationTier | null): boolean {
  return tier !== 'provisional_freshman';
}

/** Pure exam-number canonicalizer aligned with `verify-freshman-admission` Edge Function. */
export function normalizeExamNumberForHash(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-_‐―ー−・/]/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 48);
}

/** Pure admin role verifier aligned with `isSessionAdmin` (strictly app_metadata.role=admin, never reviewer). */
export function isVerifiedAdminAccount(
  user?: { email?: string | null; app_metadata?: Record<string, unknown> | null } | null
): boolean {
  const email = (user?.email ?? '').trim().toLowerCase();
  if (email === 'reviewer@komanavi.app') return false;
  return user?.app_metadata?.role === 'admin';
}

export interface FreshmanAiTriageInput {
  universityMatchesSelected: boolean;
  aiIsPassed: boolean;
  hasExamNumberHash: boolean;
  isDuplicateExamHash: boolean;
  aiTamperingRisk: 'low' | 'medium' | 'high';
  /** Percentage confidence 0..100 (legacy 0..1 floats are auto-scaled to 0..100). */
  aiConfidence: number;
  detectedFaculty?: string | null;
}

export interface FreshmanAiTriageDecision {
  status: 'approved' | 'ai_rejected' | 'pending_review';
  shouldEnqueueImmediatePurge: boolean;
  shouldNotifyAdmin: boolean;
  rejectCode?: 'DUPLICATE_EXAM_NUMBER' | 'UNIVERSITY_MISMATCH' | 'NOT_PASSED' | 'TAMPERING_SUSPECTED';
  normalizedConfidence: number;
}

export function normalizeAiConfidencePercent(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const scaled = raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}

/**
 * 3-tier automatic triage policy for 2027 prospective freshman admission certificates:
 *  1) Clear pass (matching uni + passed + fresh exam hash + low tampering risk + confidence >= 85 + clear faculty)
 *     -> immediate `approved`, immediate purge queue enqueue, NO admin push.
 *  2) Hard reject (duplicate exam hash, different university, non-passed, or high tampering risk)
 *     -> immediate `ai_rejected`, immediate purge queue enqueue, NO admin push.
 *  3) Ambiguous cases (blurry/missing exam hash, confidence < 85, medium risk, unclear faculty)
 *     -> `pending_review`, retain private R2 image temporarily (max 72h), send instant admin push.
 */
export function classifyFreshmanAdmissionDecision(input: FreshmanAiTriageInput): FreshmanAiTriageDecision {
  const normalizedConfidence = normalizeAiConfidencePercent(input.aiConfidence);

  // Tier 2: Hard auto-reject
  if (input.isDuplicateExamHash) {
    return {
      status: 'ai_rejected',
      shouldEnqueueImmediatePurge: true,
      shouldNotifyAdmin: false,
      rejectCode: 'DUPLICATE_EXAM_NUMBER',
      normalizedConfidence,
    };
  }
  if (!input.universityMatchesSelected) {
    return {
      status: 'ai_rejected',
      shouldEnqueueImmediatePurge: true,
      shouldNotifyAdmin: false,
      rejectCode: 'UNIVERSITY_MISMATCH',
      normalizedConfidence,
    };
  }
  if (!input.aiIsPassed) {
    return {
      status: 'ai_rejected',
      shouldEnqueueImmediatePurge: true,
      shouldNotifyAdmin: false,
      rejectCode: 'NOT_PASSED',
      normalizedConfidence,
    };
  }
  if (input.aiTamperingRisk === 'high') {
    return {
      status: 'ai_rejected',
      shouldEnqueueImmediatePurge: true,
      shouldNotifyAdmin: false,
      rejectCode: 'TAMPERING_SUSPECTED',
      normalizedConfidence,
    };
  }

  // Tier 1: High-confidence auto-approve
  const hasClearFaculty = Boolean((input.detectedFaculty ?? '').trim());
  if (
    input.universityMatchesSelected &&
    input.aiIsPassed &&
    input.hasExamNumberHash &&
    !input.isDuplicateExamHash &&
    input.aiTamperingRisk === 'low' &&
    normalizedConfidence >= 85 &&
    hasClearFaculty
  ) {
    return {
      status: 'approved',
      shouldEnqueueImmediatePurge: true,
      shouldNotifyAdmin: false,
      normalizedConfidence,
    };
  }

  // Tier 3: Ambiguous -> manual admin review + instant admin push
  return {
    status: 'pending_review',
    shouldEnqueueImmediatePurge: false,
    shouldNotifyAdmin: true,
    normalizedConfidence,
  };
}
