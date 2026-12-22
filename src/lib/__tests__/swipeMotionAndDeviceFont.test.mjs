import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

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

const {
  PULL_MAX_PX,
  PULL_THRESHOLD_PX,
  classifySwipeVector,
  computeEdgeRubberBand,
  computeRubberBandPull,
  computeSpringSnapDuration,
  shouldArmPullToRefresh,
} = await import('../gesturePhysics.ts');

test('1. Pull-to-refresh rubber-band damping scales smoothly and fast downward flicks arm reliably', () => {
  assert.equal(computeRubberBandPull(0), 0);
  assert.equal(computeRubberBandPull(-20), 0);
  const mid = computeRubberBandPull(80);
  const deep = computeRubberBandPull(300);
  assert.ok(mid > 20 && mid < deep);
  assert.ok(deep < PULL_MAX_PX);
  // Slow pull crossing ~140px finger travel reliably passes PULL_THRESHOLD_PX
  assert.ok(computeRubberBandPull(140) >= PULL_THRESHOLD_PX);

  // Fast downward flick (~65px in 70ms -> avgVy ~0.93 px/ms) must arm even below 133px damped pull
  assert.equal(
    shouldArmPullToRefresh({
      effectiveDy: 65,
      dampedPx: computeRubberBandPull(65),
      elapsedMs: 70,
      peakVelocityY: 1.1,
      currentlyArmed: false,
    }),
    true
  );

  // Tiny jitter or slow short pull (<42px, slow) must NOT accidentally trigger refresh
  assert.equal(
    shouldArmPullToRefresh({
      effectiveDy: 30,
      dampedPx: computeRubberBandPull(30),
      elapsedMs: 220,
      peakVelocityY: 0.2,
      currentlyArmed: false,
    }),
    false
  );

  // Once armed via fast flick, holding still (>24px) keeps it armed until lift-off; pulling back up un-arms
  assert.equal(
    shouldArmPullToRefresh({
      effectiveDy: 55,
      dampedPx: computeRubberBandPull(55),
      elapsedMs: 650,
      peakVelocityY: 0,
      currentlyArmed: true,
    }),
    true
  );
  assert.equal(
    shouldArmPullToRefresh({
      effectiveDy: 12,
      dampedPx: computeRubberBandPull(12),
      elapsedMs: 400,
      peakVelocityY: 0,
      currentlyArmed: true,
    }),
    false
  );
});

test('2. Edge rubber-band and vector classifier preserve vertical scroll until horizontal intent is clear', () => {
  assert.equal(classifySwipeVector(4, 3, 10), 'pending');
  // Ambiguous diagonal motion belongs to scrolling; clear horizontal intent changes chapters.
  assert.equal(classifySwipeVector(11, 10, 10), 'vertical');
  assert.equal(classifySwipeVector(-12, 9, 10), 'vertical');
  assert.equal(classifySwipeVector(5, 16, 10), 'vertical');
  assert.equal(classifySwipeVector(15, 10, 10), 'vertical');
  assert.equal(classifySwipeVector(16, 10, 10), 'horizontal');
  assert.equal(classifySwipeVector(-16, 9, 10), 'horizontal');

  assert.ok(computeEdgeRubberBand(120, 64) > 0 && computeEdgeRubberBand(120, 64) < 64);
  assert.ok(computeEdgeRubberBand(-120, 64) < 0 && computeEdgeRubberBand(-120, 64) > -64);

  const slowDur = computeSpringSnapDuration(300, 0.1, 200, 340);
  const flickDur = computeSpringSnapDuration(180, 1.4, 200, 340);
  assert.ok(flickDur < slowDur && flickDur >= 200 && slowDur <= 340);
});

