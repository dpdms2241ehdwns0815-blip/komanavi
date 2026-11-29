// =============================================================================
// KomaNavi v6 — Supabase Edge Function: course-ai-tips (Features #6, #8, #9)
//   #6: PostgreSQL Advisory Lock + pending status (同時クリック重複課金防止)
//   #8: 実ユーザーレビュー5件以上でRAG自動再合成 (rag_reviews モード)
//   #9: 試験直前 D-3 生存プランナー生成 (mode: "exam_planner")
// =============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PRIMARY_MODEL_NAME = "gemini-4-neon";
const FALLBACK_MODEL_NAME = "gemini-4-hydrogen";
const RAG_REVIEW_THRESHOLD = 5;

interface AiTipsPayloadJP {
  summaryJp: string;
  tags: [string, string, string, string];
  sampleReview: string;
  aiStudyTips: string[];
}

function buildTipsPromptJP(
  univName: string,
  course: Record<string, unknown>,
  realReviews: Array<{ overall: number; easiness: number; workload: number; exam_format?: string; comment: string }>
): string {
  const rawText = String(course.raw_syllabus_text ?? "").slice(0, 3200);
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
以下の公式公開シラバス情報をもとに、100%日本語のみ（韓国語・英語の解説文は一切含めない）で厳密なJSONを返してください。
※ 著作権厳守: シラバス原文・試験問題原文・他者レビュー文章の転載は厳禁とし、独自の構造化ガイド文章で記述してください。

【対象講義】
大学名: ${univName}
講義名: ${course.title ?? "未定"}
担当教員: ${course.professor_name ?? "公開シラバス準拠"}
キャンパス: ${course.campus_name ?? "公開シラバス準拠"}
開講時期: ${course.academic_year ?? "2026"}年度 ${course.semester ?? "春学期"}
公開シラバス抜粋:
${rawText}${reviewBlock}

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

async function callGeminiModelJSON<T>(prompt: string, apiKey: string, modelName: string): Promise<{ ok: true; data: T } | { ok: false; status: number; errorText: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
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
    return { ok: false, status: resp.status, errorText: (await resp.text()).slice(0, 400) };
  }
  const body = await resp.json();
  const text: string =
    body?.candidates?.[0]?.content?.parts
      ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === "string")
      ?.map((p: { text: string }) => p.text)
      ?.join("") ?? "";
  if (!text) throw new Error(`Gemini (${modelName}) returned empty response.`);
  return { ok: true, data: JSON.parse(text) as T };
}

async function callGeminiWithFallbackJSON<T>(prompt: string, apiKey: string): Promise<{ data: T; modelUsed: string; fallbackReason?: string }> {
  const primary = await callGeminiModelJSON<T>(prompt, apiKey, PRIMARY_MODEL_NAME);
  if (primary.ok) {
    return { data: primary.data, modelUsed: PRIMARY_MODEL_NAME };
  }
  if (primary.status === 429 || primary.status === 403 || primary.status === 404) {
    const fallback = await callGeminiModelJSON<T>(prompt, apiKey, FALLBACK_MODEL_NAME);
    if (fallback.ok) {
      return {
        data: fallback.data,
        modelUsed: FALLBACK_MODEL_NAME,
        fallbackReason: `${PRIMARY_MODEL_NAME} HTTP ${primary.status}: ${primary.errorText}`,
      };
    }
    throw new Error(
      `Gemini primary (${PRIMARY_MODEL_NAME}) HTTP ${primary.status} & fallback (${FALLBACK_MODEL_NAME}) HTTP ${fallback.status}: ${fallback.errorText}`
    );
  }
  throw new Error(`Gemini (${PRIMARY_MODEL_NAME}) HTTP ${primary.status}: ${primary.errorText}`);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let supabaseClient: ReturnType<typeof createClient> | null = null;
  let claimedCourseId: string | null = null;

  try {
    const body = await req.json();
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    supabaseClient = supabase;
    const geminiKey = Deno.env.get("GEMINI_API_KEY")!;

    // [#9] 試験直前 D-3 生存プランナーモード
    if (body.mode === "exam_planner") {
      const courseIds: string[] = Array.isArray(body.courseIds) ? body.courseIds : [];
      const daysLeft = Number(body.daysLeft ?? 3);
      if (courseIds.length === 0) {
        return new Response(JSON.stringify({ error: "courseIds is required" }), { status: 400, headers: corsHeaders });
      }
      const { data: courses } = await supabase.from("courses").select("*").in("id", courseIds);
      const { data: plan, modelUsed } = await callGeminiWithFallbackJSON(buildExamPlannerPromptJP(courses ?? [], daysLeft), geminiKey);
      return new Response(JSON.stringify({ mode: "exam_planner", modelUsed, data: plan }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const courseId: string = body.courseId;
    if (!courseId) {
      return new Response(JSON.stringify({ error: "courseId is required" }), { status: 400, headers: corsHeaders });
    }

    // [#8] 実ユーザーレビュー件数を確認し、5件以上でRAG再合成が必要か判定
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

    // [#6] PostgreSQL Advisory Lock による同時実行重複防止
    const { data: lockState } = await supabase.rpc("try_claim_ai_tip_generation", { p_course_id: courseId });
    if (lockState === "pending" || lockState === "locked") {
      return new Response(JSON.stringify({ source: "pending", message: "別リクエストがAI対策を生成中です。数秒後に再取得してください。" }), {
        status: 202,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (lockState === "claimed") {
      claimedCourseId = courseId;
    }

    const { data: course, error: courseErr } = await supabase
      .from("courses")
      .select("*, universities(name)")
      .eq("id", courseId)
      .single();

    if (courseErr || !course) {
      if (claimedCourseId) {
        await supabase.from("course_ai_tips").update({ status: "failed" }).eq("course_id", claimedCourseId);
      }
      return new Response(JSON.stringify({ error: "Course not found" }), { status: 404, headers: corsHeaders });
    }

    const univName = (course.universities as { name?: string } | null)?.name ?? course.university_id;
    const { data: generated, modelUsed, fallbackReason } = await callGeminiWithFallbackJSON<AiTipsPayloadJP>(
      buildTipsPromptJP(univName, course, realReviews ?? []),
      geminiKey
    );
    validateTipsJP(generated);

    const record = {
      course_id: courseId,
      summary_jp: generated.summaryJp,
      tags: generated.tags,
      ai_study_tips: generated.aiStudyTips,
      sample_review: generated.sampleReview,
      model_name: modelUsed,
      status: "ready",
      synthesis_source: reviewCount >= RAG_REVIEW_THRESHOLD ? "rag_reviews" : "syllabus",
      review_count_used: reviewCount,
      copyright_safe_notice: "公開シラバス＋AI構造化分析＋独自傾向要約（試験原文・他者文章の転載なし）",
      last_ai_synced_at: new Date().toISOString(),
    };

    await supabase.from("course_ai_tips").upsert(record, { onConflict: "course_id" });
    return new Response(JSON.stringify({ source: record.synthesis_source, modelUsed, fallbackReason: fallbackReason ?? null, data: record }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    if (supabaseClient && claimedCourseId) {
      await supabaseClient.from("course_ai_tips").update({ status: "failed" }).eq("course_id", claimedCourseId);
    }
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
