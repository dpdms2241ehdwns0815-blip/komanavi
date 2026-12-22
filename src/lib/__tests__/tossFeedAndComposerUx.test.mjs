import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(repoRoot, relPath), 'utf8');

test('Feed timeline implements Toss-inspired sort/profile utility row, pencil FAB, share action, no free-period clutter, and clean hygiene', () => {
  const viewSrc = readRepoFile('src/components/koma/CampusInstagramFeedView.tsx');
  const itemSrc = readRepoFile('src/components/koma/InstagramFeedItem.tsx');
  const navSrc = readRepoFile('src/components/koma/useKomaTomoCommunityNavigation.tsx');
  const cssSrc = readRepoFile('src/styles/komaFeedTimeline.css');

  assert.ok(viewSrc.includes('koma-feed-utility-row'));
  assert.ok(viewSrc.includes("feedSort === 'popular' ? '人気順' : '新着順'"));
  assert.ok(viewSrc.includes('マイプロフィール'));
  assert.ok(navSrc.includes('name="edit"') && navSrc.includes('投稿を作成'));
  assert.equal(itemSrc.includes('freePeriodLabel'), false, 'Free period badge clutter must be removed from feed cards');
  assert.ok(itemSrc.includes('aria-label="シェア"') && itemSrc.includes('onSharePost'));
  assert.ok(cssSrc.includes('.koma-feed-photos[data-count="2"] .koma-feed-photo'));
  assert.ok(cssSrc.includes('.koma-post-divider'));
  assert.ok(cssSrc.includes('.koma-post-emoji-bar'));

  for (const [name, src] of [
    ['CampusInstagramFeedView.tsx', viewSrc],
    ['InstagramFeedItem.tsx', itemSrc],
  ]) {
    assert.equal(src.includes('backdrop-' + 'blur'), false, `${name} must not use backdrop-blur`);
    assert.equal(/var\(--kn-[^)]+\)\/\d/.test(src), false, `${name} must not use var(--kn-*)/NN`);
  }
});

test('Comment tap jumps directly into detail comments section with author strip, comment sort/like, and emoji reaction composer', () => {
  const feedSrc = readRepoFile('src/components/koma/CampusInstagramFeed.tsx');
  const detailSrc = readRepoFile('src/components/koma/InstagramPostDetailOverlay.tsx');
  const authorPostsSrc = readRepoFile('src/components/koma/CampusFeedAuthorPosts.tsx');
  const commentsSrc = readRepoFile('src/components/koma/CampusInstagramFeedComments.tsx');
  const overlaysSrc = readRepoFile('src/components/koma/CampusInstagramFeedOverlays.tsx');

  assert.ok(feedSrc.includes('setDetailFocusComments(true)'));
  assert.ok(feedSrc.includes('initialFocusComments={detailFocusComments}'));
  assert.ok(detailSrc.includes('commentsSectionRef'));
  assert.ok(detailSrc.includes('scrollToComments'));
  assert.equal(detailSrc.includes('freePeriodLabel'), false, 'Free period badge clutter must be removed from post detail');
  assert.ok(detailSrc.includes('<CampusFeedAuthorPosts'));
  assert.ok(detailSrc.includes('<CampusFeedCommentComposer'));
  assert.ok(detailSrc.includes("commentSort === 'popular' ? '人気順' : '新着順'"));
  assert.ok(authorPostsSrc.includes('この投稿者のほかの投稿') && authorPostsSrc.includes('もっと見る'));
  assert.ok(commentsSrc.includes('COMMENT_QUICK_EMOJIS'));
  assert.ok(commentsSrc.includes('koma-post-send-btn'));
  assert.ok(commentsSrc.includes('aria-label="コメントにいいね"'));
  assert.ok(overlaysSrc.includes('<CampusFeedAuthorPosts'));
  assert.ok(overlaysSrc.includes('<CampusFeedCommentComposer'));
});

test('Feed and Board composers provide Toss-style optional headline, discard confirmation modal, and zero free-period/filter clutter', () => {
  const feedComposerSrc = readRepoFile('src/components/koma/CampusInstagramPostOverlay.tsx');
  const boardComposerSrc = readRepoFile('src/components/board/BoardPostCreateOverlay.tsx');
  const handlersSrc = readRepoFile('src/components/koma/CampusFeedComposerHandlers.ts');

  assert.ok(feedComposerSrc.includes('タイトルを入力（なくてもOK）'));
  assert.ok(feedComposerSrc.includes('あとで投稿しますか？'));
  assert.ok(feedComposerSrc.includes('これまで入力した内容は保存されません。'));
  assert.equal(feedComposerSrc.includes('currentFreePeriod'), false);
  assert.equal(feedComposerSrc.includes('shareFreePeriod'), false);
  assert.equal(feedComposerSrc.includes('フィルム風'), false);
  assert.equal(feedComposerSrc.includes('位置情報は自動削除'), false);
  assert.equal(feedComposerSrc.includes('任意'), false);
  assert.ok(handlersSrc.includes("onToast?.('投稿しました')"));

  assert.ok(boardComposerSrc.includes('あとで投稿しますか？'));
  assert.ok(boardComposerSrc.includes('これまで入力した内容は保存されません。'));
  assert.ok(boardComposerSrc.includes('onClick={handleRequestCloseBoardCompose}'));
  assert.ok(!boardComposerSrc.includes('composeSheet'));
  assert.equal(boardComposerSrc.includes('任意'), false);
});

