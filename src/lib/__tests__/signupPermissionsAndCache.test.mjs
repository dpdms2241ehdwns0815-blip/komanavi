import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

test('AndroidManifest declares scoped permissions and disables broad storage/media access', () => {
  const manifest = fs.readFileSync(path.join(repoRoot, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:allowBackup="false"/);
  for (const perm of [
    'POST_NOTIFICATIONS',
    'ACCESS_FINE_LOCATION',
    'ACCESS_COARSE_LOCATION',
    'CAMERA',
  ]) {
    assert.ok(manifest.includes(perm), `AndroidManifest.xml must declare ${perm}`);
  }
  assert.equal(manifest.includes('android.permission.READ_MEDIA_IMAGES'), false, 'System Photo Picker is used: no broad READ_MEDIA_IMAGES');
  assert.equal(manifest.includes('android.permission.READ_MEDIA_VIDEO'), false, 'System Photo Picker is used: no broad READ_MEDIA_VIDEO');
  assert.equal(manifest.includes('android.permission.READ_MEDIA_VISUAL_USER_SELECTED'), false, 'System Photo Picker is used: no READ_MEDIA_VISUAL_USER_SELECTED');
  assert.match(manifest, /<uses-permission android:name="android.permission\.RECORD_AUDIO" \/>/);
  assert.equal(manifest.includes('android.permission.READ_EXTERNAL_STORAGE'), false, 'System Photo Picker is used: no legacy READ_EXTERNAL_STORAGE');
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.equal(manifest.includes('WRITE_EXTERNAL_STORAGE'), false, 'Legacy external storage write access is not used');
  assert.match(manifest, /com\.google\.firebase\.messaging\.default_notification_channel_id/);
  assert.match(manifest, /android:value="komanavi_default"/);
});

test('MainActivity registers AppPermissionsPlugin without SafePushNotificationsPlugin guard, creates komanavi_default channel, and clears stale APK cache', () => {
  const mainActivity = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  const clearCacheIdx = mainActivity.indexOf('clearStaleCacheOnApkUpdate();');
  const ensureChanIdx = mainActivity.indexOf('ensureDefaultNotificationChannel();');
  const appPermIdx = mainActivity.indexOf('this.initialPlugins.add(AppPermissionsPlugin.class)');
  const superCreateIdx = mainActivity.indexOf('super.onCreate(savedInstanceState)');
  assert.ok(clearCacheIdx !== -1 && clearCacheIdx < superCreateIdx, 'clearStaleCacheOnApkUpdate must run before super.onCreate');
  assert.ok(ensureChanIdx !== -1 && ensureChanIdx < superCreateIdx, 'ensureDefaultNotificationChannel must run before super.onCreate');
  assert.match(mainActivity, /"komanavi_default"/);
  assert.match(mainActivity, /NotificationManager\.IMPORTANCE_HIGH/);
  assert.equal(mainActivity.includes('SafePushNotificationsPlugin'), false, 'SafePushNotificationsPlugin guard must be removed once google-services.json is configured');
  assert.ok(appPermIdx !== -1 && appPermIdx < superCreateIdx, 'AppPermissionsPlugin must be queued in initialPlugins before super.onCreate');
  assert.match(mainActivity, /PluginPermStates/);
  assert.match(mainActivity, /deleteRecursively/);

  const nextConfig = fs.readFileSync(path.join(repoRoot, 'next.config.ts'), 'utf8');
  assert.match(nextConfig, /PHASE_DEVELOPMENT_SERVER/);
  assert.match(nextConfig, /\.next-dev/);
});

test('AppPermissionsPlugin and OnboardingView Step 4 auto-request all required signup permissions', () => {
  const plugin = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/AppPermissionsPlugin.java'),
    'utf8'
  );
  assert.match(plugin, /@CapacitorPlugin\(name = "AppPermissions"\)/);
  assert.match(plugin, /public void checkAll\(/);
  assert.match(plugin, /public void requestAll\(/);
  assert.match(plugin, /public void requestPermission\(/);
  assert.match(plugin, /public void openAppSettings\(/);

  const onboarding = fs.readFileSync(path.join(repoRoot, 'src/components/OnboardingView.tsx'), 'utf8');
  assert.match(onboarding, /requestAllSignupPermissions\(\)/);
  for (const key of ["key: 'push'", "key: 'storage'", "key: 'location'", "key: 'camera'", "key: 'microphone'"]) {
    assert.ok(onboarding.includes(key), `OnboardingView Step 4 must expose ${key}`);
  }
});

test('native permission helpers check and request safely in non-native environments without throwing', async () => {
  const nativeMod = await import('../nativePermissions.ts');
  const initial = await nativeMod.checkRealOsPermissions();
  assert.equal(initial.calendar, 'granted');
  assert.equal(typeof initial.push, 'string');
  assert.equal(typeof initial.storage, 'string');

  const requested = await nativeMod.requestAllSignupPermissions();
  assert.equal(requested.calendar, 'granted');
  assert.equal(typeof requested.location, 'string');

  const pwaMod = fs.readFileSync(path.join(repoRoot, 'src/lib/pwaRegister.ts'), 'utf8');
  assert.match(pwaMod, /Capacitor\.isNativePlatform\(\)/);
  assert.match(pwaMod, /komanavi-shell/);
});
