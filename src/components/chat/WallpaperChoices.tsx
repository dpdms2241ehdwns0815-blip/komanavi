'use client';

import { CHAT_BACKGROUNDS, saveChatWallpaper } from '@/lib/chatWallpaper';

export function WallpaperChoices({ scope, room, value, change, toast, defaultBackground = 'grid' }: {
  scope: string; room: string; value: string | null;
  change: (next: string | null) => void;
  toast?: (message: string) => void;
  defaultBackground?: keyof typeof CHAT_BACKGROUNDS;
}) {
  return <div className="kn-wallpapers" role="group" aria-label="トーク背景">
    {Object.entries(CHAT_BACKGROUNDS).map(([key, name]) => (
      <button type="button" key={key} aria-pressed={(value ?? defaultBackground) === key} onClick={() => {
        const next = key === defaultBackground ? null : key;
        if (saveChatWallpaper(scope, room, next)) change(next);
        else toast?.('背景を保存できませんでした');
      }}>
        <span className="kn-chat-grid-bg" data-paper={key} />{name}
      </button>
    ))}
  </div>;
}
