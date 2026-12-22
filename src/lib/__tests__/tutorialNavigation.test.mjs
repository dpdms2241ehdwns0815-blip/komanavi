import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readPageMainViewSource } from './pageMainViewSource.mjs';
import { getTutorialChapterDirection } from '../tutorialTransitionMachine.ts';

test('tutorial chapter effect follows the actual chapter even while the step stays the same', () => {
  assert.equal(getTutorialChapterDirection(undefined, 0), null);
  assert.equal(getTutorialChapterDirection(1, 1), null);
  assert.equal(getTutorialChapterDirection(0, 4), 'forward');
  assert.equal(getTutorialChapterDirection(4, 1), 'back');

  const page = readPageMainViewSource() + readFileSync(new URL('../../components/home/HomePageContent.tsx', import.meta.url), 'utf8');
  const overlays = readFileSync(new URL('../../components/AppOverlaysHost.tsx', import.meta.url), 'utf8');
  const coach = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  assert.match(page, /<AppOverlaysHost/);
  assert.match(overlays, /<TutorialLiveCoachHud[\s\S]*?chapterIdx=\{activeChapter\}/);
  assert.match(coach, /getTutorialChapterDirection\(previousChapterRef\.current, chapterIdx\)/);
  assert.match(coach, /className="absolute inset-0 pointer-events-none tutorial-chapter-transition"/);
});

