// Shared server-side Admin Instant Push Dispatcher
// Queries auth.users with raw_app_meta_data->>'role' = 'admin' via `get_admin_push_user_ids`
// and fans out remote push notifications via `send-push-notification` (`data.type = 'admin_alert'`).

import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { logStructured } from './structuredLog.ts';

export type AdminAlertTab = 'members' | 'reports' | 'tickets';

export interface AdminPushDispatchResult {
  adminUsersFound: number;
  pushAttempted: number;
  pushSent: number;
}

export async function notifyAdminsViaPush(params: {
  admin: SupabaseClient;
  supabaseUrl: string;
  serviceRoleKey: string;
  internalCronSecret?: string;
  adminTab: AdminAlertTab;
  title: string;
  message: string;
  sourceRef?: string;
  extraData?: Record<string, string>;
}): Promise<AdminPushDispatchResult> {
  const {
    admin,
    supabaseUrl,
    serviceRoleKey,
    internalCronSecret = '',
    adminTab,
    title,
    message,
    sourceRef,
    extraData,
  } = params;

  const cleanBaseUrl = supabaseUrl.trim().replace(/\/+$/, '');
  const cleanServiceRole = serviceRoleKey.trim();
  const cleanCronSecret = internalCronSecret.trim();
  if (!cleanBaseUrl || (!cleanServiceRole && !cleanCronSecret)) {
    return { adminUsersFound: 0, pushAttempted: 0, pushSent: 0 };
  }

  let adminIds: string[] = [];
  const { data: rpcRows, error: rpcErr } = await admin.rpc('get_admin_push_user_ids');
  if (!rpcErr && Array.isArray(rpcRows)) {
    adminIds = rpcRows
      .map((row) => String((row as { user_id?: unknown })?.user_id ?? '').trim())
      .filter(Boolean);
  } else {
    // Fallback if migration RPC is not yet deployed in a local environment
    try {
      const { data: listed } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      adminIds = (listed?.users ?? [])
        .filter((u) => u?.app_metadata?.role === 'admin')
        .map((u) => u.id);
    } catch {
      adminIds = [];
    }
  }

  const uniqueAdminIds = Array.from(new Set(adminIds));
  if (uniqueAdminIds.length === 0) {
    return { adminUsersFound: 0, pushAttempted: 0, pushSent: 0 };
  }

  const { data: tokenRows } = await admin
    .from('push_tokens')
    .select('user_id')
    .in('user_id', uniqueAdminIds);

  const targetAdminIds = Array.from(
    new Set((tokenRows ?? []).map((r) => String((r as { user_id?: unknown })?.user_id ?? '')).filter(Boolean))
  );
  if (targetAdminIds.length === 0) {
    return { adminUsersFound: uniqueAdminIds.length, pushAttempted: 0, pushSent: 0 };
  }

  const endpoint = `${cleanBaseUrl}/functions/v1/send-push-notification`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cleanServiceRole) headers.Authorization = `Bearer ${cleanServiceRole}`;
  if (cleanCronSecret) headers['X-Internal-Secret'] = cleanCronSecret;

  let pushSent = 0;
  const settled = await Promise.allSettled(
    targetAdminIds.map(async (targetUserId) => {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(8_000),
        headers,
        body: JSON.stringify({
          targetUserId,
          kind: 'admin_alert',
          title,
          message,
          data: {
            type: 'admin_alert',
            adminTab,
            ...(sourceRef ? { sourceRef } : {}),
            ...(extraData ?? {}),
          },
        }),
      });
      if (!res.ok) return 0;
      const json = (await res.json().catch(() => null)) as { ok?: boolean; sent?: number } | null;
      return json?.ok ? Number(json.sent ?? 0) : 0;
    })
  );

  for (const item of settled) {
    if (item.status === 'fulfilled') pushSent += item.value;
  }

  logStructured('info', 'admin_alert_push_dispatched', {
    requestType: `admin_alert_${adminTab}`,
    outcome: pushSent > 0 ? 'sent' : 'attempted',
    count: targetAdminIds.length,
  });

  return {
    adminUsersFound: uniqueAdminIds.length,
    pushAttempted: targetAdminIds.length,
    pushSent,
  };
}
