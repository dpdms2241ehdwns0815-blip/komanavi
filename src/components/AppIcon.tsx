'use client';

import React from 'react';

export type AppIconName =
  | 'messagePlus'
  | 'sparkles'
  | 'calendar'
  | 'note'
  | 'laptop'
  | 'camera'
  | 'edit'
  | 'gradCap'
  | 'boardM'
  | 'boardO'
  | 'pinOutline'
  | 'pin'
  | 'map'
  | 'thumbsUp'
  | 'thumbsDown'
  | 'zap'
  | 'clock'
  | 'folder'
  | 'shield'
  | 'temp'
  | 'coffee'
  | 'book'
  | 'sunset'
  | 'briefcase'
  | 'music'
  | 'bookmark'
  | 'users'
  | 'messageOutline'
  | 'message'
  | 'plane'
  | 'mail'
  | 'lock'
  | 'key'
  | 'palette'
  | 'video'
  | 'mic'
  | 'paperclip'
  | 'play'
  | 'pause'
  | 'user'
  | 'bellOutline'
  | 'bell'
  | 'alert'
  | 'link'
  | 'share'
  | 'image'
  | 'school'
  | 'clipboard'
  | 'target'
  | 'searchOutline'
  | 'search'
  | 'utensils'
  | 'moon'
  | 'sun'
  | 'heart'
  | 'heartFilled'
  | 'smile'
  | 'flame'
  | 'pray'
  | 'close'
  | 'chevronRight'
  | 'chevronLeft'
  | 'chevronDown'
  | 'copy'
  | 'externalLink'
  | 'star'
  | 'train'
  | 'check';

