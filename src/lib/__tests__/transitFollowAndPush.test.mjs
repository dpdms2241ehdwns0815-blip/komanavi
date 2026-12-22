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
  doesTransitMatchKeywordList,
  formatLiveTransitHeadlineAndDetail,
  isCommuteWindowJst,
} = await import('../transitFollowService.ts');
const { composeEffectiveNotices } = await import('../noticeEngine.ts');

test('formatLiveTransitHeadlineAndDetail turns vague status into clear cause + outcome title', () => {
  const mita = formatLiveTransitHeadlineAndDetail({
    lineName: '都営三田線',
    status: '運転状況',
    detail: '東急線内での混雑の影響で、ダイヤが乱れています。',
    clock: '10:46',
  });
  assert.equal(mita.title, '都営三田線で東急線内での混雑のためダイヤ乱れが発生');
  assert.equal(mita.detail.includes('『運転状況』が発生しています'), false);
  assert.ok(mita.detail.includes('10:46時点 Yahoo!路線情報'));

  const keio = formatLiveTransitHeadlineAndDetail({
    lineName: '京王井の頭線',
    status: '列車遅延',
    detail: '人身事故の影響で、一部区間の運転を見合わせています。',
  });
  assert.equal(keio.title, '京王井の頭線で人身事故のため運転見合わせが発生');

  const chuo = formatLiveTransitHeadlineAndDetail({
    lineName: 'JR中央線',
    status: '列車遅延',
    detail: '一部列車に遅れが出ています。',
  });
  assert.equal(chuo.title, 'JR中央線で遅延が発生');
});

test('doesTransitMatchKeywordList matches favorite stations cleanly even with 駅 suffix', () => {
  assert.equal(
    doesTransitMatchKeywordList('京王井の頭線', '渋谷駅での安全確認の影響で遅延', ['渋谷駅']),
    true
  );
  assert.equal(
    doesTransitMatchKeywordList('京王井の頭線', '下北沢付近での確認', ['京王井の頭線']),
    true
  );
  assert.equal(
    doesTransitMatchKeywordList('都営三田線', '白金台駅付近での確認', ['渋谷駅', '京王井の頭線']),
    false
  );
});

test('composeEffectiveNotices rewrites legacy transit colon title and prioritizes favorite alerts', () => {
  const notices = composeEffectiveNotices({
    uni: '東京大学',
    remoteNotices: [
      {
        id: 't_old',
        important: true,
        category: 'transit',
        tag: '重要 · 交通',
        title: '都営三田線：運転状況',
        time: '10:46更新',
        detail: '東急線内での混雑の影響で、ダイヤが乱れています。',
        publishedAtIso: new Date().toISOString(),
      },
    ],
    cancelNotices: [],
    enrolledCourses: [],
    favoriteLines: ['都営三田線'],
    favoriteStations: [],
  });
  const transit = notices.find((n) => n.id === 't_old');
  assert.ok(transit);
  assert.equal(transit.title, '都営三田線で東急線内での混雑のためダイヤ乱れが発生');
  assert.ok(transit.tag.includes('★'));
});

test('favorited transit push notifications and add-favorite confirmation popup contracts hold', () => {
  const alertsSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useLiveNoticeAlerts.ts'), 'utf8');
  assert.ok(alertsSrc.includes("kind: 'transit_notice'"));
  assert.ok(alertsSrc.includes('komanavi_pushed_transit_'));
  assert.ok(alertsSrc.includes('requestTransitNotificationPermission'));

  const notifSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/taskNotifications.ts'), 'utf8');
  assert.ok(notifSrc.includes('requestTransitNotificationPermission'));
  assert.ok(notifSrc.includes('new Notification('));

  const homeSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(homeSrcParent, /<BoardOverlays\b/);
  const homeSrc = homeSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8');
  assert.ok(homeSrc.includes('TransitFavoriteConfirmModal'));
  assert.ok(homeSrc.includes('setPendingTransitAdd'));

  const mapSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/MapChapterView.tsx'), 'utf8');
  assert.ok(mapSrc.includes('TransitFavoriteConfirmModal'));
  assert.ok(mapSrc.includes('setPendingTransitAdd'));

  const modalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/TransitFavoriteConfirmModal.tsx'),
    'utf8'
  );
  assert.ok(modalSrc.includes('absolute inset-0 z-[70]'));
  assert.equal(modalSrc.includes('fixed inset-0'), false);
  assert.equal(modalSrc.includes('対象路線として追加'), false);
  assert.equal(modalSrc.includes('利用駅として追加'), false);
  assert.ok(notifSrc.includes('komanavi-foreground-push'));
});

