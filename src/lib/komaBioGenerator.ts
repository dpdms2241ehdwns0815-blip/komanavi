import { generateWithPreferredAi } from '@/lib/aiClient';
import type { ByokAiProvider, KomaPurposeBadge, KomaQaItem, KomaSpecs } from '@/types/komanavi';

export type KomaBioTone = 'friendly' | 'polite' | 'simple';

export const PREBUILT_BIO_COUNT_PER_TONE = 40;
export const TOTAL_PREBUILT_BIO_COUNT = 120;

export interface GenerateKomaBioParams {
  uni: string;
  faculty: string;
  year: string;
  purposeBadge: KomaPurposeBadge;
  specs: KomaSpecs;
  konomiCards: string[];
  qa: KomaQaItem[];
  freeSlotLabels?: string[];
  tone: KomaBioTone;
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
}

interface BioFragments {
  intro: string;
  mid: string;
  qaStr: string;
  outro: string;
}

function buildContextBits(params: GenerateKomaBioParams) {
  const { uni, faculty, year, purposeBadge, specs, konomiCards, qa, freeSlotLabels = [] } = params;
  const agePart = specs.age ? `（${specs.age}）` : '';
  const originPart = specs.birthplace ? `${specs.birthplace}出身` : '学内メンバー';
  const stylePart = specs.meetPref ? specs.meetPref : '空きコマはカフェや図書館でのんびり過ごす派';
  const focusPart = specs.holiday
    ? specs.holiday.split(' || ').filter(Boolean).slice(0, 3).join('・')
    : 'レポート・期末対策・資格学習';
  const hobbies = konomiCards.slice(0, 4).join('・') || 'カフェ巡り・読書・音楽';
  const qaAnswered = qa.filter((x) => x.a.trim().length > 0).slice(0, 3);
  const qaSentence =
    qaAnswered.length > 0
      ? qaAnswered.map((x) => `${x.q}は「${x.a.trim()}」です`).join('。')
      : '空きコマは窓側の席で課題を進めたり、生協カフェでコーヒーを飲みながら一息つくのが日課です';
  const freeSlotTxt = freeSlotLabels.slice(0, 3).join('や') || '昼休みや3限前後の空きコマ';
  return {
    uni,
    faculty: faculty || '総合学部',
    year: year || '在学生',
    purposeBadge: purposeBadge || '友だち探し',
    agePart,
    originPart,
    stylePart,
    focusPart,
    hobbies,
    qaSentence,
    freeSlotTxt,
  };
}

// 8 distinct Openings × 5 distinct Middle+Outro frames = 40 distinct templates per tone (120 total)
const FRIENDLY_INTROS = [
  (c: ReturnType<typeof buildContextBits>) =>
    `はじめまして！${c.uni} ${c.faculty}${c.year}${c.agePart}です。同じキャンパスで「${c.purposeBadge}」を一緒に楽しめる友達を見つけたくて始めました！`,
  (c: ReturnType<typeof buildContextBits>) =>
    `こんにちは！${c.originPart}で${c.uni}に通っている${c.faculty}の${c.year}${c.agePart}です。「${c.purposeBadge}」の輪を広げたくて登録してみました。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `プロフィール見てくれてありがとうございます！${c.uni}${c.agePart}で${c.faculty}に所属しています。学内で「${c.purposeBadge}」ができる仲間を探しています！`,
  (c: ReturnType<typeof buildContextBits>) =>
    `はじめまして〜！${c.uni} ${c.faculty}${c.agePart}の学生です。授業の合間に気軽に話したり情報交換できる「${c.purposeBadge}」仲間ができたら嬉しいです！`,
  (c: ReturnType<typeof buildContextBits>) =>
    `こんにちは！普段は${c.uni}で${c.faculty}の授業を受けている${c.year}${c.agePart}です。「${c.purposeBadge}」メインで同級生や先輩後輩とつながりたいです！`,
  (c: ReturnType<typeof buildContextBits>) =>
    `ようこそ！${c.uni}（${c.faculty} ${c.year}）に通う${c.originPart}${c.agePart}です。キャンパス生活をもっと楽しくしたくて「${c.purposeBadge}」目的で参加しました。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `はじめまして！${c.uni}の${c.faculty}で学んでいます${c.agePart}。「${c.purposeBadge}」の友達やグループ企画に参加してみたくてプロフィールを作りました！`,
  (c: ReturnType<typeof buildContextBits>) =>
    `やっほー！${c.uni} ${c.faculty} ${c.year}${c.agePart}です。同じ大学の人とゆるく情報共有したくて「${c.purposeBadge}」を軸に登録しました！`,
];

