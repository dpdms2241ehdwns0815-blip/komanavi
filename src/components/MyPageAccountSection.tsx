'use client';

import { useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal } from '@/components/ModalPortal';
import { MyPageMenuSection } from '@/components/mypage/MyPageMenuSection';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { UniversityName } from '@/types/komanavi';

interface MyPageAccountSectionProps {
  uni: UniversityName;
  isGuest?: boolean;
  isAdminUser?: boolean;
  onAdminChangeUni?: (uni: UniversityName) => void;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void;
  onClearBlockedAuthors?: () => void;
  blockedAuthorsCount?: number;
  onLogout: () => void;
  onDeleteAccount: () => void | Promise<void>;
}

export function MyPageAccountSection(props: MyPageAccountSectionProps) {
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  useOverlayLock(confirmDelete, () => setConfirmDelete(false));

  return (
    <>
      <MyPageMenuSection
        uni={props.uni}
        isGuest={props.isGuest}
        isAdminUser={props.isAdminUser}
        onAdminChangeUni={props.onAdminChangeUni}
        onExportBackup={props.onExportBackup}
        onImportBackup={props.onImportBackup}
        onClearBlockedAuthors={props.onClearBlockedAuthors}
        blockedAuthorsCount={props.blockedAuthorsCount}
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
          <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
            <div onClick={() => setConfirmDelete(false)} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="アカウントを削除しますか？"
              className="relative w-full max-w-[332px] bg-[var(--kn-surface)] rounded-[var(--kn-radius-sheet)] p-5 border-0 shadow-[var(--kn-shadow-sheet)] anim-pop"
            >
              <h3 className="kn-title">アカウントを削除しますか？</h3>
              <p className="text-[13px] text-[var(--kn-text-secondary)] mt-1.5 leading-relaxed">
                退会するとアカウントデータを削除し、画像・音声も順次削除されます。再登録は退会後<strong className="text-[var(--kn-status-danger)] font-num">30日間</strong>できません。
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[44px] min-w-[44px] py-2.5 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border-0 text-[13px] font-semibold text-[var(--kn-text-primary)] transition-colors smooth-tap kn-press"
                >
                  キャンセル
                </button>
                <button
                  type="button"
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
                  className="min-h-[44px] min-w-[44px] py-2.5 rounded-[14px] bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap kn-press disabled:opacity-60"
                >
                  {deleteAccountBusy ? '削除中…' : '完全削除する'}
                </button>
              </div>
              {deleteAccountError && <p role="alert" className="mt-2 text-[12px] text-[var(--kn-status-danger)]">{deleteAccountError}</p>}
            </div>
          </div>
        </ModalPortal>
      )}

    </>
  );
}
