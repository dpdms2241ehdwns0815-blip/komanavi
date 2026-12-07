import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

export default function createNextConfig(phase: string): NextConfig {
  const isDevServer = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    ...(isDevServer ? { distDir: '.next-dev' } : { output: 'export' as const }),
    images: {
      unoptimized: true,
    },
    devIndicators: false,
  };
}
