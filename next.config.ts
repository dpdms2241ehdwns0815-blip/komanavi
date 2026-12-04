import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

function readDevGeminiKeyFromEnvFiles(): string {
  if (!isDev) return '';
  if (process.env.NEXT_PUBLIC_GEMINI_API_KEY) return process.env.NEXT_PUBLIC_GEMINI_API_KEY;
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  for (const filename of ['.env.local', '.env']) {
    try {
      const fullPath = path.join(process.cwd(), filename);
      if (!fs.existsSync(fullPath)) continue;
      const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const m = line.match(/^(?:NEXT_PUBLIC_)?GEMINI_API_KEY\s*=\s*(.+)$/);
        if (m && m[1]) {
          const val = m[1].trim().replace(/^['"]|['"]$/g, '');
          if (val && !val.startsWith('your-')) return val;
        }
      }
    } catch {
      // ignore missing/unreadable file
    }
  }
  return '';
}

const nextConfig: NextConfig = {
  output: 'export',
  images: {
    unoptimized: true,
  },
  devIndicators: false,
  env: {
    // Strictly dev-only bridge so local `pnpm dev` runs fast `gemini-3.5-flash-lite` directly;
    // ALWAYS empty string in production `pnpm build` (`out/`).
    NEXT_PUBLIC_GEMINI_API_KEY: isDev ? readDevGeminiKeyFromEnvFiles() : '',
  },
};

export default nextConfig;
