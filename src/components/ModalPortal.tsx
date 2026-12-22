'use client';

import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { notifyOverlayDomChange } from '@/lib/overlayNavigation';

interface ModalPortalProps {
  children: ReactNode;
}

const ModalPortalThemeContext = createContext<string>('');

export function ModalPortalThemeProvider({
  themeClassName,
  children,
}: {
  themeClassName: string;
  children: ReactNode;
}) {
  return (
    <ModalPortalThemeContext.Provider value={themeClassName}>
      {children}
    </ModalPortalThemeContext.Provider>
  );
}

const emptySubscribe = () => () => {};
const getModalContainer = () => document.getElementById('komanavi-modal-root') ?? document.body;
const getServerSnapshot = () => null;

/**
 * Renders chapter modals outside the horizontally translated track into `#komanavi-modal-root`
 * so overlays stay anchored to the active phone viewport across all chapters.
 */
export function ModalPortal({ children }: ModalPortalProps) {
  const container = useSyncExternalStore(emptySubscribe, getModalContainer, getServerSnapshot);
  const inheritedTheme = useContext(ModalPortalThemeContext);
  const portalRootRef = useRef<HTMLDivElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!container || !portalRootRef.current) return;
    notifyOverlayDomChange();
    previousActiveElementRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusFrame = window.requestAnimationFrame(() => {
      const root = portalRootRef.current;
      const focusTarget = root?.querySelector<HTMLElement>('[data-modal-autofocus], [role="dialog"], button, input, textarea, select, [tabindex]:not([tabindex="-1"])');
      if (!focusTarget) return;
      if (focusTarget.getAttribute('role') === 'dialog' && !focusTarget.hasAttribute('tabindex')) {
        focusTarget.setAttribute('tabindex', '-1');
      }
      focusTarget.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(focusFrame);
      previousActiveElementRef.current?.focus({ preventScroll: true });
      previousActiveElementRef.current = null;
      window.setTimeout(() => notifyOverlayDomChange(), 0);
    };
  }, [container]);

  if (!container) return null;
  const stopBubble = (e: React.SyntheticEvent) => {
    // Leaflet tracks drags and pinches with document listeners.
    if (e.target instanceof Element && e.target.closest('[data-map-provider]')) return;
    e.stopPropagation();
  };
  return createPortal(
    <div
      data-komanavi-overlay="true"
      ref={portalRootRef}
      className={inheritedTheme ? `contents ${inheritedTheme}` : 'contents'}
      onTouchStart={stopBubble}
      onTouchMove={stopBubble}
      onTouchEnd={stopBubble}
      onTouchCancel={stopBubble}
      onPointerDown={stopBubble}
      onPointerMove={stopBubble}
      onPointerUp={stopBubble}
      onPointerCancel={stopBubble}
      onWheel={stopBubble}
    >
      {children}
    </div>,
    container
  );
}

export function SheetGrabberBar({
  grabberProps,
  isFullscreen,
}: {
  grabberProps: React.ButtonHTMLAttributes<HTMLButtonElement> & { 'data-sheet-grabber'?: string };
  isFullscreen?: boolean;
}) {
  return (
    <div className="flex justify-center shrink-0">
      <button
        {...grabberProps}
        type="button"
        className="min-w-[84px] min-h-[28px] px-8 py-1.5 kn-control flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kn-border-focus)]"
      >
        <span
          className={`h-1 rounded-full block transition-colors ${
            isFullscreen ? 'w-12 bg-[#8B95A1]' : 'w-10 bg-[#D1D6DB]'
          }`}
        />
      </button>
    </div>
  );
}
