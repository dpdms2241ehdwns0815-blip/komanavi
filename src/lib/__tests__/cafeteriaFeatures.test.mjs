import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

function extractEdgeHelpers() {
  const src = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/sync-campus-convenience/index.ts'),
    'utf8'
  );
  // Strip Deno.serve runtime entry so helper functions can be evaluated cleanly in Node
  const idx = src.indexOf('Deno.serve(');
  assert.ok(idx > 0);
  const head = src
    .slice(0, idx)
    .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];?/g, '');
  return head;
}

test('cafeteria payload normalizer, campus resolver, calorie/allergy filter, and favorite matcher work end-to-end', async () => {
  const mod = await import('../cafeteriaPayload.ts');

  assert.equal(mod.resolveHallCampusLabel('ritsumei', 'ユニオンカフェテリア'), 'BKC');
  assert.equal(mod.resolveHallCampusLabel('ritsumei', '以学館食堂E-platz'), '衣笠');
  assert.equal(mod.resolveHallCampusLabel('ritsumei', 'OIC Cafeteria'), 'OIC');

  const payload = mod.normalizeCafeteriaNoticePayload({
    version: 2,
    engine: 'west2',
    halls: [
      {
        hallId: '650311',
        name: 'ユニオンカフェテリア',
        campus: 'BKC',
        hours: '10:30〜20:30',
        items: [
          { id: '1', name: 'チキン竜田トリュフタルタル', price: '¥385', kcal: 452, allergens: ['卵', '小麦', '大豆'] },
          { id: '2', name: '（中）唐揚げ明太マヨ丼', price: '¥528', kcal: 780, allergens: ['卵', '小麦'] },
          { id: '3', name: 'かけうどん', price: '¥286', kcal: 310, allergens: ['小麦', '大豆'] },
          { id: '4', name: '詳細未取得メニュー', price: '¥400' },
        ],
      },
      {
        hallId: '650337',
        name: 'OIC Cafeteria',
        campus: 'OIC',
        items: [
          { id: '5', name: 'チーズカレー', price: '¥495', kcal: 690, allergens: ['乳', '小麦'] },
        ],
      },
    ],
  });
  assert.ok(payload);
  assert.equal(payload.halls.length, 2);

  // Calorie cap + allergen exclusion (safety hides items lacking allergens array)
  const filtered = mod.filterCafeteriaMenuItems(payload.halls[0].items, {
    maxKcal: 600,
    excludedAllergens: ['卵'],
  });
  assert.deepEqual(
    filtered.visible.map((i) => i.name),
    ['かけうどん']
  );
  assert.equal(filtered.hiddenForMissingAllergens, 1);

  // Favorite dish matching scoped by selected halls
  const favHitsOicOnly = mod.findMatchingFavoriteDishes(
    payload.halls,
    ['唐揚げ', 'カレー'],
    ['650337']
  );
  assert.equal(favHitsOicOnly.length, 1);
  assert.equal(favHitsOicOnly[0].item.name, 'チーズカレー');
  assert.equal(favHitsOicOnly[0].campus, 'OIC');
});