const FRIENDLY_FRAMES = [
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `普段のスタイルは「${c.stylePart}」で、今は特に${c.focusPart}に力を入れています。趣味・好きなことは${c.hobbies}あたりで、同じジャンルの話題が出るとすごく盛り上がります！`,
    qaStr: `キャンパスでの過ごし方は、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}あたりが空いていることが多いので、図書館でのもくもく勉強会や3人以上のカフェ会・テスト情報交換などぜひ誘ってください！気軽にトークリクエスト待ってます！`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `基本は「${c.stylePart}」タイプで、最近は${c.focusPart}を意識して取り組んでいます。${c.hobbies}にもハマっていて、おすすめのお店や作品を教え合えたら嬉しいです。`,
    qaStr: `${c.qaSentence}、というのが日常ルーティンです！`,
    outro: `空き時間は${c.freeSlotTxt}によく動けるので、学食ランチや3名以上のオープンチャット、授業ノート共有など気軽に声をかけてください。これからよろしくお願いします！`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `普段から「${c.stylePart}」な過ごし方が合っていて、学業面では${c.focusPart}がマイテーマです。オフの時間は${c.hobbies}を楽しむのがリフレッシュになっています！`,
    qaStr: `ちなみに${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}にゆとりがある日が多いので、同じ興味タグの人や近い時間帯に空きコマがある人と気軽に話せたら嬉しいです！オープンチャットでもぜひ絡んでください。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `大学生活では「${c.stylePart}」をベースにしつつ、今は${c.focusPart}を仲間と一緒に頑張りたいなと思っています。興味があるのは${c.hobbies}です！`,
    qaStr: `日頃の過ごし方としては、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}などタイミングが合う時に、図書館で作業したり学内カフェで一息ついたりできると最高です！共通点があればぜひリクエスト送ってくださいね！`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `普段のペースは「${c.stylePart}」派です。最近は${c.focusPart}を進めながら、合間に${c.hobbies}関連の情報集めをするのが楽しみになっています。`,
    qaStr: `普段の様子は、${c.qaSentence}といった感じです。`,
    outro: `${c.freeSlotTxt}あたりで時間が合う仲間がいれば、3人以上のグループ募集や過去問・就活の情報交換など積極的に参加したいです。仲良くしてもらえると嬉しいです！`,
  }),
];

const POLITE_INTROS = [
  (c: ReturnType<typeof buildContextBits>) =>
    `はじめまして。${c.uni} ${c.faculty}${c.year}${c.agePart}に在籍しております。学内で「${c.purposeBadge}」を通じた健全な交流を広げたく登録いたしました。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `ご覧いただきありがとうございます。${c.originPart}、${c.uni} ${c.faculty}${c.year}${c.agePart}です。「${c.purposeBadge}」を目的に、同じ大学の皆様と情報交換できれば幸いです。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `はじめまして。${c.uni}にて${c.faculty}の学業に取り組んでおります${c.year}${c.agePart}です。落ち着いた雰囲気で「${c.purposeBadge}」の仲間を見つけたいと考えております。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `こんにちは。${c.uni} ${c.faculty}（${c.year}${c.agePart}）の学生です。授業やキャンパスライフを充実させるため、「${c.purposeBadge}」を軸に参加いたしました。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `プロフィールをご覧くださりありがとうございます。${c.uni} ${c.faculty}${c.agePart}の${c.originPart}です。同大学内で「${c.purposeBadge}」のつながりを作れればと思っております。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `はじめまして。${c.uni}の${c.faculty}${c.year}${c.agePart}に所属しております。普段は学内を中心に活動しており、「${c.purposeBadge}」を通じて有意義に交流できれば嬉しいです。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `こんにちは。${c.uni} ${c.faculty}${c.year}${c.agePart}として通学しております。学業や将来の目標を共有できる「${c.purposeBadge}」の仲間を探しております。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `お目通しいただきありがとうございます。${c.uni} ${c.faculty}${c.agePart}です。同じキャンパスの皆様と「${c.purposeBadge}」を通して助け合える関係を築けたら幸いです。`,
];

