'use client';

import { useEffect, useState } from 'react';
import { APP_TOAST_EVENT, type AppToast } from '@/lib/appToast';

function inferTone(message: string): NonNullable<AppToast['tone']> {
  if (/(失敗|できません|できなかった|エラー|禁止|不足|超過|見つかりません)/.test(message)) return 'error';
  if (/(しました|されました|完了|保存済|成功)/.test(message)) return 'success';
  return 'info';
}

export function AppToastHost() {
  const [toast, setToast] = useState<(AppToast & { id: number }) | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    let id = 0;
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<AppToast>).detail;
      if (!detail?.message?.trim()) return;
      window.clearTimeout(timer);
      setToast({ ...detail, id: ++id });
      const duration = Math.min(9000, 3100 + Math.max(0, detail.message.length - 24) * 70);
      timer = window.setTimeout(() => setToast(null), duration);
    };
    window.addEventListener(APP_TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(APP_TOAST_EVENT, onToast);
      window.clearTimeout(timer);
    };
  }, []);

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
          <span className="kn-feedback-message">{toast.message}</span>
        </div>
      )}
    </div>
  );
}
