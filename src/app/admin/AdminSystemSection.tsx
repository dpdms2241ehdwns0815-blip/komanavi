'use client';

export interface CrawlHealthRow {
  id: string;
  university_id: string;
  academic_year: string;
  status: string;
  crawled_count: number;
  synced_count: number;
  error_summary: string | null;
  created_at: string;
}

export interface CircuitBreakerRow {
  university_id: string;
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  consecutive_failures: number;
  opened_until: string | null;
  last_error: string | null;
}

export interface SecurityAuditRow {
  id: string;
  event_type: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
}

interface AdminSystemSectionProps {
  circuitBreakers: CircuitBreakerRow[];
  crawlLogs: CrawlHealthRow[];
  auditLogs: SecurityAuditRow[];
  handleResetCircuitBreaker: (uniId: string) => Promise<void>;
}

export default function AdminSystemSection({
  circuitBreakers,
  crawlLogs,
  auditLogs,
  handleResetCircuitBreaker,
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

      <div className="kn-section-card p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-bold">クロール・監査ログ</h3>
        {crawlLogs.length === 0 && auditLogs.length === 0 ? (
          <p className="kn-caption text-xs">記録されたログはまだありません。</p>
        ) : (
          <div className="space-y-2">
            {crawlLogs.slice(0, 10).map((log) => (
              <div key={log.id} className="kn-card-subtle p-2.5 text-[11px] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold">{log.university_id} ({log.academic_year}) · {log.status}</div>
                  <div className="kn-caption truncate">
                    取得 {log.crawled_count} / 同期 {log.synced_count}
                  </div>
                </div>
                <span className="kn-caption font-num text-[10px] shrink-0">
                  {log.created_at.slice(5, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
            {auditLogs.slice(0, 10).map((audit) => (
              <div key={audit.id} className="kn-card-subtle p-2.5 text-[10.5px] flex items-center justify-between gap-2">
                <span className="font-mono font-semibold truncate">[AUDIT] {audit.event_type}</span>
                <span className="kn-caption font-num shrink-0">{audit.created_at.slice(5, 16).replace('T', ' ')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
