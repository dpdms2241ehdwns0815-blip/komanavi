import type { CampusFeedCategory, CampusFeedPost } from '@/lib/campusFeed';
import type { PostComment, PostItem } from '@/types/komanavi';

export interface QaSimulatedReply {
  text: string;
  senderName?: string;
  senderMeta?: string;
}

export interface QaPersona {
  id: string;
  name: string;
  faculty: string;
  grade: string;
  meta: string;
  doodleIdx: number;
  tone: 'casual' | 'polite' | 'energetic' | 'calm';
  campusSpot: string;
  interests: string[];
}

export const AI_QA_PERSONAS: readonly QaPersona[] = [
  { id: 'ai_haruka', name: 'はるか', faculty: '法学部', grade: '3回生', meta: '法3回生', doodleIdx: 26, tone: 'casual', campusSpot: '中央図書館 2F', interests: ['カフェ', '公務員', '憲法'] },
  { id: 'ai_kenji', name: 'けんじ', faculty: '経営学部', grade: '3回生', meta: '経営3回生', doodleIdx: 27, tone: 'casual', campusSpot: '生協カフェ', interests: ['マーケティング', 'バイト', 'ラーメン'] },
  { id: 'ai_minso', name: 'みんそ', faculty: '国際関係学部', grade: '2回生', meta: '国関2回生', doodleIdx: 30, tone: 'polite', campusSpot: 'グローバルコモンズ', interests: ['TOEIC', '韓国語', '洋楽'] },
  { id: 'ai_yui', name: 'ゆい', faculty: '法学部', grade: '3回生', meta: '法3回生', doodleIdx: 23, tone: 'energetic', campusSpot: '1号館ラウンジ', interests: ['映画', 'スイーツ', 'ゼミ'] },
  { id: 'ai_takumi', name: 'たくみ', faculty: '情報理工学部', grade: '2回生', meta: '情報2回生', doodleIdx: 14, tone: 'calm', campusSpot: '情報棟ラボ', interests: ['プログラミング', 'AI', 'コーヒー'] },
  { id: 'ai_souta', name: 'そうた', faculty: '映像学部', grade: '2回生', meta: '映像2回生', doodleIdx: 29, tone: 'casual', campusSpot: '西門スタバ', interests: ['カメラ', '散歩', '音楽'] },
  { id: 'ai_mio', name: 'みお', faculty: '文学部', grade: '2回生', meta: '文2回生', doodleIdx: 18, tone: 'polite', campusSpot: '図書館 静粛エリア', interests: ['読書', '留学', 'パン屋'] },
  { id: 'ai_ren', name: 'れん', faculty: '理工学部', grade: '4回生', meta: '理工4回生', doodleIdx: 34, tone: 'calm', campusSpot: '研究棟 3F', interests: ['院試', '筋トレ', 'ガジェット'] },
  { id: 'ai_aoi', name: 'あおい', faculty: '経済学部', grade: '1回生', meta: '経済1回生', doodleIdx: 19, tone: 'energetic', campusSpot: '第1食堂', interests: ['新歓', '履修', 'バレー'] },
  { id: 'ai_riku', name: 'りく', faculty: '政策科学部', grade: '3回生', meta: '政策3回生', doodleIdx: 11, tone: 'polite', campusSpot: 'コラーニングハウス', interests: ['就活', 'まちづくり', '抹茶'] },
];

export interface QaChatHistoryEntry {
  from: string;
  text: string;
  senderName?: string;
}

