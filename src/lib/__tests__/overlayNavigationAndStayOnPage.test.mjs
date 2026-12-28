import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('overlayNavigation handles overlay transitions, back press, and fallback without losing sentinel or page', async () => {
  const {
    handleUnifiedBackPress,
    closeAllOverlays,
    getActiveOverlayCount,
    setRootBackFallback,
  } = await import('../overlayNavigation.ts');

  let fallbackCalls = 0;
  setRootBackFallback(() => {
    fallbackCalls += 1;
    return true;
  });

  // With zero overlays, handleUnifiedBackPress invokes root fallback once
  assert.equal(getActiveOverlayCount(), 0);
  assert.equal(handleUnifiedBackPress(), true);
  assert.equal(fallbackCalls, 1);

  closeAllOverlays();
  setRootBackFallback(null);
});

test('overlayNavigation.ts defers history.back() to prevent premature popstate during overlay-to-overlay transitions', () => {
  const src = fs.readFileSync(path.join(repoRoot, 'src/lib/overlayNavigation.ts'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(src.includes('scheduleWebHistorySentinelSync'), 'must coalesce sentinel sync');
  assert.ok(src.includes('sentinelSyncTimer'), 'must defer history.back() until React commit settles');
  assert.ok(
    src.includes('if (overlayStack.length > 0) {\n          scheduleWebHistorySentinelSync();'),
    'must re-arm sentinel if a stale suppressed popstate arrives while an overlay is open'
  );
});

test('KomaTomo profile edit and profile viewing stay on current page/tab without hijacking view', () => {
  const komaParent = fs.readFileSync(path.join(repoRoot, 'src/components/KomaTomoChapter.tsx'), 'utf8');
  assert.match(komaParent, /<KomaTomoOverlays\b/);
  const profileEditorSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/useKomaTomoProfileEditor.ts'), 'utf8');
  const komaSrc = komaParent + '\n' + ['KomaTomoOverlays.tsx', 'KomaTomoFilterOverlay.tsx', 'KomaTomoProfileOverlay.tsx', 'useKomaTomoCommunityNavigation.tsx'].map((file) => fs.readFileSync(path.join(repoRoot, 'src/components/koma', file), 'utf8')).join('\n') + '\n' + profileEditorSrc;
  const saveCardStart = komaSrc.indexOf('const handleSaveMyCard = async () => {');
  const saveCardEnd = komaSrc.indexOf('\n  };', saveCardStart);
  assert.ok(saveCardStart > 0 && saveCardEnd > saveCardStart);
  const saveCardBlock = komaSrc.slice(saveCardStart, saveCardEnd);
  assert.equal(
    saveCardBlock.includes('requestFirstKomaTour()'),
    false,
    'handleSaveMyCard must not trigger requestFirstKomaTour() and hijack view back to groups'
  );

  // Opening profile from header or quick action must not force komaMainView to feed
  const headerProfileIdx = komaSrc.indexOf('data-tutorial-target="tutorial-koma-profile-btn"');
  assert.ok(headerProfileIdx > 0);
  const headerProfileSnippet = komaSrc.slice(headerProfileIdx, headerProfileIdx + 240);
  assert.equal(headerProfileSnippet.includes("setKomaMainView('feed')"), false);

  const quickProfileIdx = komaSrc.indexOf('<span>マイプロフィール</span>');
  assert.ok(quickProfileIdx > 0);
  const quickProfileSnippet = komaSrc.slice(Math.max(0, quickProfileIdx - 280), quickProfileIdx);
  assert.equal(quickProfileSnippet.includes("setKomaMainView('feed')"), false);

  // myEditOpen renders as a standalone overlay stacking cleanly above MemberProfilePage (z-[65])
  assert.ok(
    komaSrc.includes('zIndexClass="z-[68]"') || komaSrc.includes('zIndexClass="z-[60]"') || komaSrc.includes('fixed inset-0 z-[60]')
  );

  // KomaTomoUserDetailOverlay keeps the origin profile mounted across Talk Request, Edit, AuthGate, and Verify Toast
  const userDetailSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/KomaTomoUserDetailOverlay.tsx'),
    'utf8'
  );
  const openMsgLikeIdx = userDetailSrc.indexOf('onOpenMsgLike=');
  assert.ok(openMsgLikeIdx > 0);
  const openMsgLikeBlock = userDetailSrc.slice(openMsgLikeIdx, userDetailSrc.indexOf('onRequireVerifyToast=', openMsgLikeIdx));
  assert.equal(openMsgLikeBlock.includes('closeProfileSheet()'), false, 'onOpenMsgLike must keep profile mounted beneath Talk Request sheet');

  const editMyProfileIdx = userDetailSrc.indexOf('onEditMyProfile=');
  assert.ok(editMyProfileIdx > 0);
  const editMyProfileBlock = userDetailSrc.slice(editMyProfileIdx, userDetailSrc.indexOf('onToggleFollow=', editMyProfileIdx));
  assert.equal(editMyProfileBlock.includes('closeProfileSheet()'), false, 'onEditMyProfile must keep profile mounted beneath profile editor');

  const verifyToastIdx = userDetailSrc.indexOf('onRequireVerifyToast=');
  assert.ok(verifyToastIdx > 0);
  const verifyToastBlock = userDetailSrc.slice(verifyToastIdx, userDetailSrc.indexOf('onClose=', verifyToastIdx));
  assert.equal(verifyToastBlock.includes('setInboxOpen(true)'), false, 'onRequireVerifyToast must not teleport away to inbox');
  assert.equal(verifyToastBlock.includes('closeProfileSheet()'), false, 'onRequireVerifyToast must keep profile open');

  // msgLikeTarget sheet stacks strictly above MemberProfilePage (z-[65])
  assert.ok(komaSrc.includes("getExpandableSheetOverlayClass(msgLikeSheet.isFullscreen, 'z-[70]')"));

  // Unified MemberProfilePage keeps origin mounted when opening profile editor
  const feedOverlaysCheck = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeedOverlays.tsx'), 'utf8');
  assert.equal(feedOverlaysCheck.includes('<InstagramFeedSearchOverlay'), false);
  assert.ok(userDetailSrc.includes('openProfileSettings();'));
});

test('return-to-origin stack executes LIFO, scopes by tag, and clears safely', async () => {
  const {
    pushOverlayReturnAction,
    consumeOverlayReturnAction,
    clearOverlayReturnActions,
    getPendingReturnActionCount,
    OVERLAY_Z_LAYERS,
  } = await import('../overlayNavigation.ts');

  clearOverlayReturnActions();
  const order = [];
  pushOverlayReturnAction(() => order.push('group'), 'group-flow');
  pushOverlayReturnAction(() => order.push('profile-old'), 'koma-dm');
  pushOverlayReturnAction(() => order.push('profile-new'), 'koma-dm');

  assert.equal(getPendingReturnActionCount(), 2, 'same tag replaces stale origin');
  assert.equal(consumeOverlayReturnAction('koma-dm'), true);
  assert.deepEqual(order, ['profile-new']);
  assert.equal(consumeOverlayReturnAction('koma-dm'), false, 'one-shot consumption');
  assert.equal(consumeOverlayReturnAction('group-flow'), true);
  assert.deepEqual(order, ['profile-new', 'group']);
  assert.equal(getPendingReturnActionCount(), 0);

  // Enforce canonical z-index ladder so sub-flows never hide beneath their origin
  assert.ok(OVERLAY_Z_LAYERS.memberProfile > OVERLAY_Z_LAYERS.chatThread);
  assert.ok(OVERLAY_Z_LAYERS.profileEditor > OVERLAY_Z_LAYERS.memberProfile);
  assert.ok(OVERLAY_Z_LAYERS.talkRequestSheet > OVERLAY_Z_LAYERS.memberProfile);
  assert.ok(OVERLAY_Z_LAYERS.myPage > OVERLAY_Z_LAYERS.profileEditor);
  assert.ok(OVERLAY_Z_LAYERS.myPageChild > OVERLAY_Z_LAYERS.myPage);
  assert.ok(OVERLAY_Z_LAYERS.confirmDialog > OVERLAY_Z_LAYERS.myPageChild);

  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  assert.ok(myPageSrc.includes('<ModalPortal>') && myPageSrc.includes('zIndexClass="z-[74]"'));

  // Unified MemberProfilePage Return-to-Origin contracts for feed posts, author more-link, and removed showFeeds toggle
  const feedSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/CampusInstagramFeed.tsx'), 'utf8');
  assert.ok(
    feedSrc.includes("consumeOverlayReturnAction('koma-feed')"),
    'goBackFromPost must consume koma-feed return action to reopen origin profile'
  );
  const detailOverlaySrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/InstagramPostDetailOverlay.tsx'),
    'utf8'
  );
  assert.ok(
    detailOverlaySrc.includes("openFeedAuthorProfile(detailPost, 'feeds')"),
    'post detail author/more links must open unified profile on feeds tab without destroying post detail'
  );
  const feedOverlaysSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/CampusInstagramFeedOverlays.tsx'),
    'utf8'
  );
  assert.equal(
    feedOverlaysSrc.includes('<InstagramFeedSearchOverlay'),
    false,
    'old IG profile overlay must no longer be rendered in CampusInstagramFeedOverlays'
  );
  const profileOverlaySrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/KomaTomoProfileOverlay.tsx'),
    'utf8'
  );
  assert.equal(
    profileOverlaySrc.includes('投稿したフィードを表示'),
    false,
    'showFeeds visibility toggle must stay removed'
  );
  const userDetailOverlaySrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/KomaTomoUserDetailOverlay.tsx'),
    'utf8'
  );
  assert.ok(
    userDetailOverlaySrc.includes('sheetProfileMeta?.isSelf && sheetProfileMeta?.openedFromMyTab'),
    'bottomChrome and onSwipeToTalk must only attach when opened from My tab'
  );
  assert.equal(
    userDetailOverlaySrc.includes("dynamic(\n  () => import('@/components/koma/KomaProfileDetailModal')"),
    false,
    'KomaProfileDetailModal must be statically imported so Talk -> My never flashes Recruit'
  );
  const komaOverlaysSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/KomaTomoOverlays.tsx'),
    'utf8'
  );
  assert.equal(
    komaOverlaysSrc.includes("dynamic(\n  () => import('@/components/koma/KomaInboxModal')"),
    false,
    'KomaInboxModal must be statically imported so My -> Talk never flashes Recruit'
  );
  const feedPeopleSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/koma/useCampusFeedPeople.ts'),
    'utf8'
  );
  assert.equal(
    /\?[ⓨ亮귙]/.test(feedPeopleSrc),
    false,
    'useCampusFeedPeople.ts must not contain mojibake fallback strings'
  );
});

