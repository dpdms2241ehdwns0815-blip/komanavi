'use client';

export interface TargetMetadata {
  ownerComponents: string[];
  debugSources: string[];
  tagName: string;
  originalClassName: string;
  originalId: string;
  originalAriaLabel: string;
  originalDirectText: string;
  originalFullText: string;
  parentTagName: string;
  parentClassName: string;
  occurrenceIndex: number;
}

export interface ElementBaseline {
  targetMetadata: TargetMetadata;
  initialText: string;
  hasTextSlot: boolean;
  initialInlineCss: Record<string, string>;
  initialDisplay: string;
}

export interface TrackedElementRecord {
  uid: string;
  el: HTMLElement;
  isClone: boolean;
  clonedFromUid: string | null;
  baseline: ElementBaseline;
  stylePatch: Record<string, string>;
  currentText: string | null;
  hidden: boolean;
}

export interface SaveOperationPayload {
  kind: 'update' | 'duplicate' | 'hide';
  target: TargetMetadata;
  stylePatch?: Record<string, string>;
  textChange?: {
    fromText: string;
    toText: string;
  };
  cloneStylePatch?: Record<string, string>;
  cloneTextChange?: {
    fromText: string;
    toText: string;
  };
}

interface ReactFiberLike {
  type?: unknown;
  return?: ReactFiberLike | null;
  memoizedProps?: Record<string, unknown>;
  _debugStack?: { stack?: string } | null;
  _debugOwner?: ReactFiberLike | null;
}

const SVG_SUBTAGS = new Set([
  'svg',
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'ellipse',
  'g',
  'defs',
  'clipPath',
  'use',
]);

const NON_SELECTABLE_TAGS = new Set(['html', 'body', 'script', 'style', 'noscript']);

const STYLE_KEYS_TRACKED = [
  'width',
  'height',
  'display',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'fontSize',
  'lineHeight',
  'borderRadius',
  'borderWidth',
  'borderStyle',
  'borderColor',
  'whiteSpace',
  'wordBreak',
] as const;

/**
 * Normalizes a clicked DOM node to a practical editable element (e.g. promotes SVG icon clicks to enclosing button).
 */
export function resolveEditableElement(raw: EventTarget | null): HTMLElement | null {
  if (!(raw instanceof Element)) return null;
  if (raw.closest('[data-visual-editor-ui="true"]')) return null;

  let cur: Element | null = raw;
  while (cur && SVG_SUBTAGS.has(cur.tagName.toLowerCase())) {
    cur = cur.parentElement;
  }
  if (!(cur instanceof HTMLElement)) return null;

  const tag = cur.tagName.toLowerCase();
  if (NON_SELECTABLE_TAGS.has(tag) || cur.id === 'komanavi-modal-root') {
    return null;
  }

  // Promote tiny decorative dots inside buttons/links up to their interactive parent
  const rect = cur.getBoundingClientRect();
  if (
    (tag === 'span' || tag === 'div' || tag === 'i') &&
    rect.width <= 12 &&
    rect.height <= 12 &&
    !cur.textContent?.trim()
  ) {
    const parentInteractive = cur.closest('button, a, label');
    if (parentInteractive instanceof HTMLElement) return parentInteractive;
  }

  return cur;
}

/**
 * Reads the internal React 19 fiber node attached to a DOM element in dev mode.
 */
function getReactFiberFromDom(el: HTMLElement): ReactFiberLike | null {
  const keys = Object.keys(el);
  for (const key of keys) {
    if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) {
      return (el as unknown as Record<string, ReactFiberLike>)[key] ?? null;
    }
  }
  return null;
}

function getComponentName(typeVal: unknown): string | null {
  if (typeof typeVal === 'function') {
    const fn = typeVal as { displayName?: string; name?: string };
    return fn.displayName || fn.name || null;
  }
  if (typeof typeVal === 'object' && typeVal !== null) {
    const obj = typeVal as { displayName?: string; name?: string; render?: { displayName?: string; name?: string } };
    return obj.displayName || obj.name || obj.render?.displayName || obj.render?.name || null;
  }
  return null;
}

/**
 * Extracts text from direct text/br children (preserving newline boundaries) or fallback single text wrapper.
 */
