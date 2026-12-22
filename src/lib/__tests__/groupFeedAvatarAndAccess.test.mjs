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
    let base = null;
    if (specifier.startsWith('@/')) {
      base = path.join(repoRoot, 'src', specifier.slice(2));
    } else if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file:')
    ) {
      base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (base) {
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const readRepoFile = (relPath) => fs.readFileSync(path.join(repoRoot, relPath), 'utf8');

test('mergeClubExtras prevents leaked joinedOverride from granting membership on authoritative server groups', async () => {
  const { mergeClubExtras } = await import('../campusGroups.ts');

  const serverRoomNotJoined = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    universityName: '立命館大学',
    category: '勉強・試験',
    title: '期末対策グループ',
    description: '図書館で勉強するグループです。',
    campusSpot: '衣笠図書館',
    scheduleLabel: '水曜3限',
    genderPolicy: 'mixed_3plus',
    minMembers: 3,
    maxMembers: 6,
    memberNames: ['はるか（法3）', 'けんた（経済2）'],
    hasAuthoritativeMembership: true,
    hostName: 'はるか',
    hostUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    hostTrustTemp: 82,
    joined: false,
    autoArchiveHours: 0,
    messages: [],
    createdAt: '2026-12-17T00:00:00Z',
    members: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'はるか',
        doodleIdx: 4,
        avatarUrl: 'https://cdn.example/haruka.webp',
        campusMeta: '法学部 3回生',
        role: 'manager',
        joinedAt: '2026-12-17',
      },
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        name: 'けんた',
        doodleIdx: 9,
        avatarUrl: 'https://cdn.example/kenta.webp',
        campusMeta: '経済学部 2回生',
        role: 'member',
        joinedAt: '2026-12-17',
      },
    ],
  };

  const mergedNotJoined = mergeClubExtras(serverRoomNotJoined, {
    joinedOverride: true,
    members: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'はるか',
        campusMeta: '法学部 3回生',
        intro: 'よろしくお願いします',
        role: 'manager',
        joinedAt: '2026-12-17',
      },
    ],
  });

  assert.equal(mergedNotJoined.joined, false);
  assert.equal(mergedNotJoined.members?.length, 2);
  assert.equal(mergedNotJoined.members?.[0]?.avatarUrl, 'https://cdn.example/haruka.webp');
  assert.equal(mergedNotJoined.members?.[0]?.intro, 'よろしくお願いします');
  assert.equal(mergedNotJoined.members?.[1]?.avatarUrl, 'https://cdn.example/kenta.webp');
  assert.equal(mergedNotJoined.members?.[1]?.doodleIdx, 9);

  const serverRoomJoined = { ...serverRoomNotJoined, joined: true };
  const mergedOptimisticLeave = mergeClubExtras(serverRoomJoined, { joinedOverride: false });
  assert.equal(mergedOptimisticLeave.joined, false);
});

test('resolveKomaMemberAvatar resolves peer photos and avoids self collision on duplicate nicknames', async () => {
  const { resolveKomaMemberAvatar } = await import('../komaAvatarResolver.ts');

  const peers = [
    { id: 'peer-1', name: 'みお', doodleIdx: 12, avatarUrl: 'https://cdn.example/mio.webp' },
    { id: 'peer-2', name: 'たろう', doodleIdx: 7, avatarUrl: 'https://cdn.example/taro-peer.webp' },
  ];

  const mioByPeer = resolveKomaMemberAvatar('みお（文2）', 'たろう', 2, 'https://cdn.example/my.webp', peers);
  assert.equal(mioByPeer.baseName, 'みお');
  assert.equal(mioByPeer.doodleIdx, 12);
  assert.equal(mioByPeer.photoUrl, 'https://cdn.example/mio.webp');

  const dupNickPeer = resolveKomaMemberAvatar(
    'たろう',
    'たろう',
    2,
    'https://cdn.example/my.webp',
    peers,
    { id: 'peer-2', doodleIdx: 7, avatarUrl: 'https://cdn.example/taro-peer.webp' }
  );
  assert.equal(dupNickPeer.doodleIdx, 7);
  assert.equal(dupNickPeer.photoUrl, 'https://cdn.example/taro-peer.webp');

  const selfAv = resolveKomaMemberAvatar('たろう', 'たろう', 2, 'https://cdn.example/my.webp', peers);
  assert.equal(selfAv.doodleIdx, 2);
  assert.equal(selfAv.photoUrl, 'https://cdn.example/my.webp');
});

