// Supabase Edge Function: sync-cancel-notices (v12.1 Hardened Admin Function)
// Polls verified public university RSS/Atom feeds and official news pages, upserts into
// `university_cancel_notices`, highlights official notices into `university_notices`,
// and fans out `in_app_notifications` to students enrolled in matching courses.
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy sync-cancel-notices --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  isAcademicNoticePushWorthy,
  isConvenienceNoticeRow,
} from '../_shared/academicNoticeFilter.ts';
import {
  buildCancelNoticeSourceRef,
  doesCancelNoticeMatchCourse,
  extractNoticeScheduleHints,
} from '../_shared/cancelNoticeMatch.ts';
import { insertFreshInAppNotificationsAndDispatchPush } from '../_shared/pushDispatch.ts';
import {
  formatAcademicPushCopy,
  truncatePushCopy,
} from '../_shared/pushCopyFormat.ts';
import {
  BASE_CORS_HEADERS,
  getJstDateString,
  isSafeAcademicUrl,
  jsonResponse,
  verifyInternalAdminAuth,
} from '../_shared/security.ts';

const MAX_SCHOOL_NOTICES_PER_UNI = 3;

async function pruneExcessUniversitySchoolNotices(
  admin: ReturnType<typeof createClient>,
  universityId: string,
  maxKeep: number = MAX_SCHOOL_NOTICES_PER_UNI
): Promise<void> {
  const { data: homeRows } = await admin
    .from('university_notices')
    .select('id, title, campus_code, published_at')
    .eq('university_id', universityId)
    .eq('category', 'university')
    .order('published_at', { ascending: false })
    .limit(60);

  if (Array.isArray(homeRows) && homeRows.length > 0) {
    const schoolRows = (
      homeRows as Array<{ id: string; title?: string | null; campus_code?: string | null }>
    ).filter((row) => row.id && !isConvenienceNoticeRow(row));
    if (schoolRows.length > maxKeep) {
      const staleIds = schoolRows.slice(maxKeep).map((row) => row.id);
      await admin.from('university_notices').delete().in('id', staleIds);
    }
  }

  const { data: academicCancelRows } = await admin
    .from('university_cancel_notices')
    .select('id')
    .eq('university_id', universityId)
    .eq('notice_type', 'academic')
    .order('created_at', { ascending: false })
    .limit(60);

  if (Array.isArray(academicCancelRows) && academicCancelRows.length > maxKeep) {
    const staleCancelIds = (academicCancelRows as Array<{ id: string }>)
      .slice(maxKeep)
      .map((row) => row.id)
      .filter(Boolean);
    if (staleCancelIds.length > 0) {
      await admin.from('university_cancel_notices').delete().in('id', staleCancelIds);
    }
  }
}

interface FeedSource {
  universityId: string;
  url: string;
  fallbackUrl?: string;
}

interface ExtractedNotice {
  title: string;
  link: string;
  detail?: string;
  noticeType: 'cancelled' | 'makeup' | 'room_change' | 'academic';
  isOfficialHighlight: boolean;
}

