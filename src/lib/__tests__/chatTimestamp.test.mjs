import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

const resolveAliasHook = registerHooks({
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

const {
  formatChatBubbleTime,
  formatChatDateDividerLabel,
  getChatDateBucketKey,
} = await import('../chatTimestamp.ts');
const { INITIAL_DM_THREADS, INITIAL_KOMA_THREADS } = await import('../../data/seed.ts');

test.after(() => {
  resolveAliasHook.deregister();
});

test('1. Bubble timestamp formats <60s (たった今), 1m-59m (N分前), 1h-23h (N時間前), and >=24h (HH:mm) in single Japanese UI', () => {
  const now = new Date(2026, 11, 8, 15, 30, 0).getTime();

  const sec10Ago = new Date(now - 10_000).toISOString();
  const sec59Ago = new Date(now - 59_000).toISOString();
  const min1Ago = new Date(now - 60_000).toISOString();
  const min59Ago = new Date(now - 59 * 60_000 - 40_000).toISOString();
  const min60Ago = new Date(2026, 11, 8, 14, 30, 0).toISOString(); // exactly 60m ago -> 1時間前
  const morningOlder = new Date(2026, 11, 8, 9, 5, 0).toISOString(); // 6h25m ago -> 6時間前
  const prevDay = new Date(2026, 11, 7, 8, 45, 0).toISOString(); // >=24h -> 08:45

  // Japanese-only UI
  assert.equal(formatChatBubbleTime(sec10Ago, null, { now }), 'たった今');
  assert.equal(formatChatBubbleTime(sec59Ago, null, { now }), 'たった今');
  assert.equal(formatChatBubbleTime(min1Ago, null, { now }), '1分前');
  assert.equal(formatChatBubbleTime(min59Ago, null, { now }), '59分前');
  assert.equal(formatChatBubbleTime(min60Ago, null, { now }), '1時間前');
  assert.equal(formatChatBubbleTime(morningOlder, null, { now }), '6時間前');
  assert.equal(formatChatBubbleTime(prevDay, null, { now }), '08:45');

  // Fallback time normalization when createdAtIso is absent
  assert.equal(formatChatBubbleTime(null, '9:05', { now }), '09:05');
  assert.equal(formatChatBubbleTime(null, '昨日 18:20', { now }), '18:20');
  assert.equal(formatChatBubbleTime(null, '3時間前', { now }), '3時間前');
  assert.equal(formatChatBubbleTime(null, 'たった今', { now }), 'たった今');
});

test('2. Chat date divider & floating pill compare local midnight accurately across days and years', () => {
  const now = new Date(2026, 11, 8, 0, 15, 0).getTime(); // 2026-12-08 00:15 local

  const todayMorning = new Date(2026, 11, 8, 0, 2, 0).toISOString();
  const yesterdayLateNight = new Date(2026, 11, 7, 23, 58, 0).toISOString(); // 17 min ago, different calendar day!
  const twoDaysAgo = new Date(2026, 11, 6, 14, 0, 0).toISOString();
  const lastYearDay = new Date(2025, 11, 20, 10, 0, 0).toISOString();

  assert.equal(formatChatDateDividerLabel(todayMorning, null, { now }), '今日');
  assert.equal(formatChatDateDividerLabel(yesterdayLateNight, null, { now }), '昨日');
  assert.equal(formatChatDateDividerLabel(twoDaysAgo, null, { now }), '12月6日');
  assert.equal(formatChatDateDividerLabel(lastYearDay, null, { now }), '2025/12/20');

  // Bucket keys group same calendar day & split across midnight
  assert.notEqual(
    getChatDateBucketKey(todayMorning, null, { now }),
    getChatDateBucketKey(yesterdayLateNight, null, { now })
  );
  assert.equal(
    getChatDateBucketKey(yesterdayLateNight, null, { now }),
    getChatDateBucketKey(new Date(2026, 11, 7, 1, 0, 0).toISOString(), null, { now })
  );
});

test('3. All chat views & seed threads wire createdAtIso, tabular-nums, dividers, and LINE floating date pill', () => {
  const richSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const groupSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'), 'utf8');
  const groupRoomViewSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupChatRoomView.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusGroupChatMessageCanvas.tsx'), 'utf8');
  const msgChapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'), 'utf8');
  const komaParentSrc = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8');
  assert.match(komaParentSrc, /<KomaTomoOverlays\b/);
  const komaChapterSrc = komaParentSrc + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaTomoOverlays.tsx'), 'utf8');
  const pillSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ChatFloatingDatePill.tsx'), 'utf8');
  const hookSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/useChatFloatingDate.ts'), 'utf8');

  assert.ok(groupSrc.includes('<CampusGroupChatRoomView'));
  for (const src of [`${richSrc}\n${fs.readFileSync(path.join(repoRoot, 'src/components/RichChatMessageItem.tsx'), 'utf8')}`, `${groupSrc}\n${groupRoomViewSrc}`]) {
    assert.ok(src.includes('ChatFloatingDatePill'));
    assert.ok(src.includes('ChatInlineDateDivider'));
    assert.ok(src.includes('formatChatBubbleTime('));
    assert.ok(src.includes('tabular-nums'));
    assert.ok(src.includes('data-chat-date-label'));
    assert.ok(src.includes('handleChatScroll'));
  }

  assert.ok(msgChapterSrc.includes('createdAtIso: m.createdAtIso'));
  assert.ok(komaChapterSrc.includes('createdAtIso: m.createdAtIso'));
  assert.ok(pillSrc.includes('pointer-events-none') && pillSrc.includes('translate3d('));
  assert.ok(hookSrc.includes('requestAnimationFrame') && hookSrc.includes('1300'));

  // Multi-day seed coverage (DM + KomaTomo contain createdAtIso spanning multiple days)
  const dm1 = INITIAL_DM_THREADS.find((t) => t.id === 'dm1');
  const kth1 = INITIAL_KOMA_THREADS.find((t) => t.id === 'kth1');
  assert.ok(dm1 && dm1.messages.some((m) => Boolean(m.createdAtIso)));
  assert.ok(kth1 && kth1.messages.some((m) => Boolean(m.createdAtIso)));
});