test('Share SVG is unified as crisp 3-node icon globally and Post Detail places Talk action in bottom action bar', () => {
  const appIconSrc = readRepoFile('src/components/AppIcon.tsx');
  const clubDetailSrc = readRepoFile('src/components/koma/ClubDetailView.tsx');
  const lightboxSrc = readRepoFile('src/components/PhotoLightbox.tsx');
  const detailSrc = readRepoFile('src/components/koma/InstagramPostDetailOverlay.tsx');

  assert.ok(appIconSrc.includes('<circle cx="17.5" cy="5.5" r="2.75" />'));
  assert.ok(appIconSrc.includes('<path d="M8.4 10.65L15.1 6.85M8.4 13.35L15.1 17.15" />'));
  assert.ok(clubDetailSrc.includes('aria-label="グループを共有"') && clubDetailSrc.includes('<AppIcon name="share"'));
  assert.ok(lightboxSrc.includes('aria-label="画像を共有"') && lightboxSrc.includes('<AppIcon name="share"'));

  // Talk request button sits inside bottom actions bar, not beside Follow in author header
  const actionsIdx = detailSrc.indexOf('const actions = (');
  const talkClickIdx = detailSrc.indexOf('openTalkRequestModal(detailPost.authorId, detailPost.authorName)');
  assert.ok(actionsIdx > 0 && talkClickIdx > actionsIdx, 'Talk request button must live inside the bottom action row');
});

test('Elevated Toss micro-UX: scroll-aware detail header, edge-swipe back, inline read-more, composer progress ring & presets, and top floating pill toast', () => {
  const detailSrc = readRepoFile('src/components/koma/InstagramPostDetailOverlay.tsx');
  const itemSrc = readRepoFile('src/components/koma/InstagramFeedItem.tsx');
  const commentsSrc = readRepoFile('src/components/koma/CampusInstagramFeedComments.tsx');
  const composerSrc = readRepoFile('src/components/koma/CampusInstagramPostOverlay.tsx');
  const toastHostSrc = readRepoFile('src/components/AppToastHost.tsx');
  const globalsCss = readRepoFile('src/app/globals.css');

  assert.ok(detailSrc.includes('headerCompact') && detailSrc.includes('edgeSwipeRef'));
  assert.ok(itemSrc.includes('expandedInline') && itemSrc.includes('setExpandedInline(true)'));
  assert.ok(commentsSrc.includes('aria-label="コメントをコピー"') && commentsSrc.includes('internalInputRef.current?.focus()'));
  assert.ok(composerSrc.includes('QUICK_SPOT_PRESETS') && composerSrc.includes('QUICK_TAG_PRESETS') && composerSrc.includes('ringStrokeDashoffset'));
  assert.ok(toastHostSrc.includes('kn-feedback-icon') && globalsCss.includes('@keyframes knToastDropIn'));
});

test('Opening linked group from Feed returns to Feed when exiting group, and Feed delete is strictly author-only', () => {
  const communitySrc = readRepoFile('src/components/koma/KomaTomoCommunityView.tsx');
  const groupsSrc = readRepoFile('src/components/koma/CampusGroupsAndOpenChat.tsx');
  const overlaysSrc = readRepoFile('src/components/koma/CampusInstagramFeedOverlays.tsx');
  const handlersSrc = readRepoFile('src/components/koma/CampusFeedPostHandlers.ts');
  const navSrc = readRepoFile('src/components/koma/useKomaTomoCommunityNavigation.tsx');

  // Linked group navigation remembers return-to-feed intent and restores feed when group closes
  assert.ok(communitySrc.includes('returnToFeedAfterGroupRef'));
  assert.ok(communitySrc.includes('onCloseExternalRoom'));
  assert.ok(communitySrc.includes("setKomaMainView('feed')"));
  assert.ok(groupsSrc.includes('onCloseExternalRoom?: () => void'));
  assert.ok(groupsSrc.includes('openedFromExternalRef'));

  // Feed post deletion is strictly author-only in both menu UI and handler
  assert.equal(
    overlaysSrc.includes('isMineMenu || isMasterUser'),
    false,
    'Master/non-author users must not see delete action on other users feed posts'
  );
  assert.ok(handlersSrc.includes('targetPost.authorId !== userId'));

  // Header search button uses calm ghost styling instead of loud solid blue button
  assert.equal(
    navSrc.includes('bg-[var(--kn-brand)] text-white shadow-[0_6px_14px_rgba(49,130,246,0.28)]'),
    false
  );
});
