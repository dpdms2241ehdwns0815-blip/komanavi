export const TABLET_PORTRAIT_MIN_PX = 768;
export const TABLET_LANDSCAPE_MIN_PX = 1024;

export interface ViewportMode {
  isMobile: boolean;
  isTabletPortrait: boolean;
  isTabletLandscape: boolean;
  isTablet: boolean;
}

export const DEFAULT_VIEWPORT_MODE: ViewportMode = Object.freeze({
  isMobile: true,
  isTabletPortrait: false,
  isTabletLandscape: false,
  isTablet: false,
});

/** Pure breakpoint resolver matching Tailwind `md:` (768px) and `lg:` (1024px). */
export function resolveViewportMode(widthPx: number): ViewportMode {
  if (!Number.isFinite(widthPx) || widthPx < TABLET_PORTRAIT_MIN_PX) {
    return DEFAULT_VIEWPORT_MODE;
  }
  if (widthPx < TABLET_LANDSCAPE_MIN_PX) {
    return {
      isMobile: false,
      isTabletPortrait: true,
      isTabletLandscape: false,
      isTablet: true,
    };
  }
  return {
    isMobile: false,
    isTabletPortrait: false,
    isTabletLandscape: true,
    isTablet: true,
  };
}