test('west2 and comenu HTML parsers extract multi-hall menus, calories, and allergens accurately', async () => {
  const ts = (await import('typescript')).default;
  const edgeHead = extractEdgeHelpers();
  const transpiled = ts.transpileModule(
    `${edgeHead}
     function isSafeCampusConvenienceUrl(u) { return /^https:\\/\\//.test(u); }
     module.exports = {
       parseWest2CafeteriaHtml,
       parseWest2DetailHtml,
       parseCoMenuHtml,
       parseCoMenuDetailHtml,
       parseKyushuCafeteriaHtml,
       parseAogakuCafeteriaHtml,
       parseTusCafeteriaHtml,
       parseKandaiCafeteriaHtml,
       parseVsignShopsHtml,
       buildPersonalCafeteriaPushDraft,
     };`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
  ).outputText;

  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const vm = await import('node:vm');
  const exportsObj = {};
  vm.runInNewContext(transpiled, {
    module: { exports: exportsObj },
    exports: exportsObj,
    require: req,
    URL,
    Date,
    RegExp,
    Math,
    Number,
    String,
    Array,
    Set,
    Map,
    Object,
    AbortSignal,
  });

  const {
    parseWest2CafeteriaHtml,
    parseWest2DetailHtml,
    parseCoMenuHtml,
    parseCoMenuDetailHtml,
    parseKyushuCafeteriaHtml,
    parseAogakuCafeteriaHtml,
    parseTusCafeteriaHtml,
    parseKandaiCafeteriaHtml,
    parseVsignShopsHtml,
    buildPersonalCafeteriaPushDraft,
  } = exportsObj;

  const west2MenuHtml = `
    <h1 id="title">立命館生協ユニオンカフェテリア</h1>
    <div id="storeInfo">営業時間 10:30〜20:30 土日閉店</div>
    <ul>
      <li><a href="detail.php?t=650311&c=611217"><h3>チキン竜田</h3><span class="price">¥385</span></a></li>
    </ul>
  `;
  const wMenu = parseWest2CafeteriaHtml(west2MenuHtml, 'https://west2-univ.jp/sp/index.php?t=650311', '学食');
  assert.equal(wMenu.hallName, '立命館生協ユニオンカフェテリア');
  assert.equal(wMenu.items[0].id, '611217');
  assert.equal(wMenu.items[0].detailUrl, 'https://west2-univ.jp/sp/detail.php?t=650311&c=611217');

  const west2DetailHtml = `
    <ul class="detail">
      <li><strong>エネルギー</strong><span class="price">452kcal</span></li>
      <li class="allergy"><strong>アレルギー物質</strong>
        <ul class="icon-list"><li class="icon_egg"></li><li class="icon_wheat"></li><li class="icon_soybean"></li></ul>
      </li>
    </ul>
  `;
  const wDetail = parseWest2DetailHtml(west2DetailHtml);
  assert.equal(wDetail.kcal, 452);
  assert.deepEqual(Array.from(wDetail.allergens), ['卵', '小麦', '大豆']);

  const comenuHtml = `
    <title>メニュー | 東京大学生協 本郷中央食堂 | CoMenu+</title>
    <a href="/tokyo-univ/390144/menu/621217"><img alt="チキン竜田トリュフタルタル" /><span>¥341</span></a>
  `;
  const cMenu = parseCoMenuHtml(comenuHtml, '東大食堂', 'https://comenu.jp');
  assert.equal(cMenu.hallName, '東京大学生協 本郷中央食堂');
  assert.equal(cMenu.items[0].id, '621217');
  assert.equal(cMenu.items[0].detailUrl, 'https://comenu.jp/tokyo-univ/390144/menu/621217');

  const comenuDetailHtml = `
    <dl><dt>エネルギー</dt><dd>446<!-- -->kcal</dd></dl>
    <h3>アレルギー情報</h3>
    <ul>
      <li><img alt="卵" src="https://chuboz.jp/allergy/icon/egg.png" /></li>
      <li><img alt="小麦" src="https://chuboz.jp/allergy/icon/wheat.png" /></li>
    </ul>
  `;
  const cDetail = parseCoMenuDetailHtml(comenuDetailHtml);
  assert.equal(cDetail.kcal, 446);
  assert.deepEqual(Array.from(cDetail.allergens), ['卵', '小麦']);

  const pushDraft = buildPersonalCafeteriaPushDraft({
    todayJst: '2026-12-16',
    universityId: 'ritsumei',
    defaultTitle: '🍽️ 本日の学食・食堂情報',
    defaultBody: 'default',
    defaultSourceRef: 'conv_caf_2026-12-16_ritsumei',
    halls: [
      {
        hallId: '650311',
        name: 'ユニオンカフェテリア',
        campus: 'BKC',
        items: [{ name: '（中）唐揚げ明太マヨ丼', price: '¥528' }],
      },
      {
        hallId: '650337',
        name: 'OIC Cafeteria',
        campus: 'OIC',
        items: [{ name: 'かけうどん', price: '¥286' }],
      },
    ],
    rawCafeteriaPrefs: {
      hallIds: ['650311'],
      favoriteKeywords: ['唐揚げ'],
    },
  });
  assert.equal(pushDraft.title, '❤️ 推し学食メニューが登場！');
  assert.ok(pushDraft.body.includes('唐揚げ明太マヨ丼'));
  assert.ok(pushDraft.body.includes('ユニオンカフェテリア(BKC)'));
  assert.ok(pushDraft.sourceRef.startsWith('conv_caf_fav_2026-12-16_ritsumei_'));

  // Kyushu monthly + weekly parser
  const kyushuHalls = parseKyushuCafeteriaHtml(
    `<section class="menu-month__campus"><h2>伊都キャンパスイーストゾーン</h2><section class="menu-month__shop"><h3 id="big_sky">ビッグスカイ</h3><input type="radio" value="3" checked><table><tr><td data-week="3">鶏肉の甘酢炒め</td></tr></table></section></section>`,
    `<article class="weekly-menu__day">12/22 Tue.<img alt="昼食"><ul class="menu-plan__menu-list"><li>豚肉の中華炒め</li><li>味噌汁</li></ul></article>`
  );
  assert.equal(kyushuHalls.length, 1);
  assert.equal(kyushuHalls[0].campus, '伊都イースト');
  assert.ok(kyushuHalls[0].items.some((i) => i.name === '鶏肉の甘酢炒め'));

  // Aogaku parser
  const aogakuHalls = parseAogakuCafeteriaHtml(
    `<h2 class="dlb_subtitle2_03">7号館食堂(チカナナ)</h2><table><tr><td>Location</td><td>青山キャンパス 7号館地下</td></tr><tr><td>Open</td><td>平日 11:00～14:00</td></tr></table>おすすめメニュー メニュー名：チカナナカレー 価格：370円`
  );
  assert.equal(aogakuHalls.length, 1);
  assert.equal(aogakuHalls[0].campus, '青山');
  assert.equal(aogakuHalls[0].items[0].name, 'チカナナカレー');
  assert.equal(aogakuHalls[0].items[0].price, '¥370');

  // TUS parser
  const tusHalls = parseTusCafeteriaHtml(
    `<h2>神楽坂キャンパス</h2><table><tr><th>8号館店</th><td>1階</td><td>平日 11:00～15:00</td></tr></table><table><thead><th></th><th>8号館店</th></thead><tbody><tr><th>1位</th><td>チキン南蛮</td></tr></tbody></table>`
  );
  assert.equal(tusHalls.length, 1);
  assert.equal(tusHalls[0].campus, '神楽坂');
  assert.equal(tusHalls[0].items[0].name, 'チキン南蛮');

  // Kandai parser
  const kandaiHalls = parseKandaiCafeteriaHtml(
    `<h4 class="h4_fourthTitle">ダイニングホール・ディノア（凜風館内2F）</h4><p class="textS">関大マグマ丼</p>`
  );
  assert.equal(kandaiHalls.length, 1);
  assert.equal(kandaiHalls[0].items[0].name, '関大マグマ丼');

  // Vsign parser (excludes bookstore/non-food shops)
  const vsignHalls = parseVsignShopsHtml(
    `<h3 class="bg-title-gray">マスカットカフェテリア</h3><a href="/okadai/maruco/shops/90"><span class="text">２階</span><div class="shop-day-times">10:00〜22:00</div></a><h3 class="bg-title-gray">ブックストア</h3><a href="/okadai/maruco/shops/92"><span class="text">ブックストア</span><div class="shop-day-times">09:00〜20:00</div></a>`,
    'okayama',
    'https://vsign.jp/okadai/maruco/shops'
  );
  assert.equal(vsignHalls.length, 1);
  assert.equal(vsignHalls[0].hours, '10:00〜22:00');
});

