import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const mode = process.argv[2] || 'check';

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function readText(rel) {
  return exists(rel) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '';
}

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd: ROOT });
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
    if (plist.includes('ca-app-pub-3940256099942544')) {
      warnings.push('ios/App/App/Info.plist uses Google test GADApplicationIdentifier (replace before App Store submit).');
    }
  }

  if (!exists('android/app/google-services.json')) {
    warnings.push('android/app/google-services.json not placed yet (FCM push notifications stay disabled in Android builds until added).');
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

if (mode === 'prepare') {
  run('npx tsc --noEmit');
  run('npx next build');
  run('npx cap sync android');
  run('npx cap sync ios');
  checkStoreReadiness();
} else {
  run('npx tsc --noEmit');
  const ok = checkStoreReadiness();
  if (!ok) process.exit(1);
}
