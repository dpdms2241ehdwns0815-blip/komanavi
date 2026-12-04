'use client';

import React, { useEffect, useState } from 'react';
import {
  APP_COMMERCIAL_CONFIG,
  isAdsEnabled,
  isCommercialMode,
  isIapEnabled,
  isReviewBoostEnabled,
} from '@/config/appMode';
import { LEGAL_DOCUMENTS } from '@/data/legalDocuments';
import { getAdminIdSignedUrl } from '@/lib/komanaviService';
import {
  loadKomaVerificationRecord,
  saveKomaVerificationRecord,
} from '@/lib/komaVerification';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { ModalPortal } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';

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
  storage_path?: string | null;
  isLocalDemo?: boolean;
  created_at: string;
}

interface AdminModerationModalProps {
  currentUserId?: string | null;
  currentEmail?: string;
  currentUni?: string;
  onIdVerificationReviewed?: (decision: 'verified' | 'rejected') => void;
  onClose: () => void;
}

export function AdminModerationModal({
  currentUserId,
  currentEmail,
  currentUni,
  onIdVerificationReviewed,
  onClose,
}: AdminModerationModalProps) {
  const swipe = useSwipeToClose({ onClose });
  const tabDrag = useHorizontalDragScroll();
  useOverlayLock(true, onClose);
  const [section, setSection] = useState<'reports' | 'id_verify' | 'commercial'>('id_verify');
  const [filter, setFilter] = useState<'pending' | 'resolved' | 'rejected'>('pending');
  const [rows, setRows] = useState<TakedownReportRow[]>([]);
  const [idRows, setIdRows] = useState<IdVerificationRow[]>([]);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string | null>>({});
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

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
    const scopeKey = currentUserId || currentEmail || 'local-student';
    const localRec = loadKomaVerificationRecord(scopeKey);
    const localFallbackList: IdVerificationRow[] =
      localRec.adminStatus === 'pending_admin' ||
      localRec.aiStatus === 'ai_passed' ||
      localRec.aiStatus === 'manual_review'
        ? [
            {
              id: `local_${scopeKey}`,
              user_id: scopeKey,
              university_name: currentUni ?? null,
              ai_status: localRec.aiStatus === 'ai_passed' ? 'ai_passed' : 'manual_review',
              ai_reason:
                localRec.reason || '端末内の本人確認申請（AI一次審査通過 · 事務局承認待ちテスト）',
              detected_university: localRec.detectedUniversity || currentUni || null,
              age_verified: true,
              isLocalDemo: true,
              created_at: localRec.submittedAt || new Date().toISOString(),
            },
          ]
        : [];

    if (!isSupabaseConfigured || !supabase) {
      setIdRows(localFallbackList);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('koma_id_verifications')
        .select(
          'id, user_id, university_name, ai_status, ai_reason, detected_university, age_verified, storage_path, created_at'
        )
        .in('ai_status', ['ai_passed', 'manual_review'])
        .order('created_at', { ascending: false })
        .limit(50);
      if (error || !data || data.length === 0) {
        setIdRows(localFallbackList);
      } else {
        setIdRows(data as IdVerificationRow[]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setFeedback(null);
    if (section === 'reports') {
      void loadReports(filter);
    } else if (section === 'id_verify') {
      void loadIdVerifications();
    } else {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, filter]);

  const handleLoadIdImage = async (row: IdVerificationRow) => {
    if (!row.storage_path) {
      setPreviewUrls((prev) => ({ ...prev, [row.id]: null }));
      return;
    }
    setLoadingPreviewId(row.id);
    const url = await getAdminIdSignedUrl(row.storage_path);
    setLoadingPreviewId(null);
    setPreviewUrls((prev) => ({ ...prev, [row.id]: url }));
  };

  const handleUpdateStatus = async (id: string, nextStatus: 'resolved' | 'rejected') => {
    if (!isSupabaseConfigured || !supabase) return;
    await supabase
      .from('content_takedown_reports')
      .update({ status: nextStatus, resolved_at: new Date().toISOString() })
      .eq('id', id);
    setRows((prev) => prev.filter((r) => r.id !== id));
    setFeedback(nextStatus === 'resolved' ? '申告を対応済みにしました' : '申告を却下しました');
  };

  const handleReviewId = async (row: IdVerificationRow, decision: 'verified' | 'rejected') => {
    if (!row.isLocalDemo && isSupabaseConfigured && supabase) {
      await supabase.rpc('admin_finalize_koma_id_v10', {
        p_verification_id: row.id,
        p_decision: decision,
      });
    }
    const targetScope = row.user_id || currentUserId || currentEmail || 'local-student';
    const existing = loadKomaVerificationRecord(targetScope);
    saveKomaVerificationRecord(targetScope, {
      ...existing,
      aiStatus: decision === 'verified' ? 'ai_passed' : 'rejected',
      adminStatus: decision === 'verified' ? 'approved' : 'rejected',
      reason:
        decision === 'verified'
          ? '運営事務局による最終承認が完了しました（コマ友メッセージ利用可）'
          : '運営審査により差し戻しとなりました。鮮明な身分証で再提出してください。',
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('komanavi-verify-updated', {
          detail: { userId: targetScope, decision },
        })
      );
    }
    onIdVerificationReviewed?.(decision);
    setIdRows((prev) => prev.filter((r) => r.id !== row.id));
    setFeedback(
      decision === 'verified'
        ? '本人確認を承認し、コマ友メッセージを解放しました'
        : '本人確認を差し戻し（否認）にしました'
    );
  };

  const commercialReady = isCommercialMode();
  const hasIosAdmob = Boolean(process.env.NEXT_PUBLIC_ADMOB_IOS_BANNER_ID);
  const hasAndAdmob = Boolean(process.env.NEXT_PUBLIC_ADMOB_ANDROID_BANNER_ID);
  const hasIosRc = Boolean(process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY);
  const hasAndRc = Boolean(process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY);
  const legalTabsReady = Object.keys(LEGAL_DOCUMENTS).length >= 5;

  const preflightItems = [
    {
      label: 'リリースモード設定',
      detail: `commercialEnabled = ${String(APP_COMMERCIAL_CONFIG.commercialEnabled)}`,
      status: commercialReady ? '商用ON' : 'MVP待機中',
      ok: commercialReady,
    },
    {
      label: '広告・ATT・課金・特典スイッチ連動',
      detail: `Ads=${String(isAdsEnabled())} / IAP=${String(isIapEnabled())} / Boost=${String(isReviewBoostEnabled())}`,
      status: commercialReady ? '稼働準備済' : 'MVP非表示',
      ok: true,
    },
    {
      label: 'AdMob 本番広告ユニットID (.env)',
      detail: `iOS: ${hasIosAdmob ? '設定済' : 'テストID使用'} / Android: ${hasAndAdmob ? '設定済' : 'テストID使用'}`,
      status: hasIosAdmob && hasAndAdmob ? '設定済' : 'テストID',
      ok: hasIosAdmob && hasAndAdmob,
    },
    {
      label: 'RevenueCat IAP APIキー (.env)',
      detail: `iOS: ${hasIosRc ? '設定済' : '未設定'} / Android: ${hasAndRc ? '設定済' : '未設定'}`,
      status: hasIosRc && hasAndRc ? '設定済' : 'ストア申請前設定',
      ok: hasIosRc && hasAndRc,
    },
    {
      label: '利用規約・プライバシー・権利申告法務ページ',
      detail: `${Object.keys(LEGAL_DOCUMENTS).length}ドキュメント収録済`,
      status: legalTabsReady ? '準備完了' : '要確認',
      ok: legalTabsReady,
    },
    {
      label: 'Supabase リアルタイム・本人確認ストレージ接続',
      detail: isSupabaseConfigured ? '本番プロジェクト接続済' : 'ローカルMVPモード',
      status: isSupabaseConfigured ? '接続中' : 'ローカル動作',
      ok: isSupabaseConfigured,
    },
  ];

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.sheetHandlers}
          role="dialog"
          aria-modal="true"
          aria-label="運営モデレーション"
          className="relative w-full max-w-[430px] h-[86dvh] sm:h-[710px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 flex flex-col anim-up"
        >
          <div {...swipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 shrink-0 cursor-grab" />
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4E4E7] shrink-0">
            <div>
              <h3 className="text-[15px] font-bold text-[#111111]">運営管理・承認コンソール</h3>
              <p className="text-[10.5px] text-[#71717A]">本人確認（30日保管）承認・申告キュー・商用化チェック</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
            >
              ✕
            </button>
          </div>

          <div {...tabDrag.handlers} className="flex gap-1.5 pt-3 shrink-0 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none">
            {[
              { id: 'id_verify' as const, label: `本人確認審査 (${idRows.length})` },
              { id: 'reports' as const, label: '申告キュー' },
              { id: 'commercial' as const, label: '商用化チェック' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold border shrink-0 smooth-tap ${
                  section === tab.id
                    ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                    : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {feedback && (
            <div className="mt-2.5 px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] text-[11px] font-bold shrink-0">
              {feedback}
            </div>
          )}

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

          <div ref={swipe.scrollRef} className="flex-1 overflow-y-auto no-scrollbar space-y-2.5 pt-2.5">
            {loading ? (
              <div className="py-12 text-center text-[12px] text-[#71717A]">読み込み中...</div>
            ) : section === 'commercial' ? (
              <div className="space-y-2.5">
                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[#111111]">現在の動作モード</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        commercialReady ? 'bg-[#FFFFFF] border border-[#111111] text-[#111111]' : 'bg-[#111111] text-[#FFFFFF]'
                      }`}
                    >
                      {commercialReady ? '商用リリースモード ON' : 'MVP先行公開モード（広告・課金非表示）'}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-[#71717A] leading-relaxed">
                    <code className="font-num">src/config/appMode.ts</code> の <code className="font-num">commercialEnabled: true</code> または
                    環境変数 <code className="font-num">NEXT_PUBLIC_COMMERCIAL_MODE=true</code> によりAdMob・課金パック・レビュー特典が一括有効化されます。
                  </p>
                </div>

                {preflightItems.map((item) => (
                  <div key={item.label} className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold text-[#111111]">{item.label}</div>
                      <div className="text-[10px] text-[#71717A] truncate mt-0.5">{item.detail}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold shrink-0 border ${
                        item.ok
                          ? 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
                          : 'bg-[#F4F4F5] border-[#D4D4D8] text-[#52525B]'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : section === 'id_verify' ? (
              idRows.length === 0 ? (
                <div className="py-12 px-4 text-center rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                  <div className="text-[12.5px] font-bold text-[#111111]">承認待ちの本人確認はありません</div>
                  <p className="text-[10.5px] text-[#71717A]">
                    コマ友の初期登録ステップ⑩で身分証を提出すると、ここに承認キューとして表示されます。
                  </p>
                </div>
              ) : (
                idRows.map((row) => (
                  <div key={row.id} className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold">
                          {row.ai_status === 'ai_passed' ? 'AI一次通過' : '目視確認待ち'}
                        </span>
                        {row.isLocalDemo && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FEF9C3] border border-[#FDE047] text-[#854D0E] text-[9px] font-bold">
                            端末検証データ
                          </span>
                        )}
                      </div>
                      <span className="font-num text-[10px] text-[#71717A]">
                        {new Date(row.created_at).toLocaleString('ja-JP')}
                      </span>
                    </div>
                    <div className="text-[12px] font-bold text-[#111111]">
                      判定大学: {row.detected_university || row.university_name || '不明'} ·{' '}
                      {row.age_verified ? '18歳以上確認済' : '年齢要確認'}
                    </div>
                    {row.ai_reason && <p className="text-[11px] text-[#71717A] leading-relaxed">{row.ai_reason}</p>}

                    {row.storage_path && (
                      <div className="space-y-1.5">
                        {previewUrls[row.id] ? (
                          <img
                            src={previewUrls[row.id]!}
                            alt="提出証明書プレビュー"
                            className="w-full max-h-[160px] object-contain rounded-xl bg-[#FFFFFF] border border-[#E4E4E7]"
                          />
                        ) : (
                          <button
                            type="button"
                            disabled={loadingPreviewId === row.id}
                            onClick={() => void handleLoadIdImage(row)}
                            className="px-3 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111] hover:border-[#111111] inline-flex items-center gap-1 smooth-tap"
                          >
                            <AppIcon name="lock" className="w-3 h-3" />
                            <span>{loadingPreviewId === row.id ? '署名付きURLを取得中...' : '提出画像を表示（マスター管理者のみ）'}</span>
                          </button>
                        )}
                      </div>
                    )}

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
                        否認（差し戻し）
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