// Verified 200-OK official university news/RSS/JSON endpoints across all 55 universities
const DEFAULT_FEEDS: FeedSource[] = [
  // 関西
  { universityId: 'ritsumei', url: 'https://www.ritsumei.ac.jp/news/' },
  { universityId: 'doshisha', url: 'https://www.doshisha.ac.jp/news/' },
  { universityId: 'kyoto', url: 'https://www.kyoto-u.ac.jp/ja/rss.xml' },
  {
    universityId: 'osaka',
    url: 'https://www.osaka-u.ac.jp/++api++/ja/news/@search?sort_on=effective&sort_order=descending&b_size=15',
  },
  { universityId: 'kobe', url: 'https://www.kobe-u.ac.jp/ja/' },
  { universityId: 'kansai', url: 'https://www.kansai-u.ac.jp/ja/' },
  { universityId: 'kwangaku', url: 'https://www.kwansei.ac.jp/news/' },
  { universityId: 'kindai', url: 'https://www.kindai.ac.jp/' },
  { universityId: 'ryukoku', url: 'https://www.ryukoku.ac.jp/nc/news/' },
  { universityId: 'kyotosangyo', url: 'https://www.kyoto-su.ac.jp/news/' },
  { universityId: 'konan', url: 'https://www.konan-u.ac.jp/news/top' },
  // 関東
  { universityId: 'utokyo', url: 'https://www.u-tokyo.ac.jp/focus/ja/index.html' },
  { universityId: 'isct', url: 'https://www.isct.ac.jp/ja' },
  { universityId: 'hitotsubashi', url: 'https://www.hit-u.ac.jp/news/' },
  { universityId: 'waseda', url: 'https://www.waseda.jp/top/feed' },
  { universityId: 'meiji', url: 'https://www.meiji.ac.jp/' },
  { universityId: 'aogaku', url: 'https://www.aoyama.ac.jp/news/' },
  { universityId: 'rikkyo', url: 'https://www.rikkyo.ac.jp/news/' },
  { universityId: 'chuo', url: 'https://www.chuo-u.ac.jp/news/' },
  { universityId: 'hosei', url: 'https://www.hosei.ac.jp/info/' },
  { universityId: 'sophia', url: 'https://www.sophia.ac.jp/jpn/' },
  { universityId: 'icu', url: 'https://www.icu.ac.jp/news/' },
  { universityId: 'tus', url: 'https://www.tus.ac.jp/today/' },
  { universityId: 'gakushuin', url: 'https://www.univ.gakushuin.ac.jp/news/' },
  { universityId: 'kokugakuin', url: 'https://www.kokugakuin.ac.jp/' },
  { universityId: 'seikei', url: 'https://www.seikei.ac.jp/university/news_topics/' },
  { universityId: 'shibaura', url: 'https://www.shibaura-it.ac.jp/' },
  {
    universityId: 'chiba',
    url: 'https://www.chiba-u.jp/news/',
    fallbackUrl: 'https://www.m.chiba-u.ac.jp/news/',
  },
  { universityId: 'ynu', url: 'https://www.ynu.ac.jp/ynu-top/json/headlines/other/ynu.json' },
  { universityId: 'tufs', url: 'https://www.tufs.ac.jp/NEWS/' },
  { universityId: 'ocha', url: 'https://www.ocha.ac.jp/pnews.html' },
  { universityId: 'tmu', url: 'https://www.tmu.ac.jp/news/' },
  { universityId: 'tsukuba', url: 'https://www.tsukuba.ac.jp/news/' },
  { universityId: 'nihon', url: 'https://www.nihon-u.ac.jp/' },
  { universityId: 'toyo', url: 'https://www.toyo.ac.jp/news/feed.xml' },
  { universityId: 'komazawa', url: 'https://www.komazawa-u.ac.jp/news/' },
  { universityId: 'senshu', url: 'https://www.senshu-u.ac.jp/json/nabi00000285.json' },
  { universityId: 'meijigakuin', url: 'https://www.meijigakuin.ac.jp/news/' },
  { universityId: 'teikyo', url: 'https://www.teikyo-u.ac.jp/' },
  { universityId: 'chibatech', url: 'https://chibatech.ac.jp/news/' },
  // 北海道・東北
  { universityId: 'hokudai', url: 'https://www.hokudai.ac.jp/news/' },
  { universityId: 'tohoku', url: 'https://www.tohoku.ac.jp/japanese/' },
  { universityId: 'tohokugakuin', url: 'https://www.tohoku-gakuin.ac.jp/info/' },
  // 中部・北陸
  { universityId: 'nagoya', url: 'https://www.nagoya-u.ac.jp/' },
  { universityId: 'kanazawa', url: 'https://www.kanazawa-u.ac.jp/news' },
  { universityId: 'niigata', url: 'https://www.niigata-u.ac.jp/news/' },
  { universityId: 'shinshu', url: 'https://www.shinshu-u.ac.jp/topics/' },
  { universityId: 'meijo', url: 'https://www.meijo-u.ac.jp/news/' },
  { universityId: 'chukyo', url: 'https://www.chukyo-u.ac.jp/news/' },
  // 中国・四国
  { universityId: 'hiroshima', url: 'https://www.hiroshima-u.ac.jp/news' },
  { universityId: 'okayama', url: 'https://www.okayama-u.ac.jp/' },
  // 九州・沖縄
  { universityId: 'kyushu', url: 'https://www.kyushu-u.ac.jp/ja/notices/' },
  { universityId: 'kumamoto', url: 'https://www.kumamoto-u.ac.jp/whatsnew/news_gakusei' },
  { universityId: 'kagoshima', url: 'https://www.kagoshima-u.ac.jp/topics/' },
  { universityId: 'fukuoka', url: 'https://www.fukuoka-u.ac.jp/' },
];

const UNIVERSITY_ID_ALIASES: Record<string, string> = {
  ritsumeikan: 'ritsumei',
  kwansei: 'kwangaku',
  aoyama: 'aogaku',
  tokyo: 'utokyo',
  todai: 'utokyo',
  kyodai: 'kyoto',
  handai: 'osaka',
  titech: 'isct',
  chibakoudai: 'chibatech',
};

function normalizeUniversityId(raw: string): string {
  const clean = raw.trim().toLowerCase();
  return UNIVERSITY_ID_ALIASES[clean] ?? clean;
}

function normalizeCourseCore(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/g, '')
    .replace(/[\s　・:：\-_/()（）【】「」『』\[\]]/g, '')
    .replace(/[0-9A-Za-z]+$/g, '')
    .toLowerCase();
}

/**
 * Postgres text/jsonb cannot store NUL (\u0000) or lone UTF-16 surrogates (SQLSTATE 22P05
 * "untranslatable character"). University pages occasionally contain them (or slice() splits a
 * surrogate pair), which made whole upserts fail. Strip them plus other C0 control characters.
 */
