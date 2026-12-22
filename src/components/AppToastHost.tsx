'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_TOAST_EVENT, type AppToast } from '@/lib/appToast';
import { TickerText } from '@/components/ui/TickerText';

function inferTone(message: string): NonNullable<AppToast['tone']> {
  if (/(失敗|できません|できなかった|エラー|禁止|不足|超過|見つかりません|不適切|性的|露骨|暴力|グロテスク|違反|ブロック|拒否|安全性チェック)/.test(message)) return 'error';
  if (/(しました|されました|完了|保存済|成功)/.test(message)) return 'success';
  return 'info';
}

export function AppToastHost() {
  const [toast, setToast] = useState<(AppToast & { id: number }) | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const activeToastIdRef = useRef(0);

  const scheduleDismiss = useCallback((toastId: number, durationMs: number) => {
    if (activeToastIdRef.current !== toastId) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      if (activeToastIdRef.current === toastId) setToast(null);
    }, durationMs);
  }, []);

  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<AppToast>).detail;
      if (!detail?.message?.trim()) return;
      const nextId = ++activeToastIdRef.current;
      setToast({ ...detail, id: nextId });
      const duration = Math.min(10_000, 3_200 + Math.max(0, detail.message.length - 20) * 75);
      scheduleDismiss(nextId, duration);
    };
    window.addEventListener(APP_TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(APP_TOAST_EVENT, onToast);
      window.clearTimeout(timerRef.current);
    };
  }, [scheduleDismiss]);

  const handleTickerDuration = useCallback(
    (recommendedMs: number) => {
      if (activeToastIdRef.current <= 0) return;
      scheduleDismiss(activeToastIdRef.current, recommendedMs);
    },
    [scheduleDismiss]
  );

  const tone = toast ? toast.tone ?? inferTone(toast.message) : undefined;
  return (
    <div role="status" aria-live="polite" aria-atomic="true">
      {toast && (
        <div key={toast.id} className="kn-feedback">
          <span aria-hidden="true" className={`kn-feedback-icon kn-feedback-icon-${tone}`}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path
                d={tone === 'success' ? 'M3.5 8.3l3 3 6-6.3' : tone === 'error' ? 'M8 4.2v4.6M8 11.8h.01' : 'M8 4.2h.01M8 7.2v4.6'}
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <TickerText
            text={toast.message}
            className="kn-feedback-message"
            speedPxPerSec={52}
            initialDelayMs={800}
            loop
            onDurationChange={handleTickerDuration}
          />
        </div>
      )}
    </div>
  );
}
