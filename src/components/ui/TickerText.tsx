'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';

interface TickerTextProps {
  text: string;
  className?: string;
  /** Speed in pixels per second while scrolling right-to-left. */
  speedPxPerSec?: number;
  /** Initial pause before starting to scroll (ms). */
  initialDelayMs?: number;
  /** Seamless news-ticker loop instead of single pass with end hold. */
  loop?: boolean;
  /** Called once measured so hosts (e.g. toast timer) can stay visible long enough to read. */
  onDurationChange?: (recommendedVisibleMs: number) => void;
}

const TICKER_GAP_PX = 40;

export function TickerText({
  text,
  className = '',
  speedPxPerSec = 52,
  initialDelayMs = 850,
  loop = true,
  onDurationChange,
}: TickerTextProps) {
  const singleLineText = text.replace(/\s*\r?\n\s*/g, ' ').trim();
  const viewportRef = useRef<HTMLSpanElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const onDurationChangeRef = useRef(onDurationChange);
  onDurationChangeRef.current = onDurationChange;
  const lastReportedDurationRef = useRef<string>('');
  const [metrics, setMetrics] = useState<{
    overflow: boolean;
    distancePx: number;
    durationSec: number;
  }>({ overflow: false, distancePx: 0, durationSec: 0 });

  useEffect(() => {
    lastReportedDurationRef.current = '';
    const measure = () => {
      const viewport = viewportRef.current;
      const sample = measureRef.current;
      if (!viewport || !sample) return;
      const availableW = viewport.getBoundingClientRect().width || viewport.clientWidth;
      const textW = sample.getBoundingClientRect().width || sample.scrollWidth;
      const overflowPx = textW - availableW;
      if (availableW > 0 && overflowPx > 2) {
        const distancePx = loop ? textW + TICKER_GAP_PX : overflowPx;
        const durationSec = Math.max(2.6, distancePx / Math.max(24, speedPxPerSec));
        setMetrics((prev) =>
          prev.overflow &&
          Math.abs(prev.distancePx - distancePx) < 0.5 &&
          Math.abs(prev.durationSec - durationSec) < 0.02
            ? prev
            : { overflow: true, distancePx, durationSec }
        );
        const recommendedMs = Math.min(
          16_000,
          Math.max(4_200, Math.round(initialDelayMs + durationSec * 1000 + 1_100))
        );
        const reportKey = `${singleLineText}:${recommendedMs}`;
        if (lastReportedDurationRef.current !== reportKey) {
          lastReportedDurationRef.current = reportKey;
          onDurationChangeRef.current?.(recommendedMs);
        }
      } else {
        setMetrics((prev) =>
          prev.overflow ? { overflow: false, distancePx: 0, durationSec: 0 } : prev
        );
      }
    };

    measure();
    const raf = window.requestAnimationFrame(measure);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined' && viewportRef.current) {
      ro = new ResizeObserver(measure);
      ro.observe(viewportRef.current);
    }
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [initialDelayMs, loop, singleLineText, speedPxPerSec]);

  const trackStyle = metrics.overflow
    ? ({
        '--kn-ticker-distance': `-${metrics.distancePx.toFixed(2)}px`,
        '--kn-ticker-duration': `${metrics.durationSec.toFixed(2)}s`,
        '--kn-ticker-delay': `${initialDelayMs}ms`,
        '--kn-ticker-gap': `${TICKER_GAP_PX}px`,
      } as CSSProperties)
    : undefined;

  return (
    <span
      ref={viewportRef}
      data-marquee={metrics.overflow ? 'true' : 'false'}
      className={`kn-ticker ${metrics.overflow ? 'kn-ticker-overflowing' : ''} ${className}`}
    >
      <span
        className={`kn-ticker-track ${
          metrics.overflow
            ? loop
              ? 'kn-ticker-track-loop'
              : 'kn-ticker-track-once'
            : ''
        }`}
        style={trackStyle}
      >
        <span ref={measureRef} className="kn-ticker-copy">
          {singleLineText}
        </span>
        {metrics.overflow && loop && (
          <span aria-hidden="true" className="kn-ticker-copy kn-ticker-copy-dup">
            {singleLineText}
          </span>
        )}
      </span>
    </span>
  );
}