const POLITE_FRAMES = [
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `大学生活のスタイルは「${c.stylePart}」で、現在は${c.focusPart}に注力しております。また、${c.hobbies}に関心があり、共通点のある方とお話しできれば幸いです。`,
    qaStr: `日々の過ごし方については、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}に空き時間があることが多いため、図書館での勉強会や複数人でのカフェ会・情報交換などにもぜひ参加させてください。どうぞよろしくお願いいたします。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `普段は「${c.stylePart}」を意識して生活しており、関心領域としては${c.focusPart}を大切にしています。趣味や興味は${c.hobbies}などで、気軽に情報共有できますと嬉しいです。`,
    qaStr: `日常のスタイルは、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}のご都合が合うタイミングがございましたら、3名以上のグループ企画や過去問・資格の相談などでぜひお声がけください。丁寧なやり取りを心がけております。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `生活リズムとしては「${c.stylePart}」が合っており、最近は${c.focusPart}の学習を進めております。余暇の時間には${c.hobbies}などを楽しんでおります。`,
    qaStr: `学内での様子としては、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}あたりでお時間が重なる方がいらっしゃいましたら、無理のない範囲でメッセージやオープンチャットにて交流させていただけますと幸いです。よろしくお願いいたします。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `「${c.stylePart}」を基本スタイルとし、今は${c.focusPart}に関する知見を深めたいと考えております。私生活では${c.hobbies}について話す時間が好きです。`,
    qaStr: `普段のキャンパス時間については、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}を中心に空きコマがございますので、テスト対策やランチ会、ゼミ・就活の情報交換など幅広くご一緒できれば嬉しいです。お気軽にご連絡ください。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `学内では「${c.stylePart}」というペースで過ごしており、目下の目標は${c.focusPart}の充実です。興味・部活としては${c.hobbies}の話題に親しみがございます。`,
    qaStr: `具体的な過ごし方としては、${c.qaSentence}。`,
    outro: `お互いに予定を尊重しながら、${c.freeSlotTxt}の休憩時間や複数人での勉強会などで心地よくつながれればと思っております。どうぞよろしくお願いいたします。`,
  }),
];

const SIMPLE_INTROS = [
  (c: ReturnType<typeof buildContextBits>) =>
    `${c.uni} ${c.faculty} ${c.year}${c.agePart}。目的は「${c.purposeBadge}」です。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `${c.originPart} · ${c.uni} ${c.faculty}${c.year}${c.agePart}。「${c.purposeBadge}」中心で交流しています。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `${c.uni}（${c.faculty}・${c.year}）${c.agePart}。学内で「${c.purposeBadge}」ができる仲間を探し中です。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `所属：${c.uni} ${c.faculty} ${c.year}${c.agePart}。メイン目的は「${c.purposeBadge}」です。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `${c.uni}で${c.faculty}を専攻中${c.agePart}。「${c.purposeBadge}」で気軽に話せる人とつながりたいです。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `こんにちは、${c.uni} ${c.faculty}${c.agePart}です。テーマは「${c.purposeBadge}」です。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `${c.uni} ${c.faculty} ${c.year}${c.agePart}（${c.originPart}）。「${c.purposeBadge}」の輪を広げたく登録しました。`,
  (c: ReturnType<typeof buildContextBits>) =>
    `${c.uni}在学${c.agePart}・${c.faculty}。「${c.purposeBadge}」や情報共有をマイペースに楽しみたいです。`,
];

