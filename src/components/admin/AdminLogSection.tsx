'use client';

import { forwardRef, useCallback, useImperativeHandle, useState } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

interface CrawlHealthRow {
  id: string;
  university_id: string;
  academic_year: string;
  status: string;
  crawled_count: number;
  synced_count: number;
  error_summary: string | null;
  created_at: string;
}

interface SecurityAuditRow {
  id: string;
  event_type: string;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
}

export interface AdminLogSectionHandle {
  loadLogs: () => Promise<void>;
}

const AdminLogSection = forwardRef<AdminLogSectionHandle>(function AdminLogSection(_, ref) {
  const [crawlLogs, setCrawlLogs] = useState<CrawlHealthRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditRow[]>([]);

  const loadLogs = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    const [crawlRes, auditRes] = await Promise.all([
      supabase
        .from('crawl_health_logs')
        .select('id, university_id, academic_year, status, crawled_count, synced_count, error_summary, created_at')
        .order('created_at', { ascending: false })
        .limit(25),
      supabase
        .from('security_audit_logs')
        .select('id, event_type, target_type, target_id, created_at')
        .order('created_at', { ascending: false })
        .limit(25),
    ]);
    setCrawlLogs((crawlRes.data as CrawlHealthRow[] | null) ?? []);
    setAuditLogs((auditRes.data as SecurityAuditRow[] | null) ?? []);
  }, []);

  useImperativeHandle(ref, () => ({ loadLogs }), [loadLogs]);

  return (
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
  );
});

export default AdminLogSection;
