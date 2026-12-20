'use client';

import React, { useEffect, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { LEGAL_DOCUMENTS, type LegalDocTab } from '@/data/legalDocuments';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';

interface LegalCenterModalProps {
  initialTab?: LegalDocTab;
  initialReportTarget?: string | null;
  onClose: () => void;
  onSubmitTakedown?: (payload: {
    category: string;
    target: string;
    detail: string;
    contactEmail: string;
  }) => Promise<string | void> | void;
}

const TABS: { id: LegalDocTab; label: string }[] = [
  { id: 'terms', label: '利用規約' },
  { id: 'privacy', label: 'プライバシー' },
  { id: 'tokushoho', label: '特商法・返金' },
  { id: 'copyright', label: '著作権・商標' },
  { id: 'safety', label: '安全ガイド' },
  { id: 'official', label: '大学公式窓口' },
  { id: 'oss', label: 'OSSライセンス' },
];

function renderLegalBody(body: string): React.ReactNode[] {
  return body.split(/(https:\/\/[^\s、。，）)]+)/g).map((part, index) =>
    part.startsWith('https://') ? (
      <a
        key={`${index}-${part}`}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-[var(--kn-link)] underline underline-offset-2"
      >
        {part}
      </a>
    ) : part
  );
}

export function LegalCenterModal({
  initialTab = 'terms',
  initialReportTarget = null,
  onClose,
  onSubmitTakedown,
}: LegalCenterModalProps) {
  const [tab, setTab] = useState<LegalDocTab>(initialTab);
  const [showTakedownForm, setShowTakedownForm] = useState(Boolean(initialReportTarget));
  const [category, setCategory] = useState('著作権・試験問題/教材の削除依頼');
  const [target, setTarget] = useState(initialReportTarget ?? '');
  const [detail, setDetail] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const swipe = useExpandableSheet({ onClose });
  const tabDrag = useHorizontalDragScroll();

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialReportTarget) {
      setTarget(initialReportTarget);
      setShowTakedownForm(true);
    }
  }, [initialReportTarget]);

  const doc = LEGAL_DOCUMENTS[tab];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target.trim() || !detail.trim()) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
    const receipt = await onSubmitTakedown?.({
      category,
      target: target.trim(),
      detail: detail.trim(),
      contactEmail: contactEmail.trim(),
    });
    if (!receipt) throw new Error('受付番号を取得できませんでした。support@komanavi.app までご連絡ください。');
    setSubmittedRef(receipt);
    setDetail('');
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '送信に失敗しました。support@komanavi.app までご連絡ください。');
    } finally { setSubmitting(false); }
  };

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-50')}>
        <div onClick={swipe.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[80dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2.5 pb-2 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="kn-title truncate">法務・著作権・安全センター</h3>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={swipe.animateClose}
                className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Horizontal Tab Pills kept outside headerDragZoneRef so touch-action: none never blocks touch swiping */}
          <div className="px-4 pb-2.5 pt-1 bg-[var(--kn-bg)] shrink-0">
            <div
              {...tabDrag.handlers}
              className="-mx-4 px-4 flex items-center gap-1.5 overflow-x-auto no-scrollbar select-none cursor-grab active:cursor-grabbing"
            >
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={(e) => {
                    setTab(t.id);
                    setShowTakedownForm(false);
                    e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                  }}
                  className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold shrink-0 whitespace-nowrap transition-colors kn-press ${
                    !showTakedownForm && tab === t.id
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={(e) => {
                  setShowTakedownForm(true);
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                }}
                className={`min-h-[36px] px-3 py-1.5 kn-control text-[12px] font-semibold shrink-0 whitespace-nowrap transition-colors kn-press ${
                  showTakedownForm
                    ? 'bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)]'
                    : 'bg-[var(--kn-badge-pink-bg)] text-[var(--kn-status-danger)] hover:opacity-90'
                }`}
              >
                権利侵害・訂正申告
              </button>
            </div>
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 min-w-0 overflow-x-hidden overflow-y-auto no-scrollbar px-4 pt-1 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-2.5 bg-[var(--kn-bg)]">
            {!showTakedownForm ? (
              <>
                <div className="kn-section-card p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-bold text-[var(--kn-text-primary)] min-w-0 break-words">{doc.title}</span>
                    <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)] shrink-0">{doc.updatedAt}</span>
                  </div>
                  <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed break-words">{doc.summary}</p>
                </div>

                {doc.sections.map((sec) => (
                  <div key={sec.heading} className="kn-section-card p-4 space-y-1.5">
                    <h4 className="text-[13px] font-bold text-[var(--kn-text-primary)] break-words">{sec.heading}</h4>
                    <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed break-words">{renderLegalBody(sec.body)}</p>
                  </div>
                ))}

                <div className="kn-section-card p-4 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] break-words">著作権削除・誤情報訂正・ロゴ修正のご請求</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTakedownForm(true)}
                    className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[12px] font-bold shrink-0 whitespace-nowrap inline-flex items-center gap-1 transition-opacity hover:opacity-90 kn-press"
                  >
                    <span>申告フォーム</span>
                    <AppIcon name="chevronRight" className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="kn-section-card p-4">
                  <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                    送信防止措置・著作権侵害申告・情報訂正フォーム
                  </div>
                  <p className="text-[12px] text-[var(--kn-text-secondary)] mt-1 leading-relaxed">
                    著作権法およびプロバイダ責任制限法に基づき、対象ページ・該当箇所を確認次第、迅速に非表示・訂正対応を実施します。
                  </p>
                </div>

                {submittedRef && (
                  <div className="rounded-[var(--kn-radius-card)] p-4 bg-[var(--kn-badge-green-bg)] text-[12px] text-[var(--kn-text-primary)] space-y-1">
                    <div className="font-bold font-num tabular-nums text-[var(--kn-badge-green-ink)]">受付完了 · {submittedRef}</div>
                    <div className="text-[var(--kn-text-secondary)]">
                      申告内容を記録しました。運営・法務確認の上、対象箇所の停止または訂正を行います。
                    </div>
                  </div>
                )}
                {submitError && <p role="alert" className="px-1 text-[12px] font-medium text-[var(--kn-status-danger)]">{submitError}</p>}

                <div className="kn-section-card p-4 space-y-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1">申告区分</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="kn-input w-full min-h-[40px] px-3 py-2.5 text-[13px] font-semibold"
                    >
                      <option value="著作権・試験問題/教材の削除依頼">著作権・試験問題/教材の削除依頼</option>
                      <option value="大学公式ロゴ・商標表記の変更依頼">大学公式ロゴ・商標表記の変更依頼</option>
                      <option value="シラバス/AI要約の誤情報訂正依頼">シラバス/AI要約の誤情報訂正依頼</option>
                      <option value="個人情報・プライバシー侵害/削除依頼">個人情報・プライバシー侵害/削除依頼</option>
                      <option value="大学公式アカウント申請">大学公式アカウント認証・登録相談</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1">対象画面 / 講義コード / 投稿</label>
                    <input
                      type="text"
                      required
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      placeholder="対象を入力"
                      className="kn-input w-full min-h-[40px] px-3 py-2.5 text-[13px]"
                    />
                  </div>

                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1">申告理由・侵害内容・訂正箇所</label>
                    <textarea
                      rows={4}
                      required
                      value={detail}
                      onChange={(e) => setDetail(e.target.value)}
                      placeholder="申告内容を入力"
                      className="kn-input w-full px-3 py-2.5 text-[13px] resize-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1">ご連絡先メール</label>
                    <input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="legal@university.ac.jp"
                      className="kn-input w-full min-h-[40px] px-3 py-2.5 text-[13px]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] w-full py-3 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors disabled:opacity-50 kn-press"
                >
                  {submitting ? '送信中...' : '法務窓口へ送信する'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
