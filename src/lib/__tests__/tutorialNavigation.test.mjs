import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getTutorialChapterDirection } from '../tutorialTransitionMachine.ts';

test('tutorial chapter effect follows the actual chapter even while the step stays the same', () => {
  assert.equal(getTutorialChapterDirection(undefined, 0), null);
  assert.equal(getTutorialChapterDirection(1, 1), null);
  assert.equal(getTutorialChapterDirection(0, 4), 'forward');
  assert.equal(getTutorialChapterDirection(4, 1), 'back');

  const page = readFileSync(new URL('../../app/page.tsx', import.meta.url), 'utf8');
  const coach = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  assert.match(page, /<TutorialLiveCoachHud[\s\S]*?chapterIdx=\{activeChapter\}/);
  assert.match(coach, /getTutorialChapterDirection\(previousChapterRef\.current, chapterIdx\)/);
  assert.match(coach, /className="absolute inset-0 pointer-events-none tutorial-chapter-transition"/);
});

test('signup and replay share the mounted intro while device prompts wait for it to close', () => {
  const page = readFileSync(new URL('../../app/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /onComplete=\{\(\) => \{\s*setOnboarded\(true\);\s*requestTutorialIntro\('signup'\)/);
  assert.match(page, /onReplayTutorial=\{\(\) => requestTutorialIntro\('manual'\)\}/);
  assert.match(page, /if \(!onboarded \|\| !hydrated \|\| !tutorialIntroPending\) return;\s*const frame = window\.requestAnimationFrame/);
  assert.match(page, /if \(!onboarded \|\| tutorialIntroPending \|\| showTutorial \|\| tutorialLiveActive \|\| !isAdsEnabled\(\)\) return;/);
});

test('tutorial timetable recovery opens the local course without persisting practice actions', () => {
  const page = readFileSync(new URL('../../app/page.tsx', import.meta.url), 'utf8');
  const timetable = readFileSync(new URL('../../components/TimetableChapter.tsx', import.meta.url), 'utf8');
  assert.match(page, /if \(!tutorialLiveRef\.current && sessionUserId && remotePlanId\) \{\s*void addRemoteTimetableCourse/);
  assert.match(page, /if \(!tutorialLiveRef\.current && sessionUserId && UUID_RE\.test\(courseId\)\) \{\s*void updateRemoteTimetableCourse/);
  assert.match(page, /if \(!tutorialLiveRef\.current && sessionUserId && UUID_RE\.test\(courseId\)\) \{\s*void deleteRemoteTimetableCourse/);
  assert.match(timetable, /const courseId = current\.onAddCourse\([\s\S]*?setDetailCourseId\(courseId\)/);
});

test('tutorial overlay prevents input swallow, layout thrash, and chapter-change cancel', () => {
  const overlay = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  assert.match(overlay, /ev\.type === 'touchmove' && canTapTarget && el\.closest/);
  assert.match(overlay, /if \(stepTargetChanged\) \{[\s\S]*?cancelPopOut\(\)/);
  assert.match(overlay, /transform: `translate3d\(0, \$\{-clampedBottom\}px, 0\)`/);
  assert.doesNotMatch(overlay, /transition:\s*'bottom /);
});

test('tutorial spotlight layering, single-target pins, KomaTomo chrome dedup, and writable DM fallback stay intact', () => {
  const page = readFileSync(new URL('../../app/page.tsx', import.meta.url), 'utf8');
  const overlay = readFileSync(new URL('../../components/TutorialOverlay.tsx', import.meta.url), 'utf8');
  const koma = readFileSync(new URL('../../components/KomaTomoChapter.tsx', import.meta.url), 'utf8');
  const messages = readFileSync(new URL('../../components/MessagesChapter.tsx', import.meta.url), 'utf8');
  const timetable = readFileSync(new URL('../../components/TimetableChapter.tsx', import.meta.url), 'utf8');

  assert.match(overlay, /id="komanavi-tutorial-layer"[\s\S]*?z-\[500\]/);
  assert.match(overlay, /const modalRoot = document\.getElementById\('komanavi-modal-root'\)/);
  assert.match(koma, /const showTutorialTargets = !close;/);
  assert.match(koma, /<TutorialLiveCoachHud[\s\S]*?chapterIdx=\{4\}[\s\S]*?onRecoverStepContext=/);
  assert.match(messages, /if \(stepId === 'messages_meetup_pin'\)[\s\S]*?setDraftThread\(/);
  assert.match(messages, /if \(draftThread\.isTutorialDemo \|\| props\.tutorialActive\)/);
  assert.match(page, /isTutorialDemoDmThread\(staleTutorialRoom\)/);
  assert.match(timetable, /c\.id === firstTutorialCourseId \? 'tutorial-timetable-course' : undefined/);
});
