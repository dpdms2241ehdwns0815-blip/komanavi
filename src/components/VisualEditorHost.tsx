'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  applyElementText,
  applyStylePatchToDom,
  captureElementBaseline,
  cssColorToHex,
  extractElementText,
  getKoreanElementLabel,
  parsePxNumber,
  resolveEditableElement,
  resolveTextEditableTarget,
  type SaveOperationPayload,
  type TrackedElementRecord,
} from '@/lib/visualEditorDom';

type UndoEntry =
  | {
      type: 'style';
      uid: string;
      prevStylePatch: Record<string, string>;
    }
  | {
      type: 'text';
      uid: string;
      prevText: string | null;
    }
  | {
      type: 'hide';
      uid: string;
      prevHidden: boolean;
      prevDisplay: string;
    }
  | {
      type: 'duplicate';
      cloneUid: string;
      prevSelectedUid: string | null;
    };

interface InlineTextEditorState {
  uid: string;
  el: HTMLElement;
  rect: DOMRect;
  initialValue: string;
  value: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
  fontFamily: string;
  textAlign: string;
  color: string;
  backgroundColor: string;
}

interface StepperControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  isAuto?: boolean;
  onResetAuto?: () => void;
  onChangeStart: () => void;
  onChange: (nextVal: number) => void;
}

const BORDER_PRESET_COLORS = [
  { label: '黒', hex: '#111111' },
  { label: '薄グレー', hex: '#E4E4E7' },
  { label: '濃グレー', hex: '#71717A' },
  { label: '青', hex: '#3182F6' },
  { label: '赤', hex: '#EF4444' },
  { label: '緑', hex: '#10B981' },
  { label: 'オレンジ', hex: '#F59E0B' },
];

/**
 * Reusable slider + 1px [-] [+] stepper row in Japanese.
 */
