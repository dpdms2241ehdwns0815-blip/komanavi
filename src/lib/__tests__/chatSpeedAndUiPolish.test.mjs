import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    const base = path.join(repoRoot, 'src', specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

test('reconcileOptimisticChatMessages preserves consecutive identical messages when both have distinct UUIDs', async () => {
  const { reconcileOptimisticChatMessages } = await import('../chatEngine.ts');
  const now = Date.parse('2026-12-17T14:00:00.000Z');
  const firstId = '11111111-1111-4111-8111-111111111111';
  const secondId = '22222222-2222-4222-8222-222222222222';

  const remoteConfirmed = [
    {
      id: firstId,
      from: 'me',
      text: 'ok',
      createdAtIso: new Date(now - 2000).toISOString(),
      deliveryStatus: 'sent',
    },
  ];
  const localMessages = [
    ...remoteConfirmed,
    {
      id: secondId,
      from: 'me',
      text: 'ok',
      createdAtIso: new Date(now - 500).toISOString(),
      deliveryStatus: 'sending',
    },
  ];

  const reconciled = reconcileOptimisticChatMessages(remoteConfirmed, localMessages, { refNowMs: now });
  assert.equal(reconciled.length, 2, 'Second identical message with distinct UUID must not be dropped as duplicate');
  assert.deepEqual(
    reconciled.map((m) => m.id),
    [firstId, secondId]
  );
});

test('useProgressiveList grows reverse window on new messages instead of hiding older visible messages', () => {
  const hookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useProgressiveList.ts'), 'utf8');
  assert.ok(
    hookSrc.includes("direction === 'reverse' && prevLen > 0 && items.length > prevLen"),
    'useProgressiveList must preserve top visible messages when reverse chat receives/sends new items'
  );

  const openChatTimelineSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/useCampusGroupOpenChatTimeline.ts'),
    'utf8'
  );
  const openChatViewStateSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/useCampusGroupOpenChatViewState.ts'),
    'utf8'
  );
  assert.ok(openChatViewStateSrc.includes('useCampusGroupOpenChatTimeline'));
  assert.ok(
    openChatTimelineSrc.includes('setOpenChatVisibleLimit((prev) => Math.max(prev + delta, 50))'),
    'Open chat reverse window must expand on newly sent/received messages'
  );
});

test('RichChatThreadView assigns client UUID immediately on send and avoids full sync on own DM insert', () => {
  const richSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  assert.ok(
    richSrc.includes('const clientMsgId = generateClientMessageUuid();') &&
      richSrc.includes("deliveryStatus: 'sending'"),
    'RichChatThreadView must append optimistic bubble immediately with client UUID'
  );

  const sessionSyncSrc = fs.readFileSync(
    path.join(repoRoot, 'src/hooks/useSupabaseSessionSync.ts'),
    'utf8'
  );
  assert.ok(
    sessionSyncSrc.includes("info?.table === 'messages' && info.senderId && info.senderId === sessionUserId"),
    'Session sync must skip redundant 16-table reload on own outgoing DM insert'
  );
});

test('ImageUploadPreviewModal, ClubManagerModal, and CircleBadgePicker maintain clean native styling hygiene', () => {
  const files = [
    'src/components/ImageUploadPreviewModal.tsx',
    'src/components/koma/ClubManagerModal.tsx',
    'src/components/koma/CircleBadgePicker.tsx',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(src.includes('transition-' + 'all'), false, `${rel} must not use transition-all`);
    assert.equal(src.includes('backdrop-' + 'blur'), false, `${rel} must not use backdrop-blur`);
    assert.equal(/var\(--kn-[^)]+\)\//.test(src), false, `${rel} must not use CSS var alpha modifier`);
  }
  const managerSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/ClubManagerModal.tsx'), 'utf8');
  assert.ok(managerSrc.includes('role="switch"') && managerSrc.includes('#34C759'));
});

test('mergeThreadsWithOptimisticMessages preserves pending KomaTomo sends and avoids own-send refetch loop', async () => {
  const { mergeThreadsWithOptimisticMessages } = await import('../chatEngine.ts');
  const nowIso = new Date().toISOString();
  const threadId = '33333333-3333-4333-8333-333333333333';
  const confirmedId = '44444444-4444-4444-8444-444444444444';
  const pendingId = '55555555-5555-4555-8555-555555555555';

  const incoming = [
    {
      id: threadId,
      messages: [
        {
          id: confirmedId,
          from: 'them',
          type: 'text',
          text: 'hello',
          time: 'たった今',
          createdAtIso: nowIso,
        },
      ],
    },
  ];
  const previous = [
    {
      id: threadId,
      messages: [
        ...incoming[0].messages,
        {
          id: pendingId,
          from: 'me',
          type: 'text',
          text: 'my reply',
          time: '送信中',
          createdAtIso: nowIso,
          deliveryStatus: 'sending',
        },
      ],
    },
  ];

  const merged = mergeThreadsWithOptimisticMessages(incoming, previous);
  assert.equal(merged[0].messages.length, 2, 'Optimistic KomaTomo message must not be wiped by stale refetch');
  assert.equal(merged[0].messages[1].id, pendingId);

  const liveHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useUniversityLiveSocial.ts'), 'utf8');
  assert.ok(liveHookSrc.includes('mergeThreadsWithOptimisticMessages'));

  const liveSocialSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/liveSocialService.ts'), 'utf8');
  assert.ok(liveSocialSrc.includes('recentlyTouchedKomaThreadUpdates'));
});
