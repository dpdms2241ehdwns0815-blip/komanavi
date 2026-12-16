import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
  );
  assert.ok(homeSrc.includes('CafeteriaNoticeInteractivePanel'));

  const myPageSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/MyPageOverlay.tsx'),
    'utf8'
  );
  assert.ok(myPageSrc.includes('showPushSettings'));
  assert.ok(myPageSrc.includes('useOverlayLock(showPushSettings'));
});
