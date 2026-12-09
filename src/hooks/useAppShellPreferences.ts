'use client';

import { useCallback, useEffect, useState } from 'react';
import type { LegalDocTab } from '@/data/legalDocuments';
import { detectByokProviderFromKey } from '@/lib/aiClient';
import {
  readCachedString,
  removeCachedStorageKey,
  writeCachedString,
} from '@/lib/localJsonCache';
import { syncSystemBarsTheme } from '@/lib/nativePermissions';
import { isSupabaseConfigured } from '@/lib/supabase';
import type { AccountRoleMode, ThemeMode } from '@/types/komanavi';

/**
 * Encapsulates splash boot timers, theme/font DOM syncing, global shell modal flags,
 * and cached BYOK API settings outside the root page component.
 */
export function useAppShellPreferences() {
  const [hydrated, setHydrated] = useState(false);
  const [authBootSettled, setAuthBootSettled] = useState(() => !isSupabaseConfigured);
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);
  const [splashPhase, setSplashPhase] = useState<'showing' | 'exiting' | 'done'>('showing');

  const [themeMode, setThemeMode] = useState<ThemeMode>('light');
  const [accountRoleMode, setAccountRoleMode] = useState<AccountRoleMode>('student');
  const [byokAiProvider, setByokAiProvider] = useState<'gemini' | 'openai'>('gemini');
  const [byokGeminiKey, setByokGeminiKey] = useState('');

  const [showRankSheet, setShowRankSheet] = useState(false);
  const [showMyPage, setShowMyPage] = useState(false);
  const [showNotificationInbox, setShowNotificationInbox] = useState(false);
  const [legalCenterState, setLegalCenterState] = useState<{
    tab: LegalDocTab;
    reportTarget?: string | null;
  } | null>(null);
  const [showAttModal, setShowAttModal] = useState(false);
  const [focusMyPageSection, setFocusMyPageSection] = useState<'byok' | 'support' | null>(null);
  const [komaShortcutSeq, setKomaShortcutSeq] = useState(0);

  useEffect(() => {
    const minTimer = window.setTimeout(() => setMinSplashElapsed(true), 320);
    const maxTimer = window.setTimeout(() => setAuthBootSettled(true), 1600);
    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !authBootSettled || !minSplashElapsed || splashPhase !== 'showing') return;
    setSplashPhase('exiting');
  }, [hydrated, authBootSettled, minSplashElapsed, splashPhase]);

  useEffect(() => {
    if (splashPhase !== 'exiting') return;
    const doneTimer = window.setTimeout(() => setSplashPhase('done'), 240);
    return () => window.clearTimeout(doneTimer);
  }, [splashPhase]);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    syncSystemBarsTheme(themeMode === 'dark');
  }, [themeMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncVisibility = () => {
      document.documentElement.dataset.appHidden = document.hidden ? 'true' : 'false';
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => document.removeEventListener('visibilitychange', syncVisibility);
  }, []);

  const hydrateByokFromCache = useCallback(() => {
    if (typeof window === 'undefined') return;
    const savedByok =
      readCachedString('komanavi_byok_api_key') || readCachedString('komanavi_byok_gemini_key');
    const savedProv = readCachedString('komanavi_byok_provider');
    if (savedByok) {
      setByokGeminiKey(savedByok);
      if (savedProv === 'gemini' || savedProv === 'openai') setByokAiProvider(savedProv);
      else {
        const detected = detectByokProviderFromKey(savedByok);
        if (detected) setByokAiProvider(detected);
      }
    }
  }, []);

  const saveByokProvider = useCallback((p: 'gemini' | 'openai') => {
    setByokAiProvider(p);
    writeCachedString('komanavi_byok_provider', p);
  }, []);

  const saveByokApiKey = useCallback(
    (key: string) => {
      setByokGeminiKey(key);
      const detected = detectByokProviderFromKey(key);
      const provToSave = detected ?? byokAiProvider;
      if (detected) setByokAiProvider(detected);
      if (key) {
        writeCachedString('komanavi_byok_api_key', key);
        writeCachedString('komanavi_byok_provider', provToSave);
      } else {
        removeCachedStorageKey('komanavi_byok_api_key');
        removeCachedStorageKey('komanavi_byok_gemini_key');
      }
    },
    [byokAiProvider]
  );

  return {
    hydrated,
    setHydrated,
    authBootSettled,
    setAuthBootSettled,
    splashPhase,
    themeMode,
    setThemeMode,
    accountRoleMode,
    setAccountRoleMode,
    byokAiProvider,
    setByokAiProvider,
    byokGeminiKey,
    setByokGeminiKey,
    hydrateByokFromCache,
    saveByokProvider,
    saveByokApiKey,
    showRankSheet,
    setShowRankSheet,
    showMyPage,
    setShowMyPage,
    showNotificationInbox,
    setShowNotificationInbox,
    legalCenterState,
    setLegalCenterState,
    showAttModal,
    setShowAttModal,
    focusMyPageSection,
    setFocusMyPageSection,
    komaShortcutSeq,
    setKomaShortcutSeq,
  };
}
