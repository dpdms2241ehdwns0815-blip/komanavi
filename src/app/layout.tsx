import type { Metadata, Viewport } from 'next';
import './globals.css';
import { VisualEditorHost } from '@/components/VisualEditorHost';
import { AppToastHost } from '@/components/AppToastHost';
import { UploadProgressHost } from '@/components/UploadProgressHost';

export const metadata: Metadata = {
  title: 'コマナビ',
  description: '大学生向けキャンパスアプリ',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/assets/icons/icon-192.webp', sizes: '192x192', type: 'image/webp' },
      { url: '/assets/icons/icon-512.webp', sizes: '512x512', type: 'image/webp' },
      { url: '/assets/brand/komanavi-logo.png', type: 'image/png' },
    ],
    apple: '/assets/icons/icon-192.webp',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'コマナビ',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#FFFFFF',
};

function toPreconnectOrigin(raw?: string): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

const PRECONNECT_ORIGINS = Array.from(
  new Set(
    [
      toPreconnectOrigin(process.env.NEXT_PUBLIC_MEDIA_API_BASE_URL),
      toPreconnectOrigin(process.env.NEXT_PUBLIC_R2_PUBLIC_MEDIA_URL),
      toPreconnectOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL),
    ].filter((origin): origin is string => Boolean(origin))
  )
);

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <head>
        {PRECONNECT_ORIGINS.map((origin) => (
          <link key={`preconnect-${origin}`} rel="preconnect" href={origin} crossOrigin="anonymous" />
        ))}
        {PRECONNECT_ORIGINS.map((origin) => (
          <link key={`dns-${origin}`} rel="dns-prefetch" href={origin} />
        ))}
      </head>
      <body className="select-none">
        <AppToastHost />
        <UploadProgressHost />
        {children}
        {process.env.NODE_ENV === 'development' && <VisualEditorHost />}
      </body>
    </html>
  );
}
