import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MIN_MIXED_GENDER_GROUP_MEMBERS,
  buildDefaultCampusGroups,
  isGroupAutoArchived,
  mergeClubExtras,
  validateCampusGroupDraft,
} from '../campusGroups.ts';
import { RealtimeChannelManager } from '../realtimeManager.ts';
import {
  isEmergencyReadOnlyMode,
  isNonProfitMode,
  setEmergencyReadOnlyOverride,
} from '../../config/appMode.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

test('validateCampusGroupDraft strictly rejects 2-person mixed-gender groups', () => {
  assert.equal(MIN_MIXED_GENDER_GROUP_MEMBERS, 3);

  const res = validateCampusGroupDraft({
    title: '空きコマカフェ雑談',
    description: '3限空きの学生で静かにカフェでレポートを進めたいです。',
    category: '空きコマ',
    campusSpot: '学生会館カフェ',
    scheduleLabel: '木曜 3限',
    genderPolicy: 'mixed_3plus',
    maxMembers: 2,
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'MIN_3_REQUIRED_FOR_MIXED');
});

test('validateCampusGroupDraft allows 3+ mixed-gender study/hobby groups and blocks dating/scam phrasing', () => {
  const okRes = validateCampusGroupDraft({
    title: '憲法I 過去問シェア＆試験対策会',
    description: 'テスト前に図書館2階で過去問の論点を確認し合いましょう。途中参加OKです。',
    category: '勉強・試験',
    campusSpot: '中央図書館 2F',
    scheduleLabel: '火曜 4限',
    genderPolicy: 'mixed_3plus',
    maxMembers: 5,
  });
  assert.equal(okRes.ok, true);

  const unlimitedRes = validateCampusGroupDraft({
    title: '空きコマカフェ・雑談オープン会',
    description: '人数無制限で誰でも途中参加できる学内オープンチャットです。',
    category: '空きコマ',
    campusSpot: '生協カフェ',
    scheduleLabel: '水曜 昼',
    genderPolicy: 'mixed_3plus',
    maxMembers: 0,
    isUnlimited: true,
  });
  assert.equal(unlimitedRes.ok, true);

  const largeCustomRes = validateCampusGroupDraft({
    title: '全学部向けキャリア相談会',
    description: '直接人数入力で50名まで受け入れる大規模な学習・相談グループです。',
    category: '就活・ゼミ',
    campusSpot: '中央講堂',
    scheduleLabel: '金曜 5限',
    genderPolicy: 'mixed_3plus',
    maxMembers: 50,
  });
  assert.equal(largeCustomRes.ok, true);

  const datingRes = validateCampusGroupDraft({
    title: '彼氏募集！二人きりでデート相手探し',
    description: '恋愛目的で楽しくカフェに行ける人を探しています。LINE交換しましょう。',
    category: 'ごはん・カフェ',
    campusSpot: '駅前カフェ',
    scheduleLabel: '金曜 夜',
    genderPolicy: 'mixed_3plus',
    maxMembers: 4,
  });
  assert.equal(datingRes.ok, false);
  assert.equal(datingRes.code, 'SAFETY_POLICY_VIOLATION');
});

test('buildDefaultCampusGroups seeds valid 3+ mixed or same-gender groups with open chat', () => {
  const groups = buildDefaultCampusGroups('立命館大学');
  assert.ok(groups.length >= 3);
  for (const g of groups) {
    if (g.genderPolicy === 'mixed_3plus') {
      assert.ok(g.minMembers >= 3, `group ${g.id} minMembers must be >= 3`);
      assert.ok(g.isUnlimited || g.maxMembers >= 3, `group ${g.id} maxMembers must be >= 3 or unlimited`);
    }
    assert.ok(g.messages.length >= 1, `group ${g.id} should have open chat starter messages`);
  }
});

test('RealtimeChannelManager deduplicates channels, pauses on background, resumes on foreground, and cleans up', () => {
  const mgr = new RealtimeChannelManager(10);
  let connectCount = 0;
  let disconnectCount = 0;

  const factory = () => {
    connectCount += 1;
    return () => {
      disconnectCount += 1;
    };
  };

  const unsub1 = mgr.subscribe('uni:rits:social', factory);
  const unsub2 = mgr.subscribe('uni:rits:social', factory);
  assert.equal(connectCount, 1, 'duplicate key should reuse existing active connection');
  assert.equal(mgr.getStats().activeConnections, 1);

  mgr.pauseNow();
  assert.equal(disconnectCount, 1, 'pauseNow should disconnect active WebSocket');
  assert.equal(mgr.getStats().activeConnections, 0);
  assert.equal(mgr.getStats().paused, true);

  mgr.resumeAll();
  assert.equal(connectCount, 2, 'resumeAll should reconnect active subscribers');
  assert.equal(mgr.getStats().activeConnections, 1);

  unsub1();
  assert.equal(disconnectCount, 1, 'first unsubscribe keeps connection alive while refCount > 0');
  unsub2();
  assert.equal(disconnectCount, 2, 'final unsubscribe tears down connection cleanly');
  assert.equal(mgr.getStats().totalKeys, 0);
});

test('Non-profit mode stays locked on and emergency read-only override toggles safely', () => {
  assert.equal(isNonProfitMode(), true);
  setEmergencyReadOnlyOverride(null);
  assert.equal(isEmergencyReadOnlyMode(), false);

  setEmergencyReadOnlyOverride(true);
  assert.equal(isEmergencyReadOnlyMode(), true);

  setEmergencyReadOnlyOverride(false);
  assert.equal(isEmergencyReadOnlyMode(), false);
  setEmergencyReadOnlyOverride(null);
});

test('KomaTomo UI has zero HeartSvg/heart symbols, hides connected cards, and PWA shell artifacts exist', () => {
  const komaFiles = [
    'src/components/KomaTomoChapter.tsx',
    'src/components/koma/KomaTomoCommunityView.tsx',
    'src/components/koma/komaShared.tsx',
    'src/components/koma/KomaOnboardingWizard.tsx',
    'src/components/koma/KomaProfileDetailModal.tsx',
    'src/components/koma/CampusGroupsAndOpenChat.tsx',
    'src/components/koma/ClubDetailView.tsx',
    'src/components/koma/ClubManagerModal.tsx',
  ];

  for (const rel of komaFiles) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(content.includes('HeartSvg'), false, `${rel} must not contain HeartSvg`);
    assert.equal(content.includes('♥'), false, `${rel} must not contain ♥ symbol`);
  }

  const komaChapter = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaTomoCommunityView.tsx'), 'utf8');
  assert.ok(komaChapter.includes('if (p.matched) return false;'), 'Connected profiles must be hidden from discovery feed');
  assert.ok(komaChapter.includes('CampusGroupsAndOpenChat'), 'KomaTomoChapter must embed 3+ Campus Groups & Open Chat');

  const manifestRaw = fs.readFileSync(path.join(repoRoot, 'public/manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 1);

  const swRaw = fs.readFileSync(path.join(repoRoot, 'public/sw.js'), 'utf8');
  assert.ok(swRaw.includes('/media/chat/'), 'Service worker must explicitly bypass private chat media');
  assert.ok(swRaw.includes('/auth/'), 'Service worker must explicitly bypass auth routes');
});

test('Persistent clubs do not auto-expire and mergeClubExtras applies schedules, boards, and manager controls', () => {
  const groups = buildDefaultCampusGroups('立命館大学');
  assert.ok(groups.length >= 3);
  for (const g of groups) {
    assert.equal(g.isPersistentClub, true);
    assert.equal(g.autoArchiveHours, 0);
    assert.equal(isGroupAutoArchived(g), false);
    assert.ok(Array.isArray(g.members) && g.members.some((m) => m.role === 'manager'));
  }

  const legacyExpired = {
    ...groups[0],
    isPersistentClub: false,
    autoArchiveHours: 24,
    archived: false,
    createdAt: new Date(Date.now() - 30 * 3600 * 1000).toISOString(),
  };
  assert.equal(isGroupAutoArchived(legacyExpired), true);

  const base = groups[0];
  const merged = mergeClubExtras(base, {
    pinnedAnnouncement: '次回の勉強会は図書館2Fです',
    recruitmentClosed: true,
    joinApprovalRequired: true,
    schedules: [
      {
        id: 'sch_test_1',
        title: '試験直前まとめ会',
        dateMonth: '12月',
        dateDay: '18',
        dateWeekday: '金',
        timeLabel: '16:30〜18:00',
        location: '平井嘉一郎図書館',
        maxParticipants: 6,
        participants: ['テスト太郎'],
        creatorName: 'テスト太郎',
        kind: 'schedule',
        status: 'open',
        createdAt: new Date().toISOString(),
      },
    ],
    boardPosts: [
      {
        id: 'bp_test_1',
        category: '参加あいさつ',
        authorName: 'テスト太郎',
        authorMeta: '法学部 2回生',
        timeLabel: 'たった今',
        questionPrompt: 'Q. 参加のきっかけは？',
        body: 'よろしくお願いします！',
        likes: 2,
        views: 5,
        comments: [],
      },
    ],
  });

  assert.equal(merged.pinnedAnnouncement, '次回の勉強会は図書館2Fです');
  assert.equal(merged.recruitmentClosed, true);
  assert.equal(merged.joinApprovalRequired, true);
  assert.equal(merged.schedules?.[0]?.title, '試験直前まとめ会');
  assert.equal(merged.boardPosts?.[0]?.category, '参加あいさつ');

  const openChatSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/CampusGroupsAndOpenChat.tsx'),
    'utf8'
  );
  const chatRoomViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/CampusGroupChatRoomView.tsx'),
    'utf8'
  );
  const openChatOverlaysSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/CampusGroupOverlays.tsx'),
    'utf8'
  );
  assert.ok(openChatSrc.includes('<CampusGroupChatRoomView'));
  assert.ok(chatRoomViewSrc.includes('<CampusGroupOverlays scope="chat"'));
  assert.ok(openChatOverlaysSrc.includes("scope === 'chat'"));
  assert.match(
    openChatSrc + openChatOverlaysSrc,
    /pinOpenChatMessageAsAnnouncement[\s\S]{0,180}if\s*\(!isClubManager\(activeRoom\)\)/,
    'Only club managers/sub-managers may pin open-chat messages as announcements'
  );
  assert.match(
    openChatOverlaysSrc,
    /isClubManager\(activeRoom\)[\s\S]{0,260}pinOpenChatMessageAsAnnouncement\(msg\)/,
    'Long-press announcement action in recruitment group open chat must render only for managers'
  );

  const richChatSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'),
    'utf8'
  );
  const chatDetailOverlaySrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/chat/ChatThreadDetailOverlay.tsx'),
    'utf8'
  );
  const messagesThreadModalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'),
    'utf8'
  );
  const clubManagerModalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/ClubManagerModal.tsx'),
    'utf8'
  );
  const groupActivityHandlersSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/campusGroupActivityHandlers.ts'),
    'utf8'
  );

  // Regular chat (DM / group DM) must not expose manager/admin labels or manager-only announcement blocks.
  for (const [label, src] of [
    ['RichChatThreadViewContent.tsx', richChatSrc],
    ['ChatThreadDetailOverlay.tsx', chatDetailOverlaySrc],
    ['MessagesThreadModal.tsx', messagesThreadModalSrc],
  ]) {
    assert.equal(
      /マネージャー|管理者/.test(src),
      false,
      `${label} must not expose マネージャー or 管理者 wording in regular chats`
    );
  }
  assert.ok(
    richChatSrc.includes('const canManagePinnedAnnouncement = true;'),
    'Regular chat threads must not gate pinned announcements behind a manager role'
  );

  // KomaTomo recruitment/circle group chat must expose intuitive manager controls and ownership transfer.
  assert.ok(
    chatRoomViewSrc.includes('setManagerRoomId(activeRoom.id)') &&
      chatRoomViewSrc.includes('<span>管理</span>'),
    'KomaTomo group chat toolbar must provide a 1-tap 管理 shortcut for managers'
  );
  const clubDetailViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/ClubDetailView.tsx'),
    'utf8'
  );
  assert.ok(
    openChatOverlaysSrc.includes('<span>マネージャー管理</span>') &&
      openChatOverlaysSrc.includes("activeRoom.recruitmentClosed ? '募集停止中' : '募集中'") &&
      !openChatOverlaysSrc.includes('>管理者<') &&
      clubDetailViewSrc.includes('マネージャー') &&
      clubDetailViewSrc.includes('副マネージャー') &&
      !clubDetailViewSrc.includes('副管理者') &&
      !/\n\s*管理者\s*\n/.test(clubDetailViewSrc),
    'KomaTomo group views must unify role labels to マネージャー / 副マネージャー'
  );
  assert.ok(
    clubManagerModalSrc.includes('代表を引き継ぐ') &&
      clubManagerModalSrc.includes('onTransferManager') &&
      groupActivityHandlersSrc.includes('const handleTransferManager =') &&
      groupActivityHandlersSrc.includes('引き継ぎました'),
    'ClubManagerModal and activity handlers must support manager ownership transfer'
  );

  assert.ok(
    openChatSrc.includes('const readRemoteUserId = supabase ? userId : null;') &&
      openChatSrc.includes('fetchCampusGroups(uni, readRemoteUserId') &&
      !openChatSrc.includes('if (practice) return buildDefaultCampusGroups(uni);'),
    'KomaTomo tutorial practice mode must fetch real groups via readRemoteUserId and never seed dummy groups'
  );
});
