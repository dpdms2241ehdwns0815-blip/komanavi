'use client';

import { showAppToast } from '@/lib/appToast';
import { useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import type { LegalDocTab } from '@/data/legalDocuments';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { buildSupportMailtoHref, submitSupportTicket } from '@/lib/komanaviService';
import type { UniversityName } from '@/types/komanavi';

interface MyPageSupportSectionProps {
  uni: UniversityName;
  email: string;
  focusSupport: boolean;
  onClearFocusSection?: () => void;
  onOpenLegalCenter?: (tab?: LegalDocTab) => void;
  onStartInteractiveTutorial?: () => void;
  onReplayTutorial?: () => void;
  tutorialCompletedCount?: number;
  tutorialTotalCount?: number;
}

export function MyPageSupportSection(props: MyPageSupportSectionProps) {
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showPrivacyOverviewModal, setShowPrivacyOverviewModal] = useState(false);
  const [supportCategory, setSupportCategory] = useState<'bug' | 'feature' | 'account' | 'other'>('bug');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDetail, setSupportDetail] = useState('');
  const clearFocusSectionRef = useRef(props.onClearFocusSection);
  clearFocusSectionRef.current = props.onClearFocusSection;

  useOverlayLock(showSupportModal, () => setShowSupportModal(false));
  useOverlayLock(showPrivacyOverviewModal, () => setShowPrivacyOverviewModal(false));

  useEffect(() => {
    if (!props.focusSupport) return;
    const timer = window.setTimeout(() => {
      setShowSupportModal(true);
      clearFocusSectionRef.current?.();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [props.focusSupport]);

  const verifiedEmail = props.email.trim();
  const effectiveSupportEmail = verifiedEmail || supportEmail.trim();
  const rowClass = 'min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors kn-press';
  const chevron = <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />;

  return (
    <>
      <div className="space-y-2">
        <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">サポート</div>
        <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] text-[13px] overflow-hidden">
          <button type="button" onClick={() => { setShowSupportModal(true); }} className={rowClass}>
            <div>
              <div className="font-semibold text-[var(--kn-text-primary)]">お問い合わせ・バグ報告</div>
              <div className="text-[11px] text-[var(--kn-text-secondary)]">不具合報告・改善要望</div>
            </div>
            {chevron}
          </button>
          {(props.onStartInteractiveTutorial || props.onReplayTutorial) && (
            <button type="button" onClick={() => (props.onStartInteractiveTutorial ?? props.onReplayTutorial)?.()} className={rowClass}>
              <span className="font-semibold text-[var(--kn-text-primary)]">使い方ガイド</span>
              <span className="flex items-center gap-1.5">
                {typeof props.tutorialCompletedCount === 'number' && typeof props.tutorialTotalCount === 'number' && (
                  <span className="font-num px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]">
                    {props.tutorialCompletedCount} / {props.tutorialTotalCount}
                  </span>
                )}
                {chevron}
              </span>
            </button>
          )}
          {([
            ['terms', '利用規約'],
            ['privacy', 'プライバシーポリシー'],
            ['copyright', '著作権・権利侵害申告'],
            ['official', '大学法人・公式アカウント案内'],
          ] as const).map(([tab, label]) => (
            <button key={tab} type="button" onClick={() => props.onOpenLegalCenter?.(tab)} className={rowClass}>
              <span className="font-medium text-[var(--kn-text-primary)]">{label}</span>
              {chevron}
            </button>
          ))}
          <button type="button" onClick={() => setShowPrivacyOverviewModal(true)} className={rowClass}>
            <span className="font-medium text-[var(--kn-text-primary)]">プライバシー保護の基本方針</span>
            {chevron}
          </button>
        </div>
      </div>

      {showPrivacyOverviewModal && (
        <ModalPortal>
          <div className="absolute inset-0 lg:left-[82px] xl:left-[238px] z-[76] flex items-center justify-center p-5">
            <div onClick={() => setShowPrivacyOverviewModal(false)} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="プライバシー保護の基本方針"
              className="relative w-full min-w-0 max-w-[360px] max-h-[calc(100dvh-2rem)] overflow-x-hidden overflow-y-auto no-scrollbar bg-[var(--kn-surface)] rounded-[var(--kn-radius-sheet)] border-0 p-4 space-y-3 shadow-[var(--kn-shadow-sheet)] anim-pop"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="kn-title [overflow-wrap:anywhere]">プライバシー保護の基本方針</h3>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => setShowPrivacyOverviewModal(false)}
                  className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors kn-press"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2.5 text-[12px] leading-relaxed text-[var(--kn-text-secondary)]">
                <div className="space-y-1">
                  <p className="text-[var(--kn-text-primary)] font-semibold">最小収集・非トラッキング（ゲスト利用対応）</p>
                  <p>サービス動作に不可欠な情報のみを扱い、広告・クロスアプリ追跡・第三者マーケティング提供は行いません。ログインなしのゲストモードでも基本機能を利用できます。</p>
                </div>
                <div className="space-y-1 pt-2 border-t border-[var(--kn-border-subtle)]">
                  <p className="text-[var(--kn-text-primary)] font-semibold">匿名・機微情報の非保管とデータ破棄</p>
                  <p>学生証・学籍番号・性別等の固有識別情報や機微情報は保管しません。写真・投稿・アカウント削除時はデータベースと外部ストレージの両方から破棄されます。</p>
                </div>
                <div className="space-y-1 pt-2 border-t border-[var(--kn-border-subtle)]">
                  <p className="text-[var(--kn-text-primary)] font-semibold">セキュリティ・障害ログの分離と自動期限切れ</p>
                  <p>不正防止・ブロック・障害対応に必要な最小ログのみを一般データと分離し、個人情報や本文・画像を除外して自動期限切れ（既定90日）で削除します。</p>
                </div>
                <div className="space-y-1 pt-2 border-t border-[var(--kn-border-subtle)]">
                  <p className="text-[var(--kn-text-primary)] font-semibold">ブロック・削除請求・お問い合わせ</p>
                  <p>不快な投稿・相手はアプリ内で即時ブロック・通報でき、アカウントや写真もマイページから削除できます。プライバシー窓口: support@komanavi.app</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowPrivacyOverviewModal(false);
                    props.onOpenLegalCenter?.('privacy');
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press"
                >
                  プライバシーポリシー全文
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPrivacyOverviewModal(false);
                    props.onOpenLegalCenter?.('safety');
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press"
                >
                  安全・ブロックガイド
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {showSupportModal && (
        <ModalPortal>
          <div className="absolute inset-0 lg:left-[82px] xl:left-[238px] z-[76] flex items-center justify-center p-5">
            <div onClick={() => setShowSupportModal(false)} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="お問い合わせ・バグ報告"
              className="relative w-full min-w-0 max-w-[360px] max-h-[calc(100dvh-2rem)] overflow-x-hidden overflow-y-auto bg-[var(--kn-surface)] rounded-[var(--kn-radius-sheet)] border-0 p-4 space-y-4 shadow-[var(--kn-shadow-sheet)] anim-pop"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="kn-title [overflow-wrap:anywhere]">お問い合わせ・バグ報告</h3>
                <button type="button" aria-label="閉じる" onClick={() => setShowSupportModal(false)} className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors smooth-tap kn-press">
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {([
                  { id: 'bug', label: '不具合' },
                  { id: 'feature', label: '要望' },
                  { id: 'account', label: '認証' },
                  { id: 'other', label: 'その他' },
                ] as const).map((cat) => (
                  <button key={cat.id} type="button" onClick={() => setSupportCategory(cat.id)} className={`py-1.5 rounded-xl text-[12px] font-bold whitespace-nowrap transition-colors smooth-tap kn-press ${supportCategory === cat.id ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]' : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'}`}>
                    {cat.label}
                  </button>
                ))}
              </div>
              {!verifiedEmail && (
                <input type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="返信先メールアドレス" className="kn-input min-h-[44px] w-full min-w-0 max-w-full px-3 py-2" />
              )}
              <input type="text" value={supportSubject} onChange={(e) => setSupportSubject(e.target.value)} placeholder="件名" className="kn-input min-h-[44px] w-full min-w-0 max-w-full px-3 py-2" />
              <textarea rows={4} value={supportDetail} onChange={(e) => setSupportDetail(e.target.value)} placeholder="内容を入力" className="kn-input min-h-[44px] w-full min-w-0 max-w-full px-3 py-2.5 resize-none" />
              <button
                type="button"
                disabled={!supportSubject.trim() || !supportDetail.trim() || !effectiveSupportEmail}
                onClick={async () => {
                  const sub = supportSubject;
                  const det = supportDetail;
                  const res = await submitSupportTicket({ uni: props.uni, email: effectiveSupportEmail, category: supportCategory, subject: sub, detail: det });
                  setSupportSubject('');
                  setSupportDetail('');
                  if (res.emailDispatched) {
                    showAppToast('送信しました（support@komanavi.app へ転送済み）。');
                  } else {
                    if (typeof window !== 'undefined') window.location.href = buildSupportMailtoHref(sub, det);
                    showAppToast('保存しました。メールアプリから support@komanavi.app へそのまま送信できます。');
                  }
                }}
                className="kn-btn-primary min-h-[44px] w-full py-2.5 rounded-xl text-[13px] font-bold disabled:opacity-40 smooth-tap kn-press"
              >
                運営へ送信する
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
