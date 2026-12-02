import { callUserByokAi } from '@/lib/aiClient';
import type { ByokAiProvider, CourseUserReview } from '@/types/komanavi';

export const STANDARD_REVIEW_MIN_CHARS = 30;
export const EVENT_REVIEW_MIN_CHARS = 50;

const BLOCKED_ABUSE_RE =
  /(死ね|しね|殺す|ころす|キモい|きもい|バカ|馬鹿|アホ|カス|ゴミ|クズ|無能|住所特定|晒し|電話番号|LINE\s*ID|line\.me)/i;

/**
 * Real-time moderation check for student course reviews / past-exam memos.
 * Rejects gibberish, repeated character stuffing, emojis-only spam, and abusive/personal attacks,
 * and runs AI moderation when user BYOK AI key is available.
 */
export async function moderateCourseReview(params: {
  text: string;
  isRewardEvent?: boolean;
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const clean = params.text.trim();
  const minLen = params.isRewardEvent ? EVENT_REVIEW_MIN_CHARS : STANDARD_REVIEW_MIN_CHARS;

  if (clean.length < minLen) {
    return {
      ok: false,
      error: `あと${minLen - clean.length}文字以上、授業内容や試験対策が伝わる文章を入力してください（現在${clean.length}文字 / 最低${minLen}文字）`,
    };
  }

  if (/(.)\1{4,}/.test(clean)) {
    return { ok: false, error: '同じ文字の連続入力は登録できません。実体験に基づくレビューをご記入ください。' };
  }

  const uniqueChars = new Set(clean.replace(/\s+/g, '').split(''));
  if (uniqueChars.size < 8) {
    return { ok: false, error: '意味のある自然な文章として認識できませんでした。授業の様子や評価方法などを具体的にご記入ください。' };
  }

  if (/^[0-9a-zA-Z\s!-/:-@[-`{-~]+$/.test(clean) && clean.split(/\s+/).length < 5) {
    return { ok: false, error: 'テスト・課題・授業内容に関する自然なレビュー文をご記入ください。' };
  }

  if (BLOCKED_ABUSE_RE.test(clean)) {
    return {
      ok: false,
      error: '誹謗中傷・個人攻撃・外部連絡先などの不適切な表現が含まれているため投稿できません。',
    };
  }

  const apiKey = params.byokApiKey?.trim();
  if (apiKey && params.byokProvider) {
    const aiRes = await callUserByokAi({
      provider: params.byokProvider,
      apiKey,
      systemPrompt:
        'あなたは大学の授業レビューのリアルタイム監視AIです。入力文が「授業・試験・課題に関するまともで健全な日本語レビュー」なら "OK"、無意味な羅列・スパム・誹謗中傷・無関係なら "NG: 理由(30字以内)" とだけ回答してください。',
      userPrompt: clean,
    });
    if (aiRes.ok && aiRes.text) {
      const reply = aiRes.text.trim();
      if (reply.startsWith('NG')) {
        return {
          ok: false,
          error: reply.replace(/^NG[:：\s]*/, '').trim() || 'AI審査により正常な授業レビュー文として承認されませんでした。',
        };
      }
    }
  }

  return { ok: true };
}

export interface ReviewFiveCriteriaSummaryItem {
  label: string;
  body: string;
}

/**
 * Generates a 5-criterion summary across student reviews & past-exam memos
 * (used when reviews exceed 5 and user opens the dedicated full review window).
 */
export async function summarizeCourseReviewsFiveAxes(params: {
  courseTitle: string;
  professor: string;
  reviews: CourseUserReview[];
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
}): Promise<ReviewFiveCriteriaSummaryItem[]> {
  const { courseTitle, professor, reviews, byokProvider, byokApiKey } = params;
  const n = Math.max(1, reviews.length);
  const avgOverall = (reviews.reduce((s, r) => s + r.overall, 0) / n).toFixed(1);
  const avgEasy = (reviews.reduce((s, r) => s + r.easiness, 0) / n).toFixed(1);
  const avgFulfill = (reviews.reduce((s, r) => s + (r.fulfillment ?? r.overall), 0) / n).toFixed(1);
  const avgWork = (reviews.reduce((s, r) => s + (r.workload ?? r.easiness), 0) / n).toFixed(1);

  const key = byokApiKey?.trim();
  if (key && byokProvider && reviews.length > 0) {
    const joined = reviews
      .slice(0, 12)
      .map((r, i) => `${i + 1}. ★${r.overall} / 出席:${r.attendance} / 試験:${r.examFormat} / 「${r.comment}」`)
      .join('\n');
    const aiRes = await callUserByokAi({
      provider: byokProvider,
      apiKey: key,
      systemPrompt:
        'あなたは大学講義レビュー要約AIです。以下の5行をそれぞれ1行の "見出し|要約文(40〜65字)" 形式で出力してください。見出しは固定で 1)授業のわかりやすさ 2)出席・課題の負担 3)テスト・過去問傾向 4)採点・単位の取りやすさ 5)履修前アドバイス の5項目です。',
      userPrompt: `科目: ${courseTitle} (${professor})\nレビュー数: ${reviews.length}件\n${joined}`,
    });
    if (aiRes.ok && aiRes.text) {
      const lines = aiRes.text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.includes('|'))
        .slice(0, 5);
      if (lines.length === 5) {
        return lines.map((line) => {
          const [label, ...rest] = line.split('|');
          return { label: label.replace(/^[0-9)）.、\s]+/, '').trim(), body: rest.join('|').trim() };
        });
      }
    }
  }

  const attendanceCounts: Record<string, number> = {};
  const examFormats: string[] = [];
  reviews.forEach((r) => {
    attendanceCounts[r.attendance] = (attendanceCounts[r.attendance] ?? 0) + 1;
    if (r.examFormat) examFormats.push(r.examFormat);
  });
  const topAttendance = Object.entries(attendanceCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '講義内確認';
  const topExam = examFormats[0] ?? '定期試験・レポート';

  return [
    {
      label: '① 授業のわかりやすさ・充実度',
      body: `全${reviews.length}件の平均充実度は ★${avgFulfill}。板書・配布資料をベースにポイントを押さえた進行が高評価です。`,
    },
    {
      label: '② 出席確認・課題のリアルな負担',
      body: `最多報告は「${topAttendance}」。課題の少なさ平均は ★${avgWork} で、定期提出物を溜めなければ負担は抑えられます。`,
    },
    {
      label: '③ 過去問傾向・テスト形式',
      body: `主な形式は「${topExam}」。レビューではレジュメの重要語句・過去出題パターンの復習が有効と多く挙げられています。`,
    },
    {
      label: '④ 採点バランス・楽単目安',
      body: `総合平均 ★${avgOverall} / 楽単度 ★${avgEasy}。評価割合に沿って中間課題と出席を押さえると安定して単位取得しやすい科目です。`,
    },
    {
      label: '⑤ 履修前のワンポイント',
      body: `直近の在学生メモを確認し、持ち込み可否や${professor}先生の採点基準を把握した上で履修計画に組み込むのがおすすめです。`,
    },
  ];
}
