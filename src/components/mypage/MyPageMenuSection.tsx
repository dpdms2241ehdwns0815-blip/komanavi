'use client';

import { Capacitor } from '@capacitor/core';
import { AppIcon } from '@/components/AppIcon';
import { UNIVERSITIES, getUniversitySchoolColor } from '@/data/universities';
import { buildAdminExternalUrl } from '@/lib/pushNavigation';
import type { LegalDocTab } from '@/data/legalDocuments';
import type { UniversityName } from '@/types/komanavi';

interface MyPageMenuSectionProps {
  uni: UniversityName;
  isGuest?: boolean;
  isAdminUser?: boolean;
  onAdminChangeUni?: (uni: UniversityName) => void;
  onOpenSupport: () => void;
  onStartInteractiveTutorial?: () => void;
  onReplayTutorial?: () => void;
  tutorialCompletedCount?: number;
  tutorialTotalCount?: number;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void;
  onClearBlockedAuthors?: () => void;
  blockedAuthorsCount?: number;
  onOpenLegalCenter?: (tab?: LegalDocTab) => void;
  onRequestLogout: () => void;
  onRequestDelete: () => void;
}

export function MyPageMenuSection(menuProps: MyPageMenuSectionProps) {
  return (
    <div className="space-y-2">
      <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">サポート・アカウント</div>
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
                className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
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
                className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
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
                  className="kn-input max-w-[165px] px-2.5 py-1.5 text-[12px] font-semibold rounded-xl"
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
        <button
          type="button"
          onClick={menuProps.onOpenSupport}
          className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
        >
          <div>
            <div className="font-semibold text-[var(--kn-text-primary)]">お問い合わせ・バグ報告</div>
            <div className="text-[11px] text-[var(--kn-text-secondary)]">不具合報告・改善要望</div>
          </div>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>
        {(menuProps.onStartInteractiveTutorial || menuProps.onReplayTutorial) && (
          <button
            type="button"
            onClick={() => (menuProps.onStartInteractiveTutorial ?? menuProps.onReplayTutorial)?.()}
            className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
          >
            <span className="font-semibold text-[var(--kn-text-primary)]">使い方ガイド</span>
            <span className="flex items-center gap-1.5">
              {typeof menuProps.tutorialCompletedCount === 'number' && typeof menuProps.tutorialTotalCount === 'number' && (
                <span className="font-num px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]">
                  {menuProps.tutorialCompletedCount} / {menuProps.tutorialTotalCount}
                </span>
              )}
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </span>
          </button>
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
                className="shrink-0 px-2 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] transition-colors smooth-tap"
              >
                書き出し
              </button>
              {menuProps.onImportBackup && (
                <label className="shrink-0 px-2 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-semibold cursor-pointer">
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
                      r.readAsText(file);
                    }}
                  />
                </label>
              )}
            </div>
          </div>
        )}
        {menuProps.onClearBlockedAuthors && (menuProps.blockedAuthorsCount ?? 0) > 0 && (
          <button type="button" onClick={menuProps.onClearBlockedAuthors} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
            <span className="font-medium text-[var(--kn-text-primary)]">ブロック中の投稿者を解除 · {menuProps.blockedAuthorsCount}名</span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
        )}
        <button type="button" onClick={() => menuProps.onOpenLegalCenter?.('terms')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
          <span className="font-medium text-[var(--kn-text-primary)]">利用規約</span>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>
        <button type="button" onClick={() => menuProps.onOpenLegalCenter?.('privacy')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
          <span className="font-medium text-[var(--kn-text-primary)]">プライバシーポリシー</span>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>
        <button type="button" onClick={() => menuProps.onOpenLegalCenter?.('copyright')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
          <span className="font-medium text-[var(--kn-text-primary)]">著作権・権利侵害申告</span>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>
        <button type="button" onClick={() => menuProps.onOpenLegalCenter?.('official')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
          <span className="font-medium text-[var(--kn-text-primary)]">大学法人・公式アカウント案内</span>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>
        <button type="button" onClick={menuProps.onRequestLogout} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
          <span className="font-semibold text-[var(--kn-text-primary)]">ログアウト</span>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>
        {!menuProps.isGuest && (
          <button type="button" onClick={menuProps.onRequestDelete} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
            <span className="font-semibold text-[var(--kn-status-danger)]">アカウント削除</span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-status-danger)] shrink-0" />
          </button>
        )}
      </div>
    </div>
  );
}
