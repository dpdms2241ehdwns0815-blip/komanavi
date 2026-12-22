import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const repoRoot = process.cwd();

function loadTsModule(relativePath, imports = {}, globals = {}) {
  const fullPath = path.join(repoRoot, relativePath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (name in imports) return imports[name];
      if (name === '@/lib/media/mediaUploadCore' || name === '@/lib/media/mediaUploadTypes') {
        return loadTsModule(`src/${name.slice(2)}.ts`, imports, globals);
      }
      if (name.startsWith('@/')) {
        return new Proxy({}, { get: () => () => ({}) });
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    process: { env: {} },
    setTimeout,
    clearTimeout,
    Blob,
    URL,
    FormData,
    FileReader: class MockFileReader {
      readAsDataURL(blob) {
        Promise.resolve(blob.arrayBuffer()).then((buf) => {
          const base64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'image/webp'};base64,${base64}`;
          this.onload?.();
        });
      }
    },
    ...globals,
  });
  return mod.exports;
}

test('shouldRunPublicImageModeration covers public surfaces and open chats while strictly excluding 1:1 DMs', () => {
  const invokeCalls = [];
  const clientMod = loadTsModule('src/lib/media/mediaUploadClient.ts', {
    '@/lib/guestSession': { getOrCreateGuestDeviceId: () => 'guest-dev-123' },
    '@/lib/supabase': {
      isSupabaseConfigured: true,
      supabase: {
        auth: { getSession: async () => ({ data: { session: null } }) },
        functions: {
          invoke: async (fnName, opts) => {
            invokeCalls.push({ fnName, body: opts?.body });
            return {
              data: {
                ok: false,
                is_nsfw: true,
                code: 'NSFW_IMAGE_BLOCKED',
                error: '不適切な画像（性的・露骨な表現）が検出されたためアップロードできません。',
              },
              error: null,
            };
          },
        },
      },
    },
    '@/lib/media/chatThumbDiskCache': {
      clearChatThumbDiskCache: async () => {},
      getCachedChatThumbBlob: async () => null,
      getRecentCachedChatThumbs: async () => [],
      isThumbObjectKey: () => false,
      putCachedChatThumbBlob: async () => {},
    },
    '@/lib/media/imageProcessor': {
      processImageForUpload: async () => ({ ok: false }),
      uploadWithExponentialBackoff: async () => ({ ok: false }),
    },
  });

  assert.equal(clientMod.isGroupOpenChatThread('group_club_123'), true);
  assert.equal(clientMod.isGroupOpenChatThread('11111111-1111-4111-8111-111111111111'), false);
  assert.equal(clientMod.isGroupOpenChatThread('dm_user_a_user_b'), false);

  assert.equal(clientMod.shouldRunPublicImageModeration('board'), true);
  assert.equal(clientMod.shouldRunPublicImageModeration('avatar'), true);
  assert.equal(clientMod.shouldRunPublicImageModeration('course_note'), true);
  assert.equal(clientMod.shouldRunPublicImageModeration('chat', 'group_abc'), true);
  assert.equal(clientMod.shouldRunPublicImageModeration('chat', 'dm_private_thread'), false);
  assert.equal(clientMod.shouldRunPublicImageModeration('chat', undefined), false);

  return (async () => {
    const sampleBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });

    // 1:1 personal DM MUST be skipped without invoking `moderate-image`
    const dmResult = await clientMod.moderatePublicImageUpload({
      purpose: 'chat',
      threadId: 'thread_1on1_private',
      blob: sampleBlob,
    });
    assert.equal(dmResult.ok, true);
    assert.equal(dmResult.isNsfw, false);
    assert.equal(dmResult.skipped, 'private_dm');
    assert.equal(invokeCalls.length, 0);

    // Public board & 3+ group openchat MUST invoke `moderate-image` and block NSFW
    const boardResult = await clientMod.moderatePublicImageUpload({
      purpose: 'board',
      blob: sampleBlob,
    });
    assert.equal(boardResult.ok, false);
    assert.equal(boardResult.isNsfw, true);
    assert.equal(invokeCalls.length, 1);
    assert.equal(invokeCalls[0].fnName, 'moderate-image');
    assert.ok(clientMod.consumeLastMediaBlockMessage()?.includes('不適切な画像'));
    assert.equal(clientMod.consumeLastMediaBlockMessage(), null);

    const openChatResult = await clientMod.moderatePublicImageUpload({
      purpose: 'chat',
      threadId: 'group_openchat_42',
      blob: sampleBlob,
    });
    assert.equal(openChatResult.ok, false);
    assert.equal(openChatResult.isNsfw, true);
    assert.equal(invokeCalls.length, 2);

    // Public moderation MUST fail closed when Edge Function returns error / 503 (with 1 transient retry)
    let failCalls = 0;
    const failClosedMod = loadTsModule(
      'src/lib/media/mediaUploadClient.ts',
      {
        '@/lib/guestSession': { getOrCreateGuestDeviceId: () => 'guest-dev-123' },
        '@/lib/supabase': {
          isSupabaseConfigured: true,
          supabase: {
            auth: { getSession: async () => ({ data: { session: null } }) },
            functions: {
              invoke: async () => {
                failCalls += 1;
                return { data: null, error: { context: { status: 503 }, message: 'UNAVAILABLE' } };
              },
            },
          },
        },
        '@/lib/media/chatThumbDiskCache': {
          clearChatThumbDiskCache: async () => {},
          getCachedChatThumbBlob: async () => null,
          getRecentCachedChatThumbs: async () => [],
          isThumbObjectKey: () => false,
          putCachedChatThumbBlob: async () => {},
        },
        '@/lib/media/imageProcessor': {
          processImageForUpload: async () => ({ ok: false }),
          uploadWithExponentialBackoff: async () => ({ ok: false }),
        },
      },
      { crypto: globalThis.crypto }
    );
    const unavailableResult = await failClosedMod.moderatePublicImageUpload({
      purpose: 'board',
      blob: sampleBlob,
    });
    assert.equal(unavailableResult.ok, false);
    assert.equal(unavailableResult.isNsfw, false);
    assert.equal(failCalls, 2, 'Transient 503 should retry once before failing closed');
    assert.ok(unavailableResult.error?.includes('安全性チェック'));

    // Re-uploading the exact same blocked explicit image must hit the SHA-256 block cache (0 extra calls)
    let blockCalls = 0;
    const cacheMod = loadTsModule(
      'src/lib/media/mediaUploadClient.ts',
      {
        '@/lib/guestSession': { getOrCreateGuestDeviceId: () => 'guest-dev-123' },
        '@/lib/supabase': {
          isSupabaseConfigured: true,
          supabase: {
            auth: { getSession: async () => ({ data: { session: null } }) },
            functions: {
              invoke: async () => {
                blockCalls += 1;
                return {
                  data: {
                    ok: false,
                    is_nsfw: true,
                    code: 'NSFW_IMAGE_BLOCKED',
                    error: '不適切な画像（性的・露骨な表現）が検出されたためアップロードできません。',
                  },
                  error: null,
                };
              },
            },
          },
        },
        '@/lib/media/chatThumbDiskCache': {
          clearChatThumbDiskCache: async () => {},
          getCachedChatThumbBlob: async () => null,
          getRecentCachedChatThumbs: async () => [],
          isThumbObjectKey: () => false,
          putCachedChatThumbBlob: async () => {},
        },
        '@/lib/media/imageProcessor': {
          processImageForUpload: async () => ({ ok: false }),
          uploadWithExponentialBackoff: async () => ({ ok: false }),
        },
      },
      { crypto: globalThis.crypto }
    );
    const firstBlock = await cacheMod.moderatePublicImageUpload({ purpose: 'board', blob: sampleBlob });
    const secondBlock = await cacheMod.moderatePublicImageUpload({ purpose: 'board', blob: sampleBlob });
    assert.equal(firstBlock.isNsfw, true);
    assert.equal(secondBlock.isNsfw, true);
    assert.equal(blockCalls, 1, 'Repeat blocked image must be rejected immediately from SHA-256 block cache');

    // Edge Function algorithm contracts: magic-byte sniffing, hentai/minor/gore policy, fail-closed indeterminate
    const edgeSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/moderate-image/index.ts'), 'utf8');
    const boardComposerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/home/useHomeBoardComposer.ts'), 'utf8');
    const socialSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveSocialService.ts'), 'utf8');
    assert.ok(edgeSrc.includes('sniffImageMimeType') && edgeSrc.includes('INVALID_IMAGE_FORMAT'));
    assert.ok(edgeSrc.includes('hentai_explicit') && edgeSrc.includes('minor_safety') && edgeSrc.includes('extreme_gore'));
    assert.ok(edgeSrc.includes('indeterminate: true') && edgeSrc.includes('MODERATION_INDETERMINATE'));
    assert.ok(boardComposerSrc.includes('moderatePublicImageUpload({'));
    assert.ok(socialSrc.includes('moderatePublicImageUpload({\n          purpose: \'avatar\'') || socialSrc.includes("purpose: 'avatar'"));

    // Specific Japanese rejection reasons & 360px toast wrapping hygiene
    assert.ok(edgeSrc.includes('blockMessageByCategory') && edgeSrc.includes('hentai_explicit'));
    const boardSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/boardCommunityService.ts'), 'utf8');
    const boardActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useBoardAndSafetyActions.ts'), 'utf8');
    assert.ok(boardSvcSrc.includes("throw new Error('UNMODERATED_DATA_URL_FORBIDDEN')"));
    assert.ok(boardActionsSrc.includes("createErrorCode === 'UNMODERATED_DATA_URL_FORBIDDEN'"));

    const globalsCss = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
    const tickerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ui/TickerText.tsx'), 'utf8');
    const toastHostSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppToastHost.tsx'), 'utf8');
    const uploadHostSrc = fs.readFileSync(path.join(repoRoot, 'src/components/UploadProgressHost.tsx'), 'utf8');
    const pushBannerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ForegroundPushBanner.tsx'), 'utf8');
    const offlineBannerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OfflineStatusBanner.tsx'), 'utf8');
    assert.ok(globalsCss.includes('width: fit-content;') && globalsCss.includes('max-width: min(calc(100vw - 24px), 380px);'));
    assert.ok(globalsCss.includes('@keyframes knTickerLoop') && globalsCss.includes('mask-image: linear-gradient'));
    assert.ok(globalsCss.includes('prefers-reduced-motion: reduce') && globalsCss.includes('.kn-ticker-track-loop'));
    assert.ok(/\.kn-feedback-message\s*\{[^}]*white-space:\s*nowrap/.test(globalsCss));
    assert.equal(/\.kn-upload-progress-label\s*\{[^}]*text-overflow:\s*ellipsis/.test(globalsCss), false);
    assert.ok(tickerSrc.includes('kn-ticker-track-loop') && tickerSrc.includes('onDurationChange'));
    assert.ok(toastHostSrc.includes('不適切|性的|露骨') && toastHostSrc.includes('<TickerText'));
    assert.ok(uploadHostSrc.includes('<TickerText'));
    assert.ok(pushBannerSrc.includes('<TickerText') && !pushBannerSrc.includes('truncate') && !pushBannerSrc.includes('line-clamp-'));
    assert.ok(offlineBannerSrc.includes('<TickerText') && !offlineBannerSrc.includes('truncate'));
  })();
});

test('SQL migration & Edge Functions enforce 3-report auto-blind, immediate purge queue, and exclude text keyword censorship', () => {
  const migrationSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261217020000_nsfw_moderation_group_reports_admin_actions.sql'),
    'utf8'
  );
  const moderateEdgeSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/moderate-image/index.ts'),
    'utf8'
  );
  const purgeHelperSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/_shared/mediaPurge.ts'),
    'utf8'
  );
  const adminModSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/admin-moderation/index.ts'),
    'utf8'
  );
  const notifyAdminSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/notify-admin-event/index.ts'),
    'utf8'
  );

  // Migration enforces 3-report auto-blind across campus_groups & campus_feed_posts
  assert.ok(migrationSrc.includes('create or replace function public.report_campus_group(p_group_id uuid)'));
  assert.ok(migrationSrc.includes('v_now_blinded := v_was_blinded or (v_count >= 3);'));
  assert.ok(migrationSrc.includes('create or replace function public.report_campus_feed_post(p_post_id uuid)'));
  assert.ok(migrationSrc.includes('(coalesce(g.is_blinded, false) = false and coalesce(g.report_count, 0) < 3)'));

  // moderate-image uses existing _shared/gemini.ts, skips 1:1 DM, enqueues/purges via mediaPurge.ts
  assert.ok(moderateEdgeSrc.includes("from '../_shared/gemini.ts'"));
  assert.ok(moderateEdgeSrc.includes("resolveIsGroupOpenChat"));
  assert.ok(moderateEdgeSrc.includes("skipped: 'private_dm'"));
  assert.ok(moderateEdgeSrc.includes("enqueueAndPurgeMediaImmediately"));
  assert.ok(purgeHelperSrc.includes("from('media_purge_queue')"));
  assert.ok(purgeHelperSrc.includes("deleteR2PrivateObject"));
  assert.ok(purgeHelperSrc.includes("/media/purge-now"));

  // admin-moderation handles 1-tap content+R2 deletion and permanent ban, strictly admin-only
  assert.ok(adminModSrc.includes("cleanEmail === 'reviewer@komanavi.app'"));
  assert.ok(adminModSrc.includes("'delete_content_and_purge'"));
  assert.ok(adminModSrc.includes("'ban_user'"));
  assert.ok(adminModSrc.includes("ban_duration: '876000h'"));

  // notify-admin-event triggers admin push for feed & group reports (as well as board reports)
  assert.ok(notifyAdminSrc.includes("'feed_report'"));
  assert.ok(notifyAdminSrc.includes("'group_report'"));
  assert.ok(notifyAdminSrc.includes('notifyAdminsViaPush'));
});

test('frontend report hooks notify admin push and MyPage admin controls stay hidden for guests, users, and reviewer', () => {
  const socialSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveSocialService.ts'), 'utf8');
  const feedSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/campusFeedService.ts'), 'utf8');
  const groupSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/campusGroupService.ts'), 'utf8');
  const chatMediaSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/chatMediaService.ts'), 'utf8');
  const homeBoardSrc = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8') + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/home/useHomeBoardComposer.ts'), 'utf8');
  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  const myPageMenuSrc = fs.readFileSync(path.join(repoRoot, 'src/components/mypage/MyPageMenuSection.tsx'), 'utf8');
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');

  // Admin role helper rejects reviewer@komanavi.app
  const policyMod = loadTsModule('src/lib/freshmanAdmissionPolicy.ts');
  assert.equal(policyMod.isVerifiedAdminAccount({ email: 'ops@komanavi.app', app_metadata: { role: 'admin' } }), true);
  assert.equal(policyMod.isVerifiedAdminAccount({ email: 'reviewer@komanavi.app', app_metadata: { role: 'admin' } }), false);
  assert.equal(policyMod.isVerifiedAdminAccount({ email: 'student@g.ecc.u-tokyo.ac.jp', app_metadata: { role: 'user' } }), false);
  assert.equal(policyMod.isVerifiedAdminAccount(null), false);

  // Report hooks trigger admin push alerts & uploaders never fall back when NSFW blocked
  assert.ok(feedSvcSrc.includes("eventKind: 'feed_report'"));
  assert.ok(groupSvcSrc.includes("eventKind: 'group_report'"));
  assert.ok(socialSrc.includes('hybrid.nsfwBlocked'));
  assert.ok(groupSvcSrc.includes('hybrid.nsfwBlocked'));
  assert.ok(chatMediaSrc.includes('hybrid.nsfwBlocked'));
  assert.ok(homeBoardSrc.includes('outcome.nsfwBlocked'));

  // MyPageOverlay passes the role and guest state to the gated admin menu.
  assert.ok(myPageSrc.includes('isGuest={props.isGuest}'));
  assert.ok(myPageSrc.includes('isAdminUser={props.isAdminUser}'));
  assert.ok(myPageMenuSrc.includes('{!menuProps.isGuest && Boolean(menuProps.isAdminUser) && ('));
  assert.ok(myPageMenuSrc.includes("UNIVERSITIES.map((u) =>"));
  assert.ok(myPageMenuSrc.includes('管理コンソールを開く (Web)'));
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('isAdminUser={!isGuest && isAdminUser}'));
  assert.ok(overlaysSrc.includes('!isGuest && isAdminUser'));
});
