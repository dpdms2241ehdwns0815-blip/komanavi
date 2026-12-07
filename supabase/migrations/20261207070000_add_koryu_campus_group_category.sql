-- Add '交流' category to KomaTomo campus_groups allowed recruitment categories.
ALTER TABLE public.campus_groups
  DROP CONSTRAINT IF EXISTS campus_groups_category_check;

ALTER TABLE public.campus_groups
  ADD CONSTRAINT campus_groups_category_check CHECK (
    category IN (
      '勉強・試験',
      '就活・ゼミ',
      'ごはん・カフェ',
      '交流',
      'スポーツ・運動',
      '留学・語学',
      'プログラミング・制作',
      'ゲーム・エンタメ',
      '音楽・アート',
      '趣味・サークル',
      '空きコマ'
    )
  );
