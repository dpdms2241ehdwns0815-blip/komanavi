import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

// ============================================================================
// Track 1: Account exit single reset, zombie shell fix, delete order, guest & routine protection
// ============================================================================

test('[Sprint2 Track 1] page.tsx & useAccountCleanup & useSupabaseSessionSync unify logout / session-expiry / delete reset and cancel 1st-period reminder', () => {
  const pageSrc = readPageMainViewSource() + readRepoFile('src/components/home/HomePageContent.tsx');
  const overlaysSrc = readRepoFile('src/components/AppOverlaysHost.tsx');
  const cleanupHookSrc = readRepoFile('src/hooks/useAccountCleanup.ts');
  const syncSrc = readRepoFile('src/hooks/useSupabaseSessionSync.ts');

  // Unified resetAllUserState covers logout, session_expired, delete_account
  assert.ok(pageSrc.includes('useAccountSessionBootstrap('));
  const bootstrapSrc = readRepoFile('src/hooks/useAccountSessionBootstrap.ts');
  assert.ok(bootstrapSrc.includes('useAccountCleanup('));
  assert.ok(bootstrapSrc.includes("onSessionExpiredReset: () => resetAllUserState('session_expired')"));
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('onLogout={handleLogout}'));
  assert.ok(overlaysSrc.includes('onDeleteAccount={handleDeleteAccount}'));
  assert.ok(cleanupHookSrc.includes("const resetAllUserState = useCallback("));
  assert.ok(cleanupHookSrc.includes("void scheduleFirstPeriodReminder(false);"));
  assert.ok(cleanupHookSrc.includes("setVerificationTier('verified_student');"));
  assert.ok(cleanupHookSrc.includes("setActivePlan('A');"));
  assert.ok(cleanupHookSrc.includes("setActiveChapter(0);"));
  assert.ok(cleanupHookSrc.includes("resetAllUserState('logout');"));
  assert.ok(cleanupHookSrc.includes("resetAllUserState('delete_account');"));

  // useSupabaseSessionSync wires onSessionExpiredReset into runAccountExitCleanup.onResetState
  assert.ok(syncSrc.includes('onSessionExpiredReset?: () => void;'));
  assert.ok(syncSrc.includes('onSessionExpiredResetRef.current();'));
});

test('[Sprint2 Track 1] onDeleteAccount executes deleteRemoteUserAccount BEFORE wiping widget/reminders/caches', () => {
  const pageSrc = readPageMainViewSource() + readRepoFile('src/components/home/HomePageContent.tsx');
  const overlaysSrc = readRepoFile('src/components/AppOverlaysHost.tsx');
  const cleanupHookSrc = readRepoFile('src/hooks/useAccountCleanup.ts');
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('onDeleteAccount={handleDeleteAccount}'));
  const deleteStart = cleanupHookSrc.indexOf('const handleDeleteAccount = useCallback(async () => {');
  assert.ok(deleteStart > 0);
  const deleteEnd = cleanupHookSrc.indexOf('  return {', deleteStart);
  assert.ok(deleteEnd > deleteStart);
  const deleteBlock = cleanupHookSrc.slice(deleteStart, deleteEnd);

  const remoteDeleteIdx = deleteBlock.indexOf('await deleteRemoteUserAccount(');
  const widgetClearIdx = deleteBlock.indexOf('clearTimetableWidgetSnapshot()');
  const cleanupIdx = deleteBlock.indexOf('runAccountExitCleanup(');
  const resetIdx = deleteBlock.indexOf("resetAllUserState('delete_account')");

  assert.ok(remoteDeleteIdx > 0, 'deleteRemoteUserAccount must be called');
  assert.ok(widgetClearIdx > remoteDeleteIdx, 'Widget must not be cleared before remote delete succeeds');
  assert.ok(cleanupIdx > remoteDeleteIdx, 'Local cache cleanup must run after remote delete succeeds');
  assert.ok(resetIdx > remoteDeleteIdx, 'React state reset must run after remote delete succeeds');
});