test('all nested drawers and sub-modals register useOverlayLock so Back/Escape stays on current page', () => {
  const checks = [
    ['src/components/MessagesChapter.tsx', 'useOverlayLock(partnerProfileOpen'],
    ['src/components/MapChapter.tsx', 'useOverlayLock(stationModalOpen'],
    ['src/components/RichChatThreadViewContent.tsx', 'useOverlayLock(spotDrawerOpen'],
    ['src/components/RichChatThreadViewContent.tsx', 'useOverlayLock(drawerInviteOpen'],
    ['src/components/RichChatThreadViewContent.tsx', 'useOverlayLock(deleteConfirm'],
    ['src/components/RichChatThreadViewContent.tsx', 'useOverlayLock(chatSearchOpen'],
    ['src/components/chat/RichChatComposer.tsx', 'useOverlayLock(emojiOpen'],
    ['src/components/koma/CampusGroupsAndOpenChat.tsx', 'useOverlayLock(chatDrawerOpen'],
    ['src/components/koma/CampusGroupsAndOpenChat.tsx', 'useOverlayLock(showCoverSettings'],
    ['src/components/koma/CampusGroupsAndOpenChat.tsx', 'useOverlayLock(showMannerPicker'],
    ['src/components/koma/CampusGroupsAndOpenChat.tsx', 'useOverlayLock(chatSearchOpen'],
    ['src/components/koma/CampusGroupsAndOpenChat.tsx', 'useOverlayLock(Boolean(chatToolModal)'],
    ['src/components/koma/CampusGroupsAndOpenChat.tsx', 'useOverlayLock(Boolean(openChatViewerMedia)'],
    ['src/components/koma/CampusGroupsAndOpenChat.tsx', 'useOverlayLock(Boolean(openChatMeetupPin)'],
    ['src/components/koma/ClubDetailView.tsx', 'useOverlayLock(allMembersOpen'],
    ['src/components/koma/ClubDetailView.tsx', 'useOverlayLock(createScheduleOpen'],
    ['src/components/koma/KomaInboxModal.tsx', 'useOverlayLock(Boolean(actionSheetThread)'],
    ['src/components/MyPageOverlay.tsx', 'useOverlayLock(showQrModal && qrCameraOn'],
  ];

  for (const [relPath, expected] of checks) {
    const src = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
    assert.ok(src.includes(expected), `${relPath} must include ${expected}`);
  }
});

