'use client';

import { useEffect } from 'react';
import { syncSystemBarsTheme } from '@/lib/nativePermissions';
import {
  resolveChapterSystemBarTheme,
  type ChapterSystemBarInput,
  type SystemBarThemeSpec,
} from '@/lib/systemBarPalette';

export { resolveChapterSystemBarTheme, type ChapterSystemBarInput, type SystemBarThemeSpec };

export interface SystemBarEdgeColors {
  topColor: string;
  bottomColor: string;
  dark?: boolean;
}

let currentBaseTheme: SystemBarThemeSpec = {
  dark: false,
  topColor: '#F2F4F6',
  bottomColor: '#F2F4F6',
};

interface OverrideEntry {
  id: symbol;
  lightSpec: SystemBarEdgeColors;
  darkSpec?: SystemBarEdgeColors;
}

const overrideStack: OverrideEntry[] = [];

function applyEffectiveSystemBarTheme(): void {
  const isDark = currentBaseTheme.dark;
  const topOverride = overrideStack.length > 0 ? overrideStack[overrideStack.length - 1] : null;
  if (topOverride) {
    const chosen = isDark && topOverride.darkSpec ? topOverride.darkSpec : topOverride.lightSpec;
    syncSystemBarsTheme({
      dark: chosen.dark ?? isDark,
      topColor: chosen.topColor,
      bottomColor: chosen.bottomColor,
    });
    return;
  }
  syncSystemBarsTheme(currentBaseTheme);
}

/** Sets the base chapter/shell system bar palette and re-syncs active overrides. */
export function setBaseSystemBarTheme(spec: SystemBarThemeSpec): void {
  currentBaseTheme = spec;
  applyEffectiveSystemBarTheme();
}

/** Temporarily overrides system bar colors while a fullscreen modal/viewer is mounted. */
export function useSystemBarOverride(
  active: boolean,
  lightSpec: SystemBarEdgeColors,
  darkSpec?: SystemBarEdgeColors
): void {
  const lightTop = lightSpec.topColor;
  const lightBottom = lightSpec.bottomColor;
  const lightDark = lightSpec.dark;
  const darkTop = darkSpec?.topColor;
  const darkBottom = darkSpec?.bottomColor;
  const darkFlag = darkSpec?.dark;

  useEffect(() => {
    if (!active) return;
    const id = Symbol('system-bar-override');
    overrideStack.push({
      id,
      lightSpec: { topColor: lightTop, bottomColor: lightBottom, dark: lightDark },
      darkSpec:
        darkTop && darkBottom
          ? { topColor: darkTop, bottomColor: darkBottom, dark: darkFlag }
          : undefined,
    });
    applyEffectiveSystemBarTheme();
    return () => {
      const idx = overrideStack.findIndex((entry) => entry.id === id);
      if (idx >= 0) overrideStack.splice(idx, 1);
      applyEffectiveSystemBarTheme();
    };
  }, [active, lightTop, lightBottom, lightDark, darkTop, darkBottom, darkFlag]);
}