function PixelStepperControl({
  label,
  value,
  min,
  max,
  unit = 'px',
  isAuto = false,
  onResetAuto,
  onChangeStart,
  onChange,
}: StepperControlProps) {
  const clamped = Math.max(min, Math.min(max, Math.round(value)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11.5px]">
        <span className="text-[#E4E4E7] font-medium">{label}</span>
        <div className="flex items-center gap-1">
          {onResetAuto && !isAuto && (
            <button
              type="button"
              onClick={() => {
                onChangeStart();
                onResetAuto();
              }}
              className="px-1.5 py-0.5 text-[10px] rounded bg-[#27272A] hover:bg-[#3F3F46] text-[#A1A1AA] hover:text-white transition-colors"
            >
              自動
            </button>
          )}
          <button
            type="button"
            aria-label={`${label} 1px 減らす`}
            onClick={() => {
              onChangeStart();
              onChange(Math.max(min, clamped - 1));
            }}
            className="w-6 h-5 rounded bg-[#27272A] hover:bg-[#3F3F46] active:scale-95 text-[#F4F4F5] font-bold text-[12px] flex items-center justify-center border border-[#3F3F46]"
          >
            -
          </button>
          <span className="min-w-[46px] text-center font-mono text-[11px] text-[#F4F4F5] bg-[#18181B] px-1.5 py-0.5 rounded border border-[#27272A]">
            {isAuto ? `自動(${clamped})` : `${clamped}${unit}`}
          </span>
          <button
            type="button"
            aria-label={`${label} 1px 増やす`}
            onClick={() => {
              onChangeStart();
              onChange(Math.min(max, clamped + 1));
            }}
            className="w-6 h-5 rounded bg-[#27272A] hover:bg-[#3F3F46] active:scale-95 text-[#F4F4F5] font-bold text-[12px] flex items-center justify-center border border-[#3F3F46]"
          >
            +
          </button>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={clamped}
        onPointerDown={onChangeStart}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 accent-[#3182F6] bg-[#27272A] rounded-lg cursor-pointer"
      />
    </div>
  );
}

function getApiBaseUrl(): string {
  if (typeof window === 'undefined') return 'http://127.0.0.1:3210';
  const rawHost = window.location.hostname || '127.0.0.1';
  const host = rawHost === 'localhost' ? '127.0.0.1' : rawHost;
  return `http://${host}:3210`;
}

/**
 * Dev-only wrapper that renders nothing in production builds so no editor UI is shipped.
 */
export function VisualEditorHost() {
  if (process.env.NODE_ENV !== 'development') {
    return null;
  }
  return <VisualEditorOverlay />;
}

/**
 * Interactive Photoshop-style visual editor overlay mounted exclusively in development mode.
 */
function VisualEditorOverlay() {

  const [mounted, setMounted] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [hoverRect, setHoverRect] = useState<{ rect: DOMRect; label: string } | null>(null);
  const [selectedRect, setSelectedRect] = useState<DOMRect | null>(null);
  const [inlineEditor, setInlineEditor] = useState<InlineTextEditorState | null>(null);
  const [versionTick, setVersionTick] = useState(0);
  const [undoCount, setUndoCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [apiConnected, setApiConnected] = useState<boolean | null>(null);
  const [canRevertLastSave, setCanRevertLastSave] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );
  const [showHiddenDrawer, setShowHiddenDrawer] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(1280);

  const recordsByElRef = useRef<Map<HTMLElement, TrackedElementRecord>>(new Map());
  const recordsByUidRef = useRef<Map<string, TrackedElementRecord>>(new Map());
  const orderedUidsRef = useRef<string[]>([]);
  const undoStackRef = useRef<UndoEntry[]>([]);
  const uidCounterRef = useRef(1);
  const lastClickRef = useRef<{ el: HTMLElement | null; ts: number }>({ el: null, ts: 0 });
  const dragSnapshotOpenRef = useRef<boolean>(false);
  const inlineTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setMounted(true);
    setViewportWidth(window.innerWidth);
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const bumpVersion = useCallback(() => {
    setVersionTick((v) => v + 1);
    setUndoCount(undoStackRef.current.length);
  }, []);

  const showStatus = useCallback((type: 'ok' | 'warn' | 'err', text: string) => {
    setStatusMessage({ type, text });
  }, []);

  // Ping local dev API server when Edit Mode is turned ON
  useEffect(() => {
    if (!editMode) return;
    let cancelled = false;
    fetch(`${getApiBaseUrl()}/api/visual-editor/health`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setApiConnected(Boolean(data?.ok));
        setCanRevertLastSave(Boolean(data?.canRevertLastSave));
      })
      .catch(() => {
        if (!cancelled) setApiConnected(false);
      });
    return () => {
      cancelled = true;
    };
  }, [editMode]);

  const ensureTrackedRecord = useCallback((el: HTMLElement): TrackedElementRecord => {
    const existing = recordsByElRef.current.get(el);
    if (existing) return existing;

    const uid = `ve_${uidCounterRef.current++}`;
    const baseline = captureElementBaseline(el, recordsByElRef.current);
    const record: TrackedElementRecord = {
      uid,
      el,
      isClone: false,
      clonedFromUid: null,
      baseline,
      stylePatch: {},
      currentText: null,
      hidden: false,
    };
    recordsByElRef.current.set(el, record);
    recordsByUidRef.current.set(uid, record);
    orderedUidsRef.current.push(uid);
    return record;
  }, []);

  const selectedRecord = useMemo(() => {
    void versionTick;
    if (!selectedUid) return null;
    const rec = recordsByUidRef.current.get(selectedUid) ?? null;
    if (rec && !rec.el.isConnected) return null;
    return rec;
  }, [selectedUid, versionTick]);

  // Keep mobile screen uncovered on medium desktop widths by nudging body padding when panel opens
  useEffect(() => {
    if (!mounted) return;
    const body = document.body;
    const prevPaddingRight = body.style.paddingRight;
    const prevTransition = body.style.transition;

    if (editMode && selectedRecord && viewportWidth >= 820) {
      const rightSpace = (viewportWidth - 430) / 2;
      if (rightSpace < 368) {
        body.style.transition = 'padding-right 0.2s ease';
        body.style.paddingRight = `${Math.round(368 - rightSpace + 20)}px`;
      }
    }

    return () => {
      body.style.paddingRight = prevPaddingRight;
      body.style.transition = prevTransition;
    };
  }, [mounted, editMode, selectedRecord, viewportWidth]);

  // Keep selected highlight box synced with scroll/resize/DOM mutations
  const refreshSelectedRect = useCallback(() => {
    if (!selectedUid) {
      setSelectedRect(null);
      return;
    }
    const rec = recordsByUidRef.current.get(selectedUid);
    if (!rec || !rec.el.isConnected || rec.hidden) {
      setSelectedRect(null);
      return;
    }
    setSelectedRect(rec.el.getBoundingClientRect());
  }, [selectedUid]);

  useEffect(() => {
    refreshSelectedRect();
  }, [refreshSelectedRect, versionTick]);

  useEffect(() => {
    if (!editMode) {
      setHoverRect(null);
      setSelectedRect(null);
      setInlineEditor(null);
      return;
    }
    let frame: number | null = null;
    const onScrollOrResize = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        refreshSelectedRect();
        setHoverRect(null);
      });
    };
    window.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [editMode, refreshSelectedRect]);

  const commitInlineEditor = useCallback(
    (nextVal?: string) => {
      if (!inlineEditor) return;
      const finalValue = (nextVal ?? inlineEditor.value).replace(/\r\n/g, '\n');
      const rec = recordsByUidRef.current.get(inlineEditor.uid);
      if (rec && finalValue !== inlineEditor.initialValue) {
        const prevText = rec.currentText;
        undoStackRef.current.push({
          type: 'text',
          uid: rec.uid,
          prevText,
        });
        applyElementText(rec.el, finalValue);
        rec.currentText = finalValue === rec.baseline.initialText ? null : finalValue;
        if (finalValue.includes('\n') && rec.stylePatch.whiteSpace === 'nowrap') {
          rec.stylePatch = { ...rec.stylePatch, whiteSpace: 'pre-line' };
          applyStylePatchToDom(rec.el, rec.baseline, rec.stylePatch);
        }
        bumpVersion();
      }
      setInlineEditor(null);
    },
    [inlineEditor, bumpVersion]
  );

  const openInlineEditorForElement = useCallback(
    (rawEl: HTMLElement) => {
      const targetEl = resolveTextEditableTarget(rawEl);
      const rec = ensureTrackedRecord(targetEl);
      setSelectedUid(rec.uid);

      const { text } = extractElementText(targetEl);
      const rect = targetEl.getBoundingClientRect();
      const cs = window.getComputedStyle(targetEl);

      setInlineEditor({
        uid: rec.uid,
        el: targetEl,
        rect,
        initialValue: text,
        value: text,
        fontSize: cs.fontSize || '14px',
        lineHeight: cs.lineHeight || '20px',
        fontWeight: cs.fontWeight || '400',
        fontFamily: cs.fontFamily || 'inherit',
        textAlign: cs.textAlign || 'left',
        color: cs.color || '#111111',
        backgroundColor:
          cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)'
            ? cs.backgroundColor
            : '#FFFFFF',
      });

      setTimeout(() => {
        if (inlineTextareaRef.current) {
          inlineTextareaRef.current.focus();
          const len = inlineTextareaRef.current.value.length;
          inlineTextareaRef.current.setSelectionRange(len, len);
        }
      }, 15);
    },
    [ensureTrackedRecord]
  );

  // Undo last visual edit (Ctrl+Z or button)
  const handleUndo = useCallback(() => {
    const entry = undoStackRef.current.pop();
    if (!entry) return;

    if (entry.type === 'style') {
      const rec = recordsByUidRef.current.get(entry.uid);
      if (rec) {
        rec.stylePatch = { ...entry.prevStylePatch };
        applyStylePatchToDom(rec.el, rec.baseline, rec.stylePatch);
        setSelectedUid(rec.uid);
      }
    } else if (entry.type === 'text') {
      const rec = recordsByUidRef.current.get(entry.uid);
      if (rec) {
        rec.currentText = entry.prevText;
        applyElementText(rec.el, entry.prevText ?? rec.baseline.initialText);
        setSelectedUid(rec.uid);
      }
    } else if (entry.type === 'hide') {
      const rec = recordsByUidRef.current.get(entry.uid);
      if (rec) {
        rec.hidden = entry.prevHidden;
        rec.el.style.display = entry.prevDisplay;
        setSelectedUid(rec.uid);
      }
    } else if (entry.type === 'duplicate') {
      const cloneRec = recordsByUidRef.current.get(entry.cloneUid);
      if (cloneRec) {
        if (cloneRec.el.parentElement) {
          cloneRec.el.parentElement.removeChild(cloneRec.el);
        }
        recordsByElRef.current.delete(cloneRec.el);
        recordsByUidRef.current.delete(entry.cloneUid);
        orderedUidsRef.current = orderedUidsRef.current.filter((id) => id !== entry.cloneUid);
        setSelectedUid(entry.prevSelectedUid);
      }
    }

    bumpVersion();
  }, [bumpVersion]);

  // Global Edit Mode Guard: pauses app navigation, modals, and chapter swipes
  useEffect(() => {
    if (!editMode) return;

    const isInsideEditorUi = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('[data-visual-editor-ui="true"]'));

    const blockAppInteraction = (e: Event) => {
      if (isInsideEditorUi(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    const onCapturePointerMove = (e: PointerEvent) => {
      if (isInsideEditorUi(e.target)) {
        setHoverRect(null);
        return;
      }
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (inlineEditor) return;

      const hovered = resolveEditableElement(document.elementFromPoint(e.clientX, e.clientY));
      if (!hovered) {
        setHoverRect(null);
        return;
      }
      setHoverRect({
        rect: hovered.getBoundingClientRect(),
        label: getKoreanElementLabel(hovered),
      });
    };

    const onCaptureClick = (e: MouseEvent) => {
      const targetEl = e.target instanceof Element ? e.target : null;
      if (inlineEditor && (!targetEl || !targetEl.closest('[data-visual-editor-inline-editor="true"]'))) {
        commitInlineEditor();
        if (isInsideEditorUi(e.target)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }

      if (isInsideEditorUi(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const rawTarget = document.elementFromPoint(e.clientX, e.clientY) ?? e.target;
      const resolved = resolveEditableElement(rawTarget);
      if (!resolved) return;

      const now = Date.now();
      const prev = lastClickRef.current;
      const isDouble = e.detail >= 2 || (prev.el === resolved && now - prev.ts < 360);
      lastClickRef.current = { el: resolved, ts: now };

      if (isDouble) {
        openInlineEditorForElement(resolved);
      } else {
        const rec = ensureTrackedRecord(resolved);
        setSelectedUid(rec.uid);
        setStatusMessage(null);
        bumpVersion();
      }
    };

    const onCaptureTouchMove = (e: TouchEvent) => {
      if (isInsideEditorUi(e.target)) return;
      // Stop chapter horizontal swipe handlers while keeping touch event isolated from app
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    const onCaptureWheel = (e: WheelEvent) => {
      if (isInsideEditorUi(e.target)) return;
      // Block horizontal trackpad/wheel chapter swipe; allow vertical scroll inside chapters
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };

    const onCaptureKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingField =
        target &&
        (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!isTypingField) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          handleUndo();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (inlineEditor) {
          e.preventDefault();
          setInlineEditor(null);
        } else if (!isTypingField) {
          setSelectedUid(null);
        }
      }
    };

    const eventsToBlock = [
      'pointerdown',
      'pointerup',
      'pointercancel',
      'mousedown',
      'mouseup',
      'dblclick',
      'contextmenu',
      'submit',
      'touchstart',
      'touchend',
    ] as const;

    for (const evt of eventsToBlock) {
      document.addEventListener(evt, blockAppInteraction, { capture: true, passive: false });
    }
    document.addEventListener('pointermove', onCapturePointerMove, { capture: true, passive: true });
    document.addEventListener('click', onCaptureClick, { capture: true });
    document.addEventListener('touchmove', onCaptureTouchMove, { capture: true, passive: true });
    document.addEventListener('wheel', onCaptureWheel, { capture: true, passive: false });
    document.addEventListener('keydown', onCaptureKeyDown, { capture: true });

    return () => {
      for (const evt of eventsToBlock) {
        document.removeEventListener(evt, blockAppInteraction, { capture: true });
      }
      document.removeEventListener('pointermove', onCapturePointerMove, { capture: true });
      document.removeEventListener('click', onCaptureClick, { capture: true });
      document.removeEventListener('touchmove', onCaptureTouchMove, { capture: true });
      document.removeEventListener('wheel', onCaptureWheel, { capture: true });
      document.removeEventListener('keydown', onCaptureKeyDown, { capture: true });
    };
  }, [
    editMode,
    inlineEditor,
    commitInlineEditor,
    openInlineEditorForElement,
    ensureTrackedRecord,
    handleUndo,
    bumpVersion,
  ]);

  // Style update helper with single-snapshot coalescing for slider drags
  const pushStyleUndoOnce = useCallback((rec: TrackedElementRecord) => {
    if (dragSnapshotOpenRef.current) return;
    undoStackRef.current.push({
      type: 'style',
      uid: rec.uid,
      prevStylePatch: { ...rec.stylePatch },
    });
    dragSnapshotOpenRef.current = true;
    setTimeout(() => {
      dragSnapshotOpenRef.current = false;
    }, 220);
  }, []);

  const beginDiscreteStyleChange = useCallback(() => {
    if (!selectedRecord) return;
    dragSnapshotOpenRef.current = false;
    undoStackRef.current.push({
      type: 'style',
      uid: selectedRecord.uid,
      prevStylePatch: { ...selectedRecord.stylePatch },
    });
    dragSnapshotOpenRef.current = true;
    setTimeout(() => {
      dragSnapshotOpenRef.current = false;
    }, 60);
  }, [selectedRecord]);

  const updateSelectedStyle = useCallback(
    (patch: Record<string, string>, pushUndoIfNeeded = true) => {
      if (!selectedRecord) return;
      if (pushUndoIfNeeded) pushStyleUndoOnce(selectedRecord);

      const nextPatch = { ...selectedRecord.stylePatch };
      const cs = window.getComputedStyle(selectedRecord.el);

      if ((patch.width || patch.height) && cs.display === 'inline' && !nextPatch.display) {
        nextPatch.display = 'inline-block';
      }

      if (patch.borderWidth !== undefined) {
        const bw = parseFloat(patch.borderWidth);
        if (bw > 0) {
          if (cs.borderStyle === 'none' && !nextPatch.borderStyle) {
            nextPatch.borderStyle = 'solid';
          }
          if (!nextPatch.borderColor && !selectedRecord.baseline.initialInlineCss.borderColor) {
            const curColor = cssColorToHex(cs.borderColor);
            nextPatch.borderColor = curColor || '#111111';
          }
        }
      }

      for (const [k, v] of Object.entries(patch)) {
        nextPatch[k] = v;
      }

      selectedRecord.stylePatch = nextPatch;
      applyStylePatchToDom(selectedRecord.el, selectedRecord.baseline, nextPatch);
      bumpVersion();
    },
    [selectedRecord, pushStyleUndoOnce, bumpVersion]
  );

  const handlePanelTextChange = useCallback(
    (nextText: string) => {
      if (!selectedRecord) return;
      const normalized = nextText.replace(/\r\n/g, '\n');
      const prevText = selectedRecord.currentText;
      if (prevText === normalized || (prevText === null && normalized === selectedRecord.baseline.initialText)) {
        return;
      }
      undoStackRef.current.push({
        type: 'text',
        uid: selectedRecord.uid,
        prevText,
      });
      applyElementText(selectedRecord.el, normalized);
      selectedRecord.currentText = normalized === selectedRecord.baseline.initialText ? null : normalized;
      if (normalized.includes('\n') && selectedRecord.stylePatch.whiteSpace === 'nowrap') {
        selectedRecord.stylePatch = { ...selectedRecord.stylePatch, whiteSpace: 'pre-line' };
        applyStylePatchToDom(selectedRecord.el, selectedRecord.baseline, selectedRecord.stylePatch);
      }
      bumpVersion();
    },
    [selectedRecord, bumpVersion]
  );

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedRecord || !selectedRecord.el.parentElement) return;
    const sourceRecord = selectedRecord.isClone && selectedRecord.clonedFromUid
      ? recordsByUidRef.current.get(selectedRecord.clonedFromUid) ?? selectedRecord
      : selectedRecord;

    const cloneEl = selectedRecord.el.cloneNode(true) as HTMLElement;
    const cloneUid = `ve_${uidCounterRef.current++}`;
    cloneEl.setAttribute('data-ve-clone', cloneUid);

    selectedRecord.el.parentElement.insertBefore(cloneEl, selectedRecord.el.nextSibling);

    const cloneRecord: TrackedElementRecord = {
      uid: cloneUid,
      el: cloneEl,
      isClone: true,
      clonedFromUid: sourceRecord.uid,
      baseline: {
        ...sourceRecord.baseline,
        initialText: extractElementText(cloneEl).text,
      },
      stylePatch: { ...selectedRecord.stylePatch },
      currentText: selectedRecord.currentText,
      hidden: false,
    };

    recordsByElRef.current.set(cloneEl, cloneRecord);
    recordsByUidRef.current.set(cloneUid, cloneRecord);
    orderedUidsRef.current.push(cloneUid);

    undoStackRef.current.push({
      type: 'duplicate',
      cloneUid,
      prevSelectedUid: selectedRecord.uid,
    });

    setSelectedUid(cloneUid);
    showStatus('ok', '選択した要素を複製しました。続けて編集できます。');
    bumpVersion();
  }, [selectedRecord, bumpVersion, showStatus]);

  const handleHideSelected = useCallback(() => {
    if (!selectedRecord) return;
    undoStackRef.current.push({
      type: 'hide',
      uid: selectedRecord.uid,
      prevHidden: selectedRecord.hidden,
      prevDisplay: selectedRecord.el.style.display || '',
    });
    selectedRecord.hidden = true;
    selectedRecord.el.style.display = 'none';
    setSelectedUid(null);
    showStatus('ok', '選択した要素を非表示にしました（元に戻す: Ctrl+Z）。');
    bumpVersion();
  }, [selectedRecord, bumpVersion, showStatus]);

  const handleRestoreHidden = useCallback(
    (uid: string) => {
      const rec = recordsByUidRef.current.get(uid);
      if (!rec) return;
      undoStackRef.current.push({
        type: 'hide',
        uid: rec.uid,
        prevHidden: rec.hidden,
        prevDisplay: rec.el.style.display || '',
      });
      rec.hidden = false;
      rec.el.style.display = rec.stylePatch.display ?? rec.baseline.initialDisplay;
      setSelectedUid(rec.uid);
      bumpVersion();
    },
    [bumpVersion]
  );

  // Collect all pending operations and save to actual src/ via local Dev API
  const buildPendingOperations = useCallback((): SaveOperationPayload[] => {
    const ops: SaveOperationPayload[] = [];
    for (const uid of orderedUidsRef.current) {
      const rec = recordsByUidRef.current.get(uid);
      if (!rec) continue;

      if (rec.isClone) {
        if (rec.hidden) continue; // Cloned then hidden => no-op
        const orig = rec.clonedFromUid ? recordsByUidRef.current.get(rec.clonedFromUid) : null;
        if (!orig) continue;
        ops.push({
          kind: 'duplicate',
          target: orig.baseline.targetMetadata,
          cloneStylePatch: rec.stylePatch,
          ...(rec.currentText !== null
            ? {
                cloneTextChange: {
                  fromText: orig.baseline.initialText,
                  toText: rec.currentText,
                },
              }
            : {}),
        });
        continue;
      }

      if (rec.hidden) {
        ops.push({
          kind: 'hide',
          target: rec.baseline.targetMetadata,
        });
        continue;
      }

      const hasStyle = Object.keys(rec.stylePatch).length > 0;
      const hasText = rec.currentText !== null;
      if (hasStyle || hasText) {
        ops.push({
          kind: 'update',
          target: rec.baseline.targetMetadata,
          ...(hasStyle ? { stylePatch: rec.stylePatch } : {}),
          ...(hasText
            ? {
                textChange: {
                  fromText: rec.baseline.initialText,
                  toText: rec.currentText as string,
                },
              }
            : {}),
        });
      }
    }
    return ops;
  }, []);

  const pendingOpsCount = useMemo(() => {
    void versionTick;
    return buildPendingOperations().length;
  }, [versionTick, buildPendingOperations]);

  const hiddenRecords = useMemo(() => {
    void versionTick;
    return orderedUidsRef.current
      .map((uid) => recordsByUidRef.current.get(uid))
      .filter((r): r is TrackedElementRecord => Boolean(r && r.hidden && !r.isClone));
  }, [versionTick]);

  const handleSaveToSource = useCallback(async () => {
    const operations = buildPendingOperations();
    if (operations.length === 0) {
      showStatus('warn', '変更内容がありません。');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/visual-editor/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operations }),
      });
      const data = await res.json();
      setApiConnected(true);

      if (!res.ok || !data.ok) {
        const msg =
          data?.warnings?.[0] ||
          data?.error ||
          '一部要素をソースコードへ自動反映できませんでした。';
        showStatus('err', msg);
        return;
      }

      setCanRevertLastSave(Boolean(data.canRevertLastSave));
      // Clear local DOM tracker because Next.js Fast Refresh reloads updated src/ files
      recordsByElRef.current.clear();
      recordsByUidRef.current.clear();
      orderedUidsRef.current = [];
      undoStackRef.current = [];
      setSelectedUid(null);
      bumpVersion();

      const filesText = Array.isArray(data.appliedFiles) ? data.appliedFiles.join(', ') : 'src/';
      const warnSuffix =
        Array.isArray(data.warnings) && data.warnings.length > 0
          ? ` (一部スキップ: ${data.warnings[0]})`
          : '';
      showStatus('ok', `コード保存完了: ${filesText}${warnSuffix}`);
    } catch {
      setApiConnected(false);
      showStatus(
        'err',
        'ローカル開発API (ポート3210) に接続できません。pnpm dev が起動中か確認してください。'
      );
    } finally {
      setSaving(false);
    }
  }, [buildPendingOperations, bumpVersion, showStatus]);

  const handleRevertLastSave = useCallback(async () => {
    setSaving(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/visual-editor/revert-last`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showStatus('err', data?.error || '直前の保存の復元に失敗しました。');
        return;
      }
      setCanRevertLastSave(Boolean(data.canRevertLastSave));
      recordsByElRef.current.clear();
      recordsByUidRef.current.clear();
      orderedUidsRef.current = [];
      undoStackRef.current = [];
      setSelectedUid(null);
      bumpVersion();
      showStatus('ok', '直前に保存した変更を元に戻しました。');
    } catch {
      showStatus('err', 'ローカル開発APIへの接続に失敗しました。');
    } finally {
      setSaving(false);
    }
  }, [bumpVersion, showStatus]);

  // Read live computed style values for the selected element
  const computedValues = useMemo(() => {
    void versionTick;
    if (!selectedRecord) return null;
    const el = selectedRecord.el;
    const cs = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const textVal = selectedRecord.currentText ?? extractElementText(el).text;

    return {
      label: getKoreanElementLabel(el),
      text: textVal,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      widthIsAuto: !selectedRecord.stylePatch.width && !selectedRecord.baseline.initialInlineCss.width,
      heightIsAuto: !selectedRecord.stylePatch.height && !selectedRecord.baseline.initialInlineCss.height,
      paddingTop: parsePxNumber(cs.paddingTop, 0),
      paddingBottom: parsePxNumber(cs.paddingBottom, 0),
      paddingLeft: parsePxNumber(cs.paddingLeft, 0),
      paddingRight: parsePxNumber(cs.paddingRight, 0),
      marginTop: parsePxNumber(cs.marginTop, 0),
      marginBottom: parsePxNumber(cs.marginBottom, 0),
      marginLeft: parsePxNumber(cs.marginLeft, 0),
      marginRight: parsePxNumber(cs.marginRight, 0),
      fontSize: parsePxNumber(cs.fontSize, 14),
      lineHeight: parsePxNumber(cs.lineHeight, Math.round(parsePxNumber(cs.fontSize, 14) * 1.4)),
      borderRadius: parsePxNumber(cs.borderRadius, 0),
      borderWidth: parsePxNumber(cs.borderWidth, 0),
      borderColor: cssColorToHex(selectedRecord.stylePatch.borderColor || cs.borderColor),
      whiteSpace: selectedRecord.stylePatch.whiteSpace || cs.whiteSpace || 'normal',
      wordBreak: selectedRecord.stylePatch.wordBreak || cs.wordBreak || 'normal',
    };
  }, [selectedRecord, versionTick]);

  if (!mounted) return null;

  return createPortal(
    <div data-visual-editor-ui="true" className="fixed inset-0 pointer-events-none z-[2147483000]">
      {/* Hover Highlight Box */}
      {editMode && hoverRect && (!selectedRect || hoverRect.rect.left !== selectedRect.left || hoverRect.rect.top !== selectedRect.top) && (
        <div
          style={{
            position: 'fixed',
            left: hoverRect.rect.left,
            top: hoverRect.rect.top,
            width: hoverRect.rect.width,
            height: hoverRect.rect.height,
            border: '1.5px dashed #3182F6',
            borderRadius: '4px',
            backgroundColor: 'rgba(49, 130, 246, 0.06)',
            pointerEvents: 'none',
            zIndex: 2147483001,
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: -20,
              left: 0,
              backgroundColor: '#3182F6',
              color: '#FFFFFF',
              fontSize: '10px',
              fontWeight: 600,
              padding: '1px 6px',
              borderRadius: '4px',
              whiteSpace: 'nowrap',
            }}
          >
            {hoverRect.label}
          </span>
        </div>
      )}

      {/* Selected Element Highlight Frame */}
      {editMode && selectedRect && !inlineEditor && (
        <div
          style={{
            position: 'fixed',
            left: selectedRect.left,
            top: selectedRect.top,
            width: selectedRect.width,
            height: selectedRect.height,
            border: '2px solid #3182F6',
            borderRadius: '4px',
            boxShadow: '0 0 0 1px rgba(255,255,255,0.8)',
            pointerEvents: 'none',
            zIndex: 2147483002,
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: -22,
              left: 0,
              backgroundColor: '#3182F6',
              color: '#FFFFFF',
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: '4px',
              whiteSpace: 'nowrap',
            }}
          >
            {computedValues?.label} · {Math.round(selectedRect.width)}×{Math.round(selectedRect.height)}px
          </span>
        </div>
      )}

      {/* Double-Click Inline Text Editor */}
      {editMode && inlineEditor && (
        <div
          data-visual-editor-ui="true"
          data-visual-editor-inline-editor="true"
          style={{
            position: 'fixed',
            left: Math.max(8, inlineEditor.rect.left - 4),
            top: Math.max(8, inlineEditor.rect.top - 4),
            minWidth: Math.max(140, inlineEditor.rect.width + 8),
            zIndex: 2147483020,
            pointerEvents: 'auto',
          }}
          className="bg-[#18181B] border-2 border-[#3182F6] rounded-lg p-1.5 shadow-2xl"
        >
          <textarea
            ref={inlineTextareaRef}
            value={inlineEditor.value}
            onChange={(e) => {
              const nextVal = e.target.value;
              setInlineEditor((prev) => (prev ? { ...prev, value: nextVal } : null));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setInlineEditor(null);
              } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                commitInlineEditor();
              }
            }}
            rows={Math.max(2, inlineEditor.value.split('\n').length)}
            style={{
              fontSize: inlineEditor.fontSize,
              lineHeight: inlineEditor.lineHeight,
              fontWeight: inlineEditor.fontWeight,
              fontFamily: inlineEditor.fontFamily,
              textAlign: inlineEditor.textAlign as React.CSSProperties['textAlign'],
            }}
            className="w-full min-h-[44px] bg-[#FFFFFF] text-[#111111] rounded px-2 py-1 outline-none resize-y"
          />
          <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-[#D4D4D8] px-0.5">
            <span>Enter = 改行</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setInlineEditor(null)}
                className="px-2 py-0.5 rounded bg-[#27272A] hover:bg-[#3F3F46] text-[#D4D4D8]"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => commitInlineEditor()}
                className="px-2 py-0.5 rounded bg-[#3182F6] hover:bg-[#3182F6] text-white font-semibold"
              >
                適用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inspector Panel in Right Outer Margin */}
      {editMode && selectedRecord && computedValues && (
        <aside
          data-visual-editor-ui="true"
          style={{
            position: 'fixed',
            top: 16,
            right: 16,
            bottom: 70,
            width: viewportWidth >= 820 ? '340px' : 'calc(100vw - 32px)',
            maxWidth: '356px',
            pointerEvents: 'auto',
            zIndex: 2147483010,
          }}
          className="bg-[#18181B]/95 text-[#F4F4F5] border border-[#3F3F46] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Panel Header */}
          <div className="px-3.5 py-2.5 border-b border-[#27272A] bg-[#09090B]/70 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[12.5px] font-bold text-white">画面編集パネル</span>
                <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-[#3182F6]/20 text-[#3182F6] border border-[#3182F6]/40">
                  {computedValues.label}
                </span>
                {selectedRecord.isClone && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-[#10B981]/20 text-[#6EE7B7]">
                    複製
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-[#A1A1AA]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    apiConnected === true
                      ? 'bg-[#10B981]'
                      : apiConnected === false
                        ? 'bg-[#EF4444]'
                        : 'bg-[#F59E0B]'
                  }`}
                />
                <span>
                  {apiConnected === true
                    ? 'ローカル保存API接続済'
                    : apiConnected === false
                      ? '保存API未接続 (3210番ポート)'
                      : '接続確認中...'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUid(null)}
              className="px-2 py-1 text-[11px] rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-[#D4D4D8] shrink-0"
            >
              閉じる
            </button>
          </div>

          {/* Primary Action Bar */}
          <div className="px-3 py-2 border-b border-[#27272A] bg-[#18181B] flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleDuplicateSelected}
              className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#27272A] hover:bg-[#3F3F46] text-white border border-[#3F3F46]"
            >
              複製
            </button>
            <button
              type="button"
              onClick={handleHideSelected}
              className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#27272A] hover:bg-[#7F1D1D] text-white border border-[#3F3F46]"
            >
              非表示
            </button>
            <button
              type="button"
              disabled={undoCount === 0}
              onClick={handleUndo}
              className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border ${
                undoCount > 0
                  ? 'bg-[#27272A] hover:bg-[#3F3F46] text-white border-[#3F3F46]'
                  : 'bg-[#18181B] text-[#52525B] border-[#27272A] cursor-not-allowed'
              }`}
            >
              元に戻す (Ctrl+Z){undoCount > 0 ? ` · ${undoCount}` : ''}
            </button>
            <button
              type="button"
              disabled={saving || pendingOpsCount === 0}
              onClick={handleSaveToSource}
              className={`ml-auto px-3 py-1.5 text-[11.5px] font-bold rounded-lg transition-colors ${
                pendingOpsCount > 0 && !saving
                  ? 'bg-[#3182F6] hover:bg-[#3182F6] text-white shadow'
                  : 'bg-[#27272A] text-[#71717A] cursor-not-allowed'
              }`}
            >
              {saving ? '保存中...' : `保存${pendingOpsCount > 0 ? ` (${pendingOpsCount})` : ''}`}
            </button>
          </div>

          {/* Status Banner */}
          {statusMessage && (
            <div
              className={`px-3 py-2 text-[11px] leading-snug border-b shrink-0 ${
                statusMessage.type === 'ok'
                  ? 'bg-[#064E3B]/50 border-[#10B981]/40 text-[#A7F3D0]'
                  : statusMessage.type === 'warn'
                    ? 'bg-[#78350F]/40 border-[#F59E0B]/40 text-[#FDE68A]'
                    : 'bg-[#7F1D1D]/50 border-[#EF4444]/40 text-[#FECACA]'
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          {/* Hidden Elements Recovery Bar */}
          {hiddenRecords.length > 0 && (
            <div className="px-3 py-1.5 bg-[#27272A]/60 border-b border-[#27272A] text-[11px] shrink-0">
              <button
                type="button"
                onClick={() => setShowHiddenDrawer((v) => !v)}
                className="w-full flex items-center justify-between text-[#FDE68A]"
              >
                <span>非表示要素 {hiddenRecords.length}件</span>
                <span>{showHiddenDrawer ? '閉じる' : '一覧を見る'}</span>
              </button>
              {showHiddenDrawer && (
                <div className="mt-1.5 space-y-1 max-h-24 overflow-y-auto">
                  {hiddenRecords.map((hr) => (
                    <div key={hr.uid} className="flex items-center justify-between gap-2 bg-[#18181B] px-2 py-1 rounded">
                      <span className="truncate text-[#E4E4E7]">
                        {getKoreanElementLabel(hr.el)} · {(hr.baseline.initialText || '要素').slice(0, 16)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRestoreHidden(hr.uid)}
                        className="px-1.5 py-0.5 text-[10px] rounded bg-[#3182F6] text-white shrink-0"
                      >
                        再表示
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Scrollable Property Sections */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
            {/* Section 1: Text & Line Breaks */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[11.5px] font-bold text-[#3182F6]">テキスト · 改行</h4>
                <span className="text-[10px] text-[#A1A1AA]">画面ダブルクリック可</span>
              </div>
              <textarea
                value={computedValues.text}
                onChange={(e) => handlePanelTextChange(e.target.value)}
                rows={Math.max(2, Math.min(5, computedValues.text.split('\n').length))}
                placeholder="テキストを入力してEnterで改行"
                className="w-full rounded-lg bg-[#09090B] border border-[#3F3F46] px-2.5 py-1.5 text-[12px] text-white focus:border-[#3182F6] outline-none resize-y"
              />
              <PixelStepperControl
                label="文字サイズ"
                value={computedValues.fontSize}
                min={10}
                max={42}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ fontSize: `${v}px` })}
              />
              <PixelStepperControl
                label="行間"
                value={computedValues.lineHeight}
                min={12}
                max={64}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ lineHeight: `${v}px` })}
              />
              <div className="space-y-1">
                <span className="text-[11px] text-[#D4D4D8]">改行モード</span>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { id: 'default', label: '標準', ws: 'normal', wb: 'normal' },
                    { id: 'keep', label: '文節折返し', ws: 'pre-line', wb: 'keep-all' },
                    { id: 'nowrap', label: '1行固定', ws: 'nowrap', wb: 'normal' },
                  ].map((mode) => {
                    const active =
                      mode.id === 'nowrap'
                        ? computedValues.whiteSpace === 'nowrap'
                        : mode.id === 'keep'
                          ? computedValues.whiteSpace === 'pre-line' && computedValues.wordBreak === 'keep-all'
                          : computedValues.whiteSpace !== 'nowrap' && computedValues.wordBreak !== 'keep-all';
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          beginDiscreteStyleChange();
                          updateSelectedStyle({ whiteSpace: mode.ws, wordBreak: mode.wb });
                        }}
                        className={`py-1 px-1.5 rounded-lg text-[10.5px] font-medium border ${
                          active
                            ? 'bg-[#3182F6] border-[#3182F6] text-white'
                            : 'bg-[#27272A] border-[#3F3F46] text-[#D4D4D8] hover:bg-[#3F3F46]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <hr className="border-[#27272A]" />

            {/* Section 2: Size */}
            <section className="space-y-2.5">
              <h4 className="text-[11.5px] font-bold text-[#3182F6]">サイズ (幅 / 高さ)</h4>
              <PixelStepperControl
                label="幅"
                value={computedValues.width}
                min={20}
                max={430}
                isAuto={computedValues.widthIsAuto}
                onResetAuto={() => updateSelectedStyle({ width: '__RESET__' })}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ width: `${v}px` })}
              />
              <PixelStepperControl
                label="高さ"
                value={computedValues.height}
                min={16}
                max={400}
                isAuto={computedValues.heightIsAuto}
                onResetAuto={() => updateSelectedStyle({ height: '__RESET__' })}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ height: `${v}px` })}
              />
            </section>

            <hr className="border-[#27272A]" />

            {/* Section 3: Inner Padding */}
            <section className="space-y-2.5">
              <h4 className="text-[11.5px] font-bold text-[#3182F6]">内側余白 (上下左右)</h4>
              <PixelStepperControl
                label="上パディング"
                value={computedValues.paddingTop}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingTop: `${v}px` })}
              />
              <PixelStepperControl
                label="下パディング"
                value={computedValues.paddingBottom}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingBottom: `${v}px` })}
              />
              <PixelStepperControl
                label="左パディング"
                value={computedValues.paddingLeft}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingLeft: `${v}px` })}
              />
              <PixelStepperControl
                label="右パディング"
                value={computedValues.paddingRight}
                min={0}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ paddingRight: `${v}px` })}
              />
            </section>

            <hr className="border-[#27272A]" />

            {/* Section 4: Outer Margin */}
            <section className="space-y-2.5">
              <h4 className="text-[11.5px] font-bold text-[#3182F6]">外側余白 (上下左右)</h4>
              <PixelStepperControl
                label="上マージン"
                value={computedValues.marginTop}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginTop: `${v}px` })}
              />
              <PixelStepperControl
                label="下マージン"
                value={computedValues.marginBottom}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginBottom: `${v}px` })}
              />
              <PixelStepperControl
                label="左マージン"
                value={computedValues.marginLeft}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginLeft: `${v}px` })}
              />
              <PixelStepperControl
                label="右マージン"
                value={computedValues.marginRight}
                min={-40}
                max={80}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ marginRight: `${v}px` })}
              />
            </section>

            <hr className="border-[#27272A]" />

            {/* Section 5: Border Radius & Border */}
            <section className="space-y-2.5 pb-2">
              <h4 className="text-[11.5px] font-bold text-[#3182F6]">角丸 · 枠線</h4>
              <PixelStepperControl
                label="角丸半径"
                value={computedValues.borderRadius}
                min={0}
                max={50}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ borderRadius: `${v}px` })}
              />
              <PixelStepperControl
                label="枠線の太さ"
                value={computedValues.borderWidth}
                min={0}
                max={12}
                onChangeStart={beginDiscreteStyleChange}
                onChange={(v) => updateSelectedStyle({ borderWidth: `${v}px` })}
              />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-[#E4E4E7] font-medium">枠線カラー</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="枠線カラーを選択"
                      value={computedValues.borderColor}
                      onPointerDown={beginDiscreteStyleChange}
                      onChange={(e) => updateSelectedStyle({ borderColor: e.target.value })}
                      className="w-7 h-6 rounded cursor-pointer bg-transparent border border-[#3F3F46]"
                    />
                    <span className="font-mono text-[10.5px] text-[#A1A1AA]">
                      {computedValues.borderColor.toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {BORDER_PRESET_COLORS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      onClick={() => {
                        beginDiscreteStyleChange();
                        updateSelectedStyle({
                          borderColor: preset.hex,
                          ...(computedValues.borderWidth === 0
                            ? { borderWidth: '1px', borderStyle: 'solid' }
                            : {}),
                        });
                      }}
                      style={{ backgroundColor: preset.hex }}
                      className="w-5 h-5 rounded-full border border-white/30 hover:scale-110 transition-transform"
                    />
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Optional Revert Last Disk Save Footer */}
          {canRevertLastSave && (
            <div className="px-3.5 py-2 border-t border-[#27272A] bg-[#09090B]/70 flex items-center justify-between text-[10.5px] shrink-0">
              <span className="text-[#A1A1AA]">ファイルに保存済み</span>
              <button
                type="button"
                disabled={saving}
                onClick={handleRevertLastSave}
                className="px-2 py-1 rounded bg-[#27272A] hover:bg-[#3F3F46] text-[#FDE68A] font-medium"
              >
                直前の保存を元に戻す
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Floating Compact Bar when Edit Mode is ON but no element selected yet */}
      {editMode && !selectedRecord && (
        <div
          data-visual-editor-ui="true"
          style={{
            position: 'fixed',
            bottom: 64,
            right: 16,
            pointerEvents: 'auto',
            zIndex: 2147483010,
          }}
          className="max-w-[300px] bg-[#18181B]/95 text-[#F4F4F5] border border-[#3F3F46] rounded-xl px-3.5 py-2.5 shadow-xl space-y-2"
        >
          <div className="text-[11.5px] leading-relaxed">
            <strong className="text-[#3182F6] block mb-0.5">編集モード ON（操作一時停止）</strong>
            画面上のボタンや文字を<strong>クリック</strong>してください。
            <br />
            文字を<strong>ダブルクリック</strong>すると直接編集できます。
          </div>
          {(pendingOpsCount > 0 || undoCount > 0 || hiddenRecords.length > 0 || canRevertLastSave) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#27272A]">
              {undoCount > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  className="px-2 py-1 text-[10.5px] rounded bg-[#27272A] hover:bg-[#3F3F46] text-white"
                >
                  元に戻す ({undoCount})
                </button>
              )}
              {hiddenRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleRestoreHidden(hiddenRecords[hiddenRecords.length - 1].uid)}
                  className="px-2 py-1 text-[10.5px] rounded bg-[#27272A] hover:bg-[#3F3F46] text-[#FDE68A]"
                >
                  非表示要素を復元
                </button>
              )}
              {pendingOpsCount > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveToSource}
                  className="ml-auto px-2.5 py-1 text-[11px] font-bold rounded bg-[#3182F6] hover:bg-[#3182F6] text-white"
                >
                  {saving ? '保存中...' : `保存 (${pendingOpsCount})`}
                </button>
              )}
              {pendingOpsCount === 0 && canRevertLastSave && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRevertLastSave}
                  className="px-2 py-1 text-[10.5px] rounded bg-[#27272A] hover:bg-[#3F3F46] text-[#FDE68A]"
                >
                  直前の保存を元に戻す
                </button>
              )}
            </div>
          )}
          {statusMessage && (
            <div
              className={`text-[10.5px] px-2 py-1 rounded ${
                statusMessage.type === 'ok'
                  ? 'bg-[#064E3B]/60 text-[#A7F3D0]'
                  : statusMessage.type === 'warn'
                    ? 'bg-[#78350F]/50 text-[#FDE68A]'
                    : 'bg-[#7F1D1D]/60 text-[#FECACA]'
              }`}
            >
              {statusMessage.text}
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right Fixed Toggle Pill: 編集モード ON/OFF */}
      <button
        type="button"
        data-visual-editor-ui="true"
        onClick={() => {
          setEditMode((prev) => {
            const next = !prev;
            if (!next) {
              setInlineEditor(null);
              setHoverRect(null);
            }
            return next;
          });
        }}
        style={{
          position: 'fixed',
          bottom: 16,
          right: 16,
          pointerEvents: 'auto',
          zIndex: 2147483030,
        }}
        className={`hidden md:flex items-center gap-2 px-3.5 py-2 rounded-full text-[12px] font-bold whitespace-nowrap shrink-0 shadow-lg border transition-[transform,opacity,background-color,border-color] active:scale-95 ${
          editMode
            ? 'bg-[#3182F6] hover:bg-[#3182F6] text-white border-[#3182F6]'
            : 'bg-[#18181B]/90 hover:bg-[#27272A] text-[#F4F4F5] border-[#3F3F46]'
        }`}
      >
        <span
          className={`w-2 h-2 rounded-full ${
            editMode ? 'bg-[#4ADE80] animate-pulse' : 'bg-[#71717A]'
          }`}
        />
        <span>{editMode ? '編集モード ON' : '編集モード OFF'}</span>
        {editMode && pendingOpsCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[10.5px]">
            {pendingOpsCount}
          </span>
        )}
      </button>
    </div>,
    document.body
  );
}
