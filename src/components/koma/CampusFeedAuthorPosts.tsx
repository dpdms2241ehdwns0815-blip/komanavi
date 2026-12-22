'use client';

import { CampusIcon } from '@/components/ui/CampusIcon';
import type { CampusFeedPost } from '@/lib/campusFeed';
import { formatInlineBodyPreviewText } from '@/lib/inlineBodyImages';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';

export function CampusFeedAuthorPosts({
  posts, nowMs, onOpenPost, onOpenAuthor,
}: {
  posts: readonly CampusFeedPost[];
  nowMs: number;
  onOpenPost: (postId: string) => void;
  onOpenAuthor: () => void;
}) {
  if (!posts.length) return null;

  return (
    <section aria-label="この投稿者のほかの投稿" className="koma-post-author-posts">
      <div className="koma-post-section-header">
        <h2>この投稿者のほかの投稿</h2>
        <button type="button" onClick={onOpenAuthor} className="koma-post-author-link kn-press smooth-tap">
          もっと見る <CampusIcon name="chevronRight" className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>
      <ul className="koma-post-author-strip" data-no-sheet-drag="true">
        {posts.map((post) => {
          const preview = formatInlineBodyPreviewText(post.caption).trim();
          return (
            <li key={post.id}>
              <button type="button" onClick={() => onOpenPost(post.id)} className="koma-post-author-card kn-press smooth-tap">
                <span className="koma-post-author-card-meta">
                  {formatNoticeRelativeDate(post.createdAtIso || post.createdAt, { now: nowMs })}
                  <span aria-hidden="true"> · </span>
                  {post.spotLabel || post.category}
                </span>
                <span className="koma-post-author-card-preview">
                  {preview || (post.photoUrls?.length || post.photoUrl ? '写真付きの投稿' : '投稿を表示')}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
