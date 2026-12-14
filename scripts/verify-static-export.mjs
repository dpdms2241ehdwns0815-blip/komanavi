import fs from 'node:fs';
import path from 'node:path';
import { BUILD_PROFILES } from './build-env.mjs';

const mode = process.argv[2];
const profile = BUILD_PROFILES[mode];
if (!profile) {
  console.error('Usage: node scripts/verify-static-export.mjs <qa|release>');
  process.exit(2);
}

const outputDir = path.resolve('out');
if (!fs.existsSync(outputDir)) {
  console.error('Static export directory `out/` is missing.');
  process.exit(1);
}

const jsFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(fullPath);
    else if (/\.(?:js|mjs|cjs)$/i.test(entry.name)) jsFiles.push(fullPath);
  }
}
walk(outputDir);

if (jsFiles.length === 0) {
  console.error('Static export contains no JavaScript bundles to inspect.');
  process.exit(1);
}

let expectedMatches = 0;
let forbiddenServerMatches = 0;
const violations = [];
const forbiddenMarkers = [
  ['NEXT_PUBLIC_QA_ALLOWLIST_EMAILS', /NEXT_PUBLIC_QA_ALLOWLIST_EMAILS/i],
  ['QA_ALLOWLIST_EMAILS', /(?:^|[^A-Z0-9_])QA_ALLOWLIST_EMAILS(?:$|[^A-Z0-9_])/i],
  ['client-side non-.ac.jp bypass', /NEXT_PUBLIC_ALLOW_NON_AC_JP/i],
  ['known personal-email marker', /wootama0|protonmail\.ch/i],
];
const emailPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

for (const file of jsFiles) {
  const contents = fs.readFileSync(file, 'utf8');
  const relativePath = path.relative(outputDir, file);
  const expectedCount = contents.split(profile.projectId).length - 1;
  expectedMatches += expectedCount;

  const otherId = mode === 'qa' ? BUILD_PROFILES.release.projectId : BUILD_PROFILES.qa.projectId;
  if (contents.includes(otherId)) violations.push(`${relativePath}: contains the other environment's Supabase project ID`);

  if (mode === 'release') {
    const matches = path.basename(file) === 'pdf.worker.min.mjs' ? [] : (contents.match(emailPattern) ?? []);
    const hasUnapprovedEmail = matches.some((email) => {
      const [local, domain] = email.toLowerCase().split('@');
      if (domain === 'komanavi.app' || domain === 'university.ac.jp' || domain === 'example.com') return false;
      return !(domain === 'ed.ritsumei.ac.jp' && local === 'name');
    });
    if (hasUnapprovedEmail) {
      violations.push(`${relativePath}: contains a non-approved email address (value redacted)`);
    }
    for (const [label, pattern] of forbiddenMarkers) {
      if (pattern.test(contents)) violations.push(`${relativePath}: contains ${label}`);
      pattern.lastIndex = 0;
    }
    if (/202704/.test(contents)) {
      const otpBypassContext = [...contents.matchAll(/202704/g)].some((match) => {
        const start = Math.max(0, match.index - 100);
        const end = Math.min(contents.length, match.index + 106);
        return /otp|one.?time|verification|allowlist|bypass|email.?code/i.test(contents.slice(start, end));
      });
      if (otpBypassContext) violations.push(`${relativePath}: contains a legacy OTP bypass pattern`);
    }
    if (/NEXT_PUBLIC_ENABLE_DEMO_SEED.{0,20}true/i.test(contents)) {
      violations.push(`${relativePath}: contains an enabled demo-seed flag`);
    }
  }
}

if (mode === 'release') {
  for (const adminTarget of ['admin.html', 'admin.txt', path.join('_next', 'static', 'chunks', 'app', 'admin')]) {
    if (fs.existsSync(path.join(outputDir, adminTarget))) {
      violations.push(`Release export must not contain ${adminTarget}`);
    }
  }
}

if (expectedMatches === 0) violations.push('No bundle contains the expected Supabase project ID.');
if (violations.length) {
  console.error(`[Static export verification failed: ${mode}]`);
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log(`[Static export verified: ${mode}] ${jsFiles.length} JS bundles inspected; expected project ID is present; cross-environment leakage checks passed.`);