test('3. Pull-to-refresh uses zero-re-render compositor refs, native passive-false touch lock, and fast-swipe preservation', () => {
  const ptrSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/usePullToRefresh.tsx'), 'utf8');
  assert.ok(ptrSrc.includes('passive: false'), 'Native passive:false touchmove lock is required on WebView');
  assert.ok(ptrSrc.includes('active: atTopNow') && ptrSrc.includes('if (!st.active'), 'Pull-to-refresh must only start at the top and must not take over an existing scroll mid-gesture');
  assert.ok(ptrSrc.includes('cancelPull'), 'Horizontal swipes must cleanly cancel pending pulls');
  assert.ok(ptrSrc.includes('shouldArmPullToRefresh'), 'Pull-to-refresh must use fast-flick velocity arming');
  assert.ok(ptrSrc.includes('changedTouches'), 'Touch release must capture final fast-flick lift coordinates');
  assert.ok(ptrSrc.includes('moveRef.current('), 'Native touchmove listener must evaluate lock before checking st.lock === pull');
  assert.equal(/haptic|vibrate/i.test(ptrSrc), false, 'Pull-to-refresh must not trigger vibration/haptics');

  const homeSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(homeSrcParent, /<BoardOverlays\b/);
  const homeSrc = homeSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterMainView.tsx'), 'utf8')
    + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8')
    + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardSearchOverlay.tsx'), 'utf8');
  assert.ok(homeSrc.includes('homePull.contentRef') && homeSrc.includes('roomPull.contentRef'));
  assert.ok(homeSrc.includes('homePull.indicatorRef') && homeSrc.includes('roomPull.indicatorRef'));
  const homePtrIdx = homeSrc.indexOf('indicatorRef={homePull.indicatorRef}');
  const homeContentIdx = homeSrc.indexOf('ref={homePull.contentRef}');
  const homeHeaderIdx = homeSrc.indexOf('<AppHeader');
  assert.ok(homePtrIdx !== -1 && homeContentIdx > homePtrIdx && homeHeaderIdx > homeContentIdx, 'Home PullToRefresh pulls from very top including AppHeader');

  const komaSrc = fs.readFileSync(path.join(repoRoot, 'src/components/koma/KomaTomoCommunityView.tsx'), 'utf8');
  const komaPtrIdx = komaSrc.lastIndexOf('indicatorRef={komaPull.indicatorRef}');
  const komaContentIdx = komaSrc.lastIndexOf('ref={komaPull.contentRef}');
  const komaHeaderIdx = komaSrc.indexOf("renderCommunityChrome(komaMainView, undefined, 'header')");
  assert.ok(komaPtrIdx !== -1 && komaContentIdx > komaPtrIdx && komaHeaderIdx > komaContentIdx, 'KomaTomo PullToRefresh must pull from very top including AppHeader');
});

