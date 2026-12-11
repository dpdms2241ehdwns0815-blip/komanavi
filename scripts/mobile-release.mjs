import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const requestedMode = process.argv[2] || 'check';
const mode = requestedMode === '--prepare-only' ? 'prepare-release' : requestedMode;

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function readText(rel) {
  return exists(rel) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '';
}

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, {
    stdio: 'inherit',
    cwd: ROOT,
    env: process.env,
  });
}

function checkStoreReadiness() {
  const issues = [];
  const warnings = [];

  if (!exists('android/app/src/main/AndroidManifest.xml')) {
    issues.push('android/app/src/main/AndroidManifest.xml is missing.');
  } else {
    const manifest = readText('android/app/src/main/AndroidManifest.xml');
    if (manifest.includes('ACCESS_BACKGROUND_LOCATION')) {
      warnings.push('AndroidManifest still declares ACCESS_BACKGROUND_LOCATION.');
    }
  }

  if (!exists('ios/App/App/Info.plist')) {
    issues.push('ios/App/App/Info.plist is missing (run `npx cap add ios`).');
  } else {
    const plist = readText('ios/App/App/Info.plist');
    if (plist.includes('ca-app-pub-')) {
      warnings.push('ios/App/App/Info.plist still contains a ca-app-pub AdMob ID.');
    }
  }

  if (!exists('android/app/google-services.json')) {
    warnings.push('android/app/google-services.json not placed yet (FCM push notifications stay disabled in Android builds until added).');
  } else {
    try {
      const gs = JSON.parse(readText('android/app/google-services.json'));
      const pkgs = Array.isArray(gs?.client)
        ? gs.client.map((c) => c?.client_info?.android_client_info?.package_name).filter(Boolean)
        : [];
      const hasQaGoogleServices = exists('android/app/src/qa/google-services.json') || pkgs.includes('jp.komanavi.app.qa');
      if (!hasQaGoogleServices) {
        warnings.push(
          'QA flavor package `jp.komanavi.app.qa` lacks Firebase config (`android/app/src/qa/google-services.json` missing and absent from google-services.json); remote FCM push is disabled on QA APKs while enabled on Prod (`jp.komanavi.app`).'
        );
      } else if (exists('android/app/src/qa/google-services.json')) {
        const qaGs = JSON.parse(readText('android/app/src/qa/google-services.json'));
        const prodProj = gs?.project_info?.project_id;
        const qaProj = qaGs?.project_info?.project_id;
        if (prodProj && qaProj && prodProj !== qaProj) {
          warnings.push(
            `QA Firebase project (${qaProj}) differs from Prod (${prodProj}); set Supabase secret FCM_QA_SERVICE_ACCOUNT_JSON for ${qaProj} or move jp.komanavi.app.qa into ${prodProj}.`
          );
        }
      }
    } catch {
      warnings.push('android/app/google-services.json could not be parsed cleanly.');
    }
  }

  const envLocal = readText('.env.local');
  if (envLocal.includes('NEXT_PUBLIC_GEMINI_API_KEY=') && !envLocal.includes('# NEXT_PUBLIC_GEMINI_API_KEY')) {
    warnings.push('.env.local defines NEXT_PUBLIC_GEMINI_API_KEY (automatically excluded from production bundles, remove before publishing web secrets).');
  }
  if (!process.env.KOMANAVI_KEYSTORE_FILE) {
    warnings.push('KOMANAVI_KEYSTORE_FILE env/property unset (Android release will produce unsigned bundle until keystore is configured).');
  }

  console.log('\n=== KomaNavi Mobile Release Check ===');
  if (issues.length === 0) {
    console.log('✓ Core Android & iOS project structures are present.');
  } else {
    console.log('✗ Blocking issues:');
    for (const i of issues) console.log(`  - ${i}`);
  }
  if (warnings.length > 0) {
    console.log('\nNotes before final Store upload:');
    for (const w of warnings) console.log(`  • ${w}`);
  }
  return issues.length === 0;
}

function cleanNextDir() {
  try {
    fs.rmSync(path.join(ROOT, '.next'), { recursive: true, force: true });
  } catch {
    // ignore lock errors
  }
}

