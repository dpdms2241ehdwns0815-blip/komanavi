import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const {
  KAKAO_FLEA_ACTIVE_WINDOW_MS,
  KAKAO_UNREAD_CATCHUP_WINDOW_MS,
  REINSTALL_HISTORY_CLEARED_TEXT,
  applyKakaoReinstallDmPolicy,
  applyKakaoReinstallKomaPolicy,
  clearChatDeviceAnchor,
  getChatDeviceAnchorStorageKey,
  getOrInitChatDeviceAnchorMs,
} = await import('../chatReinstallPolicy.ts');

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    _map: map,
  };
}

test('Device anchor distinguishes fresh reinstall (anchor = now) from existing app update (anchor = 0)', () => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const nowMs = Date.parse('2026-12-16T12:00:00.000Z');

  // 1) Fresh install / uninstall -> reinstall: empty storage sets anchor = nowMs
  const freshStorage = createMemoryStorage();
  const anchorFresh = getOrInitChatDeviceAnchorMs(uid, { storage: freshStorage, nowMs });
  assert.equal(anchorFresh, nowMs);
  // Subsequent app restarts keep the exact same anchorMs
  assert.equal(
    getOrInitChatDeviceAnchorMs(uid, { storage: freshStorage, nowMs: nowMs + 60_000 }),
    nowMs
  );

  // 2) Logout / account exit clears the anchor so next login starts fresh
  clearChatDeviceAnchor(uid, freshStorage);
  assert.equal(freshStorage.getItem(getChatDeviceAnchorStorageKey(uid)), null);

  // 3) Existing app install updating to new version (already has hot chat cache): anchor = 0 (preserve everything)
  const upgradeStorage = createMemoryStorage({
    [`komanavi_chat_hot_v1_dm_${uid}`]: '[]',
  });
  const anchorUpgrade = getOrInitChatDeviceAnchorMs(uid, { storage: upgradeStorage, nowMs });
  assert.equal(anchorUpgrade, 0);

  // 4) Existing older install (>5m first_install_at): anchor = 0
  const oldInstallStorage = createMemoryStorage({
    komanavi_first_install_at: new Date(nowMs - 10 * 60 * 1000).toISOString(),
  });
  assert.equal(getOrInitChatDeviceAnchorMs(uid, { storage: oldInstallStorage, nowMs }), 0);
});

