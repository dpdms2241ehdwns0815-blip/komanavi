import { generateWithPreferredAi } from '@/lib/aiClient';
import type { ByokAiProvider, CourseUserReview } from '@/types/komanavi';

export const STANDARD_REVIEW_MIN_CHARS = 30;
export const EVENT_REVIEW_MIN_CHARS = 50;

const BLOCKED_ABUSE_RE =
  /(死ね|しね|殺す|ころす|キモい|きもい|バカ|馬鹿|アホ|カス|ゴミ|クズ|無能|住所特定|晒し|電話番号|LINE\s*ID|line\.me)/i;

/**
 * Real-time moderation check for student course reviews / past-exam memos.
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
      error: `あと${minLen - clean.length}文字以上入力してください（現在${clean.length}文字 / 最低${minLen}文字）`,
    };
  }

  if (/(.)\1{4,}/.test(clean)) {
    return { ok: false, error: '同じ文字の連続入力は登録できません。' };
  }

  const uniqueChars = new Set(clean.replace(/\s+/g, '').split(''));
  if (uniqueChars.size < 8) {
    return { ok: false, error: '授業の様子や評価方法などを自然な文章でご記入ください。' };
  }

  if (/^[0-9a-zA-Z\s!-/:-@[-`{-~]+$/.test(clean) && clean.split(/\s+/).length < 5) {
    return { ok: false, error: '授業・課題・試験に関する内容をご記入ください。' };
  }

  if (BLOCKED_ABUSE_RE.test(clean)) {
    return {
      ok: false,
      error: '誹謗中傷・個人攻撃・外部連絡先などの表現が含まれているため投稿できません。',
    };
  }

  if (params.byokApiKey?.trim()) {
    const aiRes = await generateWithPreferredAi({
      userProvider: params.byokProvider,
      userApiKey: params.byokApiKey,
      systemPrompt:
        '大学の授業レビュー監視として、健全な授業レビューなら "OK"、スパム・誹謗中傷・無関係なら "NG: 理由(25字以内)" とだけ回答してください。',
      userPrompt: clean,
    });
    if (aiRes.ok && aiRes.text) {
      const reply = aiRes.text.trim();
      if (reply.startsWith('NG')) {
        return {
          ok: false,
          error: reply.replace(/^NG[:：\s]*/, '').trim() || '授業レビューとして承認されませんでした。',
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

export interface InlineReviewAiSummary {
  headline: string;
  examPoint: string;
  attendancePoint: string;
  keywords: string[];
  reviewCount: number;
  source: 'ai' | 'extracted';
}

const INLINE_REVIEW_SUMMARY_CACHE_KEY = 'komanavi_inline_review_ai_v2';

