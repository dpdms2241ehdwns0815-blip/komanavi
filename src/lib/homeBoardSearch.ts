import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { BoardDirectoryItem, PostItem, UniversityName } from '@/types/komanavi';

export interface HomeSearchProfessorMatch {
  professorName: string;
  courseCount: number;
  avgOverall: number;
  sampleCourseTitle: string;
}

function normalizeSearchToken(input: string): string {
  return (input ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function searchHomeContent(
  query: string,
  boards: BoardDirectoryItem[],
  posts: PostItem[],
  courses: CourseCatalogItem[] = [],
  uni?: UniversityName
) {
  const normalized = query.trim().toLowerCase();
  const normToken = normalizeSearchToken(query);
  const scopedCourses = uni ? courses.filter((c) => c.universityName === uni) : courses;

  const matchedCourses = normToken
    ? scopedCourses.filter((c) => {
        const hay = normalizeSearchToken(
          `${c.title} ${c.professor} ${c.courseCode} ${c.room} ${c.campusName ?? c.campus ?? ''} ${c.category} ${(c.tags ?? []).join(' ')}`
        );
        return hay.includes(normToken);
      })
    : [];

  const profMap = new Map<string, { name: string; courses: CourseCatalogItem[] }>();
  if (normToken) {
    for (const c of scopedCourses) {
      const prof = (c.professor ?? '').trim();
      const normProf = normalizeSearchToken(prof);
      if (!normProf || normProf === '担当教員' || normProf === '未定') continue;
      if (!normProf.includes(normToken)) continue;
      const existing = profMap.get(normProf);
      if (existing) {
        existing.courses.push(c);
      } else {
        profMap.set(normProf, { name: prof, courses: [c] });
      }
    }
  }
  const matchedProfessors: HomeSearchProfessorMatch[] = Array.from(profMap.values())
    .map(({ name, courses: list }) => {
      const rated = list.filter((c) => c.overallRating > 0);
      const avgOverall = rated.length > 0
        ? Number((rated.reduce((s, c) => s + c.overallRating, 0) / rated.length).toFixed(1))
        : 0;
      return {
        professorName: name,
        courseCount: list.length,
        avgOverall,
        sampleCourseTitle: list[0]?.title ?? '',
      };
    })
    .sort((a, b) => b.courseCount - a.courseCount || b.avgOverall - a.avgOverall);

  return {
    boards: normalized ? boards.filter((board) =>
      `${board.name} ${board.description ?? ''} ${board.category ?? ''} ${board.slug ?? ''}`.toLowerCase().includes(normalized)
    ) : [],
    posts: normalized ? posts.filter((post) =>
      `${post.title} ${post.body} ${post.board}`.toLowerCase().includes(normalized)
    ) : [],
    courses: matchedCourses,
    professors: matchedProfessors,
    hasExactBoard: normalized.length > 0 && boards.some((board) => board.name.trim().toLowerCase() === normalized),
  };
}

/** Plain string segments keep user-supplied search terms out of HTML and regexes. */
export function splitSearchHighlight(text: string, query: string): Array<{ text: string; match: boolean }> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [{ text, match: false }];
  const lower = text.toLowerCase();
  const segments: Array<{ text: string; match: boolean }> = [];
  let cursor = 0;
  let index = lower.indexOf(needle);
  while (index !== -1) {
    if (index > cursor) segments.push({ text: text.slice(cursor, index), match: false });
    segments.push({ text: text.slice(index, index + needle.length), match: true });
    cursor = index + needle.length;
    index = lower.indexOf(needle, cursor);
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments;
}

export function searchBodyPreview(body: string, query: string): string {
  const index = body.toLowerCase().indexOf(query.trim().toLowerCase());
  const start = Math.max(0, index - 35);
  const end = start + 140;
  return `${start ? '…' : ''}${body.slice(start, end)}${end < body.length ? '…' : ''}`;
}
