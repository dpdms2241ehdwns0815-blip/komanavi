import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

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

test('buildChatInviteCandidates includes KomaTomo, QR, DM, Circle, and remote campus members without dropping non-UUIDs', async () => {
  const { buildChatInviteCandidates } = await import('../dmInviteCandidates.ts');

  const uuidSouta = '11111111-1111-4111-8111-111111111111';
  const uuidSelf = '99999999-9999-4999-8999-999999999999';
  const uuidBlocked = '22222222-2222-4222-8222-222222222222';

  const result = buildChatInviteCandidates({
    userId: uuidSelf,
    myName: 'じぶん',
    blockedAuthors: [uuidBlocked],
    remoteCampusProfiles: [
      { id: uuidSelf, nickname: 'じぶん', faculty: '情報理工学部', grade: '2回生', doodle_no: 1 },
      { id: uuidSouta, nickname: 'そうた', faculty: '法学部', grade: '2回生', doodle_no: 2, custom_photo_key: 'https://cdn.example/souta.jpg' },
      { id: uuidBlocked, nickname: 'ブロック太郎', faculty: '経済学部', grade: '3回生', doodle_no: 3 },
    ],
    komaProfiles: [
      {
        id: 'kp_kanae',
        name: 'かなえ',
        sub: '文学部 · 1回生',
        doodleIdx: 4,
        specs: { grade: '1回生', major: '文学部', seatZone: '図書館', lunchStyle: '学食', replySpeed: '早め', purposeBadge: '勉強仲間' },
        konomiCards: [],
        qaAnswers: [],
        photos: [],
      },
    ],
    komaThreads: [
      { id: 'kth_souta', profileId: 'kp_souta', name: 'そうた', sub: '法学部', doodleIdx: 2, unread: false, time: '4分前', messages: [] },
      { id: 'kth_mio', profileId: 'kp_mio', name: 'みお', sub: '経営学部', doodleIdx: 5, unread: true, time: '21分前', messages: [] },
    ],
    dmThreads: [
      {
        id: 'dm_qr_1',
        category: '友だち',
        name: 'QRりく',
        sub: '立命館大学 · QRコード',
        doodleIdx: 1,
        unread: false,
        time: 'たった今',
        messages: [],
      },
      {
        id: 'dm_circle_1',
        category: 'サークル',
        name: 'バスケサークル',
        sub: '毎週水曜',
        doodleIdx: 3,
        unread: false,
        time: '1時間前',
        members: [
          { id: 'self', name: 'じぶん', sub: '管理者', doodleIdx: 1, role: 'manager' },
          { id: 'mem_yuzuki', name: 'ゆずき', sub: '産業社会学部', doodleIdx: 0, role: 'member' },
        ],
        messages: [],
      },
      {
        id: 'dm_official_uni',
        category: '公式・通知',
        name: '教務課',
        sub: '公式',
        doodleIdx: 0,
        unread: false,
        time: '昨日',
        messages: [],
      },
    ],
    friendNotes: [
      { id: 'qr_friend_2', threadId: 'dm_qr_ren', name: 'れん', doodleIdx: 2, text: '情報理工', remaining: 3600, unread: false },
      { id: 'official_note_1', threadId: 'dm_official_uni', name: '大学公式', doodleIdx: 0, text: '休講通知', remaining: 3600, unread: false },
    ],
  });

  const byName = new Map(result.map((c) => [c.name, c]));
  assert.equal(byName.has('じぶん'), false);
  assert.equal(byName.has('ブロック太郎'), false);
  assert.equal(byName.has('教務課'), false);
  assert.equal(byName.has('大学公式'), false);

  assert.equal(byName.get('そうた')?.id, uuidSouta);
  assert.equal(byName.get('そうた')?.avatarUrl, 'https://cdn.example/souta.jpg');
  assert.equal(byName.get('かなえ')?.id, 'kp_kanae');
  assert.equal(byName.get('みお')?.id, 'kp_mio');
  assert.equal(byName.get('QRりく')?.id, 'dm_qr_1');
  assert.equal(byName.get('ゆずき')?.id, 'mem_yuzuki');
  assert.equal(byName.get('れん')?.id, 'dm_qr_ren');
});

