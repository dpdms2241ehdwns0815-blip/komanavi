'use client';

/**
 * Phase A2: Dedicated Web Worker 0ms Offline Course Search Client
 *
 * - Runs the inverted bigram + Japanese-normalized search index off the main thread
 * - Uses an inline Blob Worker so Next.js `output: 'export'` and Capacitor WebViews work seamlessly
 * - Falls back automatically to `courseSearchEngine.ts` if Web Workers are unavailable
 * - Uses monotonic request IDs to discard stale keystroke results cleanly
 */

import {
  buildCourseSearchIndex,
  queryCourseSearchIndex,
  type CompiledCourseIndex,
  type CourseSearchQuery,
  type CourseSearchResponse,
  type SearchableCourseRecord,
} from '@/lib/catalog/courseSearchEngine';

export interface WorkerSearchResult extends CourseSearchResponse {
  engine: 'worker' | 'main-thread';
}

const SEARCH_WORKER_SCRIPT = `
let activeIndex = null;

function normalizeJapaneseSearchText(input) {
  if (!input) return '';
  const nfkc = String(input).normalize('NFKC').toLowerCase();
  let folded = '';
  for (let i = 0; i < nfkc.length; i++) {
    const code = nfkc.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      folded += String.fromCharCode(code - 0x60);
    } else {
      folded += nfkc[i];
    }
  }
  return folded.replace(/\\s+/g, ' ').trim();
}

function extractIndexKeys(normText) {
  const keys = new Set();
  if (!normText) return [];
  const compact = normText.replace(/\\s+/g, '');
  const maxLen = Math.min(compact.length, 96);
  for (let i = 0; i < maxLen - 1; i++) {
    keys.add(compact.slice(i, i + 2));
  }
  const parts = normText.split(' ');
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].length >= 2) keys.add(parts[i].slice(0, 12));
  }
  return Array.from(keys);
}

function buildIndex(uniId, records, versionKey) {
  const entries = new Array(records.length);
  const inverted = new Map();
  for (let idx = 0; idx < records.length; idx++) {
    const rec = records[idx];
    const normCode = normalizeJapaneseSearchText(rec.courseCode);
    const normTitle = normalizeJapaneseSearchText(rec.title);
    const normProf = normalizeJapaneseSearchText(rec.professor);
    const normRoom = normalizeJapaneseSearchText(rec.room);
    const normCampus = normalizeJapaneseSearchText(rec.campus);
    const tags = Array.isArray(rec.tags) ? rec.tags : [];
    const normTags = tags.map((t) => normalizeJapaneseSearchText(t));
    const normExam = normalizeJapaneseSearchText(rec.examInfo);
    const normEval = normalizeJapaneseSearchText(rec.evalBreakdown);
    const normAll = normTitle + ' ' + normProf + ' ' + normCode + ' ' + normRoom + ' ' + normCampus + ' ' + normTags.join(' ') + ' ' + normExam;

    entries[idx] = {
      record: rec,
      normCode,
      normTitle,
      normProf,
      normRoom,
      normTags,
      normAll,
      isRakutan: rec.easinessRating >= 4.0 || tags.some((t) => t.includes('楽単')),
      isNoExam: tags.some((t) => t.includes('テストなし')) || normExam.includes('てすとなし') || (normEval.includes('れぽーと100') && !normExam.includes('筆記')),
      isOnline: tags.some((t) => t.includes('オンライン') || t.includes('オンデマンド')) || normRoom.includes('おんらいん') || normRoom.includes('おんでまんど'),
    };

    const keys = extractIndexKeys(normTitle + ' ' + normProf + ' ' + normCode + ' ' + normCampus + ' ' + normRoom + ' ' + normTags.join(' '));
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      let bucket = inverted.get(key);
      if (!bucket) {
        bucket = [];
        inverted.set(key, bucket);
      }
      bucket.push(idx);
    }
  }
  activeIndex = { uniId, versionKey, count: records.length, entries, inverted };
}

function intersectSorted(a, b) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(a[i]);
      i++;
      j++;
    } else if (a[i] < b[j]) {
      i++;
    } else {
      j++;
    }
  }
  return out;
}

function runQuery(params) {
  const t0 = performance.now();
  if (!activeIndex) {
    return { hits: [], totalMatched: 0, tookMs: 0 };
  }
  const normQuery = normalizeJapaneseSearchText(params.query || '');
  const terms = normQuery ? normQuery.split(' ').filter(Boolean) : [];
  const tagFilter = params.tagFilter && params.tagFilter !== 'すべて' ? params.tagFilter : '';
  const normTagFilter = tagFilter ? normalizeJapaneseSearchText(tagFilter) : '';
  const v10Filter = params.v10Filter || 'none';
  const sortBy = v10Filter === 'rakutan' ? 'rakutan' : (params.sortBy || 'overall');
  const limit = Math.max(1, Math.min(500, params.limit || 200));

  let candidates = null;
  for (let t = 0; t < terms.length; t++) {
    const term = terms[t];
    if (term.length >= 2) {
      const posting = activeIndex.inverted.get(term.slice(0, 2));
      if (!posting || posting.length === 0) {
        return { hits: [], totalMatched: 0, tookMs: Number((performance.now() - t0).toFixed(2)) };
      }
      candidates = candidates === null ? posting : intersectSorted(candidates, posting);
      if (candidates.length === 0) {
        return { hits: [], totalMatched: 0, tookMs: Number((performance.now() - t0).toFixed(2)) };
      }
    }
  }

  const matched = [];
  const poolLen = candidates ? candidates.length : activeIndex.entries.length;
  for (let i = 0; i < poolLen; i++) {
    const entry = candidates ? activeIndex.entries[candidates[i]] : activeIndex.entries[i];
    const rec = entry.record;
    if (params.day !== undefined && rec.day !== params.day) continue;
    if (params.period !== undefined && rec.period !== params.period) continue;
    if (normTagFilter) {
      const okTag =
        rec.tags.includes(tagFilter) ||
        entry.normTags.indexOf(normTagFilter) >= 0 ||
        (tagFilter === '#持込可' &&
          (rec.tags.some((t) => t.indexOf('持込可') >= 0) ||
            (rec.examInfo || '').indexOf('持込可') >= 0 ||
            (rec.examInfo || '').indexOf('持ち込み可') >= 0));
      if (!okTag) continue;
    }
    if (v10Filter === 'rakutan' && !entry.isRakutan) continue;
    if (v10Filter === 'no_exam' && !entry.isNoExam) continue;
    if (v10Filter === 'online' && !entry.isOnline) continue;

    let score = 0;
    if (terms.length > 0) {
      let ok = true;
      for (let t = 0; t < terms.length; t++) {
        const term = terms[t];
        if (entry.normCode === term) score += 120;
        else if (entry.normTitle.startsWith(term)) score += 75;
        else if (entry.normTitle.includes(term)) score += 45;
        else if (entry.normProf.includes(term)) score += 38;
        else if (entry.normAll.includes(term)) score += 16;
        else { ok = false; break; }
      }
      if (!ok) continue;
    }
    matched.push({ entry, score });
  }

  matched.sort((a, b) => {
    if (terms.length > 0 && b.score !== a.score) return b.score - a.score;
    if (sortBy === 'rakutan') return b.entry.record.easinessRating - a.entry.record.easinessRating;
    if (sortBy === 'fulfillment') return b.entry.record.fulfillmentRating - a.entry.record.fulfillmentRating;
    if (sortBy === 'reviews') return b.entry.record.reviewCount - a.entry.record.reviewCount;
    return b.entry.record.overallRating - a.entry.record.overallRating;
  });

  const hits = matched.slice(0, limit).map((m) => ({
    courseCode: m.entry.record.courseCode,
    score: m.score,
  }));
  return {
    hits,
    totalMatched: matched.length,
    tookMs: Number((performance.now() - t0).toFixed(2)),
  };
}

self.onmessage = (event) => {
  const msg = event.data || {};
  if (msg.type === 'INIT') {
    if (!activeIndex || activeIndex.uniId !== msg.uniId || activeIndex.versionKey !== msg.versionKey) {
      buildIndex(msg.uniId, msg.records || [], msg.versionKey || '');
    }
    self.postMessage({ type: 'INIT_OK', id: msg.id, count: activeIndex ? activeIndex.count : 0 });
    return;
  }
  if (msg.type === 'QUERY') {
    const res = runQuery(msg.params || {});
    self.postMessage({ type: 'QUERY_OK', id: msg.id, result: res });
  }
};
`;

