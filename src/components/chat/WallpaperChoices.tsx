'use client';

import { CHAT_BACKGROUNDS, saveChatWallpaper } from '@/lib/chatWallpaper';

export function WallpaperChoices({ scope, room, value, change, toast }: {
  scope: string; room: string; value: string | null;
  change: (next: string | null) => void;
  toast?: (message: string) => void;
}) {
  return <div className="kn-wallpapers" role="group" aria-label="トーク背景">
    {Object.entries(CHAT_BACKGROUNDS).map(([key, name]) => (
      <button type="button" key={key} aria-pressed={(value ?? 'grid') === key} onClick={() => {
        const next = key === 'grid' ? null : key;
        if (saveChatWallpaper(scope, room, next)) change(next);
        else toast?.('背景を保存できませんでした');
      }}>
        <span className="kn-chat-grid-bg" data-paper={key} />{name}
      </button>
    ))}
  </div>;
}
