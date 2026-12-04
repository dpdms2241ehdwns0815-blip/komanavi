/**
 * Phase A3: Japanese Campus Community Safety & Non-Dating Compliance Guardrails
 *
 * - Enforces non-dating (脱出会い系 / インターネット異性紹介事業非該当) community policy
 * - Blocks compensated dating / romantic solicitation / scam / MLM recruitment in profiles & chats
 * - Warns on premature external contact exchange in early chat messages
 * - Pure module with zero DOM/path-alias dependencies (usable in browser, Edge Functions, and Node tests)
 */

export type SafetyViolationCategory =
  | 'dating_solicitation'
  | 'commercial_scam'
  | 'external_contact';

export interface CommunitySafetyCheckResult {
  ok: boolean;
  severity: 'none' | 'warn' | 'block';
  category?: SafetyViolationCategory;
  matchedRule?: string;
  message?: string;
}

const BLOCK_DATING_SOLICITATION_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: 'compensated_dating', pattern: /(パパ活|ぱぱ活|ママ活|まま活|援助交際|援交|エンコウ|割り切り|わりきり|プチ援助|大人あり|大人希望|お手当)/i },
  { id: 'sexual_solicitation', pattern: /(セフレ|せふれ|ワンナイト|わんないと|ヤリモク|やりもく|ホテル行こ|ホテルいか|体目的|エッチしよ)/i },
  { id: 'dating_brokerage', pattern: /(出会い系|異性紹介|恋人募集中|彼氏募集中|彼女募集中|恋活マッチング)/i },
];

const BLOCK_COMMERCIAL_SCAM_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: 'mlm_crypto_scam', pattern: /(確実に稼げる|スマホだけで月収|不労所得|投資グループ招待|バイナリーオプション|マルチ商法|ねずみ講|口座売買|闇バイト|受け子|出し子)/i },
];

const WARN_EXTERNAL_CONTACT_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: 'external_sns', pattern: /(line\s*id|ライン交換|カカオ|insta|@[\w.]{2,}|0[789]0[-\s]?\d{4}|t\.me\/|discord\.gg)/i },
];

export function normalizeSafetyInput(input: string): string {
  return (input || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectCommunitySafetyViolation(
  text: string,
  options?: { isEarlyChat?: boolean }
): CommunitySafetyCheckResult {
  const clean = normalizeSafetyInput(text);
  if (!clean) return { ok: true, severity: 'none' };

  for (const rule of BLOCK_DATING_SOLICITATION_RULES) {
    if (rule.pattern.test(clean)) {
      return {
        ok: false,
        severity: 'block',
        category: 'dating_solicitation',
        matchedRule: rule.id,
        message:
          'コマナビは学習・キャンパス交流専用の非営利コミュニティです。恋愛勧誘・援助交際・性的目的の表現は利用規約により禁止されています。',
      };
    }
  }

  for (const rule of BLOCK_COMMERCIAL_SCAM_RULES) {
    if (rule.pattern.test(clean)) {
      return {
        ok: false,
        severity: 'block',
        category: 'commercial_scam',
        matchedRule: rule.id,
        message:
          '投資勧誘・マルチ商法・闇バイト等の不審な勧誘表現が検出されたため送信できません。',
      };
    }
  }

  if (options?.isEarlyChat) {
    for (const rule of WARN_EXTERNAL_CONTACT_RULES) {
      if (rule.pattern.test(clean)) {
        return {
          ok: false,
          severity: 'warn',
          category: 'external_contact',
          matchedRule: rule.id,
          message:
            '安全ガイド：初回メッセージでの外部SNS・連絡先交換にはご注意ください。そのまま送信しますか？',
        };
      }
    }
  }

  return { ok: true, severity: 'none' };
}

export function isProhibitedPurposeLabel(label: string): boolean {
  const norm = normalizeSafetyInput(label);
  return /(恋活|恋愛|マッチング|婚活|出会い|彼氏|彼女|デート|パパ活)/.test(norm);
}
