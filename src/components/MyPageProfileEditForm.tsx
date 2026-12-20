'use client';

import { useEffect, useState } from 'react';
import { getGradeLabelsForUni } from '@/data/constants';
import { ADMISSION_YEAR_OPTIONS, UNIVERSITIES, deriveGradeFromAdmissionYear } from '@/data/universities';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import type { UniversityName } from '@/types/komanavi';

interface MyPageProfileEditFormProps {
  uni: UniversityName;
  nickname: string;
  faculty: string;
  year: string;
  isGuest?: boolean;
  guestAdmissionYear?: number;
  onSaveNickname: (nick: string) => void | Promise<void>;
  onChangeFaculty?: (faculty: string) => void;
  onChangeYear?: (year: string) => void;
  onChangeGuestProfileMeta?: (uni: UniversityName, admissionYear: number, yearLabel: string) => void;
}

export function MyPageProfileEditForm(props: MyPageProfileEditFormProps) {
  const [nickDraft, setNickDraft] = useState(props.nickname);
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [nicknameSaveResult, setNicknameSaveResult] = useState('');

  useEffect(() => setNickDraft(props.nickname), [props.nickname]);

  const facultyOptions = Array.from(
    new Set([props.faculty, ...getFacultiesForUniversity(props.uni)].filter(Boolean))
  );
  const baseYearOptions = getGradeLabelsForUni(props.uni, props.faculty);
  const yearOptions =
    props.year && !baseYearOptions.includes(props.year)
      ? [...baseYearOptions, props.year]
      : baseYearOptions;

  return (
    <div className="space-y-2.5">
      <form onSubmit={async (event) => {
        event.preventDefault();
        const cleanName = nickDraft.trim();
        if (!cleanName || nicknameSaving) return;
        setNicknameSaving(true);
        setNicknameSaveResult('');
        try {
          await props.onSaveNickname(cleanName);
          setNickDraft(cleanName);
          setNicknameSaveResult('ニックネームを保存しました');
        } catch (error) {
          setNicknameSaveResult(error instanceof Error ? error.message : '保存できませんでした。もう一度お試しください');
        } finally {
          setNicknameSaving(false);
        }
      }} className="w-full min-w-0 max-w-full space-y-1.5">
        <label htmlFor="my-page-nickname" className="block text-[11px] font-semibold text-[var(--kn-text-secondary)]">ニックネーム</label>
        <div className="flex w-full min-w-0 max-w-full items-center gap-2">
          <input id="my-page-nickname" type="text" maxLength={12} autoComplete="nickname" enterKeyHint="done"
            value={nickDraft} disabled={nicknameSaving}
            onChange={(event) => { setNickDraft(event.target.value); setNicknameSaveResult(''); }}
            className="min-h-[44px] flex-1 w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-2xl px-3.5 py-2 text-[13px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]" />
          <button type="submit" disabled={!nickDraft.trim() || nicknameSaving} aria-busy={nicknameSaving}
            className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-semibold shrink-0 disabled:opacity-40 smooth-tap">
            {nicknameSaving ? '保存中' : '保存'}
          </button>
        </div>
        {nicknameSaveResult && <p role="status" className="text-[11px] text-[var(--kn-text-secondary)] [overflow-wrap:anywhere]">{nicknameSaveResult}</p>}
      </form>

      <div className="grid w-full min-w-0 max-w-full grid-cols-2 gap-2">
        <div className="min-w-0 max-w-full">
          <label className="block text-[11px] font-semibold text-[var(--kn-text-secondary)] mb-1">学部</label>
          <select
            value={props.faculty}
            onChange={(e) => props.onChangeFaculty?.(e.target.value)}
            className="min-h-[44px] w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
          >
            <option value="">選択</option>
            {facultyOptions.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 max-w-full">
          <label className="block text-[11px] font-semibold text-[var(--kn-text-secondary)] mb-1">学年</label>
          <select
            value={props.year}
            onChange={(e) => {
              if (!e.target.value.trim()) return;
              props.onChangeYear?.(e.target.value);
            }}
            className="min-h-[44px] w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
          >
            <option value="" disabled={Boolean(props.year)}>選択</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {props.isGuest && props.onChangeGuestProfileMeta && (
        <div className="pt-2 border-t border-[var(--kn-border-subtle)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--kn-text-primary)]">
              所属大学・入学年度
            </span>
          </div>
          <div className="grid w-full min-w-0 max-w-full grid-cols-2 gap-2">
            <select
              aria-label="所属大学"
              value={props.uni}
              onChange={(e) => {
                const nextUni = e.target.value as UniversityName;
                const yrNum = props.guestAdmissionYear ?? 2026;
                props.onChangeGuestProfileMeta?.(
                  nextUni,
                  yrNum,
                  deriveGradeFromAdmissionYear(yrNum, nextUni, undefined, props.faculty)
                );
              }}
              className="min-h-[44px] w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            >
              {UNIVERSITIES.map((u) => (
                <option key={u.id} value={u.name}>
                  {u.name}
                </option>
              ))}
            </select>
            <select
              aria-label="入学年度"
              value={String(props.guestAdmissionYear ?? 2026)}
              onChange={(e) => {
                const yrNum = Number(e.target.value) || 2026;
                props.onChangeGuestProfileMeta?.(
                  props.uni,
                  yrNum,
                  deriveGradeFromAdmissionYear(yrNum, props.uni, undefined, props.faculty)
                );
              }}
              className="min-h-[44px] w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            >
              {ADMISSION_YEAR_OPTIONS.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}年度入学
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  );
}
