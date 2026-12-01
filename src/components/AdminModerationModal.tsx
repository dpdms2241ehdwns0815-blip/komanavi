'use client';

import React, { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { ModalPortal } from '@/components/ModalPortal';
import { useSwipeToClose } from '@/lib/useSwipeToClose';

interface TakedownReportRow {
  id: string;
  university_id: string | null;
  category: string;
  target: string;
  detail: string;
  contact_email: string | null;
  status: 'pending' | 'resolved' | 'rejected';
  created_at: string;
}

interface IdVerificationRow {
  id: string;
  user_id: string;
  university_name: string | null;
  ai_status: 'ai_passed' | 'manual_review' | 'rejected' | 'verified';
  ai_reason: string | null;
  detected_university: string | null;
  age_verified: boolean;
  created_at: string;
}

interface AdminModerationModalProps {
  onClose: () => void;
}

export function AdminModerationModal({ onClose }: AdminModerationModalProps) {
  const swipe = useSwipeToClose({ onClose });
  const [section, setSection] = useState<'reports' | 'id_verify'>('reports');
  const [filter, setFilter] = useState<'pending' | 'resolved' | 'rejected'>('pending');
  const [rows, setRows] = useState<TakedownReportRow[]>([]);
  const [idRows, setIdRows] = useState<IdVerificationRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadReports = async (statusFilter: 'pending' | 'resolved' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data } = await supabase
        .from('content_takedown_reports')
        .select('id, university_id, category, target, detail, contact_email, status, created_at')
        .eq('status', statusFilter)
        .order('created_at', { ascending: false })
        .limit(50);
      setRows((data as TakedownReportRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  };

  const loadIdVerifications = async () => {
    if (!isSupabaseConfigured || !supabase) {
      setIdRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data } = await supabase
        .from('koma_id_verifications')
        .select('id, user_id, university_name, ai_status, ai_reason, detected_university, age_verified, created_at')
        .in('ai_status', ['ai_passed', 'manual_review'])
        .order('created_at', { ascending: false })
        .limit(50);
      setIdRows((data as IdVerificationRow[] | null) ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (section === 'reports') {
      void loadReports(filter);
    } else {
      void loadIdVerifications();
    }
  }, [section, filter]);

  const handleUpdateStatus = async (id: string, nextStatus: 'resolved' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) return;
    await supabase
      .from('content_takedown_reports')
      .update({ status: nextStatus, resolved_at: new Date().toISOString() })
      .eq('id', id);
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const handleReviewId = async (row: IdVerificationRow, decision: 'verified' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) return;
    const { data } = await supabase.rpc('admin_finalize_koma_id_v10', {
      p_verification_id: row.id,
      p_decision: decision,
    });
    const sp = (data as { storage_path?: string | null } | null)?.storage_path;
    if (sp) {
      await supabase.storage.from('koma-id-verify').remove([sp]).catch(() => {});
    }
    setIdRows((prev) => prev.filter((r) => r.id !== row.id));
  };

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 backdrop-blur-[1px] anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.sheetHandlers}
          className="relative w-full max-w-[430px] h-[84dvh] sm:h-[700px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 flex flex-col anim-up will-change-transform"
        >
          <div {...swipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 shrink-0 cursor-grab" />
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4E4E7] shrink-0">
            <div>
              <h3 className="text-[15px] font-bold text-[#111111]">運営モデレーション</h3>
              <p className="text-[10.5px] text-[#71717A]">申告処理・本人確認（AI一次通過）承認キュー</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
            >
              ✕
            </button>
          </div>

          <div className="flex gap-1.5 pt-3 shrink-0">
            <button
              type="button"
              onClick={() => setSection('reports')}
              className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                section === 'reports' ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
              }`}
            >
              申告キュー
            </button>
            <button
              type="button"
              onClick={() => setSection('id_verify')}
              className={`px-3 py-1 rounded-full text-[11px] font-bold border ${
                section === 'id_verify' ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
              }`}
            >
              本人確認審査
            </button>
          </div>

          {section === 'reports' && (
            <div className="flex gap-1.5 py-2.5 shrink-0">
              {([
                { id: 'pending', label: '未対応' },
                { id: 'resolved', label: '削除・対応済' },
                { id: 'rejected', label: '却下済' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={`px-3 py-1 rounded-full text-[10.5px] font-bold border ${
                    filter === t.id
                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                      : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto no-scrollbar space-y-2.5 pt-2">
            {loading ? (
              <div className="py-12 text-center text-[12px] text-[#71717A]">読み込み中...</div>
            ) : section === 'id_verify' ? (
              idRows.length === 0 ? (
                <div className="py-12 text-center text-[12px] text-[#71717A]">承認待ちの本人確認はありません</div>
              ) : (
                idRows.map((row) => (
                  <div key={row.id} className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold">
                        {row.ai_status === 'ai_passed' ? 'AI一次通過' : '目視確認待ち'}
                      </span>
                      <span className="font-num text-[10px] text-[#71717A]">
                        {new Date(row.created_at).toLocaleString('ja-JP')}
                      </span>
                    </div>
                    <div className="text-[12px] font-bold text-[#111111]">
                      判定大学: {row.detected_university || row.university_name || '不明'} · {row.age_verified ? '18歳以上確認済' : '年齢要確認'}
                    </div>
                    {row.ai_reason && <p className="text-[11px] text-[#71717A]">{row.ai_reason}</p>}
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleReviewId(row, 'verified')}
                        className="flex-1 py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                      >
                        承認して認証付与
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReviewId(row, 'rejected')}
                        className="flex-1 py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#EF4444] text-[11px] font-bold smooth-tap"
                      >
                        否認
                      </button>
                    </div>
                  </div>
                ))
              )
            ) : rows.length === 0 ? (
              <div className="py-12 text-center text-[12px] text-[#71717A]">該当する申告はありません</div>
            ) : (
              rows.map((row) => (
                <div key={row.id} className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold">
                      {row.category}
                    </span>
                    <span className="font-num text-[10px] text-[#71717A]">
                      {new Date(row.created_at).toLocaleString('ja-JP')}
                    </span>
                  </div>
                  <div className="text-[12px] font-bold text-[#111111]">{row.target}</div>
                  <p className="text-[11px] text-[#71717A] whitespace-pre-line">{row.detail}</p>
                  {filter === 'pending' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(row.id, 'resolved')}
                        className="flex-1 py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                      >
                        削除・対応完了
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(row.id, 'rejected')}
                        className="flex-1 py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A] text-[11px] font-bold smooth-tap"
                      >
                        問題なし（却下）
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
