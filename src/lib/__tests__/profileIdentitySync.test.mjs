import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const liveSocial = read('../social/socialInteractionService.ts');
const shared = read('../../components/koma/komaShared.tsx');
const messages = read('../../components/MessagesChapter.tsx') + read('../../components/chat/MessagesThreadModal.tsx');
const chatThread = read('../../components/RichChatThreadViewContent.tsx');
const campusFeed = read('../../components/koma/CampusInstagramFeed.tsx') + read('../../components/koma/CampusInstagramPostItem.tsx') + read('../../components/koma/InstagramFeedItem.tsx') + read('../../components/koma/CampusInstagramFeedOverlays.tsx') + read('../../components/koma/InstagramPostDetailOverlay.tsx');
const identityService = read('../komanaviService.ts');
const workspaceAndRealtimeService = read('../komanavi/workspaceService.ts');
const authProfileService = read('../komanavi/authProfileService.ts');
const inbox = read('../../components/koma/KomaInboxModal.tsx');

test('KomaTomo profiles render current account identity from the public profile RPC', () => {
  assert.match(liveSocial, /publicProfileById\.get\(kp\.user_id\)/);
  assert.match(liveSocial, /mapKomaDiscoveryProfile\(\{ \.\.\.kp, nickname: accountProfile\?\.nickname \|\| kp\.nickname/);
  const profileMapper = read('../komaProfileMapper.ts');
  assert.match(profileMapper, /name: row\.nickname\?\.trim\(\)/);
  assert.match(profileMapper, /avatarUrl: row\.custom_photo_key/);
  assert.match(liveSocial, /accountProfile\?\.doodle_no/);
  assert.match(shared, /if \(profile\.avatarUrl\)/);
  assert.match(shared, /return profile\.photos\.find/);
  assert.ok(identityService.includes("export * from '@/lib/komanavi/workspaceAndRealtimeService'"));
  assert.ok(workspaceAndRealtimeService.includes('const komaPublicProfileById = new Map(komaPublicProfiles.map'));
  assert.match(workspaceAndRealtimeService, /mapKomaDiscoveryProfile\(\{ \.\.\.kp, nickname: accountProfile\?\.nickname/);
});

test('DM participant self row refreshes nickname, doodle, and photo by authenticated user ID', () => {
  assert.match(messages, /member\.id === props\.userId/);
  assert.match(messages, /name: myNick/);
  assert.match(messages, /avatarUrl: props\.myCustomPhotoUrl \?\? null/);
  assert.match(chatThread, /member\.id === props\.userId/);
  assert.match(chatThread, /name: selfName/);
  assert.match(chatThread, /avatarUrl: props\.myAvatarUrl \?\? null/);
});

test('campus social avatars prefer the latest profile photo over post snapshots', () => {
  assert.match(campusFeed, /matchedAuthorProfile\?\.avatarUrl/);
  assert.match(campusFeed, /matchedCommentProfile\?\.avatarUrl/);
  assert.match(campusFeed, /matchedDetailProf\?\.avatarUrl/);
});

test('profile edits persist through the authenticated identity RPC', () => {
  assert.match(identityService, /export \* from/);
  assert.match(authProfileService, /rpc\('update_my_identity_profile'/);
});

test('pinning a KomaTomo thread changes its pin marker only, not the row background', () => {
  assert.doesNotMatch(inbox, /isPinned\s*\?\s*['"`]bg-/);
});

test('KomaTomo representative photo stays separate from account/MyPage avatar while nickname still syncs', async () => {
  const { resolveIdentityFromRepresentativePhoto } = await import('../komaProfileMapper.ts');

  assert.deepEqual(
    resolveIdentityFromRepresentativePhoto(
      [
        { customUrl: 'https://cdn.example/rep-new.webp' },
        { customUrl: 'https://cdn.example/older.webp' },
      ],
      4
    ),
    {
      avatarType: 'photo',
      customPhotoUrl: 'https://cdn.example/rep-new.webp',
      doodleIdx: 4,
    }
  );

  assert.deepEqual(
    resolveIdentityFromRepresentativePhoto(
      [{ customUrl: '/assets/doodles/doodle_07.png' }],
      2
    ),
    {
      avatarType: 'doodle',
      customPhotoUrl: null,
      doodleIdx: 6,
    }
  );

  assert.equal(resolveIdentityFromRepresentativePhoto([{}], 3), null);

  const komaActions = read('../../hooks/useKomaTomoActions.ts');
  const komaCommunityView = read('../../components/koma/KomaTomoCommunityView.tsx');
  const komaOverlays = read('../../components/koma/KomaTomoOverlays.tsx');
  assert.doesNotMatch(komaActions, /curSetCustomPhotoUrl\(/);
  assert.doesNotMatch(komaActions, /curSetDoodleIdx\(/);
  assert.match(komaActions, /nicknameChanged\s*\?\s*saveRemoteIdentityProfile\(\{[\s\S]*?customPhotoUrl:\s*cur\.customPhotoUrl/);
  assert.doesNotMatch(komaCommunityView, /props\.customPhotoUrl \?\? props\.myPhotos/);
  assert.doesNotMatch(komaOverlays, /props\.customPhotoUrl \?\? props\.myPhotos/);
  assert.match(komaCommunityView, /myBio=\{props\.mySpecs\.bio\}/);
});
