'use client';

import React, { useEffect, useState } from 'react';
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
        className="break-all text-brand underline underline-offset-2"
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
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[88dvh]')} shadow-xl`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-3 pb-2 shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15.5px] font-bold text-ink-primary">法務・著作権・安全センター</h3>
                <p className="text-[10.5px] text-[var(--kn-text-muted)] truncate">法令遵守・送信防止措置・大学公式連携</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-full bg-surface-subtle border border-line-subtle text-[var(--kn-text-muted)] text-[12px] shrink-0 hover:text-ink-primary transition"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Horizontal Tab Pills kept outside headerDragZoneRef so touch-action: none never blocks touch swiping */}
          <div className="px-4 pb-3 pt-1 border-b border-line-subtle shrink-0">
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
                  className={`px-2.5 py-1.5 kn-control text-[11px] font-semibold border shrink-0 transition ${
                    !showTakedownForm && tab === t.id
                      ? 'bg-[#191F28] border-[#191F28] text-[#FFFFFF]'
                      : 'bg-[#F9FAFB] border-line-subtle text-[var(--kn-text-muted)] hover:text-ink-primary'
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
                className={`px-2.5 py-1.5 kn-control text-[11px] font-semibold border shrink-0 transition ${
                  showTakedownForm
                    ? 'bg-[#F04452] border-[#F04452] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#F04452]/40 text-[#F04452]'
                }`}
              >
                権利侵害・訂正申告
              </button>
            </div>
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] space-y-3">
            {!showTakedownForm ? (
              <>
                <div className="p-3.5 rounded-2xl bg-[#F9FAFB] border border-line-subtle space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-bold text-ink-primary">{doc.title}</span>
                    <span className="font-num text-[9.5px] text-[var(--kn-text-muted)] shrink-0">{doc.updatedAt}</span>
                  </div>
                  <p className="text-[11.5px] text-[var(--kn-text-muted)] leading-relaxed">{doc.summary}</p>
                </div>

                {doc.sections.map((sec) => (
                  <div key={sec.heading} className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-line-subtle space-y-1.5">
                    <h4 className="text-[12.5px] font-bold text-ink-primary">{sec.heading}</h4>
                    <p className="text-[12px] text-[#191F28]/85 leading-relaxed">{renderLegalBody(sec.body)}</p>
                  </div>
                ))}

                <div className="p-3.5 rounded-2xl bg-[#F9FAFB] border border-line-subtle flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11.5px] font-bold text-ink-primary">著作権削除・誤情報訂正・ロゴ修正のご請求</div>
                    <div className="text-[10.5px] text-[var(--kn-text-muted)]">権利者・大学法人・在学生の方はこちらから送信できます</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTakedownForm(true)}
                    className="px-3 py-1.5 kn-control bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold shrink-0"
                  >
                    申告フォーム ›
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="p-3.5 rounded-2xl bg-[#F9FAFB] border border-line-subtle">
                  <div className="text-[13px] font-bold text-ink-primary">
                    送信防止措置・著作権侵害申告・情報訂正フォーム
                  </div>
                  <p className="text-[11px] text-[var(--kn-text-muted)] mt-1 leading-relaxed">
                    著作権法およびプロバイダ責任制限法に基づき、対象ページ・該当箇所を確認次第、迅速に非表示・訂正対応を実施します。
                  </p>
                </div>

                {submittedRef && (
                  <div className="p-3.5 rounded-2xl bg-[#03B26C]/10 border border-[#03B26C]/30 text-[11.5px] text-ink-primary space-y-1">
                    <div className="font-bold">受付完了 · {submittedRef}</div>
                    <div className="text-[var(--kn-text-muted)]">
                      申告内容を記録しました。運営・法務確認の上、対象箇所の停止または訂正を行います。
                    </div>
                  </div>
                )}
                {submitError && <p role="alert" className="text-[12px] text-[var(--kn-status-danger)]">{submitError}</p>}

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--kn-text-muted)] mb-1">申告区分</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full bg-surface-subtle border border-line-subtle rounded-2xl px-3.5 py-2.5 text-[12px] font-semibold"
                  >
                    <option value="著作権・試験問題/教材の削除依頼">著作権・試験問題/教材の削除依頼</option>
                    <option value="大学公式ロゴ・商標表記の変更依頼">大学公式ロゴ・商標表記の変更依頼</option>
                    <option value="シラバス/AI要約の誤情報訂正依頼">シラバス/AI要約の誤情報訂正依頼</option>
                    <option value="個人情報・プライバシー侵害/削除依頼">個人情報・プライバシー侵害/削除依頼</option>
                    <option value="大学公式アカウント申請">大学公式アカウント認証・登録相談</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--kn-text-muted)] mb-1">対象画面 / 講義コード / 投稿</label>
                  <input
                    type="text"
                    required
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    placeholder="例: 講義コード LAW1010 / 投稿タイトル / 大学名"
                    className="w-full bg-surface-subtle border border-line-subtle rounded-2xl px-3.5 py-2 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#191F28]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--kn-text-muted)] mb-1">申告理由・侵害内容・訂正箇所</label>
                  <textarea
                    rows={4}
                    required
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
                    placeholder="権利関係の根拠、削除または訂正を希望する具体的箇所をご記入ください..."
                    className="w-full bg-surface-subtle border border-line-subtle rounded-2xl px-3.5 py-2.5 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#191F28] resize-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--kn-text-muted)] mb-1">ご連絡先メール · 任意</label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="legal@university.ac.jp"
                    className="w-full bg-surface-subtle border border-line-subtle rounded-2xl px-3.5 py-2 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#191F28]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-2xl bg-[#191F28] text-[#FFFFFF] text-[13px] font-bold active:scale-[0.98] transition disabled:opacity-50"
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
