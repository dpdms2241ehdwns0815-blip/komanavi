'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { ModalPortal } from '@/components/ModalPortal';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { searchBodyPreview, searchHomeContent, splitSearchHighlight } from '@/lib/homeBoardSearch';
import { cleanSearchInput } from '@/lib/searchInput';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { BoardDirectoryItem, PostItem } from '@/types/komanavi';

interface HomeSearchOverlayProps {
  query: string;
  boards: BoardDirectoryItem[];
  posts: PostItem[];
  now: number;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  onOpenBoard: (name: string) => void;
  onOpenPost: (post: PostItem) => void;
  onCreateBoard: (name: string) => void;
}

function SearchHighlight({ text, query }: { text: string; query: string }) {
  return splitSearchHighlight(text, query).map((part, index) => part.match
    ? <mark key={index} className="bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] rounded-sm">{part.text}</mark>
    : <React.Fragment key={index}>{part.text}</React.Fragment>);
}

export function HomeSearchOverlay(props: HomeSearchOverlayProps) {
  const [submitted, setSubmitted] = useState(false);
  const [filter, setFilter] = useState<'all' | 'boards' | 'posts'>('all');
  const [postLimit, setPostLimit] = useState(20);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = props.query.trim();
  const results = useMemo(() => searchHomeContent(query, props.boards, props.posts), [query, props.boards, props.posts]);
  const postCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of props.posts) counts.set(post.board, (counts.get(post.board) ?? 0) + 1);
    return counts;
  }, [props.posts]);
  useOverlayLock(true, props.onClose);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const changeQuery = (value: string) => {
    props.onQueryChange(cleanSearchInput(value));
    setSubmitted(false);
    setFilter('all');
    setPostLimit(20);
  };
  const visibleBoards = submitted && filter === 'all' ? results.boards.slice(0, 5) : results.boards;
  const visiblePosts = results.posts.slice(0, filter === 'all' ? 5 : postLimit);

  return (
    <ModalPortal>
      <div role="dialog" aria-modal="true" aria-label="掲示板・投稿を検索" data-home-search
        data-no-chapter-swipe="strict"
        className="absolute inset-x-0 top-0 z-[60] w-full min-w-0 max-w-full box-border h-[var(--kn-visual-viewport-height,100dvh)] pt-[var(--sat)] flex flex-col overflow-hidden bg-[var(--kn-bg)] text-[var(--kn-text-primary)]">
        <AppHeader variant="canvas" title="検索" left={
          <button type="button" onClick={props.onClose} aria-label="検索を閉じる"
            className="w-[22px] h-8 shrink-0 flex items-center justify-center smooth-tap">
            <AppIcon name="chevronLeft" className="w-4 h-4" />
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
              placeholder="掲示板・投稿を検索"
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
        {submitted && <div role="group" aria-label="検索結果の種類" className="px-4 pb-3 grid grid-cols-3 gap-1 shrink-0">
          {(['all', 'boards', 'posts'] as const).map((value) => <button key={value} type="button"
            aria-pressed={filter === value} onClick={() => setFilter(value)}
            className={`h-9 rounded-xl text-[12px] font-bold smooth-tap ${filter === value ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]' : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)]'}`}>
            {value === 'all' ? 'すべて' : value === 'boards' ? '掲示板' : '投稿'}
          </button>)}
        </div>}
        <div className="flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden overscroll-contain px-4 space-y-4 safe-sheet-pb">
          {!query ? <p className="py-4 text-[13px] text-[var(--kn-text-secondary)]">掲示板名や投稿のキーワードを入力</p> : <>
            {(!submitted || filter !== 'posts') && <section aria-label="掲示板の検索結果" className="space-y-2">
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
            {submitted && filter !== 'boards' && <section aria-label="投稿の検索結果" className="space-y-2">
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
