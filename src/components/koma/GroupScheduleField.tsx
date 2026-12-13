'use client';

import { meetupDate } from '@/lib/meetupDate';
import { weekdays, modes, type Mode, parseDraft, groupSchedule } from '@/lib/groupSchedule';

export function GroupScheduleField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { mode, selection, start, end, legacy } = parseDraft(value);
  const today = meetupDate().iso;
  const update = (next: Mode, days = selection, from = start, to = end) =>
    onChange(next === 'free' ? '' : ['schedule', next, days, from, to].join('|'));
  const result = groupSchedule(value, today);
  return <fieldset className="kn-schedule">
    <legend className="sr-only">活動日時</legend>
    <div className="kn-form-row"><span>活動日時</span>
      <div className="kn-schedule-modes">
        {(Object.keys(modes) as Mode[]).map(key => <button key={key} type="button" aria-pressed={key === mode}
          onClick={() => { if (key !== mode || legacy) update(key, key === 'once' ? today : ''); }}>{modes[key]}</button>)}
      </div>
    </div>
    {legacy && <button type="button" className="pb-3" onClick={() => onChange('')}>{legacy}　×</button>}
    {mode === 'once' && <label className="kn-form-row">日付
      <input type="date" aria-label="活動日" min={today} value={selection} onChange={e => update(mode, e.target.value)} />
    </label>}
    {mode === 'weekly' && <div className="kn-weekdays">
      {weekdays.map(day => <button key={day} type="button" aria-label={day + '曜日'} aria-pressed={selection.includes(day)}
        onClick={() => update(mode, selection.includes(day) ? selection.replace(day, '') : selection + day)}>{day}</button>)}
    </div>}
    {mode !== 'free' && <>
      <div className="kn-form-row"><span>時間</span><div className="kn-times">
        <input type="time" aria-label="開始時刻" value={start} onChange={e => update(mode, selection, e.target.value)} />
        <span>〜</span>
        <input type="time" aria-label="終了時刻" value={end} onChange={e => update(mode, selection, start, e.target.value)} />
      </div></div>
      <p className="pb-3 text-right text-[13px] text-[var(--kn-text-secondary)]" aria-live="polite">{result.label || result.error}</p>
    </>}
  </fieldset>;
}
