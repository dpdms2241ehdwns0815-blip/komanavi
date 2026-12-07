import type { PostItem } from '@/types/komanavi';

export interface QaSimulatedReply {
  text: string;
  senderName?: string;
  senderMeta?: string;
}

function pickFrom<T>(items: readonly T[], seedText: string): T {
  let hash = 0;
  for (let i = 0; i < seedText.length; i++) {
    hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  return items[hash % items.length];
}

export function generateQaDmReply(
  peerName: string,
  userText: string,
  category: '友だち' | 'サークル' | '公式・通知'
): string {
  const t = userText.trim();
  if (category === 'サークル') {
    if (/(参加|行きます|いく|OK|了解)/.test(t)) {
      return `${peerName}: 参加連絡ありがとうございます！当日お待ちしてます〜`;
    }
    if (/(時間|場所|どこ|何時)/.test(t)) {
      return '集合はいつもの学生会館前（開始10分前）です！遅れそうな時はまた連絡ください〜';
    }
    return pickFrom(
      [
        '連絡ありがとうございます！メンバーにも共有しておきますね',
        '了解です！今週の活動もよろしくお願いします🙌',
        '助かります！また予定変更あったらここで流しますね',
      ],
      `${peerName}:${t}`
    );
  }

  if (/(\[スタンプ\]|スタンプ|🙌|👍|😊)/.test(t)) {
    return pickFrom(
      ['了解〜！またあとで話そ', 'わーい！またキャンパスで会おう〜', 'おつかれ！今週もがんばろ👍'],
      t
    );
  }
  if (/(集合|待ち合わせ|今どこ|ここ|マップ|場所)/.test(t)) {
    return pickFrom(
      [
        'いま図書館の横あたりにいる！5分くらいでそっち向かえるよ',
        'ちょうど1号館出たところ！そっち行くね〜',
        '生協前のベンチ空いてたからそこで待ってるよ！',
      ],
      t
    );
  }
  if (/(空きコマ|ひま|暇|お茶|カフェ|スタバ|コーヒー|ランチ|飯|ご飯|学食|お昼)/.test(t)) {
    return pickFrom(
      [
        'ちょうど今その時間空いてる！カフェか生協前で合流しよ〜',
        'いいね！12:20くらいに食堂前どう？混む前に行きたい',
        'めっちゃ行きたい！5分後くらいに出られそうだよ☕',
      ],
      t
    );
  }
  if (/(授業|講義|レジュメ|ノート|課題|レポート|テスト|過去問|休講|出席)/.test(t)) {
    return pickFrom(
      [
        'それ気になってた！あとでレジュメ写真撮って送るね',
        'わかる、今回の範囲むずいよね…。空きコマに一緒に整理しよ！',
        '助かる！！昨日のメモまとめてあるから後で共有するよ〜',
      ],
      t
    );
  }
  if (/(ありがとう|助かる|了解|おけ|OK)/.test(t)) {
    return pickFrom(
      ['いえいえ！また何かあったら言ってね〜', 'りょーかい！またあとで〜', 'こちらこそありがとう！'],
      t
    );
  }
  return pickFrom(
    [
      'そうなんだ！今日キャンパスいるならあとで少し話そ〜',
      'わかる〜！授業終わったらまた連絡するね',
      'いいね👍 次の空きコマいつだっけ？',
      '了解！今日も1日乗り切ろ〜',
    ],
    `${peerName}:${t}`
  );
}

export function generateQaKomaReply(
  peerName: string,
  userText: string,
  isOneTimePhoto = false
): string {
  if (isOneTimePhoto) {
    return pickFrom(
      [
        'おっ、写真見ました！雰囲気めっちゃいいですね〜',
        'ナイス写真！キャンパス近くですか？今度行ってみたいです',
        'すごい綺麗に撮れてますね！こっちも今度1枚送ります📷',
      ],
      peerName
    );
  }
  const t = userText.trim();
  if (/(空きコマ|お茶|カフェ|ごはん|ご飯|ランチ|学食)/.test(t)) {
    return pickFrom(
      [
        'ぜひぜひ！今週の木曜とか空きコマ合いますか？',
        'いいですね！まずは学内のカフェで30分くらいお話ししましょ〜',
        'うれしいです！今度お昼休みか空きコマにぜひ☕',
      ],
      `${peerName}:${t}`
    );
  }
  if (/(授業|履修|テスト|試験|ゼミ|課題|勉強)/.test(t)) {
    return pickFrom(
      [
        '同じ授業あるの心強いです！テスト前に情報交換したいです',
        '課題進めるの大変ですよね…今度図書館で一緒に作業しましょ！',
        'そうなんですね！レジュメとかもし共有できたら嬉しいです',
      ],
      `${peerName}:${t}`
    );
  }
  if (/(よろしく|はじめまして|見ました|ありがとう)/.test(t)) {
    return pickFrom(
      [
        'こちらこそよろしくお願いします！普段どのキャンパスが多いですか？',
        'メッセージありがとうございます！共通の趣味多くて嬉しいです〜',
        'よろしくお願いします！空きコマのタイミング合えばぜひお話ししましょ😊',
      ],
      `${peerName}:${t}`
    );
  }
  return pickFrom(
    [
      'そうなんですね！ちなみに今週の空きコマっていつ頃ですか？',
      'わかります〜！今度キャンパスで見かけたら声かけますね',
      'いい感じです！また授業の合間にゆっくりお話ししましょ〜',
    ],
    `${peerName}:${t}`
  );
}

export function generateQaGroupMemberReply(
  members: Array<{ name: string; campusMeta?: string }>,
  myName: string,
  userText: string
): QaSimulatedReply {
  const candidates = members.filter((m) => m.name && m.name !== myName);
  const chosen = candidates.length > 0
    ? pickFrom(candidates, userText)
    : { name: 'はるか', campusMeta: '法学部 3回生' };
  const t = userText.trim();
  let replyText = '';
  if (/(参加|いき|行き|おじゃま|よろしく)/.test(t)) {
    replyText = 'ようこそ！空きコマや放課後に気軽に顔出してください〜！';
  } else if (/(いつ|時間|場所|どこ|集合|今日|明日)/.test(t)) {
    replyText = '次の集まりは今週水曜の空きコマに図書館2Fで予定してます！途中参加もOKです👍';
  } else if (/(課題|テスト|過去問|勉強|レポート)/.test(t)) {
    replyText = 'ちょうど同じテーマ進めてるメンバーいますよ！よかったら一緒にやりましょ〜';
  } else {
    replyText = pickFrom(
      [
        'ナイス共有です！自分もちょうど気になってました',
        'わかります〜！また予定立てて集まりましょう🙌',
        'ありがとうございます！日程タブにも反映できそうですね',
      ],
      `${chosen.name}:${t}`
    );
  }
  return {
    senderName: chosen.name,
    senderMeta: chosen.campusMeta || '在学生',
    text: replyText,
  };
}

export function generateQaBoardComment(
  postTitle: string,
  userText: string,
  isUserPost: boolean
): { text: string; isOp: boolean } {
  const t = `${postTitle} ${userText}`.trim();
  if (isUserPost) {
    if (/(フリマ|譲|売|円|教科書|六法)/.test(t)) {
      return { isOp: false, text: 'まだ募集中でしょうか？正門前での受け渡し希望です！' };
    }
    if (/(授業|履修|過去問|レジュメ|テスト|試験|レポート)/.test(t)) {
      return { isOp: false, text: '昨年の傾向だと配布プリントの太字部分と演習例題が中心でしたよ！' };
    }
    if (/(サークル|部活|新歓|募集)/.test(t)) {
      return { isOp: false, text: '見学行ってみたいです！活動曜日と時間教えてもらえますか？' };
    }
    return {
      isOp: false,
      text: pickFrom(
        [
          'ちょうど同じこと気になってました！共有ありがとうございます',
          'さっき同じ場所通りましたが結構空いてましたよ〜',
          'なるほど、参考になります！',
        ],
        t
      ),
    };
  }
  return {
    isOp: true,
    text: pickFrom(
      [
        'コメントありがとうございます！めっちゃ助かります🙏',
        '教えてくれてありがとうございます、確認してみます！',
        'そうなんですね！参考になりました！',
      ],
      t
    ),
  };
}

export function generateQaFeedComment(
  caption: string,
  isMyPost: boolean,
  authorName: string
): { authorName: string; authorMeta: string; text: string } {
  if (isMyPost) {
    return pickFrom(
      [
        { authorName: 'はるか', authorMeta: '法3回生', text: 'めっちゃいい雰囲気ですね！今度そこ行ってみたいです☕' },
        { authorName: 'そうた', authorMeta: '映像2回生', text: '構図すごく綺麗！空きコマに撮ったんですか？' },
        { authorName: 'みお', authorMeta: '国関3回生', text: 'ナイス投稿です🙌 キャンパス同じなので見かけたらぜひ！' },
      ],
      caption
    );
  }
  return {
    authorName,
    authorMeta: '投稿者',
    text: pickFrom(
      [
        'コメントありがとうございます！今度ぜひお話ししましょう〜',
        'うれしいです！キャンパス内でよくいるので気軽にリクエストください😊',
        'ありがとうございます🙌 次の空きコマにでもぜひ！',
      ],
      `${authorName}:${caption}`
    ),
  };
}

export const QA_PULSE_BOARD_POSTS: ReadonlyArray<
  Omit<PostItem, 'id' | 'time' | 'createdMinutesAgo' | 'liked' | 'reports' | 'reportedByMe' | 'blinded' | 'hidden'>
> = [
  {
    board: '何でも板',
    author: '匿名',
    authorRankBadge: 'Lv.9 4回生',
    anon: true,
    title: '生協カフェの季節限定ラテ、今日から始まってた！',
    body: '思ったより甘さ控えめで課題のお供にちょうどよかったです。3限前はまだ空いてました。',
    likes: 12,
    comments: [],
  },
  {
    board: '履修・過去問',
    author: '匿名',
    authorRankBadge: 'Lv.12 講師',
    anon: true,
    title: '統計学基礎の小テスト、公式シート持ち込みOKらしい',
    body: '昨日の講義で先生がアナウンスしてました。A4両面1枚まで手書き可とのことです。',
    likes: 27,
    comments: [],
  },
  {
    board: 'バイト・生活',
    author: '匿名',
    authorRankBadge: 'Lv.8 3回生',
    anon: true,
    title: '西門近くのうどん屋、学割で大盛り無料になってた',
    body: '学生証見せるだけでOKでした。12:30過ぎると少し並びます。',
    likes: 19,
    comments: [],
  },
];

export const QA_PULSE_FRIEND_NOTES: ReadonlyArray<{
  threadId: string;
  name: string;
  doodleIdx: number;
  texts: string[];
}> = [
  {
    threadId: 'dm1',
    name: 'はるか',
    doodleIdx: 26,
    texts: ['図書館2F窓側で勉強中📚', '3限空きコマでカフェいるよ☕', 'お昼ごはん一緒に行ける人'],
  },
  {
    threadId: 'dm2',
    name: 'けんじ',
    doodleIdx: 27,
    texts: ['ゼミ発表スライド仕上げ中💻', '1号館前で休憩中〜', '憲法Ⅰレジュメ募集中'],
  },
  {
    threadId: 'dm4',
    name: 'みんそ',
    doodleIdx: 30,
    texts: ['TOEIC単語やってます🎧', '生協の抹茶ラテおいしい', 'コーヒー飲みながら課題中'],
  },
];
