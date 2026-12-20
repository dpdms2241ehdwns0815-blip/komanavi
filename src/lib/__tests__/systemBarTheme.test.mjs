import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('resolveChapterSystemBarTheme matches each chapter edge color in Light and Dark mode', async () => {
  const { resolveChapterSystemBarTheme } = await import('../systemBarPalette.ts');

  // Light mode: splash & onboarding use --kn-bg (#F2F4F6) on both top and bottom
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: false, onboarded: false, splashActive: true, activeChapter: 0 }),
    { dark: false, topColor: '#F2F4F6', bottomColor: '#F2F4F6' }
  );
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: false, onboarded: false, splashActive: false, activeChapter: 0 }),
    { dark: false, topColor: '#F2F4F6', bottomColor: '#F2F4F6' }
  );

  // Light mode chapters: 0/1/4 have #F2F4F6 top, 2/3 have #FFFFFF top; all share #FFFFFF bottom nav bar
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: false, onboarded: true, splashActive: false, activeChapter: 0 }),
    { dark: false, topColor: '#F2F4F6', bottomColor: '#FFFFFF' }
  );
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: false, onboarded: true, splashActive: false, activeChapter: 1 }),
    { dark: false, topColor: '#F2F4F6', bottomColor: '#FFFFFF' }
  );
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: false, onboarded: true, splashActive: false, activeChapter: 2 }),
    { dark: false, topColor: '#FFFFFF', bottomColor: '#FFFFFF' }
  );
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: false, onboarded: true, splashActive: false, activeChapter: 3 }),
    { dark: false, topColor: '#FFFFFF', bottomColor: '#FFFFFF' }
  );
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: false, onboarded: true, splashActive: false, activeChapter: 4 }),
    { dark: false, topColor: '#FFFFFF', bottomColor: '#FFFFFF' }
  );

  // Dark mode chapters
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: true, onboarded: false, splashActive: false, activeChapter: 0 }),
    { dark: true, topColor: '#141720', bottomColor: '#141720' }
  );
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: true, onboarded: true, splashActive: false, activeChapter: 0 }),
    { dark: true, topColor: '#141720', bottomColor: '#181C26' }
  );
  assert.deepEqual(
    resolveChapterSystemBarTheme({ dark: true, onboarded: true, splashActive: false, activeChapter: 1 }),
    { dark: true, topColor: '#141720', bottomColor: '#181C26' }
  );
});

test('Android, iOS, and Next shell bridges wire per-chapter top/bottom system bar colors', () => {
  const mainActivity = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivity.includes('SplitSystemBarsDrawable'));
  assert.ok(mainActivity.includes('applySystemBarsTheme(boolean isDark, String topHex, String bottomHex)'));
  assert.ok(mainActivity.includes('ColorUtils.calculateLuminance(topColor)'));
  assert.ok(mainActivity.includes('ColorUtils.calculateLuminance(bottomColor)'));

  const permPlugin = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/AppPermissionsPlugin.java'),
    'utf8'
  );
  assert.ok(permPlugin.includes('call.getString("topColor")'));
  assert.ok(permPlugin.includes('call.getString("bottomColor")'));

  const appDelegate = fs.readFileSync(
    path.join(repoRoot, 'ios/App/App/AppDelegate.swift'),
    'utf8'
  );
  assert.ok(appDelegate.includes('bottomBarFillView'));
  assert.ok(appDelegate.includes('body["topColor"]'));
  assert.ok(appDelegate.includes('body["bottomColor"]'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  assert.ok(pageSrc.includes('resolveChapterSystemBarTheme'));
  assert.ok(pageSrc.includes('setBaseSystemBarTheme'));

  const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/app/globals.css'), 'utf8');
  assert.ok(cssSrc.includes('var(--kn-system-top-bg'));
  assert.ok(cssSrc.includes('var(--kn-system-bottom-bg'));
});

test('Screens and full-screen overlays declare matching system bar colors', () => {
  const onboardingSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/OnboardingView.tsx'),
    'utf8'
  );
  const searchSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/HomeSearchOverlay.tsx'),
    'utf8'
  );
  const openChatSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/koma/CampusGroupsAndOpenChat.tsx'),
    'utf8'
  );
  assert.ok(onboardingSrc.includes("authMode === 'login'"));
  assert.ok(onboardingSrc.includes('useSystemBarOverride'));
  assert.ok(searchSrc.includes('useSystemBarOverride'));
  assert.ok(!openChatSrc.includes("bottomColor: activeRoomWallpaper ? '#FFFFFF' : '#E8F3FF'"));
});
