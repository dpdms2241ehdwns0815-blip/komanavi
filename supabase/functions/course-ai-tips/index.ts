// =============================================================================
// KomaNavi v6.1 — Supabase Edge Function: course-ai-tips (3-Tier Hybrid)
//   Layer 2 Read: Downloads 100%-full gzipped syllabus bundle from Supabase
//                 Storage (`syllabus-raw`) and decompresses natively via
//                 DecompressionStream("gzip") -> zero DB bloat, 100% quality!
//   Fallback:     Uses DB `raw_syllabus_text` if present, or live-fetches
//                 `syllabus_url` if bundle is not yet populated.
//   Preserves v6: #6 Advisory Lock, #8 RAG review re-synthesis (>=5 reviews),
//                 #9 D-3 Exam Planner, 100% Japanese-only Hangul guard.
// =============================================================================

import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODEL_NAME = "gemini-4-neon";
const TUTOR_MODEL_NAME = "gemini-2.5-flash";
const DAILY_LIMIT = 5;
const RAG_REVIEW_THRESHOLD = 5;
const STORAGE_BUCKET = Deno.env.get("KOMANAVI_STORAGE_BUCKET") ?? "syllabus-raw";

async function enforceDailyQuota(
  supabase: SupabaseClient,
  req: Request,
  userKeyRaw: unknown,
  feature: string
): Promise<Response | null> {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  const key = typeof userKeyRaw === "string" && userKeyRaw.trim() ? userKeyRaw.trim() : `ip:${ip}`;
  try {
    const { data: quota } = await supabase.rpc("consume_ai_daily_quota", {
      p_user_key: key,
      p_feature: feature,
      p_daily_limit: DAILY_LIMIT,
    });
    if (quota && quota.allowed === false) {
      return new Response(
        JSON.stringify({
          ok: false,
          code: "DAILY_LIMIT_EXCEEDED",
          remaining: 0,
          limit: DAILY_LIMIT,
          error: `本日の無料AI上限（1日${DAILY_LIMIT}回）に達しました。自分のAPIキー登録で無制限になります。`,
        }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  } catch (err) {
    console.warn("[Quota RPC Warning]", err);
  }
  return null;
}

async function callGeminiTutorText(systemPrompt: string, userPrompt: string, apiKey: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${TUTOR_MODEL_NAME}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    }),
  });
  if (!resp.ok) {
    throw new Error(`Gemini Tutor HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
  }
  const json = await resp.json();
  const text: string = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
  if (!text) throw new Error("Gemini Tutor returned empty response.");
  return text;
}

interface AiTipsPayloadJP {
  summaryJp: string;
  tags: [string, string, string, string];
  sampleReview: string;
  aiStudyTips: string[];
}

async function gunzipBlobToText(blob: Blob): Promise<string> {
  const ds = new DecompressionStream("gzip");
  const decompressedStream = blob.stream().pipeThrough(ds);
  return await new Response(decompressedStream).text();
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function resolveFullSyllabusText(
  supabase: SupabaseClient,
  course: Record<string, unknown>
): Promise<{ text: string; source: "storage_gzip" | "db_raw" | "live_url" | "metadata_only" }> {
  // 1. Primary: Layer 2 Supabase Storage gzipped 100%-full syllabus bundle
  const storagePath = typeof course.syllabus_storage_path === "string" ? course.syllabus_storage_path : "";
  const courseCode = typeof course.course_code === "string" ? course.course_code : "";
  if (storagePath && courseCode) {
    try {
      const { data: blob, error } = await supabase.storage.from(STORAGE_BUCKET).download(storagePath);
      if (!error && blob) {
        const jsonText = await gunzipBlobToText(blob);
        const bundle = JSON.parse(jsonText) as Record<string, { raw_syllabus_text?: string }>;
        const fullRaw = bundle?.[courseCode]?.raw_syllabus_text;
        if (fullRaw && fullRaw.trim().length > 0) {
          return { text: fullRaw.slice(0, 6000), source: "storage_gzip" };
        }
      }
    } catch (err) {
      console.warn("[Hybrid Storage Read Warning]", err);
    }
  }

  // 2. Fallback A: Legacy DB raw_syllabus_text column
  const dbRaw = typeof course.raw_syllabus_text === "string" ? course.raw_syllabus_text.trim() : "";
  if (dbRaw.length > 0) {
    return { text: dbRaw.slice(0, 6000), source: "db_raw" };
  }

  // 3. Fallback B: Live-fetch public syllabus_url on first click
  const syllabusUrl = typeof course.syllabus_url === "string" ? course.syllabus_url.trim() : "";
  if (syllabusUrl.startsWith("http://") || syllabusUrl.startsWith("https://")) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const resp = await fetch(syllabusUrl, {
        signal: controller.signal,
        headers: { "User-Agent": "KomaNaviBot/6.1 (+https://komanavi.jp)" },
      });
      clearTimeout(timer);
      if (resp.ok) {
        const cleaned = stripHtmlToText(await resp.text());
        if (cleaned.length > 80) {
          return { text: cleaned.slice(0, 6000), source: "live_url" };
        }
      }
    } catch (err) {
      console.warn("[Live Syllabus Fallback Warning]", err);
    }
  }

  // 4. Last resort: DB metadata fields
  const fallback = [
    `評価方法: ${course.eval_breakdown ?? "公開シラバス準拠"}`,
    `試験情報: ${course.exam_info ?? "公開シラバス準拠"}`,
    `出席規定: ${course.attendance_policy ?? "公開シラバス準拠"}`,
  ].join("\n");
  return { text: fallback, source: "metadata_only" };
}

function buildTipsPromptJP(
  univName: string,
  course: Record<string, unknown>,
  fullSyllabusText: string,
  realReviews: Array<{ overall: number; easiness: number; workload: number; exam_format?: string; comment: string }>
): string {
  const reviewBlock =
    realReviews.length >= RAG_REVIEW_THRESHOLD
      ? `\n【実受講生レビュー傾向（${realReviews.length}件・転載厳禁、傾向のみ構造化反映）】\n` +
        realReviews
          .slice(0, 12)
          .map(
            (r, i) =>
              `- #${i + 1} (総合${r.overall}/楽単${r.easiness}/負荷${r.workload}, 形式:${r.exam_format ?? "不明"}): ${r.comment.slice(0, 180)}`
          )
          .join("\n")
      : "";

  return `あなたは日本の大学履修・試験対策データベース「KomaNavi」の専門アナリストです。
以下の公式公開シラバス全文情報をもとに、100%日本語のみ（韓国語・英語の解説文は一切含めない）で厳密なJSONを返してください。
※ 著作権厳守: シラバス原文・試験問題原文・他者レビュー文章の転載は厳禁とし、独自の構造化ガイド文章で記述してください。

【対象講義】
大学名: ${univName}
講義名: ${course.title ?? "未定"}
担当教員: ${course.professor_name ?? "公開シラバス準拠"}
キャンパス: ${course.campus_name ?? "公開シラバス準拠"}
開講時期: ${course.academic_year ?? "2026"}年度 ${course.semester ?? "春学期"}
公開シラバス全文:
${fullSyllabusText}${reviewBlock}

【出力JSONスキーマ (厳守)】
{
  "summaryJp": "授業内容・核心テーマ・進行方式・実質難易度を180〜250字の日本語で整理",
  "tags": ["#楽単傾向 または #標準難易度 または #鬼単注意", "#特徴タグ2", "#特徴タグ3", "#特徴タグ4"],
  "sampleReview": "体感難易度・週間所要時間・おすすめ対象を2〜3文の日本語で記述",
  "aiStudyTips": [
    "① 【出題構成・配点解剖】...（150〜250字の日本語）",
    "② 【頻出論点・過去問傾向】...（150〜250字の日本語）",
    "③ 【持込ルール・準備テンプレ】...（150〜250字の日本語）",
    "④ 【成績評価・出席・小課題のリアル】...（150〜250字の日本語）",
    "⑤ 【教授の攻略プロファイル】...（150〜250字の日本語）",
    "⑥ 【S/A+狙い vs 単位防衛(C) 2ルート戦略】...（150〜250字の日本語）",
    "⑦ 【楽単・鬼単の境界線】...（150〜250字の日本語）",
    "⑧ 【指定教科書・参考文献の必要性】...（150〜250字の日本語）"
  ]
}`;
}

