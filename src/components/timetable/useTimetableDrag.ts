import { useEffect, useRef, useState } from 'react';
import { courseSlotsOverlap, getCourseSpanPeriods } from '@/lib/timetableSpan';
import { hapticLight, hapticMedium } from '@/lib/haptics';
import type { PlanCode, TimetableCourse } from '@/types/komanavi';

export interface TimetableDragState {
  course: TimetableCourse;
  clientX: number;
  clientY: number;
  offsetX: number;
  offsetY: number;
  cardW: number;
  cardH: number;
  hoverDay: number | null;
  hoverPeriod: number | null;
  overTrash: boolean;
}

interface TimetableDragProps {
  plans: Record<PlanCode, TimetableCourse[]>;
  activePlan: PlanCode;
  onDeleteCourse: (courseId: string) => void;
  onUpdateCourse: (courseId: string, patch: Partial<TimetableCourse>) => void;
  onSwapCourses?: (
    firstId: string,
    firstPatch: Partial<TimetableCourse>,
    secondId: string,
    secondPatch: Partial<TimetableCourse>
  ) => void;
  onToast?: (message: string) => void;
}

export function useTimetableDrag(props: TimetableDragProps) {
  const [ttPressCourseId, setTtPressCourseId] = useState<string | null>(null);
  const [ttDropBounceId, setTtDropBounceId] = useState<string | null>(null);
  const [ttDragState, setTtDragState] = useState<TimetableDragState | null>(null);
  const ttGridRef = useRef<HTMLDivElement | null>(null);
  const ttTrashRef = useRef<HTMLDivElement | null>(null);
  const ttCellRectsRef = useRef<Array<{ day: number; period: number; rect: DOMRect }>>([]);
  const ttPendingTimerRef = useRef<number | null>(null);
  const ttPendingOriginRef = useRef<{
    course: TimetableCourse;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    cardW: number;
    cardH: number;
  } | null>(null);
  const ttDragRef = useRef<TimetableDragState | null>(null);
  const ttSuppressClickUntilRef = useRef(0);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => { ttDragRef.current = ttDragState; }, [ttDragState]);

  useEffect(() => {
    const cancelPending = () => {
      if (ttPendingTimerRef.current !== null) {
        window.clearTimeout(ttPendingTimerRef.current);
        ttPendingTimerRef.current = null;
      }
      ttPendingOriginRef.current = null;
      setTtPressCourseId(null);
    };
    const resolveDropTarget = (x: number, y: number) => {
      const trashRect = ttTrashRef.current?.getBoundingClientRect();
      const overTrash = trashRect
        ? x >= trashRect.left - 24 && x <= trashRect.right + 24 && y >= trashRect.top - 22 && y <= trashRect.bottom + 40
        : y >= window.innerHeight - 108;
      if (overTrash) return { hoverDay: null, hoverPeriod: null, overTrash: true };
      for (const item of ttCellRectsRef.current) {
        if (x >= item.rect.left && x <= item.rect.right && y >= item.rect.top && y <= item.rect.bottom) {
          return { hoverDay: item.day, hoverPeriod: item.period, overTrash: false };
        }
      }
      return { hoverDay: null, hoverPeriod: null, overTrash: false };
    };
    const handlePointerMove = (e: PointerEvent) => {
      const pending = ttPendingOriginRef.current;
      if (pending && !ttDragRef.current) {
        if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) > 8) cancelPending();
        return;
      }
      if (!ttDragRef.current) return;
      const target = resolveDropTarget(e.clientX, e.clientY);
      setTtDragState((prev) => prev ? { ...prev, clientX: e.clientX, clientY: e.clientY, ...target } : null);
    };
    const finishDrag = () => {
      const active = ttDragRef.current;
      cancelPending();
      if (!active) return;
      ttSuppressClickUntilRef.current = Date.now() + 320;
      const dragged = active.course;
      if (active.overTrash) {
        void hapticMedium();
        propsRef.current.onDeleteCourse(dragged.id);
      } else if (active.hoverDay !== null && active.hoverPeriod !== null &&
        (active.hoverDay !== dragged.day || active.hoverPeriod !== dragged.period)) {
        const targetDay = active.hoverDay;
        const targetPeriod = active.hoverPeriod;
        const activeCourses = propsRef.current.plans[propsRef.current.activePlan] ?? [];
        const draggedSpan = getCourseSpanPeriods(dragged);
        if (targetPeriod + draggedSpan - 1 > 14) {
          propsRef.current.onToast?.('?귡솏??칱?꿨쨼?ャ겘燁삣땿?㎯걤?얇걵??');
          setTtDragState(null); ttCellRectsRef.current = []; return;
        }
        const overlaps = activeCourses.filter((x) => x.id !== dragged.id &&
          courseSlotsOverlap(x, { day: targetDay, period: targetPeriod, spanPeriods: draggedSpan }));
        if (overlaps.length > 1) {
          propsRef.current.onToast?.('燁삣땿?덀겗?ｇ텥?녈깯?ヨ쨭?겹겗玉쏁쑴?뚪뇥?ゃ겂?╉걚?얇걲');
          setTtDragState(null); ttCellRectsRef.current = []; return;
        }
        const occupant = overlaps[0] ?? null;
        if (occupant) {
          const occupantMoved = { day: dragged.day, period: dragged.period, spanPeriods: getCourseSpanPeriods(occupant) };
          const swapCollision = activeCourses.some((x) => x.id !== dragged.id && x.id !== occupant.id &&
            (courseSlotsOverlap(x, occupantMoved) || courseSlotsOverlap(occupantMoved, { day: targetDay, period: targetPeriod, spanPeriods: draggedSpan })));
          if (swapCollision) {
            propsRef.current.onToast?.('?ｇ텥?녈깯?뚪뇥?ゃ굥?잆굙?γ굦?욍걟?㎯걤?얇걵??');
            setTtDragState(null); ttCellRectsRef.current = []; return;
          }
        }
        void hapticLight();
        if (occupant && propsRef.current.onSwapCourses) {
          propsRef.current.onSwapCourses(dragged.id, { day: targetDay, period: targetPeriod }, occupant.id, { day: dragged.day, period: dragged.period });
        } else {
          propsRef.current.onUpdateCourse(dragged.id, { day: targetDay, period: targetPeriod });
          if (occupant) propsRef.current.onUpdateCourse(occupant.id, { day: dragged.day, period: dragged.period });
        }
        setTtDropBounceId(dragged.id);
        window.setTimeout(() => setTtDropBounceId(null), 420);
      }
      setTtDragState(null);
      ttCellRectsRef.current = [];
    };
    const cancelActiveDrag = () => {
      cancelPending();
      if (!ttDragRef.current) return;
      ttDragRef.current = null;
      ttCellRectsRef.current = [];
      setTtDragState(null);
    };
    const handleVisibilityChange = () => { if (document.hidden) cancelActiveDrag(); };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('blur', cancelActiveDrag);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelActiveDrag();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      window.removeEventListener('blur', cancelActiveDrag);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const isTimetableDragging = ttDragState !== null;
  useEffect(() => {
    if (!isTimetableDragging) return;
    const preventDragScroll = (e: TouchEvent) => { if (ttDragRef.current && e.cancelable) e.preventDefault(); };
    window.addEventListener('touchmove', preventDragScroll, { passive: false });
    return () => window.removeEventListener('touchmove', preventDragScroll);
  }, [isTimetableDragging]);

  const handleCoursePointerDown = (e: React.PointerEvent<HTMLButtonElement>, course: TimetableCourse) => {
    if (e.button !== 0 || ttDragRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const origin = { course, startX: e.clientX, startY: e.clientY, offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top, cardW: rect.width, cardH: rect.height };
    ttPendingOriginRef.current = origin;
    setTtPressCourseId(course.id);
    if (ttPendingTimerRef.current !== null) window.clearTimeout(ttPendingTimerRef.current);
    ttPendingTimerRef.current = window.setTimeout(() => {
      const pending = ttPendingOriginRef.current;
      if (!pending) return;
      ttPendingTimerRef.current = null;
      ttPendingOriginRef.current = null;
      setTtPressCourseId(null);
      const cells = ttGridRef.current?.querySelectorAll<HTMLElement>('[data-tt-cell="true"]') ?? [];
      ttCellRectsRef.current = Array.from(cells).map((el) => ({ day: Number(el.dataset.ttDay), period: Number(el.dataset.ttPeriod), rect: el.getBoundingClientRect() }))
        .filter((item) => Number.isFinite(item.day) && Number.isFinite(item.period));
      setTtDragState({ course: pending.course, clientX: pending.startX, clientY: pending.startY, offsetX: pending.offsetX, offsetY: pending.offsetY,
        cardW: pending.cardW, cardH: pending.cardH, hoverDay: pending.course.day, hoverPeriod: pending.course.period, overTrash: false });
    }, 280);
  };

  return { ttPressCourseId, ttDropBounceId, ttDragState, ttGridRef, ttTrashRef, ttDragRef, ttSuppressClickUntilRef, handleCoursePointerDown };
}
