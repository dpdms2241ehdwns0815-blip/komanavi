import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MINI_BOARD_NAME_MAX_LEN,
  MINI_BOARD_REASON_MAX_LEN,
  canPostInMiniBoard,
  canReadMiniBoardPosts,
  canRenameMiniBoard,
  canViewMiniBoardInSearch,
  encodeMiniBoardTicketDetail,
  generateMiniBoardSlug,
  normalizeMiniBoardSlug,
  parseMiniBoardTicketDetail,
  validateMiniBoardApplication,
} from '../miniBoardSystem.ts';

function makeValidDraft(overrides = {}) {
  return {
    visibility: 'public',
    memberOnly: false,
    privateMemberView: false,
    agreedGuideline: true,
    name: 'テストゼミ板',
    description: 'ゼミの相談・課題共有用ミニ板です。',
    slug: 'test-seminar-01',
    category: '学部・ゼミ',
    reason: '同ゼミ生同士で資料や発表日程を相談したいため。',
    ...overrides,
  };
}

test('1. Validates KomaNavi mini board application fields cleanly', () => {
  const okRes = validateMiniBoardApplication({
    draft: makeValidDraft(),
    existingBoards: [{ name: '何でも板' }],
    existingApplications: [],
  });
  assert.equal(okRes.ok, true);

  assert.equal(
    validateMiniBoardApplication({
      draft: makeValidDraft({ agreedGuideline: false }),
      existingBoards: [],
      existingApplications: [],
    }).ok,
    false
  );
  assert.equal(
    validateMiniBoardApplication({
      draft: makeValidDraft({ name: '' }),
      existingBoards: [],
      existingApplications: [],
    }).ok,
    false
  );
  assert.equal(
    validateMiniBoardApplication({
      draft: makeValidDraft({ name: 'あ'.repeat(MINI_BOARD_NAME_MAX_LEN + 1) }),
      existingBoards: [],
      existingApplications: [],
    }).ok,
    false
  );
  assert.equal(
    validateMiniBoardApplication({
      draft: makeValidDraft({ reason: '' }),
      existingBoards: [],
      existingApplications: [],
    }).ok,
    false
  );
  assert.equal(
    validateMiniBoardApplication({
      draft: makeValidDraft({ reason: 'あ'.repeat(MINI_BOARD_REASON_MAX_LEN + 1) }),
      existingBoards: [],
      existingApplications: [],
    }).ok,
    false
  );
  assert.equal(
    validateMiniBoardApplication({
      draft: makeValidDraft({ name: '何でも板' }),
      existingBoards: [{ name: '何でも板' }],
      existingApplications: [],
    }).ok,
    false
  );
  assert.equal(normalizeMiniBoardSlug('  Test__Slug!! '), 'test-slug');
  assert.ok(generateMiniBoardSlug('日本語タイトル').startsWith('mini-'));
});

test('2. Manager rename and private/memberOnly visibility guards work cleanly', () => {
  const meta = {
    name: 'ゼミ板',
    slug: 'semi-01',
    description: '',
    category: '学部・ゼミ',
    visibility: 'private',
    memberOnly: true,
    privateMemberView: true,
    managerId: 'mgr1',
    managerName: 'マネージャー',
    subManagerIds: [],
    memberIds: ['mem1'],
    pendingMemberRequests: [],
    createdAt: '2026-12-08T10:00:00.000Z',
  };

  assert.equal(canRenameMiniBoard(meta, 'mgr1').allowed, true);
  assert.equal(canRenameMiniBoard(meta, 'other').allowed, false);

  assert.equal(canViewMiniBoardInSearch(meta, 'stranger', false), false);
  assert.equal(canViewMiniBoardInSearch(meta, 'mem1', false), true);
  assert.equal(canReadMiniBoardPosts(meta, 'stranger', false), false);
  assert.equal(canReadMiniBoardPosts(meta, 'mem1', false), true);
  assert.equal(canPostInMiniBoard(meta, 'stranger', false), false);
  assert.equal(canPostInMiniBoard(meta, 'mem1', false), true);
});

test('3. Admin support_ticket serialization round-trips MiniBoardApplicationRecord safely', () => {
  const rec = {
    id: 'mb_1',
    universityName: '早稲田大学',
    applicantId: 'u9',
    applicantName: '学生A',
    visibility: 'private',
    memberOnly: true,
    privateMemberView: true,
    name: '非公開ゼミ',
    description: '内輪用',
    slug: 'priv-semi',
    category: '学部・ゼミ',
    reason: '承認制テスト',
    status: 'pending',
    createdAt: '2026-12-08T10:00:00.000Z',
  };
  const encoded = encodeMiniBoardTicketDetail(rec);
  const parsed = parseMiniBoardTicketDetail(encoded);
  assert.deepEqual(parsed, rec);
  assert.equal(parseMiniBoardTicketDetail('regular bug ticket'), null);
});
