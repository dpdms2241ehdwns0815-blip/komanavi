'use client';

import React, { useState } from 'react';
import { COURSE_CATEGORIES, DAYS, TT_COLORS, pickDistinctDayColor } from '@/data/constants';
import {
  extractTextFromPdfFile,
  extractTimetableFromDataUrl,
  extractTimetableFromImage,
  parseTimetableFromText,
  renderPdfFirstPageToDataUrl,
  toTimetableCoursePayload,
  type ParsedCourseDraft,
} from '@/lib/timetableParser';
import { ModalPortal } from '@/components/ModalPortal';
import { TimetableOcrUploader } from '@/components/TimetableOcrUploader';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import type { ByokAiProvider, CourseCategory, PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

interface TimetableImportModalProps {
  uni?: UniversityName;
  activePlan: PlanCode;
  byokAiProvider?: ByokAiProvider;
  byokApiKey?: string;
  onClose: () => void;
  onApplyCourses: (courses: Omit<TimetableCourse, 'id'>[]) => void;
}

const SAMPLE_PORTAL_TEXT = `月1 基礎マクロ経済学 / 伊藤健二 / 101教室 / 2単位
火2 アカデミック・ライティング / M. Smith / 203教室 / 2単位
水3 情報リテラシー演習 / 佐々木美咲 / PC室A / 2単位
木2 日本法制史 / 高木誠 / 大講義室 / 2単位
金3 現代メディア社会論 / 渡辺直樹 / 305教室 / 2単位`;

export function TimetableImportModal({
  uni,
  activePlan,
  byokAiProvider = 'gemini',
  byokApiKey = '',
  onClose,
  onApplyCourses,
}: TimetableImportModalProps) {
  const swipe = useSwipeToClose({ onClose });
  const [tab, setTab] = useState<'file' | 'text'>('file');
  const [rawText, setRawText] = useState('');
  const [drafts, setDrafts] = useState<ParsedCourseDraft[]>([]);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatusNote(null);

    try {
      const byokOpt = byokApiKey.trim() ? { provider: byokAiProvider, apiKey: byokApiKey } : undefined;
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const text = await extractTextFromPdfFile(file).catch(() => '');
        const parsed = parseTimetableFromText(text);
        setRawText(text.slice(0, 1800));
        if (parsed.length > 0) {
          setDrafts(parsed);
          setStatusNote(`PDFから ${parsed.length}件の講義を抽出しました。`);
        } else {
          // Scanned or grid-table PDF -> render first page to image and parse with Vision AI
          const pageImg = await renderPdfFirstPageToDataUrl(file);
          const vis = await extractTimetableFromDataUrl(pageImg ?? '', file.name, byokOpt);
          if (vis.courses.length > 0) {
            setDrafts(vis.courses);
            setStatusNote(`PDF画像認識で ${vis.courses.length}件の講義を抽出しました。`);
          } else {
            setTab('text');
            setStatusNote(vis.error ?? 'PDFから講義を検出できませんでした。テキスト貼付をお試しください。');
          }
        }
      } else {
        const res = await extractTimetableFromImage(file, byokOpt);
        setDrafts(res.courses);
        setStatusNote(
          res.courses.length > 0
            ? `AI画像認識で ${res.courses.length}件の講義を抽出しました。`
            : res.error ?? '画像から講義を読み取れませんでした。'
        );
      }
    } catch {
      setStatusNote('ファイルの読み込みに失敗しました。テキスト貼付または手入力をお試しください。');
    } finally {
      setBusy(false);
    }
  };

  const handleParseText = () => {
    const parsed = parseTimetableFromText(rawText);
    setDrafts(parsed);
    setStatusNote(
      parsed.length > 0
        ? `${parsed.length}件の講義スロットを解析しました。`
        : '曜限を検出できませんでした。「月1 講義名 / 教室 / 2単位」の形式で入力してください。'
    );
  };

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
        <div ref={swipe.sheetRef} {...swipe.sheetHandlers} className="relative w-full max-w-[430px] max-h-[88dvh] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up will-change-transform">
          <div className="p-5 pb-3 border-b border-[#E4E4E7] shrink-0">
            <div {...swipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[15.5px] font-bold text-[#111111]">時間割を取り込む · Plan {activePlan}</h3>
                <p className="text-[11px] text-[#71717A] mt-0.5">写真・PDF・テキスト対応</p>
              </div>
              <button onClick={onClose} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                ✕
              </button>
            </div>

            <div className="mt-3 flex items-center gap-1 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7]">
              <button
                onClick={() => setTab('file')}
                className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold transition ${
                  tab === 'file' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                }`}
              >
                写真・PDFアップロード
              </button>
              <button
                onClick={() => setTab('text')}
                className={`flex-1 py-1.5 rounded-xl text-[11px] font-bold transition ${
                  tab === 'text' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                }`}
              >
                ポータル文字列を貼付
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3.5">
            {tab === 'file' ? (
              <div className="space-y-3">
              {uni && (
                <TimetableOcrUploader
                  uni={uni}
                  onApplyCourses={(courses) => {
                    onApplyCourses(courses);
                    onClose();
                  }}
                />
              )}
              <label className="block p-5 rounded-3xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] text-center cursor-pointer hover:border-[#111111] transition">
                <div className="text-[13px] font-bold text-[#111111]">
                  {busy ? 'ファイルを解析中...' : '時間割のスクリーンショット・PDFを選択'}
                </div>
                <div className="text-[11px] text-[#71717A] mt-1">
                  .pdf / .png / .jpg / .webp
                </div>
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleFileUpload}
                />
              </label>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#71717A]">履修登録画面のコピー文字を貼付</span>
                  <button
                    type="button"
                    onClick={() => setRawText(SAMPLE_PORTAL_TEXT)}
                    className="text-[10.5px] font-semibold text-[#111111] underline underline-offset-4"
                  >
                    入力例を試す
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="例:&#10;月2 民法総則Ⅰ / 以学館2号 / 2単位&#10;火3 Academic English / 敬学館204 / 2単位"
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl p-3 text-[12px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] resize-none"
                />
                <button
                  type="button"
                  onClick={handleParseText}
                  className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] hover:border-[#111111]"
                >
                  テキストを解析する
                </button>
              </div>
            )}

            {statusNote && (
              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] text-[#111111] leading-relaxed">
                {statusNote}
              </div>
            )}

            {drafts.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-[#111111]">抽出プレビュー · {drafts.length}科目</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDrafts((prev) => [
                        ...prev,
                        { day: 0, period: 1, name: '新規講義', room: '未定', prof: '担当教員', credits: 2, category: '専門選択', colorIdx: prev.length % 8 },
                      ])
                    }
                    className="text-[11px] font-semibold text-[#111111]"
                  >
                    + 行を追加
                  </button>
                </div>
                {drafts.map((d, idx) => (
                  <div key={idx} className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2">
                    <div className="flex items-center gap-1.5">
                      <select
                        value={d.day}
                        onChange={(e) =>
                          setDrafts((prev) => prev.map((x, i) => (i === idx ? { ...x, day: Number(e.target.value) } : x)))
                        }
                        className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2 py-1 text-[11px] font-bold"
                      >
                        {DAYS.map((dayLbl, di) => (
                          <option key={dayLbl} value={di}>
                            {dayLbl}曜
                          </option>
                        ))}
                      </select>
                      <select
                        value={d.period}
                        onChange={(e) =>
                          setDrafts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, period: Number(e.target.value) } : x))
                          )
                        }
                        className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2 py-1 text-[11px] font-num font-bold"
                      >
                        {[1, 2, 3, 4, 5].map((p) => (
                          <option key={p} value={p}>
                            {p}限
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={d.name}
                        onChange={(e) =>
                          setDrafts((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                        }
                        className="flex-1 min-w-0 bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-1 text-[11.5px] font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-[11px] text-[#EF4444] px-1.5"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={d.room}
                        onChange={(e) =>
                          setDrafts((prev) => prev.map((x, i) => (i === idx ? { ...x, room: e.target.value } : x)))
                        }
                        placeholder="教室"
                        className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-2 py-1 text-[10.5px]"
                      />
                      <select
                        value={d.category}
                        onChange={(e) =>
                          setDrafts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, category: e.target.value as CourseCategory } : x))
                          )
                        }
                        className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-2 py-1 text-[10.5px]"
                      >
                        {COURSE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center justify-end gap-1">
                        {TT_COLORS.slice(0, 4).map((sw) => (
                          <button
                            key={sw.id}
                            type="button"
                            onClick={() =>
                              setDrafts((prev) => prev.map((x, i) => (i === idx ? { ...x, colorIdx: sw.id } : x)))
                            }
                            className={`w-4 h-4 rounded-full border ${
                              d.colorIdx === sw.id ? 'border-[#111111] border-[2px]' : 'border-[#E4E4E7]'
                            }`}
                            style={{ background: sw.bg }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {drafts.length > 0 && (
            <div className="p-4 border-t border-[#E4E4E7] bg-[#FFFFFF] shrink-0">
              <button
                onClick={() => {
                  const usedByDay: Record<number, number[]> = {};
                  const assigned = drafts.map((d) => {
                    const extra = usedByDay[d.day] ?? [];
                    const colorIdx = pickDistinctDayColor([], d.day, extra);
                    usedByDay[d.day] = [...extra, colorIdx];
                    return toTimetableCoursePayload({ ...d, colorIdx });
                  });
                  onApplyCourses(assigned);
                  onClose();
                }}
                className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold"
              >
                Plan {activePlan} に {drafts.length}科目を自動登録する
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
