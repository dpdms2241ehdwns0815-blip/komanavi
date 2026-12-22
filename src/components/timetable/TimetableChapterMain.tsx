'use client';

import React from 'react';
import { TimetableChapterLayout } from '@/components/timetable/TimetableChapterLayout';
import type {
  MainViewLayoutProps,
  OverlayValues,
  TimetableUnderlayBinding,
} from '@/components/timetable/TimetableChapterLayout';

/** Renders the composed timetable screen from its prepared view and overlay state. */
export function TimetableChapterMain({
  mainViewProps,
  overlayValues,
  underlay,
}: {
  mainViewProps: MainViewLayoutProps;
  overlayValues: OverlayValues;
  underlay?: TimetableUnderlayBinding;
}) {
  return (
    <TimetableChapterLayout
      mainViewProps={mainViewProps}
      overlayValues={overlayValues}
      underlay={underlay}
    />
  );
}
