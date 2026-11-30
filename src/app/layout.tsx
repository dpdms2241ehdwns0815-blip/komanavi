import type { Metadata, Viewport } from 'next';
import '@fontsource/noto-serif-jp/400.css';
import '@fontsource/noto-serif-jp/500.css';
import '@fontsource/noto-serif-jp/600.css';
import '@fontsource/noto-serif-jp/700.css';
import './globals.css';
import { VisualEditorHost } from '@/components/VisualEditorHost';

export const metadata: Metadata = {
  title: 'コマナビ',
  description: '在学生専用キャンパススーパーアプリ',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/assets/brand/komanavi-logo.jpg',
    apple: '/assets/brand/komanavi-logo.jpg',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'コマナビ',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body className="min-h-screen flex items-center justify-center sm:p-6 select-none">
        {children}
        {process.env.NODE_ENV === 'development' && <VisualEditorHost />}
      </body>
    </html>
  );
}