export function AppIcon({
  name,
  active = false,
  className = 'w-4 h-4 shrink-0',
}: {
  name: AppIconName;
  active?: boolean;
  className?: string;
}) {
  const body = active ? 'currentColor' : 'none';
  const detail = active ? '#FFFFFF' : 'currentColor';
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true as const,
  };

  switch (name) {
    case 'sparkles':
      return (
        <svg {...common}>
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
          <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
        </svg>
      );
    case 'pinOutline':
      return (
        <svg {...common}>
          <path d="M12 21s-6-5.4-6-10.5a6 6 0 1 1 12 0C18 15.6 12 21 12 21z" />
          <circle cx="12" cy="10.5" r="2.2" />
        </svg>
      );
    case 'messageOutline':
      return (
        <svg {...common}>
          <path d="M12 3.8c4.8 0 8.5 3.45 8.5 7.85 0 4.4-3.7 7.85-8.5 7.85-1.35 0-2.62-.28-3.75-.78a1.2 1.2 0 0 0-.9-.06l-2.95.92a.55.55 0 0 1-.7-.7l.9-2.85a1.2 1.2 0 0 0-.12-.96c-.62-1.06-.98-2.28-.98-3.57 0-4.4 3.7-7.85 8.5-7.85z" />
        </svg>
      );
    case 'searchOutline':
      return (
        <svg {...common}>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5L20 20" />
        </svg>
      );
    case 'bellOutline':
      return (
        <svg {...common}>
          <path d="M6 9a6 6 0 1 1 12 0c0 4.5 1.8 6 1.8 6H4.2S6 13.5 6 9z" />
          <path d="M10 18.5a2 2 0 0 0 4 0" />
        </svg>
      );
    case 'calendar':
      return (
        <svg {...common}>
          <rect x="3" y="4.5" width="18" height="16.5" rx="5" fill={body} />
          <path d="M8 2.6v3.8m8-3.8v3.8" strokeWidth="2.5" />
          <path stroke={detail} d="M7 10h10m-9.5 4.2h.1m4.4 0h.1m4.4 0h.1M7.5 17.5h.1m4.4 0h.1" />
        </svg>
      );
    case 'note':
    case 'clipboard':
      return (
        <svg {...common}>
          <rect x="4" y="3" width="16" height="18" rx="5" fill={body} />
          <path stroke={detail} d="M8.5 8h7m-7 4h7m-7 4h4" />
        </svg>
      );
    case 'laptop':
      return (
        <svg {...common}>
          <rect x="4" y="5" width="16" height="11" rx="2" />
          <path d="M2 19h20" />
        </svg>
      );
    case 'camera':
      return (
        <svg {...common}>
          <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.4-2h4.2l1.4 2h2A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5v-9z" />
          <circle cx="12" cy="13" r="3.2" />
        </svg>
      );
    case 'edit':
      return (
        <svg {...common}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
        </svg>
      );
    case 'gradCap':
      return (
        <svg {...common}>
          <path d="M2 10l10-5 10 5-10 5-10-5z" />
          <path d="M6 12.2v4.3c0 1.4 2.7 2.8 6 2.8s6-1.4 6-2.8v-4.3" />
          <path d="M20 11v5" />
        </svg>
      );
    case 'boardM':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <path d="M7.5 16V8l4.5 5 4.5-5v8" />
        </svg>
      );
    case 'boardO':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4.2" />
        </svg>
      );
    case 'pin':
      return (
        <svg {...common}>
          <path fill={body} d="M20 10.5c0 4.2-3.8 8.3-6.3 10.3a2.7 2.7 0 0 1-3.4 0C7.8 18.8 4 14.7 4 10.5a8 8 0 0 1 16 0Z" />
          <circle cx="12" cy="10.4" r="3.1" stroke={detail} />
        </svg>
      );
    case 'map':
      return (
        <svg {...common}>
          <path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5V6.5z" />
          <path d="M9 4v13.5M15 6.5V20" />
        </svg>
      );
    case 'thumbsUp':
      return (
        <svg {...common}>
          <path d="M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3z" />
          <path d="M7 11l3.6-6.2A1.5 1.5 0 0 1 12 4a2 2 0 0 1 2 2v4h4.5a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 17.3 20H7" />
        </svg>
      );
    case 'thumbsDown':
      return (
        <svg {...common}>
          <path d="M7 13V4H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3z" />
          <path d="M7 13l3.6 6.2A1.5 1.5 0 0 0 12 20a2 2 0 0 0 2-2v-4h4.5a2 2 0 0 0 2-2.4l-1.2-6A2 2 0 0 0 17.3 4H7" />
        </svg>
      );
    case 'zap':
      return (
        <svg {...common}>
          <path d="M13 2L4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5z" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3.5 2" />
        </svg>
      );
    case 'folder':
      return (
        <svg {...common}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 3l7 3v5.5c0 4.8-3 8.1-7 9.5-4-1.4-7-4.7-7-9.5V6l7-3z" />
          <path d="M9.5 12l1.8 1.8 3.7-3.8" />
        </svg>
      );
    case 'temp':
      return (
        <svg {...common}>
          <path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0z" />
          <circle cx="12" cy="17.2" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'coffee':
      return (
        <svg {...common}>
          <path d="M4 9h12v5.5A4.5 4.5 0 0 1 11.5 19h-3A4.5 4.5 0 0 1 4 14.5V9z" />
          <path d="M16 10h2a2.5 2.5 0 0 1 0 5h-2" />
          <path d="M7.5 4.5v2M11.5 4.5v2" />
        </svg>
      );
    case 'book':
      return (
        <svg {...common}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5z" />
          <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 22V5.5z" />
        </svg>
      );
    case 'sunset':
      return (
        <svg {...common}>
          <path d="M17 16a5 5 0 1 0-10 0" />
          <path d="M3 16h18M5 20h14M12 6V4M5.6 9.6L4.2 8.2M18.4 9.6l1.4-1.4" />
        </svg>
      );
    case 'briefcase':
      return (
        <svg {...common}>
          <rect x="3" y="7" width="18" height="13" rx="4" />
          <path d="M8.5 7V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 5v2" />
          <path d="M3 12.5h18" />
        </svg>
      );
    case 'music':
      return (
        <svg {...common}>
          <path d="M9 17.5V6l10-2v11.5" />
          <circle cx="6.5" cy="17.5" r="2.5" />
          <circle cx="16.5" cy="15.5" r="2.5" />
        </svg>
      );
    case 'bookmark':
      return (
        <svg {...common}>
          <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5z" />
        </svg>
      );
    case 'users':
      return (
        <svg {...common}>
          <path fill={body} d="M16 5.4a3 3 0 1 1 0 6M18 14q4 .8 4 4.1 0 1.9-3.5 1.9" />
          <circle cx="9" cy="7.6" r="3.9" fill={body} />
          <path d="M2.3 18.5c0-3 3.2-4.8 6.7-4.8s6.7 1.8 6.7 4.8Q15.7 21 9 21t-6.7-2.5Z" fill={body} />
        </svg>
      );
    case 'messagePlus':
    case 'message':
      return (
        <svg {...common}>
          <path fill={body} d="M12 3c5.8 0 9.6 3.5 9.6 8.4s-4 8.5-9.6 8.5q-1.7 0-3.3-.5L5 21a.9.9 0 0 1-1.2-1l.8-3.1a8 8 0 0 1-2.2-5.5C2.4 6.5 6.2 3 12 3Z" />
          {name === 'messagePlus' ? <path stroke={detail} d="M9 11.5h6m-3-3v6" /> : (
            <path stroke={detail} strokeWidth="2.5" d="M8 11.6h.01m4 0h.01m4 0h.01" />
          )}
        </svg>
      );
    case 'plane':
      return (
        <svg {...common}>
          <path d="M20.2 5.4C20.7 4 19.8 3.1 18.4 3.6L4.6 8.8C3.1 9.4 3.1 11.4 4.6 12.1l4.6 2c.4.2.7.5.9.9l2 4.4c.7 1.5 2.7 1.4 3.3-.1L20.2 5.4Z" />
          <path d="M9.9 14.1c2.3-2.3 4.5-4.4 6.5-6.4" />
        </svg>
      );
    case 'mail':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="4" />
          <path d="M4 7l8 6 8-6" />
        </svg>
      );
    case 'lock':
      return (
        <svg {...common}>
          <rect x="5" y="10.5" width="14" height="10" rx="4" />
          <path d="M8 10.5V7.5a4 4 0 1 1 8 0v3" />
        </svg>
      );
    case 'key':
      return (
        <svg {...common}>
          <circle cx="8.5" cy="14.5" r="4" />
          <path d="M11.5 11.5L19 4m0 0v3.5M19 4h-3.5" />
        </svg>
      );
    case 'palette':
      return (
        <svg {...common}>
          <path d="M12 3a9 9 0 1 0 0 18 2.2 2.2 0 0 0 2.2-2.2c0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.5a2 2 0 0 1 2-2h2.2A3.8 3.8 0 0 0 21 10a9 9 0 0 0-9-7z" />
          <circle cx="7.5" cy="10.5" r="1" fill="currentColor" stroke="none" />
          <circle cx="11" cy="7.5" r="1" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="8.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'video':
      return (
        <svg {...common}>
          <rect x="3" y="6.5" width="13" height="11" rx="4" />
          <path d="M16 10l5-3v10l-5-3v-4z" />
        </svg>
      );
    case 'mic':
      return (
        <svg {...common}>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" />
        </svg>
      );
    case 'paperclip':
      return (
        <svg {...common}>
          <path d="M21 11.5l-8.8 8.8a4.5 4.5 0 0 1-6.4-6.4l9.2-9.2a3 3 0 0 1 4.2 4.2l-9.2 9.2a1.5 1.5 0 0 1-2.1-2.1l8.1-8.1" />
        </svg>
      );
    case 'play':
      return (
        <svg {...common}>
          <path d="M7 5.5l11 6.5-11 6.5V5.5z" fill="currentColor" />
        </svg>
      );
    case 'pause':
      return (
        <svg {...common}>
          <rect x="6.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
          <rect x="14" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'user':
      return (
        <svg {...common}>
          <circle cx="12" cy="7.4" r="4.4" fill={body} />
          <path fill={body} d="M4 18.5C4 15.4 7.7 14 12 14s8 1.4 8 4.5Q20 21 12 21t-8-2.5Z" />
        </svg>
      );
    case 'bell':
      return (
        <svg {...common}>
          <path d="M5.5 9a6.5 6.5 0 0 1 13 0c0 3.1 2 4.1 2 6.1 0 1.9-3 2.4-8.5 2.4s-8.5-.5-8.5-2.4c0-2 2-3 2-6.1Z" />
          <path d="M10 20.5q2 1.8 4 0" />
        </svg>
      );
    case 'alert':
      return (
        <svg {...common}>
          <path d="M12 3.5L2.8 19.5h18.4L12 3.5z" />
          <path d="M12 9.5v4.5M12 17h.01" />
        </svg>
      );
    case 'link':
      return (
        <svg {...common}>
          <path d="M10 13.5a4.5 4.5 0 0 0 6.4 0l2.6-2.6a4.5 4.5 0 0 0-6.4-6.4L11.2 6" />
          <path d="M14 10.5a4.5 4.5 0 0 0-6.4 0l-2.6 2.6a4.5 4.5 0 0 0 6.4 6.4l1.4-1.4" />
        </svg>
      );
    case 'share':
      return (
        <svg {...common}>
          <path d="M7 17L17 7M10 7h7v7" />
        </svg>
      );
    case 'image':
      return (
        <svg {...common}>
          <rect x="3" y="4.5" width="18" height="15" rx="4" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5" />
        </svg>
      );
    case 'school':
      return (
        <svg {...common}>
          <path d="M3 10l9-5 9 5M5 10v9M19 10v9M9 19v-5h6v5M2 19h20" />
        </svg>
      );
    case 'target':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          <circle cx="10.6" cy="10.6" r="7.3" strokeWidth="2.3" />
          <path d="m16.2 16.2 4.4 4.4" strokeWidth="2.9" />
        </svg>
      );
    case 'utensils':
      return (
        <svg {...common}>
          <path d="M6 4v6.5a2.5 2.5 0 0 0 5 0V4M8.5 4v16" />
          <path d="M16 4v16M16 4c2.2 0 3.5 2.2 3.5 5 0 2.1-1.3 3.5-3.5 3.5" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...common}>
          <path d="M19 14.5A7 7 0 0 1 9.5 5 7 7 0 1 0 19 14.5z" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...common}>
          <path d="M12 20.4c-.45 0-.88-.16-1.22-.46C6.15 16.15 3.3 13.3 3.3 9.45 3.3 6.55 5.55 4.35 8.35 4.35c1.6 0 3.05.82 3.65 2.05.6-1.23 2.05-2.05 3.65-2.05 2.8 0 5.05 2.2 5.05 5.1 0 3.85-2.85 6.7-7.48 10.49-.34.3-.77.46-1.22.46z" />
        </svg>
      );
    case 'heartFilled':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" stroke="none" className={className} aria-hidden="true">
          <path d="M12 20.6c-.45 0-.9-.16-1.25-.47C6 16.3 3.1 13.4 3.1 9.45 3.1 6.45 5.42 4.2 8.3 4.2c1.65 0 3.1.85 3.7 2.1.6-1.25 2.05-2.1 3.7-2.1 2.88 0 5.2 2.25 5.2 5.25 0 3.95-2.9 6.85-7.65 10.68-.35.31-.8.47-1.25.47z" />
        </svg>
      );
    case 'smile':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.4" fill={body} />
          <path d="M8.5 10v.7m7-.7v.7m-6.7 3.5q3.2 3.9 6.4 0" stroke={detail} />
        </svg>
      );
    case 'flame':
      return (
        <svg {...common}>
          <path d="M12.5 3c1.5 3.2 4.5 5 4.5 9a5 5 0 1 1-10 0c0-2.1 1-4.1 2.6-5.5.1 1.7 1 2.7 2.2 3C11.3 7.4 11.6 5 12.5 3z" />
        </svg>
      );
    case 'pray':
      return (
        <svg {...common}>
          <path d="M12 4v11M12 4c-2.5 3-4.5 7-4.5 11.5l-3.5 3M12 4c2.5 3 4.5 7 4.5 11.5l3.5 3" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="M18 6L6 18M6 6l12 12" />
        </svg>
      );
    case 'chevronRight':
      return (
        <svg {...common}>
          <path d="M9 6l6 6-6 6" />
        </svg>
      );
    case 'chevronLeft':
      return (
        <svg {...common}>
          <path d="M15 18l-6-6 6-6" />
        </svg>
      );
    case 'chevronDown':
      return (
        <svg {...common}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      );
    case 'copy':
      return (
        <svg {...common}>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      );
    case 'externalLink':
      return (
        <svg {...common}>
          <path d="M14 5h5v5" />
          <path d="M10 14L19 5" />
          <path d="M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />
        </svg>
      );
    case 'star':
      return (
        <svg {...common} fill="currentColor" stroke="none">
          <path d="M12 2.8l2.68 5.43 6 .87-4.34 4.23 1.02 5.97L12 16.48 6.64 19.3l1.02-5.97L3.32 9.1l6-.87L12 2.8z" />
        </svg>
      );
    case 'train':
      return (
        <svg {...common}>
          <rect x="6" y="3.5" width="12" height="13.5" rx="3" />
          <path d="M6 11h12" />
          <path d="M10 3.5v7.5" opacity="0.45" />
          <circle cx="9.2" cy="14" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="14.8" cy="14" r="0.9" fill="currentColor" stroke="none" />
          <path d="M8.5 17L6.5 20.5" />
          <path d="M15.5 17l2 3.5" />
          <path d="M9 19.5h6" />
        </svg>
      );
    case 'check':
    default:
      return (
        <svg {...common}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      );
  }
}

export const KOMA_PURPOSE_ICON_MAP: Record<string, AppIconName> = {
  '学食・ランチ': 'utensils',
  '空きコマカフェ': 'coffee',
  '試験・レポート': 'book',
  '就活・ES相談': 'briefcase',
  '趣味・サークル': 'target',
  '交流': 'users',
};
