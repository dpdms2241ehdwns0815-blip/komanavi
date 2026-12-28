import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) {
      if ((specifier === './viralCard/shared' || specifier === './viralCard/editorialSceneRenderer' || specifier === './shared') && context.parentURL?.includes('/src/lib/')) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    }
    const base = path.join(repoRoot, 'src', specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const { getUniversityCatalogAliasIds } = await import('../../data/universities.ts');
const {
  MonotonicRoomReadGuard,
  aggregateUnreadState,
  computeSafeReadTimestampMs,
  createReadWatermark,
  derivePendingKomaRequests,
  filterInboxNotifications,
  isMessageNotificationItem,
  isMessageUnreadForUser,
  reconcileThreadReadState,
} = await import('../unreadState.ts');
const {
  computeHeaderSafeZone,
  isInHeaderSafeZone,
  resolveViralCardScale,
} = await import('../viralCardRenderer.ts');
const {
  atomicReplaceTimetablePlan,
  expandSpanPeriods,
  extractCoursesArrayFromJsonText,
  matchExtractedSlotsToCatalog,
  normalizeJapaneseTimetableTitle,
  normalizeProfessorName,
  prepareCatalogIndex,
} = await import('../timetableMatcherCore.ts');
const {
  TUTORIAL_PHASE_TIMINGS_MS,
  advanceToFadeInPhase,
  advanceToRepositionPhase,
  beginTutorialTransition,
  createInitialTutorialTransitionState,
  settleTutorialTransition,
} = await import('../tutorialTransitionMachine.ts');

function walkSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('Task 1: Unread State Single Source of Truth eliminates clock skew, own messages, deleted/blocked/muted & REST race ghosts', () => {
  const serverCreatedMs = 1_765_000_005_250;
  const skewedClientNowMs = 1_765_000_005_000; // client clock behind server by 250ms
  const safeReadMs = computeSafeReadTimestampMs(skewedClientNowMs, serverCreatedMs);
  assert.ok(safeReadMs >= serverCreatedMs, 'Read timestamp must cover latest server message despite ms clock skew');

  assert.equal(
    isMessageUnreadForUser({
      from: 'me',
      senderId: 'user-1',
      currentUserId: 'user-1',
      createdAtMs: serverCreatedMs + 1000,
      lastReadAtMs: safeReadMs,
    }),
    false,
    'Own sent message must never count as unread'
  );

  assert.equal(
    isMessageUnreadForUser({
      from: 'them',
      senderId: 'peer-2',
      currentUserId: 'user-1',
      createdAtMs: serverCreatedMs,
      lastReadAtMs: safeReadMs,
    }),
    false,
    'Incoming message covered by safe read watermark must be read'
  );

  const dmThreads = [
    {
      id: 't1',
      category: '友だち',
      name: '佐藤',
      sub: '2年',
      doodleIdx: 1,
      unread: true,
      time: '10:00',
      messages: [{ id: 'm1', from: 'them', text: 'こんにちは', time: '10:00', createdAtIso: new Date(serverCreatedMs).toISOString() }],
    },
    {
      id: 't_own',
      category: '友だち',
      name: '高橋',
      sub: '3年',
      doodleIdx: 2,
      unread: true,
      time: '10:05',
      messages: [{ id: 'm2', from: 'me', text: '了解です！', time: '10:05', createdAtIso: new Date(serverCreatedMs).toISOString() }],
    },
    {
      id: 't_deleted',
      category: 'サークル',
      name: '退室済',
      sub: '3年',
      doodleIdx: 3,
      unread: true,
      time: '09:00',
      messages: [{ id: 'm3', from: 'them', text: '古い通知', time: '09:00' }],
    },
    {
      id: 't_blocked',
      category: '友だち',
      name: 'ブロック済ユーザー',
      sub: '1年',
      doodleIdx: 4,
      unread: true,
      time: '08:00',
      messages: [{ id: 'm4', from: 'them', text: 'spam', time: '08:00' }],
    },
  ];

  // Mark t1 read with skewed clock; subsequent foreground REST sync still claims unread:true
  const wm = createReadWatermark({}, dmThreads[0], skewedClientNowMs);
  const reconciled = reconcileThreadReadState({
    threads: dmThreads,
    watermarks: wm,
    deletedIds: ['t_deleted'],
    blockedIds: ['ブロック済ユーザー'],
  });

  assert.equal(reconciled.find((t) => t.id === 't1')?.unread, false, 'Opened room must stay read across stale REST sync');
  assert.equal(reconciled.find((t) => t.id === 't_own')?.unread, false, 'Thread whose latest message is from me must stay read');
  assert.equal(reconciled.find((t) => t.id === 't_deleted'), undefined, 'Deleted thread must not remain in unread source');
  assert.equal(reconciled.find((t) => t.id === 't_blocked'), undefined, 'Blocked sender thread must not count');

  const guard = new MonotonicRoomReadGuard();
  const seq1 = guard.beginRead('t1');
  const seq2 = guard.beginRead('t1');
  assert.equal(guard.isLatest('t1', seq1), false);
  assert.equal(guard.isLatest('t1', seq2), true);

  const summaryZero = aggregateUnreadState({
    dmThreads: [dmThreads[0]],
    friendNotes: [{ id: 'n1', threadId: 't1', name: '佐藤', doodleIdx: 1, text: 'hi', remaining: 30, unread: true, friendsOnly: true }],
    readNoteIds: [], // Even with active 60m status note, read DM threads leave messageTabUnreadCount === 0
    dmPrefs: { pinned: [], muted: [], deleted: [] },
    dmWatermarks: wm,
    activeDmId: null,
    komaThreads: [],
    komaWatermarks: {},
    notifications: [{ id: 'notif1', kind: 'system', title: 'test', body: 'ok', time: 'now', read: false }],
    readNotificationIds: ['notif1'],
  });
  assert.equal(summaryZero.messageTabUnreadCount, 0);
  assert.equal(summaryZero.hasUnreadMessages, false);
  assert.equal(summaryZero.komaTabUnreadCount, 0);
  assert.equal(summaryZero.hasUnreadKoma, false);
  assert.equal(summaryZero.unreadAppNotificationCount, 0);

  const pendingReqs = derivePendingKomaRequests({
    profiles: [
      { id: 'kp1', name: 'あおい', receivedLike: 'super', receivedMessage: 'こんにちは' },
      { id: 'kp2', name: 'ブロック済ユーザー', receivedLike: 'super', receivedMessage: 'spam' },
    ],
    threads: [],
    blockedIds: ['ブロック済ユーザー'],
    respondedRequestIds: {},
  });
  assert.equal(pendingReqs.length, 1);
  assert.equal(pendingReqs[0].id, 'inreq_kp1');
  const summaryWithKomaReq = aggregateUnreadState({
    dmThreads: [],
    friendNotes: [],
    readNoteIds: [],
    dmPrefs: { pinned: [], muted: [], deleted: [] },
    dmWatermarks: {},
    activeDmId: null,
    komaThreads: [],
    komaWatermarks: {},
    unseenKomaRequestIds: pendingReqs.map((r) => r.id),
  });
  assert.equal(summaryWithKomaReq.unseenKomaRequestCount, 1);
  assert.equal(summaryWithKomaReq.komaTabUnreadCount, 1);
  assert.equal(summaryWithKomaReq.hasUnreadKoma, true);

  const mixedNotifs = [
    { id: 'n_msg_1', kind: 'koma_msg', title: 'そうた', body: 'hi', time: '今', read: false, targetThreadId: 'room1' },
    { id: 'n_dm_2', kind: 'system', sourceRef: 'dm:room2:123', title: 'かなえ', body: 'hello', time: '今', read: false },
    { id: 'n_kdm_3', kind: 'system', sourceRef: 'koma_dm:th1:456', title: 'みお', body: 'yo', time: '今', read: false },
    { id: 'n_grp_4', kind: 'match', sourceRef: 'group:g1:join:u2', title: 'ゼミ相談', body: '参加しました', time: '今', read: false, targetGroupId: 'g1' },
    { id: 'n_tab2_5', kind: 'system', title: 'チャット', body: 'new msg', time: '今', read: false, targetTab: 2 },
    { id: 'n_reply_1', kind: 'reply', sourceRef: 'post:p1:comment:5', title: '憲法Ⅰ', body: 'コメントが5件に達しました', time: '今', read: false, targetPostId: 'p1' },
    { id: 'n_cancel_1', kind: 'cancel', sourceRef: 'cancel_notice_99', title: '休講連絡', body: '2限休講', time: '今', read: false },
  ];
  assert.equal(isMessageNotificationItem(mixedNotifs[0]), true);
  assert.equal(isMessageNotificationItem(mixedNotifs[1]), true);
  assert.equal(isMessageNotificationItem(mixedNotifs[2]), true);
  assert.equal(isMessageNotificationItem(mixedNotifs[3]), true);
  assert.equal(isMessageNotificationItem(mixedNotifs[4]), true);
  assert.equal(isMessageNotificationItem(mixedNotifs[5]), false);
  const filteredOnlyNonMsg = filterInboxNotifications(mixedNotifs);
  assert.deepEqual(filteredOnlyNonMsg.map((n) => n.id), ['n_reply_1', 'n_cancel_1']);

  const filteredAfterDelete = filterInboxNotifications(mixedNotifs, ['n_reply_1', 'cancel_notice_99']);
  assert.equal(filteredAfterDelete.length, 0);

  const summaryFiltered = aggregateUnreadState({
    dmThreads: [],
    friendNotes: [],
    readNoteIds: [],
    dmPrefs: { pinned: [], muted: [], deleted: [] },
    dmWatermarks: {},
    activeDmId: null,
    komaThreads: [],
    komaWatermarks: {},
    notifications: mixedNotifs,
    deletedNotificationIds: ['n_reply_1'],
  });
  assert.equal(summaryFiltered.unreadAppNotificationCount, 1);

  const dispatchSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/dispatch-social-push/index.ts'), 'utf8');
  const dmBlock = dispatchSrc.slice(dispatchSrc.indexOf("eventType === 'dm'"), dispatchSrc.indexOf("eventType === 'koma_dm'"));
  const komaDmBlock = dispatchSrc.slice(dispatchSrc.indexOf("eventType === 'koma_dm'"), dispatchSrc.indexOf("eventType === 'group_chat'"));
  const groupBlock = dispatchSrc.slice(dispatchSrc.indexOf("eventType === 'group_chat'"), dispatchSrc.indexOf("eventType === 'post_comment'"));
  const talkReqBlock = dispatchSrc.slice(dispatchSrc.indexOf("eventType === 'talk_request'"), dispatchSrc.indexOf('Deno.serve'));
  assert.equal(dmBlock.includes('inAppDraft'), false, 'DM push must not insert into notification box');
  assert.equal(komaDmBlock.includes('inAppDraft'), false, 'Koma DM push must not insert into notification box');
  assert.equal(groupBlock.includes('inAppDraft'), false, 'Group chat/join/event push must not insert into Home notification box');
  assert.equal(talkReqBlock.includes('inAppDraft'), false, 'Talk request/match push must not insert into Home notification box');

  const notifInboxSrc = fs.readFileSync(path.join(repoRoot, 'src/components/NotificationInboxModal.tsx'), 'utf8');
  assert.ok(notifInboxSrc.includes('onDeleteItem') && notifInboxSrc.includes('onClearAll'), 'NotificationInboxModal must support deleting notifications');
  assert.equal(notifInboxSrc.includes('ChatInvitationInbox'), false, 'Home NotificationInboxModal must not render ChatInvitationInbox');
});

test('Task 2: Share Card Header Safe Exclusion Zone blocks header/badge doodle overlaps without clipping iPhone bezel', () => {
  const safeNarrow = computeHeaderSafeZone({
    canvasW: 1080,
    canvasH: 1350,
    planBadge: 'PLAN A',
  });
  const safeWide = computeHeaderSafeZone({
    canvasW: 1080,
    canvasH: 1350,
    planBadge: 'PLAN A · 試算GPA 4.88',
  });

  assert.ok(safeWide.badgeSafeRect.w > safeNarrow.badgeSafeRect.w, 'Badge safe zone must widen dynamically for wide badge text');
  assert.equal(safeNarrow.outerWingRects.length, 0, 'Outer wing rects must not slice rounded iPhone bezel corners');
  assert.equal(isInHeaderSafeZone({ x: 80, y: 40, w: 40, h: 40 }, safeNarrow), true, 'Logo collision must be blocked');
  assert.equal(isInHeaderSafeZone({ x: 960, y: 60, w: 32, h: 32 }, safeNarrow), true, 'Top-right badge collision must be blocked');
  assert.equal(isInHeaderSafeZone({ x: 160, y: 142, w: 48, h: 48 }, safeNarrow), false, 'Top-left iPhone bezel shoulder must stay completely intact');
  assert.equal(isInHeaderSafeZone({ x: 890, y: 142, w: 48, h: 48 }, safeNarrow), false, 'Top-right iPhone bezel shoulder must stay completely intact');
  assert.equal(isInHeaderSafeZone({ x: 42, y: 310, w: 36, h: 36 }, safeNarrow), false, 'Side margin doodle below header safe zone must be permitted');

  const rendererParent = fs.readFileSync(path.join(repoRoot, 'src/lib/viralCardRenderer.ts'), 'utf8');
  assert.ok(rendererParent.includes("export { renderEditorialIphoneScene }"));
  const rendererSrc = rendererParent + fs.readFileSync(path.join(repoRoot, 'src/lib/viralCard/editorialSceneRenderer.ts'), 'utf8');
  const footerIdx = rendererSrc.lastIndexOf('drawEditorialFooterBanner(ctx, W, H, uiFont);');
  const headerIdx = rendererSrc.lastIndexOf('drawEditorialHeader(ctx, W, H, opts.planBadge, opts.logoImg, uiFont);');
  assert.ok(footerIdx > 0 && headerIdx > footerIdx, 'Header and footer must render strictly on top in fixed Z-layer order');
  assert.ok(rendererSrc.includes('contourPasses') && rendererSrc.includes('traceChildCrayonIsland'), 'Dynamic Island must render with child-drawn wobbly crayon style');
});

test('Task 3: Japanese Timetable Normalization, Multi-Period Expansion, Ambiguity Disambiguation & Atomic Active-Plan Replace', async () => {
  assert.equal(
    normalizeJapaneseTimetableTitle('2026年度 春学期 民法総則 Ⅱ ―【オンライン】(Aクラス)'),
    normalizeJapaneseTimetableTitle('民法総則2')
  );
  assert.equal(
    normalizeProfessorName('佐藤 健一 教授'),
    normalizeProfessorName('佐藤健一')
  );

  const expanded = expandSpanPeriods([
    {
      day: 5, // Saturday
      period: 4,
      spanPeriods: 2, // 4~5限 continuous lab
      rawTitle: '基礎物理学実験',
      rawProfessor: '田中 太郎',
      rawRoom: '理学部301',
    },
  ]);
  assert.equal(expanded.length, 2);
  assert.equal(expanded[0].day, 5);
  assert.equal(expanded[0].period, 4);
  assert.equal(expanded[0].isSpanContinuation, false);
  assert.equal(expanded[1].period, 5);
  assert.equal(expanded[1].isSpanContinuation, true);

  const sampleCatalog = [
    {
      universityName: '立命館大学',
      courseCode: 'LAW101',
      day: 0,
      period: 1,
      campus: '衣笠',
      title: '民法総則Ⅰ',
      room: '1号館 101',
      professor: '佐藤 健一',
      credits: 2,
      category: '専門必修',
      syllabusUrl: 'https://example.edu/law101',
      evalBreakdown: '期末試験100%',
      examInfo: '六法持込可',
      tags: ['#必修'],
      summary: { jp: '民法総則' },
      sampleReview: '明快',
      overallRating: 4.5,
      easinessRating: 4.0,
      fulfillmentRating: 4.4,
      workloadRating: 4.1,
      attendancePolicy: '試験重視',
      aiStudyTips: [],
      lastAiSyncedAt: '2026-12-01',
      copyrightSafeNotice: '公開',
      userReviews: [],
    },
    {
      universityName: '立命館大学',
      courseCode: 'ENG201A',
      day: 1,
      period: 2,
      campus: '衣笠',
      title: 'Academic Writing',
      room: '2号館 201',
      professor: 'M. Smith',
      credits: 2,
      category: '外国語',
      evalBreakdown: 'レポート',
      examInfo: '課題',
      tags: ['#英語'],
      summary: { jp: 'Writing A' },
      sampleReview: '良い',
      overallRating: 4.4,
      easinessRating: 4.1,
      fulfillmentRating: 4.2,
      workloadRating: 4.0,
      attendancePolicy: '出席重視',
      aiStudyTips: [],
      lastAiSyncedAt: '2026-12-01',
      copyrightSafeNotice: '公開',
      userReviews: [],
    },
    {
      universityName: '立命館大学',
      courseCode: 'ENG201B',
      day: 1,
      period: 2,
      campus: '衣笠',
      title: 'Academic Writing',
      room: '2号館 205',
      professor: 'K. Johnson',
      credits: 2,
      category: '外国語',
      evalBreakdown: 'プレゼン',
      examInfo: '課題',
      tags: ['#英語'],
      summary: { jp: 'Writing B' },
      sampleReview: '丁寧',
      overallRating: 4.3,
      easinessRating: 4.2,
      fulfillmentRating: 4.1,
      workloadRating: 4.0,
      attendancePolicy: '出席重視',
      aiStudyTips: [],
      lastAiSyncedAt: '2026-12-01',
      copyrightSafeNotice: '公開',
      userReviews: [],
    },
  ];

  const reviewed = matchExtractedSlotsToCatalog(
    [
      { day: 0, period: 1, rawTitle: '民法総則1', rawProfessor: '', rawRoom: '1号館 101' }, // Unique slot match even without professor name!
      { day: 2, period: 1, rawTitle: '民法総則Ⅰ', rawProfessor: '', rawRoom: '1号館 101' }, // Twice-a-week match for unique syllabus course!
      { day: 1, period: 2, rawTitle: 'Academic Writing', rawProfessor: '', rawRoom: '' },
      { day: 4, period: 3, rawTitle: '存在しない特殊ゼミ', rawProfessor: '未詳', rawRoom: '未定' },
    ],
    sampleCatalog
  );

  assert.equal(reviewed[0].status, 'matched', 'Unique course in matching slot without prof name must auto-match');
  assert.equal(reviewed[0].selectedCandidate?.courseCode, 'LAW101');
  assert.equal(reviewed[0].editedSyllabusUrl, 'https://example.edu/law101');
  assert.equal(reviewed[1].status, 'matched', 'Second meeting day of unique course must also auto-match cleanly');
  assert.equal(reviewed[1].selectedCandidate?.courseCode, 'LAW101');
  assert.equal(reviewed[2].status, 'needs_confirmation', 'Same title with 2 distinct profs must require confirmation');
  assert.equal(reviewed[2].candidates.length, 2);
  assert.equal(reviewed[3].status, 'unmatched');

  // Verify pre-indexed O(1) catalog reuse sets prep_ms === 0 and matches identically
  const prebuiltIdx = prepareCatalogIndex(sampleCatalog);
  const perfStats = { prep_ms: -1, match_ms: 0, catalog_count: 0, slot_count: 0 };
  const reviewedFromIndex = matchExtractedSlotsToCatalog(
    [{ day: 0, period: 1, rawTitle: '民法総則1', rawProfessor: '', rawRoom: '1号館 101' }],
    prebuiltIdx,
    perfStats
  );
  assert.equal(reviewedFromIndex[0].status, 'matched');
  assert.equal(reviewedFromIndex[0].selectedCandidate?.courseCode, 'LAW101');
  assert.equal(perfStats.catalog_count, 3);

  for (const [crawlerId, dbId] of [['ritsumeikan', 'ritsumei'], ['aoyama', 'aogaku'], ['kwansei', 'kwangaku']]) {
    const aliases = getUniversityCatalogAliasIds(crawlerId);
    assert.equal(aliases[0], dbId);
    assert.ok(aliases.includes(crawlerId));
  }

  const initialPlans = {
    A: [{ id: 'oldA', day: 0, period: 1, name: '旧講義A', room: 'R1', prof: 'P1', credits: 2, colorIdx: 0, grade: 'A+', absences: 0, examInfo: '試験', reviews: [] }],
    B: [{ id: 'keepB', day: 2, period: 2, name: '保護PlanB', room: 'R2', prof: 'P2', credits: 2, colorIdx: 1, grade: 'A', absences: 0, examInfo: '試験', reviews: [] }],
    C: [],
  };
  const nextA = [{ id: 'newA', day: 1, period: 2, name: '新講義A', room: 'R9', prof: 'P9', credits: 2, colorIdx: 2, grade: 'A+', absences: 0, examInfo: '試験', reviews: [] }];

  // Rollback on remote error must preserve Plan A backup AND leave Plan B completely untouched
  const failedReplace = await atomicReplaceTimetablePlan({
    plans: initialPlans,
    activePlan: 'A',
    nextCourses: nextA,
    persistRemote: async () => ({ ok: false, error: 'network_down' }),
  });
  assert.equal(failedReplace.ok, false);
  assert.equal(failedReplace.rolledBack, true);
  assert.equal(failedReplace.plans.A[0].id, 'oldA');
  assert.equal(failedReplace.plans.B[0].id, 'keepB');

  const okReplace = await atomicReplaceTimetablePlan({
    plans: initialPlans,
    activePlan: 'A',
    nextCourses: nextA,
  });
  assert.equal(okReplace.ok, true);
  assert.equal(okReplace.plans.A[0].id, 'newA');
  assert.equal(okReplace.plans.B[0].id, 'keepB');
});

test('Task 4: Graceful Motion Tokens, Chat Header Blur, and Synchronized 3-Phase Tutorial Machine', () => {
  assert.equal(TUTORIAL_PHASE_TIMINGS_MS.fadeOut, 240);
  assert.equal(TUTORIAL_PHASE_TIMINGS_MS.fadeIn, 360);
  assert.equal(TUTORIAL_PHASE_TIMINGS_MS.popupStagger, 45);

  const s0 = createInitialTutorialTransitionState(0, 0);
  const sFadeOut = beginTutorialTransition(s0, 1, 0);
  assert.equal(sFadeOut.phase, 'fadeOut');
  assert.equal(sFadeOut.displayedStepIdx, 0, 'Displayed step must freeze on outgoing step during Fade-Out');
  assert.equal(sFadeOut.ringOpacity, 0);
  assert.equal(sFadeOut.popupTranslateY, 6);

  // Rapid skip invalidates old epoch
  const staleEpoch = sFadeOut.transitionEpoch;
  const sRapidSkip = beginTutorialTransition(sFadeOut, 3, 1);
  assert.equal(advanceToRepositionPhase(sRapidSkip, staleEpoch).transitionEpoch, sRapidSkip.transitionEpoch);
  assert.equal(advanceToRepositionPhase(sRapidSkip, staleEpoch).displayedStepIdx, 0, 'Stale epoch must be ignored cleanly');

  const sRepo = advanceToRepositionPhase(sRapidSkip, sRapidSkip.transitionEpoch);
  assert.equal(sRepo.phase, 'reposition');
  assert.equal(sRepo.displayedStepIdx, 3);
  assert.equal(sRepo.displayedSubActionIdx, 1);
  assert.equal(sRepo.ringOpacity, 0, 'Coordinates & step must swap while strictly invisible');

  const sFadeIn = advanceToFadeInPhase(sRepo, sRepo.transitionEpoch);
  assert.equal(sFadeIn.phase, 'fadeIn');
  assert.equal(sFadeIn.ringOpacity, 1);
  assert.equal(sFadeIn.popupOpacity, 1);
  assert.equal(sFadeIn.popupTranslateY, 0);

  const sIdle = settleTutorialTransition(sFadeIn, sFadeIn.transitionEpoch);
  assert.equal(sIdle.phase, 'idle');

  const srcDir = path.join(repoRoot, 'src');
  const files = walkSourceFiles(srcDir);
  const chatLayoutPath = path.join(srcDir, 'components/RichChatThreadLayout.tsx');
  let transitionAllCount = 0;
  let backdropBlurCount = 0;

  for (const fp of files) {
    const content = fs.readFileSync(fp, 'utf8');
    const taMatches = content.match(/transition-all/g);
    if (taMatches) transitionAllCount += taMatches.length;
    const auditedContent = fp === chatLayoutPath
      ? content.replace(/<header className="kn-chat-header [^"]*\bbackdrop-blur-md\b[^"]*">/, '')
      : content;
    const bbMatches = auditedContent.match(/backdrop-blur|backdrop-filter/g);
    if (bbMatches) backdropBlurCount += bbMatches.length;
  }

  assert.equal(transitionAllCount, 0, `Expected 0 transition-all across src/, found ${transitionAllCount}`);
  assert.equal(backdropBlurCount, 0, `Expected blur only on the chat header, found ${backdropBlurCount} other uses`);

  const motionCss = fs.readFileSync(path.join(repoRoot, 'src/styles/motion.css'), 'utf8');
  assert.ok(motionCss.includes('--ease-graceful-out: cubic-bezier(0.22, 1, 0.36, 1)'));
  assert.ok(motionCss.includes('--ease-graceful-in: cubic-bezier(0.4, 0, 0.2, 1)'));
  assert.ok(motionCss.includes('prefers-reduced-motion: reduce'));

  const globalsCss = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  const globalsWithoutStaticMapHole = globalsCss.replace(
    /clip-path:\s*inset\(0 0 calc\(100% - var\(--kn-native-map-hole-top, 100%\)\) 0\);/g,
    ''
  );
  assert.equal(globalsWithoutStaticMapHole.includes('clip-path'), false, 'Animated clip-path must be replaced by GPU transform/opacity');
  assert.ok(globalsCss.includes('backface-visibility: hidden'));
  assert.match(globalsCss, /tutorialShimmerSweep [\d.]+m?s ease-in-out [\d.]+m?s infinite/);
  assert.match(globalsCss, /tutorialSparkleTwinkle [\d.]+m?s ease-in-out infinite/);
  assert.match(globalsCss, /tutorialOrbitMote [\d.]+m?s ease-in-out infinite/);
  assert.match(globalsCss, /animation: tutorialAuraBreathe [\d.]+m?s ease-in-out [\d.]+m?s infinite/);
  assert.match(globalsCss, /animation: tutorialCardPopOut [\d.]+ms/);
  assert.match(globalsCss, /animation: tutorialChapterSweep [\d.]+ms/);

  const tutorialOverlaySrc = fs.readFileSync(path.join(repoRoot, 'src/components/TutorialOverlay.tsx'), 'utf8');
  const tutorialRendererSrc = fs.readFileSync(path.join(repoRoot, 'src/components/tutorial/TutorialStepRenderer.tsx'), 'utf8');
  assert.ok(tutorialRendererSrc.includes('tutorial-ring-static') && tutorialRendererSrc.includes('tutorial-ring-halo'));
  assert.ok(tutorialOverlaySrc.includes('waitRectStable') && tutorialOverlaySrc.includes('ResizeObserver'));

  const importModalSrc = [
    'src/components/TimetableImportModal.tsx',
    'src/components/TimetableImportImageForm.tsx',
  ].map((file) => fs.readFileSync(path.join(repoRoot, file), 'utf8')).join('\n');
  assert.ok(importModalSrc.includes('今の時間割を入れ替えて登録'));
  assert.ok(importModalSrc.includes('サンプルで試す') && importModalSrc.includes('aria-label="サンプル時間割"'), 'Sample flow must expose a named preview');
  assert.ok(importModalSrc.includes('Promise.all([visionPromise, catalogPromise])'), 'Image preprocessing/Vision and catalog load must execute in parallel');
  assert.equal(importModalSrc.includes('[TIMETABLE_PERF]'), false, 'Detailed timetable workflow timing logs must not be retained');
  assert.equal(/[\uAC00-\uD7AF]/.test(importModalSrc), false, 'Import Modal UI must contain zero Korean strings');
});

test('Problem 1/2/3 Regression Suite: Hi-DPI 2x-3x Scale, Resilient Vision JSON, University Syllabus Priority & Opaque KomaTomo 2nd Bar', async () => {
  assert.equal(resolveViralCardScale(2, 3, 1), 2);
  assert.equal(resolveViralCardScale(2, 3, 2), 2);
  assert.equal(resolveViralCardScale(2, 3, 2.625), 3);
  assert.equal(resolveViralCardScale(2, 3, 4), 3);

  const wideHeader = computeHeaderSafeZone({
    canvasW: 1080,
    canvasH: 1350,
    planBadge: 'PLAN B',
    titleMeasuredWidth: 240,
  });
  assert.ok(wideHeader.logoSafeRect.w >= 340, 'Logo safe zone must expand when measured title width grows');

  const truncatedJson = '```json\n{"courses":[{"day":0,"period":1,"raw_title":"民法総則Ⅰ","raw_professor":"佐藤","raw_room":"101"},{"day":1,"period":2,"raw_title":"憲法Ⅰ","raw_professor":"高橋","raw_room":"102"},{"day":2,"period":3,"raw_title":"切り捨て講義';
  const recovered = extractCoursesArrayFromJsonText(truncatedJson);
  assert.equal(recovered.length, 2);
  assert.equal(recovered[0].raw_title, '民法総則Ⅰ');
  assert.equal(recovered[1].raw_title, '憲法Ⅰ');

  const resolveAppImports = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('@/')) {
        return nextResolve(new URL(`../../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      }
      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        !/\.[a-z0-9]+$/i.test(specifier) &&
        context.parentURL?.endsWith('.ts')
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { findCatalogEntryForCourse } = await import('../../data/courseCatalog.ts');
    const course = { courseCode: 'LAW101', name: '憲法', prof: '教員' };
    const enrolled = { universityId: 'ritsumeikan', universityName: '立命館大学', courseCode: 'LAW101', title: '憲法', professor: '教員' };
    const other = { ...enrolled, universityId: 'utokyo', universityName: '東京大学' };
    assert.equal(findCatalogEntryForCourse([other, enrolled], course, 'ritsumei'), enrolled);
    assert.equal(findCatalogEntryForCourse([other], course, 'ritsumei'), null);
    assert.equal(findCatalogEntryForCourse([other, enrolled], course, 'keio'), null);
  } finally {
    resolveAppImports.deregister();
  }
  const ttChapterSrc = fs.readFileSync(path.join(repoRoot, 'src/components/TimetableChapter.tsx'), 'utf8');
  assert.ok(ttChapterSrc.includes('findCatalogEntryForCourse(props.courseCatalog, activeCourse, props.uni)'), 'TimetableChapter must pass university scope to syllabus matcher');

  const feedSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeed.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeedView.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeedOverlays.tsx'), 'utf8');
  assert.equal(feedSrc.includes('bg-[#FFFFFF]/96'), false, 'Invalid Tailwind /96 transparent bug must be gone');
  assert.match(feedSrc, /sticky top-0 z-30 (?:bg-white|bg-\[#FFFFFF\])\s/, '2nd bar must use opaque white at z-30');
  assert.ok(feedSrc.includes('relative z-0 isolate'), 'Feed cards container must sit in isolated z-0 layer');
});

test('Campus Feed Supabase Linked Group Persistence & Red Indicator Integration', async () => {
  const resolveAppImports = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('@/')) {
        return nextResolve(new URL(`../../${specifier.slice(2)}.ts`, import.meta.url).href, context);
      }
      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        !/\.[a-z0-9]+$/i.test(specifier) &&
        context.parentURL?.endsWith('.ts')
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const {
      mapRemoteFeedPost,
      applyPersonalFeedPrefs,
      campusFeedError,
    } = await import('../campusFeedService.ts');

    const mapped = mapRemoteFeedPost(
      {
        id: '11111111-1111-4111-8111-111111111111',
        university_id: 'ritsumeikan',
        author_id: '22222222-2222-4222-8222-222222222222',
        author_name: 'はるか',
        author_faculty: '法学部',
        author_year: '3回生',
        author_doodle_no: 27,
        category: '勉強・ゼミ',
        caption: '3限前の図書館勉強グループ募集中です！',
        photo_urls: ['https://cdn.example.com/study.webp'],
        filter_preset: 'film',
        linked_group_id: '33333333-3333-4333-8333-333333333333',
        linked_group_title: '図書館もくもく会',
        tags: ['勉強', '図書館'],
        created_at: new Date().toISOString(),
        comments: [
          {
            id: '44444444-4444-4444-8444-444444444444',
            author_name: 'けんた',
            author_meta: '経済2回',
            text: 'あとで行きます！',
            created_at: new Date().toISOString(),
          },
        ],
      },
      '立命館大学'
    );

    assert.equal(mapped.linkedGroupId, '33333333-3333-4333-8333-333333333333');
    assert.equal(mapped.linkedGroupTitle, '図書館もくもく会');
    assert.equal(mapped.authorDoodleIdx, 26);
    assert.equal(mapped.comments.length, 1);
    assert.equal(mapped.photoUrl, 'https://cdn.example.com/study.webp');

    const withPrefs = applyPersonalFeedPrefs([mapped], {
      bookmarkedIds: [mapped.id],
      hiddenIds: [],
    });
    assert.equal(withPrefs[0].bookmarked, true);
    assert.equal(withPrefs[0].hiddenByMe, false);
    assert.match(campusFeedError(new Error('FEED_INVALID_LINKED_GROUP')), /関連グループチャット/);
  } finally {
    resolveAppImports.deregister();
  }

  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207080000_connect_campus_feed_linked_groups.sql'),
    'utf8'
  );
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS linked_group_id UUID'));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.list_campus_feed_posts'));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.create_campus_feed_post'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.campus_feed_comments'));

  const feedSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeed.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeedOverlays.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/koma/InstagramPostDetailOverlay.tsx'), 'utf8');
  assert.ok(feedSrc.includes('fetchLiveCampusFeedPosts') && feedSrc.includes('createLiveCampusFeedPost'));
  assert.ok(feedSrc.includes('w-1.5 h-1.5 rounded-full bg-[#F04452]'));
});

test('Admin Role Guard & Campus Group Extras + Signals Server Sync Contracts', async () => {
  const { IS_DEMO_SEED_ENABLED, shouldUseDemoSeeds } = await import('../../data/seed.ts');
  assert.equal(shouldUseDemoSeeds(null, 'student@ed.ritsumei.ac.jp'), IS_DEMO_SEED_ENABLED, 'Release builds never inject demo seeds');
  assert.equal(shouldUseDemoSeeds('uuid-admin', 'student@ed.ritsumei.ac.jp'), false, 'Live JWT session uses live server data');

  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207090000_master_full_access_and_group_extras.sql'),
    'utf8'
  );
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS extras JSONB'));
  assert.ok(sql.includes("p_action = 'update_extras'"));
  assert.ok(sql.includes("wootama0@protonmail.ch"));

  const grpSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/campusGroupService.ts'), 'utf8');
  assert.ok(grpSvcSrc.includes('mergeClubExtras') && grpSvcSrc.includes("'update_extras'"));

  const tutorSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/myAiTutorService.ts'), 'utf8');
  assert.ok(tutorSvcSrc.includes('fetchRemoteCourseExamSignals'));
});

test('AdMob IDs Removed & Remaining Social/Tutor/Reaction Persistence Connected', () => {
  const checkedPaths = [
    'src/lib/admobService.ts',
    'src/components/AdMobBannerPreview.tsx',
    'android/app/build.gradle',
    'android/app/src/main/AndroidManifest.xml',
    'ios/App/App/Info.plist',
    '.env.example',
  ];
  for (const rel of checkedPaths) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(content.includes('ca-app-pub-'), false, `${rel} must contain zero AdMob IDs`);
  }

  const sql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261207100000_persist_social_prefs_and_notebook.sql'),
    'utf8'
  );
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.koma_talk_request_statuses'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.ai_tutor_notebooks'));
  assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.message_reactions'));

  const chatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/hooks/useRichChatThreadReactions.ts'), 'utf8');
  assert.ok(chatSrc.includes("from('message_reactions')"));

  const komaInboxSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/useKomaTomoInboxState.ts'), 'utf8');
  assert.ok(komaInboxSrc.includes('fetchKomaRequestStatuses'));
  assert.ok(komaInboxSrc.includes('upsertKomaRequestStatus'));
});

test('Workers media API allows Android https://localhost origin and push registration guards plugin availability cleanly', () => {
  const wrangler = fs.readFileSync(path.join(repoRoot, 'workers/media-api/wrangler.toml'), 'utf8');
  assert.match(wrangler, /https:\/\/localhost/);
  assert.match(wrangler, /capacitor:\/\/localhost/);
  assert.match(wrangler, /https:\/\/komanavi\.app/);

  const pushLib = fs.readFileSync(path.join(repoRoot, 'src/lib/liveLocationAndPush.ts'), 'utf8');
  assert.ok(pushLib.includes("isPluginAvailable('PushNotifications')"));
  assert.ok(pushLib.includes("createChannel"));
  assert.ok(pushLib.includes("pushNotificationReceived"));
  assert.ok(pushLib.includes("pushNotificationActionPerformed"));

  const nativePerms = fs.readFileSync(path.join(repoRoot, 'src/lib/nativePermissions.ts'), 'utf8');
  assert.ok(nativePerms.includes('PushNotifications.requestPermissions()'));
});

test('Android timetable home widget, verified social push Edge Function, and audit fixes are wired', () => {
  const mainActivity = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivity.includes('TimetableWidgetPlugin.class'));

  const manifest = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifest.includes('TimetableWidgetProvider'));
  assert.ok(manifest.includes('WeeklyTimetableWidgetProvider'));
  assert.ok(manifest.includes('android.appwidget.action.APPWIDGET_UPDATE'));

  const widgetPlugin = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/TimetableWidgetPlugin.java'),
    'utf8'
  );
  assert.ok(widgetPlugin.includes('@CapacitorPlugin(name = "TimetableWidget")'));
  assert.ok(widgetPlugin.includes('WeeklyTimetableWidgetProvider.updateAllWidgets(context)'));

  const widgetProvider = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/TimetableWidgetProvider.java'),
    'utf8'
  );
  assert.ok(widgetProvider.includes('extends AppWidgetProvider'));

  const weeklyProvider = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/WeeklyTimetableWidgetProvider.java'),
    'utf8'
  );
  assert.ok(weeklyProvider.includes('extends AppWidgetProvider'));
  assert.ok(weeklyProvider.includes('R.layout.widget_timetable_grid'));

  const weeklyLayout = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/res/layout/widget_timetable_grid.xml'),
    'utf8'
  );
  assert.ok(weeklyLayout.includes('@+id/grid_cell_1_0') && weeklyLayout.includes('@+id/grid_cell_7_5'));

  const nativeTs = fs.readFileSync(path.join(repoRoot, 'src/lib/native.ts'), 'utf8');
  assert.ok(nativeTs.includes("registerPlugin<TimetableWidgetPlugin>('TimetableWidget')"));
  assert.ok(nativeTs.includes('TimetableWidget.updateSnapshot'));

  const socialPushFn = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/dispatch-social-push/index.ts'),
    'utf8'
  );
  assert.ok(socialPushFn.includes('verifySupabaseUserJwt'));
  assert.ok(socialPushFn.includes("eventType === 'dm'") && socialPushFn.includes('group_chat'));
  assert.ok(
    socialPushFn.includes("eventType === 'post_comment'") &&
      socialPushFn.includes("eventType === 'feed_comment'") &&
      socialPushFn.includes("eventType === 'post_like'") &&
      socialPushFn.includes("eventType === 'support_reply'") &&
      socialPushFn.includes("eventType === 'group_join'") &&
      socialPushFn.includes("eventType === 'group_event'") &&
      socialPushFn.includes('koma_match')
  );
  assert.equal(socialPushFn.includes('koma_id_result'), false, 'Removed student-ID verification push');
  assert.equal(socialPushFn.includes("'asiato'"), false, 'Deprecated asiato push must be removed');

  const sendPushFn = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/send-push-notification/index.ts'),
    'utf8'
  );
  assert.equal(sendPushFn.includes("'asiato'"), false, 'Deprecated asiato kind must be removed');
  assert.ok(sendPushFn.includes("'academic_notice'") && sendPushFn.includes("'post_comment'"));

  const liveSocial = fs.readFileSync(path.join(repoRoot, 'src/lib/liveSocialService.ts'), 'utf8');
  assert.equal(liveSocial.includes('koma_footprints'), false, 'Deprecated koma_footprints query must be removed');

  const profModal = fs.readFileSync(path.join(repoRoot, 'src/components/ProfessorProfileModal.tsx'), 'utf8');
  assert.ok(profModal.includes("from('professor_style_votes')"));
});
