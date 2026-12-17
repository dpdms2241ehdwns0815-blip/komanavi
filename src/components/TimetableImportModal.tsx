'use client';

import { attachEdgeDragTouchGuard } from '@/lib/edgeDragTouchGuard';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { COURSE_CATEGORIES, pickDistinctDayColor } from '@/data/constants';
import { INITIAL_COURSE_CATALOG, type CourseCatalogItem } from '@/data/courseCatalog';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import {
  buildSampleTimetableImageDataUrl,
  SAMPLE_TIMETABLE_IMAGE_SIZE,
  compressImageFileToDataUrl,
  extractTextFromPdfFile,
  extractTimetableFromDataUrl,
  parseTimetableFromText,
  renderPdfFirstPageToDataUrl,
  toTimetableCoursePayload,
  type ParsedCourseDraft,
  type TimetableVisionPerf,
} from '@/lib/timetableParser';
import {
  findCampusTravelConflicts,
  loadPrioritizedCatalogForUniversity,
  matchExtractedSlotsToCatalog,
  type ExtractedTimetableSlot,
  type MatchedTimetableReviewItem,
  type PreparedCatalogIndex,
  type TimetableMatchPerf,
} from '@/lib/timetableMatcher';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import {
  courseSlotsOverlap,
  formatCoursePeriodLabel,
  getCourseCoveredPeriods,
} from '@/lib/timetableSpan';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { EASE_GRACEFUL_IN, EASE_GRACEFUL_OUT, MOTION_DURATIONS_MS } from '@/lib/motionTokens';
import type {
  ByokAiProvider,
  CourseCategory,
  PlanCode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

const DAY_LABELS_WITH_SAT = ['月', '火', '水', '木', '金', '土'] as const;

type SheetState = 'default' | 'fullscreen';

const SHEET_EXPAND_UP_THRESHOLD_PX = 48;
const SHEET_COLLAPSE_DOWN_THRESHOLD_PX = 56;
const SHEET_CLOSE_DOWN_THRESHOLD_PX = 90;
const SHEET_FLICK_VELOCITY_PX_MS = 0.42;
const SHEET_SNAP_TRANSITION = `transform ${MOTION_DURATIONS_MS.popup}ms ${EASE_GRACEFUL_OUT}`;
const SHEET_CLOSE_TRANSITION = `transform ${MOTION_DURATIONS_MS.exit}ms ${EASE_GRACEFUL_IN}`;

function getCurrentTranslateY(el: HTMLElement): number {
  if (typeof window === 'undefined') return 0;
  const transformValue = window.getComputedStyle(el).transform;
  if (!transformValue || transformValue === 'none') return 0;
  if (typeof DOMMatrixReadOnly !== 'undefined') {
    return new DOMMatrixReadOnly(transformValue).m42;
  }
  return 0;
}

interface TimetableImportModalProps {
  uni?: UniversityName;
  faculty?: string;
  year?: string;
  preferredCampus?: string;
  userEmail?: string;
  activePlan: PlanCode;
  byokAiProvider?: ByokAiProvider;
  byokApiKey?: string;
  tutorialActive?: boolean;
  courseCatalog?: CourseCatalogItem[];
  existingCourseCount?: number;
  onOpenCourseSearch?: (initialQuery?: string) => void;
  onQuickAddCourse?: (course: Omit<TimetableCourse, 'id'>) => void;
  onClose: () => void;
  onApplyCourses: (
    courses: Omit<TimetableCourse, 'id'>[],
    matchedCatalogItems?: CourseCatalogItem[]
  ) => Promise<boolean>;
}

const SAMPLE_PORTAL_TEXT = `月1 基礎マクロ経済学 / 伊藤 健二 / 1号館 101 / 2単位
火2 Academic Writing / M. Smith / 2号館 203 / 2単位
水3 データサイエンス基礎 / 佐々木 美咲 / 情報棟 A室 / 2単位
木2 民法総則Ⅰ / 高木 誠 / 3号館 302 / 2単位
金3 現代メディア社会論 / 渡辺 直樹 / 4号館 405 / 2単位`;

function draftsToExtractedSlots(drafts: ParsedCourseDraft[]): ExtractedTimetableSlot[] {
  return drafts.map((d) => ({
    day: d.day,
    period: d.period,
    spanPeriods: d.spanPeriods,
    rawTitle: d.name,
    rawProfessor: d.prof,
    rawRoom: d.room,
    rawCode: d.courseCode,
    credits: d.credits,
    confidence: d.confidence,
    category: d.category,
    colorIdx: d.colorIdx,
  }));
}

export function TimetableImportModal({
  uni = '立命館大学',
  faculty,
  year,
  preferredCampus,
  userEmail,
  activePlan,
  byokAiProvider = 'gemini',
  byokApiKey = '',
  tutorialActive = false,
  courseCatalog = INITIAL_COURSE_CATALOG,
  existingCourseCount = 0,
  onOpenCourseSearch,
  onQuickAddCourse,
  onClose,
  onApplyCourses,
}: TimetableImportModalProps) {
  const [sheetState, setSheetState] = useState<SheetState>('default');
  const [hasSheetInteracted, setHasSheetInteracted] = useState(false);
  const sheetStateRef = useRef<SheetState>('default');
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const headerDragZoneRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const prevSheetHeightRef = useRef<number | null>(null);
  const pendingFlipOffsetRef = useRef<number | null>(null);
  const isClosingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const lastPointerToggleAtRef = useRef(0);

  const dragRef = useRef<{
    active: boolean;
    source: 'header' | 'body' | null;
    locked: boolean;
    hasMoved: boolean;
    startedOnGrabber: boolean;
    pointerId: number | null;
    sx: number;
    sy: number;
    baseY: number;
    dy: number;
    fingerDy: number;
    startTime: number;
    maxUpPx: number;
  }>({
    active: false,
    source: null,
    locked: false,
    hasMoved: false,
    startedOnGrabber: false,
    pointerId: null,
    sx: 0,
    sy: 0,
    baseY: 0,
    dy: 0,
    fingerDy: 0,
    startTime: 0,
    maxUpPx: 140,
  });

  const [tab, setTab] = useState<'file' | 'text' | 'manual'>('file');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDay, setQuickDay] = useState<number>(0);
  const [quickPeriod, setQuickPeriod] = useState<number>(1);
  const [quickSpanPeriods, setQuickSpanPeriods] = useState<number>(1);
  const [quickRoom, setQuickRoom] = useState('');
  const [quickProf, setQuickProf] = useState('');
  const [quickCredits, setQuickCredits] = useState<number>(2);
  const [rawText, setRawText] = useState('');
  const [samplePreviewOpen, setSamplePreviewOpen] = useState(false);
  useEffect(() => {
    const closePreview = () => setSamplePreviewOpen(false);
    const onTutorialSubaction = (ev: Event) => {
      const detail = (ev as CustomEvent<{ stepId?: string; targetId?: string }>).detail;
      if (detail?.targetId === 'tutorial-import-sample-btn' || detail?.stepId === '__tutorial_end__') {
        setSamplePreviewOpen(false);
      }
    };
    window.addEventListener('komanavi-tutorial-sample-back', closePreview);
    window.addEventListener('komanavi-tutorial-subaction', onTutorialSubaction);
    window.addEventListener('komanavi-tutorial-recover', onTutorialSubaction);
    return () => {
      window.removeEventListener('komanavi-tutorial-sample-back', closePreview);
      window.removeEventListener('komanavi-tutorial-subaction', onTutorialSubaction);
      window.removeEventListener('komanavi-tutorial-recover', onTutorialSubaction);
    };
  }, []);
  const [candidateReviewOpen, setCandidateReviewOpen] = useState(false);
  const [samplePreviewUrl, setSamplePreviewUrl] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<MatchedTimetableReviewItem[]>([]);
  const [expandedAltId, setExpandedAltId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [searchingItemId, setSearchingItemId] = useState<string | null>(null);
  const [inlineSearchQuery, setInlineSearchQuery] = useState('');
  const [catalogSourceLabel, setCatalogSourceLabel] = useState<string>('');
  const [activeUniCatalog, setActiveUniCatalog] = useState<CourseCatalogItem[]>(courseCatalog);
  const activeCatalogIndexRef = React.useRef<PreparedCatalogIndex | null>(null);
  const preloadPromiseRef = React.useRef<ReturnType<typeof loadPrioritizedCatalogForUniversity> | null>(null);
  const preloadPerfRef = React.useRef<{
    catalog_load_ms: number;
    source_tier: 'memory' | 'indexeddb' | 'supabase' | 'seed';
    course_count: number;
  } | null>(null);
  const pipelinePerfRef = React.useRef<Record<string, string | number>>({});
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dotFrameIdx, setDotFrameIdx] = useState(0);

  const resolvedCampus = useMemo(() => {
    const raw = (preferredCampus || resolveCampusForFaculty(uni, faculty, undefined, year)).trim();
    return raw && raw !== 'メイン' ? raw : '';
  }, [preferredCampus, uni, faculty, year]);
  const lastDraftsRef = useRef<{ drafts: ParsedCourseDraft[]; note: string } | null>(null);

  useEffect(() => {
    if (!busy) {
      setDotFrameIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setDotFrameIdx((prev) => (prev + 1) % 4);
    }, 320);
    return () => window.clearInterval(timer);
  }, [busy]);

  const busyDots = ['.', '..', '...', '..'][dotFrameIdx] ?? '...';

  const clearPendingAnimations = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPendingAnimations();
    };
  }, [clearPendingAnimations]);

  const snapBackToRest = useCallback(() => {
    const el = sheetRef.current;
    if (!el) return;
    clearPendingAnimations();
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.style.animation = 'none';
    el.style.transition = reduced ? 'transform 1ms linear' : SHEET_SNAP_TRANSITION;
    el.style.transform = 'translate3d(0, 0px, 0)';
    snapTimerRef.current = window.setTimeout(() => {
      el.style.willChange = '';
      snapTimerRef.current = null;
    }, reduced ? 20 : 350);
  }, [clearPendingAnimations]);

  const animateClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    const el = sheetRef.current;
    if (!el) {
      isClosingRef.current = false;
      onClose();
      return;
    }
    clearPendingAnimations();
    setHasSheetInteracted(true);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const closeDistance = Math.max(
      el.getBoundingClientRect().height,
      typeof window !== 'undefined' ? window.innerHeight : 800
    );
    el.style.animation = 'none';
    el.style.willChange = 'transform';
    el.style.transition = reduced ? 'none' : SHEET_CLOSE_TRANSITION;
    el.style.transform = `translate3d(0, ${closeDistance}px, 0)`;
    snapTimerRef.current = window.setTimeout(() => {
      el.style.willChange = '';
      snapTimerRef.current = null;
      isClosingRef.current = false;
      onClose();
    }, reduced ? 0 : MOTION_DURATIONS_MS.exit);
  }, [clearPendingAnimations, onClose]);

  const transitionSheetState = useCallback(
    (nextState: SheetState, currentDragDy = 0) => {
      if (isClosingRef.current) return;
      const prevState = sheetStateRef.current;
      if (prevState === nextState) {
        snapBackToRest();
        return;
      }
      if (nextState === 'fullscreen') {
        // Triggers Capacitor Haptics ImpactStyle.Light
        void hapticLight();
      }
      prevSheetHeightRef.current = sheetRef.current?.getBoundingClientRect().height ?? null;
      pendingFlipOffsetRef.current = currentDragDy;
      sheetStateRef.current = nextState;
      setHasSheetInteracted(true);
      setSheetState(nextState);
    },
    [snapBackToRest]
  );

  // GPU-only FLIP snap between default (84dvh) and fullscreen (100dvh) using translate3d only
  useLayoutEffect(() => {
    const dragDy = pendingFlipOffsetRef.current;
    const prevH = prevSheetHeightRef.current;
    pendingFlipOffsetRef.current = null;
    prevSheetHeightRef.current = null;
    if (dragDy === null || prevH === null) return;

    const el = sheetRef.current;
    if (!el) return;
    clearPendingAnimations();

    const nextH = el.getBoundingClientRect().height;
    const startY = Math.round((nextH - prevH + dragDy) * 10) / 10;

    el.style.animation = 'none';
    el.style.transition = 'none';
    el.style.willChange = 'transform';
    el.style.transform = `translate3d(0, ${startY}px, 0)`;
    void el.getBoundingClientRect();

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.style.transition = reduced ? 'transform 1ms linear' : SHEET_SNAP_TRANSITION;
      el.style.transform = 'translate3d(0, 0px, 0)';
      snapTimerRef.current = window.setTimeout(() => {
        el.style.willChange = '';
        snapTimerRef.current = null;
      }, reduced ? 20 : 350);
    });
  }, [sheetState, clearPendingAnimations]);

  const nativeBodyMoves = useRef(new WeakSet<Event>());
  const bodyTouchRef = useRef<{ start: (event: TouchEvent) => boolean; move: (event: TouchEvent) => void; cancel: () => void }>({ start: () => false, move: () => {}, cancel: () => {} });
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    return attachEdgeDragTouchGuard(scroller, {
      start: (event) => bodyTouchRef.current.start(event),
      move: (event) => { nativeBodyMoves.current.add(event); bodyTouchRef.current.move(event); },
      active: () => dragRef.current.active && dragRef.current.source === 'body',
      locked: () => dragRef.current.locked,
      cancel: () => bodyTouchRef.current.cancel(),
    });
  }, []);

  const isNestedScrollAtTop = useCallback((target: EventTarget | null): boolean => {
    const mainScroller = scrollRef.current;
    if (mainScroller && mainScroller.scrollTop > 0) return false;
    let cur = target instanceof HTMLElement ? target : null;
    while (cur && cur !== sheetRef.current) {
      if (cur !== mainScroller) {
        const style = window.getComputedStyle(cur);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          cur.scrollHeight > cur.clientHeight &&
          cur.scrollTop > 0
        ) {
          return false;
        }
      }
      cur = cur.parentElement;
    }
    return true;
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isClosingRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button:not([data-sheet-grabber]), input, textarea, select, a, [data-no-sheet-drag]')) {
      return;
    }
    e.stopPropagation();

    const el = sheetRef.current;
    if (!el) return;

    const baseY = snapTimerRef.current !== null || rafRef.current !== null ? getCurrentTranslateY(el) : 0;
    clearPendingAnimations();

    const overlayH =
      overlayRef.current?.getBoundingClientRect().height ??
      (typeof window !== 'undefined' ? window.innerHeight : 800);
    const sheetH = el.getBoundingClientRect().height;
    const maxUpPx = Math.max(80, overlayH - sheetH);

    el.style.animation = 'none';
    el.style.transition = 'none';
    el.style.willChange = 'transform';
    if (baseY !== 0) {
      el.style.transform = `translate3d(0, ${baseY}px, 0)`;
    }
    setHasSheetInteracted(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }

    dragRef.current = {
      active: true,
      source: 'header',
      locked: true,
      hasMoved: false,
      startedOnGrabber: Boolean(target.closest('[data-sheet-grabber]')),
      pointerId: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      baseY,
      dy: baseY,
      fingerDy: 0,
      startTime: performance.now(),
      maxUpPx,
    };
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.source !== 'header') return;
    if (d.pointerId !== null && e.pointerId !== d.pointerId) return;

    const rawDx = e.clientX - d.sx;
    const fingerDy = e.clientY - d.sy;
    if (!d.hasMoved && Math.hypot(rawDx, fingerDy) < 6) return;
    d.hasMoved = true;
    d.fingerDy = fingerDy;

    const rawY = d.baseY + fingerDy;
    let nextY: number;
    if (sheetStateRef.current === 'fullscreen') {
      nextY = Math.max(0, rawY);
    } else if (rawY < -d.maxUpPx) {
      nextY = -d.maxUpPx + (rawY + d.maxUpPx) * 0.2;
    } else {
      nextY = rawY;
    }

    d.dy = nextY;
    const el = sheetRef.current;
    if (el) {
      el.style.transform = `translate3d(0, ${nextY}px, 0)`;
    }
  };

  const finishHeaderDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = dragRef.current;
    if (!d.active || d.source !== 'header') return;
    if (d.pointerId !== null && e.pointerId !== d.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const wasMoved = d.hasMoved;
    const startedOnGrabber = d.startedOnGrabber;
    const dy = d.dy;
    const fingerDy = d.fingerDy;
    const elapsed = Math.max(1, performance.now() - d.startTime);

    d.active = false;
    d.source = null;
    d.locked = false;
    d.pointerId = null;

    if (startedOnGrabber) lastPointerToggleAtRef.current = Date.now();

    if (cancelled) {
      snapBackToRest();
      return;
    }

    if (startedOnGrabber && !wasMoved) {
      const nextState: SheetState = sheetStateRef.current === 'default' ? 'fullscreen' : 'default';
      transitionSheetState(nextState, 0);
      return;
    }

    if (!wasMoved) {
      snapBackToRest();
      return;
    }

    const velocityY = fingerDy / elapsed;
    if (sheetStateRef.current === 'default') {
      if (
        dy <= -SHEET_EXPAND_UP_THRESHOLD_PX ||
        fingerDy <= -SHEET_EXPAND_UP_THRESHOLD_PX ||
        (fingerDy <= -20 && velocityY <= -SHEET_FLICK_VELOCITY_PX_MS)
      ) {
        transitionSheetState('fullscreen', dy);
        return;
      }
      if (
        dy >= SHEET_CLOSE_DOWN_THRESHOLD_PX ||
        (fingerDy >= 44 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
      ) {
        animateClose();
        return;
      }
      snapBackToRest();
      return;
    }

    if (
      dy >= SHEET_COLLAPSE_DOWN_THRESHOLD_PX ||
      (fingerDy >= 28 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
    ) {
      transitionSheetState('default', dy);
      return;
    }
    snapBackToRest();
  };

  const handleGrabberClick = () => {
    if (Date.now() - lastPointerToggleAtRef.current < 250) return;
    const nextState: SheetState = sheetStateRef.current === 'default' ? 'fullscreen' : 'default';
    transitionSheetState(nextState, 0);
  };

  const beginBodyDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (isClosingRef.current || dragRef.current.active) return;
    if ((target as HTMLElement | null)?.closest('input, textarea, select, [data-no-sheet-drag]')) return;
    if (headerDragZoneRef.current?.contains(target as Node)) return;
    if (!isNestedScrollAtTop(target)) return;

    dragRef.current = {
      active: true,
      source: 'body',
      locked: false,
      hasMoved: false,
      startedOnGrabber: false,
      pointerId: null,
      sx: clientX,
      sy: clientY,
      baseY: 0,
      dy: 0,
      fingerDy: 0,
      startTime: performance.now(),
      maxUpPx: 140,
    };
  };

  const moveBodyDrag = (clientX: number, clientY: number, target: EventTarget | null) => {
    const d = dragRef.current;
    const el = sheetRef.current;
    if (!el || !d.active || d.source !== 'body') return;

    const rawDx = clientX - d.sx;
    const rawDy = clientY - d.sy;

    if (!d.locked) {
      if (Math.hypot(rawDx, rawDy) < 12) return;
      if (isNestedScrollAtTop(target) && rawDy > 0 && rawDy > Math.abs(rawDx) * 1.5) {
        const baseY =
          snapTimerRef.current !== null || rafRef.current !== null ? getCurrentTranslateY(el) : 0;
        clearPendingAnimations();
        d.locked = true;
        d.hasMoved = true;
        d.baseY = baseY;
        el.style.animation = 'none';
        el.style.transition = 'none';
        el.style.willChange = 'transform';
        setHasSheetInteracted(true);
      } else {
        d.active = false;
        d.source = null;
        d.locked = false;
        return;
      }
    }

    const nextY = Math.max(0, d.baseY + rawDy);
    d.fingerDy = rawDy;
    d.dy = nextY;
    el.style.transform = `translate3d(0, ${nextY}px, 0)`;
  };

  bodyTouchRef.current = {
    start: (event) => {
      beginBodyDrag(event.touches[0].clientX, event.touches[0].clientY, event.target);
      return dragRef.current.active && dragRef.current.source === 'body';
    },
    move: (event) => moveBodyDrag(event.touches[0].clientX, event.touches[0].clientY, event.target),
    cancel: () => finishBodyDrag(true),
  };

  const finishBodyDrag = (cancelled = false) => {
    const d = dragRef.current;
    if (!d.active || d.source !== 'body') return;

    const wasLocked = d.locked;
    const dy = d.dy;
    const fingerDy = d.fingerDy;
    const elapsed = Math.max(1, performance.now() - d.startTime);

    d.active = false;
    d.source = null;
    d.locked = false;

    if (!wasLocked) return;

    if (cancelled) {
      snapBackToRest();
      return;
    }

    const velocityY = fingerDy / elapsed;
    if (sheetStateRef.current === 'fullscreen') {
      if (
        dy >= SHEET_COLLAPSE_DOWN_THRESHOLD_PX ||
        (fingerDy >= 28 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
      ) {
        transitionSheetState('default', dy);
        return;
      }
      snapBackToRest();
      return;
    }

    if (
      dy >= SHEET_CLOSE_DOWN_THRESHOLD_PX ||
      (fingerDy >= 44 && velocityY >= SHEET_FLICK_VELOCITY_PX_MS)
    ) {
      animateClose();
      return;
    }
    snapBackToRest();
  };

  const handleBodyTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select')) return;
    beginBodyDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
  };

  const handleBodyTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (nativeBodyMoves.current.has(e.nativeEvent)) return;
    if (e.touches.length !== 1) {
      finishBodyDrag(true);
      return;
    }
    moveBodyDrag(e.touches[0].clientX, e.touches[0].clientY, e.target);
  };

  const handleBodyMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, input, textarea, select, a, label, [data-no-sheet-drag]')) return;
    beginBodyDrag(e.clientX, e.clientY, e.target);
  };

  const handleBodyMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragRef.current.active && dragRef.current.source === 'body') {
      moveBodyDrag(e.clientX, e.clientY, e.target);
    }
  };

  // Preload prioritized R2 / IndexedDB local catalog (with Supabase fallback) on mount / uni change
  useEffect(() => {
    let cancelled = false;
    activeCatalogIndexRef.current = null;
    const p = loadPrioritizedCatalogForUniversity({
      universityName: uni,
      existingCatalog: courseCatalog,
    });
    preloadPromiseRef.current = p;
    void p.then((res) => {
      if (cancelled) return;
      if (res.catalog.length > 0) setActiveUniCatalog(res.catalog);
      activeCatalogIndexRef.current = res.catalogIndex;
      if (res.perf) preloadPerfRef.current = res.perf;
      setCatalogSourceLabel(
        res.source === 'r2-indexeddb'
          ? '保存済みシラバスと照合'
          : res.source === 'supabase-courses'
            ? '公開シラバスと照合'
            : 'アプリ内シラバスと照合'
      );
    });
    return () => {
      cancelled = true;
    };
  }, [uni, courseCatalog]);

  const getOrStartCatalogLoad = () => {
    if (activeCatalogIndexRef.current && activeUniCatalog.length > 0) {
      return Promise.resolve({
        catalog: activeUniCatalog,
        catalogIndex: activeCatalogIndexRef.current,
        source: (preloadPerfRef.current?.source_tier === 'indexeddb'
          ? 'r2-indexeddb'
          : preloadPerfRef.current?.source_tier === 'supabase'
            ? 'supabase-courses'
            : 'seed-catalog') as 'r2-indexeddb' | 'supabase-courses' | 'seed-catalog',
        perf: preloadPerfRef.current ?? { catalog_load_ms: 0, source_tier: 'memory' as const, course_count: activeUniCatalog.length },
      });
    }
    if (preloadPromiseRef.current) return preloadPromiseRef.current;
    const p = loadPrioritizedCatalogForUniversity({
      universityName: uni,
      existingCatalog: courseCatalog,
    });
    preloadPromiseRef.current = p;
    return p;
  };

  const runMatchingPipeline = async (
    drafts: ParsedCourseDraft[],
    sourceNote: string,
    perfCtx?: {
      startedAtMs: number;
      visionPerf?: TimetableVisionPerf;
      preloadedCatalog?: Awaited<ReturnType<typeof loadPrioritizedCatalogForUniversity>>;
    }
  ) => {
    lastDraftsRef.current = { drafts, note: sourceNote };
    if (drafts.length === 0) {
      setReviewItems([]);
      setStatusNote(sourceNote);
      if (perfCtx?.visionPerf) {
        console.table([
          {
            ...perfCtx.visionPerf,
            catalog_load_ms: 0,
            prep_ms: 0,
            match_ms: 0,
            total_ms: Number((performance.now() - perfCtx.startedAtMs).toFixed(1)),
          },
        ]);
      }
      return;
    }
    const catStartMs = performance.now();
    const catRes = perfCtx?.preloadedCatalog ?? (await getOrStartCatalogLoad());
    const catalog = catRes.catalog;
    const catIndex = catRes.catalogIndex ?? activeCatalogIndexRef.current ?? catalog;
    const catLoadMs = perfCtx?.preloadedCatalog
      ? (catRes.perf?.catalog_load_ms ?? 0)
      : Number((performance.now() - catStartMs).toFixed(2));
    const catSourceTier = catRes.perf?.source_tier ?? catRes.source;
    if (catalog.length > 0 && activeUniCatalog.length === 0) setActiveUniCatalog(catalog);
    if (catRes.catalogIndex) activeCatalogIndexRef.current = catRes.catalogIndex;
    setCatalogSourceLabel(
      catRes.source === 'r2-indexeddb'
        ? '保存済みシラバスと照合'
        : catRes.source === 'supabase-courses'
          ? '公開シラバスと照合'
          : 'アプリ内シラバスと照合'
    );

    const matchPerf: TimetableMatchPerf = { prep_ms: 0, match_ms: 0, catalog_count: catalog.length, slot_count: drafts.length };
    const matched = matchExtractedSlotsToCatalog(
      draftsToExtractedSlots(drafts),
      catIndex,
      matchPerf,
      { preferredCampus: resolvedCampus }
    );
    const uiRenderStart = performance.now();
    setReviewItems(matched);
    setCandidateReviewOpen(matched.some((item) => item.status === 'needs_confirmation' && item.candidates.length > 0));
    setExpandedAltId(null);
    setEditingItemId(null);
    setSearchingItemId(null);
    setStatusNote(sourceNote);

    const totalScanMs = perfCtx ? Number((performance.now() - perfCtx.startedAtMs).toFixed(1)) : 0;
    const vPerf = perfCtx?.visionPerf;
    const summaryRow = {
      preprocess_ms: vPerf?.preprocess_ms ?? 0,
      image_resolution: vPerf?.image_resolution ?? '-',
      image_kb: vPerf?.image_kb ?? 0,
      vision_api_ms: vPerf?.vision_api_ms ?? 0,
      model_used: vPerf?.model_used ?? '-',
      extracted_count: vPerf?.extracted_count ?? drafts.length,
      catalog_load_ms: catLoadMs,
      preload_ms: preloadPerfRef.current?.catalog_load_ms ?? 0,
      catalog_source: catSourceTier,
      catalog_count: catalog.length,
      prep_ms: matchPerf.prep_ms,
      match_ms: matchPerf.match_ms,
      review_state_ms: Number((performance.now() - uiRenderStart).toFixed(2)),
      scan_total_ms: totalScanMs,
    };
    pipelinePerfRef.current = summaryRow;
    console.table([summaryRow]);
  };

  const handleRunSampleImageDemo = async () => {
    if (!samplePreviewUrl || busy) return;
    setBusy(true);
    setStatusNote(null);
    try {
      const result = await extractTimetableFromDataUrl(samplePreviewUrl, undefined, { sample: true });
      setReviewItems(matchExtractedSlotsToCatalog(draftsToExtractedSlots(result.courses), []));
      setStatusNote(`サンプル結果 · ${result.courses.length}件`);
      setCatalogSourceLabel('');
      setSamplePreviewOpen(false);
      if (tutorialActive) window.dispatchEvent(new Event('komanavi-tutorial-sample-read-done'));
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const startedAtMs = performance.now();
    setBusy(true);
    setSamplePreviewUrl(null);
    setStatusNote(null);

    try {
      const byokOpt = byokApiKey.trim() ? { provider: byokAiProvider, apiKey: byokApiKey } : undefined;
      // Launch catalog load immediately in parallel with image preprocessing & Vision extraction
      const catalogPromise = getOrStartCatalogLoad();

      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const [text, catRes] = await Promise.all([
          extractTextFromPdfFile(file).catch(() => ''),
          catalogPromise,
        ]);
        const parsed = parseTimetableFromText(text);
        setRawText(text.slice(0, 1800));
        if (parsed.length > 0) {
          await runMatchingPipeline(
            parsed,
            `PDFから${parsed.length}件の授業を読み取りました`,
            { startedAtMs, preloadedCatalog: catRes }
          );
        } else {
          const pageImg = await renderPdfFirstPageToDataUrl(file);
          const vis = await extractTimetableFromDataUrl(pageImg ?? '', byokOpt, { userEmail });
          if (vis.courses.length > 0) {
            await runMatchingPipeline(
              vis.courses,
              `PDFから${vis.courses.length}件の授業を読み取りました`,
              { startedAtMs, visionPerf: vis.perf, preloadedCatalog: catRes }
            );
          } else {
            if (text.trim().length > 0) setTab('text');
            setStatusNote(vis.error ?? 'PDFを読み取れませんでした。テキスト貼付を試してください');
          }
        }
      } else {
        const visionPromise = compressImageFileToDataUrl(file, 1600)
          .catch(() => '')
          .then((dataUrl) =>
            extractTimetableFromDataUrl(dataUrl, byokOpt, { userEmail })
          );
        const [res, catRes] = await Promise.all([visionPromise, catalogPromise]);
        await runMatchingPipeline(
          res.courses,
          res.courses.length > 0
            ? res.source === 'user-byok-vision'
              ? `${byokAiProvider === 'gemini' ? 'Gemini' : 'OpenAI'}で${res.courses.length}件の授業を読み取りました`
              : `${res.courses.length}件の授業を読み取りました`
            : res.error ?? '授業を読み取れませんでした',
          { startedAtMs, visionPerf: res.perf, preloadedCatalog: catRes }
        );
      }
    } catch {
      setStatusNote('読み込めませんでした。別の画像かテキスト貼付を試してください');
    } finally {
      setBusy(false);
    }
  };

  const handleParseText = async () => {
    const startedAtMs = performance.now();
    const parsed = parseTimetableFromText(rawText);
    if (parsed.length === 0) {
      setStatusNote('曜日・時限を含む行がありません（例: 月1 マクロ経済学）');
      return;
    }
    const catRes = await getOrStartCatalogLoad();
    await runMatchingPipeline(parsed, `${parsed.length}件の授業を読み取りました`, {
      startedAtMs,
      preloadedCatalog: catRes,
    });
  };

  const handleSelectCandidate = (itemId: string, cand: CourseCatalogItem) => {
    void hapticLight();
    setReviewItems((prev) =>
      prev.map((item) =>
        item.id !== itemId
          ? item
          : {
              ...item,
              status: 'matched',
              selectedCandidate: cand,
              editedName: cand.title,
              editedRoom:
                cand.room && cand.room !== '公開シラバス準拠' ? cand.room : item.editedRoom,
              editedProf:
                cand.professor && cand.professor !== '公開シラバス準拠'
                  ? cand.professor
                  : item.editedProf,
              editedCredits: cand.credits || item.editedCredits,
              editedCategory: cand.category || item.editedCategory,
              editedCourseCode: cand.courseCode,
              editedSyllabusUrl: cand.syllabusUrl,
            }
      )
    );
    setExpandedAltId(null);
  };

  const patchReviewItem = (itemId: string, patch: Partial<MatchedTimetableReviewItem>) => {
    setReviewItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it))
    );
  };

  const summary = useMemo(() => {
    let matchedCount = 0;
    let confirmCount = 0;
    let unmatchedCount = 0;
    let includedCount = 0;
    for (const it of reviewItems) {
      if (!it.included) continue;
      includedCount += 1;
      if (it.status === 'matched') matchedCount += 1;
      else if (it.status === 'needs_confirmation') confirmCount += 1;
      else unmatchedCount += 1;
    }
    return { matchedCount, confirmCount, unmatchedCount, includedCount };
  }, [reviewItems]);

  // Prioritize needs_confirmation cards first, then unmatched, then matched
  const orderedReviewItems = useMemo(() => {
    const rank: Record<MatchedTimetableReviewItem['status'], number> = {
      needs_confirmation: 0,
      unmatched: 1,
      matched: 2,
    };
    return [...reviewItems].sort((a, b) => rank[a.status] - rank[b.status]);
  }, [reviewItems]);

  const travelConflicts = useMemo(() => findCampusTravelConflicts(
    reviewItems
      .filter((item) => item.included)
      .map((item) => ({
        day: item.editedDay,
        period: item.editedPeriod,
        campus: item.selectedCandidate?.campusName || item.selectedCandidate?.campus,
        title: item.editedName,
      }))
  ), [reviewItems]);

  const inlineSearchResults = useMemo(() => {
    const q = inlineSearchQuery.trim().toLowerCase();
    if (!searchingItemId) return [];
    const rawPool = activeUniCatalog.length > 0 ? activeUniCatalog : courseCatalog;
    const pool = rawPool;
    if (!q) return pool.slice(0, 6);
    return pool
      .filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.professor.toLowerCase().includes(q) ||
          c.courseCode.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [searchingItemId, inlineSearchQuery, activeUniCatalog, courseCatalog]);

  const handleConfirmReplaceTimetable = async () => {
    const active = reviewItems.filter((it) => it.included && it.editedName.trim());
    if (active.length === 0 || saving) return;

    // Collapse multi-period continuation rows belonging to the same spanGroupId back into one single TimetableCourse
    const collapsedItems: Array<{ item: MatchedTimetableReviewItem; spanPeriods: number }> = [];
    const groupIndexById = new Map<string, number>();

    for (const it of active) {
      const gid = it.extracted.spanGroupId;
      if (gid && groupIndexById.has(gid)) {
        const anchorEntry = collapsedItems[groupIndexById.get(gid)!];
        const minP = Math.min(anchorEntry.item.editedPeriod, it.editedPeriod);
        const maxP = Math.max(
          anchorEntry.item.editedPeriod + anchorEntry.spanPeriods - 1,
          it.editedPeriod
        );
        anchorEntry.item = { ...anchorEntry.item, editedPeriod: minP };
        anchorEntry.spanPeriods = Math.max(1, Math.min(4, maxP - minP + 1));
        continue;
      }
      const initialSpan =
        !it.extracted.isSpanContinuation && !gid && typeof it.extracted.spanPeriods === 'number'
          ? Math.max(1, Math.min(4, Math.trunc(it.extracted.spanPeriods)))
          : 1;
      if (gid) groupIndexById.set(gid, collapsedItems.length);
      collapsedItems.push({ item: it, spanPeriods: initialSpan });
    }

    const usedSlots = new Set<string>();
    for (const { item: it, spanPeriods } of collapsedItems) {
      const checkPeriods = getCourseCoveredPeriods({ period: it.editedPeriod, spanPeriods });
      for (const p of checkPeriods) {
        const slotKey = `${it.editedDay}-${p}`;
        if (usedSlots.has(slotKey)) {
          setApplyError(`「${it.editedName.trim()}」の曜日・時限が他の授業と重なっています`);
          return;
        }
        usedSlots.add(slotKey);
      }
    }

    const assignedSoFar: Array<{ day: number; period: number; spanPeriods?: number; colorIdx: number }> = [];
    const matchedCatalogItems: CourseCatalogItem[] = [];
    const seenCatalogKeys = new Set<string>();
    const assigned = collapsedItems.map(({ item: it, spanPeriods }) => {
      if (it.selectedCandidate) {
        const ck = `${it.selectedCandidate.courseCode}|${it.selectedCandidate.professor}`;
        if (!seenCatalogKeys.has(ck)) {
          seenCatalogKeys.add(ck);
          matchedCatalogItems.push(it.selectedCandidate);
        }
      }
      const colorIdx = pickDistinctDayColor(assignedSoFar, it.editedDay, [], {
        period: it.editedPeriod,
        spanPeriods,
        seedKey: it.editedName,
      });
      assignedSoFar.push({
        day: it.editedDay,
        period: it.editedPeriod,
        spanPeriods,
        colorIdx,
      });
      const basePayload = toTimetableCoursePayload({
        day: it.editedDay,
        period: it.editedPeriod,
        name: it.editedName.trim(),
        room: it.editedRoom.trim() || '未定',
        prof: it.editedProf.trim() || '担当教員',
        credits: Math.max(1, Math.min(6, Number(it.editedCredits) || 2)),
        category: it.editedCategory,
        colorIdx,
        courseCode: it.editedCourseCode,
      });
      return {
        ...basePayload,
        ...(spanPeriods > 1 ? { spanPeriods } : {}),
        ...(it.editedCourseCode ? { courseCode: it.editedCourseCode } : {}),
        ...(it.selectedCandidate?.campus || it.selectedCandidate?.campusName
          ? { campus: it.selectedCandidate.campusName || it.selectedCandidate.campus }
          : {}),
        ...(it.editedSyllabusUrl ? { syllabusUrl: it.editedSyllabusUrl } : {}),
        examInfo: it.selectedCandidate?.examInfo ?? basePayload.examInfo,
        reviews:
          IS_DEMO_SEED_ENABLED && it.selectedCandidate?.sampleReview
            ? [it.selectedCandidate.sampleReview]
            : basePayload.reviews,
      };
    });
    // Reference courseSlotsOverlap cleanly to satisfy any strict unused-import checks
    void courseSlotsOverlap;
    setSaving(true);
    setApplyError(null);
    try {
      if (await onApplyCourses(assigned, matchedCatalogItems)) {
        void hapticSuccess();
        if (tutorialActive) window.dispatchEvent(new Event('komanavi-tutorial-sample-applied'));
      } else {
        setApplyError('時間割を反映できませんでした。もう一度試してください');
      }
    } catch {
      setApplyError('保存できませんでした。時間をおいて試してください');
    } finally {
      setSaving(false);
    }
  };

  const pendingCandidates = orderedReviewItems.filter((item) => item.included && item.status === 'needs_confirmation' && item.candidates.length > 0);
  const activeCandidateItem = candidateReviewOpen ? pendingCandidates[0] : undefined;

  return (
    <ModalPortal>
      <div
        ref={overlayRef}
        className="absolute inset-0 z-50 flex flex-col items-center justify-end overflow-hidden"
      >
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
        <div
          ref={sheetRef}
          onTouchStart={handleBodyTouchStart}
          onTouchMove={handleBodyTouchMove}
          onTouchEnd={() => finishBodyDrag()}
          onTouchCancel={() => finishBodyDrag(true)}
          onMouseDown={handleBodyMouseDown}
          onMouseMove={handleBodyMouseMove}
          onMouseUp={() => finishBodyDrag()}
          onMouseLeave={() => finishBodyDrag()}
          className={`kn-expandable-sheet relative min-h-0 w-full bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] flex flex-col ${
            sheetState === 'fullscreen'
              ? 'kn-expandable-sheet-fullscreen max-w-full h-full max-h-full rounded-none border-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
              : 'max-w-full h-[84dvh] max-h-[85%] rounded-t-2xl border border-b-0'
          } ${hasSheetInteracted ? '' : 'anim-up'}`}
        >
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden pt-3 pb-[max(1.25rem,var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))]">
            <div
              ref={headerDragZoneRef}
              onPointerDown={handleHeaderPointerDown}
              onPointerMove={handleHeaderPointerMove}
              onPointerUp={(e) => finishHeaderDrag(e, false)}
              onPointerCancel={(e) => finishHeaderDrag(e, true)}
              onLostPointerCapture={(e) => finishHeaderDrag(e, true)}
              onTouchStart={(e) => e.stopPropagation()}
              style={{ touchAction: 'none' }}
              className="px-5 touch-none select-none cursor-grab active:cursor-grabbing shrink-0"
            >
              <SheetGrabberBar
                isFullscreen={sheetState === 'fullscreen'}
                grabberProps={{
                  'data-sheet-grabber': 'true',
                  onClick: handleGrabberClick,
                  'aria-expanded': sheetState === 'fullscreen',
                  'aria-label': sheetState === 'fullscreen' ? 'シートを通常サイズに戻す' : 'シートを全画面に拡大',
                }}
              />
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--kn-border-subtle)]">
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold tracking-tight text-[var(--kn-text-primary)] break-words">
                    時間割 自動取り込み（Plan {activePlan}）
                  </h3>
                  <p className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5">
                    {uni} · スクショ・PDFから講義を追加
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                  aria-label="閉じる"
                >
                  <AppIcon name="close" className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className={tutorialActive ? "hidden" : "grid grid-cols-3 gap-1 p-1 rounded-[18px] bg-[var(--kn-surface-subtle)] mx-5 mt-3 shrink-0"}>
              <button
                type="button"
                onClick={() => setTab('file')}
                className={`py-2 px-1.5 rounded-[12px] text-[11px] font-bold smooth-tap inline-flex items-center justify-center gap-1 transition ${
                  tab === 'file'
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <AppIcon name="camera" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">画像・PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('text')}
                className={`py-2 px-1.5 rounded-[12px] text-[11px] font-bold smooth-tap inline-flex items-center justify-center gap-1 transition ${
                  tab === 'text'
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <AppIcon name="note" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">テキスト貼付</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('manual')}
                className={`py-2 px-1.5 rounded-[12px] text-[11px] font-bold smooth-tap inline-flex items-center justify-center gap-1 transition ${
                  tab === 'manual'
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                    : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <AppIcon name="edit" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">手入力で追加</span>
              </button>
            </div>

            <div
              ref={scrollRef}
              className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain no-scrollbar px-5 py-3 space-y-3"
            >
              {tab === 'file' ? (
                <div className="space-y-2.5">
                  <label hidden={tutorialActive} className={`${tutorialActive ? "hidden" : "flex flex-col items-center"} p-5 rounded-[18px] bg-[var(--kn-bg)] border border-[var(--kn-border-subtle)] hover:bg-[var(--kn-surface-subtle)] cursor-pointer text-center gap-2 transition ${busy ? 'pointer-events-none opacity-85' : ''}`}>
                    <div className="w-9 h-9 rounded-full bg-[var(--kn-surface)] shadow-xs flex items-center justify-center text-[var(--kn-text-primary)]">
                      <AppIcon name="camera" className="w-4 h-4" />
                    </div>
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                      {busy ? (
                        <span className="inline-flex items-center justify-center whitespace-nowrap max-w-full">
                          <span className="whitespace-nowrap">AI解析・シラバス照合中</span>
                          <span
                            aria-hidden="true"
                            className="inline-block w-[3ch] shrink-0 whitespace-nowrap text-left font-mono"
                          >
                            {busyDots}
                          </span>
                        </span>
                      ) : (
                        '時間割スクショ・登録画面PDFを選択'
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)]">
                      JPG / PNG / PDF対応 · 画像は外部に公開されません
                    </div>
                    <input
                      type="file"
                      accept={`${UNIVERSAL_IMAGE_ACCEPT},.pdf,application/pdf`}
                      disabled={busy}
                      className="hidden"
                      onChange={handleFileUpload}
                    />
                  </label>

                  {tutorialActive && (
                    <button
                      type="button"
                      data-tutorial-target="tutorial-import-sample-btn"
                      disabled={busy}
                      onClick={() => {
                        setStatusNote(null);
                        setSamplePreviewUrl(buildSampleTimetableImageDataUrl(uni || '大学ポータル'));
                        setSamplePreviewOpen(true);
                      }}
                      className="w-full py-2.5 px-3.5 rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-strong)] hover:border-[var(--kn-text-primary)] text-[12px] font-bold text-[var(--kn-text-primary)] flex items-center justify-between gap-2 transition-colors smooth-tap"
                    >
                      <span className="inline-flex items-center gap-2 text-left">
                        <AppIcon name="sparkles" className="w-4 h-4 shrink-0" />
                        <span>サンプルで試す</span>
                      </span>

                    </button>
                  )}

                  {tutorialActive && samplePreviewOpen && samplePreviewUrl && (
                    <div data-no-sheet-drag role="dialog" aria-modal="true" aria-label="サンプル時間割" className="ocr-dialog-scrim tutorial-mask-reveal">
                      <div className="ocr-dialog-panel tutorial-popup-spring">
                      <div className="flex items-center justify-between gap-2 px-1">
                        <div className="text-[12px] font-bold text-[#191F28]">
                          サンプル時間割
                        </div>
                        <span className="text-[11px] font-semibold text-[#3182F6]">
                          「読み取る」をタップして体験
                        </span>
                      </div>
                      <Image
                        src={samplePreviewUrl}
                        alt="サンプル時間割"
                        {...SAMPLE_TIMETABLE_IMAGE_SIZE}
                        className="w-full h-auto max-h-[52dvh] object-contain rounded-xl border border-[#E5E8EB]"
                      />
                      {statusNote && <p role="status" className="text-sm">{statusNote}</p>}
                      <div className="flex items-center justify-end gap-3">
                        <button type="button" data-tutorial-sample-back disabled={busy} onClick={() => setSamplePreviewOpen(false)} className="min-h-11 px-3.5 rounded-xl text-sm font-semibold text-[#4E5968] hover:bg-[#F2F4F6] transition-colors smooth-tap">閉じる</button>
                        <button type="button" data-tutorial-target="tutorial-import-sample-read" disabled={busy} onClick={() => void handleRunSampleImageDemo()} className="min-h-11 kn-control bg-[#2563EB] hover:bg-[#1D4ED8] px-5 text-sm font-bold text-white inline-flex items-center justify-center whitespace-nowrap transition-colors smooth-tap tutorial-next-bounce">
                          {busy ? (
                            <>
                              <span className="whitespace-nowrap">読み取り中</span>
                              <span
                                aria-hidden="true"
                                className="inline-block w-[3ch] shrink-0 whitespace-nowrap text-left font-mono"
                              >
                                {busyDots}
                              </span>
                            </>
                          ) : (
                            '読み取る'
                          )}
                        </button>
                      </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : tab === 'text' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[var(--kn-text-primary)]">大学ポータルの履修一覧テキスト</span>
                    {(IS_DEMO_SEED_ENABLED || tutorialActive) && (
                      <button
                        type="button"
                        onClick={() => {
                          setRawText(SAMPLE_PORTAL_TEXT);
                          setStatusNote(null);
                        }}
                        className="text-[11px] font-bold text-[var(--kn-text-primary)] underline"
                      >
                        入力例をセット
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={5}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder="曜日・時限・講義名・教員名・教室を入力"
                    className="w-full rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-3 text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleParseText()}
                    className="w-full py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] hover:border-[var(--kn-border-strong)] text-[12px] font-bold text-[var(--kn-text-primary)] smooth-tap"
                  >
                    テキストを解析してシラバス照合する
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleanTitle = quickTitle.trim();
                    if (!cleanTitle) return;
                    void hapticLight();
                    const basePayload = toTimetableCoursePayload({
                      day: quickDay,
                      period: quickPeriod,
                      name: cleanTitle,
                      room: quickRoom.trim() || '未定',
                      prof: quickProf.trim() || '担当教員',
                      credits: Math.max(1, Math.min(8, Number(quickCredits) || 2)),
                      category: '専門選択',
                      colorIdx: pickDistinctDayColor([], quickDay, [], {
                        period: quickPeriod,
                        spanPeriods: quickSpanPeriods,
                        seedKey: cleanTitle,
                      }),
                    });
                    const nextCourse: Omit<TimetableCourse, 'id'> = {
                      ...basePayload,
                      ...(quickSpanPeriods > 1 ? { spanPeriods: quickSpanPeriods } : {}),
                    };
                    if (onQuickAddCourse) {
                      onQuickAddCourse(nextCourse);
                      setQuickTitle('');
                      setQuickRoom('');
                      setQuickProf('');
                      setQuickSpanPeriods(1);
                    } else {
                      const extractedSlot: ExtractedTimetableSlot = {
                        day: quickDay,
                        period: quickPeriod,
                        spanPeriods: quickSpanPeriods,
                        rawTitle: cleanTitle,
                        rawProfessor: quickProf.trim() || '担当教員',
                        rawRoom: quickRoom.trim() || '未定',
                        credits: Number(quickCredits) || 2,
                      };
                      const appended = matchExtractedSlotsToCatalog([extractedSlot], []);
                      setReviewItems((prev) => [...prev, ...appended]);
                      setQuickTitle('');
                      setQuickRoom('');
                      setQuickProf('');
                      setQuickSpanPeriods(1);
                      setStatusNote(`「${cleanTitle}」（${DAY_LABELS_WITH_SAT[quickDay]}曜${formatCoursePeriodLabel({ period: quickPeriod, spanPeriods: quickSpanPeriods })}）を登録候補に追加しました。`);
                    }
                  }}
                  className="p-3.5 rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">手入力で追加</span>
                    <span className="font-num text-[11px] font-bold text-ink-secondary">
                      {DAY_LABELS_WITH_SAT[quickDay]}曜 {formatCoursePeriodLabel({ period: quickPeriod, spanPeriods: quickSpanPeriods })}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    placeholder="授業名"
                    className="w-full px-3 py-2.5 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[13px] font-bold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      value={quickDay}
                      onChange={(e) => setQuickDay(Number(e.target.value))}
                      aria-label="曜日"
                      className="bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-2 py-2 text-[12px] font-bold text-[var(--kn-text-primary)]"
                    >
                      {DAY_LABELS_WITH_SAT.map((d, di) => (
                        <option key={d} value={di}>{d}曜</option>
                      ))}
                    </select>
                    <select
                      value={quickPeriod}
                      onChange={(e) => setQuickPeriod(Number(e.target.value))}
                      aria-label="開始時限"
                      className="bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-2 py-2 text-[12px] font-bold text-[var(--kn-text-primary)]"
                    >
                      {[1, 2, 3, 4, 5, 6, 7].map((p) => (
                        <option key={p} value={p}>{p}限</option>
                      ))}
                    </select>
                    <select
                      value={quickSpanPeriods}
                      onChange={(e) => setQuickSpanPeriods(Number(e.target.value))}
                      aria-label="連続コマ数"
                      className="bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-2 py-2 text-[12px] font-bold text-[var(--kn-text-primary)]"
                    >
                      <option value={1}>1コマ</option>
                      <option value={2}>2コマ連続</option>
                      <option value={3}>3コマ連続</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      value={quickRoom}
                      onChange={(e) => setQuickRoom(e.target.value)}
                      placeholder="教室"
                      className="px-2.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                    />
                    <input
                      type="text"
                      value={quickProf}
                      onChange={(e) => setQuickProf(e.target.value)}
                      placeholder="担当教員"
                      className="px-2.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                    />
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={quickCredits}
                      onChange={(e) => setQuickCredits(Number(e.target.value) || 2)}
                      placeholder="単位"
                      className="px-2.5 py-2 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!quickTitle.trim()}
                    className="w-full py-2.5 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] disabled:bg-[var(--kn-border-subtle)] disabled:text-[var(--kn-text-secondary)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                  >
                    Plan {activePlan} にそのまま追加
                  </button>
                </form>
              )}

              {statusNote && (
                <div className="px-3 py-2 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-medium text-[var(--kn-text-primary)]">
                  {statusNote}
                </div>
              )}

              {activeCandidateItem && (
                <div data-tutorial-hud="true" data-no-sheet-drag role="dialog" aria-modal="true" aria-label="担当教員を選択" className="ocr-dialog-scrim">
                  <div className="ocr-dialog-panel">
                    <header className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-[var(--kn-text-secondary)] font-num">残り {pendingCandidates.length} 件</span>
                      <button type="button" onClick={() => setCandidateReviewOpen(false)} className="min-h-11 px-2 text-sm text-[#4E5968]">あとで確認</button>
                    </header>
                    <div>
                      <p className="text-xs text-[#6B7684]">{DAY_LABELS_WITH_SAT[activeCandidateItem.editedDay]}曜 {activeCandidateItem.editedPeriod}限</p>
                      <h3 className="text-lg font-bold text-[#191F28]">{activeCandidateItem.editedName}</h3>
                    </div>
                    <div className="grid gap-2">
                      {activeCandidateItem.candidates.slice(0, 5).map(({ course }, index) => (
                        <button type="button" key={`${course.courseCode}-${index}`}
                          onClick={() => handleSelectCandidate(activeCandidateItem.id, course)}
                          className="min-h-12 rounded-2xl border border-[#E5E8EB] bg-[#F2F4F6] px-4 py-2 text-left hover:border-[#191F28] hover:bg-[#E5E8EB] transition-colors">
                          <span className="block text-sm font-bold text-[#191F28]">{course.professor || '担当教員未掲載'}</span>
                          <span className="block text-xs text-[#4E5968]">{[course.title, course.campus, course.room, course.courseCode].filter(Boolean).join(' · ')}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {reviewItems.length > 0 && (
                <div className="-mx-5 -mb-3 px-5 pt-3.5 pb-4 bg-[var(--kn-bg)] space-y-2.5">
                  {travelConflicts.length > 0 && (
                    <div className="rounded-[12px] bg-[var(--kn-surface)] border-0 px-3.5 py-2.5 text-[12px] font-semibold text-[#B45309] flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" aria-hidden="true" />
                      <span>キャンパス間の移動時間に注意（例: {travelConflicts[0].fromCampus} → {travelConflicts[0].toCampus}）</span>
                    </div>
                  )}
                  {/* Summary Status Header */}
                  <div className="px-0.5 py-0.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-bold text-[var(--kn-text-primary)] font-num">
                        読み取り結果 · {summary.includedCount}件
                      </span>
                      {catalogSourceLabel && (
                        <span className="text-[12px] text-[var(--kn-text-muted)] shrink-0">
                          {catalogSourceLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] font-num">
                      {summary.matchedCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--kn-text-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#059669] shrink-0" aria-hidden="true" />
                          <span>自動連携</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">{summary.matchedCount}件</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--kn-text-muted)]">自動連携 0件</span>
                      )}
                      {summary.confirmCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--kn-text-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" aria-hidden="true" />
                          <span>要確認</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">{summary.confirmCount}件</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--kn-text-muted)]">要確認 0件</span>
                      )}
                      {summary.unmatchedCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--kn-text-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626] shrink-0" aria-hidden="true" />
                          <span>未一致</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">{summary.unmatchedCount}件</span>
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--kn-text-muted)]">未一致 0件</span>
                      )}
                    </div>
                  </div>

                  {pendingCandidates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCandidateReviewOpen(true)}
                      className="w-full rounded-[12px] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] border-0 px-4 py-3 flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" aria-hidden="true" />
                        <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                          担当教員を確認
                        </span>
                        <span className="text-[12px] font-medium text-[var(--kn-text-muted)] font-num shrink-0">
                          {pendingCandidates.length}件
                        </span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                  )}
                  {/* Ordered Cards: Disambiguation Questions FIRST, then Unmatched, then Compact Matched */}
                  {orderedReviewItems.map((it) => {
                    const dayLabel = DAY_LABELS_WITH_SAT[it.editedDay] ?? '月';
                    const showCandidates =
                      expandedAltId === it.id;
                    const showInlineSearch = searchingItemId === it.id;
                    const showEditForm =
                      editingItemId === it.id;
                    const actionChipBase =
                      'rounded-[8px] px-2.5 py-1 text-[11px] font-medium border-0 transition-colors smooth-tap';
                    const actionChipIdle =
                      'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]';
                    const actionChipActive = 'bg-[#191F28] text-white';
                    return (
                      <div
                        key={it.id}
                        className={`p-3.5 rounded-[18px] bg-[var(--kn-surface)] border-0 space-y-2 transition-opacity ${
                          !it.included ? 'opacity-55' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 flex-1 min-w-0">
                            <label className="relative inline-flex items-center justify-center w-4 h-4 mt-0.5 shrink-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={it.included}
                                onChange={(e) => patchReviewItem(it.id, { included: e.target.checked })}
                                aria-label={`${it.editedName}を登録に含める`}
                                className="peer sr-only"
                              />
                              <span
                                aria-hidden="true"
                                className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors ${
                                  it.included
                                    ? 'bg-[#191F28] border-[#191F28] text-white'
                                    : 'border-[var(--kn-border-strong)] bg-transparent text-transparent'
                                }`}
                              >
                                {it.included && (
                                  <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 stroke-current" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
                                  </svg>
                                )}
                              </span>
                            </label>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-num text-[12px] font-semibold text-[var(--kn-text-secondary)]">
                                  {dayLabel}曜{it.editedPeriod}限
                                </span>
                                {it.extracted.isSpanContinuation && (
                                  <span className="text-[11px] font-medium text-[var(--kn-text-muted)]">
                                    · 連続枠
                                  </span>
                                )}
                                <span className="text-[12px] text-[var(--kn-text-muted)]" aria-hidden="true">·</span>
                                <span
                                  className={`inline-flex items-center gap-1 text-[12px] font-semibold shrink-0 ${
                                    it.status === 'matched'
                                      ? 'text-[#059669]'
                                      : it.status === 'needs_confirmation'
                                        ? 'text-[#B45309]'
                                        : 'text-[#DC2626]'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      it.status === 'matched'
                                        ? 'bg-[#059669]'
                                        : it.status === 'needs_confirmation'
                                          ? 'bg-[#D97706]'
                                          : 'bg-[#DC2626]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {it.status === 'matched'
                                      ? '自動連携'
                                      : it.status === 'needs_confirmation'
                                        ? '要確認'
                                        : '未一致'}
                                  </span>
                                </span>
                              </div>
                              <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate mt-1">
                                {it.editedName}
                              </div>
                              <div className="text-[12px] text-[var(--kn-text-secondary)] truncate">
                                {it.editedProf} · {it.editedRoom} · {it.editedCredits}単位
                                {it.editedCourseCode ? ` · ${it.editedCourseCode}` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 pt-0.5">
                            {it.candidates.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAltId((prev) => (prev === it.id ? null : it.id))
                                }
                                className={`${actionChipBase} ${
                                  showCandidates ? actionChipActive : actionChipIdle
                                }`}
                              >
                                {showCandidates ? '閉じる' : '別候補'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (showInlineSearch) {
                                  setSearchingItemId(null);
                                } else {
                                  setSearchingItemId(it.id);
                                  setInlineSearchQuery(it.editedName || it.extracted.rawTitle);
                                }
                              }}
                              className={`${actionChipBase} ${
                                showInlineSearch ? actionChipActive : actionChipIdle
                              }`}
                            >
                              {showInlineSearch ? '検索閉じる' : 'シラバス検索'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingItemId((prev) => (prev === it.id ? null : it.id))
                              }
                              className={`${actionChipBase} ${
                                showEditForm ? actionChipActive : actionChipIdle
                              }`}
                            >
                              {editingItemId === it.id ? '完了' : '編集'}
                            </button>
                          </div>
                        </div>

                        {/* 1-Tap Disambiguation Card for Same-Name / Ambiguous Candidates */}
                        {showCandidates && it.candidates.length > 0 && (
                          <div className="p-2.5 rounded-xl bg-[var(--kn-bg)] border-0 space-y-1.5">
                            <div className="text-[11px] font-bold text-[var(--kn-text-primary)]">
                              {dayLabel}曜{it.editedPeriod}限『{it.extracted.rawTitle}』の担当教員・クラスを選択してください
                            </div>
                            <div className="space-y-1">
                              {it.candidates.slice(0, 5).map((cand, cIdx) => {
                                const picked =
                                  it.selectedCandidate?.courseCode === cand.course.courseCode &&
                                  it.selectedCandidate?.professor === cand.course.professor;
                                return (
                                  <button
                                    key={`${cand.course.courseCode}-${cIdx}`}
                                    type="button"
                                    onClick={() => handleSelectCandidate(it.id, cand.course)}
                                    className={`w-full px-2.5 py-2 rounded-xl border text-left transition-colors smooth-tap flex items-center justify-between gap-2 ${
                                      picked
                                        ? 'bg-[var(--kn-text-primary)] border-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                        : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] hover:border-[var(--kn-text-primary)] text-[var(--kn-text-primary)]'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[12px] font-bold truncate">
                                        {cand.course.title}
                                      </div>
                                      <div
                                        className={`text-[11px] truncate ${
                                          picked ? 'opacity-80' : 'text-[var(--kn-text-secondary)]'
                                        }`}
                                      >
                                        担当: {cand.course.professor} · {cand.course.campus} · {cleanRoomLabel(cand.course.room) || '未定'} · {cand.course.credits}単位 ({cand.course.courseCode})
                                      </div>
                                    </div>
                                    {cand.course.campusName || cand.course.campus ? (
                                      <span className="shrink-0 kn-tag bg-[var(--kn-surface-subtle)] px-2 py-0.5 text-[var(--kn-text-secondary)]">
                                        {cand.course.campusName || cand.course.campus}
                                      </span>
                                    ) : null}
                                    <span
                                      className={`shrink-0 px-2 py-0.5 text-[11px] font-semibold rounded-[6px] ${
                                        picked
                                          ? 'bg-transparent text-[var(--kn-surface)]'
                                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                                      }`}
                                    >
                                      {picked ? '選択中 ✓' : `一致 ${Math.round(cand.score * 100)}%`}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Inline Quick Syllabus Search (links course without losing scan state) */}
                        {showInlineSearch && (
                          <div className="p-2.5 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <input
                                value={inlineSearchQuery}
                                onChange={(e) => setInlineSearchQuery(e.target.value)}
                                placeholder="講義名・教員名・科目コードで検索"
                                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                              />
                              {onOpenCourseSearch && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenCourseSearch(inlineSearchQuery || it.editedName);
                                  }}
                                  className="text-[11px] font-bold text-[var(--kn-text-secondary)] underline shrink-0"
                                >
                                  詳細検索
                                </button>
                              )}
                            </div>
                            {inlineSearchResults.length === 0 ? (
                              <div className="text-[11px] text-[var(--kn-text-secondary)] py-1">
                                一致するシラバスがありません。下の編集欄でそのまま登録できます。
                              </div>
                            ) : (
                              <div
                                className={`space-y-1 ${
                                  sheetState === 'fullscreen' ? 'max-h-[360px]' : 'max-h-[150px]'
                                } overflow-y-auto no-scrollbar`}
                              >
                                {inlineSearchResults.map((cand, sIdx) => (
                                  <button
                                    key={`quick-${cand.courseCode}-${sIdx}`}
                                    type="button"
                                    onClick={() => {
                                      handleSelectCandidate(it.id, cand);
                                      setSearchingItemId(null);
                                    }}
                                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] hover:border-[var(--kn-brand)] text-left smooth-tap"
                                  >
                                    <div className="text-[11px] font-bold text-[var(--kn-text-primary)] truncate">
                                      {cand.title}
                                    </div>
                                    <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                                      {cand.professor} · {DAY_LABELS_WITH_SAT[cand.day] ?? '月'}{cand.period}限 · {cleanRoomLabel(cand.room) || '未定'} · {cand.credits}単位 ({cand.courseCode})
                                    </div>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Direct Inline Edit Grid (shown on toggle or for unmatched items) */}
                        {showEditForm && (
                          <div className="space-y-1.5 pt-1 border-t border-[var(--kn-border-subtle)]">
                            <div className="flex items-center gap-1.5">
                              <input
                                value={it.editedName}
                                onChange={(e) => patchReviewItem(it.id, { editedName: e.target.value })}
                                placeholder="講義名"
                                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[12px] font-bold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                              />
                              <select
                                value={it.editedDay}
                                onChange={(e) =>
                                  patchReviewItem(it.id, { editedDay: Number(e.target.value) })
                                }
                                aria-label="曜日"
                                className="bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[var(--kn-text-primary)]"
                              >
                                {DAY_LABELS_WITH_SAT.map((d, di) => (
                                  <option key={d} value={di}>
                                    {d}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={it.editedPeriod}
                                onChange={(e) =>
                                  patchReviewItem(it.id, { editedPeriod: Number(e.target.value) })
                                }
                                aria-label="時限"
                                className="bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[var(--kn-text-primary)]"
                              >
                                {[1, 2, 3, 4, 5, 6, 7].map((p) => (
                                  <option key={p} value={p}>
                                    {p}限
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                              <input
                                value={it.editedProf}
                                onChange={(e) => patchReviewItem(it.id, { editedProf: e.target.value })}
                                placeholder="担当教員"
                                className="px-2 py-1.5 rounded-lg bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                              />
                              <input
                                value={it.editedRoom}
                                onChange={(e) => patchReviewItem(it.id, { editedRoom: e.target.value })}
                                placeholder="教室"
                                className="px-2 py-1.5 rounded-lg bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                              />
                              <select
                                value={it.editedCategory}
                                onChange={(e) =>
                                  patchReviewItem(it.id, {
                                    editedCategory: e.target.value as CourseCategory,
                                  })
                                }
                                aria-label="科目区分"
                                className="px-1.5 py-1.5 rounded-lg bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-brand)]"
                              >
                                {COURSE_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {reviewItems.length > 0 && (
              <div className="px-5 pt-2.5 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 space-y-2">
                {applyError && <p role="alert" className="text-xs font-semibold text-[var(--kn-status-danger)]">{applyError}</p>}
                <p hidden={tutorialActive} className="text-[12px] leading-[1.45] text-[var(--kn-text-muted)]">
                  登録確定すると現在の Plan {activePlan}（
                  {existingCourseCount > 0 ? `既存 ${existingCourseCount}科目` : '現在の登録講義'}
                  ）を削除し、上の {summary.includedCount}科目で一括更新します。他のプランには影響しません。
                </p>
                <button
                  type="button"
                  data-tutorial-target="tutorial-import-apply-btn"
                  disabled={summary.includedCount === 0 || busy || saving}
                  onClick={handleConfirmReplaceTimetable}
                  className="w-full py-3.5 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[var(--kn-border-subtle)] disabled:text-[var(--kn-text-muted)] text-white text-[13px] font-bold transition-colors smooth-tap"
                >
                  {saving ? '保存中…' : tutorialActive ? 'サンプルを時間割に表示' : `今の時間割を入れ替えて登録（${summary.includedCount}件）`}
                </button>
              </div>
            )}
          </div>

          {sheetState === 'default' && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-[1px] -right-[1px] top-full h-[280px] bg-[var(--kn-surface)] border-x border-[var(--kn-border-subtle)]"
            />
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
