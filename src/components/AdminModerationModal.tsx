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

interface AdminModerationModalProps {
  onClose: () => void;
}

export function AdminModerationModal({ onClose }: AdminModerationModalProps) {
  const swipe = useSwipeToClose({ onClose });
  const [filter, setFilter] = useState<'pending' | 'resolved' | 'rejected'>('pending');
  const [rows, setRows] = useState<TakedownReportRow[]>([]);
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

  useEffect(() => {
    void loadReports(filter);
  }, [filter]);

  const handleUpdateStatus = async (id: string, nextStatus: 'resolved' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) return;
    await supabase
      .from('content_takedown_reports')
      .update({ status: nextStatus, resolved_at: new Date().toISOString() })
      .eq('id', id);
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 backdrop-blur-[1px] anim-fade" />
        <div ref={swipe.sheetRef} {...swipe.sheetHandlers} className="relative w-full max-w-[430px] h-[86dvh] sm:h-[760px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up will-change-transform">
          <div className="shrink-0 px-4 pt-3 pb-3 border-b border-[#E4E4E7] bg-[#FFFFFF]">
            <div {...swipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-2.5 cursor-grab" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[#111111] whitespace-nowrap shrink-0">モデレーション管理</h3>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] whitespace-nowrap shrink-0"
              >
                ✕
              </button>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-1 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7]">
              {(
                [
                  ['pending', '未対応'],
                  ['resolved', '対処済'],
                  ['rejected', '却下'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition ${
                    filter === k ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-2.5">
            {loading ? (
              <div className="py-12 text-center text-[12px] text-[#71717A]">読込中...</div>
            ) : rows.length === 0 ? (
              <div className="py-12 text-center text-[12px] text-[#71717A]">該当する申告はありません</div>
            ) : (
              rows.map((r) => (
                <div key={r.id} className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] whitespace-nowrap shrink-0">
                      {r.category}
                    </span>
                    <span className="font-num text-[10px] text-[#71717A] whitespace-nowrap shrink-0">
                      {r.created_at.slice(0, 10)}
                    </span>
                  </div>
                  <div className="text-[12px] font-bold text-[#111111]">{r.target}</div>
                  <p className="text-[11.5px] text-[#71717A] leading-relaxed">{r.detail}</p>
                  {filter === 'pending' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(r.id, 'resolved')}
                        className="flex-1 py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold whitespace-nowrap shrink-0"
                      >
                        対処済にする
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(r.id, 'rejected')}
                        className="px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A] text-[11px] font-semibold whitespace-nowrap shrink-0"
                      >
                        却下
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