test('4. Android device font bridge and Noto Sans UI/logo overrides stay wired', () => {
  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  const sansLine = cssSrc.match(/--font-sans:\s*([^;]+);/)?.[1] ?? '';
  assert.ok(sansLine.includes('Noto Sans JP Variable'), 'Noto Sans JP must be the default app font');
  assert.equal(sansLine.includes('Hiragino'), false, 'Hardcoded Gothic fonts must not override smartphone system font');
  assert.equal(sansLine.includes('Yu Gothic'), false, 'Hardcoded Gothic fonts must not override smartphone system font');
  assert.ok(cssSrc.includes('html[data-native-platform="android"]'));
  assert.match(cssSrc, /html, body, body \*:not\(\.kn-logo-title\):not\(\.kn-logo-title \*\)\s*\{\s*font-family: "Noto Sans JP Variable", sans-serif !important;/);
  assert.match(cssSrc, /\.kn-logo-title\s*\{\s*font-family: "Noto Sans JP Variable", sans-serif !important;\s*font-weight: 700 !important;/);

  const tailwindSrc = fs.readFileSync(path.join(repoRoot, 'tailwind.config.ts'), 'utf8');
  assert.ok(tailwindSrc.includes('var(--kn-device-font, system-ui)'));

  const constantsSrc = fs.readFileSync(path.join(repoRoot, 'src/data/constants.ts'), 'utf8');
  assert.equal(constantsSrc.includes('Noto Sans JP'), false);
  assert.equal(constantsSrc.includes('Hiragino'), false);

  const mainActivity = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivity.includes('DeviceFontPlugin.class'));
  assert.ok(mainActivity.includes('OVER_SCROLL_NEVER'));
  assert.ok(mainActivity.includes('setSansSerifFontFamily("sans-serif")'));
  assert.ok(mainActivity.includes('tryServeStagedDeviceFont'), 'Must serve staged Galaxy/OEM fonts with explicit MIME headers');
  assert.ok(mainActivity.includes('"font/ttf"') && mainActivity.includes('"font/otf"'), 'WebResourceResponse must include explicit font/ttf and font/otf MIME types');

  const fontPlugin = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/DeviceFontPlugin.java'),
    'utf8'
  );
  assert.ok(fontPlugin.includes('TextRunShaper.shapeTextRun'));
  assert.ok(fontPlugin.includes('@CapacitorPlugin(name = "DeviceFont")'));
  assert.ok(fontPlugin.includes('font.getBuffer()'), 'Must extract Font ByteBuffer for FlipFont / asset-backed Galaxy fonts');
  assert.ok(fontPlugin.includes('extractStandaloneFromTtc'), 'Must unwrap TTC collections into standalone TTF/OTF');
  assert.ok(fontPlugin.includes('tryResolveSamsungFlipFont'), 'Must support Samsung FlipFont settings/APK fallback');
  assert.ok(fontPlugin.includes('flip_font_fontpath'), 'Must check direct Samsung flip_font_fontpath when present');
  for (const field of ['available', 'source', 'flipFontName', 'sansLoc', 'resolvedPath', 'reason']) {
    assert.ok(fontPlugin.includes(`"${field}"`), `Native font diagnostics must include ${field}`);
  }
  assert.ok(fontPlugin.includes('/data/app_fonts/0/sans.loc'));
  assert.ok(fontPlugin.includes('getInstalledApplications(0)'));
  assert.ok(fontPlugin.includes('device-font'));
  assert.ok(fontPlugin.includes('getDeviceFontDataUrl'), 'Must expose data-URL fallback for WebView font loading');
  assert.equal(
    /startsWith\("noto ?serif"\)/.test(fontPlugin),
    false,
    'Serif/Mincho system fonts (Noto Serif CJK) must never be rejected as stock defaults'
  );

  const nativeFontTs = fs.readFileSync(path.join(repoRoot, 'src/lib/nativeDeviceFont.ts'), 'utf8');
  assert.ok(nativeFontTs.includes('Capacitor.convertFileSrc'));
  assert.ok(nativeFontTs.includes('/_koma_device_font_/'));
  assert.ok(nativeFontTs.includes('Noto Sans JP Variable') && nativeFontTs.includes('.kn-logo-title'));
  assert.ok(nativeFontTs.includes('html, body, body *') && nativeFontTs.includes('!important'));
  assert.ok(nativeFontTs.includes('syncAndroidDeviceSystemFont'));
  assert.ok(nativeFontTs.includes('getDeviceFontDataUrl'));
  assert.ok(nativeFontTs.includes('MAX_EMPTY_RESULT_RETRIES'), 'Must retry the native probe when cold start resolves no device font');
  assert.ok(nativeFontTs.includes('[KomaNaviDeviceFont]'), 'Must log resolution diagnostics for APK debugging');
  assert.ok(nativeFontTs.includes('fontFaceLoads') && nativeFontTs.includes('resolvedPath'));
  assert.equal(
    /rebuiltRules\.push\(buildFontFaceRuleFromSrc\(spec,\s*Capacitor\.convertFileSrc/.test(nativeFontTs),
    false,
    'Fallback must keep the same-origin bridge URL instead of the _capacitor_file_ URL'
  );

  const messagesSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesInboxList.tsx'), 'utf8');
  assert.ok(
    messagesSrc.includes('[@media(hover:hover)and(pointer:fine)]:hover:bg-[var(--kn-surface-subtle)]'),
    'Message list rows must gate hover background behind pointer:fine so mobile touch never stays sticky gray'
  );
});

test('5. Timetable remote persistence resolves missing planIds, sanitizes constraints, and recovers cleanly', () => {
  const svcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const courseSvcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/timetableCourseService.ts'), 'utf8');
  assert.ok(svcSrc.includes("export * from '@/lib/komanavi/timetableCourseService'"));
  assert.ok(courseSvcSrc.includes('sanitizeRemoteCoursePayload'), 'Must normalize day/period/credits/colorIdx/grade/absences before SQL save');
  assert.ok(courseSvcSrc.includes("error.code === '23503'"), 'ensureRemoteTimetablePlanId must bootstrap missing profile FK cleanly');
  assert.ok(
    courseSvcSrc.includes(".from('timetable_items').delete().eq('plan_id', activePlanId)"),
    'replaceRemoteTimetablePlanAtomic must include direct authenticated RLS fallback if RPC fails'
  );

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const timetableActionsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useTimetableActions.ts'), 'utf8');
  assert.ok(pageSrc.includes('useTimetableActions('));
  const replaceIdx = timetableActionsSrc.indexOf('const handleReplaceActivePlanCourses');
  const addSingleIdx = timetableActionsSrc.indexOf('const handleAddSingleCourse');
  assert.ok(replaceIdx !== -1 && addSingleIdx !== -1);
  assert.ok(
    timetableActionsSrc.slice(addSingleIdx, replaceIdx).includes('ensureRemoteTimetablePlanId'),
    'handleAddSingleCourse must ensure remote planId when Plan B/C or initial planId is absent'
  );
  assert.ok(
    timetableActionsSrc.slice(replaceIdx, replaceIdx + 2400).includes('ensureRemoteTimetablePlanId'),
    'handleReplaceActivePlanCourses must ensure remote planId before failing on missing remotePlanIds'
  );
});
