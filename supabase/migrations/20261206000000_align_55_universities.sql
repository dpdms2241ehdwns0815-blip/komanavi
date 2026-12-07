begin;

-- Snapshot of data/univ_v2_55_manifest.json. DB IDs are also the public R2 keys.
alter table public.universities add column if not exists is_active boolean;
alter table public.universities alter column is_active set default false;

create temporary table launch_universities (
  id text primary key,
  name text not null,
  short_name text not null,
  student_domain text not null,
  monogram text not null,
  region text not null,
  scale_tier text not null,
  gpa_scale text not null,
  syllabus_url text not null
) on commit drop;

insert into launch_universities values
  ('utokyo', '東京大学', '東大', 'g.ecc.u-tokyo.ac.jp', '東', '関東', 'top', '4.0', 'https://catalog.he.u-tokyo.ac.jp/'),
  ('kyoto', '京都大学', '京大', 'kyoto-u.ac.jp', '京', '関西', 'top', '4.0', 'https://www.z.k.kyoto-u.ac.jp/zenkyo/list'),
  ('osaka', '大阪大学', '阪大', 'ecs.osaka-u.ac.jp', '阪', '関西', 'both', '4.0', 'https://koan.osaka-u.ac.jp/syllabus_ex/campus'),
  ('tohoku', '東北大学', '東北大', 'dc.tohoku.ac.jp', '東', '北海道・東北', 'both', '4.0', 'https://qsl.cds.tohoku.ac.jp/'),
  ('nagoya', '名古屋大学', '名大', 's.thers.ac.jp', '名', '中部・北陸', 'top', '4.3', 'https://syllabus.adm.nagoya-u.ac.jp/affiliation_selection_2026.html'),
  ('hokudai', '北海道大学', '北大', 'eis.hokudai.ac.jp', '北', '北海道・東北', 'both', '4.3', 'https://gakumu.academic.hokudai.ac.jp/Portal/Public/Syllabus/SearchMain.aspx'),
  ('isct', '東京科学大学', '科学大', 'm.isct.ac.jp', '科', '関東', 'top', '4.0', 'https://syllabus.s.isct.ac.jp/search'),
  ('hitotsubashi', '一橋大学', '一橋', 'g.hit-u.ac.jp', '一', '関東', 'top', '4.0', 'https://syllabus.cels.hit-u.ac.jp/syllabus/'),
  ('kobe', '神戸大学', '神大', 'stu.kobe-u.ac.jp', '神', '関西', 'top', '4.3', 'https://kym22-web.ofc.kobe-u.ac.jp/campussy/'),
  ('chiba', '千葉大学', '千葉大', 'chiba-u.jp', '千', '関東', 'top', '4.0', 'https://syllabus.gs.chiba-u.jp/'),
  ('hiroshima', '広島大学', '広大', 'hiroshima-u.ac.jp', '広', '中国・四国', 'top', '4.0', 'https://momiji.hiroshima-u.ac.jp/syllabusHtml/'),
  ('okayama', '岡山大学', '岡大', 's.okayama-u.ac.jp', '岡', '中国・四国', 'top', '4.0', 'https://kyomu.adm.okayama-u.ac.jp/Portal/Public/Syllabus/SearchMain.aspx'),
  ('kanazawa', '金沢大学', '金大', 'stu.kanazawa-u.ac.jp', '金', '中部・北陸', 'top', '4.0', 'https://eduweb.sta.kanazawa-u.ac.jp/portal/Public/Syllabus/SearchMain.aspx'),
  ('niigata', '新潟大学', '新大', 'cc.niigata-u.ac.jp', '新', '中部・北陸', 'top', '4.0', 'https://syllabus.niigata-u.ac.jp/'),
  ('shinshu', '信州大学', '信大', 'shinshu-u.ac.jp', '信', '中部・北陸', 'top', '4.0', 'https://lms.ealps.shinshu-u.ac.jp/syllabus/'),
  ('ynu', '横浜国立大学', '横国', 'ynu.jp', '横', '関東', 'top', '4.0', 'https://risyu.jmk.ynu.ac.jp/gakumu_portal/Public/Syllabus/'),
  ('tufs', '東京外国語大学', '東外大', 'tufs.ac.jp', '外', '関東', 'top', '4.0', 'https://gakumu-web1.tufs.ac.jp/portal/Public/Syllabus/SylSearchMain.aspx'),
  ('ocha', 'お茶の水女子大学', 'お茶大', 'ocha.ac.jp', '茶', '関東', 'top', '4.0', 'https://tw.ao.ocha.ac.jp/Syllabus/'),
  ('tmu', '東京都立大学', '都立大', 'ed.tmu.ac.jp', '都', '関東', 'top', '4.0', 'https://kyouikujouhou.eas.tmu.ac.jp/syllabus/flame.html'),
  ('sophia', '上智大学', '上智', 'eagle.sophia.ac.jp', '上', '関東', 'top', '4.0', 'https://scs.cl.sophia.ac.jp/campusweb/campussquare.do?_flowId=JochiSYW0009000-flow'),
  ('meiji', '明治大学', '明治', 'meiji.ac.jp', 'M', '関東', 'both', '4.0', 'https://www.oh-o.meiji.ac.jp/syllabus/search?langCd=ja'),
  ('aogaku', '青山学院大学', '青学', 'aoyama.jp', 'A', '関東', 'both', '4.0', 'https://syllabus.aoyama.ac.jp/'),
  ('rikkyo', '立教大学', '立教', 'rikkyo.ac.jp', '立', '関東', 'both', '4.0', 'https://sy.rikkyo.ac.jp/web/web_search.php'),
  ('chuo', '中央大学', '中央', 'g.chuo-u.ac.jp', 'C', '関東', 'both', '4.0', 'https://syllabus.chuo-u.ac.jp/syllabus/conditions/'),
  ('hosei', '法政大学', '法政', 'stu.hosei.ac.jp', '法', '関東', 'both', '4.0', 'https://syllabus.hosei.ac.jp/web/web_search.php'),
  ('kansai', '関西大学', '関大', 'kansai-u.ac.jp', 'K', '関西', 'both', '4.0', 'https://syllabus3.jm.kansai-u.ac.jp/syllabus/search/kamoku/KamokuSearchTop.html'),
  ('kwangaku', '関西学院大学', '関学', 'kwansei.ac.jp', 'K', '関西', 'both', '4.0', 'https://syllabus.kwansei.ac.jp/'),
  ('doshisha', '同志社大学', '同志社', 'mail.doshisha.ac.jp', 'D', '関西', 'both', '4.0', 'https://syllabus.doshisha.ac.jp/'),
  ('ritsumei', '立命館大学', '立命館', 'ed.ritsumei.ac.jp', 'R', '関西', 'both', '5.0', 'https://syllabus.ritsumei.ac.jp/syllabus/s/?language=ja'),
  ('icu', '国際基督教大学', 'ICU', 'icu.ac.jp', 'I', '関東', 'top', '4.0', 'https://campus.icu.ac.jp/public/ehandbook/SearchCourseAndSyllabus.aspx'),
  ('nihon', '日本大学', '日大', 'nihon-u.ac.jp', '日', '関東', 'large', '4.0', 'https://www.nihon-u.ac.jp/disclosure/education/detail/'),
  ('komazawa', '駒澤大学', '駒澤', 'komazawa-u.ac.jp', '駒', '関東', 'large', '4.0', 'https://www.komazawa-u.ac.jp/~kyoumu/syllabus_html2026/'),
  ('senshu', '専修大学', '専修', 'senshu-u.jp', '専', '関東', 'large', '4.0', 'https://syllabus.acc.senshu-u.ac.jp/syllsenshu/slbssrch.do'),
  ('kindai', '近畿大学', '近大', 'kindai.ac.jp', '近', '関西', 'large', '4.0', 'https://syllabus.itp.kindai.ac.jp/customer/Form/sy01000.aspx'),
  ('ryukoku', '龍谷大学', '龍谷', 'mail.ryukoku.ac.jp', '龍', '関西', 'large', '4.0', 'https://syllabus.ws.ryukoku.ac.jp/acrsw/CSylNoSSO/CNoSSO.do'),
  ('kyotosangyo', '京都産業大学', '京産', 'cc.kyoto-su.ac.jp', '産', '関西', 'large', '4.0', 'https://syllabus.kyoto-su.ac.jp/syllabus_search/'),
  ('konan', '甲南大学', '甲南', 'konan-u.ac.jp', '甲', '関西', 'large', '4.0', 'https://spoon.adm.konan-u.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006'),
  ('meijigakuin', '明治学院大学', '明学', 'mail.meijigakuin.ac.jp', '明', '関東', 'large', '4.0', 'https://askyomu.meijigakuin.ac.jp/unias/UnSSOLoginControlFree'),
  ('teikyo', '帝京大学', '帝京', 'teikyo-u.ac.jp', '帝', '関東', 'large', '4.0', 'https://syllabus.cs.teikyo-u.ac.jp/syllabus/campussquare.do'),
  ('fukuoka', '福岡大学', '福大', 'cis.fukuoka-u.ac.jp', '福', '九州・沖縄', 'large', '4.0', 'https://acex.jsysneo.fukuoka-u.ac.jp/kyogaku/syllabus/syllabus/public_html/index.php'),
  ('chibatech', '千葉工業大学', '千葉工', 's.chibakoudai.jp', '千', '関東', 'large', '4.0', 'https://portal.chibatech.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml?guestlogin=Kmh006'),
  ('gakushuin', '学習院大学', '学習院', 'gakushuin.ac.jp', '学', '関東', 'top', '4.0', 'https://g-port.univ.gakushuin.ac.jp/campusweb_gk/slbssrch.do'),
  ('kokugakuin', '國學院大學', '國學院', 'kokugakuin.ac.jp', '國', '関東', 'large', '4.0', 'https://ksmapy.kokugakuin.ac.jp/uprx/up/pk/pky001/Pky00101.xhtml'),
  ('seikei', '成蹊大学', '成蹊', 'cc.seikei.ac.jp', '蹊', '関東', 'top', '4.0', 'https://portal.seikei.ac.jp/campusweb/slbssrch.do'),
  ('shibaura', '芝浦工業大学', '芝浦工', 'shibaura-it.ac.jp', '芝', '関東', 'both', '4.0', 'https://syllabus.sic.shibaura-it.ac.jp/index.html.ja'),
  ('meijo', '名城大学', '名城', 'ccmailg.meijo-u.ac.jp', '城', '中部・北陸', 'large', '4.0', 'https://gkmsyllabus.meijo-u.ac.jp/camweb/slbssrch.do'),
  ('chukyo', '中京大学', '中京', 'm.chukyo-u.ac.jp', '中', '中部・北陸', 'large', '4.0', 'https://manabo.cnc.chukyo-u.ac.jp/addon/syllabus'),
  ('tohokugakuin', '東北学院大学', '東北学院', 'g.tohoku-gakuin.ac.jp', '学', '北海道・東北', 'large', '4.0', 'https://www.tohoku-gakuin.ac.jp/campuslife/school/'),
  ('kagoshima', '鹿児島大学', '鹿大', 'kadai.jp', '鹿', '九州・沖縄', 'top', '4.0', 'https://syllabus11.kuas.kagoshima-u.ac.jp/showSearch/ja'),
  ('tsukuba', '筑波大学', '筑波', 'u.tsukuba.ac.jp', '筑', '関東', 'top', '4.3', 'https://kdb.tsukuba.ac.jp/'),
  ('waseda', '早稲田大学', '早稲田', 'akane.waseda.jp', 'W', '関東', 'both', '4.0', 'https://www.wsl.waseda.jp/syllabus/JAA101.php'),
  ('kyushu', '九州大学', '九大', 's.kyushu-u.ac.jp', '九', '九州・沖縄', 'both', '4.0', 'https://ku-portal.kyushu-u.ac.jp/campusweb/slbsskgr.do'),
  ('tus', '東京理科大学', '理科大', 'ed.tus.ac.jp', '理', '関東', 'both', '4.0', 'https://www.tus.ac.jp/academics/degree/syllabus/'),
  ('toyo', '東洋大学', '東洋', 'toyo.jp', '東', '関東', 'large', '4.0', 'https://g-sys.toyo.ac.jp/syllabus/'),
  ('kumamoto', '熊本大学', '熊大', 'st.kumamoto-u.ac.jp', '熊', '九州・沖縄', 'top', '4.0', 'https://syllabus.kumamoto-u.ac.jp/');

