export interface SystemBarThemeSpec {
  dark: boolean;
  topColor: string;
  bottomColor: string;
}

export interface ChapterSystemBarInput {
  dark: boolean;
  onboarded: boolean;
  splashActive: boolean;
  activeChapter: number;
}

/**
 * Resolves exact top (status bar) and bottom (navigation bar) hex colors
 * for the active screen or chapter so system bars blend seamlessly edge-to-edge.
 */
export function resolveChapterSystemBarTheme({
  dark,
  onboarded,
  splashActive,
  activeChapter,
}: ChapterSystemBarInput): SystemBarThemeSpec {
  if (dark) {
    if (splashActive || !onboarded) {
      return { dark: true, topColor: '#141720', bottomColor: '#141720' };
    }
    const usesGlassTop = activeChapter === 2 || activeChapter === 3 || activeChapter === 4;
    return {
      dark: true,
      topColor: usesGlassTop ? '#181C26' : '#141720',
      bottomColor: '#181C26',
    };
  }

  if (splashActive || !onboarded) {
    return { dark: false, topColor: '#F2F4F6', bottomColor: '#F2F4F6' };
  }

  // Chapters 0 (Home), 1 (Timetable) have --kn-bg (#F2F4F6) top canvas headers;
  // Chapters 2 (Messages), 3 (Map), 4 (KomaTomo + KomaOnboardingWizard) have #FFFFFF top surfaces.
  // All 5 chapters share the .glass-bar (#FFFFFF) bottom navigation bar.
  const usesWhiteTop = activeChapter === 2 || activeChapter === 3 || activeChapter === 4;
  return {
    dark: false,
    topColor: usesWhiteTop ? '#FFFFFF' : '#F2F4F6',
    bottomColor: '#FFFFFF',
  };
}