test('KakaoTalk reinstall DM policy: keeps groups (cleared history), hides old read/withdrawn 1:1 DMs, keeps <=3d unread & <=7d Flea', () => {
  const anchorMs = Date.parse('2026-12-16T12:00:00.000Z');
  const iso = (deltaMs) => new Date(anchorMs + deltaMs).toISOString();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;

  const threads = [
    // Official university notice channel -> always kept
    {
      id: 'official_1',
      category: '公式・通知',
      name: '立命館大学 学事お知らせ',
      unread: false,
      messages: [{ id: 'o1', from: 'them', text: '休講案内', time: '10:00', createdAtIso: iso(-5 * day) }],
    },
    // Group chat with only old read messages -> room KEPT with cleared history system divider
    {
      id: 'group_read',
      category: 'サークル',
      name: 'テニスサークル',
      unread: false,
      messages: [
        { id: 'g1', from: 'them', text: '先週おつかれ！', time: '10:00', createdAtIso: iso(-4 * day) },
        { id: 'g2', from: 'me', text: 'おつかれ！', time: '10:05', createdAtIso: iso(-4 * day + 5 * 60_000) },
      ],
    },
    // Group chat with 1 old read + 1 unread from 1 day ago -> room KEPT with ONLY unread msg
    {
      id: 'group_unread',
      category: 'サークル',
      name: 'ゼミ連絡',
      unread: true,
      messages: [
        { id: 'gu1', from: 'them', text: '古い連絡', time: '09:00', createdAtIso: iso(-5 * day) },
        { id: 'gu2', from: 'them', text: '明日3限よろしく', time: '18:00', createdAtIso: iso(-1 * day) },
      ],
    },
    // 1:1 DM with only old read messages -> HIDDEN on reinstall
    {
      id: 'dm_old_read',
      category: '友だち',
      name: 'さくら',
      unread: false,
      messages: [
        { id: 'd1', from: 'them', text: 'ありがとう！', time: '12:00', createdAtIso: iso(-2 * day) },
      ],
    },
    // 1:1 DM with unread message from 5 days ago (>3d catch-up window) -> HIDDEN
    {
      id: 'dm_stale_unread',
      category: '友だち',
      name: 'けんた',
      unread: true,
      messages: [
        { id: 'd2', from: 'them', text: '5日前の未読', time: '12:00', createdAtIso: iso(-5 * day) },
      ],
    },
    // 1:1 DM with unread message from 6 hours ago (<=3d) -> KEPT with only unread msg
    {
      id: 'dm_recent_unread',
      category: '友だち',
      name: 'はると',
      unread: true,
      messages: [
        { id: 'd3_old', from: 'me', text: '昨日ありがとう', time: '20:00', createdAtIso: iso(-2 * day) },
        { id: 'd3_new', from: 'them', text: '今どこにいる？', time: '06:00', createdAtIso: iso(-6 * hour) },
      ],
    },
    // 1:1 DM with withdrawn peer -> DROPPED on reinstall
    {
      id: 'dm_withdrawn',
      category: '友だち',
      name: '退会済みユーザー',
      peerWithdrawn: true,
      unread: true,
      messages: [
        { id: 'dw1', from: 'them', text: '退会前のメッセージ', time: '10:00', createdAtIso: iso(-2 * hour) },
      ],
    },
    // Active anonymous Flea DM from 2 days ago (<=7d) -> KEPT so active trade isn't lost
    {
      id: 'dm_flea_active',
      category: '友だち',
      name: 'フリマ: 統計学教科書',
      unread: false,
      messages: [
        { id: 'df1', from: 'me', text: '正門前で13時どうですか？', time: '13:00', createdAtIso: iso(-2 * day) },
      ],
    },
    // Expired anonymous Flea DM from 10 days ago (>7d) -> HIDDEN
    {
      id: 'dm_flea_old',
      category: '友だち',
      name: 'フリマ: 古い出品',
      unread: false,
      messages: [
        { id: 'df2', from: 'me', text: 'ありがとうございました', time: '13:00', createdAtIso: iso(-10 * day) },
      ],
    },
  ];

  const metaByRoomId = new Map([
    ['group_read', { createdAtIso: iso(-10 * day), myLastReadAtMs: anchorMs - 3 * day }],
    ['group_unread', { createdAtIso: iso(-10 * day), myLastReadAtMs: anchorMs - 2 * day }],
    ['dm_old_read', { createdAtIso: iso(-10 * day), myLastReadAtMs: anchorMs - 1 * day }],
    ['dm_stale_unread', { createdAtIso: iso(-10 * day), myLastReadAtMs: 0 }],
    ['dm_recent_unread', { createdAtIso: iso(-10 * day), myLastReadAtMs: anchorMs - 1 * day }],
    ['dm_withdrawn', { createdAtIso: iso(-10 * day), myLastReadAtMs: 0 }],
    ['dm_flea_active', { createdAtIso: iso(-3 * day), myLastReadAtMs: anchorMs - 1 * day, isAnonFleaRoom: true }],
    ['dm_flea_old', { createdAtIso: iso(-12 * day), myLastReadAtMs: anchorMs - 9 * day, isAnonFleaRoom: true }],
  ]);

  const result = applyKakaoReinstallDmPolicy({ threads, metaByRoomId, anchorMs });
  assert.deepEqual(
    result.map((t) => t.id),
    ['official_1', 'group_read', 'group_unread', 'dm_recent_unread', 'dm_flea_active']
  );

  // Group chat with cleared history shows the 1-line reinstall notice and unread=false
  const groupRead = result.find((t) => t.id === 'group_read');
  assert.equal(groupRead.unread, false);
  assert.equal(groupRead.messages.length, 1);
  assert.equal(groupRead.messages[0].from, 'system');
  assert.equal(groupRead.messages[0].text, REINSTALL_HISTORY_CLEARED_TEXT);

  // Group chat with unread msg keeps only the unread msg
  const groupUnread = result.find((t) => t.id === 'group_unread');
  assert.equal(groupUnread.unread, true);
  assert.deepEqual(groupUnread.messages.map((m) => m.id), ['gu2']);

  // 1:1 DM with recent unread keeps ONLY the unread message (not old read messages)
  const dmUnread = result.find((t) => t.id === 'dm_recent_unread');
  assert.equal(dmUnread.unread, true);
  assert.deepEqual(dmUnread.messages.map((m) => m.id), ['d3_new']);

  // Once a hidden 1:1 DM receives a new message AFTER reinstall, it reappears automatically
  const resurfaced = applyKakaoReinstallDmPolicy({
    threads: [
      {
        ...threads[3],
        messages: [
          ...threads[3].messages,
          { id: 'd1_after', from: 'them', text: '久しぶり！', time: '12:05', createdAtIso: iso(5 * 60_000) },
        ],
      },
    ],
    metaByRoomId,
    anchorMs,
  });
  assert.equal(resurfaced.length, 1);
  assert.deepEqual(resurfaced[0].messages.map((m) => m.id), ['d1_after']);

  assert.equal(KAKAO_UNREAD_CATCHUP_WINDOW_MS, 3 * day);
  assert.equal(KAKAO_FLEA_ACTIVE_WINDOW_MS, 7 * day);
});