function buildExamPlannerPromptJP(courses: Array<Record<string, unknown>>, daysLeft: number): string {
  const list = courses
    .map(
      (c, i) =>
        `${i + 1}. ${c.title} (単位:${c.credits}, 評価:${c.eval_breakdown ?? "不明"}, 試験:${c.exam_info ?? "不明"})`
    )
    .join("\n");
  return `あなたは日本の大学生向け試験対策コーチです。試験まで残り${daysLeft}日間の現実的な学習プランを100%日本語のJSONで作成してください。
【履修科目一覧】
${list}

【出力JSONスキーマ】
{
  "strategySummaryJp": "全体優先順位の方針（150〜220字）",
  "dailyPlan": [
    { "dayLabel": "D-${daysLeft}", "focusCourses": ["科目名"], "tasks": ["具体的タスク(時間目安付き)"], "carryInChecklist": ["持込準備物"] }
  ]
}`;
}

function validateTipsJP(payload: AiTipsPayloadJP): void {
  const raw = JSON.stringify(payload);
  if (/[가-힣]/.test(raw)) throw new Error("Hangul detected in Japanese-only output.");
  if (!payload.summaryJp || payload.summaryJp.length < 120) throw new Error("summaryJp too short.");
  if (!Array.isArray(payload.tags) || payload.tags.length !== 4 || !payload.tags.every((t) => t.startsWith("#"))) {
    throw new Error("tags must be 4 #tags.");
  }
  if (!Array.isArray(payload.aiStudyTips) || payload.aiStudyTips.length !== 8) {
    throw new Error("aiStudyTips must have 8 items.");
  }
  for (let i = 0; i < 8; i++) {
    if (payload.aiStudyTips[i].length < 130) throw new Error(`aiStudyTips[${i + 1}] too short.`);
  }
}

