'use client';

import React from 'react';
import { TimetableChapterLayout } from '@/components/timetable/TimetableChapterLayout';
import type { MainViewLayoutProps, OverlayValues } from '@/components/timetable/TimetableChapterLayout';

/** Renders the composed timetable screen from its prepared view and overlay state. */
export function TimetableChapterMain({
  mainViewProps,
  overlayValues,
}: {
  mainViewProps: MainViewLayoutProps;
  overlayValues: OverlayValues;
}) {
  return <TimetableChapterLayout mainViewProps={mainViewProps} overlayValues={overlayValues} />;
}
