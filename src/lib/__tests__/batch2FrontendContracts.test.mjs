import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const readSrc = (relPath) => fs.readFileSync(path.join(repoRoot, 'src', relPath), 'utf8');

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('[Batch2-Auth] Onboarding resolves latest uid via getUser(), uploads data: avatar before upsert/identity save, and limits nickname to 12 chars', () => {
  const pageSrc = readPageMainViewSource() + readSrc('components/home/HomePageContent.tsx');
  const authHookSrc = readSrc('hooks/useAuthSession.ts');
  const onboardingSrc = ['OnboardingView.tsx', 'OnboardingStepRenderer.tsx', 'OnboardingOverlayModals.tsx']
    .map((file) => readSrc(`components/${file}`))
    .join('\n');
  const serviceSrc = readSrc('lib/komanaviService.ts');
  const authSrc = readSrc('lib/komanavi/authProfileService.ts');

  assert.match(pageSrc, /useAuthSession\(/);
  assert.match(pageSrc, /onComplete: handleOnboardingComplete,/);
  assert.match(authHookSrc, /supabase\.auth\.getUser\(\)/);
  assert.match(authHookSrc, /customPhotoUrl\s*&&\s*customPhotoUrl\.startsWith\('data:'\)/);
  assert.match(authHookSrc, /uploadImageToBucket\('avatars',\s*latestUid,\s*customPhotoUrl,\s*'profile'\)/);

  const onCompleteStart = authHookSrc.indexOf('const handleOnboardingComplete = useCallback(');
  const onCompleteIdx = authHookSrc.indexOf('const latestUid =', onCompleteStart);
  const uploadIdx = authHookSrc.indexOf("uploadImageToBucket('avatars', latestUid", onCompleteIdx);
  const upsertIdx = authHookSrc.indexOf('void upsertRemoteProfile({', onCompleteIdx);
  const identityIdx = authHookSrc.indexOf('const identity = await saveRemoteIdentityProfile({', onCompleteIdx);
  assert.ok(onCompleteStart !== -1 && onCompleteIdx !== -1 && uploadIdx !== -1 && upsertIdx !== -1 && identityIdx !== -1);
  assert.ok(uploadIdx < upsertIdx && upsertIdx < identityIdx);

  assert.match(onboardingSrc, /maxLength=\{12\}/);
  assert.match(onboardingSrc, /props\.nickname\.trim\(\)\.length\} \/ 12/);
  assert.match(onboardingSrc, /verifyUniversityEmailOtp\(props\.email\.trim\(\),\s*digits,\s*props\.uni\)/);
  assert.match(onboardingSrc, /setUniversityAccountPassword\(signupPassword,\s*props\.email,\s*turnstileToken,\s*props\.uni\)/);
  assert.match(onboardingSrc, /pwRes\.accountAlreadyExists/);
  assert.match(onboardingSrc, /submitRemoteTakedownReport/);

  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/authProfileService'/);
  assert.match(authSrc, /accountAlreadyExists:\s*true/);
  assert.match(authSrc, /fnData\.code === 'ACCOUNT_ALREADY_EXISTS'/);
  assert.match(authSrc, /errPayload\?\.code === 'ACCOUNT_ALREADY_EXISTS'/);
});

test('[Batch2-Takedown] content_takedown_reports consistently uses reporter_user_id and target_ref', () => {
  const serviceSrc = readSrc('lib/komanaviService.ts');
  const boardServiceSrc = readSrc('lib/komanavi/boardCommunityService.ts');
  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/boardCommunityService'/);
  const takedownMatch = boardServiceSrc.match(
    /export async function submitRemoteTakedownReport[\s\S]*?return reportId;\s*\}/
  );
  const chatSafetyMatch = boardServiceSrc.match(
    /export async function submitChatSafetyReport[\s\S]*?return reportId;\s*\}/
  );
  assert.ok(takedownMatch && chatSafetyMatch);
  for (const fn of [takedownMatch[0], chatSafetyMatch[0]]) {
    const insertMatch = fn.match(/\.insert\(\{[\s\S]*?\}\)/);
    assert.ok(insertMatch);
    assert.match(insertMatch[0], /reporter_user_id:/);
    assert.match(insertMatch[0], /target_ref:/);
    assert.doesNotMatch(insertMatch[0], /\buser_id:/);
    assert.doesNotMatch(insertMatch[0], /\btarget:/);
  }
});

