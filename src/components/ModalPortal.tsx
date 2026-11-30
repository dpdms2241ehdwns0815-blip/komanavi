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
      onPointerDown={stopBubble}
      onPointerMove={stopBubble}
      onPointerUp={stopBubble}
      onWheel={stopBubble}
    >
      {children}
    </div>,
    container
  );
}
