import type { Metadata, Viewport } from 'next';
import './globals.css';
import { VisualEditorHost } from '@/components/VisualEditorHost';

export const metadata: Metadata = {
  title: 'コマナビ',
  description: '在学生専用キャンパススーパーアプリ',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/assets/icons/icon-192.webp', sizes: '192x192', type: 'image/webp' },
      { url: '/assets/icons/icon-512.webp', sizes: '512x512', type: 'image/webp' },
      { url: '/assets/brand/komanavi-logo.jpg', type: 'image/jpeg' },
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
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#FFFFFF',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@400;500;700;900&display=swap"
        />
      </head>
      <body className="select-none">
        {children}
        {process.env.NODE_ENV === 'development' && <VisualEditorHost />}
      </body>
    </html>
  );
}
