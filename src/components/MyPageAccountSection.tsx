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
          <div className="absolute inset-0 z-50">
          <div onClick={() => setConfirmDelete(false)} className="absolute inset-0 bg-[#191F28]/30" />
          <div className="absolute inset-x-5 top-1/2 -translate-y-1/2 bg-surface-card rounded-[18px] p-5 border-0 shadow-xl">
            <h3 className="text-[15px] font-bold text-ink-primary">アカウントを削除しますか？</h3>
            <p className="text-[12px] text-ink-secondary mt-1.5 leading-relaxed">
              退会するとアカウントデータを削除し、画像・音声も順次削除されます。再登録は退会後<strong className="text-[#F04452] font-num">30日間</strong>できません。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={() => setConfirmDelete(false)} className="min-h-[44px] min-w-[44px] py-2.5 rounded-2xl bg-surface-subtle border-0 text-[12px] font-semibold text-ink-primary kn-press">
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
                className="min-h-[44px] min-w-[44px] py-2.5 rounded-2xl bg-[#F04452] text-[#FFFFFF] text-[12px] font-semibold kn-press disabled:opacity-60"
              >
                {deleteAccountBusy ? '削除中…' : '完全削除する'}
              </button>
            </div>
            {deleteAccountError && <p role="alert" className="mt-2 text-[12px] text-[#F04452]">{deleteAccountError}</p>}
          </div>
          </div>
        </ModalPortal>
      )}

    </>
  );
}