test('formatLiveTransitHeadlineAndDetail handles Yahoo ellipsis-truncated incident strings cleanly', () => {
  const truncatedMita = formatLiveTransitHeadlineAndDetail({
    lineName: '都営三田線',
    status: '運転状況',
    detail: '東急線内での混雑の影響で、ダイヤ...',
    clock: '10:46',
  });
  assert.equal(truncatedMita.title, '都営三田線で東急線内での混雑のためダイヤ乱れが発生');

  const truncatedSafety = formatLiveTransitHeadlineAndDetail({
    lineName: '東京メトロ有楽町線',
    status: '運転状況',
    detail: '07:24頃、小竹向原駅での安全...',
  });
  assert.equal(truncatedSafety.title, '東京メトロ有楽町線で小竹向原駅での安全確認のため遅延・ダイヤ乱れが発生');

  const truncatedShadow = formatLiveTransitHeadlineAndDetail({
    lineName: 'JR横浜線',
    status: '列車遅延',
    detail: '成瀬〜町田駅間での線路内点検の影...',
  });
  assert.equal(truncatedShadow.title, 'JR横浜線で成瀬〜町田駅間での線路内点検のため遅延が発生');
});

test('preset transit chip confirmation and post-tutorial mandatory InitialSetupModal wiring hold', () => {
  const homeSrcParent = fs.readFileSync(path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomeBoardChapterView.tsx'), 'utf8');
  assert.match(homeSrcParent, /<BoardOverlays\b/);
  const homeSrc = homeSrcParent + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8')
    + '\n' + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardNoticePanes.tsx'), 'utf8');
  assert.ok(homeSrc.includes("setPendingTransitAdd({ kind: 'station', value: st })"));
  assert.ok(homeSrc.includes("setPendingTransitAdd({ kind: 'line', value: ln })"));
  assert.match(homeSrc, /props\.notices\.find\(\(n(?::\s*NoticeItem)?\)\s*=>\s*n\.id === activeNotice\.id\)/);

  const mapSrc = fs.readFileSync(path.join(repoRoot, 'src/components/MapChapter.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/map/MapChapterView.tsx'), 'utf8');
  assert.ok(mapSrc.includes("setPendingTransitAdd({ kind: 'station', value: st })"));
  assert.ok(mapSrc.includes("setPendingTransitAdd({ kind: 'line', value: line })"));

  const setupSrc = fs.readFileSync(path.join(repoRoot, 'src/components/InitialSetupModal.tsx'), 'utf8');
  assert.equal(setupSrc.includes('TransitFavoriteConfirmModal'), false);
  assert.ok(setupSrc.includes('addTransitFavorite'));
  assert.ok(setupSrc.includes('onReplaceTransitFavorites(draftStations, draftLines)'));
  assert.ok(setupSrc.includes('komanavi_initial_setup_done_v1_'));
  assert.ok(setupSrc.includes('利用駅または対象路線を1つ以上選択してください'));
  assert.ok(setupSrc.includes('所属学部と学年を選択してください'));
  assert.ok(setupSrc.includes("const [draftFaculty, setDraftFaculty] = useState('');"));
  assert.ok(setupSrc.includes("const [draftYear, setDraftYear] = useState('');"));
  assert.ok(setupSrc.includes('text-[#D22030]'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const tutorialFlowSrc = fs.readFileSync(path.join(repoRoot, 'src/components/useTutorialFlow.ts'), 'utf8');
  const workspaceSyncSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useKomaSync.ts'), 'utf8');
  const authSessionSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useAuthSession.ts'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'), 'utf8');
  assert.ok(pageSrc.includes('<AppOverlaysHost'));
  assert.ok(overlaysSrc.includes('<InitialSetupModal'));
  assert.ok(pageSrc.includes('maybeOpenInitialSetup'));
  assert.ok(pageSrc.includes('useWorkspaceSync('));
  assert.ok(pageSrc.includes('useAuthSession('));
  assert.ok(workspaceSyncSrc.includes('markInitialSetupDone'));
  assert.ok(authSessionSrc.includes('markInitialSetupDone'));
  assert.match(pageSrc, /endTutorialTour[\s\S]*?\} = useTutorialFlow\(/);
  assert.match(tutorialFlowSrc, /endTutorialTour[\s\S]*?const openedInitialSetup = maybeOpenInitialSetup\(\)/);
  assert.match(overlaysSrc, /onFinish=\{\(\) => \{\s*setShowTutorial\(false\);\s*setTutorialSeen\(true\);[\s\S]{0,220}maybeOpenInitialSetup\(\)/);

  // Faculty/grade start unset ("選択" / '') and 1st-period push notification defaults ON
  assert.match(setupSrc, /<select[\s\S]*?id="initial-setup-faculty"[\s\S]*?<option value="">選択<\/option>/);
  assert.ok(setupSrc.includes("setDraftYear(active ? '' : g)"));
  assert.ok(setupSrc.includes('useState(true)'));
  assert.ok(setupSrc.includes('setDraftFirstPeriodReminder(true)'));

  const storeSrc = fs.readFileSync(path.join(repoRoot, 'src/stores/userAccountStore.ts'), 'utf8');
  assert.ok(storeSrc.includes("faculty: ''"));
  assert.ok(storeSrc.includes("year: ''"));
  assert.ok(storeSrc.includes('firstPeriodReminder: true'));

  const guestSrc = fs.readFileSync(path.join(repoRoot, 'src/components/GuestEntryPopup.tsx'), 'utf8');
  assert.ok(guestSrc.includes('<option value="">選択</option>'));
  assert.ok(guestSrc.includes("yrNum ? deriveGradeFromAdmissionYear(yrNum, targetUni) : ''"));
});

test('transit alerts and push notifications gate on commute hours and favorites only', () => {
  assert.equal(isCommuteWindowJst(Date.parse('2026-12-14T08:00:00+09:00')), true);
  assert.equal(isCommuteWindowJst(Date.parse('2026-12-14T17:30:00+09:00')), true);
  assert.equal(isCommuteWindowJst(Date.parse('2026-12-14T12:30:00+09:00')), false);
  assert.equal(isCommuteWindowJst(Date.parse('2026-12-14T00:06:00+09:00')), false);

  const disruption = {
    id: 't_commute',
    important: true,
    category: 'transit',
    tag: '重要 · 交通',
    title: '阪急京都線：列車遅延',
    time: '12:30更新',
    detail: '遅延が発生しています',
    publishedAtIso: '2026-12-14T12:30:00+09:00',
  };

  const outsideCommute = composeEffectiveNotices({
    uni: '立命館大学',
    remoteNotices: [disruption],
    cancelNotices: [],
    enrolledCourses: [],
    favoriteLines: ['阪急京都線'],
    nowMs: Date.parse('2026-12-14T12:30:00+09:00'),
    commuteHoursOnly: true,
  });
  assert.equal(outsideCommute.some((n) => n.id === 't_commute'), false);

  const insideCommute = composeEffectiveNotices({
    uni: '立命館大学',
    remoteNotices: [disruption],
    cancelNotices: [],
    enrolledCourses: [],
    favoriteLines: ['阪急京都線'],
    nowMs: Date.parse('2026-12-14T08:15:00+09:00'),
    commuteHoursOnly: true,
  });
  assert.equal(insideCommute.some((n) => n.id === 't_commute' && n.tag.includes('★')), true);

  const syncFnSrc = fs.readFileSync(path.join(repoRoot, 'supabase/functions/sync-transit-notices/index.ts'), 'utf8');
  assert.ok(syncFnSrc.includes('isCommuteWindowJst'));
  assert.ok(syncFnSrc.includes('favorite_stations'));
  assert.ok(syncFnSrc.includes('favorite_lines'));
});
