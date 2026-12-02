import { callUserByokAi } from '@/lib/aiClient';
import type { ByokAiProvider, KomaPurposeBadge, KomaQaItem, KomaSpecs } from '@/types/komanavi';

export type KomaBioTone = 'friendly' | 'polite' | 'simple';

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

function buildLocalSmartBio(params: GenerateKomaBioParams): string {
  const {
    uni,
    faculty,
    year,
    purposeBadge,
    specs,
    konomiCards,
    qa,
    freeSlotLabels = [],
    tone,
  } = params;

  const agePart = specs.age ? `（${specs.age}）` : '';
  const originPart = specs.birthplace ? `${specs.birthplace}出身` : '';
  const mbtiPart = specs.mbti && specs.mbti !== '未設定' ? `MBTIは${specs.mbti}` : '';
  const heightPart = specs.height && specs.height !== '非公開' ? `身長${specs.height}` : '';
  const bloodPart = specs.bloodType && specs.bloodType !== '不明' ? `${specs.bloodType}` : '';
  const lifestyleBits = [
    originPart,
    mbtiPart,
    bloodPart,
    heightPart,
    specs.holiday && `休日は${specs.holiday}`,
    specs.alcohol && specs.alcohol !== '飲まない' ? `お酒は${specs.alcohol}` : '',
    specs.replyPace && `連絡は${specs.replyPace}`,
  ].filter(Boolean);

  const hobbies = konomiCards.slice(0, 3).join('・');
  const qaSnippets = qa.filter((item) => item.a.trim().length > 0).slice(0, 2);
  const freeSlotTxt = freeSlotLabels.slice(0, 2).join('や');
  const meetTxt = specs.meetPref?.trim() || 'まずは気軽にメッセージで話したい';

  if (tone === 'friendly') {
    const intro = `${uni}${faculty ? `・${faculty}` : ''}${year ? `の${year}` : ''}${agePart}です！同じキャンパスで「${purposeBadge}」できる仲間を見つけたくて始めました。`;
    const mid = hobbies
      ? `最近は${hobbies}にハマっています。`
      : lifestyleBits.length > 0
        ? `${lifestyleBits.slice(0, 3).join(' / ')}タイプです！`
        : '学内のカフェや散歩が好きです！';
    const extra = qaSnippets[0]
      ? `${qaSnippets[0].q}は「${qaSnippets[0].a.trim()}」って感じかな。`
      : freeSlotTxt
        ? `${freeSlotTxt}あたりが空きコマなので、タイミング合えばぜひ！`
        : lifestyleBits.length > 2
          ? `${lifestyleBits.slice(0, 3).join('・')}な感じで過ごしてます。`
          : '';
    const outro = `${meetTxt}な人だと嬉しいです。気軽にいいねやメッセージ待ってます！`;
    return trimToAround200(`${intro}${mid}${extra}${outro}`);
  }

  if (tone === 'simple') {
    const intro = `${uni}${faculty ? ` ${faculty}` : ''}${year ? ` ${year}` : ''}${agePart}。「${purposeBadge}」目的で登録しました。`;
    const specLine = lifestyleBits.slice(0, 4).join('・');
    const mid = specLine ? `${specLine}。` : '';
    const cardLine = hobbies ? `好きなことは${hobbies}です。` : '';
    const slotLine = freeSlotTxt ? `空きコマは${freeSlotTxt}。` : '';
    const outro = `${meetTxt}です。共通点があればよろしくお願いします。`;
    return trimToAround200(`${intro}${mid}${cardLine}${slotLine}${outro}`);
  }

  // 'polite'
  const intro = `はじめまして！${uni}${faculty ? `の${faculty}` : ''}${year ? `（${year}）` : ''}${agePart}に通っています。「${purposeBadge}」をきっかけに学内のつながりを広げたくて登録しました。`;
  const profileLine =
    lifestyleBits.length > 0
      ? `${lifestyleBits.slice(0, 4).join('、')}です。`
      : '';
  const interestLine = hobbies
    ? `普段は${hobbies}が好きでよくチェックしています。`
    : qaSnippets[0]
      ? `最近は「${qaSnippets[0].a.trim()}」をよく楽しんでいます。`
      : '';
  const outro = `${freeSlotTxt ? `${freeSlotTxt}に空きコマがあるので、` : ''}${meetTxt}と思っております。よろしければ仲良くしてください！`;
  return trimToAround200(`${intro}${profileLine}${interestLine}${outro}`);
}

function trimToAround200(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 220) return clean;
  const cut = clean.slice(0, 215);
  const lastPeriod = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'));
  if (lastPeriod >= 150) {
    return cut.slice(0, lastPeriod + 1);
  }
  return `${cut}！`;
}

export async function generateKomaAiBio(
  params: GenerateKomaBioParams
): Promise<{ bio: string; source: 'ai' | 'smart_template' }> {
  const key = params.byokApiKey?.trim();
  if (key && params.byokProvider) {
    const toneDesc =
      params.tone === 'friendly'
        ? '親しみやすく明るい大学生の口調（です/だよ混合、絵文字は使わず自然）'
        : params.tone === 'simple'
          ? '落ち着いて端的・ミニマルで清潔感のある紹介文'
          : '丁寧で誠実・安心感のある敬体（です・ます調）';

    const answeredQa = params.qa
      .filter((x) => x.a.trim().length > 0)
      .map((x) => `${x.q}: ${x.a.trim()}`)
      .join(' / ');

    const userPrompt = [
      `以下のプロフィール情報をもとに、日本の大学生向けマッチング・友達探しプロフィールの自己紹介文を日本語で180〜210文字程度で作成してください。`,
      `トーン: ${toneDesc}`,
      `条件: 箇条書きやハッシュタグは使わず、自然な1つの段落にする。嘘の情報は足さない。`,
      `大学・所属: ${params.uni} ${params.faculty} ${params.year}`,
      `年齢: ${params.specs.age ?? '未指定'}`,
      `目的: ${params.purposeBadge}`,
      `好みカード: ${params.konomiCards.join('、') || '未選択'}`,
      `詳細: 身長${params.specs.height} / 出身${params.specs.birthplace} / 血液型${params.specs.bloodType} / MBTI ${params.specs.mbti} / お酒 ${params.specs.alcohol} / タバコ ${params.specs.smoking} / 休日 ${params.specs.holiday} / 連絡 ${params.specs.replyPace}`,
      `会うまでの希望: ${params.specs.meetPref}`,
      params.freeSlotLabels?.length ? `空きコマ: ${params.freeSlotLabels.join('、')}` : '',
      answeredQa ? `Q&A: ${answeredQa}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const res = await callUserByokAi({
      provider: params.byokProvider,
      apiKey: key,
      systemPrompt: 'あなたは大学生プロフィール文の編集アシスタントです。自然で親近感のある約200文字の日本語自己紹介文だけを出力してください。',
      userPrompt,
    });
    if (res.ok && res.text && res.text.trim().length >= 60) {
      return { bio: trimToAround200(res.text.trim().replace(/^["「]|["」]$/g, '')), source: 'ai' };
    }
  }

  return { bio: buildLocalSmartBio(params), source: 'smart_template' };
}
