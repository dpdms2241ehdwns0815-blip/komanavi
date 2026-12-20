'use client';

import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { AppIcon } from '@/components/AppIcon';
import { formatCoursePeriodLabel } from '@/lib/timetableSpan';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { DAYS, normalizeTimetableColorIdx } from '@/data/constants';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { formatFacultyBadgeLabel } from '@/lib/catalog/courseSearchEngine';
import { hapticLight } from '@/lib/haptics';
import { inferCourseMaxAbsences } from '@/lib/textNormalize';

type TimetablePeriodDetailOverlayProps = { values: Record<string, any> };

export function TimetablePeriodDetailOverlay({ values }: TimetablePeriodDetailOverlayProps) {
  const {
    addMode, addSlot, addSlotCandidates, addSlotFacultyScope, addSlotQuery, addSlotSheet,
    handlePickSyllabus,
    newColorIdx, newColorLocked, newCredits, newName, newProf, newRoom, newSpanPeriods,
    palette, props, setAddMode, setAddSlot, setAddSlotFacultyScope, setAddSlotQuery,
    setNewColorIdx, setNewColorLocked, setNewCredits, setNewName, setNewProf, setNewRoom,
    setNewSpanPeriods, setSummaryLang, studentFaculty, summaryLang,
  } = values;

  return (
    <>
{/* Empty Slot Add Course Modal (Syllabus Quick-Pick with JP/KR/EN AI Summary OR Manual) */}
{addSlot && (
  <ModalPortal>
    <div ref={addSlotSheet.overlayRef} className={getExpandableSheetOverlayClass(addSlotSheet.isFullscreen, 'z-40')}>
    <div onClick={addSlotSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
    <div
      ref={addSlotSheet.sheetRef}
      {...addSlotSheet.bodyHandlers}
      className={`${getExpandableSheetFrameClass(addSlotSheet.isFullscreen, addSlotSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
        addSlotSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
      }`}
    >
      <div
        ref={addSlotSheet.headerDragZoneRef}
        {...addSlotSheet.headerHandlers}
        className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
      >
        <SheetGrabberBar grabberProps={addSlotSheet.grabberProps} isFullscreen={addSlotSheet.isFullscreen} />
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="kn-title truncate">講義を追加 · Plan {props.activePlan}</h3>
            <p className="font-num kn-meta mt-0.5">
              {DAYS[addSlot.day]}曜 {formatCoursePeriodLabel({ period: addSlot.period, spanPeriods: addMode === 'manual' ? newSpanPeriods : 1 })}
            </p>
          </div>
          <button
            type="button"
            aria-label="閉じる"
            onClick={addSlotSheet.animateClose}
            className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div
        ref={addSlotSheet.scrollRef}
        className="flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto no-scrollbar p-4 safe-sheet-pb flex flex-col"
      >
      <div className="flex items-center justify-between gap-2 mb-3">
        <SegmentedTabs
          className="flex-1"
          value={addMode}
          onChange={setAddMode}
          options={[
            { value: 'syllabus', label: 'シラバス検索' },
            { value: 'manual', label: '手入力' },
          ]}
        />

        {addMode === 'syllabus' && (
          <div className="grid grid-cols-2 gap-0.5 bg-[var(--kn-surface-subtle)] p-1 rounded-[var(--kn-radius-sm)] shrink-0">
            {(['jp', 'en'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setSummaryLang(lang)}
                className={`min-h-[44px] min-w-[44px] px-2.5 py-1 kn-control font-num text-[11px] font-bold uppercase transition-colors ${
                  summaryLang === lang
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
        )}
      </div>

      {addMode === 'syllabus' ? (
        <div className="space-y-2.5">
          <div className="relative">
            <AppIcon name="search" className="w-4 h-4 text-[var(--kn-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={addSlotQuery}
              onChange={(e) => setAddSlotQuery(e.target.value)}
              placeholder="講義名・教授名・コードで検索..."
              className="kn-input w-full h-[44px] pl-10 pr-[48px] text-[13px]"
            />
            {addSlotQuery.trim() && (
              <button
                type="button"
                onClick={() => setAddSlotQuery('')}
                aria-label="クリア"
                className="absolute right-0 top-1/2 -translate-y-1/2 w-[44px] h-[44px] rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center"
              >
                <AppIcon name="close" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {studentFaculty ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAddSlotFacultyScope('my_faculty')}
                className={`min-h-[44px] min-w-[44px] px-3 py-1 kn-control text-[11px] font-bold transition-colors smooth-tap ${
                  addSlotFacultyScope === 'my_faculty'
                    ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {studentFaculty}・共通
              </button>
              <button
                type="button"
                onClick={() => setAddSlotFacultyScope('all')}
                className={`min-h-[44px] min-w-[44px] px-3 py-1 kn-control text-[11px] font-semibold transition-colors smooth-tap ${
                  addSlotFacultyScope === 'all'
                    ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                全学部
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="px-3 py-1 kn-control text-[11px] font-bold bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                全学部
              </span>
            </div>
          )}

          {addSlotCandidates.length === 0 ? (
            <EmptyStateCard
              emoji="🔍"
              title="一致する講義がありません"
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {addSlotFacultyScope === 'my_faculty' && studentFaculty && (
                    <button
                      type="button"
                      onClick={() => setAddSlotFacultyScope('all')}
                      className="min-h-[44px] min-w-[44px] kn-btn-primary px-4 py-2 text-[12px] font-bold smooth-tap"
                    >
                      全学部の講義から探す ›
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (addSlotQuery.trim()) setNewName(addSlotQuery.trim());
                      setAddMode('manual');
                    }}
                    className={`min-h-[44px] min-w-[44px] ${addSlotFacultyScope === 'my_faculty' && studentFaculty ? 'px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold' : 'kn-btn-primary px-4 py-2 text-[12px] font-bold'} smooth-tap`}
                  >
                    {addSlotQuery.trim()
                      ? `「${addSlotQuery.trim()}」を手入力で追加 ›`
                      : 'このコマを手入力で追加 ›'}
                  </button>
                </div>
              }
            />
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] text-[var(--kn-text-secondary)]">
                  未登録の科目もその場で追加できます
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (addSlotQuery.trim()) setNewName(addSlotQuery.trim());
                    setAddMode('manual');
                  }}
                  className="min-h-[44px] min-w-[44px] text-[12px] font-bold text-[var(--kn-text-primary)] underline shrink-0 smooth-tap"
                >
                  手入力で1秒登録 ›
                </button>
              </div>
            {addSlotCandidates.map((item: typeof addSlotCandidates[number]) => {
              const isExactSlot = item.day === addSlot.day && item.period === addSlot.period;
              const facultyBadge = formatFacultyBadgeLabel(item.facultyName, studentFaculty);
              const roomOnly = cleanRoomLabel(item.room);
              const evalText = item.evalBreakdown && item.evalBreakdown !== '公開シラバス準拠' ? item.evalBreakdown : '';
              const cleanMeta = [roomOnly, item.professor, evalText].filter(Boolean).join(' · ');
              return (
                <div
                  key={item.courseCode}
                  onClick={() => {
                    setAddSlot(null);
                    props.onOpenCourseSearch(item.title, item.courseCode);
                  }}
                  className="kn-card p-4 hover:bg-[var(--kn-bg)] cursor-pointer transition-colors space-y-2"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`${isExactSlot ? 'crayon-yellow-badge' : 'crayon-neutral-badge'} font-num px-2 py-0.5 kn-tag`}>
                          {facultyBadge ? `${facultyBadge} · ` : ''}{item.campus ? `${item.campus.replace(/キャンパス$/, '')} · ` : ''}{isExactSlot ? `${DAYS[item.day] ?? '月'}${item.period}` : `${DAYS[item.day] ?? '月'}${item.period}候補`}
                        </span>
                        {item.overallRating > 0 ? (
                          <>
                            <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                              ★ {item.overallRating.toFixed(1)}
                            </span>
                            <span className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                              楽単 {item.easinessRating.toFixed(1)}
                            </span>
                          </>
                        ) : (
                          <span className="font-num text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                            未評価 · レビュー 0件
                          </span>
                        )}
                      </div>
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)] mt-1.5 leading-snug">{item.title}</div>
                      {cleanMeta && (
                        <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                          {cleanMeta}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePickSyllabus(item);
                      }}
                      className="min-h-[44px] min-w-[44px] px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 transition-colors smooth-tap"
                    >
                      追加
                    </button>
                  </div>
                  <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55] line-clamp-2">{item.summary[summaryLang]}</p>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {item.tags.slice(0, 3).map((tg: string) => (
                        tg.startsWith('#') ? (
                          <span key={tg} className="text-[11px] font-medium text-brand truncate max-w-[180px]">
                            {tg}
                          </span>
                        ) : (
                          <span key={tg} className="px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                            {tg}
                          </span>
                        )
                      ))}
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">詳細 ›</span>
                  </div>
                </div>
              );
            })}
            </>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            void hapticLight();
            const { maxAbsences } = inferCourseMaxAbsences({
              examInfo: '期末試験・レポート',
              reviews: [],
            });
            props.onAddCourse({
              day: addSlot.day,
              period: addSlot.period,
              ...(newSpanPeriods > 1 ? { spanPeriods: newSpanPeriods } : {}),
              name: newName.trim(),
              room: newRoom.trim() || '未定',
              prof: newProf.trim() || '担当教員',
              credits: newCredits,
              colorIdx: newColorIdx,
              ...(newColorLocked ? { colorLocked: true } : {}),
              grade: 'A+',
              absences: 0,
              maxAbsences,
              examInfo: '期末試験・レポート',
              reviews: [],
            });
            setNewName('');
            setNewRoom('');
            setNewProf('');
            setNewSpanPeriods(1);
            setNewColorLocked(false);
            setAddSlot(null);
          }}
          className={`flex min-w-0 flex-col gap-4 ${addSlotSheet.isFullscreen ? 'flex-1 pt-1' : ''}`}
        >
          <input
            type="text"
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="講義名"
            className={`min-h-[44px] kn-input w-full px-3.5 font-bold ${
              addSlotSheet.isFullscreen ? 'py-3.5 text-[15px]' : 'py-3 text-[14px]'
            }`}
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              placeholder="教室"
              className={`min-h-[44px] min-w-[44px] kn-input px-3 font-semibold ${
                addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
              }`}
            />
            <input
              type="text"
              value={newProf}
              onChange={(e) => setNewProf(e.target.value)}
              placeholder="担当教員"
              className={`min-h-[44px] min-w-[44px] kn-input px-3 font-semibold ${
                addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
              }`}
            />
            <select
              value={newCredits}
              onChange={(e) => setNewCredits(Number(e.target.value))}
              className={`min-h-[44px] min-w-[44px] kn-input px-2.5 font-num font-semibold ${
                addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
              }`}
            >
              <option value={2}>2単位</option>
              <option value={1}>1単位</option>
              <option value={4}>4単位</option>
            </select>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">コマ数（連続）</span>
              <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                {DAYS[addSlot.day]}曜 {formatCoursePeriodLabel({ period: addSlot.period, spanPeriods: newSpanPeriods })}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([1, 2, 3] as const).map((spanOpt) => {
                const disabled = addSlot.period + spanOpt - 1 > 14;
                const rangeLabel =
                  spanOpt === 1
                    ? `${addSlot.period}限のみ`
                    : `${addSlot.period}〜${addSlot.period + spanOpt - 1}限`;
                return (
                  <button
                    key={spanOpt}
                    type="button"
                    disabled={disabled}
                    onClick={() => setNewSpanPeriods(spanOpt)}
                    className={`min-h-[44px] min-w-[44px] py-2 px-2 rounded-[var(--kn-radius-sm)] font-num text-[12px] font-bold border transition-colors smooth-tap disabled:opacity-40 ${
                      newSpanPeriods === spanOpt
                        ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] border-[var(--kn-brand)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] border-[var(--kn-border-subtle)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {spanOpt}コマ（{rangeLabel}）
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-2">ブロックカラー</div>
            <div className="grid grid-cols-4 gap-2">
              {palette.map((color: typeof palette[number], index: number) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    setNewColorIdx(index);
                    setNewColorLocked(true);
                  }}
                  className={`min-h-[44px] min-w-[44px] ${color} kn-control border transition ${
                    normalizeTimetableColorIdx(newColorIdx) === index
                      ? 'border-[var(--kn-border-focus)] border-[2px] scale-105'
                      : 'border-[var(--kn-border-subtle)]'
                  }`}
                  aria-label={`カラー ${index + 1}`}
                  aria-pressed={normalizeTimetableColorIdx(newColorIdx) === index}
                />
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={!newName.trim()}
            className="mt-auto shrink-0 w-full h-[44px] rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] disabled:opacity-45 text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors smooth-tap"
          >
            時間割に登録
          </button>
        </form>
      )}
      </div>
    </div>
  </div>
  </ModalPortal>
)}
    </>
  );
}