function computeReviewFingerprint(courseTitle: string, reviews: CourseUserReview[]): string {
  const raw = `${courseTitle}::${reviews
    .map((r) => `${r.id}:${r.overall}:${r.easiness}:${r.attendance}:${r.examFormat}:${r.comment}`)
    .join('|')}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `rv_${(h >>> 0).toString(16)}_${reviews.length}`;
}

function extractSalientKeywordsFromComments(comments: string[]): string[] {
  const candidates = [
    'レジュメ',
    '過去問',
    '六法',
    '持込可',
    '持込不可',
    '自筆ノート',
    'リアクションペーパー',
    '小テスト',
    'レポート',
    '出席確認',
    '板書',
    'グループワーク',
    'プレゼン',
    '判例',
    'オンデマンド',
    'マークシート',
    '論述',
    '楽単',
    '課題多め',
  ];
  const joined = comments.join(' ');
  const matched = candidates.filter((kw) => joined.includes(kw));
  return matched.slice(0, 5);
}

function buildDynamicExtractedInlineSummary(
  courseTitle: string,
  reviews: CourseUserReview[]
): InlineReviewAiSummary {
  const n = Math.max(1, reviews.length);
  const avgOverall = (reviews.reduce((s, r) => s + r.overall, 0) / n).toFixed(1);
  const avgEasy = (reviews.reduce((s, r) => s + r.easiness, 0) / n).toFixed(1);
  const comments = reviews.map((r) => r.comment.trim()).filter(Boolean);
  const keywords = extractSalientKeywordsFromComments(comments);

  const attendanceCounts: Record<string, number> = {};
  const examCounts: Record<string, number> = {};
  reviews.forEach((r) => {
    if (r.attendance) attendanceCounts[r.attendance] = (attendanceCounts[r.attendance] ?? 0) + 1;
    if (r.examFormat) examCounts[r.examFormat] = (examCounts[r.examFormat] ?? 0) + 1;
  });
  const topAttendance = Object.entries(attendanceCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'シラバス準拠';
  const topExam = Object.entries(examCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '期末評価';

  const examSnippet =
    comments.find((c) => /(試験|テスト|過去問|レポート|持込|出題|論述|小テスト)/.test(c)) ?? comments[0] ?? '';
  const attSnippet =
    comments.find((c) => /(出席|欠席|リアクション|毎回|確認|課題)/.test(c) && c !== examSnippet) ?? '';

  const conciseExam = examSnippet
    ? examSnippet.length > 56
      ? `${examSnippet.slice(0, 55)}…`
      : examSnippet
    : `${topExam}中心の評価傾向が報告されています。`;
  const conciseAtt = attSnippet
    ? attSnippet.length > 56
      ? `${attSnippet.slice(0, 55)}…`
      : attSnippet
    : `出席確認は「${topAttendance}」の報告が中心です。`;

  return {
    headline: `受講生${reviews.length}名の集計（総合★${avgOverall}・単位取得しやすさ★${avgEasy}）${
      keywords.length > 0 ? ` · 頻出語: ${keywords.slice(0, 3).join('・')}` : ''
    }`,
    examPoint: `試験・評価（${topExam}）: ${conciseExam}`,
    attendancePoint: `出席・普段の進行（${topAttendance}）: ${conciseAtt}`,
    keywords,
    reviewCount: reviews.length,
    source: 'extracted',
  };
}

/**
 * Synthesizes an inline Student Review AI Summary directly reflecting actual submitted student comments.
 * Automatically re-computes whenever new reviews are added or deleted.
 */
export async function generateInlineStudentReviewSummary(params: {
  courseTitle: string;
  professor: string;
  reviews: CourseUserReview[];
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
}): Promise<InlineReviewAiSummary | null> {
  const { courseTitle, professor, reviews, byokProvider, byokApiKey } = params;
  if (!reviews || reviews.length === 0) return null;

  const fp = computeReviewFingerprint(courseTitle, reviews);
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(INLINE_REVIEW_SUMMARY_CACHE_KEY);
      const cache = raw ? (JSON.parse(raw) as Record<string, InlineReviewAiSummary>) : {};
      if (cache[fp]) return cache[fp];
    } catch {
      // ignore
    }
  }

  const extracted = buildDynamicExtractedInlineSummary(courseTitle, reviews);
  const joined = reviews
    .slice(0, 12)
    .map((r, i) => `${i + 1}. ★${r.overall}/楽単★${r.easiness} 出席:${r.attendance} 試験:${r.examFormat} 「${r.comment}」`)
    .join('\n');

  const aiRes = await generateWithPreferredAi({
    userProvider: byokProvider,
    userApiKey: byokApiKey,
    systemPrompt:
      '大学の在学生授業レビューを客観的に要約するアシスタントです。宣伝文句を一切含めず、投稿されたレビュー内容のみを根拠に有効なJSONだけを返してください。',
    userPrompt: `科目: ${courseTitle} (${professor}) / レビュー${reviews.length}件\n${joined}\n\n以下のJSON形式で出力:\n{"headline":"全体の傾向1文(45〜75字)","examPoint":"試験・課題・持込に関する具体的傾向(40〜75字)","attendancePoint":"出席・授業進行のリアル(35〜70字)","keywords":["キーワード1","キーワード2","キーワード3"]}`,
  });

  if (aiRes.ok && aiRes.text) {
    try {
      const cleaned = aiRes.text.replace(/```json\s*|```/gi, '').trim();
      const parsed = JSON.parse(cleaned) as Partial<InlineReviewAiSummary>;
      if (parsed.headline && parsed.examPoint && parsed.attendancePoint) {
        const result: InlineReviewAiSummary = {
          headline: String(parsed.headline).trim(),
          examPoint: String(parsed.examPoint).trim(),
          attendancePoint: String(parsed.attendancePoint).trim(),
          keywords: Array.isArray(parsed.keywords)
            ? parsed.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 5)
            : extracted.keywords,
          reviewCount: reviews.length,
          source: 'ai',
        };
        if (typeof window !== 'undefined') {
          try {
            const raw = window.localStorage.getItem(INLINE_REVIEW_SUMMARY_CACHE_KEY);
            const cache = raw ? (JSON.parse(raw) as Record<string, InlineReviewAiSummary>) : {};
            cache[fp] = result;
            window.localStorage.setItem(INLINE_REVIEW_SUMMARY_CACHE_KEY, JSON.stringify(cache));
          } catch {
            // ignore
          }
        }
        return result;
      }
    } catch {
      // fall back to extracted summary
    }
  }

  return extracted;
}

/**
 * Generates a 5-criterion summary across student reviews & past-exam memos.
 * Uses Gemini 4 when available and falls back to real comment content extraction.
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

  if (reviews.length > 0) {
    const joined = reviews
      .slice(0, 15)
      .map((r, i) => `${i + 1}. ★${r.overall} / 出席:${r.attendance} / 試験:${r.examFormat} / 「${r.comment}」`)
      .join('\n');
    const aiRes = await generateWithPreferredAi({
      userProvider: byokProvider,
      userApiKey: byokApiKey,
      systemPrompt:
        '大学講義レビュー要約AIとして、実際のレビューコメント内容を反映した5行を "見出し|要約文(40〜70字)" 形式で出力してください。見出しは ① 授業の進行・充実度 ② 出席確認・課題負担 ③ 試験・過去問傾向 ④ 採点・単位取得目安 ⑤ 受講時の注意点 の5項目です。',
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

  const inline = buildDynamicExtractedInlineSummary(courseTitle, reviews);
  const latestComment = reviews[0]?.comment?.trim() ?? '';

  return [
    {
      label: '① 授業の進行・充実度',
      body: `充実度平均 ★${avgFulfill}（${reviews.length}件）。${
        inline.keywords.length > 0 ? `${inline.keywords.join('・')}に関する言及が多く見られます。` : '講義資料と解説のバランスが評価されています。'
      }`,
    },
    {
      label: '② 出席確認・課題負担',
      body: `${inline.attendancePoint}（課題負担スコア ★${avgWork}）`,
    },
    {
      label: '③ 試験・過去問傾向',
      body: inline.examPoint,
    },
    {
      label: '④ 採点・単位取得目安',
      body: `総合 ★${avgOverall} / 単位取得しやすさ ★${avgEasy}。評価配分に沿って提出物と試験範囲を押さえるのが確実です。`,
    },
    {
      label: '⑤ 直近の受講者コメント抜粋',
      body: latestComment
        ? `「${latestComment.length > 62 ? `${latestComment.slice(0, 61)}…` : latestComment}」`
        : `${professor}教員のシラバス基準を事前に確認しておきましょう。`,
    },
  ];
}
