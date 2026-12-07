-- Add '交流' purpose tag to campus_icebreaker_requests allowed values (matches src/lib/campusFeed.ts).
ALTER TABLE public.campus_icebreaker_requests
  DROP CONSTRAINT IF EXISTS campus_icebreaker_requests_purpose_tag_check;

ALTER TABLE public.campus_icebreaker_requests
  ADD CONSTRAINT campus_icebreaker_requests_purpose_tag_check CHECK (
    purpose_tag IN (
      '学食・ランチ',
      '空きコマカフェ',
      '試験・レポート',
      '就活・ES相談',
      '趣味・サークル',
      '交流',
      '🍚 学食・ランチ',
      '☕ 空きコマカフェ',
      '📚 試験・レポート',
      '💼 就活・ES相談',
      '🎯 趣味・サークル',
      '🤝 交流'
    )
  );