test('[Sprint2 Track 1] Guest re-entry restores existingGuest.plans into React state and useCourseRoutine guards pruning with remoteSynced', () => {
  const pageSrc = readPageMainViewSource() + readRepoFile('src/components/home/HomePageContent.tsx');
  const overlaysSrc = readRepoFile('src/components/AppOverlaysHost.tsx');
  const authHookSrc = readRepoFile('src/hooks/useAuthSession.ts');
  const routineSrc = readRepoFile('src/hooks/useCourseRoutine.ts');
  const svcSrc = readRepoFile('src/lib/komanaviService.ts') + readRepoFile('src/lib/komanavi/shared.ts') + readRepoFile('src/lib/komanavi/workspaceAndRealtimeService.ts') + readRepoFile('src/lib/komanavi/workspaceService.ts') + readRepoFile('src/lib/komanavi/authProfileService.ts') + readRepoFile('src/lib/komanavi/authSettingsService.ts');

  // Guest re-entry hydrates React plans & activePlan
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('onEnterGuest={handleEnterGuest}'));
  assert.ok(authHookSrc.includes('const nextGuestPlans ='));
  assert.ok(authHookSrc.includes('p.setPlans(nextGuestPlans);'));
  assert.ok(authHookSrc.includes('p.setActivePlan(nextGuestActivePlan);'));

  // useCourseRoutine skips orphan pruning until remoteSynced is true
  assert.ok(routineSrc.includes('remoteSynced?: boolean;'));
  assert.ok(routineSrc.includes('if (hydratedScope !== scopeKey || tutorialActive || !remoteSynced) return;'));
  assert.ok(pageSrc.includes('remoteSynced: remoteSynced,'));

  // Member course routine & hidden posts survive logout clearPersistedState
  assert.ok(svcSrc.includes("'komanavi_course_routine_v1_'"));
  assert.ok(svcSrc.includes("'komanavi_hidden_posts_v1_'"));
});

// ============================================================================
// Track 2: Block/Hide SSOT, KomaInbox filter, Push anonymous masking & blocked_user_id, MessagesChapter lookup
// ============================================================================

test('[Sprint2 Track 2] Block/Hide SSOT separates UUID blocks, anonymous post blocks, and persisted hidden posts', () => {
  const liveSocialSrc = readRepoFile('src/lib/liveSocialService.ts');
  const pageSrc = readPageMainViewSource() + readRepoFile('src/components/home/HomePageContent.tsx');
  const boardHookSrc = readRepoFile('src/hooks/useBoardAndSafetyActions.ts');
  const boardParent = readRepoFile('src/components/HomeBoardChapter.tsx') + readRepoFile('src/components/home/HomeBoardChapterView.tsx');
  assert.match(boardParent, /<BoardOverlays\b/);
  const boardSrc = boardParent + readRepoFile('src/components/board/BoardOverlays.tsx');
  const komaParent = readRepoFile('src/components/KomaTomoChapter.tsx');
  assert.match(komaParent, /<KomaTomoOverlays\b/);
  const komaSrc = komaParent + readRepoFile('src/components/koma/KomaTomoOverlays.tsx');
  const feedSrc = readRepoFile('src/components/koma/CampusInstagramFeed.tsx') + readRepoFile('src/components/koma/CampusInstagramFeedOverlays.tsx');

  // UUID-first normalization without duplicating [nickname, uuid]
  assert.ok(liveSocialSrc.includes('export function normalizeBlockedAuthorsFromRows('));
  assert.ok(liveSocialSrc.includes('export const HIDDEN_POSTS_STORAGE_PREFIX'));
  assert.ok(liveSocialSrc.includes('export function applyHiddenPostIds<'));

  // Page persists hidden post IDs and passes blockedPostIds separately
  assert.ok(pageSrc.includes('onHidePost: handleHidePost,'));
  assert.ok(boardHookSrc.includes('saveHiddenPostIds(p.hiddenPostsScope, nextHidden)'));
  assert.ok(pageSrc.includes('blockedPostIds: blockedAnonPostIds,'));
  assert.ok(boardSrc.includes('blockedPostIds?: string[];'));
  assert.ok(boardSrc.includes('blockedPostIdSet.has(p.id)'));

  // KomaInboxModal filters out blocked profiles
  assert.ok(komaSrc.includes('threads={props.threads.filter((t) => !deletedKthIds.includes(t.id) && !blockedSet.has(t.profileId))}'));

  // Unblock failure does NOT show false success toast
  assert.ok(feedSrc.includes('if (ok !== false) {'));
  assert.ok(boardSrc.includes('if (ok !== false) {'));
});

