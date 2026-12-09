'use client';

import React, { useState } from 'react';
import { DAYS } from '@/data/constants';
import { getSupportedUniversity } from '@/data/universities';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { AppIcon } from '@/components/AppIcon';
import { compressImageFileToDataUrl, type ParsedCourseDraft } from '@/lib/timetableParser';
import { buildGuestAiHeaders } from '@/lib/guestSession';
import type { CourseCategory, TimetableCourse, UniversityName } from '@/types/komanavi';

export const OCR_CROWDSOURCED_UNI_IDS = [
  'ynu',
  'chibatech',
  'teikyo',
  'konan',
  'meijigakuin',
] as const;

export function isOcrCrowdsourcedUniversity(uniName: UniversityName): boolean {
  const id = getSupportedUniversity(uniName)?.id ?? '';
  return (OCR_CROWDSOURCED_UNI_IDS as readonly string[]).includes(id);
}

export interface OcrExtractedCourse {
  university_id: string;
  academic_year: number;
  course_code: string;
  title: string;
  professor_name: string;
  day: number;
  period: number;
  room: string;
  semester: string;
  credits?: number;
}

interface TimetableOcrUploaderProps {
  uni: UniversityName;
  academicYear?: number;
  userKey?: string;
  onApplyCourses: (courses: Omit<TimetableCourse, 'id'>[]) => void;
  onExtractedDrafts?: (drafts: ParsedCourseDraft[]) => void;
  onToast?: (msg: string) => void;
}

function inferCategory(title: string): CourseCategory {
  if (/english|英語|中国語|韓国語|フランス語|ドイツ語|語学/i.test(title)) return '外国語';
  if (/演習|ゼミ|必修|憲法|民法|刑法|アルゴリズム/.test(title)) return '専門必修';
  if (/概論|入門|教養|社会|文化|データ/.test(title)) return '教養';
  return '専門選択';
}

/**
 * Crowdsourced timetable OCR for supported universities with the upload workflow.
 */