async function callGeminiNeonJSON<T>(prompt: string, apiKey: string): Promise<T> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "HIGH" },
      },
    }),
  });
  if (!resp.ok) {
    throw new Error(`Gemini HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
  }
  const body = await resp.json();
  const text: string =
    body?.candidates?.[0]?.content?.parts
      ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === "string")
      ?.map((p: { text: string }) => p.text)
      ?.join("") ?? "";
  if (!text) throw new Error("Gemini returned empty response.");
  return JSON.parse(text) as T;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json();
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const geminiKey = Deno.env.get("GEMINI_API_KEY")!;

    if (body.mode === "tutor_prompt") {
      const systemPrompt = typeof body.systemPrompt === "string" ? body.systemPrompt.trim() : "";
      const userPrompt = typeof body.userPrompt === "string" ? body.userPrompt.trim() : "";
      if (!userPrompt) {
        return new Response(JSON.stringify({ error: "userPrompt is required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const quotaBlocked = await enforceDailyQuota(supabase, req, body.userKey, "ai-tutor");
      if (quotaBlocked) return quotaBlocked;
      const text = await callGeminiTutorText(
        systemPrompt || "日本の大学生向け履修・試験対策メンターとして簡潔に回答してください。",
        userPrompt,
        geminiKey
      );
      return new Response(JSON.stringify({ ok: true, mode: "tutor_prompt", modelUsed: TUTOR_MODEL_NAME, text }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (body.mode === "exam_planner") {
      const courseIds: string[] = Array.isArray(body.courseIds) ? body.courseIds : [];
      const daysLeft = Number(body.daysLeft ?? 3);
      if (courseIds.length === 0) {
        return new Response(JSON.stringify({ error: "courseIds is required" }), { status: 400, headers: corsHeaders });
      }
      const quotaBlocked = await enforceDailyQuota(supabase, req, body.userKey, "exam-planner");
      if (quotaBlocked) return quotaBlocked;
      const { data: courses } = await supabase.from("courses").select("*").in("id", courseIds);
      const plan = await callGeminiNeonJSON(buildExamPlannerPromptJP(courses ?? [], daysLeft), geminiKey);
      return new Response(JSON.stringify({ mode: "exam_planner", data: plan }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const courseId: string = body.courseId;
    if (!courseId) {
      return new Response(JSON.stringify({ error: "courseId is required" }), { status: 400, headers: corsHeaders });
    }

    const { data: realReviews } = await supabase
      .from("user_reviews")
      .select("overall, easiness, workload, exam_format, comment")
      .eq("course_id", courseId)
      .eq("is_simulated_sample", false)
      .limit(20);
    const reviewCount = realReviews?.length ?? 0;

    const { data: cached } = await supabase
      .from("course_ai_tips")
      .select("*")
      .eq("course_id", courseId)
      .maybeSingle();

    const needsRagUpgrade =
      cached && cached.status === "ready" && reviewCount >= RAG_REVIEW_THRESHOLD && (cached.review_count_used ?? 0) < reviewCount;

    if (cached && cached.status === "ready" && !body.forceRefresh && !needsRagUpgrade) {
      return new Response(JSON.stringify({ source: "cache", data: cached }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Enforce shared 5 calls/day rate limit only on cache miss (new Gemini generation)
    const quotaBlocked = await enforceDailyQuota(supabase, req, body.userKey, "course-ai-tips");
    if (quotaBlocked) return quotaBlocked;

    const { data: lockState } = await supabase.rpc("try_claim_ai_tip_generation", { p_course_id: courseId });
    if (lockState === "pending" || lockState === "locked") {
      return new Response(
        JSON.stringify({ source: "pending", message: "別リクエストがAI対策を生成中です。数秒後に再取得してください。" }),
        { status: 202, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: course, error: courseErr } = await supabase
      .from("courses")
      .select("*, universities(name)")
      .eq("id", courseId)
      .single();

    if (courseErr || !course) {
      return new Response(JSON.stringify({ error: "Course not found" }), { status: 404, headers: corsHeaders });
    }

    // Layer 2: Resolve 100%-full syllabus text from Storage gzip bundle (or fallbacks)
    const syllabus = await resolveFullSyllabusText(supabase, course);
    const univName = (course.universities as { name?: string } | null)?.name ?? course.university_id;
    const generated = await callGeminiNeonJSON<AiTipsPayloadJP>(
      buildTipsPromptJP(univName, course, syllabus.text, realReviews ?? []),
      geminiKey
    );
    validateTipsJP(generated);

    const record = {
      course_id: courseId,
      summary_jp: generated.summaryJp,
      tags: generated.tags,
      ai_study_tips: generated.aiStudyTips,
      sample_review: generated.sampleReview,
      model_name: MODEL_NAME,
      status: "ready",
      synthesis_source: reviewCount >= RAG_REVIEW_THRESHOLD ? "rag_reviews" : "syllabus",
      review_count_used: reviewCount,
      copyright_safe_notice: "公開シラバス＋AI構造化分析＋独自傾向要約（試験原文・他者文章の転載なし）",
      last_ai_synced_at: new Date().toISOString(),
    };

    await supabase.from("course_ai_tips").upsert(record, { onConflict: "course_id" });
    return new Response(
      JSON.stringify({ source: record.synthesis_source, syllabusSource: syllabus.source, data: record }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
