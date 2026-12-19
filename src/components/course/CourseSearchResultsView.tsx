'use client';

import { CourseSearchResultItem } from '@/components/course/CourseSearchResultItem';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { CourseFacultyScope } from '@/components/course/CourseSearchFilterSection';
import type { UniversityName } from '@/types/komanavi';
import type { ProfessorAggregateSummary } from '@/components/ProfessorProfileModal';
import { SkeletonLoader } from '@/components/SkeletonLoader';

interface CourseSearchResultsViewProps {
  loading: boolean;
  filtered: CourseCatalogItem[];
  matchingProfessors: ProfessorAggregateSummary[];
  facultyScope: CourseFacultyScope;
  onFacultyScopeChange: (scope: CourseFacultyScope) => void;
  studentFaculty: string;
  query: string;
  onQueryChange: (query: string) => void;
  onSetManualTitle: (title: string) => void;
  onSetManualOpen: () => void;
  tagFilterActive: boolean;
  onTagFilterReset: () => void;
  v10Filter: string;
  onV10FilterReset: () => void;
  visibleLimit: number;
  onShowMore: () => void;
  universityName: UniversityName;
  selectedCode: string | null;
  onSelectCourse: (courseCode: string | null) => void;
  onSelectProfessor: (professorName: string) => void;
}

export function CourseSearchResultsView({
  loading,
  filtered,
  matchingProfessors,
  facultyScope,
  onFacultyScopeChange,
  studentFaculty,
  query,
  onQueryChange,
  onSetManualTitle,
  onSetManualOpen,
  tagFilterActive,
  onTagFilterReset,
  v10Filter,
  onV10FilterReset,
  visibleLimit,
  onShowMore,
  universityName,
  selectedCode,
  onSelectCourse,
  onSelectProfessor,
}: CourseSearchResultsViewProps) {
  if (loading && filtered.length === 0) return <SkeletonLoader variant="search" />;

  if (filtered.length === 0 && matchingProfessors.length === 0) {
    return (
      <EmptyStateCard
        borderless
        emoji="?뵇"
        title="No matching courses or professors"
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {facultyScope === 'my_faculty' && studentFaculty && (
              <button type="button" onClick={() => onFacultyScopeChange('all')} className="kn-btn-primary px-4 py-2 text-[12px] smooth-tap">
                全学部の講義から探す ›
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (query.trim()) onSetManualTitle(query.trim());
                onSetManualOpen();
              }}
              className={`${facultyScope === 'my_faculty' && studentFaculty ? 'px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold' : 'kn-btn-primary px-4 py-2 text-[12px]'} smooth-tap`}
            >
              {query.trim() ? "Add  manually" : 'Add manually'}
            </button>
            {(query.trim() || tagFilterActive || v10Filter !== 'none') && (
              <button type="button" onClick={() => { onQueryChange(''); onTagFilterReset(); onV10FilterReset(); }} className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold smooth-tap">
                Reset search
              </button>
            )}
          </div>
        }
      />
    );
  }

  return (
    <>
      {matchingProfessors.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] px-1">
            Matching professor profiles ({matchingProfessors.length})
          </div>
          {matchingProfessors.slice(0, 4).map((prof) => (
            <button key={prof.professorName} type="button" onClick={() => onSelectProfessor(prof.professorName)} className="kn-section-card w-full text-left p-3.5 hover:bg-[#F9FAFB] transition-colors flex items-center justify-between gap-2 smooth-tap">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="crayon-purple-badge px-2 py-0.5 kn-tag">Professor</span>
                  <span className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">{prof.professorName}</span>
                </div>
                <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                  {prof.courses.length} courses 쨌 {prof.totalReviews} reviews 쨌 {prof.defaultStyleTags.slice(0, 2).join(' 쨌 ') || 'No style tags'}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">{prof.avgOverall > 0 ? `??{prof.avgOverall.toFixed(1)}` : 'Not rated'}</div>
                <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">View profile</div>
              </div>
            </button>
          ))}
        </div>
      )}
      {filtered.slice(0, visibleLimit).map((item, idx) => (
        <CourseSearchResultItem key={item.courseCode} course={item} studentFaculty={studentFaculty} universityName={universityName} isFirst={idx === 0} isSelected={selectedCode === item.courseCode} onSelect={onSelectCourse} onSelectProfessor={onSelectProfessor} />
      ))}
      {filtered.length > visibleLimit && (
        <button type="button" onClick={onShowMore} className="kn-btn-secondary w-full py-2.5 text-[12px] smooth-tap">
          Show more ({filtered.length - visibleLimit} remaining)
        </button>
      )}
    </>
  );
}
