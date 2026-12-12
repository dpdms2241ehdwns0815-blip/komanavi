interface EdgeDragTouchOptions {
  /** Starts tracking only when the real scroller and nested content are at the top. */
  start: (event: TouchEvent) => boolean;
  move: (event: TouchEvent) => void;
  active: () => boolean;
  locked: () => boolean;
  cancel: () => void;
}

/** Ordinary scrolling never carries a non-passive move listener. */
export function attachEdgeDragTouchGuard(node: HTMLElement, options: EdgeDragTouchOptions): () => void {
  const detachMove = () => node.removeEventListener('touchmove', onMove);
  const onMove = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      options.cancel();
      detachMove();
      return;
    }
    options.move(event);
    if (options.active() && options.locked() && event.cancelable) event.preventDefault();
    if (!options.active()) detachMove();
  };
  const onStart = (event: TouchEvent) => {
    detachMove();
    if (event.touches.length !== 1) { options.cancel(); return; }
    if (options.start(event)) {
      node.addEventListener('touchmove', onMove, { passive: false });
    }
  };
  const onCancel = () => { detachMove(); options.cancel(); };
  node.addEventListener('touchstart', onStart, { passive: true });
  node.addEventListener('touchend', detachMove, { passive: true });
  node.addEventListener('touchcancel', onCancel, { passive: true });
  return () => {
    detachMove();
    node.removeEventListener('touchstart', onStart);
    node.removeEventListener('touchend', detachMove);
    node.removeEventListener('touchcancel', onCancel);
  };
}
