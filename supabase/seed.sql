-- =============================================================================
-- コマナビ (KomaNavi) — Initial Syllabus & Campus Notices Seed
-- Run in Supabase SQL Editor AFTER supabase/schema.sql
-- =============================================================================

-- 1. Ritsumeikan 2027 Spring Syllabus Courses (Idempotent)
insert into public.courses (
  university_id, semester, course_code, title, professor, campus_code, room,
  day_of_week, period, credits, eval_breakdown, ai_summary_ko, ai_summary_en, ai_tags, exam_info
) values
  (
    'ritsumei', '2027-spring', 'LAW1021', 'リーガル・ライティング', '松田 健太郎', 'kinugasa', '以学館103',
    0, 1, 2.0,
    '{"summary":"平常点 60% / 期末課題 40%","jp":"法的文章の基本構成と判例引用ルールを学ぶ導入科目。毎週の小課題提出が成績の軸。"}'::jsonb,
    '법률 문장 구성과 판례 인용 규칙을 배우는 입문 과목. 시험 없이 매주 소과제와 출석 비중이 높음.',
    'Introductory legal writing & citation course graded mainly via weekly short tasks and attendance.',
    array['#テストなし', '#出席重視', '#楽単傾向'],
    '期末レポート提出'
  ),
  (
    'ritsumei', '2027-spring', 'LAW2040', '行政法総論Ⅰ', '西村 祐子', 'kinugasa', '存心館201',
    0, 3, 2.0,
    '{"summary":"期末筆記 100%","jp":"行政行為の効力と行政手続法を体系的に解説。レジュメの事例解説が分かりやすい。"}'::jsonb,
    '행정행위 효력과 행정절차법을 다루는 전공 과목. 기말 100%이지만 레주메 정리와 육법 지참이 가능함.',
    'Administrative law fundamentals; 100% essay exam with statutory book allowed.',
    array['#六法持込可', '#論述100%', '#レジュメ充実'],
    '7/21(火) 3限 · 筆記(六法持込可)'
  ),
  (
    'ritsumei', '2027-spring', 'GEN1102', '京都文化と観光論', '藤原 直樹', 'kinugasa', '敬学館101',
    1, 1, 2.0,
    '{"summary":"平常点 100% (リアクションペーパー)","jp":"京都の歴史遺産と現代観光産業の課題をフィールド視点で学ぶ教養講義。"}'::jsonb,
    '교토의 문화유산과 관광 산업을 다루는 교양 강의. 시험 없이 매주 수업 후 3줄 코멘트 제출로 평가.',
    'Liberal arts course on Kyoto heritage & tourism; graded 100% by weekly reaction papers.',
    array['#テストなし', '#出席重視', '#留学生人気'],
    '試験なし (毎時コメント提出)'
  ),
  (
    'ritsumei', '2027-spring', 'BUS2110', 'マーケティング戦略論', '佐伯 恵美', 'oic', 'A棟204',
    2, 2, 2.0,
    '{"summary":"グループ発表 40% / レポート 60%","jp":"実在企業のブランド戦略をケーススタディ形式で分析する実践科目。"}'::jsonb,
    '실제 기업의 브랜드 전략을 케이스 스터디로 분석하는 과목. 팀 발표와 기말 리포트 중심.',
    'Case-study based marketing strategy course with group presentations and final report.',
    array['#テストなし', '#グループワーク', '#A+率高め'],
    '最終週グループプレゼン'
  ),
  (
    'ritsumei', '2027-spring', 'INF1050', '統計データ解析基礎', '大森 崇史', 'bkc', 'コラーニングハウスⅠ',
    2, 4, 2.0,
    '{"summary":"オンライン小テスト 50% / 期末CBT 50%","jp":"RとExcelを用いた記述統計・仮説検定の基礎をハンズオンで習得。"}'::jsonb,
    '통계 기초와 가설 검정을 실습으로 배우는 과목. 자료 지참 가능 CBT 시험과 온라인 퀴즈로 구성.',
    'Hands-on introductory statistics using Excel/R with open-note CBT exam.',
    array['#持込可', '#オンデマンド補助', '#理系基礎'],
    '7/23(木) 4限 · CBT(資料持込可)'
  ),
  (
    'ritsumei', '2027-spring', 'LAW2210', '刑法各論Ⅰ', '井上 雅之', 'kinugasa', '以学館2号',
    3, 3, 2.0,
    '{"summary":"中間小テスト 20% / 期末試験 80%","jp":"財産犯を中心とした各論の判例・学説対立を丁寧に整理する法学部コア科目。"}'::jsonb,
    '재산죄 중심의 형법 각론 판례와 학설 대립을 정리하는 법학부 핵심 과목.',
    'Core criminal law seminar covering property offenses and Supreme Court precedents.',
    array['#六法持込可', '#過去問重視'],
    '7/24(金) 3限 · 筆記(六法持込可)'
  ),
  (
    'ritsumei', '2027-spring', 'ENG2030', 'Global Media Discussion', 'E. Carter', 'kinugasa', '清心館302',
    4, 2, 2.0,
    '{"summary":"授業参加 50% / 最終プレゼン 50%","jp":"国際ニュースを題材に英語でディスカッションを行う少人数演習。"}'::jsonb,
    '국제 뉴스를 주제로 영어로 토론하는 소인수 수업. 시험 없이 참여도와 최종 발표로 평가.',
    'Small-group English discussion seminar analyzing global news topics; no written final.',
    array['#英語開講', '#出席重視', '#テストなし'],
    '英語スピーチ発表'
  ),
  (
    'ritsumei', '2027-spring', 'ECN1040', '現代社会とファイナンス', '村上 俊介', 'kinugasa', '存心館102',
    4, 4, 2.0,
    '{"summary":"小レポート 30% / 期末マークシート 70%","jp":"身近な金利・為替・資産形成の仕組みを初心者向けに解説する入門科目。"}'::jsonb,
    '금리·환율·자산 관리 원리를 입문자 눈높이로 설명하는 인기 교양 과목.',
    'Accessible introduction to interest rates, FX, and personal finance; multiple-choice final.',
    array['#楽単傾向', '#持込不可', '#教養推奨'],
    '7/25(土) 4限 · マークシート'
  )
on conflict (university_id, semester, course_code) do nothing;

-- 2. Initial Ritsumeikan Transit & University Notices (Idempotent)
insert into public.university_notices (university_id, category, is_important, title, body)
select v.university_id, v.category, v.is_important, v.title, v.body
from (values
  (
    'ritsumei',
    'transit',
    true,
    'JR嵯峨野線 ダイヤ乱れ（遅延証明発行中）',
    '嵯峨嵐山〜二条駅間の信号確認により約15分の遅れが発生しています。1限遅刻時はJR遅延証明書をmanaba+Rから提出してください。'
  ),
  (
    'ritsumei',
    'university',
    false,
    '2027年度春学期 履修登録確認・取消期間（5/1締切）',
    'Web履修システムにて登録科目の最終確認および履修取消申請が可能です。CAP上限（22単位）を超過していないか必ず確認してください。'
  ),
  (
    'ritsumei',
    'course',
    false,
    '憲法Ⅰ 第4回レジュメPDF公開のお知らせ',
    '来週火曜2限「憲法Ⅰ（以学館1号ホール）」の配布レジュメがmanaba+Rにアップロードされました。'
  )
) as v(university_id, category, is_important, title, body)
where not exists (
  select 1 from public.university_notices n
  where n.university_id = v.university_id and n.title = v.title
);
