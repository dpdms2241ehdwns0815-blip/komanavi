import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants';

const EXPECTED_PROJECTS = {
  qa: 'bfiwwfvzzgszeiimvnis',
  release: 'omyigmzxoorbbqhhqlpp',
} as const;

export default function createNextConfig(phase: string): NextConfig {
  const isDevServer = phase === PHASE_DEVELOPMENT_SERVER;
  if (phase === PHASE_PRODUCTION_BUILD) {
    const profile = process.env.KOMANAVI_BUILD_PROFILE as keyof typeof EXPECTED_PROJECTS | undefined;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
    const expectedProject = profile ? EXPECTED_PROJECTS[profile] : undefined;
    let actualProject = '';
    try {
      actualProject = new URL(supabaseUrl).hostname.toLowerCase().replace(/\.supabase\.co$/, '');
    } catch {
      actualProject = '';
    }
    if (!expectedProject || actualProject !== expectedProject) {
      throw new Error('Production builds must use the matching KomaNavi QA or Release environment wrapper.');
    }
    if (process.env.NEXT_PUBLIC_ALLOW_NON_AC_JP !== 'false') {
      throw new Error('Client-side non-.ac.jp bypass must remain disabled for all static builds.');
    }
    if (profile === 'qa' && (process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED !== 'true' || process.env.ALLOW_NON_AC_JP !== 'true')) {
      throw new Error('QA build flags are not configured for the QA profile.');
    }
    if (profile === 'release' && (process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED !== 'false' || process.env.ALLOW_NON_AC_JP !== 'false')) {
      throw new Error('Release build flags are not configured for the Release profile.');
    }
  }
  return {
    ...(isDevServer ? { distDir: `.next-dev-${process.env.KOMANAVI_DEV_PORT || process.env.PORT || '3000'}` } : { output: 'export' as const }),
    images: {
      unoptimized: true,
    },
    devIndicators: false,
  };
}
