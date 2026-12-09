export interface ChatEmojiCategoryPage {
  id: string;
  label: string;
  icon: string;
  emojis: readonly string[];
}

export const CHAT_EMOJI_PAGES: readonly ChatEmojiCategoryPage[] = [
  {
    id: 'popular',
    label: '定番',
    icon: '✨',
    emojis: [
      '😂', '❤️', '👍', '🥹', '🥰', '🙏', '🔥', '✨',
      '🎉', '😭', '👏', '🤝', '🫡', '😮', '😅', '🙌',
      '🫶', '💯', '☕', '📚', '🎵', '🏃', '💭', '😴',
    ],
  },
  {
    id: 'faces',
    label: '表情',
    icon: '😊',
    emojis: [
      '😀', '😄', '😁', '😆', '🤣', '😊', '🙂', '😉',
      '😍', '😘', '🥳', '😎', '🤩', '🤔', '🫣', '😳',
      '🥺', '😢', '😤', '🤯', '🫠', '🤪', '😇', '😴',
    ],
  },
  {
    id: 'hearts',
    label: '気持ち',
    icon: '🫶',
    emojis: [
      '👍', '👎', '👏', '🙌', '🤝', '🙏', '🫶', '✌️',
      '🤞', '🤟', '👋', '💪', '👀', '❤️', '🧡', '💛',
      '💚', '💙', '💜', '🩷', '🤍', '💖', '💘', '💢',
    ],
  },
  {
    id: 'campus',
    label: '学校',
    icon: '🎓',
    emojis: [
      '📚', '📝', '✏️', '💻', '🎓', '🏫', '⏰', '📅',
      '💡', '🔍', '📊', '🗣️', '🧠', '🏆', '🎯', '✅',
      '⚡', '📢', '🙋', '📖', '📌', '🔔', '🚶', '🎒',
    ],
  },
  {
    id: 'daily',
    label: '日常',
    icon: '☕',
    emojis: [
      '☕', '🍵', '🍙', '🍜', '🍕', '🍰', '🍺', '🧋',
      '☀️', '🌧️', '🌸', '🌙', '⭐', '🌈', '🎶', '🎮',
      '📸', '🎬', '🚲', '🚃', '🏠', '🛌', '🎁', '🎊',
    ],
  },
] as const;

const SINGLE_EMOJI_GRAPHEME_RE =
  /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?)*|[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3)$/u;

function splitGraphemes(input: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(seg.segment(input), (item) => item.segment);
  }
  return Array.from(input);
}

/**
 * Instagram-style check: returns whether a chat message consists exclusively
 * of 1 to 3 visual emoji graphemes (ignoring spaces between them, rejecting newlines,
 * ASCII text/digits, and URLs).
 */
export function isStandaloneEmojiMessage(rawText: string | undefined | null): {
  isEmojiOnly: boolean;
  count: number;
} {
  if (!rawText) return { isEmojiOnly: false, count: 0 };
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.includes('\r')) {
    return { isEmojiOnly: false, count: 0 };
  }

  const graphemes = splitGraphemes(trimmed);
  let emojiCount = 0;

  for (const g of graphemes) {
    if (g === ' ') continue;
    if (!SINGLE_EMOJI_GRAPHEME_RE.test(g)) {
      return { isEmojiOnly: false, count: 0 };
    }
    emojiCount += 1;
    if (emojiCount > 3) {
      return { isEmojiOnly: false, count: emojiCount };
    }
  }

  return {
    isEmojiOnly: emojiCount >= 1 && emojiCount <= 3,
    count: emojiCount,
  };
}

export function getStandaloneEmojiSizeClass(count: number): string {
  return count <= 1
    ? 'text-[42px] leading-[1.15]'
    : 'text-[34px] leading-[1.18]';
}
