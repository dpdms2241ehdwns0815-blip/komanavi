Deno.test('server OCR requires an authenticated quota reservation before calling Gemini', async () => {
  const assertEqual = (actual: unknown, expected: unknown) => {
    if (actual !== expected) throw new Error(`Expected ${expected}, received ${actual}`);
  };
  const envNames = ['GEMINI_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY'];
  const previousEnv = envNames.map((name) => Deno.env.get(name));
  const originalFetch = globalThis.fetch;
  const originalServe = Object.getOwnPropertyDescriptor(Deno, 'serve')!;
  const userId = '10000000-0000-4000-8000-000000000001';
  let requestHandler: ((req: Request) => Promise<Response>) | undefined;
  let quotaStatus = 200;
  let quotaAllowed = false;
  let quotaUser: string | undefined;
  let modelCalls = 0;
  try {
    Deno.env.set('GEMINI_API_KEY', 'test-model-key');
    Deno.env.set('SUPABASE_URL', 'https://test-project.example');
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role');
    Deno.env.set('SUPABASE_ANON_KEY', 'test-anon-key');
    Object.defineProperty(Deno, 'serve', { configurable: true, value: (handler: typeof requestHandler) => {
      requestHandler = handler;
    } });
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.pathname === '/auth/v1/user') return Response.json({ id: userId, email: 'student@example.edu' });
      if (url.pathname === '/rest/v1/rpc/consume_ai_daily_quota') {
        quotaUser = JSON.parse(String(init?.body)).p_user_key;
        return Response.json(quotaStatus === 200 ? { allowed: quotaAllowed } : { code: 'PGRST_FIXTURE' }, { status: quotaStatus });
      }
      if (url.hostname === 'generativelanguage.googleapis.com') {
        modelCalls += 1;
        const result = JSON.stringify({ courses: [{ day: 1, period: 2, raw_title: '憲法' }] });
        return Response.json({ candidates: [{ content: { parts: [{ text: result }] } }] });
      }
      throw new Error(`Unexpected test request to ${url.hostname}`);
    };
    await import('./index.ts');
    const handle = requestHandler as typeof requestHandler;
    if (!handle) throw new Error('Edge entrypoint did not register its request handler');
    const send = (token: string) => handle(new Request('https://edge.example/parse-timetable', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: 'data:image/png;base64,AAAA', userKey: 'untrusted-client-id' }),
    }));

    assertEqual((await send('invalid-token')).status, 401);
    assertEqual(quotaUser, undefined);
    assertEqual((await send('test-anon-key')).status, 429);
    assertEqual(quotaUser?.startsWith('anon_ip:'), true);
    assertEqual((await send('test-user-token')).status, 429);
    assertEqual(quotaUser, userId);
    quotaStatus = 503;
    assertEqual((await send('test-user-token')).status, 503);
    assertEqual(modelCalls, 0);

    quotaStatus = 200;
    quotaAllowed = true;
    const result = await send('test-user-token');
    assertEqual(result.status, 200);
    assertEqual((await result.json()).courses[0].name, '憲法');
    assertEqual(modelCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Deno, 'serve', originalServe);
    envNames.forEach((name, index) => {
      const value = previousEnv[index];
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    });
  }
});
