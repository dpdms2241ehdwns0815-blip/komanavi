'use client';

import { Capacitor } from '@capacitor/core';
import { AppIcon } from '@/components/AppIcon';
import { UNIVERSITIES, getUniversitySchoolColor } from '@/data/universities';
import { buildAdminExternalUrl } from '@/lib/pushNavigation';
import type { UniversityName } from '@/types/komanavi';

interface MyPageMenuSectionProps {
  uni: UniversityName;
  isGuest?: boolean;
  isAdminUser?: boolean;
  onAdminChangeUni?: (uni: UniversityName) => void;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void;
  onClearBlockedAuthors?: () => void;
  blockedAuthorsCount?: number;
  onRequestLogout: () => void;
  onRequestDelete: () => void;
}

export function MyPageMenuSection(menuProps: MyPageMenuSectionProps) {
  return (
    <div className="space-y-2">
      <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">アカウント</div>
      <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] text-[13px] overflow-hidden">
        {!menuProps.isGuest && Boolean(menuProps.isAdminUser) && (
          <>
            {Capacitor.isNativePlatform() ? (
              <button
                type="button"
                onClick={() => {
                  const adminUrl = buildAdminExternalUrl();
                  if (typeof window !== 'undefined') {
                    window.open(adminUrl, '_blank', 'noopener,noreferrer');
                  }
                }}
                className="min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
              >
                <div>
                  <div className="font-semibold text-[var(--kn-text-primary)]">管理コンソールを開く (Web)</div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)]">合格通知書検収・通報・お問い合わせ・全55大学管理（外部ブラウザ）</div>
                </div>
                <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
              </button>
            ) : (
              <a
                href="/admin"
                className="min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
              >
                <div>
                  <div className="font-semibold text-[var(--kn-text-primary)]">管理コンソールを開く (Web)</div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)]">合格通知書検収・通報・お問い合わせ・全55大学管理（/admin）</div>
                </div>
                <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
              </a>
            )}
            {menuProps.onAdminChangeUni && (
              <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--kn-surface-subtle)]">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--kn-text-primary)] flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: getUniversitySchoolColor(menuProps.uni) }}
                    />
                    <span>管理者プレビュー大学</span>
                  </div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">全55大学を即時切替</div>
                </div>
                <select
                  aria-label="管理者プレビュー大学切替"
                  value={menuProps.uni}
                  onChange={(e) => menuProps.onAdminChangeUni?.(e.target.value as UniversityName)}
                  className="min-h-[44px] min-w-[44px] kn-input max-w-[50%] px-2.5 py-1.5 text-[12px] font-semibold rounded-xl"
                >
                  {UNIVERSITIES.map((u) => (
                    <option key={u.id} value={u.name}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}
        {menuProps.onExportBackup && (
          <div className="px-4 py-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="font-medium text-[var(--kn-text-primary)]">データバックアップ</div>
              <div className="text-[11px] text-[var(--kn-text-secondary)]">JSONで保存・復元</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={menuProps.onExportBackup}
                className="shrink-0 px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] transition-colors smooth-tap"
              >
                書き出し
              </button>
              {menuProps.onImportBackup && (
                <label className="shrink-0 inline-flex items-center justify-center px-2.5 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-semibold cursor-pointer">
                  復元
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const r = new FileReader();
                      r.onload = (ev) => {
                        if (typeof ev.target?.result === 'string') {
                          menuProps.onImportBackup?.(ev.target.result);
                        }
                      };
                      r.onerror = () => {
                        menuProps.onImportBackup?.('');
                      };
                      r.readAsText(file);
                    }}
                  />
                </label>
              )}
            </div>
          </div>
        )}
        {menuProps.onClearBlockedAuthors && (menuProps.blockedAuthorsCount ?? 0) > 0 && (
          <button type="button" onClick={menuProps.onClearBlockedAuthors} className="min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
            <span className="font-medium text-[var(--kn-text-primary)]">ブロック中の投稿者を解除 · {menuProps.blockedAuthorsCount}名</span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
        )}
        <button type="button" onClick={menuProps.onRequestLogout} className="min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
          <span className="font-semibold text-[var(--kn-text-primary)]">ログアウト</span>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>
        {!menuProps.isGuest && (
          <button type="button" onClick={menuProps.onRequestDelete} className="min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
            <span className="font-semibold text-[var(--kn-status-danger)]">アカウント削除</span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-status-danger)] shrink-0" />
          </button>
        )}
      </div>
    </div>
  );
}