test('migration, UI components, and MyPage push subpage contracts are cleanly wired', () => {
  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261216070000_cafeteria_halls_crowdsourced_crowd_and_favorites.sql'),
    'utf8'
  );
  assert.ok(migrationSql.includes('create table if not exists public.cafeteria_crowd_reports'));
  assert.ok(migrationSql.includes('get_cafeteria_crowd_summary'));
  assert.ok(migrationSql.includes('submit_cafeteria_crowd_report'));
  assert.ok(migrationSql.includes('add column if not exists metadata jsonb'));
  assert.ok(migrationSql.includes('add column if not exists cafeteria_prefs jsonb'));

  const panelSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/CafeteriaNoticeInteractivePanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('みんなの混雑状況'));
  assert.ok(panelSrc.includes('アレルゲン除外'));
  assert.ok(panelSrc.includes('お気に入りメニュー通知'));
  assert.ok(panelSrc.includes('キャンパス・食堂'));

  const homeSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/HomeBoardChapter.tsx'),
    'utf8'
  ) + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardOverlays.tsx'), 'utf8')
    + fs.readFileSync(path.join(repoRoot, 'src/components/board/BoardNoticePanes.tsx'), 'utf8');
  assert.ok(homeSrc.includes('CafeteriaNoticeInteractivePanel'));

  const myPageSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/MyPageOverlay.tsx'),
    'utf8'
  );
  assert.ok(myPageSrc.includes('showPushSettings'));
  assert.ok(myPageSrc.includes('useOverlayLock(showPushSettings'));
  assert.ok(panelSrc.includes('resolveDefaultCafeteriaSelection'));

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(repoRoot, 'src/components/home/HomePageContent.tsx'), 'utf8');
  assert.ok(
    pageSrc.includes('selectedCampus && campusData[selectedCampus]'),
    'page.tsx should pass the user-registered selectedCampus (falling back to assignedCampus) to HomeBoardChapter'
  );
});

