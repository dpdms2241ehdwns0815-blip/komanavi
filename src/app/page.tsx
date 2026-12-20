'use client';

import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { PageMainView } from './PageMainView';

export default function KomaNaviAppPage() {
  return (
    <AppErrorBoundary>
      <PageMainView />
    </AppErrorBoundary>
  );
}
