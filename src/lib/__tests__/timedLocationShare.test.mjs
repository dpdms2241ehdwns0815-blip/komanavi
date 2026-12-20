import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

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

const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('timedLocationShare helpers clamp durations and format remaining time accurately', async () => {
  const mod = await import('../timedLocationShare.ts');
  assert.equal(mod.clampTimedLocationDuration(15), 30);
  assert.equal(mod.clampTimedLocationDuration(30), 30);
  assert.equal(mod.clampTimedLocationDuration(60), 60);
  assert.equal(mod.clampTimedLocationDuration(180), 180);
  assert.equal(mod.clampTimedLocationDuration(999), 180);

  const now = 1_700_000_000_000;
  assert.equal(mod.computeTimedLocationRemainingMs(now + 45 * 60_000, now), 45 * 60_000);
  assert.equal(mod.computeTimedLocationRemainingMs(now - 1000, now), 0);
  assert.equal(mod.formatTimedLocationRemaining(now + 25 * 60_000, now), '残り25分');
  assert.equal(mod.formatTimedLocationRemaining(now + 60 * 60_000, now), '残り1時間');
  assert.equal(mod.formatTimedLocationRemaining(now + 85 * 60_000, now), '残り1時間25分');
  assert.equal(mod.formatTimedLocationRemaining(now - 500, now), '終了');

  assert.equal(mod.isTimedLocationActive({ active: true, expiresAtMs: now + 60_000 }, now), true);
  assert.equal(mod.isTimedLocationActive({ active: true, expiresAtMs: now - 1 }, now), false);
  assert.equal(mod.isTimedLocationActive({ active: false, expiresAtMs: now + 60_000 }, now), false);
});

test('Android manifest & native classes declare FOREGROUND_SERVICE_LOCATION without ACCESS_BACKGROUND_LOCATION', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const mainActivity = read('android/app/src/main/java/jp/komanavi/app/MainActivity.java');
  const service = read('android/app/src/main/java/jp/komanavi/app/TimedLocationShareService.java');
  const plugin = read('android/app/src/main/java/jp/komanavi/app/TimedLocationSharePlugin.java');

  assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE"'));
  assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE_LOCATION"'));
  assert.equal(manifest.includes('ACCESS_BACKGROUND_LOCATION'), false);
  assert.ok(manifest.includes('android:name=".TimedLocationShareService"'));
  assert.ok(manifest.includes('android:foregroundServiceType="location"'));

  assert.ok(mainActivity.includes('TimedLocationSharePlugin.class'));
  assert.ok(service.includes('FOREGROUND_SERVICE_TYPE_LOCATION'));
  assert.ok(service.includes('共有を停止'));
  assert.ok(service.includes('ACTION_STOP'));
  assert.ok(service.includes('isWithinCampusRadius'));
  assert.ok(plugin.includes('@CapacitorPlugin(name = "TimedLocationShare")'));
});

test('MapChapter, MyPageOverlay, and page.tsx share TimedLocationShareModal, Prominent Disclosure, and cleanup on logout/stop', () => {
  const map = read('src/components/MapChapter.tsx') + read('src/components/map/MapChapterView.tsx');
  const myPage = read('src/components/MyPageOverlay.tsx');
  const modal = read('src/components/map/TimedLocationShareModal.tsx');
  const controller = read('src/hooks/useTimedLocationShareController.ts');
  const cleanupHook = read('src/hooks/useAccountCleanup.ts');
  const mapActions = read('src/hooks/useMapActions.ts');
  const page = readPageMainViewSource() + read('src/components/home/HomePageContent.tsx');

  assert.ok(modal.includes('時間指定で位置を共有'));
  assert.ok(modal.includes('通知バーに表示され'));
  assert.ok(modal.includes('位置を共有する'));
  assert.ok(controller.includes('subscribeTimedLocationShareState'));
  assert.ok(controller.includes('startTimedLocationShare'));
  assert.ok(map.includes('!timedShareActiveRef.current'));
  assert.ok(map.includes('useTimedLocationShareController'));
  assert.ok(map.includes('TimedLocationShareModal'));
  assert.ok(myPage.includes('useTimedLocationShareController'));
  assert.ok(myPage.includes('TimedLocationShareModal'));
  assert.ok(myPage.includes('TimedLocationControlPopup'));
  assert.ok(myPage.includes('timed.handleLocationSwitchPress'));
  assert.equal(/var\(--kn-[^)]+\)\/\d+|transition-all|backdrop-blur|backdrop-filter/.test(map), false);
  assert.equal(/var\(--kn-[^)]+\)\/\d+|transition-all|backdrop-blur|backdrop-filter/.test(modal), false);

  assert.ok(page.includes('useProfileAndMapActions('));
  assert.ok(mapActions.includes("stopTimedLocationShare('user_stopped')"));
  assert.ok(page.includes('useAccountSessionBootstrap('));
  assert.ok(read('src/hooks/useAccountSessionBootstrap.ts').includes('useAccountCleanup('));
  assert.ok(cleanupHook.includes("stopTimedLocationShare('logout')"));
  assert.ok(cleanupHook.includes("stopTimedLocationShare('account_delete')"));

  const legal = read('src/data/legalDocuments.ts');
  assert.ok(legal.includes('FOREGROUND_SERVICE_LOCATION'));
  assert.ok(legal.includes('30分・1時間・3時間'));
  assert.ok(legal.includes('共有を停止'));
  assert.ok(legal.includes('ACCESS_BACKGROUND_LOCATION'));
});