test('KakaoTalk reinstall KomaTomo policy drops withdrawn/old threads and keeps recent unread or post-reinstall threads', () => {
  const anchorMs = Date.parse('2026-12-16T12:00:00.000Z');
  const iso = (deltaMs) => new Date(anchorMs + deltaMs).toISOString();
  const day = 24 * 60 * 60 * 1000;

  const kept = applyKakaoReinstallKomaPolicy({
    anchorMs,
    threads: [
      {
        id: 'kt_withdrawn',
        peerWithdrawn: true,
        unread: true,
        messages: [{ id: 'm1', from: 'them', text: 'hi', time: '10:00', createdAtIso: iso(-60_000) }],
      },
      {
        id: 'kt_old',
        unread: false,
        messages: [{ id: 'm2', from: 'me', text: 'bye', time: '10:00', createdAtIso: iso(-1 * day) }],
      },
      {
        id: 'kt_unread',
        unread: true,
        messages: [{ id: 'm3', from: 'them', text: 'まだ空いてる？', time: '11:00', createdAtIso: iso(-60 * 60_000) }],
      },
    ],
  });
  assert.deepEqual(kept.map((t) => t.id), ['kt_unread']);
});

test('Service wiring: komanaviService, liveSocialService, and sessionCleanup integrate chatReinstallPolicy', () => {
  const root = process.cwd();
  const komanaviSvc = fs.readFileSync(path.join(root, 'src/lib/komanaviService.ts'), 'utf8');
  const workspaceSvc = fs.readFileSync(path.join(root, 'src/lib/komanavi/workspaceAndRealtimeService.ts'), 'utf8');
  const liveSocialSvc = fs.readFileSync(path.join(root, 'src/lib/liveSocialService.ts'), 'utf8');
  const cleanupSrc = fs.readFileSync(path.join(root, 'src/lib/sessionCleanup.ts'), 'utf8');

  assert.match(komanaviSvc, /export \* from '@\/lib\/komanavi\/workspaceAndRealtimeService'/);
  assert.match(workspaceSvc, /applyKakaoReinstallDmPolicy/);
  assert.match(workspaceSvc, /getOrInitChatDeviceAnchorMs/);
  assert.match(liveSocialSvc, /applyKakaoReinstallKomaPolicy/);
  assert.match(cleanupSrc, /clearChatDeviceAnchor/);
});
