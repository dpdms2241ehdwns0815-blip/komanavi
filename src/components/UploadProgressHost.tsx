'use client';

import { useEffect, useState } from 'react';
import { TickerText } from '@/components/ui/TickerText';
import {
  getUploadProgressSnapshot,
  subscribeUploadProgress,
  type UploadProgressSnapshot,
} from '@/lib/uploadProgress';

export function UploadProgressHost() {
  const [snap, setSnap] = useState<UploadProgressSnapshot>(() => getUploadProgressSnapshot());

  useEffect(() => {
    setSnap(getUploadProgressSnapshot());
    return subscribeUploadProgress(() => {
      setSnap(getUploadProgressSnapshot());
    });
  }, []);

  if (!snap.active) return null;

  const isDone = snap.phase === 'done';
  const isError = snap.phase === 'error';
  const ratio = Math.max(0.06, Math.min(1, snap.progress / 100));

  return (
    <div
      role="progressbar"
      aria-label={snap.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(snap.progress)}
      aria-live="polite"
      className="kn-upload-progress"
    >
      <div className="kn-upload-progress-row">
        <span className="kn-upload-progress-left">
          {isDone ? (
            <span aria-hidden="true" className="kn-upload-progress-dot kn-upload-progress-dot-done">
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
                <path d="M3.5 8.3l3 3 6-6.3" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          ) : isError ? (
            <span aria-hidden="true" className="kn-upload-progress-dot kn-upload-progress-dot-error">
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
                <path d="M8 4.2v4.6M8 11.8h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
            </span>
          ) : (
            <span aria-hidden="true" className="kn-upload-progress-spinner" />
          )}
          <TickerText text={snap.label} className="kn-upload-progress-label" speedPxPerSec={48} initialDelayMs={650} loop />
        </span>
        <span className="kn-upload-progress-pct font-num tabular-nums">
          {Math.round(snap.progress)}%
        </span>
      </div>
      <div className="kn-upload-progress-track">
        <div
          className={`kn-upload-progress-fill ${
            isDone
              ? 'kn-upload-progress-fill-done'
              : isError
                ? 'kn-upload-progress-fill-error'
                : ''
          }`}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>
    </div>
  );
}