-- The legacy schema stores email_domains/monogram; the Japanese v5 schema stores domain/short_name;
-- upgraded production instances carry both sets of columns.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'universities' and column_name = 'short_name'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'universities' and column_name = 'monogram'
  ) then
    insert into public.universities (
      id, name, short_name, domain, mono, monogram, email_domains, region, tier, scale_tier, gpa_scale,
      campus_radius_mode, syllabus_public_url, gpa_formula_note, reverify_cycle, is_active
    )
    select id, name, short_name, '@' || student_domain, monogram, monogram, array[student_domain],
      region, scale_tier, scale_tier, gpa_scale,
      case when id in ('tsukuba', 'kyushu', 'hokudai', 'tohoku', 'hiroshima', 'okayama', 'niigata', 'chuo')
        then 'suburban' else 'urban' end,
      syllabus_url, '大学の成績評価基準を参照', '年度ごと', true
    from launch_universities
    on conflict (id) do update set
      name = excluded.name,
      short_name = excluded.short_name,
      domain = excluded.domain,
      mono = excluded.mono,
      monogram = excluded.monogram,
      email_domains = excluded.email_domains,
      region = excluded.region,
      tier = excluded.tier,
      scale_tier = excluded.scale_tier,
      gpa_scale = excluded.gpa_scale,
      syllabus_public_url = excluded.syllabus_public_url,
      is_active = true;
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'universities' and column_name = 'short_name'
  ) then
    insert into public.universities (
      id, name, short_name, domain, mono, region, tier, gpa_scale,
      campus_radius_mode, syllabus_public_url, gpa_formula_note, reverify_cycle, is_active
    )
    select id, name, short_name, '@' || student_domain, monogram, region, scale_tier, gpa_scale,
      case when id in ('tsukuba', 'kyushu', 'hokudai', 'tohoku', 'hiroshima', 'okayama', 'niigata', 'chuo')
        then 'suburban' else 'urban' end,
      syllabus_url, '大学の成績評価基準を参照', '年度ごと', true
    from launch_universities
    on conflict (id) do update set
      name = excluded.name,
      short_name = excluded.short_name,
      domain = excluded.domain,
      region = excluded.region,
      syllabus_public_url = excluded.syllabus_public_url,
      is_active = true;
  else
    insert into public.universities (
      id, name, monogram, email_domains, region, scale_tier, gpa_scale, is_active
    )
    select id, name, monogram, array[student_domain], region, scale_tier, gpa_scale, true
    from launch_universities
    on conflict (id) do update set
      name = excluded.name,
      email_domains = excluded.email_domains,
      region = excluded.region,
      is_active = true;
  end if;
end;
$$;

-- Keep legacy rows and every foreign-key reference. Only the launch roster is active.
-- This also covers keio, omu, tokai, kanagawa, kansaigaidai, dokkyo, nodai, and saitama.
update public.universities as u
set is_active = false
where u.is_active is distinct from false
  and not exists (select 1 from launch_universities as a where a.id = u.id);

alter table public.universities alter column is_active set not null;

-- Keep the existing read policies and restrict directory visibility to active rows.
drop policy if exists universities_active_directory on public.universities;
create policy universities_active_directory on public.universities
  as restrictive for select to anon, authenticated using (is_active);

commit;