const SIMPLE_FRAMES = [
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `大学生活スタイル：${c.stylePart}。主な関心領域：${c.focusPart}。好きなこと・タグ：${c.hobbies}。`,
    qaStr: `キャンパス日常：${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}の空きコマや放課後に、図書館での作業や3名以上のカフェ・勉強会に落ち着いて参加したいと思っています。共通点があればぜひ気軽にリクエストください。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `スタイルは「${c.stylePart}」、注力テーマは${c.focusPart}です。話題は${c.hobbies}あたりが合います。`,
    qaStr: `${c.qaSentence}、そんなペースで通っています。`,
    outro: `空いている時間帯は${c.freeSlotTxt}。お互い負担にならない距離感で、授業情報の共有やグループ募集などに参加できたら嬉しいです。よろしくお願いします。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `基本スタンス：「${c.stylePart}」。興味領域：${c.focusPart}。よくチェックする分野：${c.hobbies}。`,
    qaStr: `普段の過ごし方は、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}あたりで都合が合えば、学食ランチやテスト前のもくもく作業などに誘っていただけると嬉しいです。シンプルに情報交換できる関係が理想です。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `「${c.stylePart}」派で、今期は${c.focusPart}を計画的に進めています。趣味は${c.hobbies}など。`,
    qaStr: `ちなみに、${c.qaSentence}。`,
    outro: `${c.freeSlotTxt}の時間にオープンチャットや複数人の集まりに顔を出しています。同じ学部・同じ趣味・同じ資格を目指す方、気軽にトークリクエストをお待ちしています。`,
  }),
  (c: ReturnType<typeof buildContextBits>): BioFragments => ({
    intro: '',
    mid: `日常ペースは「${c.stylePart}」。学習テーマは${c.focusPart}で、オフは${c.hobbies}を楽しんでいます。`,
    qaStr: `日常メモ：${c.qaSentence}。`,
    outro: `空きコマ（${c.freeSlotTxt}）での勉強会・就活情報共有・カフェ休憩などに興味があります。無理のないペースでやり取りできる方はぜひよろしくお願いします。`,
  }),
];

function materializePool(
  intros: Array<(c: ReturnType<typeof buildContextBits>) => string>,
  frames: Array<(c: ReturnType<typeof buildContextBits>) => BioFragments>,
  c: ReturnType<typeof buildContextBits>,
  variantIndex: number
): string {
  const safeIdx = ((variantIndex % 40) + 40) % 40;
  const introFn = intros[safeIdx % intros.length];
  const frameFn = frames[Math.floor(safeIdx / intros.length) % frames.length];
  const frag = frameFn(c);
  return trimToAround500(`${introFn(c)}${frag.mid}${frag.qaStr}${frag.outro}`);
}

export function pickPrebuiltKomaBio(
  params: GenerateKomaBioParams,
  variantIndex = 0
): string {
  const c = buildContextBits(params);
  if (params.tone === 'polite') {
    return materializePool(POLITE_INTROS, POLITE_FRAMES, c, variantIndex);
  }
  if (params.tone === 'simple') {
    return materializePool(SIMPLE_INTROS, SIMPLE_FRAMES, c, variantIndex);
  }
  return materializePool(FRIENDLY_INTROS, FRIENDLY_FRAMES, c, variantIndex);
}

export function buildLocalSmartBio(params: GenerateKomaBioParams): string {
  return pickPrebuiltKomaBio(params, 0);
}

export function trimToAround500(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 540) return clean;
  const cut = clean.slice(0, 530);
  const lastPeriod = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'));
  if (lastPeriod >= 400) {
    return cut.slice(0, lastPeriod + 1);
  }
  return `${cut}。`;
}

export async function generateKomaAiBio(
  params: GenerateKomaBioParams
): Promise<{ bio: string; source: 'ai' | 'smart_template' }> {
  const toneDesc =
    params.tone === 'friendly'
      ? '親しみやすく明るい大学生の口調（です/だよ混合、絵文字やハート記号は使わず自然）'
      : params.tone === 'simple'
        ? '落ち着いて端的・ミニマルで清潔感のある紹介文'
        : '丁寧で誠実・安心感のある敬体（です・ます調）';

  const answeredQa = params.qa
    .filter((x) => x.a.trim().length > 0)
    .map((x) => `${x.q}: ${x.a.trim()}`)
    .join(' / ');

  const userPrompt = [
    `以下のプロフィール情報をもとに、日本の大学生向けキャンパス交流プロフィールの自己紹介文を日本語で470〜530文字程度で作成してください。`,
    `トーン: ${toneDesc}`,
    `条件: 箇条書き・ハッシュタグ・絵文字・ハート記号・恋愛やマッチング表現は使わず、自然な2〜3文以上のまとまった文章にする。嘘の情報は足さない。`,
    `大学・所属: ${params.uni} ${params.faculty} ${params.year}`,
    `年齢: ${params.specs.age ?? '未指定'}`,
    `目的: ${params.purposeBadge}`,
    `大学生活スタイル: ${params.specs.meetPref || '未指定'}`,
    `関心領域: ${params.specs.holiday || '未指定'}`,
    `興味タグ: ${params.konomiCards.join('、') || '未選択'}`,
    `出身地: ${params.specs.birthplace || '未設定'}`,
    params.freeSlotLabels?.length ? `空きコマ: ${params.freeSlotLabels.join('、')}` : '',
    answeredQa ? `Q&A: ${answeredQa}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await generateWithPreferredAi({
    userProvider: params.byokProvider,
    userApiKey: params.byokApiKey,
    systemPrompt:
      '大学生向けキャンパス交流プロフィールの編集者として、自然な約500文字（470〜530字）の日本語自己紹介文だけを出力してください。恋愛・出会い系表現は使用しないでください。',
    userPrompt,
    fastTier: true,
    maxOutputTokens: 820,
  });
  if (res.ok && res.text && res.text.trim().length >= 160) {
    return { bio: trimToAround500(res.text.trim().replace(/^["「]|["」]$/g, '')), source: 'ai' };
  }

  return {
    bio: pickPrebuiltKomaBio(params, Math.floor(Math.random() * PREBUILT_BIO_COUNT_PER_TONE)),
    source: 'smart_template',
  };
}