export function sanitizeDbText(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

function decodeHtmlEntities(input: string): string {
  return sanitizeDbText(
    input
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function classifyTitle(title: string): ExtractedNotice['noticeType'] | null {
  if (title.includes('休講')) return 'cancelled';
  if (title.includes('補講')) return 'makeup';
  if (title.includes('教室変更')) return 'room_change';
  if (isAcademicNoticePushWorthy(title)) {
    return 'academic';
  }
  return null;
}

function isNavOrCategoryNoise(href: string, title: string): boolean {
  if (
    /(\?tag=|\?cat=|[?&]category=|\?page=|\/tag\/|\/category\/|\/archive\/?$|\/news\/?$|\/info\/?$|\/notices\/?$|\/research\/information\/)/i.test(
      href
    )
  ) {
    return true;
  }
  if (/\/(?:index|top|about|access|privacy|sitemap|contact)\.html?$/i.test(href)) {
    return true;
  }
  if (/(?:\$\{[^}]+\}|\{\{[^}]+\}\})/.test(title)) {
    return true;
  }
  if (
    /^(NEWS|TOPICS|UTokyo FOCUS|Research Close-Up|Discover the Research|もっと見る|一覧|メニュー|検索|ホーム|HOME|お知らせ一覧|利用者案内|相談窓口|入学料・授業料|学生支援|びわこ・くさつキャンパス|衣笠キャンパス|大阪いばらきキャンパス|中英文簡介)/i.test(
      title
    )
  ) {
    return true;
  }
  return false;
}

function isArticleLikeHref(href: string): boolean {
  return /(\d{4}|article|detail|topics|news\/[a-z0-9_-]+|notices\/view\/|info\/normal\/|focus\/ja\/|press|p=\d+|id=\d+)/i.test(
    href
  );
}

function getRegistrableDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const last2 = parts.slice(-2).join('.');
  if (
    ['ac.jp', 'co.jp', 'or.jp', 'ne.jp', 'go.jp', 'ed.jp', 'gr.jp', 'lg.jp'].includes(last2) &&
    parts.length >= 3
  ) {
    return parts.slice(-3).join('.');
  }
  return last2;
}

function isSameSiteUrl(candidateUrl: string, baseUrl: string): boolean {
  try {
    const a = getRegistrableDomain(new URL(candidateUrl).hostname);
    const b = getRegistrableDomain(new URL(baseUrl).hostname);
    return Boolean(a && b && a === b);
  } catch {
    return false;
  }
}

function isSameJstDate(dateLike: string | null | undefined, todayJst: string): boolean {
  if (!dateLike) return false;
  const trimmed = String(dateLike).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed === todayJst;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return false;
  return new Date(ms + 9 * 3600_000).toISOString().slice(0, 10) === todayJst;
}

function resolveLink(href: string, baseUrl: string): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return baseUrl;
  }
}