test('[Sprint2 Track 2] dispatch-social-push masks anonymous peer DM push title & filters blocked_user_id; MessagesChapter removes doodleIdx fallback', () => {
  const pushSrc = readRepoFile('supabase/functions/dispatch-social-push/index.ts');
  const msgSrc = readRepoFile('src/components/MessagesChapter.tsx');
  const svcSrc = readRepoFile('src/lib/komanaviService.ts') + readRepoFile('src/lib/komanavi/shared.ts') + readRepoFile('src/lib/komanavi/workspaceAndRealtimeService.ts') + readRepoFile('src/lib/komanavi/workspaceService.ts') + readRepoFile('src/lib/komanavi/authProfileService.ts');

  assert.ok(pushSrc.includes('is_anonymous_peer'));
  assert.ok(pushSrc.includes("blocked_user_id"));
  assert.ok(pushSrc.includes("clipPreview((roomRow?.title ?? '').trim() || 'フリマ出品者', 28)"));

  // MessagesChapter partner profile lookup must not fall back to doodleIdx collision
  const matchedProfStart = msgSrc.indexOf('const matchedProf =');
  assert.ok(matchedProfStart > 0);
  const matchedProfBlock = msgSrc.slice(matchedProfStart, matchedProfStart + 800);
  assert.ok(matchedProfBlock.includes('activeThread.isAnonymousPeer'));
  assert.equal(matchedProfBlock.includes('p.doodleIdx === activeThread.doodleIdx'), false);
  assert.ok(svcSrc.includes('...(isAnonFleaRoom ? { isAnonymousPeer: true } : {})'));
});

// ============================================================================
// Track 3: Store review compliance (no bulk permissions, Prominent Disclosure, track switch, overlay lock)
// ============================================================================

test('[Sprint2 Track 3] Store review risks removed: no bulk 5-permission prompt, Prominent Disclosure in InitialSetupModal, OnboardingView track reset & overlay locks', () => {
  const pageSrc = readPageMainViewSource() + readRepoFile('src/components/home/HomePageContent.tsx');
  const setupSrc = readRepoFile('src/components/InitialSetupModal.tsx');
  const onboardingSrc =
    readRepoFile('src/components/OnboardingView.tsx') +
    readRepoFile('src/components/OnboardingAuthPanel.tsx');
  const tutorialSrc = readRepoFile('src/components/TutorialOverlay.tsx');

  // No bulk requestAllSignupPermissions in page.tsx
  assert.equal(pageSrc.includes('requestAllSignupPermissions'), false);

  // InitialSetupModal uses TimedLocationShareModal Prominent Disclosure and respects false return
  assert.ok(setupSrc.includes('TimedLocationShareModal'));
  assert.ok(setupSrc.includes('setLocationDisclosureOpen(true)'));
  assert.ok(setupSrc.includes('result === false'));

  // OnboardingView resets admissionYear='2027' on track switch and locks OTP/default-icon modals
  assert.ok(onboardingSrc.includes("setAdmissionYear((prev) => (prev === String(PROVISIONAL_INTAKE_YEAR) ? '' : prev))"));
  assert.ok(onboardingSrc.includes('useOverlayLock(otpVerifiedPopupOpen'));
  assert.ok(onboardingSrc.includes('useOverlayLock(defaultIconNoticeIdx !== null'));

  // TutorialLiveCoachHud registers overlay lock for Android hardware back button
  assert.ok(tutorialSrc.includes('useOverlayLock(true, onSkip'));
});

