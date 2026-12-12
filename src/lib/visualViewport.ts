/** Keep the app shell within the keyboard's visible viewport without resizing it on pinch zoom. */
export function subscribeVisualViewportHeight(): () => void {
  if (typeof window === 'undefined') return () => {};

  const viewport = window.visualViewport;
  const style = document.documentElement.style;
  const property = '--kn-visual-viewport-height';
  const previousValue = style.getPropertyValue(property);
  const previousPriority = style.getPropertyPriority(property);
  let lastHeight: string | null = null;

  const syncViewportHeight = () => {
    // Pinch zoom changes the visual viewport but must preserve the zoomed layout.
    if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
    const height = viewport?.height ?? window.innerHeight;
    if (!Number.isFinite(height) || height <= 0) return;
    const nextHeight = `${Math.round(height)}px`;
    if (nextHeight === lastHeight) return;
    lastHeight = nextHeight;
    style.setProperty(property, nextHeight);
  };

  // Write before chat's resize rAF reads its scroll geometry; no React render or forced layout.
  syncViewportHeight();
  viewport?.addEventListener('resize', syncViewportHeight);
  window.addEventListener('resize', syncViewportHeight);

  return () => {
    viewport?.removeEventListener('resize', syncViewportHeight);
    window.removeEventListener('resize', syncViewportHeight);
    if (lastHeight !== null && style.getPropertyValue(property) === lastHeight) {
      if (previousValue) style.setProperty(property, previousValue, previousPriority);
      else style.removeProperty(property);
    }
  };
}