test('decodeRemoteCircleBadge ignores sentinel "none"/"null" strings and preserves valid badges', async () => {
  const { decodeRemoteCircleBadge, encodeRemoteCircleBadge } = await import('../chatMessageEnvelope.ts');
  assert.equal(decodeRemoteCircleBadge('none'), null);
  assert.equal(decodeRemoteCircleBadge(' null '), null);
  assert.equal(decodeRemoteCircleBadge(''), null);
  assert.deepEqual(decodeRemoteCircleBadge('official'), { label: '大学公認', tone: 'blue' });

  const encoded = encodeRemoteCircleBadge({ label: '新歓中', tone: 'green' });
  assert.equal(encoded, 'green|新歓中');
  assert.deepEqual(decodeRemoteCircleBadge(encoded), { label: '新歓中', tone: 'green' });
});

test('MessagesChapter, ChatInviteModal, and RichChatThreadView expose visible CircleBadgePicker creation and editing', () => {
  const msgSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MessagesChapter.tsx'), 'utf8') +
    fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesThreadModal.tsx'), 'utf8');
  const msgListSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesInboxList.tsx'), 'utf8');
  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const chatParentSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatAndKomaActions.ts'), 'utf8');
  const chatActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useChatActions.ts'), 'utf8');
  const inboxSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaInboxModal.tsx'), 'utf8');
  const inviteSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatInviteModal.tsx'), 'utf8');
  const threadSrc = fs.readFileSync(path.join(repoRoot, 'src/components/RichChatThreadViewContent.tsx'), 'utf8');
  const threadOverlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatThreadOverlays.tsx'), 'utf8');
  const threadDetailSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/ChatThreadDetailOverlay.tsx'), 'utf8');
  const svcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const dmSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/dmChatService.ts'), 'utf8');
  const clubMgrSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/ClubManagerModal.tsx'), 'utf8');

  assert.ok(msgSrc.includes('CircleBadgePicker'));
  assert.ok(msgSrc.includes('fetchSameUniversityPublicProfiles'));
  assert.ok(msgSrc.includes('buildChatInviteCandidates'));
  assert.ok(msgSrc.includes('circleBadge: draftThread.circleBadge'));
  assert.ok(msgSrc.includes('onUpdateCircleBadge'));
  assert.ok(msgSrc.includes("useState<CircleBadgeTone>('blue')"));
  assert.ok(pageSrc.includes('komaThreads: komaThreads,'));
  assert.ok(pageSrc.includes('onUpdateThreadCircleBadge'));
  assert.ok(chatParentSrc.includes('useChatActions(params)'));
  assert.ok(chatActionsSrc.includes('updateRemoteChatCircleBadge'));
  // Group chats without explicit circleBadge must NOT auto-attach the category "サークル" pill
  assert.equal(msgSrc.includes("th.category !== '友だち'"), false);
  // Circle badges in chat lists must never truncate with max-w-[45%] / truncate
  assert.equal(msgListSrc.includes('max-w-[45%]'), false);
  assert.ok(msgListSrc.includes('shrink-0 whitespace-nowrap'));
  assert.ok(inboxSrc.includes('room.circleBadge?.label'));
  // ChatInviteModal must show renderGroupExtra directly in step 2 instead of hiding behind badgeDrawerOpen
  assert.equal(inviteSrc.includes('badgeDrawerOpen'), false);
  assert.ok(inviteSrc.includes('{renderGroupExtra && ('));
  // Existing group chats can edit/clear circleBadge in RichChatThreadView drawer and persist to Supabase
  assert.ok(threadSrc.includes('<ChatThreadOverlays'));
  assert.ok(threadOverlaysSrc.includes('<ChatThreadDetailOverlay props={props} state={state} />'));
  assert.ok(threadDetailSrc.includes('CircleBadgePicker'));
  assert.ok(threadDetailSrc.includes('サークルバッジを設定'));
  assert.ok(threadDetailSrc.includes('onUpdateCircleBadge'));
  assert.ok(svcSrc.includes("export * from '@/lib/komanavi/dmChatService'"));
  assert.ok(dmSvcSrc.includes('export async function updateRemoteChatCircleBadge'));
  assert.ok(clubMgrSrc.includes("room.circleBadge?.tone ?? 'blue'"));
});