test('cafeteria campus mapping matches registered user campus and sets default campus/hall selection', async () => {
  const mod = await import('../cafeteriaPayload.ts');

  // Campus name normalization & disambiguation
  assert.equal(mod.matchCafeteriaCampusTab('BKC', ['衣笠', 'BKC', 'OIC']), 'BKC');
  assert.equal(mod.matchCafeteriaCampusTab('衣笠キャンパス', ['衣笠', 'BKC', 'OIC']), '衣笠');
  assert.equal(mod.matchCafeteriaCampusTab('びわこ・くさつ (BKC)', ['衣笠', 'BKC', 'OIC']), 'BKC');
  assert.equal(mod.matchCafeteriaCampusTab('大阪いばらき（OIC）', ['衣笠', 'BKC', 'OIC']), 'OIC');
  assert.equal(mod.matchCafeteriaCampusTab('西早稲田キャンパス', ['早稲田', '西早稲田', '戸山', '所沢']), '西早稲田');
  assert.equal(mod.matchCafeteriaCampusTab('市ヶ谷', ['市ケ谷', '多摩', '小金井']), '市ケ谷');
  assert.equal(mod.matchCafeteriaCampusTab('宝町', ['角間', '宝町・鶴間']), '宝町・鶴間');
  assert.equal(mod.matchCafeteriaCampusTab('朱雀', ['衣笠', 'BKC', 'OIC']), null);

  const halls = [
    { hallId: 'kinugasa_1', name: '以学館食堂', campus: '衣笠', items: [] },
    { hallId: 'bkc_1', name: 'ユニオンカフェテリア', campus: 'BKC', items: [] },
    { hallId: 'bkc_2', name: 'リンクスクエア食堂', campus: 'BKC', items: [] },
    { hallId: 'oic_1', name: 'OIC Cafeteria', campus: 'OIC', items: [] },
  ];
  const campusTabs = ['衣笠', 'BKC', 'OIC'];

  // Defaults to registered campus instead of 'ALL' or first hall of another campus
  const bkcDefault = mod.resolveDefaultCafeteriaSelection({
    halls,
    campusTabs,
    userCampus: 'BKC',
    pinnedHallIds: [],
  });
  assert.equal(bkcDefault.matchedCampus, 'BKC');
  assert.equal(bkcDefault.defaultCampusFilter, 'BKC');
  assert.equal(bkcDefault.defaultHallId, 'bkc_1');

  // Prefers pinned hall inside registered campus, ignoring pins in other campuses
  const bkcPinned = mod.resolveDefaultCafeteriaSelection({
    halls,
    campusTabs,
    userCampus: 'びわこ・くさつ (BKC)',
    pinnedHallIds: ['kinugasa_1', 'bkc_2'],
  });
  assert.equal(bkcPinned.defaultCampusFilter, 'BKC');
  assert.equal(bkcPinned.defaultHallId, 'bkc_2');

  // Falls back to 'ALL' when registered campus has no cafeteria halls
  const suzakuFallback = mod.resolveDefaultCafeteriaSelection({
    halls,
    campusTabs,
    userCampus: '朱雀',
    pinnedHallIds: ['oic_1'],
  });
  assert.equal(suzakuFallback.matchedCampus, null);
  assert.equal(suzakuFallback.defaultCampusFilter, 'ALL');
  assert.equal(suzakuFallback.defaultHallId, 'oic_1');

  // Single campus university keeps filter as 'ALL'
  const singleCampus = mod.resolveDefaultCafeteriaSelection({
    halls: [halls[0]],
    campusTabs: ['衣笠'],
    userCampus: '衣笠',
    pinnedHallIds: [],
  });
  assert.equal(singleCampus.matchedCampus, '衣笠');
  assert.equal(singleCampus.defaultCampusFilter, 'ALL');
  assert.equal(singleCampus.defaultHallId, 'kinugasa_1');
});

