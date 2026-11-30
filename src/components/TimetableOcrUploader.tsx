'use client';

import React, { useState } from 'react';
import { DAYS } from '@/data/constants';
import { getUniversityMeta } from '@/data/universities';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { CourseCategory, TimetableCourse, UniversityName } from '@/types/komanavi';

export const OCR_CROWDSOURCED_UNI_IDS = [
  'keio',
  'tokai',
  'omu',
  'ynu',
  'chibatech',
  'teikyo',
  'konan',
  'meijigakuin',
] as const;

export function isOcrCrowdsourcedUniversity(uniName: UniversityName): boolean {
  const id = getUniversityMeta(uniName)?.id?.toLowerCase() ?? '';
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
  onToast?: (msg: string) => void;
}

function inferCategory(title: string): CourseCategory {
  if (/english|英語|中国語|韓国語|フランス語|ドイツ語|語学/i.test(title)) return '外国語';
  if (/演習|ゼミ|必修|憲法|民法|刑法|アルゴリズム/.test(title)) return '専門必修';
  if (/概論|入門|教養|社会|文化|データ/.test(title)) return '教養';
  return '専門選択';
}

async function compressScreenshotToJpeg(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(raw);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}

/**
 * Crowdsourced Timetable AI OCR Uploader for login-required 6 universities
 * (keio, ynu, chibatech, teikyo, konan, meijigakuin).
 */
export function TimetableOcrUploader({
  uni,
  academicYear = 2026,
  userKey,
  onApplyCourses,
  onToast,
}: TimetableOcrUploaderProps) {
  const uniMeta = getUniversityMeta(uni);
  const universityId = uniMeta?.id ?? 'keio';

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quotaRemaining, setQuotaRemaining] = useState<number | null>(null);
  const [extracted, setExtracted] = useState<OcrExtractedCourse[]>([]);

  if (!isOcrCrowdsourcedUniversity(uni)) {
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
      const imageDataUrl = await compressScreenshotToJpeg(file);
      const { data, error } = await supabase.functions.invoke('timetable-ocr-import', {
        body: {
          imageDataUrl,
          universityId,
          academicYear,
          userKey: userKey || undefined,
        },
      });

      if (error || !data?.ok) {
        setErrorMsg(data?.error ?? error?.message ?? '時間割の読み取りに失敗しました。');
        if (typeof data?.remaining === 'number') setQuotaRemaining(data.remaining);
        return;
      }

      const list: OcrExtractedCourse[] = Array.isArray(data.courses) ? data.courses : [];
      setExtracted(list);
      if (typeof data.quotaRemaining === 'number') {
        setQuotaRemaining(data.quotaRemaining);
      }
      if (list.length === 0) {
        setErrorMsg('画像から講義を検出できませんでした。明るいスクリーンショットでお試しください。');
      } else {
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
          <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] shrink-0">
            本日残 {quotaRemaining}/5
          </span>
        )}
      </div>

      <label className="block py-3 px-4 rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FFFFFF] hover:border-[#111111] text-center cursor-pointer transition smooth-tap">
        <span className="text-[11.5px] font-bold text-[#111111]">
          {busy ? 'AI OCRで読み取り中...' : '📷 時間割スクリーンショットをアップロード'}
        </span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={handleUpload}
          className="hidden"
        />
      </label>

      {errorMsg && (
        <div role="alert" className="px-3 py-2 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/35 text-[11px] font-bold text-[#EF4444]">
          {errorMsg}
        </div>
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