test('mapRemoteFeedPost preserves post and comment avatars and bio', async () => {
  const { mapRemoteFeedPost } = await import('../campusFeedService.ts');

  const post = mapRemoteFeedPost(
    {
      id: 'feed-1',
      university_id: 'ritsumei',
      author_id: 'author-uuid-1',
      author_name: 'あおい',
      author_faculty: '国際関係学部',
      author_year: '3回生',
      author_doodle_no: 6,
      author_avatar_url: 'https://cdn.example/aoi.webp',
      author_bio: '留学とカフェ巡りが好きです',
      category: '日常・スナップ',
      caption: '今日のキャンパス夕焼け',
      created_at: '2026-12-17T08:00:00Z',
      comments: [
        {
          id: 'c-1',
          author_id: 'commenter-uuid-1',
          author_name: 'りく',
          author_meta: '理工 2回生',
          author_doodle_no: 11,
          author_avatar_url: 'https://cdn.example/riku.webp',
          text: 'きれいですね！',
          created_at: '2026-12-17T08:05:00Z',
        },
      ],
    },
    '立命館大学'
  );

  assert.equal(post.authorAvatarUrl, 'https://cdn.example/aoi.webp');
  assert.equal(post.authorDoodleIdx, 5);
  assert.equal(post.authorBio, '留学とカフェ巡りが好きです');
  assert.equal(post.comments.length, 1);
  assert.equal(post.comments[0]?.authorId, 'commenter-uuid-1');
  assert.equal(post.comments[0]?.authorDoodleIdx, 10);
  assert.equal(post.comments[0]?.authorAvatarUrl, 'https://cdn.example/riku.webp');
});

