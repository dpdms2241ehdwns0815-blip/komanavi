'use client';

import type { ReactNode } from 'react';

export interface CircuitBreakerRow {
  university_id: string;
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  consecutive_failures: number;
  opened_until: string | null;
  last_error: string | null;
}

interface AdminSystemSectionProps {
  circuitBreakers: CircuitBreakerRow[];
  handleResetCircuitBreaker: (uniId: string) => Promise<void>;
  children: ReactNode;
}

export default function AdminSystemSection({
  circuitBreakers,
  handleResetCircuitBreaker,
  children,
}: AdminSystemSectionProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="kn-section-card p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold">大学クローラ・サーキットブレーカー</h3>
        {circuitBreakers.length === 0 ? (
          <p className="kn-caption text-xs">記録されたブレーカー状態はありません。</p>
        ) : (
          <div className="space-y-2">
            {circuitBreakers.map((cb) => (
              <div key={cb.university_id} className="kn-card-subtle p-3 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-bold">
                    {cb.university_id} · <span className="font-mono">{cb.state}</span>
                  </div>
                  <div className="kn-caption text-[11px] truncate">
                    連続失敗: {cb.consecutive_failures} {cb.last_error ? `| ${cb.last_error}` : ''}
                  </div>
                </div>
                {cb.state !== 'CLOSED' && (
                  <button
                    type="button"
                    onClick={() => void handleResetCircuitBreaker(cb.university_id)}
                    className="px-2.5 py-1 rounded-lg bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold shrink-0"
                  >
                    解除
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {children}
    </div>
  );
}