export function extractArticleFullDetails(
  html: string,
  fallbackTitle = ''
): { title: string; detail: string } {
  const cleanFallback = decodeHtmlEntities(fallbackTitle);
  const stripSiteSuffix = (raw: string) =>
    decodeHtmlEntities(raw)
      .split(/\s*[|｜]\s*/)[0]
      .replace(/\s+-\s+[^-]+(?:大学|学園).*$/u, '')
      .trim();

  const isGenericHeading = (t: string) =>
    t.length < 8 ||
    /^(NEWS\s*(&|＆)?\s*TOPICS|TOPICS|NEWS|お知らせ|最新情報|新着情報|プレスリリース)$/i.test(t) ||
    /^[^\s。！？]+大学(?:\s+[^\s。！？]+(?:学部|研究科|学院|センター|機構|研究所))?$/u.test(t);

  const metaOgTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1] ??
    '';
  const docTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const h1Matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripSiteSuffix(m[1]));
  const h2Matches = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => stripSiteSuffix(m[1]));

  const titleCandidates = [
    stripSiteSuffix(docTitle),
    ...h2Matches,
    ...h1Matches,
    stripSiteSuffix(metaOgTitle),
  ].filter((t) => !isGenericHeading(t));

  const fallbackStem = cleanFallback.replace(/[…\.]+$/g, '').trim();
  let resolvedTitle = cleanFallback;
  for (const cand of titleCandidates) {
    if (!cleanFallback) {
      resolvedTitle = cand;
      break;
    }
    const prefixLen = Math.min(10, fallbackStem.length);
    const sharesPrefix =
      prefixLen >= 6 &&
      cand.slice(0, prefixLen).toLowerCase() === fallbackStem.slice(0, prefixLen).toLowerCase();
    if (sharesPrefix && cand.length > resolvedTitle.replace(/[…\.]+$/g, '').length) {
      resolvedTitle = cand;
      break;
    }
  }
  if ((/[…\.]{1,3}$/.test(resolvedTitle) || !resolvedTitle) && titleCandidates[0]) {
    resolvedTitle = titleCandidates[0];
  }

  // Strip chrome/boilerplate tags before extracting main article prose
  const mainSlice =
    html.match(/<main\b[\s\S]*?<\/main>/i)?.[0] ??
    html.match(/<article\b[\s\S]*?<\/article>/i)?.[0] ??
    html.match(/<body\b[\s\S]*?<\/body>/i)?.[0] ??
    html;

  const cleanedHtml = mainSlice
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<header\b[\s\S]*?<\/header>/gi, ' ')
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside\b[\s\S]*?<\/aside>/gi, ' ');

  const isNoiseParagraph = (p: string) =>
    p.length < 18 ||
    /^〒\s*\d{3}-\d{4}/.test(p) ||
    /(?:All rights reserved|©\s*\d{4}|サイトに掲載している内容|JavaScript|Cookie|プライバシーポリシー)/i.test(p) ||
    p === resolvedTitle ||
    p === cleanFallback;

  const pBlocks = [...cleanedHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => decodeHtmlEntities(m[1]))
    .filter((p) => !isNoiseParagraph(p));

  let detailText = '';
  if (pBlocks.join(' ').length >= 80) {
    const picked: string[] = [];
    let totalLen = 0;
    for (const p of pBlocks) {
      if (picked.includes(p)) continue;
      if (totalLen > 0 && totalLen + p.length > 1400) break;
      picked.push(p);
      totalLen += p.length;
      if (picked.length >= 6) break;
    }
    detailText = picked.join('\n\n');
  } else {
    let flat = decodeHtmlEntities(cleanedHtml)
      .replace(/^(?:News[&＆]Topics|NEWS\s*[&＆]\s*TOPICS|TOPICS|Top)\s+/i, '')
      .trim();
    if (resolvedTitle && flat.includes(resolvedTitle)) {
      const idx = flat.indexOf(resolvedTitle);
      const after = flat.slice(idx + resolvedTitle.length).trim();
      if (after.length >= 40) {
        flat = after.replace(/^(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}\s*(?:活動報告|ニュース|お知らせ)?\s*)+/, '').trim();
        if (flat.startsWith(resolvedTitle)) {
          flat = flat.slice(resolvedTitle.length).trim();
        }
      }
    }
    detailText = flat.replace(/〒\s*\d{3}-\d{4}[\s\S]*$/u, '').trim();
  }

  if (detailText.length < 30) {
    const metaDesc =
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      '';
    const cleanDesc = decodeHtmlEntities(metaDesc);
    if (cleanDesc.length >= 25) {
      detailText = cleanDesc;
    }
  }

  if (detailText.length > 1400) {
    const slice = detailText.slice(0, 1400);
    const lastEnd = Math.max(slice.lastIndexOf('。'), slice.lastIndexOf('\n'));
    detailText = lastEnd >= 700 ? slice.slice(0, lastEnd + 1) : slice;
  }

  return {
    title: resolvedTitle || cleanFallback,
    detail: detailText || resolvedTitle || cleanFallback,
  };
}