function cleanAndroidSyncedPublicDir() {
  try {
    fs.rmSync(path.join(ROOT, 'android/app/src/main/assets/public'), { recursive: true, force: true });
  } catch {
    // ignore lock errors
  }
}

const MOBILE_PUBLIC_DIRS = [
  'android/app/src/main/assets/public',
  'ios/App/App/public',
];
const FORBIDDEN_ADMIN_PATHS = [
  'admin',
  'admin.html',
  'admin.txt',
  path.join('_next', 'static', 'chunks', 'app', 'admin'),
];

function removeMobileAdminAssets(targets = MOBILE_PUBLIC_DIRS) {
  for (const relDir of targets) {
    const publicDir = path.resolve(ROOT, relDir);
    for (const forbidden of FORBIDDEN_ADMIN_PATHS) {
      const target = path.resolve(publicDir, forbidden);
      if (!target.startsWith(`${publicDir}${path.sep}`)) {
        throw new Error(`Refusing to remove a path outside the mobile public directory: ${target}`);
      }
      fs.rmSync(target, { recursive: true, force: true });
      if (fs.existsSync(target)) throw new Error(`Failed to remove mobile admin asset: ${path.relative(publicDir, target)}`);
    }
  }
  console.log(`[Mobile assets] Removed admin files and chunks from ${targets.length} public director${targets.length === 1 ? 'y' : 'ies'}.`);
}

function verifyMobileBundles(targets = MOBILE_PUBLIC_DIRS) {
  const present = [];
  for (const relDir of targets) {
    const publicDir = path.resolve(ROOT, relDir);
    for (const forbidden of FORBIDDEN_ADMIN_PATHS) {
      const target = path.resolve(publicDir, forbidden);
      if (exists(path.relative(ROOT, target))) present.push(path.relative(ROOT, target));
    }
  }
  if (present.length) {
    throw new Error(`Mobile bundle contains forbidden admin assets: ${present.join(', ')}`);
  }
  console.log(`[Mobile bundle] Admin files and chunks absent from ${targets.length} public director${targets.length === 1 ? 'y' : 'ies'}.`);
}

if (mode === 'strip-admin' || mode === 'strip-mobile-admin') {
  removeMobileAdminAssets();
} else if (mode === 'strip-build-admin') {
  removeMobileAdminAssets(['out']);
} else if (mode === 'verify-mobile-bundle') {
  verifyMobileBundles();
} else if (mode === 'verify-build-admin') {
  verifyMobileBundles(['out']);
} else if (mode === 'verify-android-bundle') {
  verifyMobileBundles(['android/app/src/main/assets/public']);
} else if (mode === 'prepare-qa' || mode === 'prepare:qa') {
  cleanNextDir();
  cleanAndroidSyncedPublicDir();
  run('pnpm build:qa');
  removeMobileAdminAssets(['out']);
  verifyMobileBundles(['out']);
  run('npx cap sync android');
  removeMobileAdminAssets(['android/app/src/main/assets/public']);
  verifyMobileBundles(['android/app/src/main/assets/public']);
  checkStoreReadiness();
  console.log('\n[QA Build Ready] Build Android QA APK (simultaneous install enabled: jp.komanavi.app.qa):');
  console.log('  cd android && .\\gradlew.bat assembleQaDebug');
  console.log('  (or assembleQaRelease for minified QA APK)');
} else if (mode === 'prepare' || mode === 'prepare-release' || mode === 'prepare:release') {
  run('pnpm typecheck');
  cleanNextDir();
  cleanAndroidSyncedPublicDir();
  run('pnpm build:release');
  removeMobileAdminAssets(['out']);
  verifyMobileBundles(['out']);
  run('npx cap sync android');
  removeMobileAdminAssets(['android/app/src/main/assets/public']);
  verifyMobileBundles(['android/app/src/main/assets/public']);
  run('npx cap sync ios');
  removeMobileAdminAssets(['ios/App/App/public']);
  verifyMobileBundles(['ios/App/App/public']);
  verifyMobileBundles();
  checkStoreReadiness();
  console.log('\n[Release Build Ready] Build Android Prod APK/AAB (clean production: jp.komanavi.app):');
  console.log('  cd android && .\\gradlew.bat assembleProdRelease');
} else {
  run('npx tsc --noEmit');
  const ok = checkStoreReadiness();
  if (!ok) process.exit(1);
}