export function extractElementText(el: HTMLElement): { text: string; hasDirectText: boolean } {
  let direct = '';
  let hasDirectTextNode = false;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const val = child.textContent ?? '';
      if (val.trim().length > 0 || direct.length > 0) {
        direct += val;
        if (val.trim().length > 0) hasDirectTextNode = true;
      }
    } else if (child instanceof HTMLElement && child.tagName.toLowerCase() === 'br') {
      direct += '\n';
      hasDirectTextNode = true;
    }
  }

  if (hasDirectTextNode) {
    return { text: direct.replace(/\r\n/g, '\n').trim(), hasDirectText: true };
  }

  // Fallback for elements wrapping only text/br inside child tags (e.g. button > span)
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const full = (clone.textContent ?? '').replace(/\r\n/g, '\n').trim();
  return { text: full, hasDirectText: false };
}

/**
 * Safely updates visible text and line breaks inside an element while preserving sibling icons (like <svg>).
 */
export function applyElementText(el: HTMLElement, nextText: string): void {
  const normalized = nextText.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  // Check if the element has direct text or br nodes, or only childless/text structure
  const childNodes = Array.from(el.childNodes);
  const firstDirectText = childNodes.find(
    (n) =>
      (n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0) ||
      (n instanceof HTMLElement && n.tagName.toLowerCase() === 'br')
  );

  const buildNodes = (): Node[] => {
    const fragNodes: Node[] = [];
    lines.forEach((line, idx) => {
      if (idx > 0) fragNodes.push(document.createElement('br'));
      if (line.length > 0 || lines.length === 1) {
        fragNodes.push(document.createTextNode(line));
      }
    });
    return fragNodes;
  };

  if (firstDirectText || el.children.length === 0) {
    // Keep non-text elements (e.g. svg), replace direct text/br slots
    let inserted = false;
    for (const node of childNodes) {
      const isTextOrBr =
        node.nodeType === Node.TEXT_NODE ||
        (node instanceof HTMLElement && node.tagName.toLowerCase() === 'br');
      if (isTextOrBr) {
        if (!inserted) {
          for (const newNode of buildNodes()) {
            el.insertBefore(newNode, node);
          }
          inserted = true;
        }
        el.removeChild(node);
      }
    }
    if (!inserted) {
      for (const newNode of buildNodes()) {
        el.appendChild(newNode);
      }
    }
    return;
  }

  // If element wraps a single text-bearing child (e.g. button > span), update that innermost text holder
  const textCandidates = Array.from(el.querySelectorAll('span, p, strong, em, small, div')).filter(
    (cand) =>
      cand instanceof HTMLElement &&
      !cand.querySelector('svg') &&
      Array.from(cand.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim())
  );

  if (textCandidates.length === 1 && textCandidates[0] instanceof HTMLElement) {
    applyElementText(textCandidates[0], nextText);
    return;
  }

  // Last resort: replace non-svg text content cleanly
  const svgKeep = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'svg');
  el.textContent = '';
  svgKeep.forEach((s) => el.appendChild(s));
  for (const newNode of buildNodes()) {
    el.appendChild(newNode);
  }
}

/**
 * Finds the best text-editing target if the user double-clicks a parent element containing a single text span.
 */
export function resolveTextEditableTarget(el: HTMLElement): HTMLElement {
  const { hasDirectText } = extractElementText(el);
  if (hasDirectText || el.children.length === 0) return el;
  const textSpans = Array.from(el.children).filter(
    (ch): ch is HTMLElement =>
      ch instanceof HTMLElement &&
      ch.tagName.toLowerCase() !== 'svg' &&
      extractElementText(ch).text.length > 0
  );
  if (textSpans.length === 1) {
    return resolveTextEditableTarget(textSpans[0]);
  }
  return el;
}

/**
 * Captures immutable baseline metadata for a DOM element before any visual edits are applied.
 */
