'use client';

import { useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal } from '@/components/ModalPortal';
import { MyPageMenuSection } from '@/components/mypage/MyPageMenuSection';
import type { LegalDocTab } from '@/data/legalDocuments';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { buildSupportMailtoHref, submitSupportTicket } from '@/lib/komanaviService';
import type { UniversityName } from '@/types/komanavi';

interface MyPageAccountSectionProps {
  uni: UniversityName;
  email: string;
  isGuest?: boolean;
  isAdminUser?: boolean;
  onAdminChangeUni?: (uni: UniversityName) => void;
  onStartInteractiveTutorial?: () => void;
  onReplayTutorial?: () => void;
  tutorialCompletedCount?: number;
  tutorialTotalCount?: number;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void;
  onClearBlockedAuthors?: () => void;
  blockedAuthorsCount?: number;
  onOpenLegalCenter?: (tab?: LegalDocTab) => void;
  onLogout: () => void;
  onDeleteAccount: () => void | Promise<void>;
  focusSupport: boolean;
  onClearFocusSection?: () => void;
}

export function MyPageAccountSection(props: MyPageAccountSectionProps) {
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [supportCategory, setSupportCategory] = useState<'bug' | 'feature' | 'account' | 'other'>('bug');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDetail, setSupportDetail] = useState('');
  const [supportDone, setSupportDone] = useState<string | null>(null);
  const clearFocusSectionRef = useRef(props.onClearFocusSection);
  clearFocusSectionRef.current = props.onClearFocusSection;

  useOverlayLock(confirmDelete, () => setConfirmDelete(false));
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

  return (
    <>
      <MyPageMenuSection
        uni={props.uni}
        isGuest={props.isGuest}
        isAdminUser={props.isAdminUser}
        onAdminChangeUni={props.onAdminChangeUni}
        onOpenSupport={() => {
          setSupportDone(null);
          setShowSupportModal(true);
        }}
        onStartInteractiveTutorial={props.onStartInteractiveTutorial}
        onReplayTutorial={props.onReplayTutorial}
        tutorialCompletedCount={props.tutorialCompletedCount}
        tutorialTotalCount={props.tutorialTotalCount}
        onExportBackup={props.onExportBackup}
        onImportBackup={props.onImportBackup}
        onClearBlockedAuthors={props.onClearBlockedAuthors}
        blockedAuthorsCount={props.blockedAuthorsCount}
        onOpenLegalCenter={props.onOpenLegalCenter}
        onRequestLogout={() => setConfirmLogout(true)}
        onRequestDelete={() => setConfirmDelete(true)}
      />

      <ConfirmDialog
        open={confirmLogout}
        title="ログアウトしますか？"
        message="時間割やプロフィールは保持されます。"
        confirmLabel="ログアウトする"
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          props.onLogout();
        }}
      />

      {!props.isGuest && confirmDelete && (
        <ModalPortal>
          <div className="absolute inset-0 z-50">
          <div onClick={() => setConfirmDelete(false)} className="absolute inset-0 bg-[#191F28]/30" />
          <div className="absolute inset-x-5 top-1/2 -translate-y-1/2 bg-surface-card rounded-[18px] p-5 border-0 shadow-xl">
            <h3 className="text-[15px] font-bold text-ink-primary">アカウントを削除しますか？</h3>
            <p className="text-[12px] text-ink-secondary mt-1.5 leading-relaxed">
              退会するとアカウントデータを削除し、画像・音声も順次削除されます。再登録は退会後<strong className="text-[#F04452] font-num">30日間</strong>できません。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={() => setConfirmDelete(false)} className="py-2.5 rounded-2xl bg-surface-subtle border-0 text-[12px] font-semibold text-ink-primary kn-press">
                キャンセル
              </button>
              <button
                disabled={deleteAccountBusy}
                onClick={async () => {
                  if (deleteAccountBusy) return;
                  setDeleteAccountBusy(true);
                  setDeleteAccountError(null);
                  try {
                    await props.onDeleteAccount();
                  } catch {
                    setDeleteAccountError('削除できませんでした。もう一度試してください');
                  } finally {
                    setDeleteAccountBusy(false);
                  }
                }}
                className="py-2.5 rounded-2xl bg-[#F04452] text-[#FFFFFF] text-[12px] font-semibold kn-press disabled:opacity-60"
              >
                {deleteAccountBusy ? '削除中…' : '完全削除する'}
              </button>
            </div>
            {deleteAccountError && <p role="alert" className="mt-2 text-[12px] text-[#F04452]">{deleteAccountError}</p>}
          </div>
          </div>
        </ModalPortal>
      )}

      {showSupportModal && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
          <div onClick={() => setShowSupportModal(false)} className="absolute inset-0 bg-black/35" />
          <div className="relative w-full max-w-[360px] bg-surface-card rounded-[18px] border-0 p-5 space-y-3 shadow-xl anim-pop">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-ink-primary">お問い合わせ・バグ報告</h3>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setShowSupportModal(false)}
                className="w-[44px] h-[44px] rounded-full bg-surface-subtle text-ink-secondary flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { id: 'bug' as const, label: '不具合' },
                { id: 'feature' as const, label: '要望' },
                { id: 'account' as const, label: '認証' },
                { id: 'other' as const, label: 'その他' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSupportCategory(cat.id)}
                  className={`py-1.5 rounded-xl text-[11px] font-bold transition ${
                    supportCategory === cat.id
                      ? 'bg-ink-primary text-surface-card'
                      : 'bg-surface-subtle text-ink-secondary'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            {!verifiedEmail && (
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                placeholder="返信先メールアドレス"
                className="w-full min-w-0 max-w-full bg-surface-subtle border border-line-subtle rounded-xl px-3 py-2 text-[12px] text-ink-primary focus:outline-none focus:bg-surface-card focus:border-line-strong"
              />
            )}
            <input
              type="text"
              value={supportSubject}
              onChange={(e) => setSupportSubject(e.target.value)}
              placeholder="件名"
              className="w-full min-w-0 max-w-full bg-surface-subtle border border-line-subtle rounded-xl px-3 py-2 text-[12px] text-ink-primary focus:outline-none focus:bg-surface-card focus:border-line-strong"
            />
            <textarea
              rows={4}
              value={supportDetail}
              onChange={(e) => setSupportDetail(e.target.value)}
              placeholder="内容を入力"
              className="w-full min-w-0 max-w-full bg-surface-subtle border border-line-subtle rounded-xl px-3 py-2 text-[12px] text-ink-primary focus:outline-none focus:bg-surface-card focus:border-line-strong resize-none"
            />
            {supportDone && (
              <div className="p-2.5 rounded-xl bg-[#F0FAF6] border border-[#AEEFD5] text-[#027648] text-[11px] font-bold">
                {supportDone}
              </div>
            )}
            <button
              type="button"
              disabled={!supportSubject.trim() || !supportDetail.trim() || !effectiveSupportEmail}
              onClick={async () => {
                const sub = supportSubject;
                const det = supportDetail;
                const res = await submitSupportTicket({
                  uni: props.uni,
                  email: effectiveSupportEmail,
                  category: supportCategory,
                  subject: sub,
                  detail: det,
                });
                setSupportSubject('');
                setSupportDetail('');
                if (res.emailDispatched) {
                  setSupportDone('送信しました（support@komanavi.app へ転送済み）。');
                } else {
                  if (typeof window !== 'undefined') {
                    window.location.href = buildSupportMailtoHref(sub, det);
                  }
                  setSupportDone('保存しました。メールアプリから support@komanavi.app へそのまま送信できます。');
                }
              }}
              className="w-full py-2.5 rounded-xl bg-brand text-brand-ink text-[13px] font-bold disabled:opacity-40 smooth-tap"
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