let searchWorker: Worker | null = null;
let workerDisabled = false;
let lastWorkerSignature = '';
let fallbackIndex: CompiledCourseIndex | null = null;
let seqId = 1;
const inflightResolvers = new Map<number, (payload: unknown) => void>();

function ensureWorker(): Worker | null {
  if (workerDisabled) return null;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    workerDisabled = true;
    return null;
  }
  if (searchWorker) return searchWorker;
  try {
    const blob = new Blob([SEARCH_WORKER_SCRIPT], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = (ev: MessageEvent<{ id?: number; result?: unknown; count?: number }>) => {
      const id = ev.data?.id;
      if (typeof id === 'number') {
        const resolver = inflightResolvers.get(id);
        if (resolver) {
          inflightResolvers.delete(id);
          resolver(ev.data);
        }
      }
    };
    worker.onerror = () => {
      workerDisabled = true;
      searchWorker = null;
      inflightResolvers.clear();
    };
    searchWorker = worker;
    return worker;
  } catch {
    workerDisabled = true;
    return null;
  }
}

export async function syncCourseSearchWorkerIndex(
  uniId: string,
  records: SearchableCourseRecord[],
  versionKey: string
): Promise<{ engine: 'worker' | 'main-thread'; count: number }> {
  const sig = `${uniId}::${versionKey}`;
  const worker = ensureWorker();

  if (!worker) {
    if (!fallbackIndex || `${fallbackIndex.uniId}::${fallbackIndex.versionKey}` !== sig) {
      fallbackIndex = buildCourseSearchIndex(uniId, records, versionKey);
    }
    return { engine: 'main-thread', count: fallbackIndex.count };
  }

  if (lastWorkerSignature === sig) {
    return { engine: 'worker', count: records.length };
  }

  const id = seqId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      inflightResolvers.delete(id);
      fallbackIndex = buildCourseSearchIndex(uniId, records, versionKey);
      resolve({ engine: 'main-thread', count: fallbackIndex.count });
    }, 3000);

    inflightResolvers.set(id, () => {
      clearTimeout(timer);
      lastWorkerSignature = sig;
      resolve({ engine: 'worker', count: records.length });
    });

    worker.postMessage({ type: 'INIT', id, uniId, versionKey, records });
  });
}