// ============================================================================
// Track 4: Timetable atomic swap, AI tab gating, widget tutorial guard, Plan C sync, Unlock cache, Group badges & approval push
// ============================================================================

test('[Sprint2 Track 4] Timetable atomic swap, AI tab gate, widget tutorial guard, Plan C switcher sync', () => {
  const ttSrc = readRepoFile('src/components/TimetableChapter.tsx');
  const pageSrc = readPageMainViewSource() + readRepoFile('src/components/home/HomePageContent.tsx');
  const timetableActionsSrc = readRepoFile('src/hooks/useTimetableActions.ts');

  // Atomic swap prop used instead of 2 stale-closure onUpdateCourse calls
  assert.ok(ttSrc.includes('onSwapCourses?: ('));
  assert.ok(ttSrc.includes('propsRef.current.onSwapCourses('));
  assert.ok(pageSrc.includes('onSwapCourses: handleSwapCourses,'));
  assert.ok(timetableActionsSrc.includes('void curSyncPlanCoursesToRemote(targetPlan, nextList);'));

  // Auto AI tips fetch only fires on detailTab === 'ai'
  assert.ok(ttSrc.includes("if (!activeCourse || detailTab !== 'ai'"));

  // Plan C automatically included in enabledPlans when populated
  assert.ok(ttSrc.includes("if ((props.plans.C ?? []).length > 0 || props.activePlan === 'C')"));
  assert.ok(ttSrc.includes("setEnabledPlans((prev) => (prev.includes('C') ? prev : ['A', 'B', 'C']));"));

  // Android home widget sync skips while tutorial demo timetable is active
  assert.ok(pageSrc.includes('useTimetableActions('));
  assert.ok(timetableActionsSrc.includes('if (!onboarded || tutorialLiveActive) return;'));
});

test('[Sprint2 Track 4] KomaTomo unlock preserves cache on transient failure; CampusGroups fixes joined/archived display & approval push recipient', () => {
  const unlockSrc = readRepoFile('src/lib/komatomoUnlockService.ts');
  const groupsUiSrc = readRepoFile('src/components/koma/CampusGroupsAndOpenChat.tsx') + readRepoFile('src/components/koma/CampusGroupListItem.tsx') + readRepoFile('src/components/koma/CampusGroupOverlays.tsx') + readRepoFile('src/components/koma/CampusGroupChatRoomView.tsx');
  const groupOverlaysSrc = readRepoFile('src/components/koma/CampusGroupOverlays.tsx');
  const groupSvcSrc = readRepoFile('src/lib/campusGroupService.ts');
  const pushSrc = readRepoFile('supabase/functions/dispatch-social-push/index.ts');

  // Preserve cached status on RPC error / catch
  const cachedPreserveCount = (unlockSrc.match(/const previous = sessionUnlockCache\.get\(canonicalId\);/g) || []).length;
  assert.ok(cachedPreserveCount >= 2, 'Both error and catch branches must preserve cached unlock status');

  // Fixed inverted condition (!selfIsInMembership && activeRoom.joined) and archived badge
  assert.equal(groupsUiSrc.includes('!selfIsInMembership && !activeRoom.joined'), false);
  assert.ok(groupsUiSrc.includes('<CampusGroupOverlays scope="chat"'));
  assert.ok(groupOverlaysSrc.includes("scope === 'chat'"));
  assert.ok(groupOverlaysSrc.includes('!selfIsInMembership && activeRoom.joined'));
  assert.ok(groupsUiSrc.includes(') : archived ? ('));
  assert.ok(groupsUiSrc.includes('募集終了 ·'));

  // Approval push routed via group_approved to targetUserId (applicant), not host
  assert.ok(groupSvcSrc.includes("eventType: 'group_approved'"));
  assert.ok(pushSrc.includes("eventType === 'group_approved'"));
});