test('[Batch2-Privacy] Zero dummy personal email is0482kr remains anywhere in src/', () => {
  const files = walkFiles(path.join(repoRoot, 'src'));
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      content.includes('is0482kr'),
      false,
      `Dummy email fragment is0482kr must not exist in ${path.relative(repoRoot, file)}`
    );
  }
});

test('[Batch2-Cleanup] Logout and account deletion clear active scope, opt-in keys, IndexedDB caches, and BYOK key', () => {
  const pageSrc = readPageMainViewSource() + readSrc('components/home/HomePageContent.tsx');
  const overlaysSrc = readSrc('components/AppOverlaysHost.tsx');
  const cleanupHookSrc = readSrc('hooks/useAccountCleanup.ts');
  const serviceSrc = readSrc('lib/komanaviService.ts');
  const authSrc = readSrc('lib/komanavi/authProfileService.ts');

  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/authProfileService'/);
  assert.match(authSrc, /ACTIVE_SCOPE_STORAGE_KEY/);
  assert.match(authSrc, /kn\.location\.optIn\./);
  assert.match(authSrc, /komanavi_device_gallery_v1/);
  assert.match(authSrc, /komanavi_catalog_v3/);

  const cleanupSrc = readSrc('lib/sessionCleanup.ts');
  assert.match(cleanupSrc, /clearPersistedState\(\)/);
  assert.match(cleanupSrc, /clearDeviceIndexedDbCaches\(\)/);
  assert.match(cleanupSrc, /clearTimetableWidgetSnapshot\(\)/);

  assert.match(pageSrc, /useAccountSessionBootstrap\(/);
  assert.match(readSrc('hooks/useAccountSessionBootstrap.ts'), /useAccountCleanup\(/);
  assert.match(pageSrc, /<AppOverlaysHost/);
  assert.match(overlaysSrc, /onLogout=\{handleLogout\}/);
  assert.match(overlaysSrc, /onDeleteAccount=\{handleDeleteAccount\}/);

  const logoutStart = cleanupHookSrc.indexOf('const handleLogout = useCallback(() => {');
  const deleteStart = cleanupHookSrc.indexOf('const handleDeleteAccount = useCallback(async () => {');
  const deleteEnd = cleanupHookSrc.indexOf('void recordAccountDeletionCooldown', deleteStart);
  assert.ok(logoutStart !== -1 && deleteStart !== -1 && deleteEnd > deleteStart);
  const logoutBlock = cleanupHookSrc.slice(logoutStart, deleteStart);
  const deleteBlock = cleanupHookSrc.slice(deleteStart, deleteEnd);
  for (const block of [logoutBlock, deleteBlock]) {
    assert.match(block, /saveByokApiKey\(''\)/);
    assert.match(block, /runAccountExitCleanup\(/);
  }
});

test('[Batch2-Timetable-Alias] University aliases, 1..14 periods, ICS Saturday export, and review SSOT error handling are wired', async () => {
  const universitiesSrc = readSrc('data/universities.ts');
  const serviceSrc = readSrc('lib/komanaviService.ts');
  const timetableSvcSrc = readSrc('lib/komanavi/timetableCourseService.ts');
  const nativeSrc = readSrc('lib/native.ts');
  const reviewModalSrc = readSrc('components/ReviewWriteModal.tsx');
  const pageSrc = readPageMainViewSource() + readSrc('components/home/HomePageContent.tsx');
  const timetableActionsSrc = readSrc('hooks/useTimetableActions.ts');

  assert.match(universitiesSrc, /chibakoudai:\s*'chibatech'/);
  const { getUniversityCatalogAliasIds } = await import('../../data/universities.ts');
  assert.deepEqual(new Set(getUniversityCatalogAliasIds('chibakoudai')), new Set(['chibatech', 'chibakoudai']));
  assert.deepEqual(new Set(getUniversityCatalogAliasIds('aoyama')), new Set(['aogaku', 'aoyama']));
  assert.deepEqual(new Set(getUniversityCatalogAliasIds('kwansei')), new Set(['kwangaku', 'kwansei']));
  assert.deepEqual(new Set(getUniversityCatalogAliasIds('ritsumeikan')), new Set(['ritsumei', 'ritsumeikan']));

  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/timetableCourseService'/);
  assert.match(timetableSvcSrc, /Math\.max\(1,\s*Math\.min\(14,\s*rawPeriod\)\)/);
  assert.match(timetableSvcSrc, /category:\s*normalized\.category/);
  assert.match(timetableSvcSrc, /pass_fail:\s*normalized\.pass_fail/);
  assert.match(timetableSvcSrc, /color_locked:\s*normalized\.color_locked/);
  assert.match(nativeSrc, /const dayCodes = \['MO', 'TU', 'WE', 'TH', 'FR', 'SA'\];/);
  assert.match(pageSrc, /useTimetableActions\(/);
  assert.match(timetableActionsSrc, /targetCourse\.remoteSlotIds \?\? \[targetCourse\.id\]/);
  assert.match(reviewModalSrc, /catch \(err\)/);
  assert.match(reviewModalSrc, /persistedRemotely/);
  assert.match(timetableActionsSrc, /if \(curSessionUserId && !options\?\.persistedRemotely\)/);
});

test('[Batch2-DemoSeed] With NEXT_PUBLIC_ENABLE_DEMO_SEED=false, catalog and release notifications return empty arrays', () => {
  const catalogSrc = readSrc('data/courseCatalog.ts');
  const seedCoreSrc = readSrc('data/seedCore.ts');
  assert.match(catalogSrc, /function applyReleaseCatalogPolicy[\s\S]*?if \(IS_DEMO_SEED_ENABLED\) return items;\s*return \[\];/);
  assert.match(seedCoreSrc, /export function getInitialReleaseNotifications[\s\S]*?if \(!IS_DEMO_SEED_ENABLED\) return \[\];/);
});

test('[Batch2-ChatMedia] Chat media stores up.path (r2chat:) and never returns ok:true on upload failure', () => {
  const chatMediaSrc = readSrc('lib/chatMediaService.ts');
  const richChatSrc = readSrc('components/RichChatThreadViewContent.tsx');
  const composerHookSrc = readSrc('hooks/useChatDraftComposer.ts');
  const attachSheetSrc = readSrc('components/chat/TelegramAttachSheetModal.tsx');
  const openChatSrc = readSrc('components/koma/CampusGroupsAndOpenChat.tsx');
  const openChatRoomHookSrc = readSrc('hooks/useCampusGroupRoom.ts');

  assert.doesNotMatch(chatMediaSrc, /return\s*\{\s*ok:\s*true,\s*previewUrl:\s*localUrl/);
  assert.match(richChatSrc, /useChatDraftComposer/);
  assert.match(composerHookSrc, /mediaUrl:\s*up\.path/);
  assert.match(attachSheetSrc, /mediaUrl:\s*up\.path/);
  assert.match(openChatSrc, /useCampusGroupRoom/);
  assert.match(openChatRoomHookSrc, /mediaUrl = up\.path/);
  assert.doesNotMatch(openChatSrc, /if \(up\.ok\) mediaUrl = up\.previewUrl/);
});

test('[Batch2-Security-Notifications] Official account submit stays pending, client IAP skips RPC, and notifications sync UUID + feed:/ticket:', () => {
  const pageSrc = readPageMainViewSource() + readSrc('components/home/HomePageContent.tsx');
  const overlaysSrc = readSrc('components/AppOverlaysHost.tsx');
  const profileMapActionsSrc = readSrc('hooks/useProfileAndMapActions.ts') + readSrc('hooks/useProfileActions.ts');
  const iapSrc = readSrc('lib/iapService.ts');
  const alertsSrc = readSrc('hooks/useLiveNoticeAlerts.ts');
  const serviceSrc = readSrc('lib/komanaviService.ts');
  const workspaceSvcSrc = readSrc('lib/komanavi/workspaceAndRealtimeService.ts');

  const officialApplyBlock = pageSrc.slice(
    pageSrc.indexOf('onApplyOfficialAccount='),
    pageSrc.indexOf('onOpenThread={(id) => {')
  );
  assert.equal(officialApplyBlock.includes('setOfficialAccountVerified(true)'), false);
  assert.equal(iapSrc.includes('grant_paid_iine_stock_v10'), false);
  assert.match(alertsSrc, /setNotifications\(\(prev\) => prev\.map\(\(n\) => \(n\.id === sourceRef \? inserted : n\)\)\)/);
  assert.match(serviceSrc, /export \* from '@\/lib\/komanavi\/workspaceAndRealtimeService'/);
  assert.match(workspaceSvcSrc, /sourceRef\.match\(\/\^feed:/);
  assert.match(workspaceSvcSrc, /sourceRef\.match\(\/\^ticket:/);
  assert.match(pageSrc, /<AppOverlaysHost/);
  assert.match(overlaysSrc, /onSelectItem=\{handleSelectNotificationItem\}/);
  assert.match(profileMapActionsSrc, /if \(item\.targetFeedId\)/);
  assert.match(profileMapActionsSrc, /if \(item\.targetTicketId\)/);
});

test('[Batch2-HollowCutoffs] Unimplemented UI surfaces stay cleanly gated or removed', () => {
  const feedSrc = readSrc('components/koma/CampusInstagramFeed.tsx');
  const feedServiceSrc = readSrc('lib/campusFeedService.ts');
  const attachSrc = readSrc('components/chat/TelegramAttachSheetModal.tsx');
  const komaDetailSrc = readSrc('components/koma/KomaProfileDetailModal.tsx');
  const myPageSrc = readSrc('components/MyPageOverlay.tsx');
  const boardSrcParent = readSrc('components/HomeBoardChapter.tsx') + readSrc('components/home/HomeBoardChapterView.tsx');
  assert.match(boardSrcParent, /<BoardOverlays\b/);
  const boardOverlaysSrc = readSrc('components/board/BoardOverlays.tsx');
  assert.match(boardOverlaysSrc, /<BoardPostDetailOverlay\b/);
  const boardSrc = boardSrcParent + '\n' + boardOverlaysSrc + '\n' + readSrc('components/board/BoardPostDetailOverlay.tsx');
  const timetableSrc = readSrc('components/TimetableChapter.tsx');

  assert.equal(feedSrc.includes("['フォロー', 'フォロワー']"), false);
  assert.match(feedServiceSrc, /VALID_CATEGORIES = new Set<CampusFeedCategory>\([\s\S]*?'交流'/);
  assert.match(attachSrc, /FIRST_RELEASE_FEATURE_FLAGS\.enableVoiceFeatures\s*&&\s*\(/);
  assert.match(komaDetailSrc, /FIRST_RELEASE_FEATURE_FLAGS\.enableKomaPersonalRequests\s*&&\s*\(/);
  assert.equal(myPageSrc.includes('showRoleReverifyModal'), false);
  assert.match(boardSrc, /p\.isMine\s*&&\s*FIRST_RELEASE_FEATURE_FLAGS\.enableFleaMarket/);
  assert.match(boardSrc, /activePost\.isMine\s*&&\s*FIRST_RELEASE_FEATURE_FLAGS\.enableFleaMarket/);
  assert.equal(timetableSrc.includes('arch.termGpa'), false);
});