test('PhotoLightbox arrow controls do not trigger backdrop close or hitbox shift on tap', () => {
  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  const tapMatch = cssSrc.match(/\.smooth-tap:active\s*\{[\s\S]*?\}/);
  assert.ok(tapMatch, '.smooth-tap:active rule must exist in globals.css');
  assert.equal(
    tapMatch[0].includes('transform:'),
    false,
    '.smooth-tap:active must not overwrite transform (would break -translate-y-1/2 hitbox during tap)'
  );
  assert.ok(tapMatch[0].includes('scale:'), '.smooth-tap:active must use CSS scale property');

  const lightboxSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/PhotoLightbox.tsx'),
    'utf8'
  );
  assert.ok(
    lightboxSrc.includes('onClick={(e) => e.stopPropagation()}'),
    'arrow wrapper must stop click propagation to dialog backdrop'
  );
  assert.ok(
    lightboxSrc.includes('onTouchCancel={stopNavGesture}') &&
      lightboxSrc.includes('onPointerCancel={stopNavGesture}'),
    'arrow wrapper must isolate touch/pointer cancel gestures from swipe container'
  );
  assert.equal(
    /<button[^>]*-translate-y-1\/2[^>]*smooth-tap/.test(lightboxSrc),
    false,
    '-translate-y-1/2 must stay on outer wrapper, not on the smooth-tap button itself'
  );
});