test('all 56 universities have verified cafeteria sources (zero generic gakushoku.coop fallback) and synced Edge targets', async () => {
  const sourcesSrc = fs.readFileSync(
    path.join(repoRoot, 'src/data/campusConvenienceSources.ts'),
    'utf8'
  );
  const edgeSrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/sync-campus-convenience/index.ts'),
    'utf8'
  );
  const securitySrc = fs.readFileSync(
    path.join(repoRoot, 'supabase/functions/_shared/security.ts'),
    'utf8'
  );
  const { UNIVERSITIES } = await import('../../data/universities.ts');

  const overridesStart = sourcesSrc.indexOf('const VERIFIED_CONVENIENCE_OVERRIDES');
  const overridesEnd = sourcesSrc.indexOf('function deriveRootUrlFromFeed');
  const overridesBlock = sourcesSrc.slice(overridesStart, overridesEnd);
  for (const uni of UNIVERSITIES) {
    const keyRe = new RegExp(`\\b${uni.id}:\\s*\\{[\\s\\S]*?cafeteriaUrl:\\s*'([^']+)'`);
    const m = overridesBlock.match(keyRe);
    assert.ok(m && m[1], `Missing explicit cafeteriaUrl in VERIFIED_CONVENIENCE_OVERRIDES for ${uni.id}`);
    assert.notEqual(
      m[1],
      'https://gakushoku.coop/',
      `${uni.id} must use a real university-specific cafeteria URL instead of generic gakushoku.coop`
    );
  }

  // Expanded west2 (kwangaku + kindai) and tokai_signage (nagoya + meijo + chukyo)
  assert.ok(sourcesSrc.includes("cafeteriaUrl: 'https://west2-univ.jp/sp/kg.php'"));
  assert.ok(sourcesSrc.includes("cafeteriaUrl: 'https://west2-univ.jp/sp/kinki-univ.php'"));
  assert.ok(sourcesSrc.includes("cafeteriaUrl: 'https://signage.univcoop-tokai.net/smt_menu_ants2/index.php?uv=15'"));
  assert.ok(sourcesSrc.includes("cafeteriaUrl: 'https://signage.univcoop-tokai.net/smt_menu_ants2/index.php?uv=21'"));
  assert.ok(sourcesSrc.includes("cafeteriaUrl: 'https://signage.univcoop-tokai.net/smt_menu_ants2/index.php?uv=17'"));

  // Every DEFAULT_TARGETS entry in sync-campus-convenience must define a cafeteria block
  const targetSection = edgeSrc.slice(
    edgeSrc.indexOf('const DEFAULT_TARGETS:'),
    edgeSrc.indexOf('const UA =')
  );
  const uniIds = [...targetSection.matchAll(/universityId:\s*'([a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(uniIds.length >= 55, `Expected >=55 targets, got ${uniIds.length}`);
  const cafMatches = [...targetSection.matchAll(/cafeteria:\s*\{/g)];
  assert.equal(
    cafMatches.length,
    uniIds.length,
    `Every university target must configure cafeteria (${cafMatches.length}/${uniIds.length})`
  );

  // Edge SSRF allowlist covers newly added official co-op/dining service domains
  for (const domain of [
    'okadai.coop',
    'kgucoop.or.jp',
    'univcoop-tokai.net',
    'aogaku-kobaikai.com',
    'cit-s.com',
    'g-shinshinkai.co.jp',
  ]) {
    assert.ok(securitySrc.includes(`'${domain}'`), `security.ts missing allowlist domain ${domain}`);
  }
});
