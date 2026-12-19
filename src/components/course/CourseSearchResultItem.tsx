import { DAYS } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { formatFacultyBadgeLabel } from '@/lib/catalog/courseSearchEngine';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';

interface CourseSearchResultItemProps {
  course: CourseCatalogItem;
  studentFaculty: string;
  universityName: string;
  isFirst: boolean;
  isSelected: boolean;
  onSelect: (courseCode: string) => void;
  onSelectProfessor: (professorName: string) => void;
}

function stripLeadingUniversityName(text: string, universityName: string): string {
  const trimmed = text.trim();
  const uniTrimmed = universityName.trim();
  if (!trimmed || !uniTrimmed) return trimmed;
  if (!trimmed.startsWith(uniTrimmed)) return trimmed;
  return trimmed.slice(uniTrimmed.length).replace(/^[\s・·:：]+/, '').trimStart();
}

function formatCourseCardDisplayTag(rawTag: string): string | null {
  const trimmed = rawTag.trim();
  if (!trimmed) return null;
  if (/^lang:/i.test(trimmed)) {
    const lang = trimmed.slice(5).trim();
    if (!lang || lang === '日本語') return null;
    return lang;
  }
  return trimmed;
}

export function CourseSearchResultItem({
  course,
  studentFaculty,
  universityName,
  isFirst,
  isSelected,
  onSelect,
  onSelectProfessor,
}: CourseSearchResultItemProps) {
  const facultyBadge = formatFacultyBadgeLabel(course.facultyName, studentFaculty);

  return (
    <div
      data-tutorial-target={isFirst ? 'tutorial-course-card' : undefined}
      aria-current={isSelected ? 'true' : undefined}
      onClick={() => onSelect(course.courseCode)}
      className="kn-section-card p-4 cursor-pointer hover:bg-[#F9FAFB] transition-colors smooth-tap space-y-2 komanavi-list-item"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="crayon-blue-badge font-num px-2 py-0.5 kn-tag">
              {[
                facultyBadge,
                (course.campusName || course.campus)
                  ? (course.campusName || course.campus || '').replace(/キャンパス$/, '')
                  : '',
                DAYS[course.day] && course.period > 0 ? `${DAYS[course.day]}${course.period}` : '時限未定',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="font-num text-[11px] text-[var(--kn-text-muted)]">{course.courseCode}</span>
          </div>
          <div className="kn-title mt-1.5">{course.title}</div>
          <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5">
            担当:{' '}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectProfessor(course.professor);
              }}
              className="font-semibold text-[var(--kn-text-primary)] underline underline-offset-2 hover:opacity-75"
            >
              {course.professor}
            </button>{' '}
            {cleanRoomLabel(course.room) ? `· ${cleanRoomLabel(course.room)} ` : ''}· {course.credits}単位
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">
            {course.overallRating > 0 ? `★ ${course.overallRating.toFixed(1)}` : '未評価'}
          </div>
          <div className="font-num text-[11px] text-[var(--kn-text-secondary)]">
            {course.easinessRating > 0 ? `楽単 ${course.easinessRating.toFixed(1)}` : `レビュー ${course.userReviews.length}件`}
          </div>
        </div>
      </div>
      {(() => {
        const summaryText = stripLeadingUniversityName(course.summary.jp, course.universityName || universityName)
          || course.evalBreakdown?.trim()
          || '';
        if (!summaryText) return null;
        return (
          <p className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-2 leading-[1.55]">
            {summaryText}
          </p>
        );
      })()}
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap gap-1.5">
          {Array.from(
            new Set(
              course.tags
                .map((raw) => formatCourseCardDisplayTag(raw))
                .filter((t): t is string => Boolean(t))
            )
          )
            .slice(0, 3)
            .map((t) => (
              t.startsWith('#') ? (
                <span key={t} className="text-[11px] font-semibold text-brand">
                  {t}
                </span>
              ) : (
                <span key={t} className="crayon-neutral-badge px-2 py-0.5 kn-tag">
                  {t}
                </span>
              )
            ))}
        </div>
        <span className="text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">講義評価・対策 ›</span>
      </div>
    </div>
  );
}