test('signup and replay share the mounted intro while device prompts wait for it to close', () => {
  const page = readPageMainViewSource() + readFileSync(new URL('../../components/home/HomePageContent.tsx', import.meta.url), 'utf8');
  const tutorialFlow = readFileSync(new URL('../../components/useTutorialFlow.ts', import.meta.url), 'utf8');
  const overlays = readFileSync(new URL('../../components/AppOverlaysHost.tsx', import.meta.url), 'utf8');
  const authHook = readFileSync(new URL('../../hooks/useAuthSession.ts', import.meta.url), 'utf8');
  assert.match(page, /onComplete: handleOnboardingComplete,/);
  assert.match(authHook, /const handleOnboardingComplete = useCallback\(\(\) => \{[\s\S]*?p\.setOnboarded\(true\);\s*p\.requestTutorialIntro\('signup'\)/);
  assert.match(page, /<AppOverlaysHost/);
  assert.match(overlays, /onReplayTutorial=\{\(\) => requestTutorialIntro\('manual'\)\}/);
  assert.match(page, /tutorialIntroPending[\s\S]*?\} = useTutorialFlow\(/);
  assert.match(tutorialFlow, /if \(!onboarded \|\| !hydrated \|\| !tutorialIntroPending\) return;\s*const frame = window\.requestAnimationFrame/);
  assert.match(page, /if \(!onboarded \|\| tutorialIntroPending \|\| showTutorial \|\| tutorialLiveActive \|\| !isAdsEnabled\(\)\) return;/);
});

test('tutorial timetable recovery opens the local course without persisting practice actions', () => {
  const page = readPageMainViewSource() + readFileSync(new URL('../../components/home/HomePageContent.tsx', import.meta.url), 'utf8');
  const timetableActions = readFileSync(new URL('../../hooks/useTimetableActions.ts', import.meta.url), 'utf8');
  const timetable = readFileSync(new URL('../../components/TimetableChapter.tsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../../components/timetable/TimetableChapterLayout.tsx', import.meta.url), 'utf8');
  assert.match(page, /useTimetableActions\(/);
  assert.match(timetableActions, /if \(!curTutorialLiveRef\.current && curSessionUserId && remotePlanId\) \{\s*syncCreatedCourse\(remotePlanId\);/);
  assert.match(timetableActions, /if \(!curTutorialLiveRef\.current && curSessionUserId && UUID_RE\.test\(courseId\)\) \{\s*void updateRemoteTimetableCourse/);
  assert.match(timetableActions, /if \(!curTutorialLiveRef\.current && curSessionUserId && isSupabaseConfigured\) \{[\s\S]*?deleteRemoteTimetableCourse/);
  assert.match(timetable, /const courseId = current\.onAddCourse\([\s\S]*?setDetailCourseId\(courseId\)/);
});

test('tutorial overlay prevents input swallow, layout thrash, and chapter-change cancel', () => {
  const overlay = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  const renderer = readFileSync(new URL('../../components/tutorial/TutorialStepRenderer.tsx', import.meta.url), 'utf8');
  assert.match(overlay, /ev\.type === 'touchmove' && canTapTarget && el\.closest/);
  assert.match(overlay, /if \(stepTargetChanged\) \{[\s\S]*?cancelPopOut\(\)/);
  assert.match(renderer, /transform: `translate3d\(0, \$\{-clampedBottom\}px, 0\)`/);
  assert.doesNotMatch(renderer, /transition:\s*'bottom /);
});

test('tutorial spotlight layering, single-target pins, KomaTomo chrome dedup, and writable DM fallback stay intact', () => {
  const page = readPageMainViewSource() + readFileSync(new URL('../../components/home/HomePageContent.tsx', import.meta.url), 'utf8');
  const workspaceSync = readFileSync(new URL('../../hooks/useKomaSync.ts', import.meta.url), 'utf8');
  const overlay = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  const komaParent = readFileSync(new URL('../../components/KomaTomoChapter.tsx', import.meta.url), 'utf8');
  assert.match(komaParent, /<KomaTomoOverlays\b/);
  const koma = komaParent + '\n' + readFileSync(new URL('../../components/koma/KomaTomoOverlays.tsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../../components/koma/useKomaTomoCommunityNavigation.tsx', import.meta.url), 'utf8');
  const messages = readFileSync(new URL('../../components/MessagesChapter.tsx', import.meta.url), 'utf8');
  const timetable = readFileSync(new URL('../../components/TimetableChapter.tsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../../components/timetable/TimetableChapterLayout.tsx', import.meta.url), 'utf8');
  const timetableGrid = readFileSync(new URL('../../components/timetable/TimetableMainGrid.tsx', import.meta.url), 'utf8');

  assert.match(overlay, /id="komanavi-tutorial-layer"[\s\S]*?z-\[500\]/);
  assert.match(overlay, /const modalRoot = document\.getElementById\('komanavi-modal-root'\)/);
  assert.match(koma, /const showTutorialTargets = !close;/);
  assert.match(koma, /<TutorialLiveCoachHud[\s\S]*?chapterIdx=\{4\}[\s\S]*?onRecoverStepContext=/);
  assert.match(messages, /if \(stepId === 'messages_meetup_pin'\)[\s\S]*?setDraftThread\(/);
  assert.match(messages, /if \(draftThread\.isTutorialDemo \|\| props\.tutorialActive\)/);
  assert.match(page, /useWorkspaceSync\(/);
  assert.match(workspaceSync, /isTutorialDemoDmThread\(staleTutorialRoom\)/);
  assert.match(timetable, /<TimetableMainGrid[\s\S]*?firstTutorialCourseId=\{firstTutorialCourseId\}/);
  assert.match(timetableGrid, /c\.id === firstTutorialCourseId \? 'tutorial-timetable-course' : undefined/);
});

test('tutorial preserves smooth chapter slide, delayed cross-chapter recovery, 3-tab targets, and 120Hz rect stability', () => {
  const swipe = readFileSync(new URL('../../hooks/useChapterSwipe.ts', import.meta.url), 'utf8');
  const page = readPageMainViewSource() + readFileSync(new URL('../../components/home/HomePageContent.tsx', import.meta.url), 'utf8');
  const overlays = readFileSync(new URL('../../components/AppOverlaysHost.tsx', import.meta.url), 'utf8');
  const workspaceSync = readFileSync(new URL('../../hooks/useKomaSync.ts', import.meta.url), 'utf8');
  const overlay = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  const renderer = readFileSync(new URL('../../components/tutorial/TutorialStepRenderer.tsx', import.meta.url), 'utf8');
  const timetableParent = readFileSync(new URL('../../components/TimetableChapter.tsx', import.meta.url), 'utf8');
  const timetableOverlays = readFileSync(new URL('../../components/timetable/TimetableOverlays.tsx', import.meta.url), 'utf8');
  const courseDetail = readFileSync(new URL('../../components/timetable/CourseDetailOverlay.tsx', import.meta.url), 'utf8');
  assert.match(timetableParent, /<TimetableOverlays\b/);
  assert.match(timetableOverlays, /<CourseDetailOverlay\b/);
  const timetable = `${timetableParent}\n${timetableOverlays}\n${courseDetail}`;
  const meta = readFileSync(new URL('../../data/tutorialStepMeta.ts', import.meta.url), 'utf8');

  // Chapter track must stay animated during tutorial instead of instant teleport
  assert.doesNotMatch(swipe, /snapTrack\(clamped,\s*!tutorialLiveRef\.current/);
  assert.match(swipe, /snapTrack\(clamped,\s*true,\s*effectiveDur\)/);

  // Cross-chapter recovery waits for the slide to finish visibly
  assert.match(overlays, /delayMs:\s*chapterChanged \? 380 : 0/);

  // 3-tab Course Detail targets stay synchronized across meta, TimetableChapter, and TutorialOverlay
  assert.match(meta, /id: 'past_exam_ai'[\s\S]*?targetId: 'tutorial-detail-tab-ai'/);
  assert.match(meta, /id: 'professor_pentagon'[\s\S]*?targetId: 'tutorial-detail-tab-reviews'/);
  assert.match(timetable, /tutorialTarget: 'tutorial-detail-tab-ai'/);
  assert.match(timetable, /tutorialTarget: 'tutorial-detail-tab-reviews'/);

  // Smooth spotlight focus scrim, chapter arrival pill, stable HUD dock, and 120Hz time-based stability
  assert.match(overlay, /tutorial-chapter-pill/);
  assert.match(renderer, /tutorial-spot-leave/);
  assert.match(renderer, /key="tutorial-hud-dock"/);
  assert.match(overlay, /motionStartedAt/);

  // Real dark scrim panel (never invalid Tailwind /24), boxRef click safety (never aborted by rect changes),
  // per-subaction scrim/ring keys, sub-target aware recovery, and tutorial-safe remote sync guards
  assert.match(renderer, /tutorial-scrim-panel/);
  assert.doesNotMatch(renderer, /bg-\[#191F28\]\/24/);
  assert.match(renderer, /key=\{`scrim:\$\{step\.id\}:\$\{displayedSubIdx\}:\$\{activeTargetId\}`\}/);
  assert.match(renderer, /key=\{`spot:\$\{step\.id\}:\$\{displayedSubIdx\}:\$\{activeTargetId\}`\}/);
  assert.match(overlay, /boxRef\.current = box/);
  assert.match(renderer, /onRecoverStepContext\(step\.id, activeTargetId\)/);
  assert.match(timetable, /targetId === 'tutorial-prof-profile-btn'/);
  assert.match(page, /useWorkspaceSync\(/);
  assert.match(workspaceSync, /if \((?:p\.|cur\.|afterMig\.)?tutorialLiveRef\.current\) \{\s*(?:p\.|cur\.|afterMig\.)?tutorialDeferredSyncRef\.current = true;/);
});

test('tutorial step advance, prev, recovery, and completion preserve TutorialLiveCoachHud and reset subIdx cleanly', () => {
  const overlayNav = readFileSync(new URL('../overlayNavigation.ts', import.meta.url), 'utf8');
  const overlay = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  const overlaysHost = readFileSync(new URL('../../components/AppOverlaysHost.tsx', import.meta.url), 'utf8');
  const tutorialFlow = readFileSync(new URL('../../components/useTutorialFlow.ts', import.meta.url), 'utf8');
  const komaOverlays = readFileSync(new URL('../../components/koma/KomaTomoOverlays.tsx', import.meta.url), 'utf8');
  const timetableEvents = readFileSync(new URL('../../components/timetable/useTimetableTutorialEvents.ts', import.meta.url), 'utf8');

  // TutorialLiveCoachHud must tag its overlay lock and closeAllOverlays must honor excludeTags + re-entrancy guard
  assert.match(overlayNav, /closeAllOverlays\(options\?:\s*\{\s*excludeTags\?:\s*string\[\]\s*\}\)/);
  assert.match(overlayNav, /if \(closingAllDepth > 0\) return;/);
  assert.match(overlay, /useOverlayLock\(true,\s*onSkip,\s*\{\s*blockSwipe:\s*false,\s*tag:\s*'tutorial-hud'\s*\}\)/);
  assert.match(overlaysHost, /closeAllOverlays\(\{\s*excludeTags:\s*\['tutorial-hud'\]\s*\}\)/);
  assert.match(tutorialFlow, /closeAllOverlays\(\{\s*excludeTags:\s*\['tutorial-hud'\]\s*\}\)/);
  assert.match(komaOverlays, /closeAllOverlays\(\{\s*excludeTags:\s*\['tutorial-hud'\]\s*\}\)/);

  // Returning to a previously visited step must reset position.subIdx to 0 so 操作 2/2 never resurrects
  assert.match(overlay, /if \(position\.stepIdx !== stepIdx\) \{\s*setPosition\(\{ stepIdx, subIdx: 0 \}\);/);
  assert.match(overlay, /autoRecoveredKeyRef\.current = null;/);

  // Timetable import recovery matches actual step id 'timetable_import'
  assert.match(timetableEvents, /stepId === 'timetable_import'/);
});

test('tablet nav rail exposes tutorial anchors, auto-expands KomaTomo submenu, and avoids render-time style reads', () => {
  const rail = readFileSync(new URL('../../components/layout/TabletNavRail.tsx', import.meta.url), 'utf8');
  const komaOverlays = readFileSync(new URL('../../components/koma/KomaTomoOverlays.tsx', import.meta.url), 'utf8');
  const komaFilter = readFileSync(new URL('../../components/koma/KomaTomoFilterOverlay.tsx', import.meta.url), 'utf8');
  const timetableEvents = readFileSync(new URL('../../components/timetable/useTimetableTutorialEvents.ts', import.meta.url), 'utf8');
  const renderer = readFileSync(new URL('../../components/tutorial/TutorialStepRenderer.tsx', import.meta.url), 'utf8');
  const overlay = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');

  assert.match(rail, /tutorial-komatomo-entry/);
  assert.match(rail, /tutorial-koma-tab-groups/);
  assert.match(rail, /tutorial-koma-tab-feed/);
  assert.match(rail, /tutorial-koma-profile-btn/);
  assert.match(rail, /stepId\.startsWith\('koma_tour_'\)/);

  assert.match(komaOverlays, /dispatchKomaMyProfileOpen\(false\)/);
  assert.match(komaOverlays, /setKomaTourStepIdx\(0\)/);
  assert.match(komaFilter, /setKomaTourCloseModalsSeq/);

  assert.match(timetableEvents, /TUT-DEMO-101/);
  assert.doesNotMatch(renderer, /getComputedStyle\(document\.documentElement\)/);
  assert.match(renderer, /isLeftRailTarget/);
  assert.match(overlay, /safeAreaInsets/);

  // Regression guards for stuck KomaTomo modals and phantom spotlight rings over dialogs
  const komaChapter = readFileSync(new URL('../../components/KomaTomoChapter.tsx', import.meta.url), 'utf8');
  const cvStart = komaChapter.indexOf('const communityValues = {');
  assert.ok(cvStart >= 0, 'communityValues must exist in KomaTomoChapter.tsx');
  assert.match(komaChapter.slice(cvStart), /\bkomaTourCloseModalsSeq\s*,/);
  assert.match(overlay, /elementsFromPoint/);
  assert.match(renderer, /phase === 'prompt' && box && placementReady && !hasMoreDialogueBeats/);
  assert.match(renderer, /step\.subActions\.length > 1/);
});
