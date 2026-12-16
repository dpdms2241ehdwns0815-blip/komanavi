export function cleanPushText(raw: string): string {
  return (raw ?? '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^[【\[](?:重要|緊急|お知らせ|案内|更新|学事|教務|速報|注目)[】\]]\s*/g, '')
    .replace(/^(?:・|\*|●|■|▶|📌|📣|🍽️?|🚌|📚|🏫)\s*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/(?:\.{2,3}|…)+$/g, '')
    .trim();
}

export function truncatePushCopy(raw: string, maxLen: number): string {
  const clean = cleanPushText(raw);
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).replace(/[、。\s・]+$/, '')}…`;
}

/**
 * Excludes non-disruption Yahoo!路線情報 bulletins (routine sightseeing/extra trains,
 * station elevator work, generic announcements, or already-normalized operation)
 * while preserving genuine delays, suspensions, accidents, and weather impacts.
 */
export function isRealTransitDisruption(status: string, detail?: string | null): boolean {
  const normStatus = (status ?? '').normalize('NFKC').trim();
  const normDetail = (detail ?? '').normalize('NFKC').trim();
  const combined = `${normStatus} ${normDetail}`;

  if (!normStatus) return false;
  if (/(?:平常運転|平常通り|情報はありません|トラブル情報はありません)/.test(normStatus)) {
    return false;
  }

  const HAS_REAL_DISRUPTION_RE =
    /(?:遅延|遅れ|見合わせ|運転見合|運休|運転再開|ダイヤ乱れ|徐行|折り返し|運転規制|不通|止ま|直通運転.{0,8}中止|人身事故|安全確認|車両点検|車両故障|信号(?:故障|トラブル|確認)|踏切|支障|停電|倒木|動物支障|急病人|荷物挟|線路内人立ち入|強風|暴風|大雨|大雪|台風|濃霧|地震)/;

  if (/(?:列車情報|お知らせ|その他|運転計画|工事|イベント)/.test(normStatus) || /運転状況/.test(normStatus)) {
    return HAS_REAL_DISRUPTION_RE.test(normDetail);
  }

  return HAS_REAL_DISRUPTION_RE.test(combined);
}

function extractCompactTransitCause(lineName: string, rawDetail: string): string {
  const firstClause = (rawDetail ?? '')
    .normalize('NFKC')
    .replace(/\r?\n/g, ' ')
    .split(/[。！？]/)[0]
    ?.replace(/(?:\.{2,3}|…)+$/g, '')
    .trim() ?? '';
  if (!firstClause) return '';

  const escaped = lineName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = firstClause
    .replace(/^\d{1,2}:\d{2}頃[、,\s]*/, '')
    .replace(new RegExp(`^(?:${escaped}|現在|ただいま|なお|また)(?:では|は|で)?[、,\\s]*`), '')
    .replace(/^(?:現在|ただいま)[、,\s]*/, '')
    .trim();

  const match = stripped.match(
    /^(.{2,28}?)(?:の影響(?:で|により)?|のため|により|に伴う|に伴い|によって)(?:[、,\s]|$)/
  );
  const reason = (match?.[1] ?? '')
    .replace(/^[、,\s]+|[、,\s]+$/g, '')
    .replace(/(?:が発生した|が起きた|があった)$/, '')
    .trim();
  if (reason.length >= 2 && reason.length <= 28 && reason !== lineName) {
    return reason;
  }
  return '';
}

function resolveCompactTransitOutcome(status: string, detail: string): string {
  const combined = `${detail} ${status}`.normalize('NFKC');
  if (/運転(?:を)?見合わせ/.test(combined)) return '運転見合わせ';
  if (/直通運転.{0,8}中止/.test(combined)) return '直通運転中止';
  if (/一部運休/.test(combined)) return '一部運休';
  if (/運休/.test(combined)) return '運休';
  if (/ダイヤ乱れ|ダイヤが乱れ/.test(combined)) return 'ダイヤ乱れ';
  if (/折り返し運転/.test(combined)) return '折り返し運転';
  if (/徐行運転/.test(combined)) return '徐行運転';
  if (/運転再開/.test(combined)) return '運転再開';
  if (/(?:列車)?遅延|遅れ/.test(combined)) return '遅延';
  const cleanStatus = cleanPushText(status);
  if (cleanStatus && !['運転状況', '運行情報', '列車情報', 'その他'].includes(cleanStatus)) {
    return cleanStatus;
  }
  return '遅延・ダイヤ乱れ';
}

export function formatTransitPushCopy(params: {
  lineName: string;
  status: string;
  detail?: string;
  stationFallback?: string;
  clock?: string;
}): { title: string; body: string } {
  const lineName = cleanPushText(params.lineName) || '利用路線';
  const detail = (params.detail ?? '').normalize('NFKC').trim();
  const outcome = resolveCompactTransitOutcome(params.status, detail);
  const cause = extractCompactTransitCause(lineName, detail);
  const clockSuffix = params.clock ? `（${params.clock}時点）` : '';

  const title = `🚃 ${lineName} · ${outcome}`;
  let body = '';
  if (cause) {
    body = `${cause}の影響で${outcome}が発生中${clockSuffix}`;
  } else if (detail) {
    body = `${truncatePushCopy(detail, 64)}${clockSuffix && detail.length <= 54 ? clockSuffix : ''}`;
  } else if (params.stationFallback) {
    body = `${params.stationFallback}周辺で${outcome}${clockSuffix}`;
  } else {
    body = `最新の運行情報をご確認ください${clockSuffix}`;
  }

  return {
    title: truncatePushCopy(title, 52),
    body: truncatePushCopy(body, 84),
  };
}

export function formatAcademicPushCopy(title: string, detail?: string | null): { title: string; body: string } {
  const cleanTitle = cleanPushText(title);
  const cleanDetail = cleanPushText(detail ?? '');
  const combined = `${cleanTitle} ${cleanDetail}`;

  let pushTitle = '📢 大学からの重要なお知らせ';
  if (/(気象警報|特別警報|暴風警報|大雨警報|大雪警報|台風|避難指示|全学休講|全学休校|授業中止)/.test(combined)) {
    pushTitle = '⚠️ 休校・気象警報のお知らせ';
  } else if (/(定期試験|期末試験|中間試験|追試|再試験|成績(?:発表|公開|確認)|GPA)/.test(combined)) {
    pushTitle = '📝 試験・成績のお知らせ';
  } else if (/(履修(?:登録|修正|変更|取消)|科目登録|抽選登録)/.test(combined)) {
    pushTitle = '📋 履修登録のお知らせ';
  } else if (/(奨学金|奨学生|授業料(?:減免|免除)|修学支援)/.test(combined)) {
    pushTitle = '🎓 奨学金・授業料のお知らせ';
  }

  const bodySource = cleanTitle || cleanDetail || '公式サイトに新しい学事案内があります';
  return {
    title: pushTitle,
    body: truncatePushCopy(bodySource, 84),
  };
}

export function formatCafeteriaDefaultBody(
  halls: ReadonlyArray<{ name: string; campus?: string; hours?: string; items: ReadonlyArray<{ name: string; price?: string }> }>,
  fallbackBody: string
): string {
  if (halls.length > 0) {
    const primary = halls[0];
    const items = primary.items
      .slice(0, 2)
      .map((it) => `${it.name}${it.price ? `(${it.price})` : ''}`)
      .join('・');
    const hoursPart = primary.hours ? `（${primary.hours}）` : '';
    const moreHalls = halls.length > 1 ? ` ほか${halls.length - 1}店舗` : '';
    const line = `${primary.name}${hoursPart}${items ? `：${items}` : ''}${moreHalls}`;
    return truncatePushCopy(line, 96);
  }
  return truncatePushCopy(fallbackBody, 96);
}