test('Group UI and Supabase migration enforce chat membership and peer avatars consistently', () => {
  const groupsUi = readRepoFile('src/components/koma/CampusGroupsAndOpenChat.tsx') + '\n' + readRepoFile('src/components/koma/CampusGroupChatRoomView.tsx') + '\n' + readRepoFile('src/components/koma/campusGroupCreationHandlers.ts');
  assert.match(groupsUi, /if \(!selectedRoom \|\| !selectedRoom\.joined\) return null;/);
  assert.match(groupsUi, /\{activeRoom && activeRoom\.joined && \(/);
  assert.doesNotMatch(groupsUi, /msg\.isMe \? myAvatarUrl : null,\r?\n\s*\)/);
  assert.match(groupsUi, /openRoomChat = \(room: CampusGroupRoom\)/);
  assert.match(groupsUi, /coverImageUrl: newCoverImageUrl === GROUP_DEFAULT_COVER \? null : newCoverImageUrl/);

  const detailUi = readRepoFile('src/components/koma/ClubDetailView.tsx');
  assert.match(detailUi, /customPhotoUrl=\{hostAv\.photoUrl\}/);
  assert.doesNotMatch(detailUi, /customPhotoUrl=\{null\}/);

  const tileUi = readRepoFile('src/components/koma/GroupAvatarTile.tsx');
  assert.match(tileUi, /resolveCampusMemberAvatar\(m, myName, myDoodleIdx, myAvatarUrl, members\)/);

  const feedUi = readRepoFile('src/components/koma/CampusInstagramFeed.tsx') + '\n' + readRepoFile('src/components/koma/CampusInstagramFeedOverlays.tsx') + '\n' + readRepoFile('src/components/koma/useCampusFeedProfile.ts');
  assert.match(feedUi, /const clearCommentDraft = \(\) => \{\s*setCommentDraft\(''\);\s*setReplyTargetComment\(null\);/);
  assert.match(feedUi, /const closeComments = \(\) => \{\s*setCommentSheetPostId\(null\);\s*clearCommentDraft\(\);/);
  assert.match(feedUi, /setCommentDraft\(previous\?\.draft \?\? ''\);\s*setReplyTargetComment\(previous\?\.reply \?\? null\);/);
  assert.match(feedUi, /bio: authorBio\?\.trim\(\) \|\| matched\?\.specs\.bio \|\| ''/);

  const komaChapter = readRepoFile('src/components/KomaTomoChapter.tsx') + '\n' + readRepoFile('src/components/koma/KomaTomoCommunityView.tsx');
  assert.match(komaChapter, /onOpenLinkedGroup=\{\(gid, sourcePostId\) => \{[\s\S]*?returnToFeedAfterGroupRef\.current = true;\s*setOpenLinkedGroupMode\('detail'\);\s*setOpenLinkedGroupId\(gid\);/);

  const migration = readRepoFile('supabase/migrations/20261217030000_fix_groups_feed_avatars_and_membership.sql');
  assert.match(migration, /campus_group_messages_select_member_only/);
  assert.match(migration, /GROUP_APPROVAL_REQUIRED/);
  assert.match(migration, /p_action = 'approve_request'/);
  assert.match(migration, /p_action = 'kick_member'/);
  assert.match(migration, /'member_profiles', coalesce\(members\.profiles/);
});

test('mapRemoteFeedPost preserves likes, bookmarks, and nested reply metadata', async () => {
  const { mapRemoteFeedPost } = await import('../campusFeedService.ts');

  const post = mapRemoteFeedPost(
    {
      id: 'feed-2',
      university_id: 'ritsumei',
      author_id: 'author-uuid-2',
      author_name: 'ゆうき',
      category: '交流',
      caption: '昼休み一緒に食べませんか？',
      like_count: 7,
      liked_by_me: true,
      bookmarked_by_me: true,
      created_at: '2026-12-17T09:00:00Z',
      comments: [
        {
          id: 'c-root',
          author_id: 'u-1',
          author_name: 'みさ',
          text: '行けます！',
          created_at: '2026-12-17T09:01:00Z',
        },
        {
          id: 'c-child',
          author_id: 'u-2',
          author_name: 'はる',
          parent_comment_id: 'c-root',
          reply_to_author_name: 'みさ',
          text: '私も参加したいです',
          created_at: '2026-12-17T09:02:00Z',
        },
      ],
    },
    '立命館大学'
  );

  assert.equal(post.likeCount, 7);
  assert.equal(post.likedByMe, true);
  assert.equal(post.bookmarked, true);
  assert.equal(post.comments[1]?.parentCommentId, 'c-root');
  assert.equal(post.comments[1]?.replyToAuthorName, 'みさ');
});

test('Messages, Groups, and Feed sync reactions, unreads, likes, bookmarks, replies, and post edits', () => {
  const richChat = readRepoFile('src/components/RichChatThreadViewContent.tsx');
  assert.match(richChat, /serverReactionCounts/);
  assert.match(richChat, /table:\s*'message_reactions'/);

  const inbox = readRepoFile('src/components/koma/KomaInboxModal.tsx');
  assert.match(inbox, /members=\{room\.members\}/);
  assert.match(inbox, /myAvatarUrl=\{myAvatarUrl\}/);
  assert.match(inbox, /groupUnreadIds/);

  const groupsUi =
    readRepoFile('src/components/koma/CampusGroupsAndOpenChat.tsx') +
    '\n' +
    readRepoFile('src/components/koma/useCampusGroupOpenChatViewState.ts');
  assert.match(groupsUi, /\.from\('message_reactions'\)/);
  assert.match(groupsUi, /pinnedMessageId/);
  assert.match(groupsUi, /onOpenMemberProfile/);
  assert.doesNotMatch(groupsUi, /kick_member'[\s\S]{0,200}\.catch\(\(\) => \{\}\)/);

  const groupService = readRepoFile('src/lib/campusGroupService.ts');
  assert.match(groupService, /GROUP_GENDER_MISMATCH/);
  assert.match(groupService, /GROUP_APPROVAL_REQUIRED/);
  assert.match(groupService, /GROUP_CANNOT_KICK_HOST/);
  assert.match(groupService, /eventType:\s*'group_join'/);

  const feedUi = readRepoFile('src/components/koma/CampusInstagramFeed.tsx') + '\n' + readRepoFile('src/components/koma/CampusInstagramFeedOverlays.tsx') + '\n' + readRepoFile('src/components/koma/CampusFeedPostHandlers.ts');
  assert.match(feedUi, /toggleLiveCampusFeedLike/);
  assert.match(feedUi, /toggleLiveCampusFeedBookmark/);
  assert.match(feedUi, /updateLiveCampusFeedPost/);
  assert.match(feedUi, /uploadCampusFeedImage/);
  assert.match(feedUi, /addLiveCampusFeedComment\(postId, text, activeReply\?\.parentId\)/);
  assert.match(feedUi, /table:\s*'campus_feed_comments'\s*\},\s*scheduleRefresh/);
  assert.match(feedUi, /table:\s*'campus_feed_likes'\s*\},\s*scheduleRefresh/);
  assert.match(feedUi, /onOpenAuthorProfile=\{openCommenterProfile\}/);
  assert.doesNotMatch(feedUi, /HeartSvg|♥/);

  const migration04 = readRepoFile('supabase/migrations/20261217040000_sync_reactions_replies_likes_bookmarks_and_realtime.sql');
  assert.match(migration04, /message_reactions_member_select/);
  assert.match(migration04, /add_campus_feed_comment_v2/);
  assert.match(migration04, /toggle_campus_feed_like/);
  assert.match(migration04, /toggle_campus_feed_bookmark/);
  assert.match(migration04, /update_campus_feed_post/);
  assert.match(migration04, /alter publication supabase_realtime add table public\.campus_feed_likes/);

  const migration07 = readRepoFile('supabase/migrations/20261217070000_delete_baseball_group_and_filter_deleted.sql');
  assert.match(migration07, /coalesce\(\(g\.extras->>'deletedOverride'\)::boolean, false\) = false/);
});
