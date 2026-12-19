import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  mergeCachedMessageList,
  mergeCachedThreadCollections,
} from '../localChatMerge.ts';
import { mergeClubExtras, isGroupAutoArchived } from '../campusGroups.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

test('localChatStore: mergeCachedMessageList preserves chronological order, dedupes, and keeps local failed msgs', () => {
  const cached = [
    { id: 'm1', createdAtIso: '2026-12-15T01:00:00.000Z', text: 'first' },
    { id: 'm2', createdAtIso: '2026-12-15T01:05:00.000Z', text: 'second', deliveryStatus: 'sending' },
    { id: 'm_failed', createdAtIso: '2026-12-15T01:10:00.000Z', text: 'retry me', deliveryStatus: 'failed' },
  ];
  const incoming = [
    { id: 'm2', createdAtIso: '2026-12-15T01:05:00.000Z', text: 'second', deliveryStatus: 'sent' },
    { id: 'm3', createdAtIso: '2026-12-15T01:08:00.000Z', text: 'third', deliveryStatus: 'sent' },
  ];
  const merged = mergeCachedMessageList(cached, incoming, 100);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['m1', 'm2', 'm3', 'm_failed']
  );
  assert.equal(merged.find((m) => m.id === 'm2')?.deliveryStatus, 'sent');
});

test('localChatStore: mergeCachedMessageList deduplicates keyless legacy/seeded DM messages', () => {
  const seeded = [
    { from: 'them', text: 'いま終わった！一緒にお昼食べる？', time: '12:15' },
    { from: 'me', text: 'うん、キャンパス内で合流しよ〜', time: '12:16' },
  ];
  const pass1 = mergeCachedMessageList(seeded, seeded, 100);
  const pass2 = mergeCachedMessageList(pass1, seeded, 100);
  assert.equal(pass2.length, 2, 'Keyless messages must never duplicate across repeated hydrations');
});

test('localChatStore: mergeCachedThreadCollections keeps deep cached history when incoming has fewer msgs', () => {
  const cached = [
    {
      id: 't1',
      messages: [
        { id: 'a1', from: 'them', text: 'old 1', time: '09:00', createdAtIso: '2026-12-15T00:00:00.000Z' },
        { id: 'a2', from: 'me', text: 'old 2', time: '09:01', createdAtIso: '2026-12-15T00:01:00.000Z' },
      ],
    },
  ];
  const incoming = [
    {
      id: 't1',
      messages: [
        { id: 'a3', from: 'them', text: 'new 3', time: '09:05', createdAtIso: '2026-12-15T00:05:00.000Z' },
      ],
    },
  ];
  const merged = mergeCachedThreadCollections(cached, incoming);
  assert.equal(merged.length, 1);
  assert.deepEqual(
    merged[0].messages.map((m) => m.id),
    ['a1', 'a2', 'a3']
  );
});

test('group archive & delete: archivedOverride marks room archived and ClubManagerModal hides archive button when archived', () => {
  const baseRoom = {
    id: 'g1',
    universityName: '立命館大学',
    category: '勉強・試験',
    title: 'テスト勉強会',
    description: 'みんなで勉強するグループです',
    campusSpot: '中央図書館',
    scheduleLabel: '水曜3限',
    genderPolicy: 'mixed_3plus',
    minMembers: 3,
    maxMembers: 10,
    memberNames: ['ホスト', 'メンバーA', 'メンバーB'],
    hostName: 'ホスト',
    hostTrustTemp: 80,
    joined: true,
    isHost: true,
    autoArchiveHours: 0,
    archived: false,
    messages: [],
  };
  const merged = mergeClubExtras(baseRoom, { archivedOverride: true, recruitmentClosed: true });
  assert.equal(merged.archived, true);
  assert.equal(isGroupAutoArchived(merged), true);

  const modalSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'components', 'koma', 'ClubManagerModal.tsx'),
    'utf8'
  );
  assert.ok(modalSrc.includes('isGroupAutoArchived(room)'), 'ClubManagerModal must check isGroupAutoArchived(room)');
  assert.ok(modalSrc.includes('このグループを完全に削除する'), 'ClubManagerModal must expose permanent delete button');
  assert.ok(modalSrc.includes('onDeleteClub'), 'ClubManagerModal must wire onDeleteClub');

  const sqlSrc = fs.readFileSync(
    path.join(ROOT, 'supabase', 'migrations', '20261215010000_campus_group_delete_action.sql'),
    'utf8'
  );
  assert.ok(sqlSrc.includes("if p_action = 'delete' then"), 'SQL migration must support delete action');
  assert.ok(sqlSrc.includes('delete from public.campus_groups where id = p_group_id;'));
});

test('mini-board copy & KomaTomo drawer animation contracts', () => {
  const miniModalSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'components', 'MiniBoardModals.tsx'),
    'utf8'
  );
  assert.ok(!miniModalSrc.includes('掲示板の開設を申請できます'), 'Mini-board modal must not use application wording');
  assert.ok(!miniModalSrc.includes('申請済みのミニ板はありません'), 'Mini-board empty state must say 開設済み');

  const komaParent = fs.readFileSync(
    path.join(ROOT, 'src', 'components', 'KomaTomoChapter.tsx'),
    'utf8'
  );
  assert.match(komaParent, /<KomaTomoOverlays\b/);
  const komaSrc = komaParent + '\n' + ['KomaTomoOverlays.tsx', 'KomaTomoFilterOverlay.tsx'].map((file) => fs.readFileSync(
    path.join(ROOT, 'src', 'components', 'koma', file),
    'utf8'
  )).join('\n');
  assert.ok(komaSrc.includes('quickDrawerMounted') && komaSrc.includes('quickDrawerVisible'), 'KomaTomo drawer must keep mounted during close transition');
  assert.ok(komaSrc.includes('kn-koma-menu-backdrop'), 'KomaTomo drawer must animate backdrop smoothly');

  const cleanupSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'lib', 'sessionCleanup.ts'),
    'utf8'
  );
  assert.ok(cleanupSrc.includes('clearLocalChatStore'), 'Account exit cleanup must wipe local chat IndexedDB store');
});
