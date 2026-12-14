'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { ModalPortal } from '@/components/ModalPortal';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { searchBodyPreview, searchHomeContent, splitSearchHighlight } from '@/lib/homeBoardSearch';
import { cleanSearchInput } from '@/lib/searchInput';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { BoardDirectoryItem, PostItem, UniversityName } from '@/types/komanavi';

const DAY_LABELS = ['月', '火', '水', '木', '金', '土'] as const;

interface HomeSearchOverlayProps {
  query: string;
  uni?: UniversityName;
  boards: BoardDirectoryItem[];
  posts: PostItem[];
  courses?: CourseCatalogItem[];
  now: number;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  onOpenBoard: (name: string) => void;
  onOpenPost: (post: PostItem) => void;
  onCreateBoard: (name: string) => void;
  onOpenCourse?: (course: CourseCatalogItem) => void;
  onOpenProfessor?: (professorName: string) => void;
}

function SearchHighlight({ text, query }: { text: string; query: string }) {
  return splitSearchHighlight(text, query).map((part, index) => part.match
    ? <mark key={index} className="bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] rounded-sm">{part.text}</mark>
    : <React.Fragment key={index}>{part.text}</React.Fragment>);
}

export function HomeSearchOverlay(props: HomeSearchOverlayProps) {
  const [submitted, setSubmitted] = useState(false);
  const [filter, setFilter] = useState<'all' | 'boards' | 'posts' | 'courses' | 'professors'>('all');
  const [postLimit, setPostLimit] = useState(20);
  const [courseLimit, setCourseLimit] = useState(20);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = props.query.trim();
  const results = useMemo(
    () => searchHomeContent(query, props.boards, props.posts, props.courses ?? [], props.uni),
    [query, props.boards, props.posts, props.courses, props.uni]
  );
  const postCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of props.posts) counts.set(post.board, (counts.get(post.board) ?? 0) + 1);
    return counts;
  }, [props.posts]);
  useOverlayLock(true, props.onClose);
  useSystemBarOverride(
    true,
    { topColor: '#F2F4F6', bottomColor: '#F2F4F6' },
    { topColor: '#141720', bottomColor: '#141720' }
  );
  useEffect(() => { inputRef.current?.focus(); }, []);

  const changeQuery = (value: string) => {
    props.onQueryChange(cleanSearchInput(value));
    setSubmitted(false);
    setFilter('all');
    setPostLimit(20);
    setCourseLimit(20);
  };
  const visibleBoards = (submitted && filter === 'all') || (!submitted && results.boards.length > 5)
    ? results.boards.slice(0, 5)
    : results.boards;
  const visiblePosts = results.posts.slice(0, filter === 'all' ? 5 : postLimit);
  const visibleProfessors = filter === 'all' ? results.professors.slice(0, 5) : results.professors.slice(0, 30);
  const visibleCourses = results.courses.slice(0, filter === 'all' ? 5 : courseLimit);

  return (
    <ModalPortal>
      <div role="dialog" aria-modal="true" aria-label="掲示板・投稿・講義・先生を検索" data-home-search
        data-no-chapter-swipe="strict"
        className="absolute inset-x-0 top-0 z-[60] w-full min-w-0 max-w-full box-border h-[var(--kn-visual-viewport-height,100dvh)] pt-[var(--sat)] flex flex-col overflow-hidden bg-[var(--kn-bg)] text-[var(--kn-text-primary)]">
        <AppHeader variant="canvas" title="検索" left={
          <button type="button" onClick={props.onClose} aria-label="検索を閉じる"
            className="w-10 h-10 -ml-2 shrink-0 flex items-center justify-center rounded-full hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] smooth-tap">
            <AppIcon name="chevronLeft" className="w-5 h-5" />
          </button>
        } />
        <form className="px-4 pt-1 pb-3 flex w-full min-w-0 gap-2 shrink-0"
          onSubmit={(event) => {
            event.preventDefault();
            if (!query) return;
            setSubmitted(true);
            inputRef.current?.blur();
          }}>
          <div className="relative flex-1 min-w-0">
            <input ref={inputRef} type="search" name="komanavi-home-search" autoComplete="new-password" enterKeyHint="search" aria-label="検索キーワード"
              onFocus={(event) => { if (event.currentTarget.value.trim() && cleanSearchInput(event.currentTarget.value) === '') changeQuery(''); }}
              value={props.query} onChange={(event) => changeQuery(event.target.value)}
              placeholder="掲示板・投稿・講義・先生を検索"
              className="kn-input w-full min-w-0 h-10 pl-3 pr-10 text-[16px] [&::-webkit-search-cancel-button]:appearance-none" />
            {props.query && <button type="button" aria-label="検索をクリア"
              onClick={() => { changeQuery(''); inputRef.current?.focus(); }}
              className="absolute right-0 top-0 w-10 h-10 flex items-center justify-center text-[var(--kn-text-secondary)]">
              <AppIcon name="close" className="w-4 h-4" />
            </button>}
          </div>
          <button type="submit" aria-label="検索を実行" disabled={!query}
            className="w-10 h-10 shrink-0 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] disabled:opacity-40 flex items-center justify-center smooth-tap">
            <AppIcon name="search" className="w-4 h-4" />
          </button>
        </form>
        {submitted && <div role="group" aria-label="検索結果の種類" className="px-4 pb-3 grid grid-cols-5 gap-1 shrink-0">
          {(['all', 'boards', 'posts', 'courses', 'professors'] as const).map((value) => <button key={value} type="button"
            aria-pressed={filter === value} onClick={() => setFilter(value)}
            className={`h-9 rounded-xl text-[11.5px] font-bold smooth-tap ${filter === value ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]' : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)]'}`}>
            {value === 'all' ? 'すべて' : value === 'boards' ? '掲示板' : value === 'posts' ? '投稿' : value === 'courses' ? '講義' : '先生'}
          </button>)}
        </div>}
        <div className="flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden overscroll-contain px-4 space-y-4 safe-sheet-pb">
          {!query ? <p className="py-4 text-[13px] text-[var(--kn-text-secondary)]">掲示板名・投稿・講義名・先生名を入力</p> : <>
            {(!submitted || filter === 'all' || filter === 'boards') && <section aria-label="掲示板の検索結果" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 aria-live="polite" className="text-[13px] font-bold">掲示板 {results.boards.length}件</h2>
                {submitted && filter === 'all' && results.boards.length > 5 && <button type="button" onClick={() => setFilter('boards')}
                  className="py-2 text-[12px] text-[var(--kn-brand)]">もっと見る ›</button>}
              </div>
              {!results.hasExactBoard && <div className="kn-section-card p-3 space-y-2 [overflow-wrap:anywhere]">
                <p className="text-[12px] text-[var(--kn-text-secondary)]">「{query}」の掲示板はまだありません</p>
                <button type="button" onClick={() => props.onCreateBoard(query)}
                  className="w-full min-w-0 text-left text-[13px] font-bold text-[var(--kn-brand)] smooth-tap">
                  「{query}」掲示板をつくる →
                </button>
              </div>}
              <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)]">
                {visibleBoards.map((board) => <button key={board.id} type="button" onClick={() => props.onOpenBoard(board.name)}
                  className="w-full min-w-0 px-3 py-3 flex items-center gap-2 text-left smooth-tap">
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-bold [overflow-wrap:anywhere]"><SearchHighlight text={board.name} query={query} /></p>
                    <p className="mt-1 text-[11px] text-[var(--kn-text-secondary)]">
                      <span className="rounded px-1.5 py-0.5 bg-[var(--kn-surface-subtle)]">{board.minor ? board.category || 'ミニ板' : '公式'}</span>
                      <span className="ml-2">投稿 {postCounts.get(board.name) ?? 0}件</span>
                    </p>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 shrink-0 text-[var(--kn-text-muted)]" />
                </button>)}
              </div>
            </section>}
            {(filter === 'all' || filter === 'professors') && results.professors.length > 0 && (
              <section aria-label="先生の検索結果" className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13px] font-bold">先生 {results.professors.length}名</h2>
                  {filter === 'all' && results.professors.length > 5 && <button type="button" onClick={() => { setSubmitted(true); setFilter('professors'); }}
                    className="py-1 text-[12px] text-[var(--kn-brand)]">もっと見る ›</button>}
                </div>
                <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)]">
                  {visibleProfessors.map((prof) => (
                    <button key={prof.professorName} type="button" onClick={() => props.onOpenProfessor?.(prof.professorName)}
                      className="w-full min-w-0 px-3 py-3 flex items-center justify-between gap-2 text-left smooth-tap">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="crayon-purple-badge px-2 py-0.5 kn-tag shrink-0">先生</span>
                          <span className="text-[13px] font-bold [overflow-wrap:anywhere]"><SearchHighlight text={prof.professorName} query={query} /></span>
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--kn-text-secondary)] truncate">
                          担当 {prof.courseCount}科目{prof.sampleCourseTitle ? ` · ${prof.sampleCourseTitle}` : ''}
                        </p>
                      </div>
                      <span className="font-num text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0">
                        {prof.avgOverall > 0 ? `★ ${prof.avgOverall.toFixed(1)}` : '詳細 ›'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {(filter === 'all' || filter === 'courses') && (results.courses.length > 0 || (submitted && filter === 'courses')) && (
              <section aria-label="講義の検索結果" className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13px] font-bold">講義 {results.courses.length}件</h2>
                  {filter === 'all' && results.courses.length > 5 && <button type="button" onClick={() => { setSubmitted(true); setFilter('courses'); }}
                    className="py-1 text-[12px] text-[var(--kn-brand)]">もっと見る ›</button>}
                </div>
                {results.courses.length === 0 ? (
                  <p className="py-3 text-[12px] text-[var(--kn-text-secondary)]">一致する講義はありません</p>
                ) : (
                  <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)]">
                    {visibleCourses.map((course) => {
                      const slot = DAY_LABELS[course.day] && course.period > 0 ? `${DAY_LABELS[course.day]}${course.period}限` : '時限未定';
                      return (
                        <button key={course.courseCode} type="button" onClick={() => props.onOpenCourse?.(course)}
                          className="w-full min-w-0 px-3 py-3 flex items-center justify-between gap-2 text-left smooth-tap">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="text-[13px] font-bold [overflow-wrap:anywhere]"><SearchHighlight text={course.title} query={query} /></p>
                            <p className="text-[11.5px] text-[var(--kn-text-secondary)] truncate">
                              <SearchHighlight text={course.professor} query={query} /> · {slot}{course.room ? ` · ${course.room}` : ''}
                            </p>
                          </div>
                          <span className="font-num text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0">
                            {course.overallRating > 0 ? `★ ${course.overallRating.toFixed(1)}` : '詳細 ›'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {visibleCourses.length < results.courses.length && (
                  <button type="button"
                    onClick={() => { if (filter === 'all') { setSubmitted(true); setFilter('courses'); } else setCourseLimit((limit) => limit + 20); }}
                    className="w-full py-3 text-[13px] font-bold text-[var(--kn-brand)] smooth-tap">講義をもっと見る →</button>
                )}
              </section>
            )}
            {submitted && (filter === 'all' || filter === 'posts') && <section aria-label="投稿の検索結果" className="space-y-2">
              <h2 className="text-[13px] font-bold">投稿 {results.posts.length}件</h2>
              {results.posts.length === 0 && <p className="py-3 text-[12px] text-[var(--kn-text-secondary)]">一致する投稿はありません</p>}
              <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)]">
                {visiblePosts.map((post) => <button key={post.id} type="button" onClick={() => props.onOpenPost(post)}
                  className="w-full min-w-0 p-3 text-left space-y-1 [overflow-wrap:anywhere] smooth-tap">
                  <h3 className="text-[13px] font-bold"><SearchHighlight text={post.title} query={query} /></h3>
                  <p className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-2"><SearchHighlight text={searchBodyPreview(post.body, query)} query={query} /></p>
                  <p className="text-[11px] text-[var(--kn-text-muted)]">{post.board} · {formatNoticeRelativeDate(post.createdAtIso || post.time, { now: props.now })}</p>
                </button>)}
              </div>
              {visiblePosts.length < results.posts.length && <button type="button"
                onClick={() => { if (filter === 'all') setFilter('posts'); else setPostLimit((limit) => limit + 20); }}
                className="w-full py-3 text-[13px] font-bold text-[var(--kn-brand)] smooth-tap">投稿をもっと見る →</button>}
            </section>}
          </>}
        </div>
      </div>
    </ModalPortal>
  );
}
