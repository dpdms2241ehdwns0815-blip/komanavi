'use client';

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
  const [supportCategory, setSupportCategory] = useState<'bug' | 'feature' | 'account' | 'other'>('bug');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDetail, setSupportDetail] = useState('');
  const [supportDone, setSupportDone] = useState<string | null>(null);
  const clearFocusSectionRef = useRef(props.onClearFocusSection);
  clearFocusSectionRef.current = props.onClearFocusSection;

  useOverlayLock(showSupportModal, () => setShowSupportModal(false));

  useEffect(() => {
    if (!props.focusSupport) return;
    setSupportDone(null);
    const timer = window.setTimeout(() => {
      setShowSupportModal(true);
      clearFocusSectionRef.current?.();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [props.focusSupport]);

  const verifiedEmail = props.email.trim();
  const effectiveSupportEmail = verifiedEmail || supportEmail.trim();
  const rowClass = 'min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors';
  const chevron = <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />;

  return (
    <>
      <div className="space-y-2">
        <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">サポート</div>
        <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] text-[13px] overflow-hidden">
          <button type="button" onClick={() => { setSupportDone(null); setShowSupportModal(true); }} className={rowClass}>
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
        </div>
      </div>

      {showSupportModal && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
            <div onClick={() => setShowSupportModal(false)} className="absolute inset-0 bg-black/35" />
            <div className="relative w-full min-w-0 max-w-[360px] max-h-[calc(100dvh-2rem)] overflow-x-hidden overflow-y-auto bg-surface-card rounded-[18px] border-0 p-4 space-y-4 shadow-xl anim-pop">
              <div className="flex items-center justify-between gap-2">
                <h3 className="kn-title [overflow-wrap:anywhere]">お問い合わせ・バグ報告</h3>
                <button type="button" aria-label="閉じる" onClick={() => setShowSupportModal(false)} className="w-[44px] h-[44px] rounded-full bg-surface-subtle text-ink-secondary flex items-center justify-center shrink-0 smooth-tap">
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
                  <button key={cat.id} type="button" onClick={() => setSupportCategory(cat.id)} className={`min-h-[44px] min-w-[44px] py-1.5 rounded-xl text-[11px] font-bold transition ${supportCategory === cat.id ? 'bg-ink-primary text-surface-card' : 'bg-surface-subtle text-ink-secondary'}`}>
                    {cat.label}
                  </button>
                ))}
              </div>
              {!verifiedEmail && (
                <input type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="返信先メールアドレス" className="min-h-[44px] w-full min-w-0 max-w-full bg-surface-subtle border border-line-subtle rounded-xl px-3 py-2 text-[12px] text-ink-primary focus:outline-none focus:bg-surface-card focus:border-line-strong" />
              )}
              <input type="text" value={supportSubject} onChange={(e) => setSupportSubject(e.target.value)} placeholder="件名" className="min-h-[44px] w-full min-w-0 max-w-full bg-surface-subtle border border-line-subtle rounded-xl px-3 py-2 text-[12px] text-ink-primary focus:outline-none focus:bg-surface-card focus:border-line-strong" />
              <textarea rows={4} value={supportDetail} onChange={(e) => setSupportDetail(e.target.value)} placeholder="内容を入力" className="min-h-[44px] w-full min-w-0 max-w-full bg-surface-subtle border border-line-subtle rounded-xl px-3 py-2 text-[12px] text-ink-primary focus:outline-none focus:bg-surface-card focus:border-line-strong resize-none" />
              {supportDone && <div className="p-2.5 rounded-xl bg-[#F0FAF6] border border-[#AEEFD5] text-[#027648] text-[11px] font-bold">{supportDone}</div>}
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
                    setSupportDone('送信しました（support@komanavi.app へ転送済み）。');
                  } else {
                    if (typeof window !== 'undefined') window.location.href = buildSupportMailtoHref(sub, det);
                    setSupportDone('保存しました。メールアプリから support@komanavi.app へそのまま送信できます。');
                  }
                }}
                className="min-h-[44px] w-full py-2.5 rounded-xl bg-brand text-brand-ink text-[13px] font-bold disabled:opacity-40 smooth-tap"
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
