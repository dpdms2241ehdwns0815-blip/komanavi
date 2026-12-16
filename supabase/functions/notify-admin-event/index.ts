// Supabase Edge Function: notify-admin-event
// Server-verified operational push relay to admin accounts (`raw_app_meta_data->>'role' = 'admin'`)
// Handles:
//   - report (board post report / user / takedown report) -> adminTab: 'reports'
//   - support_ticket -> adminTab: 'tickets'
// Deploy: npx supabase functions deploy notify-admin-event --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { notifyAdminsViaPush, type AdminAlertTab } from '../_shared/adminPush.ts';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  jsonResponse,
  verifySupabaseUserJwt,
} from '../_shared/security.ts';

type AdminEventKind =
  | 'post_report'
  | 'feed_report'
  | 'group_report'
  | 'takedown_report'
  | 'support_ticket';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const internalCronSecret = (Deno.env.get('INTERNAL_CRON_SECRET') ?? '').trim();
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: 'CONFIG_MISSING' }, 503);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const auth = await verifySupabaseUserJwt(req, admin);
    if (!auth.ok) return auth.response;

    const rateBlocked = await enforceRateLimitV10(
      admin,
      `admin_alert:user:${auth.userId}`,
      12,
      60,
      '通知送信が多すぎます。しばらくお待ちください。'
    );
    if (rateBlocked) return rateBlocked;

    const body = (await req.json().catch(() => ({}))) as {
      eventKind?: AdminEventKind;
      targetId?: string;
      summary?: string;
    };

    const eventKind = body.eventKind;
    const targetId = (body.targetId ?? '').trim();
    const clip = (s: string, max = 90) => {
      const clean = s.replace(/\s+/g, ' ').trim();
      return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
    };

    let adminTab: AdminAlertTab = 'reports';
    let title = 'コマナビ運営アラート';
    let message = '';
    let sourceRef = '';
    const extraData: Record<string, string> = {};

    if (eventKind === 'post_report') {
      if (!UUID_RE.test(targetId)) {
        return jsonResponse({ ok: false, error: 'INVALID_TARGET_ID' }, 400);
      }
      const [{ data: reportRow }, { data: postRow }] = await Promise.all([
        admin
          .from('post_reports')
          .select('post_id')
          .eq('post_id', targetId)
          .eq('reporter_id', auth.userId)
          .maybeSingle(),
        admin
          .from('posts')
          .select('id, title, report_count, is_blinded')
          .eq('id', targetId)
          .maybeSingle(),
      ]);
      if (!reportRow || !postRow) {
        return jsonResponse({ ok: false, error: 'REPORT_NOT_VERIFIED' }, 403);
      }
      adminTab = 'reports';
      title = postRow.is_blinded ? '投稿が自動非表示になりました' : '新しい投稿通報を受付';
      message = `${clip(String(postRow.title ?? '無題の投稿'), 36)}（通報${Number(postRow.report_count ?? 1)}件）`;
      sourceRef = `post_report:${targetId}`;
      extraData.postId = targetId;
    } else if (eventKind === 'feed_report') {
      if (!UUID_RE.test(targetId)) {
        return jsonResponse({ ok: false, error: 'INVALID_TARGET_ID' }, 400);
      }
      const [{ data: reportRow }, { data: feedRow }] = await Promise.all([
        admin
          .from('campus_feed_reports')
          .select('post_id')
          .eq('post_id', targetId)
          .eq('reporter_id', auth.userId)
          .maybeSingle(),
        admin
          .from('campus_feed_posts')
          .select('id, caption, report_count, is_blinded')
          .eq('id', targetId)
          .maybeSingle(),
      ]);
      if (!reportRow || !feedRow) {
        return jsonResponse({ ok: false, error: 'REPORT_NOT_VERIFIED' }, 403);
      }
      adminTab = 'reports';
      title = feedRow.is_blinded ? 'フィード投稿が自動非表示になりました' : '新しいフィード通報を受付';
      message = `${clip(String(feedRow.caption ?? 'キャンパスフィード'), 36)}（通報${Number(feedRow.report_count ?? 1)}件）`;
      sourceRef = `feed_report:${targetId}`;
      extraData.postId = targetId;
    } else if (eventKind === 'group_report') {
      if (!UUID_RE.test(targetId)) {
        return jsonResponse({ ok: false, error: 'INVALID_TARGET_ID' }, 400);
      }
      const [{ data: reportRow }, { data: groupRow }] = await Promise.all([
        admin
          .from('campus_group_reports')
          .select('group_id')
          .eq('group_id', targetId)
          .eq('reporter_id', auth.userId)
          .maybeSingle(),
        admin
          .from('campus_groups')
          .select('id, title, report_count, is_blinded')
          .eq('id', targetId)
          .maybeSingle(),
      ]);
      if (!reportRow || !groupRow) {
        return jsonResponse({ ok: false, error: 'REPORT_NOT_VERIFIED' }, 403);
      }
      adminTab = 'reports';
      title = groupRow.is_blinded ? '募集投稿が自動非表示になりました' : '新しい募集通報を受付';
      message = `${clip(String(groupRow.title ?? 'キャンパス募集'), 36)}（通報${Number(groupRow.report_count ?? 1)}件）`;
      sourceRef = `group_report:${targetId}`;
      extraData.groupId = targetId;
    } else if (eventKind === 'takedown_report') {
      if (!UUID_RE.test(targetId)) {
        return jsonResponse({ ok: false, error: 'INVALID_TARGET_ID' }, 400);
      }
      const { data: tdRow } = await admin
        .from('content_takedown_reports')
        .select('id, category, detail, reporter_user_id')
        .eq('id', targetId)
        .maybeSingle();
      if (!tdRow || (tdRow.reporter_user_id && tdRow.reporter_user_id !== auth.userId && !auth.isAdmin)) {
        return jsonResponse({ ok: false, error: 'REPORT_NOT_VERIFIED' }, 403);
      }
      adminTab = 'reports';
      title = `通報・権利侵害申告: ${clip(String(tdRow.category ?? '通報'), 28)}`;
      message = clip(String(tdRow.detail ?? body.summary ?? '新しい通報が登録されました'), 90);
      sourceRef = `takedown:${targetId}`;
      extraData.reportId = targetId;
    } else if (eventKind === 'support_ticket') {
      if (!UUID_RE.test(targetId)) {
        return jsonResponse({ ok: false, error: 'INVALID_TARGET_ID' }, 400);
      }
      const { data: ticketRow } = await admin
        .from('user_support_tickets')
        .select('id, category, subject, user_id')
        .eq('id', targetId)
        .maybeSingle();
      if (!ticketRow || (ticketRow.user_id && ticketRow.user_id !== auth.userId && !auth.isAdmin)) {
        return jsonResponse({ ok: false, error: 'TICKET_NOT_VERIFIED' }, 403);
      }
      adminTab = 'tickets';
      title = '新しいお問い合わせを受付';
      message = clip(String(ticketRow.subject ?? body.summary ?? 'お問い合わせが登録されました'), 90);
      sourceRef = `ticket:${targetId}`;
      extraData.ticketId = targetId;
    } else {
      return jsonResponse({ ok: false, error: 'INVALID_EVENT_KIND' }, 400);
    }

    const result = await notifyAdminsViaPush({
      admin,
      supabaseUrl,
      serviceRoleKey,
      internalCronSecret,
      adminTab,
      title,
      message,
      sourceRef,
      extraData,
    });

    return jsonResponse({ ok: true, ...result }, 200);
  } catch {
    return jsonResponse({ ok: false, error: 'INTERNAL_ERROR' }, 500);
  }
});