async function fetchAndEnrichArticle(
  url: string,
  fallbackTitle: string,
  timeoutMs = 3500
): Promise<{ title: string; detail: string } | null> {
  if (!isSafeAcademicUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    if (!resp.ok) return null;
    const finalUrl = resp.url || url;
    if (!isSafeAcademicUrl(finalUrl)) return null;
    const html = await resp.text();
    return extractArticleFullDetails(html, fallbackTitle);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function extractNoticesFromContent(content: string, baseUrl: string): ExtractedNotice[] {
  const results: ExtractedNotice[] = [];
  const seenTitles = new Set<string>();
  const isJsonBase = /\.json(?:$|\?)|\/\+\+api\+\+\//i.test(baseUrl);
  const fallbackPageUrl = isJsonBase ? resolveLink('/', baseUrl) : baseUrl;

  const pushUnique = (rawTitle: string, rawLink: string, allowGeneralHighlight: boolean, rawDetail = '') => {
    const title = decodeHtmlEntities(rawTitle).slice(0, 240);
    if (title.length < 10 || seenTitles.has(title)) return;
    if (isNavOrCategoryNoise(rawLink, title)) return;

    const resolved = rawLink ? resolveLink(rawLink.trim(), baseUrl) : fallbackPageUrl;
    const safeLink = isSafeAcademicUrl(resolved) ? resolved : fallbackPageUrl;
    const classified = classifyTitle(title);
    const cleanDetail = decodeHtmlEntities(rawDetail).slice(0, 1400);

    if (classified) {
      seenTitles.add(title);
      results.push({
        title,
        link: safeLink,
        detail: cleanDetail && cleanDetail !== title ? cleanDetail : undefined,
        noticeType: classified,
        isOfficialHighlight: true,
      });
    } else if (allowGeneralHighlight && results.length < 3 && title.length >= 16) {
      seenTitles.add(title);
      results.push({
        title,
        link: safeLink,
        detail: cleanDetail && cleanDetail !== title ? cleanDetail : undefined,
        noticeType: 'academic',
        isOfficialHighlight: true,
      });
    }
  };

  // 0. JSON feeds (Plone @search, YNU headlines JSON, Senshu CMS JSON)
  const trimmed = content.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const rawItems = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items)
          ? (parsed as { items: unknown[] }).items
          : [];
      if (rawItems.length > 0) {
        const objects = rawItems.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
        const sortable = objects.some((x) => x.sort_date || x.display_date || x.opened_at || x.date);
        const ordered = sortable
          ? [...objects].sort((a, b) =>
              String(b.sort_date ?? b.opened_at ?? b.display_date ?? b.date ?? '').localeCompare(
                String(a.sort_date ?? a.opened_at ?? a.display_date ?? a.date ?? '')
              )
            )
          : objects;
        for (const entry of ordered.slice(0, 40)) {
          const entryType = String(entry['@type'] ?? '');
          if (entryType === 'OuNewsFolder' || entryType === 'Folder') continue;
          const title = String(entry.title ?? '').trim();
          const link = String(
            entry['@id'] ??
              entry.url ??
              entry.link ??
              entry.link_type_inbound_link_url ??
              entry.link_type_attachment_url ??
              ''
          ).trim();
          const detail = String(entry.description ?? entry.summary ?? '').trim();
          pushUnique(title, link || fallbackPageUrl, results.length < 2, detail);
        }
        if (results.length > 0) return results.slice(0, 8);
      }
    } catch {
      // Fall through to XML/HTML parsing if content isn't valid JSON
    }
  }

  // 1. RSS <item> / Atom <entry>
  const rssItems = [...content.matchAll(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi)];
  if (rssItems.length > 0) {
    for (const m of rssItems.slice(0, 40)) {
      const block = m[0];
      const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
      const link =
        block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i)?.[1] ??
        block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ??
        '';
      const detail =
        block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1] ??
        block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ??
        block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ??
        '';
      pushUnique(title, link, results.length < 2, detail);
    }
    return results.slice(0, 8);
  }

  // 2. SSR HTML article link extraction (strip script/style/template/noscript first & enforce same-site domain)
  const htmlForAnchors = content
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<template\b[\s\S]*?<\/template>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ');
  const anchors = [...htmlForAnchors.matchAll(/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const generalCandidates: Array<{ title: string; link: string }> = [];
  for (const a of anchors) {
    const href = (a[1] ?? '').trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) continue;
    const resolved = resolveLink(href, baseUrl);
    if (!isSameSiteUrl(resolved, baseUrl)) continue;
    const text = decodeHtmlEntities(a[2] ?? '');
    if (text.length < 14 || text.length > 220) continue;
    if (isNavOrCategoryNoise(resolved, text)) continue;
    if (!isArticleLikeHref(resolved)) continue;

    if (classifyTitle(text)) {
      pushUnique(text, resolved, false);
    } else if (generalCandidates.length < 3 && text.length >= 18) {
      generalCandidates.push({ title: text, link: resolved });
    }
    if (results.length >= 6) break;
  }

  if (results.length === 0) {
    for (const c of generalCandidates.slice(0, 2)) {
      pushUnique(c.title, c.link, true);
    }
  }

  return results.slice(0, 8);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method === 'GET') {
    const search = new URL(req.url).searchParams;
    const urlParam = (search.get('url') ?? '').trim();
    const fallbackParam = (search.get('fallback') ?? '').trim();
    if (!urlParam || !isSafeAcademicUrl(urlParam)) {
      return jsonResponse({ ok: false, error: 'Invalid or disallowed academic URL' }, 400);
    }
    const enriched = await fetchAndEnrichArticle(urlParam, fallbackParam);
    if (!enriched) {
      return jsonResponse({ ok: false, error: 'Failed to load article details' }, 502);
    }
    return jsonResponse({ ok: true, title: enriched.title, detail: enriched.detail }, 200);
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const auth = await verifyInternalAdminAuth(req);
  if (!auth.ok) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', error: 'Unauthorized' }, 401);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const internalCronSecret = Deno.env.get('INTERNAL_CRON_SECRET') ?? '';
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

    const body = (await req.json().catch(() => ({}))) as { feeds?: FeedSource[]; batch?: number | string };
    const candidateFeeds: FeedSource[] =
      Array.isArray(body?.feeds) && body.feeds.length > 0 ? body.feeds.slice(0, 55) : DEFAULT_FEEDS;
    // SSRF guard: only fetch verified academic domains
    const allFeeds = candidateFeeds
      .filter((f) => f && typeof f.url === 'string' && isSafeAcademicUrl(f.url))
      .map((f) => ({
        universityId: normalizeUniversityId(f.universityId),
        url: f.url,
        fallbackUrl:
          typeof f.fallbackUrl === 'string' && isSafeAcademicUrl(f.fallbackUrl) ? f.fallbackUrl : undefined,
      }));
    // Optional 2-way split: batch=1 -> first half, batch=2 -> second half, otherwise everything.
    const batchNo = Number(body?.batch);
    const half = Math.ceil(allFeeds.length / 2);
    const feeds =
      batchNo === 1 ? allFeeds.slice(0, half) : batchNo === 2 ? allFeeds.slice(half) : allFeeds;
    const FEED_FETCH_TIMEOUT_MS = 7000;
    const PROCESS_CONCURRENCY = 10;
    const today = getJstDateString();
    // Supabase Edge wall-clock limit is ~150s. Stop starting new work well before that so the
    // function always returns a JSON 200 instead of a gateway 504 (which fails the cron curl -f).
    const startedAt = Date.now();
    const DEADLINE_MS = 110_000;
    const timeLeft = () => DEADLINE_MS - (Date.now() - startedAt);
    let feedsSkippedByDeadline = 0;
    let feedFetchFailures = 0;

    let upsertedCancelNotices = 0;
    let insertedHomeNotices = 0;
    let fannedOutNotifications = 0;
    let pushNotificationsAttempted = 0;
    let pushNotificationsSent = 0;
    let errorsCount = 0;
    let homeInsertErrors = 0;
    // PII-free diagnostics: only stage, university id, PG error code, constraint/column name (no row values).
    const errorSamples: Array<Record<string, string>> = [];
    const reportDbError = (
      stage: string,
      universityId: string,
      err: { code?: string; message?: string; details?: string; hint?: string } | null,
      noticeType?: string
    ) => {
      if (stage === 'home_insert') homeInsertErrors += 1;
      const text = `${err?.message ?? ''} ${err?.details ?? ''}`;
      const constraint = text.match(/constraint "([a-z0-9_]{1,80})"/i)?.[1] ?? '';
      const column = text.match(/column "([a-z0-9_]{1,60})"/i)?.[1] ?? '';
      const safe = (v: string | undefined) => (v && /^[a-z0-9_.:-]{1,80}$/i.test(v) ? v : '');
      const sample: Record<string, string> = {
        stage,
        universityId: safe(universityId) || 'invalid',
        code: safe(err?.code) || 'unknown',
        noticeType: safe(noticeType),
        constraint,
        column,
      };
      console.error(JSON.stringify({ event: 'sync_cancel_db_error', ...sample }));
      if (errorSamples.length < 20) errorSamples.push(sample);
    };

    // Fetch with bounded batch concurrency & realistic browser UA
    const results: PromiseSettledResult<{ feed: FeedSource; matches: ExtractedNotice[] }>[] = [];
    for (let i = 0; i < feeds.length; i += 12) {
      const batch = feeds.slice(i, i + 12);
      const batchRes = await Promise.allSettled(
        batch.map(async (feed) => {
          const tryFetch = async (url: string): Promise<ExtractedNotice[] | null> => {
            try {
              const resp = await fetch(url, {
                signal: AbortSignal.timeout(FEED_FETCH_TIMEOUT_MS),
                redirect: 'follow',
                headers: {
                  'User-Agent':
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                },
              });
              if (!resp.ok) return null;
              const text = await resp.text();
              return extractNoticesFromContent(text, resp.url || url);
            } catch {
              return null;
            }
          };
          let matches = await tryFetch(feed.url);
          if ((matches === null || matches.length === 0) && feed.fallbackUrl) {
            matches = (await tryFetch(feed.fallbackUrl)) ?? matches;
          }
          if (matches === null) feedFetchFailures += 1;
          return { feed, matches: matches ?? ([] as ExtractedNotice[]) };
        })
      );
      results.push(...batchRes);
    }

    const processResult = async (r: PromiseSettledResult<{ feed: FeedSource; matches: ExtractedNotice[] }>) => {
      if (r.status !== 'fulfilled') return;
      const { feed, matches } = r.value;
      if (matches.length === 0) return;
      if (timeLeft() <= 0) {
        feedsSkippedByDeadline += 1;
        return;
      }

      const { data: existingHomeRows } = await admin
        .from('university_notices')
        .select('title')
        .eq('university_id', feed.universityId)
        .eq('category', 'university')
        .order('published_at', { ascending: false })
        .limit(30);
      const existingHomeTitles = new Set((existingHomeRows ?? []).map((x: { title: string }) => x.title));

      // Preload university's enrolled timetable items (for course notices) and university user IDs (for important academic notices)
      const hasCourseScheduleNotice = matches.some((m) => m.noticeType !== 'academic');
      const hasAcademicHighlight = matches.some((m) => m.isOfficialHighlight);
      let uniTimetableItems: Array<{
        userId: string;
        courseName: string;
        dayOfWeek: number | null;
        period: number | null;
        instructor: string | null;
      }> = [];
      let uniEnrolledUserIds: string[] = [];
      const jstNow = new Date(Date.now() + 9 * 3600_000);
      const jstYear = jstNow.getUTCFullYear();
      const jstMonth = jstNow.getUTCMonth() + 1;
      const currentSemester =
        (Deno.env.get('CURRENT_SEMESTER') ?? '').trim() ||
        `${jstMonth < 3 ? jstYear - 1 : jstYear}-${jstMonth >= 3 && jstMonth <= 9 ? 'spring' : 'fall'}`;

      if (hasCourseScheduleNotice) {
        const planOwner = new Map<string, string>();
        const PLAN_PAGE = 500;
        for (let offset = 0; offset < 20_000; offset += PLAN_PAGE) {
          const { data: planRows, error: planErr } = await admin
            .from('timetable_plans')
            .select('id, user_id')
            .eq('university_id', feed.universityId)
            .eq('semester', currentSemester)
            .range(offset, offset + PLAN_PAGE - 1);
          if (planErr || !planRows || planRows.length === 0) break;
          for (const p of planRows) {
            if (p.id && p.user_id) planOwner.set(String(p.id), String(p.user_id));
          }
          if (planRows.length < PLAN_PAGE) break;
        }
        const planIds = Array.from(planOwner.keys());
        for (let idx = 0; idx < planIds.length; idx += 200) {
          const planBatch = planIds.slice(idx, idx + 200);
          const ITEM_PAGE = 1000;
          for (let itemOffset = 0; itemOffset < 20_000; itemOffset += ITEM_PAGE) {
            const { data: itemRows, error: itemErr } = await admin
              .from('timetable_items')
              .select('plan_id, custom_title, day_of_week, period, custom_prof')
              .in('plan_id', planBatch)
              .range(itemOffset, itemOffset + ITEM_PAGE - 1);
            if (itemErr || !itemRows || itemRows.length === 0) break;
            for (const it of itemRows as Array<{
              plan_id: string;
              custom_title: string;
              day_of_week?: number | null;
              period?: number | null;
              custom_prof?: string | null;
            }>) {
              const userId = planOwner.get(String(it.plan_id)) ?? '';
              const courseName = String(it.custom_title ?? '').trim();
              if (userId && courseName) {
                uniTimetableItems.push({
                  userId,
                  courseName,
                  dayOfWeek: typeof it.day_of_week === 'number' ? it.day_of_week : null,
                  period: typeof it.period === 'number' ? it.period : null,
                  instructor: typeof it.custom_prof === 'string' ? it.custom_prof : null,
                });
              }
            }
            if (itemRows.length < ITEM_PAGE) break;
          }
        }
      }
      if (hasAcademicHighlight) {
        const USER_PAGE = 500;
        for (let offset = 0; offset < 20_000; offset += USER_PAGE) {
          const { data: uniUsers, error: userErr } = await admin
            .from('users')
            .select('id')
            .eq('university_id', feed.universityId)
            .range(offset, offset + USER_PAGE - 1);
          if (userErr || !uniUsers || uniUsers.length === 0) break;
          for (const u of uniUsers as Array<{ id: string }>) {
            if (u.id) uniEnrolledUserIds.push(String(u.id));
          }
          if (uniUsers.length < USER_PAGE) break;
        }
      }

      let enrichBudget = 2;
      for (const rawItem of matches) {
        let fullTitle = rawItem.title;
        let fullDetail = rawItem.detail ?? '';
        if (
          enrichBudget > 0 &&
          rawItem.link &&
          rawItem.link !== feed.url &&
          timeLeft() > 20_000 &&
          (/[…\.]{1,3}$/.test(fullTitle) || !fullDetail || fullDetail === fullTitle)
        ) {
          enrichBudget -= 1;
          const enriched = await fetchAndEnrichArticle(rawItem.link, fullTitle);
          if (enriched) {
            fullTitle = enriched.title || fullTitle;
            fullDetail = enriched.detail || fullDetail;
          }
        }
        const item = {
          ...rawItem,
          title: sanitizeDbText(fullTitle.slice(0, 220)).trim(),
          detail: sanitizeDbText(fullDetail || fullTitle),
          link: sanitizeDbText(rawItem.link),
        };

        const hints = extractNoticeScheduleHints(`${item.title} ${item.detail}`);
        const noticePeriod = hints.period ?? 0;

        // Remove stale truncated copies for the same source_url if full title is now resolved
        if (item.link && item.title && !/[…\.]{1,3}$/.test(item.title)) {
          await admin
            .from('university_cancel_notices')
            .delete()
            .eq('university_id', feed.universityId)
            .eq('source_url', item.link)
            .neq('course_title', item.title);
          await admin
            .from('university_notices')
            .delete()
            .eq('university_id', feed.universityId)
            .eq('source_url', item.link)
            .neq('title', item.title);
        }

        const { data: upsertedRow, error: cancelErr } = await admin
          .from('university_cancel_notices')
          .upsert(
            {
              university_id: feed.universityId,
              course_title: item.title,
              notice_type: item.noticeType,
              target_date: today,
              period: noticePeriod,
              detail: item.detail,
              source_url: item.link,
            },
            { onConflict: 'university_id,course_title,target_date,period' }
          )
          .select('id')
          .maybeSingle();

        if (cancelErr) {
          errorsCount += 1;
          reportDbError('cancel_upsert', feed.universityId, cancelErr, item.noticeType);
        } else {
          upsertedCancelNotices += 1;
          if (item.noticeType !== 'academic' && upsertedRow?.id && uniTimetableItems.length > 0) {
            const notifiedUsers = new Set<string>();
            const actionLabel =
              item.noticeType === 'cancelled' ? '休講' : item.noticeType === 'makeup' ? '補講' : '教室変更';
            const stableSourceRef = buildCancelNoticeSourceRef({
              universityId: feed.universityId,
              targetDate: today,
              link: item.link,
              feedUrl: feed.url,
              fallbackUrl: feed.fallbackUrl,
              title: item.title,
              fallbackId: String(upsertedRow.id),
            });
            const notifRows: Array<{
              user_id: string;
              kind: string;
              title: string;
              body: string;
              target_tab: number;
              source_ref: string;
              extra_data: Record<string, string>;
            }> = [];

            for (const row of uniTimetableItems) {
              if (notifiedUsers.has(row.userId)) continue;
              if (doesCancelNoticeMatchCourse(item.title, item.detail, row)) {
                notifiedUsers.add(row.userId);
                const iconPrefix = item.noticeType === 'room_change' ? '🏫' : '🎓';
                const cleanBody = truncatePushCopy(
                  item.detail && item.detail !== item.title ? item.detail : item.title,
                  84
                );
                notifRows.push({
                  user_id: row.userId,
                  kind: 'cancel',
                  title: `${iconPrefix} ${actionLabel} · ${row.courseName}`,
                  body: cleanBody,
                  target_tab: 1,
                  source_ref: stableSourceRef,
                  extra_data: {
                    noticeKind: 'cancel',
                    courseName: row.courseName.slice(0, 80),
                  },
                });
              }
            }
            if (notifRows.length > 0) {
              // Persist into in_app_notifications and dispatch FCM via send-push-notification
              const dispatchResult = await insertFreshInAppNotificationsAndDispatchPush({
                admin,
                supabaseUrl,
                serviceRoleKey,
                internalCronSecret,
                rows: notifRows,
                pushKind: 'cancel_notice',
              });
              fannedOutNotifications += dispatchResult.insertedCount;
              pushNotificationsAttempted += dispatchResult.pushAttempted;
              pushNotificationsSent += dispatchResult.pushSent;
            }
          }
        }

        if (item.isOfficialHighlight && !existingHomeTitles.has(item.title)) {
          const isImportant = isAcademicNoticePushWorthy(item.title, item.detail);
          const { error: homeErr } = await admin.from('university_notices').insert({
            university_id: feed.universityId,
            category: 'university',
            is_important: isImportant,
            title: item.title,
            body: item.detail || `公式サイトから自動取得した学事・大学ニュースです。詳細は出典リンクよりご確認ください。`,
            source_url: item.link,
          });
          if (homeErr) {
            reportDbError('home_insert', feed.universityId, homeErr, item.noticeType);
          } else {
            existingHomeTitles.add(item.title);
            insertedHomeNotices += 1;
            if (isImportant && uniEnrolledUserIds.length > 0) {
              const cleanRefKey = item.title.normalize('NFKC').replace(/\s+/g, '').slice(0, 48);
              const cleanUniId = feed.universityId.trim().toLowerCase();
              const academicCopy = formatAcademicPushCopy(item.title, item.detail);
              const academicRows = uniEnrolledUserIds.map((uid) => ({
                user_id: uid,
                kind: 'system',
                title: academicCopy.title,
                body: academicCopy.body,
                target_tab: 0,
                source_ref: `academic_${today}_${cleanUniId}_${cleanRefKey}`,
                extra_data: {
                  noticeKind: 'university',
                },
              }));
              const dispatchResult = await insertFreshInAppNotificationsAndDispatchPush({
                admin,
                supabaseUrl,
                serviceRoleKey,
                internalCronSecret,
                rows: academicRows,
                pushKind: 'academic_notice',
              });
              fannedOutNotifications += dispatchResult.insertedCount;
              pushNotificationsAttempted += dispatchResult.pushAttempted;
              pushNotificationsSent += dispatchResult.pushSent;
            }
          }
        }
      }

      await pruneExcessUniversitySchoolNotices(admin, feed.universityId, MAX_SCHOOL_NOTICES_PER_UNI);
    };

    // Process feeds with bounded parallelism (previously fully sequential: ~55 feeds x many DB round trips
    // pushed the run to the ~150s platform limit => intermittent 504 => workflow failure).
    {
      const queue = [...results];
      const workers = Array.from({ length: PROCESS_CONCURRENCY }, async () => {
        while (queue.length > 0) {
          const next = queue.shift();
          if (!next) break;
          try {
            await processResult(next);
          } catch {
            errorsCount += 1;
          }
        }
      });
      await Promise.all(workers);
    }

    return jsonResponse(
      {
        ok: true,
        date: today,
        batch: batchNo === 1 || batchNo === 2 ? batchNo : 'all',
        elapsedMs: Date.now() - startedAt,
        feedsSkippedByDeadline,
        feedFetchFailures,
        feedsChecked: feeds.length,
        upsertedCancelNotices,
        insertedHomeNotices,
        fannedOutNotifications,
        pushNotificationsAttempted,
        pushNotificationsSent,
        errorsCount,
        homeInsertErrors,
        errorSamples,
      },
      200
    );
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, 500);
  }
});