export async function queryCourseSearchWorker(
  uniId: string,
  records: SearchableCourseRecord[],
  versionKey: string,
  params: CourseSearchQuery
): Promise<WorkerSearchResult> {
  const worker = ensureWorker();
  if (!worker) {
    const sig = `${uniId}::${versionKey}`;
    if (!fallbackIndex || `${fallbackIndex.uniId}::${fallbackIndex.versionKey}` !== sig) {
      fallbackIndex = buildCourseSearchIndex(uniId, records, versionKey);
    }
    return {
      ...queryCourseSearchIndex(fallbackIndex, params),
      engine: 'main-thread',
    };
  }

  if (lastWorkerSignature !== `${uniId}::${versionKey}`) {
    await syncCourseSearchWorkerIndex(uniId, records, versionKey);
  }

  const id = seqId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      inflightResolvers.delete(id);
      if (!fallbackIndex || fallbackIndex.uniId !== uniId || fallbackIndex.versionKey !== versionKey) {
        fallbackIndex = buildCourseSearchIndex(uniId, records, versionKey);
      }
      resolve({
        ...queryCourseSearchIndex(fallbackIndex, params),
        engine: 'main-thread',
      });
    }, 800);

    inflightResolvers.set(id, (msg) => {
      clearTimeout(timer);
      const data = msg as { result?: CourseSearchResponse };
      if (data.result) {
        resolve({ ...data.result, engine: 'worker' });
      } else {
        resolve({ hits: [], totalMatched: 0, tookMs: 0, engine: 'worker' });
      }
    });

    worker.postMessage({ type: 'QUERY', id, params });
  });
}
