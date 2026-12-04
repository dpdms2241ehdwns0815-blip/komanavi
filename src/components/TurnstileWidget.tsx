'use client';

/**
 * Phase A3: Cloudflare Turnstile Bot Protection Widget
 *
 * - Renders only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is configured (zero friction in local dev)
 * - Loads Turnstile script lazily once (`render=explicit`) and emits fresh verification tokens
 */

import React, { useEffect, useRef, useState } from 'react';

interface TurnstileGlobal {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => string;
  remove?: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileGlobal;
  }
}

const SITE_KEY = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim();

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('TURNSTILE_LOAD_FAILED')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('TURNSTILE_LOAD_FAILED'));
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function isTurnstileConfigured(): boolean {
  return Boolean(SITE_KEY);
}

interface TurnstileWidgetProps {
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  onToken: (token: string | null) => void;
  className?: string;
}

export function TurnstileWidget({
  action = 'auth_otp',
  theme = 'light',
  onToken,
  className = '',
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!SITE_KEY) {
      onToken(null);
      return;
    }
    let disposed = false;

    void loadTurnstileScript()
      .then(() => {
        if (disposed || !containerRef.current || !window.turnstile) return;
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: SITE_KEY,
          action,
          theme,
          size: 'flexible',
          callback: (tok) => onToken(tok),
          'expired-callback': () => onToken(null),
          'error-callback': () => {
            onToken(null);
            setLoadFailed(true);
          },
        });
      })
      .catch(() => {
        if (!disposed) {
          setLoadFailed(true);
          onToken(null);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, theme]);

  if (!SITE_KEY) return null;

  return (
    <div className={`w-full flex flex-col items-center gap-1 ${className}`}>
      <div ref={containerRef} className="w-full flex justify-center min-h-[65px]" />
      {loadFailed && (
        <span className="text-[10px] text-[#71717A]">
          ボット対策認証の読み込みに失敗しました。通信環境をご確認ください。
        </span>
      )}
    </div>
  );
}