function hashSeed(seedText: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pickFrom<T>(items: readonly T[], seedText: string): T {
  return items[hashSeed(seedText) % items.length];
}

function pickNonRepeating(
  candidates: readonly string[],
  history: readonly QaChatHistoryEntry[] | undefined,
  seedText: string
): string {
  const recentTexts = new Set(
    (history ?? [])
      .slice(-8)
      .map((m) => m.text.trim())
  );
  const fresh = candidates.filter((c) => !recentTexts.has(c.trim()));
  const pool = fresh.length > 0 ? fresh : candidates;
  return pickFrom(pool, seedText);
}

/**
 * Realistic human pause before marking an incoming message as read (`既読`).
 */
export function computeReadDelayMs(incomingText: string, randomFn: () => number = Math.random): number {
  const len = incomingText.trim().length;
  const jitter = Math.round(randomFn() * 1150);
  return Math.min(2600, 750 + Math.min(len, 45) * 16 + jitter);
}

/**
 * Realistic Japanese IME typing duration proportional to outgoing reply length.
 */
export function computeTypingDelayMs(replyText: string, randomFn: () => number = Math.random): number {
  const len = Math.max(4, replyText.trim().length);
  const msPerChar = 48 + Math.round(randomFn() * 26);
  const pause = len > 28 ? 380 + Math.round(randomFn() * 450) : Math.round(randomFn() * 250);
  return Math.max(950, Math.min(5200, len * msPerChar + pause));
}

/**
 * Natural delay before a peer/OP posts a board comment (reading + writing).
 */
export function computeBoardReplyDelayMs(randomFn: () => number = Math.random): number {
  return 2400 + Math.round(randomFn() * 4200);
}

/**
 * Randomized ambient scheduler cadence instead of rigid 15s clockwork.
 */
export function computeAmbientNextDelayMs(bursty = false, randomFn: () => number = Math.random): number {
  if (bursty) {
    return 2800 + Math.round(randomFn() * 2600);
  }
  return 7200 + Math.round(randomFn() * 11800);
}

function summarizeHistoryTopics(history: readonly QaChatHistoryEntry[] | undefined): string {
  if (!history || history.length === 0) return '';
  return history
    .slice(-4)
    .map((m) => m.text)
    .join(' ');
}

export function generateQaDmReply(
  peerName: string,
  userText: string,
  category: '友だち' | 'サークル' | '公式・通知',
  history?: readonly QaChatHistoryEntry[],
  peerSub?: string
): string {
  const t = userText.trim();
  const prevTopics = summarizeHistoryTopics(history);
  const seed = `${peerName}:${peerSub ?? ''}:${t}:${history?.length ?? 0}`;

  if (category === 'サークル') {
    if (/(参加|行きます|いく|OK|了解|よろしく)/.test(t)) {
      return pickNonRepeating(
        [
          `${peerName}: 参加連絡ありがとうございます！名簿にも反映しておきますね🙌`,
          `${peerName}: 了解です！当日お待ちしてます〜、服装は動きやすい感じで大丈夫です`,
          `${peerName}: わーい！じゃあ開始10分前に集合でお願いします！`,
        ],
        history,
        seed
      );
    }
    if (/(時間|場所|どこ|何時|持ち物)/.test(t)) {
      return pickNonRepeating(
        [
          '集合はいつもの学生会館前（開始10分前）です！遅れそうな時はまた連絡ください〜',
          '場所は第2会議室（変更あればまた朝に連絡します）です！筆記用具だけあればOK👍',
          '16:30〜18:00くらいの予定です！途中参加・途中抜けも全然大丈夫ですよ〜',
        ],
        history,
        seed
      );
    }
    return pickNonRepeating(
      [
        '連絡ありがとうございます！他のメンバーにも共有しておきますね',
        '了解です！今週の活動も楽しくやりましょ〜🙌',
        '助かります！また予定アップデートあったらここに流しますね',
        'ありがとうございます！見学・お試し参加の子も今週来る予定です〜',
      ],
      history,
      seed
    );
  }

  if (/(\[スタンプ\]|スタンプ|🙌|👍|😊|🔥|😂|🙏)/.test(t) && t.length <= 14) {
    return pickNonRepeating(
      [
        'おつかれ〜！今どのあたりにいるの？',
        'わーい！またキャンパスで会ったとき話そ〜',
        '了解👍 次の空きコマいつだっけ？',
        'それな😂 今日もあと半分がんばろ！',
      ],
      history,
      seed
    );
  }
  if (/(\[位置情報\]|集合|待ち合わせ|今どこ|ここ|マップ|場所|図書館|生協|食堂|正門|西門)/.test(t)) {
    return pickNonRepeating(
      [
        'いま図書館2Fの窓側あたりにいる！5分くらいでそっち向かえるよ',
        'ちょうど1号館出たところ！生協の前あたりで合流しよ〜',
        '西門近くのカフェ前空いてたからそこで待ってるね！',
        '了解、マップ見ながら今向かってる！着いたらまた連絡するね',
      ],
      history,
      seed
    );
  }
  if (/(\[写真\]|写真|画像|ボイス|ファイル)/.test(t)) {
    return pickNonRepeating(
      [
        'おお、見れた！めっちゃ分かりやすいありがとう🙏',
        'ナイス！保存したよ〜、助かりすぎる',
        'うわ最高じゃん😂 どこで撮ったの？',
        'ちゃんと届いてるよ！こっちもあとで資料送るね',
      ],
      history,
      seed
    );
  }
  if (/(空きコマ|ひま|暇|お茶|カフェ|スタバ|コーヒー|ランチ|飯|ご飯|学食|お昼|ラーメン|食べ)/.test(t)) {
    if (/ランチ|飯|ご飯|学食|お昼|ラーメン/.test(t)) {
      return pickNonRepeating(
        [
          'ちょうどお腹すいてた！12:20に1号館の入口で合流どう？混む前に行きたい🍜',
          'いいね！！今日の学食の日替わり良さそうだったし一緒に行こ〜',
          'めっちゃ行きたい！5分後くらいに教室出られそうだから先に向かってるね',
        ],
        history,
        seed
      );
    }
    return pickNonRepeating(
      [
        'ちょうどそのコマ空いてる！生協カフェか西門あたりでコーヒー飲も☕',
        'いいじゃん！課題ちょっと片付けつつおしゃべりしよ〜',
        '今5分後なら動ける！どこらへんにいる？',
      ],
      history,
      seed
    );
  }
  if (/(授業|講義|レジュメ|ノート|課題|レポート|テスト|試験|過去問|休講|出席|ゼミ)/.test(t)) {
    const mentionsLaw = /憲法|民法|法/.test(`${t} ${prevTopics}`);
    if (mentionsLaw) {
      return pickNonRepeating(
        [
          '先週のレジュメなら手元にあるよ！昼休みに写真撮って送ろうか？',
          '判例のとこややこしいよね…空きコマに要旨だけ一緒に整理しよ！',
          'あの先生、持ち込み可の時は条文チェック結構見るらしいよ〜',
        ],
        history,
        seed
      );
    }
    return pickNonRepeating(
      [
        'それ気になってた！ちょうど自分もまとめ途中だから後で共有するね',
        'わかる、今回の範囲ボリューム多いよね…。図書館で一緒に進めよ！',
        '助かる！！昨日のメモまとめてあるからあとで送るね🙏',
        'さっきポータル見たら補足資料も上がってたよ！確認してみた？',
      ],
      history,
      seed
    );
  }
  if (/(バイト|シフト|眠い|疲|しんど|大変|雨|寒い)/.test(t)) {
    return pickNonRepeating(
      [
        'わかる…今日ほんと眠いよね。甘いもの買って耐えよ🍫',
        'シフトお疲れさま！無理しすぎないでね、終わったら気分転換しよ〜',
        'めっちゃ分かる、1限ある日は特にきついよね😂',
      ],
      history,
      seed
    );
  }
  if (/[？?]$/.test(t)) {
    return pickNonRepeating(
      [
        'たぶんそのはず！念のため10分前くらいに確認してみよっか',
        'いい感じだよ〜！そっちはどう？もう課題終わった？',
        'うんうん、大丈夫だと思う！今週どこかで時間合いそう？',
      ],
      history,
      seed
    );
  }
  if (/(ありがとう|助かる|了解|おけ|OK|りょ)/.test(t)) {
    return pickNonRepeating(
      [
        'いえいえ！また何かあったらすぐ言ってね〜',
        'りょーかい！またキャンパスで〜👋',
        'こちらこそありがとう！午後のコマもがんばろ👍',
      ],
      history,
      seed
    );
  }
  if (/カフェ|コーヒー|課題|レジュメ/.test(prevTopics)) {
    return pickNonRepeating(
      [
        'あ、そういえばさっき言ってた件、3限後に合流できそう！',
        '了解！ちなみに今の場所まだ混んでる？',
        'いいね👍 じゃああとでそっち顔出すね〜',
      ],
      history,
      seed
    );
  }
  return pickNonRepeating(
    [
      'そうなんだ！今日キャンパスいるなら空きコマに少し話そ〜',
      'わかる〜！次の授業終わったらまた連絡するね',
      'いいね👍 そういえば今週の予定ってどんな感じ？',
      '了解！今日もあと少し乗り切ろ〜',
    ],
    history,
    seed
  );
}

export function generateQaKomaReply(
  peerName: string,
  userText: string,
  isOneTimePhoto = false,
  history?: readonly QaChatHistoryEntry[],
  peerSub?: string
): string {
  const seed = `${peerName}:${peerSub ?? ''}:${userText}:${history?.length ?? 0}`;
  if (isOneTimePhoto) {
    return pickNonRepeating(
      [
        'おっ、写真見ました！雰囲気めっちゃいいですね〜',
        'ナイス写真！キャンパス近くですか？今度行ってみたいです',
        'すごい綺麗に撮れてますね！こっちも今度1枚送ります📷',
      ],
      history,
      seed
    );
  }
  const t = userText.trim();
  const prevTopics = summarizeHistoryTopics(history);

  if (/(空きコマ|お茶|カフェ|ごはん|ご飯|ランチ|学食|休憩)/.test(t)) {
    return pickNonRepeating(
      [
        'ぜひぜひ！今週の木曜か金曜とか空きコマ合いますか？',
        'いいですね！まずは学内のカフェで30分くらいゆっくりお話ししましょ〜',
        'うれしいです！今度お昼休みか3限あたりにぜひ☕',
      ],
      history,
      seed
    );
  }
  if (/(授業|履修|テスト|試験|ゼミ|課題|勉強|図書館)/.test(t)) {
    return pickNonRepeating(
      [
        '同じエリアで勉強できるの心強いです！今度図書館で作業しましょ〜',
        '課題進めるの大変ですよね…休憩がてら少し話したいです！',
        'そうなんですね！おすすめスポットとかもしあれば知りたいです',
      ],
      history,
      seed
    );
  }
  if (/(趣味|カメラ|音楽|映画|カフェ巡り|ゲーム|運動|バイト)/.test(`${t} ${prevTopics}`)) {
    return pickNonRepeating(
      [
        'それめっちゃ気になります！最近ハマってることとかありますか？',
        '趣味合いそうで嬉しいです😊 今度おすすめ教えてください〜',
        'いいですね！同じ話題で盛り上がれそうで楽しみです🙌',
      ],
      history,
      seed
    );
  }
  if (/(よろしく|はじめまして|見ました|ありがとう|こんにちは)/.test(t)) {
    return pickNonRepeating(
      [
        'こちらこそよろしくお願いします！普段どのキャンパスが多いですか？',
        'メッセージありがとうございます！共通点多くて嬉しいです〜',
        'よろしくお願いします！空きコマのタイミング合えばぜひお話ししましょ😊',
      ],
      history,
      seed
    );
  }
  if (/[？?]$/.test(t)) {
    return pickNonRepeating(
      [
        'なるほどです！自分はだいたい3限前後が空いてることが多いですよ〜',
        'はい、よくそのあたりにいます！今度タイミング合えばぜひ☕',
        'そうですね！ちなみにそっちは何曜日が動きやすいですか？',
      ],
      history,
      seed
    );
  }
  return pickNonRepeating(
    [
      'そうなんですね！ちなみに今週の空きコマっていつ頃ですか？',
      'わかります〜！今度キャンパスで見かけたら声かけますね',
      'いい感じです！また授業の合間にゆっくりお話ししましょ〜',
    ],
    history,
    seed
  );
}

export function generateQaGroupMemberReply(
  members: Array<{ name: string; campusMeta?: string }>,
  myName: string,
  userText: string,
  history?: readonly QaChatHistoryEntry[]
): QaSimulatedReply {
  const lastSender = history && history.length > 0 ? history[history.length - 1]?.senderName : undefined;
  const nonSelf = members.filter((m) => m.name && m.name !== myName);
  const nonRepeatCandidates = nonSelf.filter((m) => m.name !== lastSender);
  const pool = nonRepeatCandidates.length > 0 ? nonRepeatCandidates : nonSelf;
  const chosen = pool.length > 0
    ? pickFrom(pool, `${userText}:${history?.length ?? 0}`)
    : { name: 'はるか', campusMeta: '法学部 3回生' };
  const t = userText.trim();
  const prevTopics = summarizeHistoryTopics(history);
  let replyText = '';

  if (/(参加|いき|行き|おじゃま|よろしく|初参加)/.test(t)) {
    replyText = pickNonRepeating(
      [
        'ようこそ！空きコマや放課後に気軽に顔出してください〜！',
        '参加ありがとうございます🙌 ゆるい雰囲気なのでいつでもどうぞ！',
        'よろしくお願いします！まずは次回の予定合いそうな日があればチェックしてみてください〜',
      ],
      history,
      `${chosen.name}:${t}`
    );
  } else if (/(いつ|時間|場所|どこ|集合|今日|明日|今週)/.test(t)) {
    replyText = pickNonRepeating(
      [
        '次の集まりは今週水曜の空きコマに図書館2Fで予定してます！途中参加もOKです👍',
        '今日なら14:40くらいから生協カフェ側で作業するメンバーいそうです！',
        '日程タブにも時間出してるので、都合いい日あればぜひ〜！',
      ],
      history,
      `${chosen.name}:${t}`
    );
  } else if (/(課題|テスト|過去問|勉強|レポート|就活|ES)/.test(`${t} ${prevTopics}`)) {
    replyText = pickNonRepeating(
      [
        'ちょうど同じテーマ進めてるメンバーいますよ！よかったら一緒にやりましょ〜',
        'わかる、その締切近いよね…！今日あとで図書館集まる？',
        '去年の形式メモ少し持ってるので、会ったとき共有しますね👍',
      ],
      history,
      `${chosen.name}:${t}`
    );
  } else if (/(カフェ|ランチ|飯|ご飯|写真|散歩)/.test(t)) {
    replyText = pickNonRepeating(
      [
        'めっちゃ良さそう！今週天気いい日にみんなでいきましょ〜☕',
        'それ私も行ってみたいです！！詳細決まったら教えてください🙌',
      ],
      history,
      `${chosen.name}:${t}`
    );
  } else {
    replyText = pickNonRepeating(
      [
        'ナイス共有です！自分もちょうど気になってました',
        'わかります〜！また予定立てて集まりましょう🙌',
        'ありがとうございます！これ結構みんな助かりそうですね',
        'いいね👍 タイミング合う人で突発で集まっても楽しそう！',
      ],
      history,
      `${chosen.name}:${t}:${history?.length ?? 0}`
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
  isUserPost: boolean,
  existingComments?: readonly Pick<PostComment, 'author' | 'text' | 'isOp'>[]
): { text: string; isOp: boolean; replyAuthor?: string; replyBadge?: string } {
  const t = `${postTitle} ${userText}`.trim();
  const commentCount = existingComments?.length ?? 0;
  const lastComment = commentCount > 0 ? existingComments?.[commentCount - 1] : undefined;
  const history = existingComments?.map((c) => ({ from: c.author, text: c.text }));

  if (isUserPost) {
    if (/(フリマ|譲|売|円|教科書|六法)/.test(t)) {
      return {
        isOp: false,
        replyAuthor: `匿名${commentCount + 1}`,
        replyBadge: 'Lv.7 2回生',
        text: pickNonRepeating(
          [
            'まだ募集中でしょうか？正門前での受け渡し希望です！',
            '書き込み状態（マーカーとか）どれくらいありますか？綺麗ならぜひ譲っていただきたいです！',
            'もし先約なければ明日昼休みに取りに行けます🙏',
          ],
          history,
          `${t}:${commentCount}`
        ),
      };
    }
    if (/(授業|履修|過去問|レジュメ|テスト|試験|レポート|出席)/.test(t)) {
      return {
        isOp: false,
        replyAuthor: `匿名${commentCount + 1}`,
        replyBadge: 'Lv.10 3回生',
        text: pickNonRepeating(
          [
            '昨年の傾向だと配布プリントの太字部分と演習例題が中心でしたよ！',
            '出席点は毎回リアクションペーパー書けばちゃんと入るので大丈夫なはずです👍',
            'ちょうど昨日同じとこ詰まってた…ポータルの補足資料の3ページ目見ると分かりやすかったです！',
          ],
          history,
          `${t}:${commentCount}`
        ),
      };
    }
    if (/(サークル|部活|新歓|募集)/.test(t)) {
      return {
        isOp: false,
        replyAuthor: `匿名${commentCount + 1}`,
        replyBadge: 'Lv.5 1回生',
        text: pickNonRepeating(
          [
            '見学行ってみたいです！初心者でも大丈夫ですか？',
            '活動曜日とだいたいの人数感ってどんな感じでしょうか〜？',
          ],
          history,
          `${t}:${commentCount}`
        ),
      };
    }
    if (/(食堂|ランチ|カフェ|店|バイト|西門|正門)/.test(t)) {
      return {
        isOp: false,
        replyAuthor: `匿名${commentCount + 1}`,
        replyBadge: 'Lv.9 4回生',
        text: pickNonRepeating(
          [
            'さっき前通りましたが12:30過ぎなら意外とすぐ座れましたよ〜',
            'そこ美味しいですよね！学割セットも地味にお得でよく行きます',
            'ちょうど今日行こうと思ってたので助かる情報です🙏',
          ],
          history,
          `${t}:${commentCount}`
        ),
      };
    }
    return {
      isOp: false,
      replyAuthor: `匿名${commentCount + 1}`,
      replyBadge: 'Lv.8 2回生',
      text: pickNonRepeating(
        [
          'ちょうど同じこと気になってました！共有ありがとうございます',
          'さっき同じ場所通りましたが結構落ち着いてましたよ〜',
          'なるほど、かなり参考になります！ブックマークしました',
        ],
        history,
        `${t}:${commentCount}`
      ),
    };
  }

  // AI commenting on non-user post: mix between OP reply and another student replying to previous comment
  if (lastComment && !lastComment.isOp && hashSeed(`${t}:${commentCount}`) % 3 === 0) {
    return {
      isOp: false,
      replyAuthor: `匿名${commentCount + 1}`,
      replyBadge: 'Lv.8 3回生',
      text: pickNonRepeating(
        [
          `${lastComment.author} と同意見！実際そっちの方が時間かからないと思う`,
          `補足すると、${/(食堂|カフェ|門)/.test(t) ? '12:40過ぎると一気に空き始める' : '今週中の提出ならまだ十分間に合う'}はず！`,
          'これ自分も知りたかったので助かる〜🙏',
        ],
        history,
        `${t}:${commentCount}`
      ),
    };
  }

  return {
    isOp: true,
    replyAuthor: '主',
    text: pickNonRepeating(
      [
        'コメントありがとうございます！めっちゃ助かります🙏',
        '教えてくれてありがとうございます、昼休みにさっそく確認してみます！',
        'そうなんですね！おかげで助かりました🙌',
        '詳しくありがとうございます！参考になりました！',
      ],
      history,
      `${t}:${commentCount}`
    ),
  };
}

export function generateQaFeedComment(
  caption: string,
  isMyPost: boolean,
  authorName: string,
  existingComments?: readonly { authorName: string; text: string }[]
): { authorName: string; authorMeta: string; text: string } {
  const hist = existingComments?.map((c) => ({ from: c.authorName, text: c.text }));
  const count = existingComments?.length ?? 0;
  if (isMyPost) {
    const candidates = [
      { authorName: 'はるか', authorMeta: '法3回生', text: 'めっちゃいい雰囲気ですね！今度そこ行ってみたいです☕' },
      { authorName: 'そうた', authorMeta: '映像2回生', text: '構図すごく綺麗！空きコマに撮ったんですか？' },
      { authorName: 'みお', authorMeta: '国関2回生', text: 'ナイス投稿です🙌 キャンパス同じなので見かけたらぜひ！' },
      { authorName: 'けんじ', authorMeta: '経営3回生', text: 'ここめちゃくちゃ良さそう！今週行ってみます〜' },
      { authorName: 'ゆい', authorMeta: '法3回生', text: 'センス最高✨ 次の空きコマにでもお話ししたいです！' },
    ];
    const personaPick = pickFrom(
      candidates.filter((c) => !(existingComments ?? []).some((e) => e.authorName === c.authorName)),
      `${caption}:${count}`
    ) ?? pickFrom(candidates, caption);
    return personaPick;
  }
  return {
    authorName,
    authorMeta: '投稿者',
    text: pickNonRepeating(
      [
        'コメントありがとうございます！今度ぜひお話ししましょう〜',
        'うれしいです！キャンパス内でよく作業してるので気軽に声かけてください😊',
        'ありがとうございます🙌 次の空きコマにでもぜひ！',
      ],
      hist,
      `${authorName}:${caption}:${count}`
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
  {
    board: '新入生板',
    author: '匿名',
    authorRankBadge: 'Lv.7 2回生',
    anon: true,
    title: '図書館のグループ学習室って当日の朝でも予約取れる？',
    body: 'ゼミの発表練習で使いたくて、3日前と当日の埋まり具合わかる人いたら教えてほしいです！',
    likes: 8,
    comments: [],
  },
  {
    board: 'サークル・部活',
    author: '匿名',
    authorRankBadge: 'Lv.10 3回生',
    anon: true,
    title: '今週末の学内フォトウォーク、空き枠あと2名あります📷',
    body: 'スマホ参加もミラーレスも歓迎です！14時に正門前に集まって1時間半くらい歩く予定です。',
    likes: 15,
    comments: [],
  },
  {
    board: 'フリマ・譲ります',
    author: '匿名',
    authorRankBadge: 'Lv.9 4回生',
    anon: true,
    title: '【譲】マクロ経済学入門（最新版）書き込みなし 800円',
    body: '単位取り終わったので使わなくなりました。昼休みに1号館前か生協前で手渡し希望です！',
    likes: 6,
    comments: [],
    fleaStatus: '募集中',
    fleaSpot: '1号館前',
  },
  {
    board: '留学生板',
    author: '匿名',
    authorRankBadge: 'Lv.6 2回生',
    anon: true,
    title: '金曜ランチで日本語×英語の言語交換テーブルやりませんか？',
    body: 'グローバルコモンズでゆるく30分くらい！英語勉強中の人も日本語話したい留学生もぜひ〜',
    likes: 14,
    comments: [],
  },
  {
    board: '何でも板',
    author: '匿名',
    authorRankBadge: 'Lv.11 院生',
    anon: true,
    title: '雨が降りそうな日は2号館の連絡通路めっちゃ混むね',
    body: '移動時間ギリギリだと傘出すの大変だから5分早めに出るの推奨です☔',
    likes: 23,
    comments: [],
  },
  {
    board: '履修・過去問',
    author: '匿名',
    authorRankBadge: 'Lv.10 3回生',
    anon: true,
    title: 'データサイエンス入門のPython課題、環境構築で詰まった人へ',
    body: 'ブラウザ版のColabでも採点通るってTAさんが言ってたので、ローカルで動かない人はそっちが早いです！',
    likes: 31,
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
    texts: ['図書館2F窓側で勉強中📚', '3限空きコマでカフェいるよ☕', 'お昼ごはん一緒に行ける人〜'],
  },
  {
    threadId: 'dm2',
    name: 'けんじ',
    doodleIdx: 27,
    texts: ['ゼミ発表スライド仕上げ中💻', '1号館前で休憩中〜', 'マーケティング論の過去問ほしい'],
  },
  {
    threadId: 'dm4',
    name: 'みんそ',
    doodleIdx: 30,
    texts: ['TOEIC単語やってます🎧', '生協の抹茶ラテおいしい', 'コーヒー飲みながら課題中'],
  },
  {
    threadId: 'dm6',
    name: 'ゆい',
    doodleIdx: 23,
    texts: ['レポートあと500字…✍️', '空きコマにスイーツ食べたい🍰', '3限終わったら帰る！'],
  },
  {
    threadId: 'dm7',
    name: 'たくみ',
    doodleIdx: 14,
    texts: ['情報棟でコード書いてる💻', '夕方のコンビニ行く人いる？', '課題提出ぎりぎりセーフ'],
  },
];

export const QA_PULSE_GROUP_LINES: ReadonlyArray<{
  keywords: string[];
  lines: string[];
}> = [
  {
    keywords: ['勉強', '図書館', '試験'],
    lines: [
      '今図書館2Fの窓際席3つくらい空いてました！コンセントも使えます〜',
      '15:00から30分だけ一緒に課題片付ける人いますか？',
      '過去問の解答例まとめました、あとで集まったときに見せられます👍',
    ],
  },
  {
    keywords: ['ランチ', 'カフェ', '飯', '食'],
    lines: [
      '今日の日替わりランチ当たりでした！まだ混雑前なのでチャンスです🍛',
      '西門前のロースタリーの季節限定ドリンク出てましたよ〜☕',
      '3限後の14:40くらいに軽くコーヒー行く人ゆる募！',
    ],
  },
  {
    keywords: ['就活', 'ES', 'インターン'],
    lines: [
      'ガクチカの添削、あと2枠くらい見れます〜！',
      '今週の木曜に模擬面接練習会やりませんか？',
      'SPIの非言語対策でおすすめの問題集シェアしますね📘',
    ],
  },
  {
    keywords: ['写真', 'カメラ', 'ボドゲ', 'ラン', '英語', '開発', '留学'],
    lines: [
      '今週の天気良さそうなので予定通り実施できそうです🙌',
      '初めての方も大歓迎です！途中参加したい人いたらコメントください〜',
      'さっき別メンバーから素敵なスポット教えてもらいました✨',
    ],
  },
];

export function pickQaGroupPulseMessage(
  roomTitle: string,
  members: Array<{ name: string; campusMeta?: string }>,
  stepSeed: number,
  excludeNames: readonly string[] = []
): QaSimulatedReply {
  const matched =
    QA_PULSE_GROUP_LINES.find((entry) => entry.keywords.some((kw) => roomTitle.includes(kw))) ??
    QA_PULSE_GROUP_LINES[QA_PULSE_GROUP_LINES.length - 1];
  const pool = members.filter((m) => m.name && !excludeNames.includes(m.name));
  const chosen = (pool.length > 0 ? pool : members)[stepSeed % Math.max(1, (pool.length > 0 ? pool : members).length)] ?? {
    name: 'はるか',
    campusMeta: '法3回生',
  };
  const line = matched.lines[(stepSeed + chosen.name.length) % matched.lines.length];
  return {
    senderName: chosen.name,
    senderMeta: chosen.campusMeta || '在学生',
    text: line,
  };
}

export const QA_PULSE_FEED_TEMPLATES: ReadonlyArray<{
  author: QaPersona;
  category: CampusFeedCategory;
  caption: string;
  photoScene?: CampusFeedPost['photoScene'];
  spotLabel: string;
  tags: string[];
}> = [
  {
    author: AI_QA_PERSONAS[5], // そうた
    category: '日常・スナップ',
    caption: '4限終わりの空の色が綺麗すぎて思わずシャッター切った📸 キャンパスから帰る時間帯がいちばん好き。',
    photoScene: 'sunset_walk',
    spotLabel: '正門前ストリート',
    tags: ['夕暮れ', 'キャンパス日常', 'カメラ'],
  },
  {
    author: AI_QA_PERSONAS[0], // はるか
    category: '勉強・ゼミ',
    caption: '図書館2Fの奥の席、日差しがちょうど良くてレポート爆速で進んだ✍️ コーヒー飲みながらあと1時間粘る！',
    photoScene: 'library_desk',
    spotLabel: '中央図書館 2F',
    tags: ['もくもく', '図書館', '空きコマ'],
  },
  {
    author: AI_QA_PERSONAS[2], // みんそ
    category: 'カフェ・学食',
    caption: '空きコマに友達と抹茶ラテ買いに行ったら新作出てた！午後もこれ飲んでがんばろ〜🍵',
    photoScene: 'campus_coffee',
    spotLabel: '生協カフェ',
    tags: ['カフェ', '抹茶ラテ', 'テスト前'],
  },
  {
    author: AI_QA_PERSONAS[4], // たくみ
    category: '日常・スナップ',
    caption: '演習課題のバグが2時間ぶりに直って優勝してる。今日は早く帰って寝る！！💻',
    spotLabel: '情報棟 ラボ',
    tags: ['情報理工', '課題クリア'],
  },
  {
    author: AI_QA_PERSONAS[8], // あおい
    category: 'サークル・趣味',
    caption: '放課後の体育館で軽く動いてきた！同じ回生の子と仲良くなれて最高だった〜🙌',
    photoScene: 'circle_stage',
    spotLabel: '総合体育館',
    tags: ['サークル', '放課後'],
  },
];
