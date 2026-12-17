import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { timingSafeEqualStr } from '../_shared/security.ts';

const PACK_LIKE_COUNTS: Record<string, number> = {
  komanavi_iine_welcome_15: 15,
  komanavi_iine_10: 10,
  komanavi_iine_30: 30,
  komanavi_iine_100: 100,
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const expectedSecret = (Deno.env.get('REVENUECAT_WEBHOOK_AUTH') ?? '').trim();
    if (!expectedSecret) {
      return new Response(JSON.stringify({ ok: false, error: 'REVENUECAT_WEBHOOK_AUTH_MISSING' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const auth = (req.headers.get('authorization') ?? '').trim();
    const [rawMatch, bearerMatch] = await Promise.all([
      timingSafeEqualStr(auth, expectedSecret),
      timingSafeEqualStr(auth, `Bearer ${expectedSecret}`),
    ]);
    if (!rawMatch && !bearerMatch) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as {
      event?: {
        type?: string;
        app_user_id?: string;
        product_id?: string;
        transaction_id?: string;
        id?: string;
      };
    };

    const ev = body.event;
    if (!ev) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing event payload' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (ev.type === 'TEST') {
      return new Response(JSON.stringify({ ok: true, ignored: 'TEST' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const productId = ev.product_id ?? '';
    const userId = ev.app_user_id ?? '';
    const delta = PACK_LIKE_COUNTS[productId];
    const txId = ev.transaction_id || ev.id || `rc_wh_${Date.now()}`;

    if (!delta || !userId) {
      return new Response(JSON.stringify({ ok: true, ignored: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (
      ev.type === 'NON_RENEWING_PURCHASE' ||
      ev.type === 'INITIAL_PURCHASE'
    ) {
      const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      const admin = createClient(supabaseUrl, serviceKey);

      const { data, error } = await admin.rpc('grant_paid_iine_stock_v10', {
        p_user_id: userId,
        p_product_id: productId,
        p_delta: delta,
        p_reason: 'purchase',
        p_store_tx_id: txId,
      });

      if (error) {
        return new Response(JSON.stringify({ ok: false, error: error.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ ok: true, result: data }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ ok: true, ignored: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
