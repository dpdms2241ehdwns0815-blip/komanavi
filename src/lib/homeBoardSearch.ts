import type { BoardDirectoryItem, PostItem } from '@/types/komanavi';

export function searchHomeContent(query: string, boards: BoardDirectoryItem[], posts: PostItem[]) {
  const normalized = query.trim().toLowerCase();
  return {
    boards: normalized ? boards.filter((board) =>
      `${board.name} ${board.description ?? ''} ${board.category ?? ''} ${board.slug ?? ''}`.toLowerCase().includes(normalized)
    ) : [],
    posts: normalized ? posts.filter((post) =>
      `${post.title} ${post.body} ${post.board}`.toLowerCase().includes(normalized)
    ) : [],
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
