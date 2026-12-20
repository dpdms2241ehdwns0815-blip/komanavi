import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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

test('deriveGradeFromAdmissionYear maps admission years to region-matched grade labels and school colors stay hex', async () => {
  const { ADMISSION_YEAR_OPTIONS, deriveGradeFromAdmissionYear, getFacultyProgramYears, getSemesterCapForStudent, getUniversitySchoolColor, UNIVERSITIES } =
    await import('../../data/universities.ts');
  const { getGradeLabelsForUni } = await import('../../data/constants.ts');

  assert.deepEqual([...ADMISSION_YEAR_OPTIONS], [2026, 2025, 2024, 2023, 2022, 2021, 2020]);

  const refDate = new Date('2026-10-01T00:00:00Z');
  assert.equal(deriveGradeFromAdmissionYear(2026, '立命館大学', refDate), '1回生');
  assert.equal(deriveGradeFromAdmissionYear(2025, '立命館大学', refDate), '2回生');
  assert.equal(deriveGradeFromAdmissionYear(2024, '立命館大学', refDate), '3回生');
  assert.equal(deriveGradeFromAdmissionYear(2023, '立命館大学', refDate), '4回生');
  assert.equal(deriveGradeFromAdmissionYear(2020, '立命館大学', refDate), '院生');

  assert.equal(deriveGradeFromAdmissionYear(2026, '早稲田大学', refDate), '1年生');
  assert.equal(deriveGradeFromAdmissionYear(2024, '東京大学', refDate), '3年生');

  // 6-year faculties (Medicine, Dentistry, Pharmacy, Veterinary, Medical clusters)
  for (const fac of ['医学部', '歯学部', '松戸歯学部', '薬学部', '獣医学部', '共同獣医学部', '医学群', '医薬保健学域']) {
    assert.equal(getFacultyProgramYears(fac), 6);
  }
  assert.equal(getFacultyProgramYears('法学部'), 4);
  assert.equal(deriveGradeFromAdmissionYear(2022, '大阪大学', refDate, '医学部'), '5回生');
  assert.equal(deriveGradeFromAdmissionYear(2021, '大阪大学', refDate, '医学部'), '6回生');
  assert.equal(deriveGradeFromAdmissionYear(2020, '大阪大学', refDate, '医学部'), '院生');
  assert.equal(deriveGradeFromAdmissionYear(2022, '東京大学', refDate, '医学部'), '5年生');
  assert.equal(deriveGradeFromAdmissionYear(2021, '東京大学', refDate, '薬学部'), '6年生');
  assert.equal(deriveGradeFromAdmissionYear(2022, '早稲田大学', refDate, '法学部'), '院生');

  assert.deepEqual(getGradeLabelsForUni('大阪大学', '医学部'), ['1回生', '2回生', '3回生', '4回生', '5回生', '6回生', '院生']);
  assert.deepEqual(getGradeLabelsForUni('東京大学', '歯学部'), ['1年生', '2年生', '3年生', '4年生', '5年生', '6年生', '院生']);
  assert.deepEqual(getGradeLabelsForUni('立命館大学', '法学部'), ['1回生', '2回生', '3回生', '4回生', '院生']);

  // 5th/6th year medical students stay on undergraduate medical CAP instead of graduate 18-credit fallback
  const med5 = getSemesterCapForStudent('大阪大学', '医学部', '5回生');
  assert.equal(med5.capLimit, 28);
  assert.match(med5.basisLabel, /5年次基準/);
  const medGrad = getSemesterCapForStudent('大阪大学', '医学部', '院生');
  assert.equal(medGrad.capLimit, 18);
  assert.match(medGrad.basisLabel, /大学院基準/);

  const serviceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const authSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/authProfileService.ts'), 'utf8');
  assert.ok(serviceSrc.includes("export * from '@/lib/komanavi/authProfileService'"));
  assert.ok(authSrc.includes("'5回生'") && authSrc.includes("'6回生'") && authSrc.includes("'5年生'") && authSrc.includes("'6年生'"));
  assert.match(authSrc, /match\(\/\^?\(\[1-6\]\)/);

  for (const u of UNIVERSITIES) {
    assert.match(getUniversitySchoolColor(u.id), /^#[0-9A-Fa-f]{6}$/);
  }
});

test('OnboardingView defaults to Login, splits Signup into 3 steps with profile setup (no student ID or monogram), and requires 18+ consent', () => {
  const onboardingSrc = ['OnboardingView.tsx', 'OnboardingAuthPanel.tsx', 'OnboardingStepRenderer.tsx', 'OnboardingOverlayModals.tsx']
    .map((file) => fs.readFileSync(path.join(repoRoot, 'src/components', file), 'utf8'))
    .join('\n');
  const serviceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const authSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/authProfileService.ts'), 'utf8');
  const pageSrc = fs.readFileSync(path.join(repoRoot, 'src/app/page.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const authHookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useAuthSession.ts'), 'utf8');

  assert.ok(onboardingSrc.includes("useState<'login' | 'signup'>(initialAuthMode ?? 'login')"));
  assert.ok(onboardingSrc.includes('パスワードをお忘れですか？'));
  assert.ok(onboardingSrc.includes('新規登録 {signupStep} / 3'));
  assert.ok(onboardingSrc.includes('大学・入学年度を選択'));
  assert.ok(onboardingSrc.includes('プロフィール設定'));
  assert.ok(onboardingSrc.includes('登録を完了する'));
  assert.ok(onboardingSrc.includes("initialAuthMode === 'signup' && initialSignupStep === 2"));
  assert.ok(pageSrc.includes('useAuthSession('));
  assert.ok(authHookSrc.includes("(opts?.mode ?? 'signup') === 'signup' && ((opts?.signupStep ?? 2) === 2"));
  assert.ok(onboardingSrc.includes('placeholder="ニックネームを入力"'));
  assert.ok(onboardingSrc.includes('匿名投稿では表示されません'));
  assert.ok(onboardingSrc.includes('ライブラリから写真を選ぶ'));
  assert.ok(onboardingSrc.includes('Math.floor(Math.random() * DOODLE_LIST.length)'));
  assert.ok(onboardingSrc.includes('props.onSelectDoodle(randomIconIdx)'));
  assert.ok(onboardingSrc.includes('setDefaultIconNoticeIdx(randomIconIdx)'));
  assert.ok(onboardingSrc.includes('<UserAvatar doodleIdx={defaultIconNoticeIdx}'));
  assert.ok(onboardingSrc.includes('基本アイコンを選択しました'));
  assert.ok(onboardingSrc.includes('写真を登録する'));
  assert.ok(onboardingSrc.includes('アイコンを確認する'));
  assert.ok(onboardingSrc.includes('profilePhotoInputRef.current?.click()'));
  assert.ok(onboardingSrc.includes('setSignupStep(3);'));
  assert.ok(onboardingSrc.includes('w-1.5 h-1.5 rounded-full'));
  assert.ok(onboardingSrc.includes('const [consentChecked, setConsentChecked] = useState(false)'));
  assert.equal(onboardingSrc.includes('UniversityLogo'), false, 'OnboardingView must not render UniversityLogo/monograms');
  assert.equal(onboardingSrc.includes('学籍番号'), false, 'OnboardingView must never ask for personal student ID numbers');

  assert.ok(serviceSrc.includes("export * from '@/lib/komanavi/authProfileService'"));
  assert.ok(authSrc.includes('signInWithPassword'));
  assert.ok(authSrc.includes('resetPasswordForEmail'));
  assert.ok(authSrc.includes('confirmUniversityPasswordReset'));
  assert.ok(authSrc.includes("type: 'recovery'"));
  assert.ok(authSrc.includes('updateUser({ password })'));

  const resetTemplatePath = path.join(repoRoot, 'supabase/templates/auth-reset-password.html');
  assert.ok(fs.existsSync(resetTemplatePath), 'auth-reset-password.html template must exist');
  const resetTemplate = fs.readFileSync(resetTemplatePath, 'utf8');
  assert.ok(resetTemplate.includes('{{ .Token }}'));
  assert.ok(resetTemplate.includes('パスワード再設定'));
  assert.equal(resetTemplate.includes('ConfirmationURL'), false, 'Reset email should use in-app OTP token, not external site links');

  const edgeOtpSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/send-university-otp/index.ts'), 'utf8');
  assert.ok(edgeOtpSrc.includes("'send_reset'") && edgeOtpSrc.includes("'confirm_reset'"));
  assert.ok(edgeOtpSrc.includes("'complete_signup'") && edgeOtpSrc.includes('email_confirm: true'));
  assert.ok(edgeOtpSrc.includes('updateUserById'));
  assert.ok(serviceSrc.includes("export * from '@/lib/komanavi/authProfileService'"));
  assert.ok(authSrc.includes("action: 'complete_signup'") && authSrc.includes('data.user.identities.length === 0'));
});

test('MessagesChapter removes left avatar only on official university notice row and renders full-width 2-line editorial layout', () => {
  const msgSrc = fs.readFileSync(path.join(repoRoot, 'src/components/chat/MessagesInboxList.tsx'), 'utf8');
  const branchMatch = msgSrc.match(/\{isUniOfficial \? \(([\s\S]*?)\) : \(\s*<>[\s\S]{0,400}<UserAvatar/);
  assert.ok(branchMatch, 'isUniOfficial row branch must exist cleanly before UserAvatar branch');

  const officialBranch = branchMatch[1];
  assert.equal(officialBranch.includes('UniversityLogo'), false, 'Official notice list row must not render UniversityLogo');
  assert.equal(officialBranch.includes('UserAvatar'), false, 'Official notice list row must not render UserAvatar');
  assert.ok(officialBranch.includes('w-1.5 h-1.5 rounded-full shrink-0'));
  assert.ok(officialBranch.includes('非公式・参考要約'));
  assert.ok(officialBranch.includes('formatNoticeRelativeDate'));
  assert.ok(officialBranch.includes('w-1.5 h-1.5 rounded-full shrink-0'));
  assert.ok(officialBranch.includes('getUniversitySchoolColor(uni)'), 'Official marker uses the current university accent');
});

test('admin login stays in the app while browser /admin and MyPage admin tools remain available', () => {
  const onboardingSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OnboardingView.tsx'), 'utf8');
  const adminSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  const adminWorkspaceSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/AdminWorkspaceView.tsx'), 'utf8');
  const myPageSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MyPageOverlay.tsx'), 'utf8');
  const myPageMenuSrc = fs.readFileSync(path.join(repoRoot, 'src/components/mypage/MyPageMenuSection.tsx'), 'utf8');
  const pageSrc = fs.readFileSync(path.join(repoRoot, 'src/app/page.tsx'), 'utf8') + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');
  const mobileReleaseSrc = fs.readFileSync(path.join(repoRoot, 'scripts/mobile-release.mjs'), 'utf8');

  assert.equal(onboardingSrc.includes('onAdminLoginSuccess'), false);
  assert.equal(pageSrc.includes("router.push('/admin')"), false);
  assert.ok(onboardingSrc.includes('props.onLoginSuccess'));
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  const myPageIndex = overlaysSrc.indexOf('<MyPageOverlay');
  const myPageAdminFlagIndex = overlaysSrc.indexOf('isAdminUser={!isGuest && isAdminUser}', myPageIndex);
  assert.ok(myPageIndex >= 0 && myPageAdminFlagIndex > myPageIndex);
  assert.ok(myPageSrc.includes('isGuest={props.isGuest}'));
  assert.ok(myPageSrc.includes('isAdminUser={props.isAdminUser}'));
  assert.ok(myPageMenuSrc.includes('!menuProps.isGuest && Boolean(menuProps.isAdminUser)'));
  assert.ok(myPageMenuSrc.includes('管理コンソールを開く (Web)'));
  assert.ok(myPageMenuSrc.includes('buildAdminExternalUrl'));
  assert.ok(mobileReleaseSrc.includes("'android/app/src/main/assets/public'"));
  assert.ok(mobileReleaseSrc.includes("'ios/App/App/public'"));
  assert.ok(mobileReleaseSrc.includes("path.join('_next', 'static', 'chunks', 'app', 'admin')"));
  assert.ok(mobileReleaseSrc.includes("  'admin.html',"));
  assert.ok(mobileReleaseSrc.includes("  'admin.txt',"));
  assert.equal(mobileReleaseSrc.includes("path.resolve(ROOT, 'out')"), false, 'Mobile cleanup must preserve web out/.');
  assert.ok(mobileReleaseSrc.indexOf("run('npx cap sync android')") < mobileReleaseSrc.indexOf("removeMobileAdminAssets(['android/app/src/main/assets/public'])"));
  assert.ok(adminWorkspaceSrc.includes('全55大学スイッチャー'));
  assert.ok(adminSrc.includes('openAppForUniversity'));
  assert.ok(adminSrc.includes("activeTab === 'overview'"));
  assert.ok(adminSrc.includes("'moderation'"));
  assert.ok(adminSrc.includes("'tickets'"));
  assert.ok(adminSrc.includes("'notices'"));
  assert.ok(myPageSrc.includes('onAdminChangeUni'));
  assert.ok(pageSrc.includes('komanavi_admin_preview_uni'));

  for (const content of [onboardingSrc, adminSrc, adminWorkspaceSrc, myPageSrc, pageSrc]) {
    assert.equal(content.includes('ehdwns0815'), false, 'Admin password must never be hardcoded in client code');
    assert.equal(content.includes('wootama0'), false, 'Admin email must never be hardcoded in client code');
  }
});