export function TimetableOcrUploader({
  uni,
  academicYear = 2026,
  userKey,
  onApplyCourses,
  onExtractedDrafts,
  onToast,
}: TimetableOcrUploaderProps) {
  const universityId = getSupportedUniversity(uni)?.id;

  const [busy, setBusy] = useState(false);
  const [dotFrameIdx, setDotFrameIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quotaRemaining, setQuotaRemaining] = useState<number | null>(null);
  const [extracted, setExtracted] = useState<OcrExtractedCourse[]>([]);

  React.useEffect(() => {
    if (!busy) {
      setDotFrameIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setDotFrameIdx((prev) => (prev + 1) % 4);
    }, 320);
    return () => window.clearInterval(timer);
  }, [busy]);

  const busyDots = ['.', '..', '...', '..'][dotFrameIdx] ?? '...';

  if (!universityId || !isOcrCrowdsourcedUniversity(uni)) {
    return null;
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setBusy(true);
    setErrorMsg(null);

    try {
      if (!isSupabaseConfigured || !supabase) {
        setErrorMsg('Supabase接続が未設定のためAI OCRを実行できません。');
        return;
      }
      const imageDataUrl = await compressImageFileToDataUrl(file, 1600);
      const guestHeaders = await buildGuestAiHeaders({ client: supabase, requireTurnstile: true });
      const { data, error } = await supabase.functions.invoke('timetable-ocr-import', {
        body: {
          imageDataUrl,
          universityId,
          academicYear,
          userKey: userKey || undefined,
        },
        ...(Object.keys(guestHeaders).length > 0 ? { headers: guestHeaders } : {}),
      });

      if (error || !data?.ok) {
        setErrorMsg(data?.error ?? error?.message ?? '時間割の読み取りに失敗しました。');
        if (typeof data?.remaining === 'number') setQuotaRemaining(data.remaining);
        return;
      }

      const list: OcrExtractedCourse[] = Array.isArray(data.courses) ? data.courses : [];
      if (typeof data.quotaRemaining === 'number') {
        setQuotaRemaining(data.quotaRemaining);
      }
      if (list.length === 0) {
        setErrorMsg('画像から講義を検出できませんでした。明るいスクリーンショットでお試しください。');
      } else if (onExtractedDrafts) {
        onExtractedDrafts(
          list
            .filter((c) => c.title && c.day >= 0 && c.day <= 5 && c.period >= 1 && c.period <= 6)
            .map((c, idx) => ({
              day: c.day,
              period: c.period,
              name: c.title,
              room: c.room || '未定',
              prof: c.professor_name || '担当教員',
              credits: c.credits ?? 2,
              category: inferCategory(c.title),
              colorIdx: idx % 8,
              courseCode: c.course_code || undefined,
            }))
        );
        onToast?.(`${list.length}件の講義をAI OCRで抽出し、シラバス照合を実行しました`);
      } else {
        setExtracted(list);
        onToast?.(`${list.length}件の講義をAI OCRで抽出しました`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '通信エラーが発生しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyToTimetable = () => {
    if (extracted.length === 0) return;
    const payload: Omit<TimetableCourse, 'id'>[] = extracted
      .filter((c) => c.day >= 0 && c.day <= 4 && c.period >= 1 && c.period <= 5)
      .map((c, idx) => ({
        day: c.day,
        period: c.period,
        name: c.title,
        room: c.room || '未定',
        prof: c.professor_name || '担当教員',
        credits: c.credits ?? 2,
        colorIdx: idx % 8,
        grade: 'A+',
        category: inferCategory(c.title),
        absences: 0,
        examInfo: `${c.semester || '春学期'} · OCR登録`,
        reviews: [],
      }));
    onApplyCourses(payload);
    setExtracted([]);
    onToast?.(`${payload.length}件の講義を時間割に反映しました`);
  };

  return (
    <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] font-bold text-[#111111]">
            {uni} 時間割AI OCR登録
          </div>
          <div className="text-[10px] text-[#71717A]">
            ポータルのスクリーンショットから講義を一括登録
          </div>
        </div>
        {quotaRemaining !== null && (
          <span className="crayon-yellow-badge font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full shrink-0">
            本日残 {quotaRemaining}/10
          </span>
        )}
      </div>

      <label className={`block py-3 px-4 rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FFFFFF] hover:border-[#111111] text-center cursor-pointer transition smooth-tap ${busy ? 'pointer-events-none opacity-85' : ''}`}>
        <span className="text-[11.5px] font-bold text-[#111111] inline-flex items-center justify-center gap-1.5">
          <AppIcon name="camera" className="w-4 h-4" />
          <span>
            {busy ? (
              <>
                <span>AI OCRで読み取り中</span>
                <span aria-hidden="true" className="inline-block w-[1.2em] text-left font-mono">{busyDots}</span>
              </>
            ) : (
              '時間割スクリーンショットをアップロード'
            )}
          </span>
        </span>
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={handleUpload}
          className="hidden"
        />
      </label>

      {errorMsg && (
        <p role="alert" className="px-1 text-[11.5px] font-semibold text-[#EF4444]">
          {errorMsg}
        </p>
      )}

      {extracted.length > 0 && (
        <div className="space-y-2 anim-fade">
          <div className="text-[10.5px] font-bold text-[#111111]">
            抽出結果（{extracted.length}件）
          </div>
          <div className="max-h-[190px] overflow-y-auto no-scrollbar space-y-1.5">
            {extracted.map((c, idx) => (
              <div
                key={`${c.course_code}-${idx}`}
                className="px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[#111111] truncate">
                    {DAYS[c.day] ?? '土'}{c.period}限 · {c.title}
                  </div>
                  <div className="text-[10px] text-[#71717A] truncate">
                    {c.professor_name} · {c.room} · {c.course_code}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setExtracted((prev) => prev.filter((_, i) => i !== idx))}
                  className="w-6 h-6 rounded-full bg-[#F4F4F5] text-[#71717A] text-[10px] shrink-0"
                  aria-label="削除"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={handleApplyToTimetable}
            className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
          >
            {extracted.length}件を時間割に反映する
          </button>
        </div>
      )}
    </div>
  );
}
