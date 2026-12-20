'use client';

/**
 * Phase A3: Cloudflare Turnstile Bot Protection Widget
 *
 * - Uses the configured site key, with an opt-in test key for loopback auth forms
 * - Loads Turnstile script lazily once (`render=explicit`) and emits fresh verification tokens
 */

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';

interface TurnstileGlobal {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      language?: string;
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => string;
  reset?: (widgetId?: string) => void;
  remove?: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileGlobal;
  }
}

const SITE_KEY = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim();
const LOCAL_TEST_SITE_KEY = '1x00000000000000000000AA';

function getLocalAuthSiteKey() {
  return typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? LOCAL_TEST_SITE_KEY
    : SITE_KEY;
}

// The hostname is fixed for the lifetime of the page.
const subscribeToSiteKey = () => () => {};
const getConfiguredSiteKey = () => SITE_KEY;
const getServerAuthSiteKey = () => '';

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  const scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (existing) {
      if (existing.dataset.turnstileLoaded === 'true') {
        reject(new Error('TURNSTILE_LOAD_FAILED'));
        return;
      }
      existing.addEventListener('load', () => {
        existing.dataset.turnstileLoaded = 'true';
        resolve();
      }, { once: true });
      existing.addEventListener('error', () => reject(new Error('TURNSTILE_LOAD_FAILED')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      script.dataset.turnstileLoaded = 'true';
      resolve();
    };
    script.onerror = () => reject(new Error('TURNSTILE_LOAD_FAILED'));
    document.head.appendChild(script);
  });

  turnstileScriptPromise = scriptPromise.catch((error: unknown) => {
    const failedScript = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (failedScript && !window.turnstile) failedScript.remove();
    turnstileScriptPromise = null;
    throw error;
  });

  return turnstileScriptPromise;
}

export function isTurnstileConfigured(useLocalTestKey = false): boolean {
  return Boolean(useLocalTestKey ? getLocalAuthSiteKey() : SITE_KEY);
}

interface TurnstileWidgetProps {
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  language?: string;
  resetSignal?: number;
  onToken: (token: string | null) => void;
  className?: string;
  useLocalTestKey?: boolean;
}

export function TurnstileWidget({
  action = 'auth_otp',
  theme = 'light',
  language = 'ja',
  resetSignal = 0,
  onToken,
  className = '',
  useLocalTestKey = false,
}: TurnstileWidgetProps) {
  const siteKey = useSyncExternalStore(
    subscribeToSiteKey,
    useLocalTestKey ? getLocalAuthSiteKey : getConfiguredSiteKey,
    useLocalTestKey ? getServerAuthSiteKey : getConfiguredSiteKey,
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const prevResetSignalRef = useRef(resetSignal);
  const [loadFailed, setLoadFailed] = useState(false);
  const [expired, setExpired] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const triggerManualReset = () => {
    setLoadFailed(false);
    setExpired(false);
    onTokenRef.current(null);
    if (widgetIdRef.current && window.turnstile?.reset) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore
      }
    } else {
      setRetryCount((count) => count + 1);
    }
  };

  useEffect(() => {
    if (!siteKey) {
      onTokenRef.current(null);
      return;
    }
    let disposed = false;
    onTokenRef.current(null);

    void loadTurnstileScript()
      .then(() => {
        if (disposed || !containerRef.current || !window.turnstile) return;
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme,
          size: 'flexible',
          language,
          callback: (tok) => {
            if (disposed) return;
            setLoadFailed(false);
            setExpired(false);
            onTokenRef.current(tok);
          },
          'expired-callback': () => {
            if (disposed) return;
            setExpired(true);
            onTokenRef.current(null);
          },
          'error-callback': () => {
            if (disposed) return;
            onTokenRef.current(null);
            setLoadFailed(true);
          },
        });
      })
      .catch(() => {
        if (!disposed) {
          setLoadFailed(true);
          onTokenRef.current(null);
        }
      });

    return () => {
      disposed = true;
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
      }
      widgetIdRef.current = null;
    };
  }, [action, theme, language, retryCount, siteKey]);

  useEffect(() => {
    if (prevResetSignalRef.current === resetSignal) return;
    prevResetSignalRef.current = resetSignal;
    if (!siteKey) return;
    onTokenRef.current(null);
    setLoadFailed(false);
    setExpired(false);
    if (widgetIdRef.current && window.turnstile?.reset) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore
      }
    }
  }, [resetSignal, siteKey]);

  if (!siteKey) return null;

  return (
    <div className={`w-full flex flex-col items-center gap-1.5 ${className}`}>
      <div ref={containerRef} className="w-full flex justify-center min-h-[70px] shrink-0" />
      {(loadFailed || expired) && (
        <div className="flex items-center justify-center gap-2 text-[11px] text-[var(--kn-text-muted)]">
          <span>
            {expired
              ? '確認の有効期限が切れました'
              : 'セキュリティ確認を読み込めませんでした'}
          </span>
          <button
            type="button"
            onClick={triggerManualReset}
            className="font-bold text-[#029359] underline underline-offset-2 smooth-tap"
          >
            再読み込み
          </button>
        </div>
      )}
    </div>
  );
}
