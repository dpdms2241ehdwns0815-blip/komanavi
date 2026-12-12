'use client';

import type { ReactNode } from 'react';
import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

interface ModalPortalProps {
  children: ReactNode;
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
  if (!container) return null;
  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };
  return createPortal(
    <div
      data-komanavi-overlay="true"
      className="contents"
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
        className="min-w-[44px] min-h-[44px] px-7 rounded-full flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kn-border-focus)]"
      >
        <span
          className={`h-1 rounded-full block ${
            isFullscreen ? 'w-12 bg-[#A1A1AA]' : 'w-10 bg-[#D4D4D8]'
          }`}
        />
      </button>
    </div>
  );
}