export function captureElementBaseline(
  el: HTMLElement,
  existingRecords: Map<HTMLElement, TrackedElementRecord>
): ElementBaseline {
  const fiber = getReactFiberFromDom(el);
  const ownerComponents: string[] = [];
  const debugSources: string[] = [];

  let cur: ReactFiberLike | null = fiber;
  let hops = 0;
  while (cur && hops < 40) {
    if (cur._debugStack?.stack) {
      debugSources.push(cur._debugStack.stack);
    }
    const name = getComponentName(cur.type);
    if (name && !ownerComponents.includes(name)) {
      ownerComponents.push(name);
    }
    cur = cur._debugOwner ?? cur.return ?? null;
    hops++;
  }

  const tagName = el.tagName.toLowerCase();
  const propClass = fiber?.memoizedProps?.className;
  const originalClassName =
    typeof propClass === 'string' ? propClass : el.getAttribute('class') || '';
  const propAria = fiber?.memoizedProps?.['aria-label'];
  const originalAriaLabel =
    typeof propAria === 'string' ? propAria : el.getAttribute('aria-label') || '';
  const originalId = el.id || '';

  const { text: initialText, hasDirectText } = extractElementText(el);
  const originalDirectText = hasDirectText ? initialText : '';
  const originalFullText = (el.innerText || el.textContent || '').replace(/\r\n/g, '\n').trim();

  const parent = el.parentElement;
  const parentTagName = parent ? parent.tagName.toLowerCase() : '';
  const parentFiber = parent ? getReactFiberFromDom(parent) : null;
  const parentPropClass = parentFiber?.memoizedProps?.className;
  const parentClassName =
    typeof parentPropClass === 'string' ? parentPropClass : parent?.getAttribute('class') || '';

  // Compute occurrence index among identical siblings/peers on page for tie-breaking
  let occurrenceIndex = 0;
  const peers = Array.from(document.querySelectorAll(tagName));
  for (const peer of peers) {
    if (peer === el) break;
    if (!(peer instanceof HTMLElement)) continue;
    if (peer.closest('[data-visual-editor-ui="true"]')) continue;
    const peerRec = existingRecords.get(peer);
    const peerClass = peerRec
      ? peerRec.baseline.targetMetadata.originalClassName
      : peer.getAttribute('class') || '';
    const peerText = peerRec
      ? peerRec.baseline.targetMetadata.originalFullText
      : (peer.innerText || peer.textContent || '').replace(/\r\n/g, '\n').trim();
    if (peerClass === originalClassName && peerText === originalFullText) {
      occurrenceIndex++;
    }
  }

  const initialInlineCss: Record<string, string> = {};
  for (const prop of STYLE_KEYS_TRACKED) {
    initialInlineCss[prop] = el.style[prop] || '';
  }

  return {
    targetMetadata: {
      ownerComponents,
      debugSources,
      tagName,
      originalClassName,
      originalId,
      originalAriaLabel,
      originalDirectText,
      originalFullText,
      parentTagName,
      parentClassName,
      occurrenceIndex,
    },
    initialText,
    hasTextSlot: initialText.length > 0 || el.children.length === 0,
    initialInlineCss,
    initialDisplay: el.style.display || '',
  };
}

/**
 * Restores a DOM element's inline styles back to baseline and re-applies a given stylePatch map.
 */
export function applyStylePatchToDom(
  el: HTMLElement,
  baseline: ElementBaseline,
  stylePatch: Record<string, string>
): void {
  for (const prop of STYLE_KEYS_TRACKED) {
    const cssProp = prop as unknown as keyof CSSStyleDeclaration;
    const baseVal = baseline.initialInlineCss[prop] ?? '';
    const patched = stylePatch[prop];
    if (patched === undefined || patched === '__RESET__') {
      (el.style as unknown as Record<string, string>)[cssProp as string] = baseVal;
    } else {
      (el.style as unknown as Record<string, string>)[cssProp as string] = patched;
    }
  }
}

/**
 * Returns a human-friendly Japanese label describing the selected element type.
 */
export function getKoreanElementLabel(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();
  if (tag === 'button') return 'ボタン';
  if (tag === 'a') return 'リンク';
  if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') return '見出し';
  if (tag === 'p' || tag === 'span' || tag === 'label') return 'テキスト';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return '入力欄';
  if (tag === 'img') return '画像';
  return '要素';
}

/**
 * Parses a CSS pixel value safely (e.g. "16px" -> 16), falling back when auto/normal.
 */
export function parsePxNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

/**
 * Converts any computed RGB/RGBA color string to `#rrggbb` for `<input type="color">`.
 */
export function cssColorToHex(color: string): string {
  const trimmed = (color || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  const m = trimmed.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return '#111111';
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(Number(m[1]))}${toHex(Number(m[2]))}${toHex(Number(m[3]))}`;
}
